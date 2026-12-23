// 아이템 고유 효과 (평타·스킬에 반응하는 것). 숫자는 items.js의 ITEMS[번호].effects에 있다.
//
// 적중 시(on-hit): 평타가 맞을 때, 그리고 챔피언 데이터의 onHitSkills에 적힌 스킬이 맞을 때 (레인저 Q)
// - onHit: 추가 피해. 고정 + 주문력 계수 + 대상의 현재 체력 비율
// - spellblade(주문 검): 스킬을 쓰면 준비되고, 다음 적중에 추가 피해. 재사용 대기시간 중에 쓴 스킬로는 준비되지 않는다
// - thirdHit(크라켄): N번째 적중마다 추가 피해, 대상이 잃은 체력에 비례해 증가
// - slowHit(몰락한 왕의 검): 챔피언을 N번 맞히면 둔화
// - rage(구인수): 적중마다 공격속도 중첩, 최대 중첩이면 N번째 적중마다 적중 시 효과를 한 번 더
// - lightDark(경계): 챔피언을 맞힐 때마다 저항 ↔ 관통력이 번갈아 쌓인다
// - hitSpeed(탐식의 망치·삼위일체): 적중하면 잠시 이동속도
// - reap(수확의 낫): 적중 시 회복, 미니언 처치 골드
// 포탑: 주문 검·고정(계수) 피해·구인수 중첩만 적용. 체력 비례, 크라켄, 이동속도, 회복은 없다
// 같은 아이템을 여러 개 가져도 효과는 하나만 적용된다
//
// 상태: player.itemState { spellblade: { ready, cooldown }, [번호]: { count, remaining, … } } (바뀔 때마다 새 객체로 교체)
// 추가 피해는 적중 시 피해라 흡혈·모든 피해 흡혈이 적용되고, 치명타는 없다.
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { getItem, changeStat } from './items.js';
import { getChampion } from './champions/index.js';
import { statAtLevel } from './leveling.js';
import { dealItemDamage } from './damage.js';
import { setEffect } from './effects.js';
import { heal } from './combat.js';

const EPSILON = 1e-6;
const ZONE_SLOW_TIME = 0.1; // 서리 영역을 벗어난 뒤 둔화가 남는 시간 (매 틱 새로 건다)

/** 갖고 있는 아이템 중 그 효과가 있는 것 [{ id, data }] (같은 아이템은 한 번만) */
function owned(player, kind) {
  const out = [];
  for (const id of new Set(player.items ?? [])) {
    const data = getItem(id)?.effects?.[kind];
    if (data) out.push({ id, data });
  }
  return out;
}

const setState = (player, key, value) => {
  player.itemState = { ...player.itemState, [key]: value };
};

const isMelee = (player) => getChampion(player.championId).attack.type === 'melee';
/** 근접·원거리에 따라 다른 값 { melee, ranged }, 또는 숫자 하나 */
const byRange = (player, v) => (typeof v === 'number' ? v : isMelee(player) ? v.melee : v.ranged);
/** 레벨에 따라 고르게 오르는 값 [처음, 끝] (levels: 오르기 시작하는 레벨과 끝나는 레벨) */
function byLevel(player, [from, to], [start, end] = [1, 18]) {
  const t = Math.min(Math.max(((player.level ?? 1) - start) / (end - start), 0), 1);
  return from + (to - from) * t;
}

/** 스킬을 썼을 때 (시전이 끝나 발동하기 직전): 주문 검 준비 */
export function onAbilityCast(player) {
  const blade = owned(player, 'spellblade')[0];
  if (!blade) return;
  const st = player.itemState.spellblade;
  if (st?.cooldown > EPSILON && !player.noCooldown) return;
  setState(player, 'spellblade', { ready: blade.data.duration, cooldown: 0 });
}

const bladeReady = (player) => player.itemState?.spellblade?.ready > EPSILON;

/** 아이템 효과로 오르는 추가 공격속도 (attack.js computeAttackSpeed) */
export function itemAttackSpeed(player) {
  if (!player.items) return 0;
  let bonus = 0;
  if (bladeReady(player)) bonus += owned(player, 'spellblade')[0]?.data.attackSpeed ?? 0;
  for (const { id, data } of owned(player, 'rage')) bonus += (player.itemState[id]?.count ?? 0) * data.attackSpeed;
  return bonus;
}

/**
 * 적중 시 효과 (평타·적중 시 스킬의 피해가 들어간 뒤)
 * @param {{ events: object[], zones?: object[] }} ctx  zones: 새로 생긴 영역을 넣을 곳 (update.js)
 */
export function applyItemOnHit(attacker, target, ctx) {
  if (!attacker?.items || attacker.dead) return;
  const isTurret = target.unitType === 'turret';
  const isChampion = target.unitType === 'champion';
  const raw = { physical: 0, magic: 0 };
  let times = 1; // 적중 시 효과를 적용하는 횟수

  // 주문 검
  const blade = bladeReady(attacker) && owned(attacker, 'spellblade')[0];
  if (blade) {
    const d = blade.data;
    raw[d.damageType] += attacker.baseAttackDamage * d.baseAd + attacker.abilityPower * (d.apRatio ?? 0) + attacker.critChance * (d.critFlat ?? 0);
    times += d.extraOnHit ?? 0;
    if (d.mana) restoreMana(attacker, attacker.baseAttackDamage * d.mana.baseAd + attacker.critChance * d.mana.critFlat, ctx);
    if (d.heal) heal(attacker, attacker.abilityPower * d.heal.apRatio + bonusHp(attacker) * d.heal.bonusHp, ctx);
    if (d.frost) ctx.zones?.push({ x: target.x, y: target.y, team: attacker.team, radius: d.frost.radius, slow: d.frost.slow, remaining: d.frost.duration, total: d.frost.duration });
    setState(attacker, 'spellblade', { ready: 0, cooldown: d.cooldown });
  }

  // 구인수: 최대 중첩이면 N번째 적중마다 한 번 더. 그다음 중첩을 쌓는다
  for (const { id, data } of owned(attacker, 'rage')) {
    const st = attacker.itemState[id] ?? { count: 0, hits: 0 };
    let hits = st.count >= data.maxStacks ? st.hits + 1 : 0;
    if (hits >= data.everyHit) {
      times += 1;
      hits = 0;
    }
    setState(attacker, id, { count: Math.min(data.maxStacks, st.count + 1), hits, remaining: data.duration });
  }

  // 추가 피해
  for (const { data } of owned(attacker, 'onHit')) {
    let one = (data.base ?? 0) + attacker.abilityPower * (data.apRatio ?? 0);
    if (data.currentHp && !isTurret) {
      const part = target.hp * byRange(attacker, data.currentHp);
      one += target.unitType === 'minion' ? Math.min(part, data.minionMax) : part;
    }
    raw[data.damageType] += one * times;
  }

  // 크라켄: N번째 적중
  if (!isTurret) {
    for (const { id, data } of owned(attacker, 'thirdHit')) {
      let count = (attacker.itemState[id]?.count ?? 0) + times;
      if (count >= data.hits) {
        count -= data.hits;
        const missing = 1 - target.hp / target.maxHp;
        raw.physical += byLevel(attacker, byRangeList(attacker, data), data.levels) * (1 + data.missingHp * missing);
      }
      setState(attacker, id, { count, remaining: data.window });
    }
  }

  for (const type in raw) dealItemDamage(attacker, target, raw[type], type, ctx);

  if (isTurret) return;
  for (const { id, data } of owned(attacker, 'hitSpeed')) setEffect(attacker, `item${id}`, { kind: 'flat', value: data.moveSpeed, duration: data.duration });
  for (const { data } of owned(attacker, 'reap')) heal(attacker, data.heal * times, ctx);
  if (!isChampion) return;

  // 몰락한 왕의 검: 챔피언을 N번 맞히면 둔화
  for (const { id, data } of owned(attacker, 'slowHit')) {
    const st = attacker.itemState[id];
    if (st?.cooldown > EPSILON) continue;
    const count = (st?.count ?? 0) + times;
    if (count < data.hits) setState(attacker, id, { count, remaining: data.window });
    else {
      setEffect(target, `item${id}`, { kind: 'slow', value: data.slow, duration: data.duration });
      setState(attacker, id, { count: 0, cooldown: data.cooldown });
    }
  }
  // 경계: 빛(저항) → 어둠(관통력) → 빛 …
  for (const { id, data } of owned(attacker, 'lightDark')) {
    const st = attacker.itemState[id] ?? { light: 0, lightTime: 0, dark: 0, darkTime: 0, next: 'light' };
    const next = st.next === 'light'
      ? { ...st, light: Math.min(data.maxStacks, st.light + 1), lightTime: data.duration, next: 'dark' }
      : { ...st, dark: Math.min(data.maxStacks, st.dark + 1), darkTime: data.duration, next: 'light' };
    setLightDark(attacker, id, next, data);
  }
}

const byRangeList = (player, data) => (isMelee(player) ? data.melee : data.ranged);

/** 경계 중첩을 바꾸고 저항·관통력 차이를 적용한다. next가 null이면 모두 없앤다 */
function setLightDark(player, id, next, data) {
  const before = player.itemState[id] ?? {};
  const resist = next?.light ? next.light * byLevel(player, data.resist) : 0;
  const pen = next?.dark ? next.dark * data.pen : 0;
  for (const stat of ['armor', 'magicResist']) changeStat(player, stat, before.resist ?? 0, resist);
  for (const stat of ['armorPen', 'magicPen']) changeStat(player, stat, before.pen ?? 0, pen);
  setState(player, id, next && { ...next, resist, pen });
}

function bonusHp(player) {
  const champ = getChampion(player.championId);
  return Math.max(0, player.maxHp - statAtLevel(champ.maxHp, champ.growth?.maxHp, player.level ?? 1));
}

function restoreMana(player, amount, ctx) {
  const before = player.mana;
  player.mana = Math.min(player.maxMana, player.mana + amount);
  ctx.events.push({ type: 'manaRestore', targetId: player.id, amount: player.mana - before });
}

/** 아이템 상태 하나를 지운다 (능력치를 바꿔 둔 것은 되돌린다) */
function dropState(player, key) {
  if (player.itemState[key]?.next) setLightDark(player, key, null, { resist: [0, 0], pen: 0 });
  const { [key]: _gone, ...rest } = player.itemState;
  player.itemState = rest;
}

/** 매 틱: 남은 시간 감소, 끝난 중첩과 팔아 버린 아이템의 상태 지우기 */
export function tickItemEffects(player, dt) {
  for (const key in player.itemState) {
    const st = player.itemState[key];
    if (key === 'spellblade') {
      const next = { ready: Math.max(0, st.ready - dt), cooldown: Math.max(0, st.cooldown - dt) };
      if (!owned(player, 'spellblade').length || (next.ready <= EPSILON && next.cooldown <= EPSILON)) dropState(player, key);
      else setState(player, key, next);
      continue;
    }
    if (!player.items.includes(Number(key))) {
      dropState(player, key);
      continue;
    }
    if (st.next) {
      const lightTime = Math.max(0, st.lightTime - dt);
      const darkTime = Math.max(0, st.darkTime - dt);
      const next = { ...st, lightTime, darkTime, light: lightTime > EPSILON ? st.light : 0, dark: darkTime > EPSILON ? st.dark : 0 };
      if (!next.light && !next.dark) dropState(player, key);
      else setLightDark(player, key, next, getItem(key).effects.lightDark);
      continue;
    }
    const remaining = Math.max(0, (st.remaining ?? 0) - dt);
    const cooldown = Math.max(0, (st.cooldown ?? 0) - dt);
    if (remaining <= EPSILON && cooldown <= EPSILON) dropState(player, key);
    else setState(player, key, { ...st, remaining, cooldown });
  }
}

/** 죽었을 때: 모든 아이템 상태를 지운다 */
export function clearItemState(player) {
  for (const key in player.itemState) dropState(player, key);
}

/** 미니언 막타: 수확의 낫 골드. 중첩은 player.itemStacks에 남아 다시 사도 이어진다 */
export function onMinionKill(player, minion, ctx) {
  for (const { id, data } of owned(player, 'reap')) {
    const count = player.itemStacks[id] ?? 0;
    if (count >= data.maxKills) continue;
    player.itemStacks = { ...player.itemStacks, [id]: count + 1 };
    const amount = data.gold + (count + 1 === data.maxKills ? data.bonusGold : 0);
    player.gold += amount;
    ctx.events.push({ type: 'gold', targetId: player.id, amount, x: minion.x, y: minion.y - 40 });
  }
}

/** 영역(얼어붙은 건틀릿의 서리): 시간 감소, 안에 있는 적 둔화. 남은 영역 목록을 돌려준다 */
export function updateZones(zones, players, minions, dt) {
  const left = zones.map((z) => ({ ...z, remaining: z.remaining - dt })).filter((z) => z.remaining > EPSILON);
  for (const m of Object.values(minions)) m.zoneSlow = 0;
  for (const z of left) {
    const inside = (u) => u.team !== z.team && u.hp > 0 && Math.hypot(u.x - z.x, u.y - z.y) <= z.radius + u.gameplayRadius;
    for (const p of Object.values(players)) if (inside(p)) setEffect(p, 'frost', { kind: 'slow', value: z.slow, duration: ZONE_SLOW_TIME });
    for (const m of Object.values(minions)) if (inside(m)) m.zoneSlow = Math.max(m.zoneSlow, z.slow);
  }
  return left;
}

/** 아이템 칸 표시: { ready: 다음 적중에 발동, cooldown: 남은 초, count: 중첩 } 없으면 null */
export function itemBadge(player, id) {
  if (player.itemBadges) return player.itemBadges[id] ?? null; // 온라인: 서버가 계산해서 보낸 값
  const fx = getItem(id)?.effects;
  if (!fx) return null;
  if (fx.reap) return { count: player.itemStacks?.[id] ?? 0 };
  const st = fx.spellblade ? player.itemState?.spellblade : player.itemState?.[id];
  if (!st) return null;
  if (st.next) return { count: st.light + st.dark };
  if (st.cooldown > EPSILON) return { cooldown: st.cooldown };
  if (fx.spellblade) return st.ready > EPSILON ? { ready: true } : null;
  if (fx.thirdHit && st.count >= fx.thirdHit.hits - 1) return { count: st.count, ready: true };
  return st.count ? { count: st.count } : null;
}

/** 표시할 것이 있는 아이템의 칸 표시 { [번호]: badge }. 하나도 없으면 null */
export function itemBadges(player) {
  const out = {};
  for (const id of new Set(player.items)) {
    const badge = itemBadge(player, id);
    if (badge) out[id] = badge;
  }
  return Object.keys(out).length ? out : null;
}
