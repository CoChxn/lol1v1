// 아이템 고유 효과 검사 (4-3b부터). check.js가 부른다. 단계마다 묶음 하나.
import { createGameState as createRealGameState, addPlayer } from '../state.js';
import { createLaneMap } from '../map.js';
import { createPlayer } from '../player.js';
import { update } from '../update.js';
import { CHAMPIONS } from '../champions/index.js';
import { ITEMS, changeStat, buyItem, sellItem, undoShop, buyBlockReason, addItemStacks } from '../items.js';
import { dealAttackDamage, dealSkillDamage, dealItemDamage } from '../damage.js';
import { applyItemOnHit, onAbilityCast, onAttackLaunch, onSkillLanded, itemAttackSpeed, updateZones, itemBadge } from '../itemEffects.js';
import { deriveStats, tickItemPassives, trackMovement, updateItemFlags, recordItemCombat, onTakedown, onItemDeath, onUnitKill, onLevelUp, onManaSpent, blockSpell, startStasis } from '../itemPassive.js';
import { tickBurns, slowUnit, onImmobilize } from '../itemDamage.js';
import { useItem, useBlockReason } from '../itemActive.js';
import { getBuff, setBuff, tickBuffs } from '../buffs.js';
import { heal, addShield, totalShield, tickShields } from '../combat.js';
import { computeAttackSpeed, attackRange } from '../attack.js';
import { computeMoveSpeed } from '../movement.js';
import { skillCooldown, skillManaCost, getSkillData } from '../skills.js';
import { applyCC, hasCC } from '../cc.js';
import { updateDeaths } from '../death.js';

const DT = 1 / 30;
const map = createLaneMap({ angle: 0, margin: 0 });
const eq = (v, e, msg, tol = 1e-6) => {
  if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
};
const ok = (v, msg) => {
  if (!v) throw new Error(msg);
};
const pad = (ids) => [...ids, 0, 0, 0, 0, 0, 0].slice(0, 6);
/** 효과만 보는 챔피언: 능력치는 그대로 두고 아이템 번호만 */
const hero = (ids = [], over = {}) => ({ ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: 0, y: 0 }), hpRegen: 0, items: pad(ids), ...over });
const target = (ids = [], over = {}) => ({ ...createPlayer({ id: 'b', name: 'B', team: 'red', x: 300, y: 0 }), maxHp: 1000, hp: 1000, armor: 0, magicResist: 0, hpRegen: 0, items: pad(ids), ...over });
const minion = (id, x, y = 0, over = {}) => ({ id, team: 'red', unitType: 'minion', minionType: 'melee', x, y, hp: 500, maxHp: 500, armor: 0, magicResist: 0, gameplayRadius: 48, pathingRadius: 35, targetable: true, marks: [], ...over });
/** 능력치까지 적용한 챔피언 */
const geared = (ids, over = {}) => {
  const p = hero(ids, over);
  for (const id of ids) for (const stat in ITEMS[id].stats) changeStat(p, stat, 0, ITEMS[id].stats[stat]);
  deriveStats(p);
  p.hp = over.hp ?? p.maxHp;
  p.mana = over.mana ?? p.maxMana;
  deriveStats(p); // 잃은 체력에 따른 것까지
  return p;
};
const ctxOf = (...units) => ({ events: [], zones: [], shots: [], rng: { seed: 1 }, time: 100, units: Object.fromEntries(units.map((u) => [u.id, u])) });
/** 들어간 피해 */
const lost = (t, fn) => {
  const before = t.hp;
  fn();
  return before - t.hp;
};
const swing = (a, t, ctx = ctxOf(a, t), hit = {}) => lost(t, () => dealAttackDamage(a, t, { raw: 100, crit: false, critDamage: 2, ...hit }, ctx));
const spell = (a, t, ctx = ctxOf(a, t), type = 'magic', skill = 'Q', raw = 100) => lost(t, () => dealSkillDamage(a, t, raw, type, skill, ctx));
/** seconds초 동안 아이템 시간 진행 */
const wait = (seconds, ctx, ...players) => {
  for (let t = 0; t < Math.round(seconds / DT); t++) {
    for (const p of players) {
      tickItemPassives(p, map, DT, ctx);
      tickShields(p, DT);
    }
    tickBurns(ctx.units, ctx.units, DT, ctx);
    ctx.time += DT;
  }
};
const melee = (fn) => {
  const atk = CHAMPIONS.ranger.attack;
  const before = atk.type;
  atk.type = 'melee';
  try {
    fn();
  } finally {
    if (before === undefined) delete atk.type;
    else atk.type = before;
  }
};
const GROUPS = [];

// ---------- 4-3b: 평타 강화 ----------
function attackItems() {
  // 새총: 챔피언을 맞히면 40, 40초마다, 평타마다 1초 줄어듦
  let a = hero([3144]);
  let t = target();
  eq(swing(a, t), 140, '정찰병의 새총');
  eq(a.timers.firstHit3144, 39, '새총 대기시간 (발동한 평타도 1초 줄임)');
  eq(swing(a, t), 100, '새총 대기 중');
  eq(a.timers.firstHit3144, 38, '새총: 평타마다 1초');

  // 루난: 사거리 안의 다른 적 둘에게 65%, 표식·대상 제외
  a = hero([3085], { attackDamage: 100 });
  t = target();
  const ctx = ctxOf(a, t, minion('m1', 200), minion('m2', 0, 300), minion('m3', 500), minion('m4', 3000));
  onAttackLaunch(a, t, { raw: 100, crit: false, critDamage: 2 }, ctx);
  ok(ctx.shots.length === 2 && ctx.shots[0].targetId === 'm1' && ctx.shots[1].targetId === 'm2', '루난의 탄환 대상이 잘못됐습니다');
  eq(ctx.shots[0].hit.raw, 65, '루난의 탄환 피해');
  ok(buyBlockReason({ ...hero(), dead: true, gold: 9999 }, 3085, map) === null, '원거리 챔피언이 루난을 못 삽니다');
  melee(() => ok(buyBlockReason({ ...hero(), dead: true, gold: 9999 }, 3085, map) === 'melee', '근접 챔피언이 루난을 살 수 있습니다'));

  // 충전: 24만큼 움직일 때마다 1, 평타마다 6 (스태틱은 +9)
  a = hero([3094]);
  trackMovement(a, 48);
  eq(a.energy, 2, '이동 충전');
  swing(a, target());
  eq(a.energy, 8, '평타 충전');
  a = hero([3087]);
  swing(a, target());
  eq(a.energy, 15, '스태틱 평타 충전');
  // 고속 연사포: 사거리 +35% (최대 150)
  a = hero([3094], { energy: 100 });
  updateItemFlags(a);
  eq(attackRange(a), 700, '고속 연사포 사거리');
  eq(swing(a, target()), 140, '고속 연사포 피해');
  eq(a.energy, 6, '발동하면 충전이 비고 다시 쌓임');
  // 폭풍갈퀴, 스태틱(번개 4명·미니언 90), 벼락폭풍검(원거리 현재 체력 7%, 관통력 12, 스킬로도 발동)
  a = hero([3095], { energy: 100 });
  eq(swing(a, target()), 200, '폭풍갈퀴');
  ok(a.effects.some((e) => e.source === 'bolt' && e.value === 0.45), '폭풍갈퀴 이동속도');
  a = hero([3087], { energy: 100 });
  t = target();
  const ms = [minion('m1', 500), minion('m2', 700), minion('m3', 900), minion('m4', 1100)];
  eq(swing(a, t, ctxOf(a, t, ...ms)), 160, '스태틱 첫 대상');
  ok(ms.map((m) => 500 - m.hp).join() === '90,90,90,0', `스태틱 번개: ${ms.map((m) => 500 - m.hp)}`);
  a = hero([6699], { energy: 100 });
  eq(swing(a, target()), 163, '벼락폭풍검 (남은 체력 900의 7%)');
  deriveStats(a);
  eq(a.lethality, 12, '벼락폭풍검 관통력');
  a = hero([6699], { energy: 100 });
  eq(spell(a, target()), 163, '벼락폭풍검: 스킬로 발동');
  // 충전 아이템 둘이면 한꺼번에
  a = hero([3094, 3095], { energy: 100 });
  eq(swing(a, target()), 240, '충전 효과 함께 발동');

  // 윤 탈: 평타마다 치명타 0.2%, 챔피언을 때리면 공격속도 30%
  a = hero([3032]);
  onAttackLaunch(a, target(), { raw: 100, crit: false, critDamage: 2 }, ctxOf(a));
  eq(a.critChance, 0.002, '윤 탈 치명타');
  ok(a.effects.some((e) => e.source === 'flurry' && e.value === 0.3), '윤 탈 공격속도');
  addItemStacks(a, 3032, 999);
  eq(a.critChance, 0.25, '윤 탈 최대');
  swing(a, target(), undefined, { crit: true });
  eq(a.timers.flurry, 28, '윤 탈: 치명타면 2초 줄어듦');

  // 나보리: 기본 스킬만 남은 쿨타임 15% 감소
  a = hero([6675]);
  for (const k of ['Q', 'R']) a.skills[k].cooldown = 10;
  swing(a, target());
  ok(a.skills.Q.cooldown === 8.5 && a.skills.R.cooldown === 10, '나보리 명멸검');

  // 악마사냥꾼: 궁극기 뒤 평타 3번 치명타(80%), 이미 치명타면 고정 피해 15%
  a = hero([2512]);
  eq(skillCooldown(a, getSkillData(a, 'R'), 1), (120 * 100) / 130, '궁극기 가속');
  eq(skillCooldown(a, getSkillData(a, 'Q'), 1), 5.5, '궁극기 가속은 Q에 안 붙음');
  onAbilityCast(a, 'Q');
  ok(!getBuff(a, 'barrage'), 'Q로 발동했습니다');
  onAbilityCast(a, 'R');
  eq(itemAttackSpeed(a), 0.5, '악마사냥꾼 공격속도');
  let hit = { raw: 100, crit: false, critDamage: 2 };
  onAttackLaunch(a, target(), hit, ctxOf(a));
  ok(hit.crit && Math.abs(hit.critDamage - 1.6) < 1e-9, '악마사냥꾼 치명타');
  hit = { raw: 100, crit: true, critDamage: 2 };
  onAttackLaunch(a, target(), hit, ctxOf(a));
  eq(swing(a, target(), undefined, hit), 230, '악마사냥꾼 고정 피해');
  onAttackLaunch(a, target(), { raw: 1, crit: false }, ctxOf(a));
  eq(itemAttackSpeed(a), 0, '세 번 쓰면 끝');

  // 선체파괴자: 5번째 적중 (원거리 기본 공격력 84% + 체력 3.5%), 대포 미니언 강화
  a = hero([3181]);
  t = target();
  const each = [1, 2, 3, 4, 5].map(() => swing(a, t));
  ok(each.slice(0, 4).every((d) => d === 100), '선체파괴자 4번째까지');
  eq(each[4], 100 + a.baseAttackDamage * 0.84 + a.maxHp * 0.035, '선체파괴자 5번째');
  const cannon = minion('c', 100, 0, { team: 'blue', minionType: 'cannon' });
  tickItemPassives(a, map, DT, ctxOf(a, cannon));
  eq(cannon.resistBonus, 35, '대포 미니언 강화');

  // 강철심장: 3초 충전 뒤 70 + 체력 6%, 10%를 최대 체력으로
  a = hero([3084]);
  t = target();
  let c = ctxOf(a, t);
  wait(2.8, c, a);
  eq(swing(a, t, c), 100, '강철심장 충전 전');
  wait(0.3, c, a);
  eq(swing(a, t, c), 100 + 70 + a.baseAttackDamage * 0 + 600 * 0.06, '강철심장');
  eq(a.maxHp, 611, '강철심장 최대 체력 (106의 10%)');
  wait(3.5, c, a);
  eq(swing(a, t, c), 100, '강철심장: 같은 대상 30초');
  ok(a.gameplayRadius > 65, '강철심장 몸 크기');

  // 망자의 갑옷: 움직인 거리 1000에 이동속도 20, 다음 평타에 40 + 기본 공격력
  a = hero([3742]);
  for (let i = 0; i < 10; i++) trackMovement(a, 100);
  deriveStats(a);
  eq(a.itemMoveSpeed, 20, '망자의 갑옷 이동속도');
  eq(swing(a, target()), 140 + a.baseAttackDamage, '망자의 갑옷');
  eq(a.momentum, 0, '망자의 갑옷 초기화');

  // 갈라진 하늘: 첫 평타 치명타(80%) + 회복, 넘치면 보호막
  a = hero([6610], { hp: 300 });
  hit = { raw: 100, crit: false, critDamage: 2 };
  t = target();
  onAttackLaunch(a, t, hit, ctxOf(a));
  eq(swing(a, t, undefined, hit), 160, '갈라진 하늘 피해');
  eq(a.hp, 300 + a.baseAttackDamage * 0.45 + 300 * 0.04, '갈라진 하늘 회복');
  a = hero([6610]);
  hit = { raw: 100, crit: false, critDamage: 2 };
  onAttackLaunch(a, t, hit, ctxOf(a));
  swing(a, t, undefined, hit);
  eq(totalShield(a), a.baseAttackDamage * 0.45, '갈라진 하늘 보호막');

  // C44: 거리 500에서 +10%, 처치 뒤 사거리 +100
  a = hero([2523]);
  eq(swing(a, target([], { x: 500 })), 110, 'C44 먼 거리');
  eq(swing(a, target([], { x: 250 })), 105, 'C44 중간 거리');
  onTakedown(a, target(), true, ctxOf(a));
  updateItemFlags(a);
  eq(attackRange(a), 650, 'C44 사거리');
  return '새총, 루난 탄환 2개, 충전 4종, 윤 탈, 나보리, 악마사냥꾼, 선체파괴자, 강철심장, 망자의 갑옷, 갈라진 하늘, C44';
}
GROUPS.push(['아이템 평타 강화', attackItems]);

// ---------- 4-4: 스킬 피해와 디버프 ----------
function spellItems() {
  // 치유 감소 40%, 3초. 피해 종류가 맞아야 한다
  let t = target([], { hp: 500 });
  spell(hero([3123]), t);
  ok(!getBuff(t, 'wounds'), '마법 피해에 처형인의 대검이 발동했습니다');
  swing(hero([3123]), t);
  t.hp = 500;
  heal(t, 100);
  eq(t.hp, 560, '치유 감소');
  for (const id of [3916, 3165]) {
    t = target();
    spell(hero([id]), t);
    ok(getBuff(t, 'wounds'), `${ITEMS[id].name} 치유 감소`);
  }
  // 덤불 조끼·가시 갑옷: 맞으면 되돌려준다
  let a = hero([], { magicResist: 0 });
  t = target([3075], { armor: 124 });
  const bonusArmor = 124 - 24;
  swing(a, t);
  eq(600 - a.hp, 20 + bonusArmor * 0.1, '가시 갑옷');
  ok(getBuff(a, 'wounds'), '가시 갑옷 치유 감소');

  // 라바돈: 총 주문력 +30%. 사고팔아도 그대로
  a = geared([3089]);
  eq(a.abilityPower, 130 * 1.3, '라바돈의 죽음모자');
  deriveStats(a);
  eq(a.abilityPower, 169, '라바돈: 다시 계산해도 같음');

  // 사라진 양피지: 레벨 업 때 최대 마나 20%를 3초에
  a = hero([3802], { mana: 0, manaRegen: 0 });
  onLevelUp(a);
  wait(3.1, ctxOf(a), a);
  eq(a.mana, a.maxMana * 0.2, '사라진 양피지', 1);

  // 화상: 운명의 재 5/초 3초, 리안드리 최대 체력 2%/초, 어둠불꽃 20 + 2% + 주문력 4%
  a = hero([2508]);
  t = target();
  let c = ctxOf(a, t);
  spell(a, t, c);
  wait(3.2, c);
  eq(1000 - t.hp, 115, '운명의 재');
  a = hero([6653]);
  t = target();
  c = ctxOf(a, t);
  spell(a, t, c);
  wait(3.2, c);
  eq(1000 - t.hp, 160, '리안드리의 고통');
  a = geared([2503]);
  t = target();
  c = ctxOf(a, t);
  spell(a, t, c);
  deriveStats(a);
  eq(a.abilityPower, 80 * 1.04, '어둠불꽃 주문력');
  wait(3.2, c);
  eq(1000 - t.hp, 100 + (20 + 80 * 0.02) * 3, '어둠불꽃 횃불', 0.01);
  // 평타는 화상을 걸지 않는다
  t = target();
  swing(hero([2508]), t);
  ok(!t.burns, '평타가 화상을 걸었습니다');

  // 전투 중 피해 증가: 매초 2% (가면 3번, 균열 4번 + 흡혈 6%)
  a = hero([4633]);
  t = target();
  setBuff(a, 'champCombat', { elapsed: 2.5, remaining: 5 });
  eq(spell(a, t), 104, '균열 생성기 2초');
  setBuff(a, 'champCombat', { elapsed: 9, remaining: 5 });
  eq(spell(a, t), 108, '균열 생성기 최대');
  deriveStats(a);
  eq(a.omnivamp, 0.06, '균열 생성기 흡혈');
  a = geared([4633]);
  eq(a.abilityPower, ITEMS[4633].stats.abilityPower + ITEMS[4633].stats.maxHp * 0.02, '균열 생성기 주문력');

  // 저항 감소: 칠흑의 양날 도끼 6% × 5, 핏빛 저주 7.5% × 4 (평타 제외)
  a = hero([3071]);
  t = target([], { armor: 100, hp: 5000, maxHp: 5000 });
  eq(swing(a, t), 50, '양날 도끼 첫 타');
  for (let i = 0; i < 5; i++) swing(a, t);
  eq(getBuff(t, 'carve').stacks, 5, '양날 도끼 중첩');
  eq(swing(a, t), 10000 / 170, '양날 도끼 최대');
  ok(a.effects.some((e) => e.source === 'fervor' && e.value === 20), '양날 도끼 이동속도');
  a = hero([8010]);
  t = target([], { magicResist: 100, hp: 5000, maxHp: 5000 });
  for (let i = 0; i < 5; i++) spell(a, t);
  eq(spell(a, t), 10000 / 170, '핏빛 저주 최대');

  // 심연의 가면: 700 안 챔피언에게 마법 피해 +12%
  a = hero([8020]);
  eq(spell(a, target()), 112, '심연의 가면');
  eq(spell(a, target([], { x: 800 })), 100, '심연의 가면 밖');

  // 악의: 궁극기로 맞힌 자리에 안개. 초당 60, 마법 저항력 -10
  a = hero([3118]);
  t = target([], { magicResist: 10, maxHp: 1000 });
  c = ctxOf(a, t);
  spell(a, t, c, 'magic', 'Q');
  ok(!c.zones.length, 'Q가 안개를 만들었습니다');
  spell(a, t, c, 'magic', 'R');
  ok(c.zones.length === 1 && c.zones[0].kind === 'hatefog', '악의 안개');
  t.hp = 1000;
  let zones = c.zones;
  for (let i = 0; i < 91; i++) zones = updateZones(zones, { a, b: t }, {}, DT, c);
  eq(1000 - t.hp, 180, '악의 안개 피해 (저항 0)');
  ok(!zones.length, '안개가 끝나지 않았습니다');

  // 루덴: 대상 + 주변. 남은 메아리는 20%씩
  a = hero([6655], { abilityPower: 100 });
  t = target();
  eq(spell(a, t), 100 + 80 * 2, '루덴 혼자 (80 × (1 + 5 × 20%))');
  eq(spell(a, t), 100, '루덴 대기 중');
  a = hero([6655]);
  t = target();
  const ms = [minion('m1', 400), minion('m2', 500)];
  eq(spell(a, t, ctxOf(a, t, ...ms)), 100 + 75 * 1.6, '루덴 주변 둘');
  eq(500 - ms[0].hp, 75, '루덴 미니언');

  // 폭풍 쇄도: 2.5초 안에 25% → 2초 뒤 125 + 10%
  a = hero([4646], { abilityPower: 100 });
  t = target();
  c = ctxOf(a, t);
  spell(a, t, c, 'magic', 'Q', 200);
  ok(!t.burns, '폭풍 쇄도가 너무 일찍 발동했습니다');
  spell(a, t, c, 'magic', 'W', 60);
  t.hp = 1000;
  wait(1.9, c);
  eq(t.hp, 1000, '폭풍 쇄도 지연');
  wait(0.2, c);
  eq(1000 - t.hp, 135, '폭풍 쇄도');
  // 먼저 죽으면 주변에 터진다
  a = hero([4646]);
  t = target();
  const near = minion('m1', 500);
  c = ctxOf(a, t, near);
  spell(a, t, c, 'magic', 'R', 1000);
  updateDeaths({ a, b: t }, c.events, 100, c);
  eq(500 - near.hp, 125, '폭풍 쇄도 폭발');

  // 그림자불꽃 40% 아래 +20% (물리 제외), 도미닉 (추가 체력 400 → 4%), 징수의 총
  a = hero([4645]);
  eq(spell(a, target([], { hp: 399 })), 120, '그림자불꽃');
  eq(spell(a, target([], { hp: 401 })), 100, '그림자불꽃 40% 위');
  eq(swing(a, target([], { hp: 399 })), 100, '그림자불꽃 물리');
  eq(swing(hero([3036]), target()), 104, '도미닉 경의 인사');
  a = hero([6676]);
  t = target([], { hp: 149 });
  swing(a, t);
  eq(t.hp, 0, '징수의 총 처형');
  t = target([], { hp: 151 });
  swing(a, t);
  eq(t.hp, 51, '징수의 총 5% 위');
  const gold = a.gold;
  onTakedown(a, t, true, ctxOf(a));
  eq(a.gold - gold, 25, '징수의 총 골드');

  // 쇼진: 스킬마다 3% (4번), 기본 스킬 가속 25
  a = hero([3161]);
  t = target([], { hp: 5000, maxHp: 5000 });
  eq(spell(a, t), 100, '쇼진 첫 스킬');
  for (let i = 0; i < 4; i++) spell(a, t);
  eq(spell(a, t), 112, '쇼진 최대');
  eq(skillCooldown(a, getSkillData(a, 'Q'), 1), 4.4, '쇼진 스킬 가속');
  eq(skillCooldown(a, getSkillData(a, 'R'), 1), 120, '쇼진: 궁극기 제외');

  // 둔화: 라일라이 항상, 세릴다 50% 아래
  t = target();
  spell(hero([3116]), t);
  ok(t.effects.some((e) => e.kind === 'slow' && e.value === 0.3), '라일라이 둔화');
  t = target();
  spell(hero([6694]), t);
  ok(!t.effects.length, '세릴다: 체력이 많은데 둔화');
  t.hp = 400;
  spell(hero([6694]), t);
  ok(t.effects.length === 1, '세릴다 둔화');
  const m = minion('m1', 200);
  spell(hero([3116]), m);
  eq(m.itemSlow.value, 0.3, '라일라이 미니언 둔화');

  // 지평선: 600 이상에서 6초 보임. 요새파괴자, 독사의 송곳니, 우주의 추진력
  t = target([], { x: 650 });
  spell(hero([4628]), t);
  eq(t.revealed, 6, '지평선의 초점');
  a = hero([2520], { lethality: 20 });
  t = target();
  eq(spell(a, t), 100 + 15 + 20 * 0.75, '요새파괴자');
  onTakedown(a, t, true, ctxOf(a));
  const tower = { ...minion('tw', 300), unitType: 'turret', hp: 5000, maxHp: 5000 };
  c = ctxOf(a, tower);
  applyItemOnHit(a, tower, c);
  wait(3.1, c);
  eq(5000 - tower.hp, 240 + 20 * 20, '요새파괴자 포탑');
  a = hero([6695]);
  t = target();
  addShield(t, 300, 10);
  swing(a, t);
  eq(totalShield(t), 300 * 0.65 - 100, '독사의 송곳니', 100); // 피해가 먼저, 남은 보호막이 줄어든다
  addShield(t, 100, 10, { key: 'new' });
  eq(t.shields.at(-1).amount, 65, '독사의 송곳니: 새 보호막');
  a = hero([4629]);
  spell(a, target());
  ok(a.effects.some((e) => e.source === 'spelldance'), '우주의 추진력');
  // 마법공학 교류 발전기
  eq(spell(hero([3145]), target()), 165, '마법공학 교류 발전기');
  return '치유 감소, 화상, 전투 중 피해, 저항 감소, 안개, 메아리, 폭풍 쇄도, 처형, 둔화, 보호막 감소, 라바돈, 가시 갑옷';
}
GROUPS.push(['아이템 스킬 피해와 디버프', spellItems]);

// ---------- 4-5: 방어 ----------
function defenseItems() {
  const enemy = () => hero([], { id: 'a' });
  // 도란의 투구·반지·방패: 미니언 평타 +5
  eq(swing(hero([1120]), minion('m', 200)), 105, '도란의 투구');
  eq(swing(hero([1120]), target()), 100, '도란의 투구: 챔피언');
  // 도란의 방패: 5초마다 4, 맞은 뒤 8초 동안 잃은 체력에 따라
  let p = target([1054], { hp: 250 });
  let c = ctxOf(p);
  wait(5, c, p);
  eq(p.hp, 254, '도란의 방패 기본 회복', 0.01);
  p = target([1054], { hp: 250 });
  c = ctxOf(p, enemy());
  c.events.push({ type: 'damage', amount: 1, raw: 1, damageType: 'physical', targetId: 'b', sourceId: 'a' });
  recordItemCombat({ a: enemy(), b: p }, c);
  c.events = [];
  wait(8, c, p);
  ok(p.hp > 250 + 6.4 + 27 && p.hp < 250 + 6.4 + 31, `도란의 방패 맞은 뒤 회복: ${p.hp - 250}`);

  // 파수꾼의 갑옷: 평타 -15 (최대 20%), 스킬은 그대로
  eq(swing(enemy(), target([3082])), 85, '파수꾼의 갑옷');
  eq(lost((p = target([3082])), () => dealAttackDamage(enemy(), p, { raw: 50, crit: false }, ctxOf(p))), 40, '파수꾼의 갑옷 최대 20%');
  eq(spell(enemy(), target([3082])), 100, '파수꾼의 갑옷: 스킬');

  // 불사르기: 맞은 뒤 3초 동안 0.5초마다 (공허한 광휘: 미니언 +25%, 처치하면 폭발)
  p = target([3068], { maxHp: 1600, hp: 1600 });
  const foe = hero([], { x: 300, magicResist: 0 });
  const m = minion('m', 300, 100, { team: 'blue' });
  c = ctxOf(p, foe, m);
  wait(1, c, p);
  eq(foe.hp, 600, '불사르기: 싸우기 전');
  setBuff(p, 'immolate', { remaining: 3 });
  wait(0.95, c, p);
  eq(600 - foe.hp, 20 + 1000 * 0.01, '태양불꽃 방패 초당');
  eq(500 - m.hp, 30 * 1.6, '태양불꽃: 미니언 +60%');
  p = target([6664], { maxHp: 1100 });
  const m2 = minion('m2', 300, 100, { team: 'blue' });
  onUnitKill(p, m, ctxOf(p, m2));
  eq(500 - m2.hp, 30 + 500 * 0.02, '공허한 광휘 폭발');

  // 생명선: 체력 30% 아래로 떨어질 피해면 먼저 보호막
  p = target([6673], { hp: 350, level: 18 });
  eq(swing(enemy(), p), 0, '불멸의 철갑궁');
  eq(totalShield(p), 460, '철갑궁 보호막 (560 - 100)');
  p.shields = [];
  eq(swing(enemy(), p), 100, '생명선 대기 중');
  p = target([3155], { hp: 350 });
  eq(swing(enemy(), p), 100, '주문포식자: 물리 피해엔 발동 안 함');
  p = target([3155], { hp: 350 });
  eq(spell(enemy(), p), 17, '주문포식자 (1레벨 83)');
  // 스테락: 추가 체력 60%, 4.5초 동안 줄어든다. 기본 공격력 45%
  p = geared([3053], { hp: 200 });
  eq(p.attackDamage, p.baseAttackDamage * 1.45, '스테락 공격력');
  swing(target([], { attackDamage: 60 }), p, ctxOf(p), { raw: 1 });
  const s0 = totalShield(p);
  eq(s0, ITEMS[3053].stats.maxHp * 0.6, '스테락 보호막', 1.1);
  for (let i = 0; i < 68; i++) tickShields(p, DT);
  ok(totalShield(p) < s0 * 0.52 && totalShield(p) > s0 * 0.45, `스테락 보호막이 줄지 않습니다: ${totalShield(p)}`);
  // 맬모셔스: 보호막 150 + 추가 공격력, 흡혈 10%
  p = target([3156], { hp: 310, attackDamage: 60 });
  spell(enemy(), p, undefined, 'magic', 'Q', 20);
  eq(totalShield(p), 130, '맬모셔스 보호막');
  deriveStats(p);
  eq(p.omnivamp, 0.1, '맬모셔스 흡혈');
  // 원형질: 최대 체력 200, 회복 200, 이동속도, 강인함
  p = target([2525], { hp: 350 });
  c = ctxOf(p);
  swing(enemy(), p, c);
  deriveStats(p);
  eq(p.maxHp, 1200, '원형질 최대 체력');
  eq(p.tenacity, 0.25, '원형질 강인함');
  wait(5.1, c, p);
  eq(p.maxHp, 1000, '원형질 끝');
  // 생명선 계열은 하나만 살 수 있다
  p = { ...hero([3053]), dead: true, gold: 9999 };
  ok(buyBlockReason(p, 6673, map) === 'group', '생명선 아이템을 둘 살 수 있습니다');

  // 주문 보호막: 스킬 한 번. 대기 중 챔피언에게 맞으면 처음부터
  p = target([3102]);
  c = ctxOf(p);
  ok(blockSpell(p, c) && !blockSpell(p, c), '밴시의 장막');
  ok(c.events[0].type === 'spellBlocked', '막음 표시');
  wait(10, c, p);
  eq(p.timers.annul, 30, '밴시 대기시간', 0.01);
  c.events = [{ type: 'damage', amount: 5, raw: 5, damageType: 'magic', targetId: 'b', sourceId: 'a' }];
  recordItemCombat({ a: enemy(), b: p }, c);
  eq(p.timers.annul, 40, '밴시: 맞으면 처음부터');

  // 수호 천사: 죽지 않고 4초 경직 → 기본 체력 50%, 마나 가득
  p = target([3026], { hp: 0, mana: 5 });
  c = ctxOf(p);
  updateDeaths({ a: enemy(), b: p }, [], 100, c);
  ok(!p.dead && p.stasis && p.targetable === false, '수호 천사가 발동하지 않았습니다');
  ok(!applyCC(p, { kind: 'stun', duration: 1 }, c) && !hasCC(p, 'stun'), '경직 중 기절');
  wait(4.1, c, p);
  ok(!p.stasis && p.targetable, '수호 천사 경직이 끝나지 않습니다');
  eq(p.hp, 300, '수호 천사 체력', 1);
  eq(p.mana, p.maxMana, '수호 천사 마나');
  p.hp = 0;
  updateDeaths({ a: enemy(), b: p }, [], 110, c);
  ok(p.dead, '수호 천사가 두 번 발동했습니다');

  // 정령의 형상 +25%, 치유 감소와 곱
  p = target([3065], { hp: 500 });
  heal(p, 100);
  eq(p.hp, 625, '정령의 형상');
  // 케이닉: 마법 보호막은 마법만
  p = target([2504]);
  c = ctxOf(p);
  wait(0.1, c, p);
  eq(totalShield(p), 150, '케이닉 루컨');
  eq(swing(enemy(), p), 100, '케이닉: 물리는 그대로');
  eq(spell(enemy(), p), 0, '케이닉: 마법은 막음');

  // 끝없는 절망: 4초마다 추가 체력 3%, 그 250% 회복
  p = target([2502], { maxHp: 1600, hp: 1000 });
  const near = hero([], { x: 100, magicResist: 0 });
  c = ctxOf(p, near);
  setBuff(p, 'champCombat', { elapsed: 0, remaining: 60 });
  wait(4.05, c, p);
  eq(600 - near.hp, 30, '끝없는 절망');
  eq(p.hp, 1075, '끝없는 절망 회복');

  // 얼어붙은 심장: 공격속도 -20%
  p = target([3110]);
  const slow = hero([], { x: 100 });
  const before = computeAttackSpeed(slow);
  tickItemPassives(p, map, DT, ctxOf(p, slow));
  eq(computeAttackSpeed(slow), before * 0.8, '얼어붙은 심장');

  // 대자연의 힘: 마법 8번 → +70, 이동속도 6%. 해신 작쇼: 5초 → 추가 저항 30%
  p = geared([4401]);
  const mr = p.magicResist;
  for (let i = 0; i < 8; i++) {
    c = ctxOf(p);
    c.events = [{ type: 'damage', amount: 5, raw: 5, damageType: 'magic', targetId: 'a', sourceId: 'b' }];
    recordItemCombat({ a: p, b: target() }, c);
  }
  deriveStats(p);
  eq(p.magicResist, mr + 70, '대자연의 힘');
  p = geared([6665]);
  const armor = p.armor;
  setBuff(p, 'champCombat', { elapsed: 5, remaining: 5 });
  deriveStats(p);
  eq(p.armor, armor + ITEMS[6665].stats.armor * 0.3, '해신 작쇼');

  // 죽음의 무도: 원거리 10%는 3초에 걸쳐. 처치하면 사라지고 회복
  p = target([6333], { attackDamage: 160 });
  p.attackDamage = p.baseAttackDamage + 100;
  c = ctxOf(p);
  eq(swing(enemy(), p, c), 90, '죽음의 무도 바로');
  wait(3.1, c);
  eq(p.hp, 900, '죽음의 무도 나머지');
  swing(enemy(), p, c);
  onTakedown(p, enemy(), true, c);
  ok(!p.burns, '죽음의 무도가 지워지지 않았습니다');
  const hp0 = p.hp;
  wait(2.05, c, p);
  eq(p.hp - hp0, 75, '죽음의 무도 회복', 1.5);

  // 월식: 2번째에 최대 체력 4% + 보호막 80 + 20%
  let a = hero([6692]);
  a.attackDamage = a.baseAttackDamage + 100;
  const t = target();
  eq(swing(a, t), 100, '월식 첫 번째');
  eq(swing(a, t), 140, '월식');
  eq(totalShield(a), 100, '월식 보호막');

  // 워모그: 아이템 체력 12%, 추가 체력 2000이면 초당 3% 회복
  a = geared([3083]);
  eq(a.maxHp, 600 + ITEMS[3083].stats.maxHp * 1.12, '워모그 추가 체력');
  a = hero([3083], { maxHp: 3000, hp: 1000 });
  deriveStats(a);
  a.hp = 1000;
  wait(1, ctxOf(a), a);
  ok(a.hp > 1085 && a.hp < 1105, `워모그의 심장: ${a.hp}`);
  // 유령 무희, 피바라기
  a = hero([3046]);
  updateItemFlags(a);
  ok(a.itemGhosted, '유령 무희 유체화');
  a = geared([3072]);
  swing(a, target(), undefined, { raw: 1000 });
  eq(totalShield(a), 1000 * a.lifeSteal, '피바라기 보호막', 1);
  return '생명선 6종, 주문 보호막, 수호 천사, 불사르기, 정령의 형상, 케이닉, 끝없는 절망, 얼어붙은 심장, 대자연의 힘, 작쇼, 죽음의 무도, 월식, 워모그, 피바라기';
}
GROUPS.push(['아이템 방어', defenseItems]);

// ---------- 4-6: 직접 쓰는 아이템 ----------
function usableItems() {
  const use = (p, ctx = ctxOf(p), over = {}) => useItem(p, { slot: 0, itemId: p.items[0], x: 300, y: 0, ...over }, map, ctx, ctx.units);

  // 체력 물약: 15초에 120. 마시는 중에는 또 못 마시고, 한 칸에 5개까지
  let p = { ...hero([]), dead: true, gold: 1000, hp: 300 };
  for (let i = 0; i < 6; i++) buyItem(p, 2003, map);
  ok(p.items[0] === 2003 && p.items[1] === 0 && p.itemCharges[2003] === 5 && p.gold === 750, `물약 구매: ${p.items} ${p.itemCharges[2003]} ${p.gold}`);
  sellItem(p, 0, 2003, map);
  ok(p.itemCharges[2003] === 4, '물약은 하나씩 팔린다');
  undoShop(p, map);
  ok(p.itemCharges[2003] === 5, '물약 판매 되돌리기');
  p.dead = false;
  let c = ctxOf(p);
  p.recall = { phase: 'channel', remaining: 5 };
  ok(use(p, c) && p.itemCharges[2003] === 4 && p.recall, '물약을 못 마시거나 귀환이 끊겼습니다');
  ok(!use(p, c), '마시는 중에 또 마셨습니다');
  p.recall = null;
  wait(15.1, c, p);
  eq(p.hp, 420, '체력 물약', 0.5);
  for (let i = 0; i < 4; i++) {
    p.buffs = {};
    use(p, c);
  }
  ok(!p.items[0] && !p.itemCharges[2003], '다 마신 물약이 남아 있습니다');
  // 충전형 물약: 2번, 다 써도 칸에 남는다
  p = { ...hero([]), dead: true, gold: 1000 };
  buyItem(p, 2031, map);
  p.dead = false;
  c = ctxOf(p);
  use(p, c);
  p.buffs = {};
  use(p, c);
  p.buffs = {};
  ok(p.items[0] === 2031 && useBlockReason(p, 0) === 'empty', '충전형 물약');
  // 영약: 9레벨부터, 하나만
  p = { ...hero([]), dead: true, gold: 1000 };
  ok(buyBlockReason(p, 2138, map) === 'level', '영약 레벨');
  p = hero([2138, 2140], { level: 9 });
  const hp = p.maxHp;
  p.itemCharges = { 2138: 1, 2140: 1 };
  c = ctxOf(p);
  use(p, c);
  deriveStats(p);
  ok(p.maxHp === hp + 300 && p.tenacity === 0.25 && p.items[0] === 0, '강철의 영약');
  useItem(p, { slot: 1, itemId: 2140, x: 0, y: 0 }, map, c, {});
  deriveStats(p);
  ok(p.maxHp === hp && p.attackDamage === hero().attackDamage + 30, '영약은 하나만');
  p.hp = 300;
  swing(p, target(), undefined);
  eq(p.hp, 312, '분노의 영약 회복');
  p = hero([2139]);
  use(p);
  eq(spell(p, target()), 125, '마법의 영약 고정 피해');

  // 존야: 2.5초 경직, 120초. 팔목 보호대는 한 번만
  p = hero([3157]);
  c = ctxOf(p);
  ok(use(p, c) && p.stasis && p.targetable === false, '존야의 모래시계');
  ok(useBlockReason(p, 0) === 'cc', '경직 중에 아이템을 썼습니다');
  wait(2.6, c, p);
  ok(!p.stasis && p.targetable && useBlockReason(p, 0) === 'cooldown', '존야 끝');
  eq(p.timers.use3157, 117.4, '존야 대기시간', 0.01);
  p = hero([2420]);
  c = ctxOf(p);
  use(p, c);
  wait(3, c, p);
  ok(useBlockReason(p, 0) === 'cooldown' && itemBadge(p, 2420).used, '팔목 보호대는 한 번만');

  // 수은: 기절 중에도 쓰고, 밀려나는 중에는 못 쓴다
  for (const id of [3140, 3139]) {
    p = hero([id]);
    c = ctxOf(p);
    applyCC(p, { kind: 'stun', duration: 2 }, c);
    slowUnit(null, p, 's', 0.5, 2);
    ok(use(p, c) && !p.cc.length && !p.effects.some((e) => e.kind === 'slow'), `${ITEMS[id].name}`);
  }
  p = hero([3140]);
  c = ctxOf(p);
  applyCC(p, { kind: 'knockback', distance: 200, speed: 1000, dirX: 1, dirY: 0 }, c);
  ok(!use(p, c) && !p.timers.use3140, '밀려나는 중에 수은을 썼습니다');
  p = hero([3157]);
  applyCC(p, { kind: 'stun', duration: 2 }, c);
  ok(!use(p), '기절 중에 존야를 썼습니다');

  // 요우무 (원거리 15%, 4초, 유체화), 전투 중이 아니면 +10
  p = hero([3142]);
  deriveStats(p);
  eq(p.itemMoveSpeed, 10, '요우무 전투 밖 이동속도');
  use(p);
  updateItemFlags(p);
  ok(p.itemGhosted && p.effects[0].value === 0.15 && p.effects[0].remaining === 4, '요우무의 유령검');
  // 란두인: 둔화 70%, 치명타 -30%
  p = hero([3143]);
  let t = target();
  use(p, ctxOf(p, t));
  eq(t.effects[0].value, 0.7, '란두인의 예언');
  eq(swing(hero([]), target([3143]), undefined, { crit: true }), 140, '란두인 치명타 감소');
  // 총검: 사거리 안 적 챔피언만, 없으면 쓰지 않는다
  p = hero([3146]);
  t = target([], { x: 600 });
  c = ctxOf(p, t);
  eq(lost(t, () => use(p, c)), 175, '마법공학 총검');
  eq(t.effects[0].value, 0.25, '총검 둔화');
  p = hero([3146]);
  ok(!use(p, ctxOf(p, target([], { x: 900 }))) && !p.timers.use3146, '총검: 사거리 밖');
  // 주문 보호막은 총검을 막는다
  p = hero([3146]);
  t = target([3102]);
  eq(lost(t, () => use(p, ctxOf(p, t))), 0, '총검을 밴시로 막기');
  // 벨트: 돌진 275 + 부채꼴
  p = hero([3152], { x: 1000, y: 1000 });
  t = target([], { x: 1700, y: 1000 });
  const back = minion('m', 900, 1000);
  c = ctxOf(p, t, back);
  use(p, c, { x: 2000, y: 1000 });
  eq(p.x, 1275, '로켓 벨트 돌진', 0.5);
  ok(t.hp === 900 && back.hp === 500, '로켓 벨트 피해');
  p = hero([3152]);
  applyCC(p, { kind: 'root', duration: 2 }, ctxOf(p));
  ok(!use(p), '속박 중에 돌진했습니다');

  // 히드라: 쪼개기(원거리 20%), 사용 피해, 발걸음 분쇄기 둔화, 거대한 히드라
  p = hero([3074], { attackDamage: 100, lifeSteal: 0.1, hp: 100 });
  t = target();
  let m = minion('m', 500);
  swing(p, t, ctxOf(p, t, m));
  eq(500 - m.hp, 20, '히드라 쪼개기');
  eq(p.hp, 100 + 10 + 2, '굶주린 히드라 흡혈');
  eq(lost(t, () => use(p, ctxOf(p, t))), 80, '굶주린 히드라 사용');
  p = hero([6631], { attackDamage: 100 });
  t = target();
  use(p, ctxOf(p, t));
  ok(1000 - t.hp === 40 && t.effects[0].value === 0.35 && p.effects[0].value === 0.35 && p.effects[0].decay > 0, '발걸음 분쇄기');
  p = hero([3748], { attackTimer: 1 });
  t = target();
  m = minion('m', 500);
  const front = minion('f', 200);
  c = ctxOf(p, t, m, front);
  use(p, c);
  ok(p.attackTimer < 0.01, '거대한 히드라: 평타 초기화');
  eq(swing(p, t, c), 100 + 600 * 0.005 + 600 * 0.02, '거대한 히드라');
  eq(500 - m.hp, 600 * (0.015 + 0.045), '거대한 히드라 뒤');
  eq(front.hp, 500, '거대한 히드라 앞');
  // 근접이면 쪼개기 40%
  melee(() => {
    const a = hero([3077], { attackDamage: 100 });
    const b = target();
    const n = minion('m', 500);
    swing(a, b, ctxOf(a, b, n));
    eq(500 - n.hp, 40, '티아맷 근접');
  });

  // 실체화 장비: 마나 두 배, 스킬 피해 +15%
  p = hero([2522]);
  use(p);
  eq(skillManaCost(p, getSkillData(p, 'Q'), 1), 56, '실체화 장비 마나');
  eq(spell(p, target()), 115, '실체화 장비 피해');

  // 입력 전체: update를 지나 쓰인다. 다른 번호·빈 칸이면 무시, 죽으면 못 쓴다
  const start = (over = {}) => addPlayer(createRealGameState({ minions: false, turrets: false }), hero([3157], { x: 3000, y: 3000, ...over }));
  const send = (s, cmd) => update(s, [{ playerId: 'a', type: 'useItem', slot: 0, itemId: 3157, x: 0, y: 0, ...cmd }], DT);
  ok(send(start()).players.a.stasis, '입력으로 존야가 안 됩니다');
  ok(!send(start(), { itemId: 3140 }).players.a.stasis && !send(start(), { slot: 2 }).players.a.stasis, '잘못된 칸으로 쓰였습니다');
  const s0 = start();
  send(s0);
  ok(!s0.players.a.stasis && !Object.keys(s0.players.a.timers).length, '원본 상태가 바뀌었습니다');
  let s = send(start());
  const x = s.players.a.x;
  s = update(s, [{ playerId: 'a', type: 'move', x: 3500, y: 3000 }], DT);
  for (let i = 0; i < 20; i++) s = update(s, [], DT);
  eq(s.players.a.x, x, '경직 중에 움직였습니다');
  return '물약·충전·영약, 존야·팔목 보호대, 수은, 요우무, 란두인, 총검, 로켓 벨트, 히드라 5종, 실체화 장비, 입력 확인';
}
GROUPS.push(['아이템 사용', usableItems]);

// ---------- 4-7: 마나·성장·처치 ----------
function growthItems() {
  // 암흑의 인장 / 메자이: 처치 +4, 죽으면 -5 / -10, 같은 중첩을 쓴다
  let p = geared([1082]);
  const ap = p.abilityPower;
  onTakedown(p, target(), false, ctxOf(p));
  eq(p.abilityPower, ap + 16, '암흑의 인장 처치');
  for (let i = 0; i < 4; i++) onTakedown(p, target(), false, ctxOf(p));
  eq(p.itemStacks.glory, 10, '암흑의 인장 최대');
  onItemDeath(p, {}, ctxOf(p));
  eq(p.abilityPower, ap + 20, '암흑의 인장 죽음');
  p = { ...p, dead: true, gold: 9999 };
  buyItem(p, 3041, map);
  ok(p.items.includes(3041) && !p.items.includes(1082), '메자이 조합');
  eq(p.abilityPower, ITEMS[3041].stats.abilityPower + 25, '메자이: 중첩이 이어짐');
  for (let i = 0; i < 6; i++) onTakedown(p, target(), false, ctxOf(p));
  deriveStats(p);
  eq(p.itemStacks.glory, 25, '메자이 최대');
  eq(p.itemMoveSpeedPercent, 0.1, '메자이 이동속도');

  // 여신의 눈물: 스킬 적중 +3 (챔피언 6), 충전 4번 / 8초
  p = geared([3070]);
  const mana = p.maxMana;
  for (let i = 0; i < 6; i++) onSkillLanded(p, target());
  eq(p.maxMana, mana + 24, '여신의 눈물: 충전 4번');
  wait(8.05, ctxOf(p), p);
  onSkillLanded(p, minion('m', 100));
  eq(p.maxMana, mana + 27, '여신의 눈물: 다시 충전, 미니언');
  swing(p, target());
  eq(p.maxMana, mana + 27, '여신의 눈물: 평타 제외');
  // 상위 아이템으로 이어지고 360이면 변한다
  for (const [id, into] of [[3003, 3040], [3004, 3042], [3119, 3121]]) {
    p = geared([id]);
    addItemStacks(p, 'manaflow', 355);
    p.timers = {};
    onSkillLanded(p, target());
    ok(p.items[0] === into && p.itemStacks.manaflow === 360, `${ITEMS[id].name} 변신`);
    ok(buyBlockReason({ ...p, dead: true, gold: 9999 }, into, map) === 'noItem', '변신 아이템은 살 수 없어야 합니다');
    deriveStats(p);
    const fresh = geared([into]);
    eq(p.maxMana, fresh.maxMana + 0, `${ITEMS[into].name} 마나`, 360.1);
  }
  // 경외: 대천사 추가 마나 1%·포옹 2%, 무라마나 최대 마나 2%, 종말의 겨울 추가 마나 15% 체력
  p = geared([3040]);
  eq(p.abilityPower, ITEMS[3040].stats.abilityPower + (p.maxMana - 375) * 0.02, '대천사의 포옹');
  p = geared([3042]);
  eq(p.attackDamage - hero().attackDamage, ITEMS[3042].stats.attackDamage + p.maxMana * 0.02, '무라마나 공격력');
  eq(swing(p, target()), 100 + p.maxMana * 0.012, '무라마나 적중 시');
  eq(spell(p, target()), 100 + p.maxMana * 0.03, '무라마나 스킬');
  p = geared([3121]);
  eq(p.maxHp, 600 + ITEMS[3121].stats.maxHp + (p.maxMana - 375) * 0.15, '종말의 겨울 체력');
  const held = target();
  onImmobilize(p, held);
  eq(totalShield(p), 100 + p.mana * 0.045, '종말의 겨울 보호막');
  // 대천사의 포옹 생명선: 최대 마나 18%
  p = geared([3040], { hp: 200 });
  swing(target(), p, ctxOf(p), { raw: 50 });
  ok(totalShield(p) > 0 && p.hp === 200, '대천사의 포옹 보호막');

  // 억겁의 카탈리스트: 받은 피해 10% 마나, 쓴 마나 25% 체력 (최대 20)
  p = hero([3803], { mana: 100, hp: 300 });
  let c = ctxOf(p);
  c.events = [{ type: 'damage', amount: 50, raw: 100, damageType: 'magic', targetId: 'a', sourceId: 'b' }];
  recordItemCombat({ a: p, b: target() }, c);
  eq(p.mana, 110, '억겁의 카탈리스트 마나');
  onManaSpent(p, 40);
  eq(p.hp, 310, '억겁의 카탈리스트 체력');
  onManaSpent(p, 400);
  eq(p.hp, 330, '억겁의 카탈리스트 최대');
  // 영겁의 지팡이: 60초마다, 10번이면 레벨 업
  p = geared([6657]);
  const hp0 = p.maxHp;
  p.timelessTime = 59.99;
  wait(0.1, ctxOf(p), p);
  eq(p.maxHp, hp0 + 10, '영겁의 지팡이');
  addItemStacks(p, 6657, 8);
  p.timelessTime = 59.99;
  wait(0.1, ctxOf(p), p);
  eq(p.level, 2, '영겁의 지팡이 레벨 업');
  wait(1, ctxOf(p), p);
  eq(p.level, 2, '영겁의 지팡이: 한 번만');

  // 처치: 원형낫, 오만, 무덤꽃, 갈망, 지배자
  p = hero([6696], { lethality: 20 });
  p.skills.R = { ...p.skills.R, cooldown: 80, total: 100 };
  onTakedown(p, target(), true, ctxOf(p));
  eq(p.skills.R.cooldown, 65, '원칙의 원형낫');
  p = hero([6697]);
  const ad = p.attackDamage;
  onTakedown(p, target(), true, ctxOf(p));
  onTakedown(p, target(), true, ctxOf(p));
  deriveStats(p);
  eq(p.attackDamage - ad, 18, '오만');
  p = hero([3137], { hp: 100, abilityPower: 100 });
  onTakedown(p, target(), true, ctxOf(p));
  eq(p.hp, 220, '무덤꽃');
  p = geared([2517]);
  eq(p.abilityHaste, (ITEMS[2517].stats.abilityHaste ?? 0) + 5 + (p.attackDamage - p.baseAttackDamage) * 0.1, '끝없는 갈망');
  onTakedown(p, target(), true, ctxOf(p));
  deriveStats(p);
  eq(p.omnivamp, 0.15 + (ITEMS[2517].stats.omnivamp ?? 0), '끝없는 갈망 흡혈');
  p = geared([2501]);
  const full = p.attackDamage;
  eq(full, hero().attackDamage + ITEMS[2501].stats.attackDamage + ITEMS[2501].stats.maxHp * 0.025, '지배자의 피갑옷');
  p.hp = p.maxHp * 0.3;
  deriveStats(p);
  eq(p.attackDamage, full * 1.1, '지배자의 피갑옷 최대');

  // 그림자 검: 안 보인 지 1초 → 다음 챔피언 평타 고정 피해
  p = hero([3179], { lethality: 20 });
  setBuff(p, 'nightstalker', { remaining: 3 });
  eq(swing(p, target()), 100 + 50 + 30, '그림자 검');
  eq(swing(p, target()), 100, '그림자 검: 한 번만');
  // 실험적 마공학판, 제국의 명령
  p = hero([3073]);
  onAbilityCast(p, 'R');
  ok(p.effects.some((e) => e.kind === 'attackSpeed' && e.value === 0.35) && p.effects.some((e) => e.kind === 'percent' && e.value === 0.14), '실험적 마공학판');
  p = hero([4005]);
  const v = target();
  onImmobilize(p, v);
  eq(swing(hero([1036]), v), 107, '제국의 명령');
  // 도란의 반지: 초당 마나 1, 챔피언에게 피해를 주면 2, 가득이면 45%만큼 체력
  p = hero([1056], { mana: 100, manaRegen: 0 });
  wait(1, ctxOf(p), p);
  eq(p.mana, 101, '도란의 반지', 0.05);
  setBuff(p, 'drain', { remaining: 5 });
  wait(1, ctxOf(p), p);
  eq(p.mana, 103, '도란의 반지 전투', 0.05);
  p = hero([1056], { hp: 100 });
  wait(1, ctxOf(p), p);
  eq(p.hp, 100.45, '도란의 반지 마나 가득', 0.02);
  return '영광 중첩, 마나순환과 변신 3종, 카탈리스트, 영겁의 지팡이, 원형낫, 오만, 무덤꽃, 갈망, 피갑옷, 그림자 검, 마공학판, 제국의 명령, 도란의 반지';
}
GROUPS.push(['아이템 마나·성장·처치', growthItems]);

/** 모든 아이템: 화면 설명은 client 검사에서. 여기서는 묶음별로 돌린다. 실패 메시지 목록을 돌려준다 */
export function checkItems(fail) {
  for (const [name, fn] of GROUPS) {
    try {
      console.log(`✓ ${name} (${fn()})`);
    } catch (e) {
      fail(`${name}: ${e.message}`);
    }
  }
}
