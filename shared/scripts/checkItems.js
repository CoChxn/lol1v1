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
