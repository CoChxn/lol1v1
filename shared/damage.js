// 데미지 계산과 난수.
// - 평타: 공격력(AD) 100% 물리 피해 → 치명타 → 방어력으로 감소 → 적중 시 효과(on-hit)
// - 데미지 이벤트: { type: 'damage', damageType: 'physical' | 'magic' | 'true', amount, raw, crit, shielded?, skill? }
//   amount: 실제로 들어간 피해 (보호막이 막은 것 포함), shielded: 그중 보호막이 막은 양 (막았을 때만)
// - 난수는 Math.random 대신 게임 상태에 저장된 시드로 만든다.
//   같은 상태 + 같은 입력이면 서버·테스트에서 항상 같은 결과가 나온다 (update가 순수 함수로 유지됨).
import { applyDamage, damageResult, applyLifeSteal, applySkillVamp } from './combat.js';
import { applyItemOnHit } from './itemEffects.js';
import { outgoingMult, resistOf, incomingAmount, beforeHurt, afterDamage } from './itemDamage.js';
import { reflectThorns } from './itemPassive.js';

/**
 * 방어력에 따른 피해 배율
 *   방어력 ≥ 0: 100 / (100 + 방어력)
 *   방어력 < 0: 2 − 100 / (100 − 방어력)
 */
export function armorMultiplier(armor) {
  if (armor >= 0) return 100 / (100 + armor);
  return 2 - 100 / (100 - armor);
}

/** 물리 피해: 방어력으로 감소한 최종 피해 */
export function physicalDamage(raw, armor) {
  return raw * armorMultiplier(armor);
}

/**
 * 관통력을 적용한 저항: 비율 관통 → 고정 관통 순서. 0 아래로는 내려가지 않고, 원래 0 이하면 관통이 없다.
 */
export function penetrate(resist, percent = 0, flat = 0) {
  if (resist <= 0) return resist;
  return Math.max(0, resist * (1 - percent) - flat);
}

/**
 * 피해 종류별 감소 적용
 * - attacker가 있으면 맞는 순간 공격자의 관통력을 적용한다 (챔피언만 갖는 값)
 * - physical: 방어력, magic: 마법 저항력 (같은 공식), true(고정): 방어력 감소 없음
 * - 대상의 damageReduction(받는 피해 감소 비율, 예: 포탑 강화 방어)은 모든 종류에 적용
 */
export function mitigate(raw, damageType, target, attacker) {
  // 받는 피해 감소 (예: 포탑 강화 방어 80%)
  const reduce = 1 - (target.damageReduction ?? 0);
  if (damageType === 'physical') return raw * armorMultiplier(penetrate(resistOf(target, 'armor'), attacker?.armorPen, attacker?.lethality)) * reduce;
  if (damageType === 'magic') return raw * armorMultiplier(penetrate(resistOf(target, 'magicResist'), attacker?.magicPen, attacker?.magicPenFlat)) * reduce;
  return raw * reduce;
}

/**
 * 피해 효과의 피해량 (감소 전)
 *   기본 피해(레벨별) + 총 공격력 × adRatio + 추가 공격력 × bonusAdRatio + 주문력 × apRatio
 *   추가 공격력 = 총 공격력 − 챔피언 기본 공격력
 *   baseValues: 기본 피해 배열 (챔피언이 아닌 대상에게는 nonChampionBase를 넘긴다)
 */
export function damageRaw(player, effect, level, baseValues = effect.base) {
  const base = baseValues[Math.min(Math.max(level, 1), baseValues.length) - 1];
  const bonusAd = player.attackDamage - player.baseAttackDamage;
  return (
    base +
    player.attackDamage * (effect.adRatio ?? 0) +
    bonusAd * (effect.bonusAdRatio ?? 0) +
    player.abilityPower * (effect.apRatio ?? 0)
  );
}

/**
 * 시드 기반 난수 (mulberry32). rng 객체의 seed를 바꾸고 0 이상 1 미만의 값을 돌려준다.
 * @param {{ seed: number }} rng
 */
export function nextRandom(rng) {
  rng.seed = (rng.seed + 0x6d2b79f5) | 0;
  let t = rng.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 총 치명타 확률 (기본값 + 효과). 0~1로 제한 */
export function computeCritChance(player) {
  let chance = player.critChance;
  for (const e of player.effects) {
    if (e.kind === 'critChance') chance += e.value;
  }
  return Math.min(Math.max(chance, 0), 1);
}

/** 치명타 판정 (확률이 0이면 난수를 쓰지 않는다) */
export function rollCrit(player, rng) {
  const chance = computeCritChance(player);
  if (chance <= 0) return false;
  if (chance >= 1) return true;
  return nextRandom(rng) < chance;
}

/**
 * 저항까지 계산된 피해를 넣는다: 생명선·죽음의 무도 → 보호막 → 체력 (포탑·미니언 공격도 여기를 지난다)
 * @returns {{ amount: number, shielded: number }}
 */
export function hurt(target, amount, damageType, noDelay = false) {
  return applyDamage(target, beforeHurt(target, amount, damageType, noDelay), damageType);
}

/**
 * 챔피언이 주는 피해 하나 (평타·스킬·아이템 공통)
 * @param {string} source  'attack' | 'skill' | 'item' (itemDamage.js)
 * @param {object} opts  { crit, extra: 이벤트에 덧붙일 값, skill, final: 배율·저항 없이 그대로, noAmp: 보내는 피해 배율만 없이 }
 */
function dealDamage(attacker, target, raw, damageType, source, ctx, { crit = false, extra = {}, skill, final = false, noAmp = false } = {}) {
  const amount = final
    ? raw
    : incomingAmount(target, mitigate(raw * (noAmp ? 1 : outgoingMult(attacker, target, damageType, source)), damageType, target, attacker), { source, crit });
  const dealt = hurt(target, amount, damageType, final);
  // raw: 저항 적용 전 피해, amount: 실제로 들어간 피해 (무적이면 0)
  ctx.events.push({ type: 'damage', damageType, targetId: target.id, sourceId: attacker?.id ?? null, raw, ...damageResult(dealt), crit, ...extra });
  return dealt;
}

/**
 * 평타 적중 처리
 * @param {object|undefined} attacker  공격자 (투사체가 날아가는 동안 사라졌으면 undefined)
 * @param {object} target
 * @param {{ raw: number, crit: boolean, critDamage: number }} hit  발사 시점에 정해진 값 (bolt: 루난의 탄환, trueRatio: 추가 고정 피해 비율, healOnHit: 갈라진 하늘)
 * @param {{ events: object[] }} ctx
 */
export function dealAttackDamage(attacker, target, hit, ctx) {
  const raw = hit.crit ? hit.raw * hit.critDamage : hit.raw;
  const damageType = hit.damageType ?? 'physical'; // 포탑을 때리면 마법 피해일 수 있다 (attack.js structureHit)
  const dealt = dealDamage(attacker, target, raw, damageType, 'attack', ctx, { crit: hit.crit });
  applyLifeSteal(attacker, target, dealt.amount, ctx);
  afterDamage(attacker, target, damageType, dealt, 'attack', ctx);
  if (hit.trueRatio) dealItemDamage(attacker, target, raw * hit.trueRatio, 'true', ctx, { onHit: true });
  applyItemOnHit(attacker, target, ctx, hit); // 아이템 적중 시 효과 (itemEffects.js)
  reflectThorns(target, attacker, ctx); // 덤불 조끼·가시 갑옷 (itemPassive.js)
}

/**
 * 아이템 추가 피해·지속 피해 (치명타 없음). 이벤트에 item: true
 * @param {object} [opts]  onHit: 적중 시 피해라 흡혈 적용 (아니면 모든 피해 흡혈만) / dot: 지속 피해 / area: 광역 / final: 저항 없이 그대로
 */
export function dealItemDamage(attacker, target, raw, damageType, ctx, { onHit = false, dot = false, area = false, final = false } = {}) {
  if (!(raw > 0) || target.hp <= 0) return;
  const dealt = dealDamage(attacker, target, raw, damageType, 'item', ctx, { extra: dot ? { item: true, dot: true } : { item: true }, final });
  if (onHit) applyLifeSteal(attacker, target, dealt.amount, ctx);
  else applySkillVamp(attacker, target, dealt.amount, area, ctx);
  afterDamage(attacker, target, damageType, dealt, 'item', ctx);
}

/**
 * 소환사 주문 피해 (점화). 피해 증가 효과와 흡혈이 적용되지 않는다 (롤 규칙). 이벤트에 summoner: 주문 이름
 * item·dot은 화면에서 지속 피해 숫자로 보이게 하는 값
 */
export function dealSummonerDamage(attacker, target, raw, damageType, summoner, ctx) {
  if (!(raw > 0) || target.hp <= 0) return;
  const dealt = dealDamage(attacker, target, raw, damageType, 'item', ctx, { extra: { item: true, dot: true, summoner }, noAmp: true });
  afterDamage(attacker, target, damageType, dealt, 'item', ctx);
}

/**
 * 스킬 피해 (치명타 없음)
 * @param {object|undefined} attacker
 * @param {object} target
 * @param {number} raw  감소 전 피해
 * @param {string} damageType  'physical' | 'magic' | 'true'
 * @param {string} skill  스킬 키 (예: 'Q')
 * @param {boolean} [area]  여러 대상을 맞히는 스킬인지 (모든 피해 흡혈이 미니언에게 줄어든다)
 * @param {object} [extra]  이벤트에 덧붙일 정보 (예: { mark: true })
 */
export function dealSkillDamage(attacker, target, raw, damageType, skill, ctx, extra = {}, area = false) {
  const dealt = dealDamage(attacker, target, raw, damageType, 'skill', ctx, { extra: { skill, ...extra }, skill });
  applySkillVamp(attacker, target, dealt.amount, area, ctx);
  afterDamage(attacker, target, damageType, dealt, 'skill', ctx, skill);
}
