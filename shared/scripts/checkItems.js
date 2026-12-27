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
