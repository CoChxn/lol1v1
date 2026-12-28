// `npm run check`: 챔피언 데이터 검사 + 짧은 게임 시뮬레이션 + 평타 타이머 규칙 검사
import { CHAMPIONS } from '../champions/index.js';
import { validateChampion } from '../champions/validate.js';
import { createGameState as createRealGameState, addPlayer } from '../state.js';
import { createLaneMap, clampToMap, worldToLane, laneDirection, laneToWorld as laneToWorldReal } from '../map.js';
import { movePlayer } from '../movement.js';
import { SUMMONER_SPELLS, summonerCooldown } from '../summoners.js';
import { createPlayer as createPlayerReal } from '../player.js';
// 기존 검사는 스킬을 바로 쓰므로 스킬 1레벨로 시작한다 (스킬 포인트 검사는 skillLevel: 0으로)
const createPlayer = (opts) => createPlayerReal({ skillLevel: 1, ...opts });
import { update } from '../update.js';
import { TICK_DT } from '../constants.js';
import { armorMultiplier, physicalDamage, mitigate, damageRaw, penetrate, dealAttackDamage, dealSkillDamage } from '../damage.js';
import { TURRET, turretAttackDamage, turretResist, updateTurret } from '../turret.js';
import { minionMoveSpeed } from '../minions.js';
import { MINIONS, MINION_WAVES, MINION_COMBAT, createWaveState, updateWaves, upgradeCount, minionStat, waveInterval, createMinion, minionPriority, dealMinionDamage } from '../minions.js';
import { ECONOMY, levelFromXp } from '../economy.js';
import { DEATH, respawnTimeFor } from '../death.js';
import { growthFactor, ULTIMATE_LEVELS } from '../leveling.js';
import { computeAttackSpeed } from '../attack.js';
import { RECALL, updateRecall } from '../recall.js';
import { HOMEGUARD, homeguardEnd } from '../homeguard.js';
import { plateGold } from '../plates.js';
import { CC, applyCC, ccDuration } from '../cc.js';
import { applyDamage, addShield, heal, totalShield } from '../combat.js';
import { ITEMS, ITEM_TIERS, getItem, combineCost, sellPrice, purchasePlan, buyBlockReason, buyPlan, buyItem, sellItem, undoShop, addTakedownStacks } from '../items.js';
import { applyItemOnHit, onAbilityCast, tickItemEffects, itemAttackSpeed, clearItemState, onMinionKill, updateZones } from '../itemEffects.js';
import { computeMoveSpeed } from '../movement.js';
import { totalHpRegen, totalManaRegen } from '../regen.js';
import { MATCH } from '../match.js';
import { checkItems } from './checkItems.js';
import { VISION, visibleSet, fogView } from '../vision.js';

// 기존 검사는 시작 지점 근처에서 하므로 진영 회복을 끈다 (귀환 검사에서 다시 켠다)
const FOUNTAIN_RADIUS = RECALL.fountainRadius;
RECALL.fountainRadius = -1;

// 대부분의 검사는 같은 맵 코드를 '가로 통로'(각도 0)에서 돌린다: 좌표를 x 방향 거리로 쓰기 쉽게.
// 실제 게임의 대각선 통로는 아래 '대각선 맵' 검사에서 따로 확인한다.
const TEST_MAP = createLaneMap({ angle: 0, margin: 0 });
// 기존 테스트는 포탑·미니언 없이 (포탑 테스트는 turrets: true, 미니언 테스트는 minions: true)
const createGameState = (opts = {}) => createRealGameState({ map: TEST_MAP, turrets: false, minions: false, ...opts });

let failed = false;
const fail = (msg) => {
  failed = true;
  console.log(`✗ ${msg}`);
};

// 두 캐릭터를 놓은 상태 (b는 a의 사거리 안)
function duel(championId, gap = 300) {
  let s = createGameState();
  const { blue } = s.map.spawns;
  s = addPlayer(s, createPlayer({ id: 'a', name: 'A', team: 'blue', x: blue.x, y: blue.y, championId }));
  s = addPlayer(s, createPlayer({ id: 'b', name: 'B', team: 'red', x: blue.x + gap, y: blue.y, championId, isDummy: true }));
  return s;
}
const step = (s, inputs = []) => update(s, inputs, TICK_DT);
const attackB = { playerId: 'a', type: 'attack', targetId: 'b' };
const run3 = (s, n) => {
  for (let i = 0; i < n; i++) s = step(s);
  return s;
};
const laneToWorldTest = (u, v = 0) => ({ x: TEST_MAP.lane.x0 + u * TEST_MAP.lane.dirX - v * TEST_MAP.lane.dirY, y: TEST_MAP.lane.y0 + u * TEST_MAP.lane.dirY + v * TEST_MAP.lane.dirX });

// 1. 데이터 검사
for (const id in CHAMPIONS) {
  const errors = validateChampion(CHAMPIONS[id]);
  if (errors.length) {
    fail(id);
    for (const e of errors) console.log(`    - ${e}`);
  } else {
    console.log(`✓ ${id} 데이터`);
  }
}

if (!failed) {
  for (const id in CHAMPIONS) {
    // 2. 시뮬레이션: 20초 동안 추격·평타가 오류 없이 돌아가는지
    try {
      let s = duel(id, 1100);
      const startHp = s.players.b.hp;
      for (let i = 0; i < 30 * 20; i++) {
        s = step(s, i === 0 ? [attackB] : []);
        for (const pid in s.players) {
          const p = s.players[pid];
          if (![p.x, p.y, p.hp, p.mana, p.moveSpeed, p.attackSpeed].every(Number.isFinite)) throw new Error(`${pid}의 값이 숫자가 아닙니다`);
        }
      }
      if (CHAMPIONS[id].attack.damage > 0 && s.players.b.hp >= startHp) throw new Error('20초 동안 평타가 한 번도 맞지 않았습니다');
      console.log(`✓ ${id} 시뮬레이션 (20초 평타 후 상대 체력 ${startHp} → ${Math.ceil(s.players.b.hp)})`);
    } catch (e) {
      fail(`${id} 시뮬레이션: ${e.message}`);
    }

    // 3. 평타 타이머 규칙
    try {
      // 선딜레이 도중 이동 → 평타 취소, 타이머 0
      let s = step(duel(id), [attackB]);
      if (s.players.a.attackWindup === null) throw new Error('평타 명령 후 선딜레이가 시작되지 않았습니다');
      s = step(s, [{ playerId: 'a', type: 'move', x: 100, y: 100 }]);
      if (s.players.a.attackTimer !== 0) throw new Error('선딜레이 취소 후 공격 타이머가 0이 아닙니다');
      // 발사 후 이동 → 타이머 유지
      s = step(duel(id), [attackB]);
      while (s.players.a.attackWindup !== null) s = step(s);
      const timer = s.players.a.attackTimer;
      s = step(s, [{ playerId: 'a', type: 'move', x: 100, y: 100 }]);
      if (!(s.players.a.attackTimer > 0 && s.players.a.attackTimer < timer)) throw new Error('발사 후 이동했는데 쿨다운이 유지되지 않았습니다');
      console.log(`✓ ${id} 평타 타이머 규칙 (선딜레이 취소 시 초기화, 발사 후 쿨다운 유지)`);
    } catch (e) {
      fail(`${id} 평타 타이머: ${e.message}`);
    }

    // 4. 평타 상태·취소 조건·틱 타이밍 규칙
    try {
      const moveAway = { playerId: 'a', type: 'move', x: 100, y: 100 };
      const setPos = (s, pid, dx) => ({ ...s, players: { ...s.players, [pid]: { ...s.players[pid], x: s.players[pid].x + dx } } });
      const withPlayer = (s, pid, patch) => ({ ...s, players: { ...s.players, [pid]: { ...s.players[pid], ...patch } } });

      // 상태 순서: chase → windup → cooldown
      let s = step(duel(id, 1100), [attackB]);
      const seen = [s.players.a.attackState];
      for (let i = 0; i < 30 * 6; i++) {
        s = step(s);
        if (seen.at(-1) !== s.players.a.attackState) seen.push(s.players.a.attackState);
      }
      if (seen.slice(0, 3).join('>') !== 'chase>windup>cooldown') throw new Error(`상태 순서가 다릅니다: ${seen.join(' > ')}`);

      // 선딜레이 마지막 1틱은 이동 명령으로 취소되지 않는다
      s = step(duel(id), [attackB]);
      while (s.players.a.attackWindup > TICK_DT + 1e-6) s = step(s);
      const before = s.projectiles.length + (s.players.b.hp < s.players.b.maxHp ? 1 : 0);
      s = step(s, [moveAway]);
      const after = s.projectiles.length + (s.players.b.hp < s.players.b.maxHp ? 1 : 0);
      if (after <= before) throw new Error('선딜레이 마지막 틱에 이동했더니 평타가 취소되었습니다');

      // 발사 직후 1틱 동안의 명령은 다음 틱으로 미뤄진다
      // 발사 틱에 들어온 이동 명령은 잠금 전에 처리되므로 미뤄지지 않고 바로 이동 목표가 된다
      if (s.players.a.queuedCommand !== null || s.players.a.target === null) throw new Error('발사 틱의 이동 명령이 처리되지 않았습니다');
      s = step(duel(id), [attackB]);
      while (s.players.a.attackWindup !== null) s = step(s);
      s = step(s, [moveAway]); // 발사 다음 틱
      if (s.players.a.target !== null || s.players.a.queuedCommand?.type !== 'move') throw new Error('발사 직후 틱의 명령이 선입력으로 저장되지 않았습니다');
      s = step(s);
      if (s.players.a.target === null) throw new Error('미뤄진 명령이 다음 틱에 처리되지 않았습니다');

      // 대상이 조금 멀어지면(여유 거리 안) 선딜레이 유지, 많이 멀어지면 취소
      s = step(duel(id), [attackB]);
      const range = CHAMPIONS[id].attack.range;
      const gap = s.players.b.x - s.players.a.x - s.players.a.gameplayRadius - s.players.b.gameplayRadius;
      let t = setPos(s, 'b', range - gap + 50);
      t = step(t);
      if (t.players.a.attackWindup === null && t.players.a.attackState !== 'cooldown') throw new Error('여유 거리 안인데 선딜레이가 취소되었습니다');
      t = setPos(step(duel(id), [attackB]), 'b', range - gap + 200);
      t = step(t);
      if (t.players.a.attackWindup !== null || t.players.a.attackTimer !== 0) throw new Error('대상이 너무 멀어졌는데 선딜레이가 유지되었습니다');
      if (t.players.a.attackState !== 'chase') throw new Error('평타가 끊긴 뒤 다시 추적하지 않았습니다');

      // 대상이 타겟 불가가 되면 선딜레이와 명령이 끊긴다
      t = withPlayer(step(duel(id), [attackB]), 'b', { targetable: false });
      t = step(t);
      if (t.players.a.attackWindup !== null || t.players.a.attackTargetId !== null) throw new Error('타겟 불가 대상에게 평타가 계속되었습니다');

      console.log(`✓ ${id} 평타 상태·취소·틱 규칙 (chase>windup>cooldown, 마지막 틱 취소 불가, 발사 후 명령 지연, 여유 거리, 타겟 불가)`);
    } catch (e) {
      fail(`${id} 평타 상태·취소·틱 규칙: ${e.message}`);
    }
  }

  // 5. 어택땅·정지
  try {
    const id = Object.keys(CHAMPIONS)[0];
    const range = CHAMPIONS[id].attack.range;
    const reach = range + 2 * CHAMPIONS[id].gameplayRadius; // 중심 거리 기준 사거리
    // 사거리 안의 적 두 명 중 내 위치에 가까운 적을 고른다
    let s = duel(id, reach - 50);
    const { blue } = s.map.spawns;
    s = addPlayer(s, createPlayer({ id: 'c', name: 'C', team: 'red', x: blue.x + 200, y: blue.y + 100, championId: id, isDummy: true }));
    s = step(s, [{ playerId: 'a', type: 'attackMove', x: blue.x + 2000, y: blue.y }]);
    if (s.players.a.attackTargetId !== 'c') throw new Error(`가장 가까운 적(c)이 아니라 ${s.players.a.attackTargetId}를 골랐습니다`);

    // 사거리 안에 적이 없으면 목적지로 가다가, 적이 사거리에 들어오면 공격
    s = duel(id, reach + 600);
    s = step(s, [{ playerId: 'a', type: 'attackMove', x: blue.x + 3000, y: blue.y }]);
    if (s.players.a.attackTargetId !== null || !s.players.a.target) throw new Error('사거리 밖인데 이동하지 않았습니다');
    let ticks = 0;
    while (s.players.a.attackTargetId === null && ticks < 300) {
      s = step(s);
      ticks++;
    }
    if (s.players.a.attackTargetId !== 'b') throw new Error('이동 중 사거리에 들어온 적을 공격하지 않았습니다');
    const traveled = s.players.a.x - blue.x;
    if (Math.abs(traveled - 600) > 30) throw new Error(`사거리 경계가 아닌 곳에서 공격을 시작했습니다 (이동 거리 ${traveled.toFixed(0)}, 예상 약 600)`);

    // 대상이 죽으면 다시 목적지로 간다
    s = { ...s, players: { ...s.players, b: { ...s.players.b, hp: 0 } } };
    s = step(s);
    s = step(s);
    if (!s.players.a.target || s.players.a.attackMoveTarget === null) throw new Error('대상이 죽은 뒤 목적지로 다시 가지 않았습니다');

    // 정지: 이동·어택땅 해제, 선딜레이 취소
    s = step(s, [{ playerId: 'a', type: 'stop' }]);
    if (s.players.a.target || s.players.a.attackMoveTarget || s.players.a.attackTargetId) throw new Error('정지 후에도 이동·공격 명령이 남아 있습니다');
    s = step(duel(id), [attackB]);
    s = step(s, [{ playerId: 'a', type: 'stop' }]);
    if (s.players.a.attackWindup !== null || s.players.a.attackTimer !== 0) throw new Error('정지 명령으로 선딜레이가 취소되지 않았습니다');

    // 벽 밖·막힌 목적지: 멈추면 어택땅이 끝난다 (목적지가 남아 있으면 안 됨)
    s = duel(id, 3000);
    s = step(s, [{ playerId: 'a', type: 'attackMove', x: -500, y: blue.y }]);
    for (let i = 0; i < 90; i++) s = step(s);
    if (s.players.a.attackMoveTarget) throw new Error('벽 밖을 어택땅했는데 벽 앞에서 멈춘 뒤에도 어택땅이 끝나지 않았습니다');
    s = duel(id, 3000);
    s = addPlayer(s, createPlayer({ id: 'ally', name: 'Ally', team: 'blue', x: blue.x + 400, y: blue.y, championId: id, isDummy: true }));
    s = step(s, [{ playerId: 'a', type: 'attackMove', x: blue.x + 400, y: blue.y }]);
    for (let i = 0; i < 90; i++) s = step(s);
    if (s.players.a.attackMoveTarget) throw new Error('아군에 막힌 목적지에서 멈춘 뒤에도 어택땅이 끝나지 않았습니다');

    console.log('✓ 어택땅·정지 (가장 가까운 적 선택, 이동 중 적 탐색, 대상 사망 후 재출발, 벽 밖·막힌 목적지에서 종료, 정지)');
  } catch (e) {
    fail(`어택땅·정지: ${e.message}`);
  }

  // 6. 데미지 공식: 방어력, 치명타, 같은 시드면 같은 결과
  try {
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    if (!near(armorMultiplier(0), 1) || !near(armorMultiplier(100), 0.5) || !near(armorMultiplier(-100), 1.5)) {
      throw new Error('방어력 배율 공식이 다릅니다');
    }
    const id = Object.keys(CHAMPIONS)[0];
    const champ = CHAMPIONS[id];
    const firstHit = (s) => {
      for (let i = 0; i < 90; i++) {
        s = step(s, i === 0 ? [attackB] : []);
        const ev = s.events.find((e) => e.type === 'damage');
        if (ev) return ev;
      }
      throw new Error('3초 안에 평타가 맞지 않았습니다');
    };
    // 일반 평타: 공격력 × 100/(100+방어력)
    let ev = firstHit(duel(id));
    if (ev.crit || !near(ev.amount, physicalDamage(champ.attack.damage, champ.armor))) throw new Error(`일반 평타 피해가 다릅니다 (${ev.amount})`);
    // 치명타 확률 100%: × critDamage
    let s = duel(id);
    s = { ...s, players: { ...s.players, a: { ...s.players.a, critChance: 1 } } };
    ev = firstHit(s);
    if (!ev.crit || !near(ev.amount, physicalDamage(champ.attack.damage * champ.critDamage, champ.armor))) throw new Error(`치명타 피해가 다릅니다 (${ev.amount})`);
    // 치명타 확률 50%: 같은 시드면 같은 결과, 대략 절반
    const crits = (seed) => {
      let t = createGameState({ seed });
      const { blue } = t.map.spawns;
      t = addPlayer(t, { ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: blue.x, y: blue.y, championId: id }), critChance: 0.5 });
      t = addPlayer(t, { ...createPlayer({ id: 'b', name: 'B', team: 'red', x: blue.x + 300, y: blue.y, championId: id, isDummy: true }), maxHp: 1e9, hp: 1e9 });
      t = { ...t, players: { ...t.players, a: { ...t.players.a, effects: [{ kind: 'attackSpeed', value: 10, remaining: 1e9 }] } } };
      const out = [];
      for (let i = 0; i < 30 * 60; i++) {
        t = step(t, i === 0 ? [attackB] : []);
        for (const e of t.events) if (e.type === 'damage') out.push(e.crit ? 1 : 0);
      }
      return out;
    };
    const a1 = crits(42).join('');
    const a2 = crits(42).join('');
    if (a1 !== a2) throw new Error('같은 시드인데 치명타 결과가 다릅니다');
    const rate = a1.split('').filter((c) => c === '1').length / a1.length;
    if (rate < 0.4 || rate > 0.6) throw new Error(`치명타 50%인데 실제 비율이 ${(rate * 100).toFixed(1)}%입니다`);
    console.log(`✓ 데미지 공식 (방어력 감소, 치명타 ×${champ.critDamage}, 같은 시드 같은 결과, 50% 확률 → 실제 ${(rate * 100).toFixed(1)}% / ${a1.length}회)`);
  } catch (e) {
    fail(`데미지 공식: ${e.message}`);
  }

  // 7. 개발자 모드 기능: 허수아비 행동, 무적, 무한 마나, 순간이동
  try {
    const id = Object.keys(CHAMPIONS)[0];
    const dbg = (input) => ({ playerId: 'a', type: 'debug', ...input });
    // 왔다 갔다: 기준 위치 좌우로 움직인다
    let s = step(duel(id, 1100), [dbg({ action: 'setDummyMode', targetId: 'b', mode: 'patrol' })]);
    const anchor = s.players.b.x;
    let minX = anchor;
    let maxX = anchor;
    for (let i = 0; i < 30 * 6; i++) {
      s = step(s);
      minX = Math.min(minX, s.players.b.x);
      maxX = Math.max(maxX, s.players.b.x);
    }
    if (maxX - anchor < 250 || anchor - minX < 250) throw new Error(`왔다 갔다 범위가 좁습니다 (${(minX - anchor).toFixed(0)} ~ ${(maxX - anchor).toFixed(0)})`);
    // 나를 공격: 허수아비가 쫓아와서 때린다
    s = step(duel(id, 1100), [dbg({ action: 'setDummyMode', targetId: 'b', mode: 'attack' })]);
    for (let i = 0; i < 30 * 5; i++) s = step(s);
    if (s.players.a.hp >= s.players.a.maxHp) throw new Error('공격 모드 허수아비가 나를 때리지 않았습니다');
    // 무적: 맞아도 체력이 그대로, 데미지 이벤트는 0
    s = step(duel(id), [dbg({ action: 'setFlag', targetId: 'b', flag: 'invulnerable', value: true }), attackB]);
    let ev = null;
    for (let i = 0; i < 60 && !ev; i++) {
      s = step(s);
      ev = s.events.find((e) => e.type === 'damage');
    }
    if (!ev || ev.amount !== 0 || s.players.b.hp !== s.players.b.maxHp) throw new Error('무적인데 피해를 받았습니다');
    // 무한 마나
    s = step(duel(id), [dbg({ action: 'setFlag', flag: 'infiniteMana', value: true }), dbg({ action: 'spendMana' })]);
    if (s.players.a.mana !== s.players.a.maxMana) throw new Error('무한 마나인데 마나가 줄었습니다');
    // 순간이동: 벽 밖을 찍으면 벽 안쪽으로
    s = step(duel(id), [dbg({ action: 'teleport', targetId: 'b', x: -500, y: 99999 })]);
    const b = s.players.b;
    if (b.x !== b.pathingRadius || b.y !== s.map.height - b.pathingRadius) throw new Error(`순간이동 위치가 벽 안쪽이 아닙니다 (${b.x}, ${b.y})`);
    console.log('✓ 개발자 모드 기능 (허수아비 왔다 갔다·공격, 무적, 무한 마나, 순간이동)');
  } catch (e) {
    fail(`개발자 모드 기능: ${e.message}`);
  }

  // 8. 스킬 (방향 지정 + 투사체): 시전 조건, 마나·쿨타임, 충돌 방식, 피해 공식, 적중 시 쿨타임 감소
  for (const id in CHAMPIONS) {
    for (const key in CHAMPIONS[id].skills ?? {}) {
      const data = CHAMPIONS[id].skills[key];
      const proj = data.effects.find((e) => e.type === 'projectile');
      if (data.targeting.type !== 'direction' || !proj) continue;
      const dmg = proj.onHit.find((e) => e.type === 'damage');
      if (!dmg) continue; // 적중 시 피해가 없는 스킬(예: 표식만 붙이는 스킬)은 아래 표식 검사에서 확인
      const cdr = proj.onHit.find((e) => e.type === 'reduceCooldowns')?.amount ?? 0;
      try {
        const cast = (s, x, y) => step(s, [{ playerId: 'a', type: 'cast', skill: key, x, y }]);
        const firstSkillHit = (s) => {
          for (let i = 0; i < 120; i++) {
            s = step(s);
            const ev = s.events.find((e) => e.type === 'damage' && e.skill === key);
            if (ev) return { s, ev };
            if (!s.projectiles.length && !s.players.a.casting) break;
          }
          return { s, ev: null };
        };
        // 시전: 마나 소모, 쿨타임 시작, 시전 시간 뒤 투사체 발사
        let s = duel(id, 600);
        const { blue } = s.map.spawns;
        s = cast(s, blue.x + 1000, blue.y);
        const a = s.players.a;
        if (a.mana !== a.maxMana - data.manaCost[0]) throw new Error('마나가 소모되지 않았습니다');
        if (!(a.skills[key].cooldown > data.cooldown[0] - 0.05)) throw new Error('쿨타임이 시작되지 않았습니다');
        if (!a.casting || s.projectiles.length) throw new Error('시전 시간 없이 바로 발사되었습니다');
        // 쿨타임 중 재시전 불가
        const before = s.players.a.mana;
        s = cast(s, blue.x + 1000, blue.y);
        if (s.players.a.mana < before - 1e-9) throw new Error('쿨타임 중에 다시 시전되었습니다'); // (마나 자연 회복으로 조금 늘 수는 있다)
        // 적중: 피해 공식, 적중 시 쿨타임 감소
        const cdBeforeHit = s.players.a.skills[key].cooldown;
        let r = firstSkillHit(s);
        if (!r.ev) throw new Error('앞에 있는 적을 맞히지 못했습니다');
        // 기대값: 기본 + 총 공격력 × adRatio + 추가 공격력 × bonusAdRatio + 주문력 × apRatio → 피해 종류별 저항 적용
        const a0 = s.players.a;
        const raw = dmg.base[0] + a0.attackDamage * (dmg.adRatio ?? 0) + (a0.attackDamage - a0.baseAttackDamage) * (dmg.bonusAdRatio ?? 0) + a0.abilityPower * (dmg.apRatio ?? 0);
        const expectAmount = mitigate(raw, dmg.damageType, r.s.players.b);
        if (!Number.isFinite(expectAmount) || Math.abs(r.ev.amount - expectAmount) > 1e-9 || r.ev.damageType !== dmg.damageType) {
          throw new Error(`피해가 공식과 다릅니다 (${r.ev.amount}, 예상 ${expectAmount})`);
        }
        const elapsed = r.s.time - s.time;
        const expectCd = Math.max(0, cdBeforeHit - elapsed - cdr);
        if (Math.abs(r.s.players.a.skills[key].cooldown - expectCd) > 1e-6) throw new Error(`적중 시 쿨타임 감소가 다릅니다 (${r.s.players.a.skills[key].cooldown.toFixed(3)}, 예상 ${expectCd.toFixed(3)})`);
        // 충돌 방식: 일직선에 적 둘 → first면 앞의 적만, pierce면 둘 다
        s = duel(id, 400);
        s = addPlayer(s, createPlayer({ id: 'c', name: 'C', team: 'red', x: blue.x + 700, y: blue.y, championId: id, isDummy: true }));
        r = firstSkillHit(cast(s, blue.x + 1000, blue.y));
        for (let i = 0; i < 30; i++) r.s = step(r.s);
        const bHit = r.s.players.b.hp < r.s.players.b.maxHp;
        const cHit = r.s.players.c.hp < r.s.players.c.maxHp;
        if (proj.collision === 'first' && !(bHit && !cHit)) throw new Error('처음 맞은 적 하나만 맞아야 합니다');
        if (proj.collision === 'pierce' && !(bHit && cHit)) throw new Error('관통 투사체가 두 적을 모두 맞혀야 합니다');
        // 사거리 밖 적은 맞지 않고, 투사체는 사거리만큼 날아간 뒤 사라진다
        // (비행 시간 = 시전 시간 + 사거리 ÷ 속도 만큼 지켜본다. 사거리가 길면 오래 걸림)
        s = duel(id, data.targeting.range + 300);
        s = cast(s, blue.x + 5000, blue.y);
        const flightTicks = Math.ceil((data.activation.castTime + data.targeting.range / proj.speed) * 30) + 5;
        let hitFar = false;
        for (let i = 0; i < flightTicks; i++) {
          s = step(s);
          if (s.events.some((e) => e.type === 'damage' && e.skill === key)) hitFar = true;
        }
        if (hitFar) throw new Error('사거리 밖의 적을 맞혔습니다');
        if (s.projectiles.some((p) => p.skill === key)) throw new Error(`투사체가 사거리(${data.targeting.range})를 날아간 뒤에도 사라지지 않았습니다`);
        // 마나 부족이면 시전 불가
        s = duel(id);
        s = { ...s, players: { ...s.players, a: { ...s.players.a, mana: data.manaCost[0] - 1 } } };
        s = cast(s, blue.x + 1000, blue.y);
        if (s.players.a.casting) throw new Error('마나가 부족한데 시전되었습니다');
        console.log(`✓ ${id} ${key} ${data.name} (방향 지정 + ${data.activation.type} + 투사체 ${proj.collision}: 마나·쿨타임, 시전 시간, 피해 공식, 적중 시 쿨타임 -${cdr}초, 사거리, 마나 부족)`);
      } catch (e) {
        fail(`${id} ${key} 스킬: ${e.message}`);
      }
    }
  }

  // 9. 표식 스킬: 부착(피해 없음), 같은 스킬로 갱신, 평타·다른 스킬로 터짐(피해 + 마나 회복), 시간 만료, 챔피언만
  for (const id in CHAMPIONS) {
    for (const key in CHAMPIONS[id].skills ?? {}) {
      const data = CHAMPIONS[id].skills[key];
      const proj = data.effects.find((e) => e.type === 'projectile');
      const markSpec = proj?.onHit.find((e) => e.type === 'applyMark');
      if (!markSpec) continue;
      try {
        const dmg = markSpec.onDetonate.find((e) => e.type === 'damage');
        const mana = markSpec.onDetonate.find((e) => e.type === 'restoreMana');
        const noCd = (s) => ({ ...s, players: { ...s.players, a: { ...s.players.a, noCooldown: true } } });
        const run = (s, n) => {
          const evs = [];
          for (let i = 0; i < n; i++) {
            s = step(s);
            evs.push(...s.events);
          }
          return { s, evs };
        };
        const { blue } = createGameState().map.spawns;
        const castAt = (s, k) => step(s, [{ playerId: 'a', type: 'cast', skill: k, x: blue.x + 1000, y: blue.y }]);

        // 부착: 피해 없이 표식만
        let s = noCd(duel(id, 400));
        let r = run(castAt(s, key), 30);
        const mark = r.s.players.b.marks.find((m) => m.ownerId === 'a' && m.skill === key);
        if (!mark) throw new Error('표식이 붙지 않았습니다');
        if (r.s.players.b.hp !== r.s.players.b.maxHp) throw new Error('구체가 맞는 순간 피해가 들어갔습니다');
        // 같은 스킬로 다시 맞히면 갱신만 (터지지 않음)
        r = run(castAt(r.s, key), 30);
        if (r.evs.some((e) => e.type === 'markDetonate')) throw new Error('같은 스킬로 맞혔는데 표식이 터졌습니다');
        if (!(r.s.players.b.marks[0]?.remaining > markSpec.duration - 1)) throw new Error('같은 스킬로 맞혔는데 표식 시간이 갱신되지 않았습니다');

        // 평타로 터짐: 마법 피해 + 마나 회복(평타는 마나 소모 0)
        s = { ...r.s, players: { ...r.s.players, a: { ...r.s.players.a, mana: 100 } } };
        r = run(step(s, [attackB]), 60);
        const det = r.evs.find((e) => e.type === 'damage' && e.mark);
        if (!det) throw new Error('평타로 표식이 터지지 않았습니다');
        const a = r.s.players.a;
        const expectRaw = dmg.base[0] + (a.attackDamage - a.baseAttackDamage) * (dmg.bonusAdRatio ?? 0) + a.attackDamage * (dmg.adRatio ?? 0) + a.abilityPower * (dmg.apRatio ?? 0);
        if (Math.abs(det.raw - expectRaw) > 1e-9 || det.damageType !== dmg.damageType) throw new Error(`표식 피해가 다릅니다 (${det.raw})`);
        const target = r.s.players.b;
        const expectAmount = dmg.damageType === 'magic' ? physicalDamage(expectRaw, target.magicResist) : physicalDamage(expectRaw, target.armor);
        if (Math.abs(det.amount - expectAmount) > 1e-9) throw new Error(`표식 피해의 저항 적용이 다릅니다 (${det.amount}, 예상 ${expectAmount})`);
        const restored = r.evs.filter((e) => e.type === 'manaRestore').reduce((n, e) => n + e.amount, 0);
        if (mana && restored !== mana.base) throw new Error(`평타로 터뜨렸을 때 마나 회복이 다릅니다 (${restored})`);
        if (r.s.players.b.marks.length) throw new Error('터진 뒤에도 표식이 남아 있습니다');

        // 다른 스킬로 터짐: 그 스킬 피해 + 표식 피해 + 마나 (base + 그 스킬 마나 소모량)
        const otherKey = Object.keys(CHAMPIONS[id].skills).find((k) => k !== key && CHAMPIONS[id].skills[k].effects.some((e) => e.type === 'projectile' && e.onHit.some((h) => h.type === 'damage')));
        if (otherKey) {
          s = noCd(duel(id, 400));
          r = run(castAt(s, key), 30);
          s = { ...r.s, players: { ...r.s.players, a: { ...r.s.players.a, mana: 100 } } };
          r = run(castAt(s, otherKey), 30);
          const kinds = r.evs.filter((e) => e.type === 'damage').map((e) => (e.mark ? 'mark' : e.skill));
          if (kinds.join(',') !== `${otherKey},mark`) throw new Error(`다른 스킬로 맞혔을 때 순서가 다릅니다 (${kinds.join(',')})`);
          const cost = CHAMPIONS[id].skills[otherKey].manaCost[0];
          const got = r.evs.filter((e) => e.type === 'manaRestore').reduce((n, e) => n + e.amount, 0);
          if (mana && got !== mana.base + (mana.plusTriggerCost ? cost : 0)) throw new Error(`스킬로 터뜨렸을 때 마나 회복이 다릅니다 (${got})`);
        }

        // 시간이 지나면 사라짐
        s = noCd(duel(id, 400));
        r = run(castAt(s, key), Math.ceil((markSpec.duration + 1) * 30));
        if (r.s.players.b.marks.length) throw new Error('표식 시간이 지나도 남아 있습니다');

        // 챔피언만 맞는 투사체는 다른 유닛을 통과
        if (proj.targets === 'champions') {
          s = noCd(duel(id, 600));
          s = addPlayer(s, { ...createPlayer({ id: 'm', name: 'M', team: 'red', x: blue.x + 300, y: blue.y, championId: id, isDummy: true }), unitType: 'minion' });
          r = run(castAt(s, key), 30);
          if (r.s.players.m.marks.length || !r.s.players.b.marks.length) throw new Error('챔피언이 아닌 유닛을 통과하지 않았습니다');
        }
        console.log(`✓ ${id} ${key} ${data.name} (표식 부착·갱신, 평타·${otherKey ?? '-'}로 터짐: ${dmg.damageType} 피해 + 마나 회복, ${markSpec.duration}초 만료${proj.targets === 'champions' ? ', 챔피언만' : ''})`);
      } catch (e) {
        fail(`${id} ${key} 표식 스킬: ${e.message}`);
      }
    }
  }

  // 10. 선입력: ① 행동 불가 중(슬롯 하나, 마지막 입력) ② 쿨타임 선입력(스킬별, 이동으로 안 지워짐), 정지, castBuffer 'deny'
  for (const id in CHAMPIONS) {
    const skills = CHAMPIONS[id].skills ?? {};
    const keys = Object.keys(skills);
    if (!keys.length) continue;
    try {
      const { blue } = createGameState().map.spawns;
      const cast = (k, x = blue.x + 1000) => ({ playerId: 'a', type: 'cast', skill: k, x, y: blue.y });
      const withA = (s, patch) => ({ ...s, players: { ...s.players, a: { ...s.players.a, ...patch } } });
      const setCd = (s, k, cd) => withA(s, { skills: { ...s.players.a.skills, [k]: { ...s.players.a.skills[k], cooldown: cd } } });

      for (const k of keys) {
        const q = skills[k].queueTime ?? 0;
        // 허용 시간 밖: 저장 안 됨
        let s = step(setCd(duel(id, 2000), k, q + 0.2), [cast(k)]);
        if (s.players.a.queuedCasts[k] || s.players.a.queuedCommand) throw new Error(`${k}: 쿨타임이 ${(q + 0.2).toFixed(2)}초 남았는데 선입력이 저장되었습니다`);
        if (q > 0) {
          // 허용 시간 안: 저장 → 쿨타임이 끝나는 틱에 시전
          s = step(setCd(duel(id, 2000), k, q), [cast(k)]);
          if (!s.players.a.queuedCasts[k]) throw new Error(`${k}: 쿨타임 ${q}초 남았을 때 쿨타임 선입력이 저장되지 않았습니다`);
          let ticks = 1;
          while (!s.players.a.casting && ticks < 60) {
            s = step(s);
            ticks++;
          }
          const expected = Math.ceil(q * 30 - 1e-6) + (Math.abs(q * 30 - Math.round(q * 30)) < 1e-6 ? 1 : 0);
          if (!s.players.a.casting) throw new Error(`${k}: 쿨타임 선입력이 실행되지 않았습니다`);
          if (Math.abs(ticks - expected) > 1) throw new Error(`${k}: 쿨타임이 끝난 틱에 바로 시전되지 않았습니다 (${ticks}틱)`);
        }
      }

      const [k1, k2] = keys;
      const move = (dy) => ({ playerId: 'a', type: 'move', x: blue.x, y: blue.y + dy });
      const qKey = keys.find((k) => (skills[k].queueTime ?? 0) >= 0.2);
      if (qKey) {
        const q = skills[qKey].queueTime;
        // 쿨타임 선입력은 이동·평타 명령으로 지워지지 않는다
        let t = step(setCd(duel(id, 2000), qKey, q - 0.05), [cast(qKey)]);
        t = step(t, [move(300)]);
        t = step(t, [move(-300)]);
        t = step(t, [{ playerId: 'a', type: 'attack', targetId: 'b' }]);
        if (!t.players.a.queuedCasts[qKey]) throw new Error('이동·평타 명령에 쿨타임 선입력이 지워졌습니다');
        let fired = false;
        for (let i = 0; i < 30 && !fired; i++) {
          t = step(t);
          fired = t.players.a.casting?.skill === qKey;
        }
        if (!fired) throw new Error('무빙 중에 저장한 쿨타임 선입력이 실행되지 않았습니다');
        // 정지(S)로 취소
        t = step(setCd(duel(id, 2000), qKey, q - 0.05), [cast(qKey), { playerId: 'a', type: 'stop' }]);
        if (t.players.a.queuedCasts[qKey]) throw new Error('정지로 쿨타임 선입력이 취소되지 않았습니다');
        // 다른 스킬이 실제로 시전되면 취소
        const other = keys.find((k) => k !== qKey);
        if (other) {
          t = step(setCd(duel(id, 2000), qKey, q - 0.05), [cast(qKey)]);
          t = step(t, [cast(other)]);
          if (t.players.a.casting?.skill !== other || t.players.a.queuedCasts[qKey]) throw new Error('다른 스킬이 시전됐는데 쿨타임 선입력이 남아 있습니다');
          // 다른 스킬이 쿨타임 중이라 나가지 않으면 유지
          t = step(setCd(setCd(duel(id, 2000), qKey, q - 0.05), other, 3), [cast(qKey)]);
          t = step(t, [cast(other)]);
          if (!t.players.a.queuedCasts[qKey]) throw new Error('다른 스킬이 시전되지 않았는데 쿨타임 선입력이 취소되었습니다');
        }
        // 평타 발사 직후 1틱의 스킬 입력: 행동 불가 슬롯 → 다음 틱에 쿨타임 중이면 쿨타임 선입력으로 옮겨짐
        t = duel(id, 400);
        t = step(t, [attackB]);
        while (t.players.a.attackWindup !== null) t = step(t);
        t = setCd(t, qKey, q - 0.05);
        t = step(t, [cast(qKey)]);
        if (t.players.a.queuedCommand?.skill !== qKey || t.players.a.queuedCasts[qKey]) throw new Error('발사 직후 틱의 스킬 입력이 행동 불가 슬롯에 들어가지 않았습니다');
        t = step(t);
        if (t.players.a.queuedCommand || !t.players.a.queuedCasts[qKey]) throw new Error('잠금이 풀린 뒤 쿨타임 중인 스킬이 쿨타임 선입력으로 옮겨지지 않았습니다');
      }
      // 시전 중 선입력: 시전 중 이동 → 시전이 끝나는 틱에 이동 시작
      let s = step(duel(id, 2000), [cast(k1)]);
      s = step(s, [{ playerId: 'a', type: 'move', x: blue.x, y: blue.y + 500 }]);
      if (s.players.a.queuedCommand?.type !== 'move' || s.players.a.target) throw new Error('시전 중 이동 명령이 행동 불가 선입력으로 저장되지 않았습니다');
      while (s.players.a.casting) s = step(s);
      if (!s.players.a.target || s.players.a.queuedCommand) throw new Error('시전이 끝난 틱에 선입력된 이동이 실행되지 않았습니다');
      // 마지막 입력이 이김: 시전 중 이동 → 다른 스킬 → 시전이 끝나면 스킬만
      if (k2) {
        s = step(duel(id, 2000), [cast(k1)]);
        s = step(s, [{ playerId: 'a', type: 'move', x: blue.x, y: blue.y + 500 }]);
        s = step(s, [cast(k2)]);
        while (s.players.a.casting?.skill === k1) s = step(s);
        if (s.players.a.casting?.skill !== k2 || s.players.a.target) throw new Error('마지막 입력(스킬)이 이전 선입력(이동)을 덮어쓰지 않았습니다');
      }
      // 정지는 저장하지 않고 바로: 선입력도 지운다
      s = step(duel(id, 2000), [cast(k1)]);
      s = step(s, [{ playerId: 'a', type: 'move', x: blue.x, y: blue.y + 500 }]);
      s = step(s, [{ playerId: 'a', type: 'stop' }]);
      if (s.players.a.queuedCommand) throw new Error('정지가 선입력을 지우지 않았습니다');
      while (s.players.a.casting) s = step(s);
      if (s.players.a.target) throw new Error('정지했는데 시전 후 이동했습니다');
      // castBuffer 'deny': 시전 중 명령은 버린다 (검사용으로 잠시 바꿈)
      const act = skills[k1].activation;
      const saved = act.castBuffer;
      act.castBuffer = 'deny';
      try {
        s = step(duel(id, 2000), [cast(k1)]);
        s = step(s, [{ playerId: 'a', type: 'move', x: blue.x, y: blue.y + 500 }]);
        if (s.players.a.queuedCommand) throw new Error("castBuffer 'deny'인데 선입력이 저장되었습니다");
      } finally {
        if (saved === undefined) delete act.castBuffer;
        else act.castBuffer = saved;
      }
      console.log(`✓ ${id} 선입력 (쿨타임 선입력 ${keys.map((k) => `${k} ${skills[k].queueTime ?? 0}초`).join(', ')}: 무빙에 유지·정지/다른 스킬 시전으로 취소·발사 직후 틱 분리 / 행동 불가: 시전 종료 틱 실행·마지막 입력·정지·deny)`);
    } catch (e) {
      fail(`${id} 선입력: ${e.message}`);
    }
  }

  // 11. 위치 지정 + 순간이동 → 유도 투사체 스킬
  for (const id in CHAMPIONS) {
    for (const key in CHAMPIONS[id].skills ?? {}) {
      const data = CHAMPIONS[id].skills[key];
      const homing = data.effects.find((e) => e.type === 'homingProjectile');
      if (data.targeting.type !== 'location' || !data.effects.some((e) => e.type === 'blink')) continue;
      try {
        const range = data.targeting.range;
        const run = (s, n) => {
          const evs = [];
          for (let i = 0; i < n; i++) {
            s = step(s);
            evs.push(...s.events);
          }
          return { s, evs };
        };
        const patch = (s, pid, p) => ({ ...s, players: { ...s.players, [pid]: { ...s.players[pid], ...p } } });
        const castAt = (s, x, y) => step(s, [{ playerId: 'a', type: 'cast', skill: key, x, y }]);
        const until = (s) => {
          while (s.players.a.casting) s = step(s);
          return s;
        };
        // 상대를 멀리 둔 기본 상태 (사거리 밖이라 투사체가 안 나감)
        const far = () => {
          let s = duel(id, 100);
          return patch(s, 'b', { x: 4000, y: 2400 });
        };
        const start = far().players.a;

        // 사거리 밖 클릭 → 그 방향으로 최대 사거리
        let s = until(castAt(far(), start.x + 1000, start.y));
        if (Math.abs(s.players.a.x - (start.x + range)) > 1e-6) throw new Error(`사거리 밖 클릭인데 ${(s.players.a.x - start.x).toFixed(1)}만큼 이동했습니다 (예상 ${range})`);
        if (s.projectiles.length) throw new Error('범위 안에 적이 없는데 투사체가 나갔습니다');
        // 사거리 안 클릭 → 그 지점
        s = until(castAt(far(), start.x + 300, start.y));
        if (Math.abs(s.players.a.x - (start.x + 300)) > 1e-6) throw new Error('사거리 안 클릭 지점으로 이동하지 않았습니다');
        // 벽 쪽 → 가장 가까운 벽 밖
        s = until(castAt(patch(far(), 'a', { x: 100 }), -500, start.y));
        if (s.players.a.x !== s.players.a.pathingRadius) throw new Error(`벽 밖으로 나갔습니다 (${s.players.a.x})`);
        // 시전 중 밀리면 밀린 위치에서 처음 정한 방향·거리만큼 (300 조준 → 100 밀림 → 400)
        s = castAt(far(), start.x + 300, start.y);
        s = patch(s, 'a', { x: start.x + 100 });
        s = until(s);
        if (Math.abs(s.players.a.x - (start.x + 400)) > 1e-6) throw new Error(`시전 중 밀린 위치에서 처음 방향·거리로 이동하지 않았습니다 (${(s.players.a.x - start.x).toFixed(1)}, 예상 400)`);
        // 시전 중 점멸: 같은 방향이면 점멸 거리 + 순간이동 거리, 반대 방향이면 점멸한 자리에서 처음 방향으로
        s = castAt(far(), start.x + 1000, start.y);
        s = step(s, [{ playerId: 'a', type: 'summoner', slot: 'F', x: start.x + 1000, y: start.y }]);
        const flashed = s.players.a.x - start.x;
        s = until(s);
        if (Math.abs(s.players.a.x - (start.x + flashed + range)) > 1e-6) throw new Error(`시전 중 같은 방향 점멸 뒤 총 이동이 ${(s.players.a.x - start.x).toFixed(1)}입니다 (예상 ${flashed + range})`);
        s = castAt(far(), start.x + 1000, start.y);
        s = step(s, [{ playerId: 'a', type: 'summoner', slot: 'F', x: start.x - 1000, y: start.y }]);
        const back = s.players.a.x;
        s = until(s);
        if (Math.abs(s.players.a.x - (back + range)) > 1e-6) throw new Error('시전 중 반대 방향 점멸 뒤 처음 방향으로 이동하지 않았습니다');

        if (homing) {
          const { blue } = createGameState().map.spawns;
          // 대상 우선순위: 내 표식이 붙은 적 우선, 없으면 가장 가까운 적
          const twoEnemies = (markB) => {
            let t = duel(id, 600);
            t = addPlayer(t, createPlayer({ id: 'c', name: 'C', team: 'red', x: blue.x + 300, y: blue.y + 200, championId: id, isDummy: true }));
            if (markB) t = patch(t, 'b', { marks: [{ ownerId: 'a', skill: 'X', remaining: 5 }] });
            return t;
          };
          const firstTarget = (t) => {
            t = castAt(t, blue.x, blue.y + 1);
            while (t.players.a.casting) t = step(t);
            return t.projectiles.find((p) => p.kind === 'homingSkill')?.targetId;
          };
          if (firstTarget(twoEnemies(false)) !== 'c') throw new Error('표식이 없을 때 가장 가까운 적을 고르지 않았습니다');
          if (homing.priority === 'markedFirst' && firstTarget(twoEnemies(true)) !== 'b') throw new Error('표식이 붙은 적을 우선하지 않았습니다');
          // 범위 밖 적에게는 나가지 않는다
          let t = patch(duel(id, 100), 'b', { x: blue.x + homing.acquireRadius + 200 });
          t = until(castAt(t, blue.x, blue.y + 1));
          if (t.projectiles.length) throw new Error('찾는 범위 밖의 적에게 투사체가 나갔습니다');
          // 피해 공식 (추가 공격력 반영)
          const dmg = homing.onHit.find((e) => e.type === 'damage');
          t = patch(duel(id, 500), 'a', { attackDamage: start.attackDamage + 40 });
          let r = run(castAt(t, blue.x, blue.y + 1), 60);
          const ev = r.evs.find((e) => e.type === 'damage' && e.skill === key);
          if (!ev) throw new Error('유도 투사체가 맞지 않았습니다');
          const raw = dmg.base[0] + 40 * (dmg.bonusAdRatio ?? 0) + (start.attackDamage + 40) * (dmg.adRatio ?? 0);
          if (Math.abs(ev.raw - raw) > 1e-9 || ev.damageType !== dmg.damageType) throw new Error(`피해가 공식과 다릅니다 (${ev.raw}, 예상 ${raw})`);
          if (homing.onHit.some((e) => e.type === 'reveal') && !(r.s.players.b.revealed >= 0)) throw new Error('시야 기록이 없습니다');
          // 다른 스킬의 표식을 터뜨린다: 마나 = 표식의 base + 이 스킬 마나 소모량
          const markKey = Object.keys(CHAMPIONS[id].skills).find((k) => CHAMPIONS[id].skills[k].effects.some((e) => e.onHit?.some((h) => h.type === 'applyMark')));
          if (markKey) {
            t = patch(duel(id, 500), 'b', { marks: [{ ownerId: 'a', skill: markKey, remaining: 3 }] });
            t = patch(t, 'a', { mana: 100 });
            r = run(castAt(t, blue.x, blue.y + 1), 60);
            const restored = r.evs.filter((e) => e.type === 'manaRestore').reduce((n, e) => n + e.amount, 0);
            const markSpec = CHAMPIONS[id].skills[markKey].effects.flatMap((e) => e.onHit ?? []).find((h) => h.type === 'applyMark');
            const manaSpec = markSpec.onDetonate.find((e) => e.type === 'restoreMana');
            if (!r.evs.some((e) => e.type === 'markDetonate')) throw new Error(`${markKey} 표식이 터지지 않았습니다`);
            if (manaSpec && restored !== manaSpec.base + data.manaCost[0]) throw new Error(`표식을 터뜨렸을 때 마나 회복이 다릅니다 (${restored})`);
          }
        }
        console.log(`✓ ${id} ${key} ${data.name} (위치 지정: 최대 ${range}·사거리 안·벽·시전 중 밀림·점멸 조합${homing ? ` / 유도 투사체: 우선순위 ${homing.priority}, 범위 ${homing.acquireRadius}, 대상 없으면 안 나감, 피해 공식, 표식 터뜨림` : ''})`);
      } catch (e) {
        fail(`${id} ${key} 스킬: ${e.message}`);
      }
    }
  }

  // 12. 투사체 세부 옵션: 시전 시작 위치에서 발사(origin castStart), 챔피언이 아닌 대상 피해(nonChampionBase), 궁극기 레벨 상한
  for (const id in CHAMPIONS) {
    for (const key in CHAMPIONS[id].skills ?? {}) {
      const data = CHAMPIONS[id].skills[key];
      const proj = data.effects.find((e) => e.type === 'projectile');
      if (!proj) continue;
      const dmg = proj.onHit.find((e) => e.type === 'damage');
      try {
        const { blue } = createGameState().map.spawns;
        const patch = (s, pid, p) => ({ ...s, players: { ...s.players, [pid]: { ...s.players[pid], ...p } } });
        // 레벨 상한: 레벨별 배열 길이
        let s = step(duel(id, 2000), [{ playerId: 'a', type: 'debug', action: 'setSkillLevel', skill: key, value: 99 }]);
        if (s.players.a.skills[key].level !== data.manaCost.length) throw new Error(`레벨 상한이 ${data.manaCost.length}이 아닙니다 (${s.players.a.skills[key].level})`);
        if (proj.origin === 'castStart') {
          s = step(duel(id, 2000), [{ playerId: 'a', type: 'cast', skill: key, x: blue.x + 3000, y: blue.y }]);
          s = patch(s, 'a', { y: blue.y - 300 }); // 시전 중 밀림
          while (s.players.a.casting) s = step(s);
          const p0 = s.projectiles.find((p) => p.skill === key);
          const startY = p0.y - p0.dirY * p0.speed * TICK_DT;
          if (!p0 || Math.abs(startY - blue.y) > 1e-6) throw new Error('시전 시작 위치에서 발사되지 않았습니다');
        }
        if (dmg?.nonChampionBase) {
          s = duel(id, 2000);
          s = addPlayer(s, { ...createPlayer({ id: 'm', name: 'M', team: 'red', x: blue.x + 400, y: blue.y, championId: id, isDummy: true }), unitType: 'minion' });
          s = step(s, [{ playerId: 'a', type: 'cast', skill: key, x: blue.x + 3000, y: blue.y }]);
          const evs = [];
          for (let i = 0; i < 90; i++) {
            s = step(s);
            evs.push(...s.events);
          }
          const a0 = s.players.a;
          const hitM = evs.find((e) => e.type === 'damage' && e.targetId === 'm');
          const hitB = evs.find((e) => e.type === 'damage' && e.targetId === 'b' && !e.mark);
          if (!hitM || Math.abs(hitM.raw - damageRaw(a0, dmg, 1, dmg.nonChampionBase)) > 1e-9) throw new Error('챔피언이 아닌 대상에게 nonChampionBase 피해가 들어가지 않았습니다');
          if (!hitB || Math.abs(hitB.raw - damageRaw(a0, dmg, 1)) > 1e-9) throw new Error('챔피언에게 base 피해가 들어가지 않았습니다');
        }
        if (proj.origin === 'castStart' || dmg?.nonChampionBase || data.manaCost.length !== 5) {
          console.log(`✓ ${id} ${key} ${data.name} 세부 (레벨 상한 ${data.manaCost.length}${proj.origin === 'castStart' ? ', 시전 시작 위치에서 발사' : ''}${dmg?.nonChampionBase ? ', 챔피언/비챔피언 피해 구분' : ''})`);
        }
      } catch (e) {
        fail(`${id} ${key} 세부: ${e.message}`);
      }
    }
  }

  // 13. 패시브 (trigger skillHit): 맞은 적 하나당 1중첩, 최대 중첩, 지속시간 갱신·만료, 표식 터짐·평타는 제외, 공격속도 반영
  for (const id in CHAMPIONS) {
    const pd = CHAMPIONS[id].passive;
    if (pd?.trigger !== 'skillHit') continue;
    try {
      const skills = CHAMPIONS[id].skills ?? {};
      const { blue } = createGameState().map.spawns;
      const patch = (s, pid, p) => ({ ...s, players: { ...s.players, [pid]: { ...s.players[pid], ...p } } });
      const run = (s, n) => {
        for (let i = 0; i < n; i++) s = step(s);
        return s;
      };
      const castAt = (s, k, x = blue.x + 3000, y = blue.y) => step(s, [{ playerId: 'a', type: 'cast', skill: k, x, y }]);
      // 쿨타임·마나 없음, 상대는 무적(여러 번 맞혀도 죽지 않게. 무적이어도 적중은 적중)
      const noCd = (s) => patch(patch(s, 'a', { noCooldown: true, infiniteMana: true }), 'b', { invulnerable: true });
      const stacks = (s) => s.players.a.passive.stacks;
      // 적을 맞히는 직선 투사체 스킬 하나 (처음 맞은 적만)
      const firstKey = Object.keys(skills).find((k) => skills[k].effects.some((e) => e.type === 'projectile' && e.collision === 'first' && e.onHit.some((h) => h.type === 'damage')));
      const pierceKey = Object.keys(skills).find((k) => skills[k].effects.some((e) => e.type === 'projectile' && e.collision === 'pierce'));
      const markKey = Object.keys(skills).find((k) => skills[k].effects.some((e) => e.onHit?.some((h) => h.type === 'applyMark')));

      // 평타로는 쌓이지 않음
      let s = run(step(duel(id), [attackB]), 60);
      if (stacks(s) !== 0) throw new Error('평타로 중첩이 쌓였습니다');
      if (firstKey) {
        // 스킬 적중 → 1중첩, 시간 = duration
        s = run(castAt(noCd(duel(id, 400)), firstKey), 30);
        if (stacks(s) !== 1) throw new Error(`스킬 적중 후 중첩이 ${stacks(s)}입니다 (예상 1)`);
        // 공격속도: 기본 × (1 + 중첩 × 값)
        s = step(s);
        const expectAs = s.players.a.baseAttackSpeed * (1 + pd.perStack.value * stacks(s));
        if (Math.abs(s.players.a.attackSpeed - expectAs) > 1e-9) throw new Error(`공격속도가 ${s.players.a.attackSpeed}입니다 (예상 ${expectAs})`);
        // 최대 중첩
        for (let i = 0; i < pd.maxStacks + 2; i++) s = run(castAt(s, firstKey), 25);
        if (stacks(s) !== pd.maxStacks) throw new Error(`최대 중첩을 넘었거나 못 미칩니다 (${stacks(s)})`);
        // 시간 갱신: 거의 끝날 때 다시 맞히면 duration으로
        s = run(s, Math.floor((pd.duration - 0.5) * 30));
        s = run(castAt(s, firstKey), 25);
        if (!(s.players.a.passive.remaining > pd.duration - 1)) throw new Error('다시 맞혔는데 지속시간이 갱신되지 않았습니다');
        // 만료: 한꺼번에 사라짐
        s = run(s, Math.ceil(pd.duration * 30) + 2);
        if (stacks(s) !== 0) throw new Error('지속시간이 끝났는데 중첩이 남아 있습니다');
      }
      if (pierceKey) {
        // 관통 스킬로 적 3명 → 3중첩
        s = noCd(duel(id, 400));
        s = addPlayer(s, createPlayer({ id: 'c', name: 'C', team: 'red', x: blue.x + 700, y: blue.y, championId: id, isDummy: true }));
        s = addPlayer(s, { ...createPlayer({ id: 'm', name: 'M', team: 'red', x: blue.x + 1000, y: blue.y, championId: id, isDummy: true }), unitType: 'minion' });
        s = run(castAt(s, pierceKey), 60);
        if (stacks(s) !== 3) throw new Error(`관통 스킬로 적 3명(미니언 포함)을 맞혔는데 중첩이 ${stacks(s)}입니다`);
      }
      if (markKey && firstKey) {
        // 표식 스킬: 부착 때 1중첩, 다른 스킬로 터뜨릴 때는 그 스킬 적중 1중첩만 (터짐은 제외) → 2
        s = noCd(duel(id, 400));
        s = run(castAt(s, markKey), 30);
        if (stacks(s) !== 1) throw new Error(`표식 부착 후 중첩이 ${stacks(s)}입니다 (예상 1)`);
        s = run(castAt(s, firstKey), 30);
        if (stacks(s) !== 2) throw new Error(`표식을 다른 스킬로 터뜨린 뒤 중첩이 ${stacks(s)}입니다 (예상 2, 터짐은 제외)`);
      }
      console.log(`✓ ${id} 패시브 ${pd.name} (맞은 적당 1중첩, 최대 ${pd.maxStacks}, ${pd.duration}초 갱신·만료, 평타·표식 터짐 제외, 중첩당 ${pd.perStack.kind} +${pd.perStack.value})`);
    } catch (e) {
      fail(`${id} 패시브: ${e.message}`);
    }
  }

  // 14. 근접 평타: 투사체 없이 즉시 적중 (검사용 임시 챔피언)
  try {
    const base = CHAMPIONS[Object.keys(CHAMPIONS)[0]];
    CHAMPIONS.__melee = { ...base, attack: { type: 'melee', range: 125, damage: 10, attackSpeed: 1, windupRatio: 0.25 } };
    let s = step(duel('__melee', 140), [attackB]);
    let ticks = 1;
    while (s.players.b.hp === s.players.b.maxHp && ticks < 60) {
      s = step(s);
      ticks++;
    }
    if (s.projectiles.length) throw new Error('근접 평타가 투사체를 만들었습니다');
    const expected = s.players.b.maxHp - physicalDamage(10, s.players.b.armor);
    if (Math.abs(s.players.b.hp - expected) > 1e-9) throw new Error('근접 평타가 맞지 않았습니다');
    console.log(`✓ 근접 평타 즉시 적중 (${ticks}틱 = ${(ticks / 30).toFixed(2)}초, 선딜레이 0.25초)`);
  } catch (e) {
    fail(`근접 평타: ${e.message}`);
  } finally {
    delete CHAMPIONS.__melee;
  }
}

// 소환사 주문: 점멸
try {
  const id = Object.keys(CHAMPIONS)[0];
  const skills = CHAMPIONS[id].skills ?? {};
  const fl = SUMMONER_SPELLS.flash;
  const range = fl.targeting.range;
  const blue = TEST_MAP.spawns.blue;
  const flashAt = (x, y) => ({ playerId: 'a', type: 'summoner', slot: 'F', x, y });
  const patch = (s, pid, p) => ({ ...s, players: { ...s.players, [pid]: { ...s.players[pid], ...p } } });
  const base = () => {
    let s = duel(id, 3000);
    return patch(s, 'a', { x: blue.x + 1000 });
  };
  const ax = blue.x + 1000;
  // 사거리 안 → 커서 지점, 밖 → 커서 방향으로 사거리만큼, 쿨타임 시작, 쿨타임 중엔 안 됨
  let s = step(base(), [flashAt(ax + 250, blue.y)]);
  if (Math.abs(s.players.a.x - (ax + 250)) > 1e-6) throw new Error('사거리 안 커서 지점으로 점멸하지 않았습니다');
  if (!(s.players.a.summoners.F.cooldown > fl.cooldown - 0.1)) throw new Error('점멸 쿨타임이 시작되지 않았습니다');
  const x1 = s.players.a.x;
  s = step(s, [flashAt(x1 + 300, blue.y)]);
  if (s.players.a.x !== x1) throw new Error('쿨타임 중에 점멸이 되었습니다');
  s = step(base(), [flashAt(ax + 2000, blue.y)]);
  if (Math.abs(s.players.a.x - (ax + range)) > 1e-6) throw new Error(`사거리 밖 커서인데 ${(s.players.a.x - ax).toFixed(1)}만큼 이동했습니다 (예상 ${range})`);
  // 벽 쪽 → 통로 안
  s = step(patch(base(), 'a', { x: 100 }), [flashAt(-500, blue.y)]);
  if (s.players.a.x !== s.players.a.pathingRadius) throw new Error('벽 밖으로 점멸했습니다');
  // 이동 명령: 같은 방향이면 유지, 반대 방향이면 멈춤
  s = step(base(), [{ playerId: 'a', type: 'move', x: ax + 2000, y: blue.y }]);
  s = step(s, [flashAt(ax + 1000, blue.y + 200)]);
  if (!s.players.a.target) throw new Error('이동 방향과 비슷한 쪽으로 점멸했는데 이동이 멈췄습니다');
  s = step(base(), [{ playerId: 'a', type: 'move', x: ax + 2000, y: blue.y }]);
  s = step(s, [flashAt(ax - 1000, blue.y)]);
  if (s.players.a.target) throw new Error('이동 반대 방향으로 점멸했는데 계속 이동합니다');
  // 평타 명령 유지 + 선딜레이 중 점멸: 사거리 밖이 되어도 그 평타는 나간다
  s = duel(id, 400);
  s = step(s, [attackB]);
  if (s.players.a.attackWindup === null) throw new Error('선딜레이가 시작되지 않았습니다');
  s = step(s, [flashAt(blue.x - 2000, blue.y)]); // 뒤로 점멸 → 사거리 + 여유 밖
  if (s.players.a.attackWindup === null && !s.projectiles.some((p) => p.kind === 'attack')) throw new Error('선딜레이 중 점멸했더니 평타가 취소되었습니다');
  let fired = false;
  for (let i = 0; i < 30 && !fired; i++) {
    s = step(s);
    fired = s.projectiles.some((p) => p.kind === 'attack');
  }
  if (!fired) throw new Error('선딜레이 중 점멸한 뒤 평타가 나가지 않았습니다');
  if (s.players.a.attackTargetId !== 'b') throw new Error('점멸 뒤 평타 명령이 사라졌습니다');
  // 스킬 시전 중 점멸: 시전은 끊기지 않음. 시작 위치 발사 스킬은 처음 위치에서, 나머지는 점멸한 자리에서
  for (const key in skills) {
    const proj = skills[key].effects.find((e) => e.type === 'projectile');
    if (!proj || !(skills[key].activation.castTime > 0)) continue;
    s = step(duel(id, 3000), [{ playerId: 'a', type: 'cast', skill: key, x: blue.x + 3000, y: blue.y }]);
    s = step(s, [flashAt(blue.x, blue.y + 300)]);
    if (!s.players.a.casting) throw new Error(`${key} 시전 중 점멸했더니 시전이 끊겼습니다`);
    while (s.players.a.casting) s = step(s);
    const p0 = s.projectiles.find((p) => p.skill === key);
    const startY = p0.y - p0.dirY * p0.speed * TICK_DT;
    const expectY = proj.origin === 'castStart' ? blue.y : s.players.a.y;
    if (Math.abs(startY - expectY) > 1e-6) throw new Error(`${key} 발사 위치가 다릅니다 (${startY.toFixed(1)}, 예상 ${expectY.toFixed(1)})`);
  }
  // 쿨타임 없음 치트는 점멸에도 적용
  s = step(base(), [flashAt(ax + 100, blue.y)]);
  s = step(s, [{ playerId: 'a', type: 'debug', action: 'toggleNoCooldown' }]);
  if (s.players.a.summoners.F.cooldown !== 0) throw new Error('쿨타임 없음 치트가 점멸 쿨타임을 지우지 않았습니다');
  console.log(`✓ 점멸 (사거리 ${range}, 쿨타임 ${fl.cooldown}초, 벽, 이동 명령 각도 유지/멈춤, 선딜레이 유지, 스킬 시전 중 사용, 쿨타임 없음 치트)`);
} catch (e) {
  fail(`점멸: ${e.message}`);
}

// 대각선 맵 (실제 게임 맵): 통로 안 시작 지점, 벽 충돌·미끄러짐, 순간이동·어택땅 벽 처리, 라인을 따라 평타
try {
  const real = createRealGameState();
  const map = real.map;
  const { length, width } = map.lane;
  const inLane = (p, r = 35) => {
    const { u, v } = worldToLane(map, p.x, p.y);
    return u >= r - 1e-6 && u <= length - r + 1e-6 && Math.abs(v) <= width / 2 - r + 1e-6;
  };
  for (const team of ['blue', 'red']) {
    const sp = map.spawns[team];
    const { v } = worldToLane(map, sp.x, sp.y);
    if (!inLane(sp) || Math.abs(v) > 1e-6) throw new Error(`${team} 시작 지점이 통로 가운데에 있지 않습니다`);
  }
  const dir = laneDirection(map);
  const id = Object.keys(CHAMPIONS)[0];
  const blue = map.spawns.blue;
  const along = (d) => ({ x: blue.x + dir.x * d, y: blue.y + dir.y * d });
  let s = addPlayer(real, createPlayer({ id: 'a', name: 'A', team: 'blue', x: blue.x, y: blue.y, championId: id }));
  const bPos = along(600);
  s = addPlayer(s, createPlayer({ id: 'b', name: 'B', team: 'red', x: bPos.x, y: bPos.y, championId: id, isDummy: true }));
  // 통로 옆 벽 쪽(가로 방향)으로 멀리 우클릭 → 벽 앞에서 멈춤, 통로 밖으로 안 나감
  const side = { x: blue.x - dir.y * 5000, y: blue.y + dir.x * 5000 };
  let t = step(s, [{ playerId: 'a', type: 'move', x: side.x, y: side.y }]);
  for (let i = 0; i < 120; i++) t = step(t);
  const sideLane = worldToLane(map, t.players.a.x, t.players.a.y);
  if (!inLane(t.players.a) || Math.abs(Math.abs(sideLane.v) - (width / 2 - t.players.a.pathingRadius)) > 1e-6) throw new Error('통로 옆 벽 앞에서 멈추지 않았습니다');
  // 벽에 비스듬히 우클릭 → 벽을 따라 미끄러짐 (라인 방향으로 전진)
  const diag = { x: t.players.a.x + (dir.x - dir.y) * 3000, y: t.players.a.y + (dir.y + dir.x) * 3000 };
  const u0 = sideLane.u;
  t = step(t, [{ playerId: 'a', type: 'move', x: diag.x, y: diag.y }]);
  for (let i = 0; i < 60; i++) t = step(t);
  if (!(worldToLane(map, t.players.a.x, t.players.a.y).u > u0 + 200) || !inLane(t.players.a)) throw new Error('벽을 따라 미끄러지지 않았습니다');
  // 통로 밖을 찍은 순간이동·어택땅·순간이동 치트도 통로 안
  const outside = { x: 0, y: 0 };
  if (!inLane(clampToMap(outside.x, outside.y, 35, map))) throw new Error('벽 밖 지점이 통로 안으로 맞춰지지 않았습니다');
  // (어택땅은 적이 없는 상태에서: 적이 있으면 먼저 공격하느라 목적지까지 오래 걸림)
  const alone = addPlayer(real, createPlayer({ id: 'a', name: 'A', team: 'blue', x: blue.x, y: blue.y, championId: id }));
  t = step(alone, [{ playerId: 'a', type: 'attackMove', x: outside.x, y: outside.y }]);
  for (let i = 0; i < 30 * 40; i++) t = step(t);
  if (t.players.a.attackMoveTarget || !inLane(t.players.a)) throw new Error('벽 밖 어택땅이 끝나지 않았거나 통로 밖으로 나갔습니다');
  t = step(s, [{ playerId: 'a', type: 'debug', action: 'teleport', x: outside.x, y: outside.y }]);
  if (!inLane(t.players.a)) throw new Error('순간이동 치트가 통로 밖으로 보냈습니다');
  // 라인을 따라 평타
  t = step(s, [{ playerId: 'a', type: 'attack', targetId: 'b' }]);
  for (let i = 0; i < 90; i++) t = step(t);
  if (!(t.players.b.hp < t.players.b.maxHp)) throw new Error('라인 위의 적에게 평타가 맞지 않았습니다');
  // 허수아비 왔다 갔다: 라인 방향, 통로 안
  t = step(s, [{ playerId: 'a', type: 'debug', action: 'setDummyMode', targetId: 'b', mode: 'patrol' }]);
  let minU = Infinity;
  let maxU = -Infinity;
  for (let i = 0; i < 30 * 6; i++) {
    t = step(t);
    const { u } = worldToLane(map, t.players.b.x, t.players.b.y);
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    if (!inLane(t.players.b)) throw new Error('왔다 갔다 하는 허수아비가 통로 밖으로 나갔습니다');
  }
  if (maxU - minU < 500) throw new Error('허수아비가 라인 방향으로 왔다 갔다 하지 않습니다');
  console.log(`✓ 대각선 맵 (${map.width.toFixed(0)}×${map.height.toFixed(0)} 안에 통로 ${length}×${width}: 시작 지점, 옆 벽 충돌, 벽 미끄러짐, 벽 밖 어택땅·순간이동, 라인 평타, 허수아비 왔다 갔다)`);
} catch (e) {
  fail(`대각선 맵: ${e.message}`);
}

// 포탑
try {
  const id = Object.keys(CHAMPIONS)[0];
  const champ = CHAMPIONS[id];
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  // 포탑만 있는 상태 + 챔피언 목록 [{ id, team, x, y? }]
  const withTurrets = (units, opts = {}) => {
    let s = createGameState({ turrets: true, ...opts });
    for (const u of units) s = addPlayer(s, createPlayer({ championId: id, name: u.id, y: s.turrets['turret-blue'].y, ...u }));
    return s;
  };
  const run = (s, n, inputs = []) => {
    for (let i = 0; i < n; i++) s = step(s, i === 0 ? inputs : []);
    return s;
  };
  const tb = createGameState({ turrets: true }).turrets['turret-blue'];
  const tr = createGameState({ turrets: true }).turrets['turret-red'];
  for (const [t, pos] of [[tb, TURRET.positions.blue], [tr, TURRET.positions.red]]) {
    const l = worldToLane(TEST_MAP, t.x, t.y);
    if (!near(l.u, pos.u) || !near(l.v, pos.v)) throw new Error('포탑 위치가 통로 기준 좌표와 다릅니다');
  }
  // 미니언 통행로(라인 가운데)를 막지 않는다
  for (const t of [tb, tr]) {
    if (Math.abs(worldToLane(TEST_MAP, t.x, t.y).v) <= TURRET.obstacleRadius + MINIONS.melee.pathingRadius) throw new Error('포탑 지형이 미니언 통행로를 막습니다');
  }
  // 대각선 맵: 라인 방향 사이 3600, 맵 중앙 기준 점대칭
  const dt = createRealGameState().turrets;
  const db = dt['turret-blue'];
  const dr = dt['turret-red'];
  const realMap = createRealGameState().map;
  const lb = worldToLane(createRealGameState().map, db.x, db.y);
  const lr = worldToLane(createRealGameState().map, dr.x, dr.y);
  // 블루는 화면 왼쪽 위(x, y 모두 작아지는 쪽)로 비켜 있다
  const onLine = laneToWorldReal(createRealGameState().map, lb.u, 0);
  if (!(db.x < onLine.x && db.y < onLine.y)) throw new Error('블루 포탑이 라인 가운데에서 왼쪽 위로 비켜 있지 않습니다');
  if (!near(lr.u - lb.u, 3600, 1e-6) || !near(lb.v, -lr.v, 1e-6) || !near((db.x + dr.x) / 2, realMap.width / 2, 1e-6) || !near((db.y + dr.y) / 2, realMap.height / 2, 1e-6)) {
    throw new Error(`대각선 맵 포탑 위치가 다릅니다 (라인 방향 3600, 맵 중앙 점대칭): 파랑 (${db.x.toFixed(1)}, ${db.y.toFixed(1)}), 빨강 (${dr.x.toFixed(1)}, ${dr.y.toFixed(1)})`);
  }

  // 시간에 따른 능력치
  if (turretAttackDamage(0) !== 185 || turretAttackDamage(59.9) !== 185 || turretAttackDamage(60) !== 194 || turretAttackDamage(12 * 60) !== 293 || turretAttackDamage(30 * 60) !== 293) {
    throw new Error('포탑 공격력 성장이 185 + 9/분 (최대 293)이 아닙니다');
  }
  if (turretResist(0) !== 60 || turretResist(719) !== 60 || turretResist(720) !== 40) throw new Error('포탑 방어력이 12분에 60 → 40이 되지 않습니다');

  // 지형: 포탑을 가로질러 이동하면 돌아서 지나가고, 포탑 원 안으로 들어가지 않는다
  const minGap = TURRET.obstacleRadius + champ.pathingRadius;
  let s = withTurrets([{ id: 'a', team: 'red', x: tb.x - 600 }]);
  s = { ...s, turrets: {} }; // 공격받지 않게 포탑 유닛만 빼고 지형은 남긴다
  s = step(s, [{ playerId: 'a', type: 'move', x: tb.x + 600, y: tb.y }]);
  let minD = Infinity;
  for (let i = 0; i < 30 * 6; i++) {
    s = step(s);
    minD = Math.min(minD, Math.hypot(s.players.a.x - tb.x, s.players.a.y - tb.y));
  }
  if (minD < minGap - 1e-6) throw new Error(`포탑 지형 안으로 들어갔습니다 (중심 거리 ${minD.toFixed(1)})`);
  if (!(s.players.a.x > tb.x + 500)) throw new Error('포탑 지형에 막혀 반대편으로 지나가지 못했습니다');
  // 포탑 가운데를 찍으면 바깥이 목표, 순간이동·점멸로도 들어갈 수 없다
  s = withTurrets([{ id: 'a', team: 'blue', x: tb.x - 300 }]);
  let t = step(s, [{ playerId: 'a', type: 'move', x: tb.x, y: tb.y }]);
  if (Math.hypot(t.players.a.target.x - tb.x, t.players.a.target.y - tb.y) < minGap - 1e-6) throw new Error('포탑 지형 안이 이동 목표가 되었습니다');
  t = step(s, [{ playerId: 'a', type: 'summoner', slot: 'F', x: tb.x, y: tb.y }]);
  if (Math.hypot(t.players.a.x - tb.x, t.players.a.y - tb.y) < minGap - 1e-6) throw new Error('점멸로 포탑 지형 안에 들어갔습니다');
  t = step(s, [{ playerId: 'a', type: 'debug', action: 'teleport', x: tb.x + 10, y: tb.y }]);
  if (Math.hypot(t.players.a.x - tb.x, t.players.a.y - tb.y) < minGap - 1e-6) throw new Error('순간이동으로 포탑 지형 안에 들어갔습니다');

  // 사거리: 포탑 중심 ~ 챔피언 가장자리 750
  const edge = TURRET.range + champ.gameplayRadius;
  s = run(withTurrets([{ id: 'a', team: 'red', x: tb.x - edge - 1 }]), 5);
  if (s.turrets['turret-blue'].targetId) throw new Error('사거리 밖 챔피언을 대상으로 잡았습니다');
  s = run(withTurrets([{ id: 'a', team: 'red', x: tb.x - edge + 1 }]), 2);
  if (s.turrets['turret-blue'].targetId !== 'a') throw new Error('사거리 안 챔피언을 대상으로 잡지 않았습니다');
  if (s.turrets['turret-blue'].attackState !== 'acquire') throw new Error('새 대상을 잡았는데 포착 단계가 아닙니다');

  // 공격 흐름: 포착 8틱(0.25초) → 선딜레이 6틱(0.2초) → 발사, 이후 36틱(1.2초)마다
  const ACQ = Math.ceil(TURRET.acquireTime / TICK_DT - 1e-6);
  const WIN = Math.ceil(TURRET.windupTime / TICK_DT - 1e-6);
  const PERIOD = Math.round(1 / TURRET.attackSpeed / TICK_DT);
  const shotTicks = (st, n, until = 3) => {
    const out = [];
    for (let i = 0; i < n && out.length < until; i++) {
      st = step(st);
      if (st.projectiles.some((p) => p.kind === 'turret' && p.ownerId === 'turret-blue' && p.x === st.turrets['turret-blue'].x && p.y === st.turrets['turret-blue'].y)) out.push(st.tick);
    }
    return out;
  };
  let tk;
  {
    let q = withTurrets([{ id: 'a', team: 'red', x: tb.x - 400 }]);
    q = { ...q, players: { ...q.players, a: { ...q.players.a, invulnerable: true } } };
    tk = shotTicks(q, 120);
  }
  if (tk[0] !== ACQ + WIN || tk[1] - tk[0] !== PERIOD || tk[2] - tk[1] !== PERIOD) {
    throw new Error(`포탑 발사 틱 ${tk.join(', ')} (예상 ${ACQ + WIN}, ${ACQ + WIN + PERIOD}, ${ACQ + WIN + PERIOD * 2})`);
  }
  if (ACQ !== 8 || WIN !== 6 || PERIOD !== 36) throw new Error(`포착 ${ACQ}틱·선딜레이 ${WIN}틱·주기 ${PERIOD}틱 (예상 8·6·36)`);
  const moveA = (st, x) => ({ ...st, players: { ...st.players, a: { ...st.players.a, x, target: null } } });
  // 위빙: 포착 중 사거리 밖으로 나갔다 들어오면 포착을 처음부터
  {
    let q = withTurrets([{ id: 'a', team: 'red', x: tb.x - 400 }]);
    q = run(q, ACQ - 2);
    q = step(moveA(q, tb.x - 2000));
    if (q.turrets['turret-blue'].targetId || q.turrets['turret-blue'].attackState !== 'idle') throw new Error('포착 중 사거리를 나갔는데 포착이 취소되지 않았습니다');
    q = moveA(q, tb.x - 400);
    const t0 = q.tick;
    const w = shotTicks(q, 60, 1);
    if (w[0] - t0 !== ACQ + WIN) throw new Error(`다시 들어온 뒤 ${w[0] - t0}틱 만에 쐈습니다 (예상 ${ACQ + WIN}, 포착 처음부터)`);
  }
  // 선딜레이 중 사거리 밖 → 취소, 공격 타이머 0
  {
    let q = withTurrets([{ id: 'a', team: 'red', x: tb.x - 400 }]);
    q = run(q, ACQ + 2);
    if (q.turrets['turret-blue'].attackState !== 'windup') throw new Error('선딜레이 단계가 아닙니다');
    q = step(moveA(q, tb.x - 2000));
    const tt = q.turrets['turret-blue'];
    if (tt.windupTargetId || tt.attackTimer !== 0 || q.projectiles.some((p) => p.kind === 'turret')) throw new Error('선딜레이 중 사거리를 나갔는데 공격이 취소되지 않았습니다');
  }
  // 공격하던 대상을 잃고, 이미 사거리 안에 있던 적으로 바꾸면 포착 생략 / 대기 중 새로 들어온 적은 포착
  {
    let q = withTurrets([{ id: 'a', team: 'red', x: tb.x - 300 }, { id: 'b', team: 'red', x: tb.x + 600 }]);
    q = { ...q, players: { ...q.players, a: { ...q.players.a, invulnerable: true } } };
    q = run(q, ACQ + WIN + 2); // a에게 한 발 쏘고 쿨다운
    if (q.turrets['turret-blue'].targetId !== 'a' || q.turrets['turret-blue'].attackState !== 'cooldown') throw new Error('대상 바꾸기 검사 준비가 안 되었습니다');
    q = step(moveA(q, tb.x - 2000));
    if (q.turrets['turret-blue'].targetId !== 'b' || q.turrets['turret-blue'].acquireTimer !== null) throw new Error('이미 사거리 안에 있던 적으로 바꿀 때 포착을 다시 했습니다');
    // 포착 중에 대상을 잃으면 다음 대상은 포착을 다시 한다
    let r2 = withTurrets([{ id: 'a', team: 'red', x: tb.x - 300 }, { id: 'b', team: 'red', x: tb.x + 600 }]);
    r2 = run(r2, 3);
    r2 = step(moveA(r2, tb.x - 2000));
    if (r2.turrets['turret-blue'].targetId !== 'b' || r2.turrets['turret-blue'].attackState !== 'acquire') throw new Error('포착 중 대상을 잃었을 때 다음 대상을 포착하지 않았습니다');
  }
  if (s.turrets['turret-red'].targetId) throw new Error('같은 팀 포탑이 공격했습니다');

  // 피해: 185 × 방어 관통 30% × 피해 증가 (100%, 140%, 180%, 220%, 220%), 공격 주기 1/0.83초
  s = withTurrets([{ id: 'a', team: 'red', x: tb.x - 400 }]);
  s = { ...s, players: { ...s.players, a: { ...s.players.a, hp: 5000, maxHp: 5000 } } }; // 5발을 다 맞도록
  const hits = [];
  const hitTicks = [];
  for (let i = 0; i < Math.ceil(30 * 5.5 / TURRET.attackSpeed); i++) {
    s = step(s);
    for (const ev of s.events) if (ev.type === 'damage' && ev.sourceId === 'turret-blue') { hits.push(ev); hitTicks.push(s.tick); }
    if (hits.length >= 5) break;
  }
  const mult = armorMultiplier(champ.armor * (1 - TURRET.armorPen));
  const expectRaw = [1, 1.4, 1.8, 2.2, 2.2].map((m) => 185 * m);
  hits.forEach((ev, i) => {
    if (!near(ev.raw, expectRaw[i], 1e-6) || !near(ev.amount, expectRaw[i] * mult, 1e-6)) {
      throw new Error(`${i + 1}번째 포탑 공격 피해 ${ev.raw.toFixed(1)} → ${ev.amount.toFixed(1)} (예상 ${expectRaw[i].toFixed(1)} → ${(expectRaw[i] * mult).toFixed(1)})`);
    }
  });
  if (hits.length < 5) throw new Error(`포탑 공격이 ${hits.length}번만 맞았습니다`);
  const gap = (hitTicks[2] - hitTicks[1]) * TICK_DT;
  if (Math.abs(gap - 1 / TURRET.attackSpeed) > TICK_DT + 1e-6) throw new Error(`포탑 공격 간격 ${gap.toFixed(2)}초 (예상 ${(1 / TURRET.attackSpeed).toFixed(2)})`);
  // 3초 동안 안 맞으면 초기화: 사거리 밖으로 나갔다가 돌아온다
  let r = { ...s, players: { ...s.players, a: { ...s.players.a, x: tb.x - 2000, target: null } } };
  r = run(r, 30 * 3 + 30);
  if (r.turrets['turret-blue'].rampStacks !== 0) throw new Error('3초가 지나도 피해 증가가 초기화되지 않았습니다');
  // 3초 안에 다시 맞으면 유지 (대상이 바뀌어도): 다른 챔피언 b가 바로 들어온다
  r = { ...s, players: { ...s.players, a: { ...s.players.a, x: tb.x - 2000, target: null } } };
  r = addPlayer(r, createPlayer({ id: 'b', name: 'b', team: 'red', x: tb.x + 400, y: tb.y, championId: id }));
  let bHit = null;
  for (let i = 0; i < 60 && !bHit; i++) {
    r = step(r);
    bHit = r.events.find((ev) => ev.type === 'damage' && ev.targetId === 'b' && ev.sourceId === 'turret-blue');
  }
  if (!bHit || !near(bHit.raw, 185 * 2.2)) throw new Error(`대상을 바꾸니 피해 증가가 초기화되었습니다 (${bHit?.raw.toFixed(1)})`);

  // 대상 유지: 처음 잡은 대상이 사거리 안에 있으면 더 가까운 적이 와도 바꾸지 않는다
  s = run(withTurrets([{ id: 'a', team: 'red', x: tb.x - 600 }]), 3);
  s = addPlayer(s, createPlayer({ id: 'b', name: 'b', team: 'red', x: tb.x + 250, y: tb.y, championId: id }));
  s = run(s, 30);
  if (s.turrets['turret-blue'].targetId !== 'a') throw new Error('더 가까운 적이 오자 대상을 바꿨습니다');
  // 대상이 사거리 밖으로 나가면 다음 대상으로
  s = { ...s, players: { ...s.players, a: { ...s.players.a, x: tb.x - 2000 } } };
  s = run(s, 2);
  if (s.turrets['turret-blue'].targetId !== 'b') throw new Error('대상이 사거리 밖으로 나갔는데 다음 대상으로 바꾸지 않았습니다');
  // 처음 고를 때는 가장 가까운 적
  s = run(withTurrets([{ id: 'a', team: 'red', x: tb.x - 600 }, { id: 'b', team: 'red', x: tb.x + 300 }]), 2);
  if (s.turrets['turret-blue'].targetId !== 'b') throw new Error('가장 가까운 적을 먼저 고르지 않았습니다');
  // 타겟 불가가 되면 대상 해제, 날아가던 투사체도 사라진다
  s = run(withTurrets([{ id: 'a', team: 'red', x: tb.x - 700 }]), ACQ + WIN + 1);
  if (!s.projectiles.some((p) => p.kind === 'turret')) throw new Error('타겟 불가 검사용 포탑 투사체가 없습니다');
  s = step({ ...s, players: { ...s.players, a: { ...s.players.a, targetable: false } } });
  if (s.projectiles.some((p) => p.kind === 'turret') || s.turrets['turret-blue'].targetId) throw new Error('타겟 불가가 되었는데 포탑 투사체·대상이 남았습니다');

  // 어그로: 포탑 사거리 안의 적 챔피언(c)이 포탑 근처 아군 챔피언(ally)을 때리면 c로 전환
  s = withTurrets([
    { id: 'b', team: 'red', x: tb.x - 300 }, // 포탑이 먼저 잡는 대상
    { id: 'c', team: 'red', x: tb.x + 600 }, // 공격자
    { id: 'ally', team: 'blue', x: tb.x + 600 + champ.attack.range + champ.gameplayRadius * 2 - 50 },
  ]);
  s = run(s, 3);
  if (s.turrets['turret-blue'].targetId !== 'b') throw new Error('어그로 검사 준비: 포탑이 b를 잡지 않았습니다');
  s = step(s, [{ playerId: 'c', type: 'attack', targetId: 'ally' }]);
  let switched = false;
  for (let i = 0; i < 60 && !switched; i++) {
    s = step(s);
    switched = s.turrets['turret-blue'].targetId === 'c';
    if (!switched && s.events.some((ev) => ev.type === 'damage' && ev.targetId === 'ally')) throw new Error('아군이 맞았는데 어그로가 전환되지 않았습니다');
  }
  if (!switched) throw new Error('어그로가 전환되지 않았습니다');
  if (s.turrets['turret-blue'].acquireTimer !== null) throw new Error('어그로 전환인데 포착 단계를 거칩니다');
  // 선딜레이 중 어그로: 준비 중인 공격은 원래 대상(b)에게, 다음 공격부터 c
  {
    let q = withTurrets([
      { id: 'b', team: 'red', x: tb.x - 300 },
      { id: 'c', team: 'red', x: tb.x + 600 },
      { id: 'ally', team: 'blue', x: tb.x + 600 + champ.attack.range + champ.gameplayRadius * 2 - 50 },
    ]);
    q = { ...q, players: { ...q.players, b: { ...q.players.b, invulnerable: true }, ally: { ...q.players.ally, invulnerable: true } } };
    q = run(q, ACQ + 1); // b에게 선딜레이 시작
    if (q.turrets['turret-blue'].windupTargetId !== 'b') throw new Error('선딜레이 어그로 검사 준비가 안 되었습니다');
    const ev = { type: 'damage', targetId: 'ally', sourceId: 'c', raw: 10, amount: 0 };
    // 이번 틱에 c가 ally를 때린 피해 이벤트를 포탑 로직에 직접 넣어 확인
    const tt = { ...q.turrets['turret-blue'] };
    const units = { ...q.players, ...q.turrets, 'turret-blue': tt };
    updateTurret(tt, units, [ev], TICK_DT);
    if (tt.targetId !== 'c' || tt.windupTargetId !== 'b') throw new Error('선딜레이 중 어그로 전환 시 준비 중인 공격 대상이 바뀌었습니다');
  }
  // 무적(보호막)에 막혀도 전환
  s = withTurrets([
    { id: 'b', team: 'red', x: tb.x - 300 },
    { id: 'c', team: 'red', x: tb.x + 600 },
    { id: 'ally', team: 'blue', x: tb.x + 600 + champ.attack.range + champ.gameplayRadius * 2 - 50 },
  ]);
  s = run(s, 3);
  s = { ...s, players: { ...s.players, ally: { ...s.players.ally, invulnerable: true } } };
  s = step(s, [{ playerId: 'c', type: 'attack', targetId: 'ally' }]);
  switched = false;
  for (let i = 0; i < 60 && !switched; i++) {
    s = step(s);
    switched = s.turrets['turret-blue'].targetId === 'c';
  }
  if (!switched) throw new Error('피해가 막혔을 때 어그로가 전환되지 않았습니다');
  // 공격자가 포탑 사거리 밖이면 전환 안 됨
  s = withTurrets([
    { id: 'b', team: 'red', x: tb.x - 300 },
    { id: 'c', team: 'red', x: tb.x + 1000 },
    { id: 'ally', team: 'blue', x: tb.x + 1000 - champ.attack.range - champ.gameplayRadius * 2 + 50 },
  ]);
  s = run(s, 3);
  s = step(s, [{ playerId: 'c', type: 'attack', targetId: 'ally' }]);
  for (let i = 0; i < 60; i++) {
    s = step(s);
    if (s.turrets['turret-blue'].targetId === 'c') throw new Error('포탑 사거리 밖 공격자로 어그로가 전환되었습니다');
  }

  // 챔피언이 포탑 공격: 총 공격력 + 주문력 60%, 치명타 없음, 물리/마법은 추가 공격력 vs 주문력 60%
  const attackTurret = { playerId: 'a', type: 'attack', targetId: 'turret-red' };
  const firstTurretHit = (p) => {
    let q = withTurrets([{ id: 'a', team: 'blue', x: tr.x - 500, ...p }]);
    q = { ...q, players: { ...q.players, a: { ...q.players.a, ...p, invulnerable: true } } };
    q = step(q, [attackTurret]);
    for (let i = 0; i < 90; i++) {
      q = step(q);
      const ev = q.events.find((e) => e.type === 'damage' && e.targetId === 'turret-red');
      if (ev) return ev;
    }
    return null;
  };
  let ev = firstTurretHit({ critChance: 1 });
  // (근처에 적 미니언이 없어 강화 방어로 80% 감소)
  if (!ev || ev.crit || !near(ev.raw, champ.attack.damage) || ev.damageType !== 'physical' || !near(ev.amount, champ.attack.damage * armorMultiplier(60) * (1 - TURRET.reinforcedReduction))) {
    throw new Error(`포탑 평타 피해가 다릅니다 (${ev?.raw}, ${ev?.damageType}, 치명타 ${ev?.crit})`);
  }
  ev = firstTurretHit({ abilityPower: 100 });
  if (!ev || !near(ev.raw, champ.attack.damage + 60) || ev.damageType !== 'magic') throw new Error('주문력이 높을 때 포탑 평타가 마법 피해 (공격력 + 주문력 60%)가 아닙니다');
  ev = firstTurretHit({ attackDamage: champ.attack.damage + 80, abilityPower: 100 });
  if (!ev || !near(ev.raw, champ.attack.damage + 80 + 60) || ev.damageType !== 'physical') throw new Error('추가 공격력이 높을 때 포탑 평타가 물리 피해가 아닙니다');
  // 스킬은 포탑을 맞히지 않는다 (Q를 포탑 쪽으로)
  s = withTurrets([{ id: 'a', team: 'blue', x: tr.x - 500 }]);
  s = { ...s, players: { ...s.players, a: { ...s.players.a, invulnerable: true } } };
  s = run(s, 60, [{ playerId: 'a', type: 'cast', skill: 'Q', x: tr.x, y: tr.y }]);
  if (s.turrets['turret-red'].hp !== TURRET.maxHp) throw new Error('스킬이 포탑을 맞혔습니다');

  // 파괴: 체력 0 → 파괴, 공격 중단, 지형은 남는다
  s = withTurrets([{ id: 'a', team: 'blue', x: tr.x - 500 }]);
  s = { ...s, players: { ...s.players, a: { ...s.players.a, invulnerable: true } }, turrets: { ...s.turrets, 'turret-red': { ...s.turrets['turret-red'], hp: 1 } } };
  s = step(s, [attackTurret]);
  for (let i = 0; i < 90 && !s.turrets['turret-red'].destroyed; i++) s = step(s);
  const dead = s.turrets['turret-red'];
  if (!dead.destroyed || dead.hp !== 0 || dead.targetable !== false) throw new Error('체력 0인 포탑이 파괴되지 않았습니다');
  s = step(s);
  if (s.players.a.attackTargetId) throw new Error('파괴된 포탑을 계속 공격합니다');
  const shotsBefore = s.projectiles.filter((p) => p.ownerId === 'turret-red').length;
  s = run(s, 60);
  if (s.turrets['turret-red'].targetId || s.projectiles.filter((p) => p.ownerId === 'turret-red').length > shotsBefore) throw new Error('파괴된 포탑이 공격합니다');
  if (!s.map.obstacles.some((o) => o.id === 'turret-red')) throw new Error('파괴 후 포탑 지형이 사라졌습니다');
  t = step(s, [{ playerId: 'a', type: 'debug', action: 'teleport', x: tr.x, y: tr.y }]);
  if (Math.hypot(t.players.a.x - tr.x, t.players.a.y - tr.y) < minGap - 1e-6) throw new Error('파괴된 포탑 지형 안으로 들어갔습니다');
  // 체력 0 챔피언: 0에서 멈추고, 포탑은 더 이상 공격하지 않는다
  s = withTurrets([{ id: 'a', team: 'red', x: tb.x - 400 }]);
  s = { ...s, players: { ...s.players, a: { ...s.players.a, hp: 50 } } };
  s = run(s, 30 * 4);
  if (s.players.a.hp !== 0 || s.turrets['turret-blue'].targetId) throw new Error('체력 0 챔피언 처리 (0에서 멈춤, 대상 해제)가 다릅니다');

  console.log(`✓ 포탑 공격 흐름 (포착 ${ACQ}틱 → 선딜레이 ${WIN}틱 → 발사, ${PERIOD}틱 주기, 위빙, 선딜레이 취소, 사거리 안 적으로 바꾸면 포착 생략, 어그로 포착 생략·준비 중 공격 유지)`);
  console.log(`✓ 포탑 (위치 u,v=${TURRET.positions.blue.u},${TURRET.positions.blue.v}/${TURRET.positions.red.u},${TURRET.positions.red.v} 통행로 비킴, 지형 반경 ${TURRET.obstacleRadius}: 우회·점멸·순간이동 차단, 사거리 ${TURRET.range}, 피해 ${hits.map((h) => h.amount.toFixed(1)).join('/')}, 3초 초기화·대상 바뀌어도 유지, 대상 유지·가까운 순, 타겟 불가, 어그로 전환(막혀도)·사거리 밖 제외, 포탑 평타 물리/마법·치명타 없음, 스킬 무시, 파괴·지형 유지, 성장 185→293·방어 60→40)`);
} catch (e) {
  fail(`포탑: ${e.message}`);
}

// 미니언 M1: 웨이브 일정·구성, 업그레이드 능력치, 한 마리씩 생성, 라인 이동·충돌, 개발자 기능
try {
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
  // 일정 전체 (40분까지): 웨이브별 시각과 구성 (파랑 기준)
  const w = createWaveState();
  const specs = updateWaves(w, 40 * 60 + 5, TEST_MAP); // 40:00 웨이브까지 다 나오도록 5초 여유
  const waves = [];
  for (const sp of specs) {
    if (sp.team !== 'blue') continue;
    (waves[sp.wave - 1] ??= []).push(sp.type);
  }
  // 웨이브 시각: 일정 함수로 차례대로
  const times = [];
  for (let t = MINION_WAVES.firstWave; t <= 40 * 60; t += waveInterval(t)) times.push(t);
  const has = (list) => list.every((x) => times.some((t) => near(t, x, 1e-6)));
  // 첫 웨이브는 firstWave, 다음 웨이브까지: 14:00 전 웨이브는 30초, 그 뒤 25초, 다음 웨이브가 30:00을 넘으면 20초
  const FW = MINION_WAVES.firstWave;
  const expectGap = (t) => (t < 14 * 60 ? 30 : t + 25 > 30 * 60 + 1e-6 ? 20 : 25);
  const badGap = times.findIndex((t, i) => i > 0 && !near(t - times[i - 1], expectGap(times[i - 1]), 1e-6));
  if (!near(times[0], FW, 1e-6) || badGap !== -1) {
    throw new Error(`웨이브 시각이 다릅니다: ${times.slice(0, 3).map(fmt)} … ${times.filter((t) => t > 13 * 60 && t < 14.5 * 60).map(fmt)} … ${times.filter((t) => t > 29 * 60 && t < 31 * 60).map(fmt)}`);
  }
  if (!times.some((t) => t >= 14 * 60 && t < 14 * 60 + 30) || !times.some((t) => t >= 30 * 60 && t < 30 * 60 + 25)) throw new Error('14분·30분 전환이 다릅니다');
  if (waves.length !== times.length) throw new Error(`웨이브 수 ${waves.length} (일정 ${times.length})`);
  // 구성: 대포는 3번째 웨이브부터, 15분 전 3번째마다, 15분부터 2번째마다, 25분부터 매번
  const cannonWaves = waves.map((ws, i) => (ws.includes('cannon') ? i + 1 : 0)).filter(Boolean);
  if (cannonWaves[0] !== 3 || cannonWaves[1] !== 6) throw new Error(`대포 웨이브가 3, 6번째가 아닙니다: ${cannonWaves.slice(0, 4)}`);
  for (let i = 1; i < cannonWaves.length; i++) {
    const t = times[cannonWaves[i] - 1];
    const gap = cannonWaves[i] - cannonWaves[i - 1];
    const expect = t >= 25 * 60 ? 1 : t >= 15 * 60 ? 2 : 3;
    if (gap !== expect) throw new Error(`${fmt(t)} 대포 웨이브 간격 ${gap} (예상 ${expect})`);
  }
  waves.forEach((ws, i) => {
    const t = times[i];
    const c = ws.includes('cannon');
    const melee = ws.filter((x) => x === 'melee').length;
    const caster = ws.filter((x) => x === 'caster').length;
    const em = c && t >= 14 * 60 ? 2 : 3;
    const ec = t >= 30 * 60 ? 2 : 3;
    if (melee !== em || caster !== ec) throw new Error(`${fmt(t)} 웨이브 구성 근접 ${melee}·원거리 ${caster} (예상 ${em}·${ec})`);
    const order = ws.join(',');
    const expectOrder = [...Array(em).fill('melee'), ...(c ? ['cannon'] : []), ...Array(ec).fill('caster')].join(',');
    if (order !== expectOrder) throw new Error(`${fmt(t)} 생성 순서 ${order}`);
  });

  // 업그레이드: 첫 웨이브 1회, 90초마다 +1 / 표의 값
  if (upgradeCount(FW - 0.1) !== 0 || upgradeCount(FW) !== 1 || upgradeCount(FW + 89.9) !== 1 || upgradeCount(FW + 90) !== 2 || upgradeCount(FW + 450) !== 6) throw new Error('업그레이드 횟수가 다릅니다');
  const table = {
    1: [465, 11, 284, 21, 835, 37.5],
    6: [640, 14, 332, 31.25, 1260, 47.5],
    10: [780, 26, 380, 48.25, 1600, 63.5],
    26: [1340, 74, 572, 116.25, 2960, 126],
    29: [1445, 80, 600, 125, 3215, 126],
    30: [1480, 80, 600, 125, 3300, 126],
  };
  for (const n in table) {
    const got = [MINIONS.melee.hp, MINIONS.melee.attackDamage, MINIONS.caster.hp, MINIONS.caster.attackDamage, MINIONS.cannon.hp, MINIONS.cannon.attackDamage].map((st) => minionStat(st, Number(n)));
    if (got.some((v, i) => !near(v, table[n][i], 1e-9))) throw new Error(`${n}회 업그레이드 능력치 ${got.join('/')} (표 ${table[n].join('/')})`);
  }
  // 반경: 근접·원거리 판정·선택 39 / 이동 충돌 27.87185, 대포 45 / 32.87185
  for (const [t, g, pr] of [['melee', 39, 27.87185], ['caster', 39, 27.87185], ['cannon', 45, 32.87185]]) {
    const m = createMinion({ id: 'x', team: 'blue', type: t, upgrade: 1, wave: 1, map: TEST_MAP });
    if (m.gameplayRadius !== g || m.selectionRadius !== g || m.pathingRadius !== pr) throw new Error(`${t} 반경 ${m.gameplayRadius}/${m.selectionRadius}/${m.pathingRadius} (예상 ${g}/${g}/${pr})`);
  }
  if (minionStat(MINIONS.cannon.hp, 60) !== 5850 || minionStat(MINIONS.cannon.hp, 80) !== 5850) throw new Error('대포 체력 최대 5850이 아닙니다');

  // 생성: 첫 웨이브 시각(firstWave)에 시작 지점에서 맨 앞(근접)부터 0.5초 간격으로 한 마리씩
  let s = createGameState({ minions: true });
  const spawnLog = [];
  for (let i = 0; i < 30 * (FW + 4); i++) {
    const before = new Set(Object.keys(s.minions));
    s = step(s);
    for (const id in s.minions) if (!before.has(id)) spawnLog.push({ t: s.time, m: s.minions[id] });
  }
  const blueLog = spawnLog.filter((e) => e.m.team === 'blue');
  if (blueLog.length !== 6 || spawnLog.length !== 12) throw new Error(`첫 웨이브 생성 수 ${blueLog.length}/${spawnLog.length}`);
  blueLog.forEach((e, i) => {
    if (!near(e.t, FW + i * MINION_WAVES.spawnInterval, 1e-6)) throw new Error(`${i + 1}번째 미니언 생성 시각 ${e.t.toFixed(3)}`);
    if (e.m.minionType !== (i < 3 ? 'melee' : 'caster')) throw new Error(`${i + 1}번째 미니언이 ${e.m.minionType}`);
    if (e.m.upgrade !== 1 || e.m.maxHp !== (i < 3 ? 465 : 284)) throw new Error('첫 웨이브 능력치가 업그레이드 1회 값이 아닙니다');
  });
  // 생성 위치: 시작 지점 (생성된 틱에 한 틱만큼 움직였을 수 있다)
  const firstBlue = blueLog[0].m;
  if (Math.abs(worldToLane(TEST_MAP, firstBlue.x, firstBlue.y).u - TEST_MAP.spawns.blue.x) > MINION_WAVES.moveSpeed * TICK_DT + 1e-6) throw new Error('생성 위치가 시작 지점이 아닙니다');

  // 이동: 라인을 따라가며 포탑 지형에 들어가지 않고, 상대 진영 끝에 도착해 멈춘다
  s = createGameState({ minions: true, turrets: true });
  s = { ...s, turrets: {} }; // 포탑 공격 없이 지형만
  const obsMin = TURRET.obstacleRadius + MINIONS.melee.pathingRadius;
  let worst = Infinity;
  let offPath = false;
  const turretUs = s.map.obstacles.map((o) => worldToLane(TEST_MAP, o.x, o.y).u);
  for (let i = 0; i < 30 * 95; i++) {
    s = step(s);
    for (const m of Object.values(s.minions)) {
      for (const o of s.map.obstacles) worst = Math.min(worst, Math.hypot(m.x - o.x, m.y - o.y));
      // 포탑 옆을 지날 때 라인 가운데에서 벗어나지 않는다 (포탑 지형이 통행로를 막지 않음)
      const lm = worldToLane(TEST_MAP, m.x, m.y);
      if (turretUs.some((tu) => Math.abs(lm.u - tu) < 300) && Math.abs(lm.v) > 1e-6) offPath = true;
      const { u, v } = worldToLane(TEST_MAP, m.x, m.y);
      if (u < -1e-6 || u > TEST_MAP.lane.length + 1e-6 || Math.abs(v) > TEST_MAP.lane.width / 2 + 1e-6) throw new Error('미니언이 통로 밖으로 나갔습니다');
    }
    if (s.time > MINION_WAVES.firstWave + 1) s = { ...s, waves: { ...s.waves, enabled: false, queue: [] } }; // 첫 웨이브만
    s = { ...s, minions: Object.fromEntries(Object.entries(s.minions).filter(([, m]) => m.team === 'blue')) }; // 싸우지 않게 파랑만
  }
  if (worst < obsMin - 1e-6) throw new Error(`미니언이 포탑 지형 안으로 들어갔습니다 (${worst.toFixed(1)})`);
  if (offPath) throw new Error('포탑 지형이 미니언 통행로를 막아 미니언이 비켜 갔습니다');
  const blues = Object.values(s.minions).filter((m) => m.team === 'blue');
  const lead = Math.max(...blues.map((m) => worldToLane(TEST_MAP, m.x, m.y).u));
  if (!(lead > TEST_MAP.lane.length - 200)) throw new Error(`파랑 미니언이 상대 진영 끝에 도착하지 않았습니다 (u ${lead.toFixed(0)})`);
  const pos1 = blues.map((m) => `${m.x.toFixed(3)},${m.y.toFixed(3)}`).join(' ');
  s = run3(s, 30);
  const pos2 = Object.values(s.minions).filter((m) => m.team === 'blue').map((m) => `${m.x.toFixed(3)},${m.y.toFixed(3)}`).join(' ');
  if (pos1 !== pos2) throw new Error('끝에 도착한 미니언이 멈추지 않았습니다');
  // 미니언끼리 겹치지 않는다 (이동 충돌 반경)
  const ms = Object.values(s.minions);
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    if (Math.hypot(ms[i].x - ms[j].x, ms[i].y - ms[j].y) < ms[i].pathingRadius + ms[j].pathingRadius - 1) throw new Error('미니언끼리 겹쳤습니다');
  }

  // 챔피언과 부딪힘: 라인 가운데 서 있는 챔피언을 돌아서 지나간다
  {
    const id = Object.keys(CHAMPIONS)[0];
    let q = createGameState({ minions: true });
    const c = laneToWorldTest(2000);
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', x: c.x, y: c.y, championId: id })); // 같은 팀 (공격하지 않게)
    let minGap = Infinity;
    for (let i = 0; i < 30 * (MINION_WAVES.firstWave + 10); i++) {
      q = step(q);
      // 첫 웨이브 유체화는 따로 검사한다 (여기서는 몸 충돌만)
      q = { ...q, minions: Object.fromEntries(Object.entries(q.minions).map(([k, m]) => [k, { ...m, ghosted: false, ghostTimer: 0 }])) };
      for (const m of Object.values(q.minions)) minGap = Math.min(minGap, Math.hypot(m.x - q.players.a.x, m.y - q.players.a.y) - m.pathingRadius - q.players.a.pathingRadius);
      if (q.time > MINION_WAVES.firstWave + 1) q = { ...q, waves: { ...q.waves, enabled: false, queue: [] } };
    }
    if (minGap < -1e-6) throw new Error(`미니언이 챔피언 몸을 통과했습니다 (${minGap.toFixed(1)})`);
    if (!Object.values(q.minions).some((m) => m.team === 'blue' && worldToLane(TEST_MAP, m.x, m.y).u > 2500)) throw new Error('챔피언에 막혀 미니언이 지나가지 못했습니다');
    // 챔피언도 미니언을 통과하지 못한다
    const blocker = Object.values(q.minions).find((m) => m.team === 'blue');
    let r = { ...q, minions: { [blocker.id]: { ...blocker, target: null } }, players: { ...q.players, a: { ...q.players.a, x: blocker.x - 300, y: blocker.y } } };
    r = step(r, [{ playerId: 'a', type: 'move', x: blocker.x + 300, y: blocker.y }]);
    let cg = Infinity;
    for (let i = 0; i < 60; i++) {
      r = step(r);
      cg = Math.min(cg, Math.hypot(r.players.a.x - blocker.x, r.players.a.y - blocker.y) - r.players.a.pathingRadius - blocker.pathingRadius);
    }
    if (cg < -1e-6) throw new Error('챔피언이 미니언 몸을 통과했습니다');
  }

  // 개발자 기능: 생성 끄기·켜기, 시간 건너뛰기, 지금 웨이브, 모두 제거
  const dbg = (action, extra = {}) => ({ playerId: 'x', type: 'debug', action, ...extra });
  s = createGameState({ minions: true });
  s = step(s, [dbg('setMinionSpawning', { value: false })]);
  s = run3(s, 30 * (FW + 5)); // 첫 웨이브 시각이 지나도록
  if (Object.keys(s.minions).length || s.waves.waveCount !== 1) throw new Error('생성을 껐는데 미니언이 나왔거나 일정이 멈췄습니다');
  s = step(s, [dbg('setMinionSpawning', { value: true })]);
  if (!near(s.waves.nextWaveTime, FW + 30)) throw new Error(`다시 켰을 때 다음 웨이브 ${s.waves.nextWaveTime} (예상 ${FW + 30})`);
  s = step(s, [dbg('skipTime', { value: 5 * 60 })]);
  if (!(s.time > 5 * 60) || s.turrets === undefined || !(s.waves.nextWaveTime > s.time) || s.waves.nextWaveTime - s.time > 30 + 1e-6) throw new Error('시간 건너뛰기 후 일정이 맞지 않습니다');
  if (Object.keys(s.minions).length) throw new Error('시간 건너뛰기로 지나간 웨이브가 한꺼번에 나왔습니다');
  s = step(s, [dbg('spawnWave', { cannon: true })]);
  s = run3(s, 30 * 4);
  const kinds = Object.values(s.minions).filter((m) => m.team === 'blue').map((m) => m.minionType);
  if (!kinds.includes('cannon') || kinds.length !== 7) throw new Error(`지금 웨이브(대포 포함) 생성이 다릅니다: ${kinds}`);
  if (Object.values(s.minions).some((m) => m.upgrade !== upgradeCount(5 * 60 + TICK_DT * 2))) throw new Error('지금 웨이브의 업그레이드가 현재 시각 기준이 아닙니다');
  s = step(s, [dbg('clearMinions')]);
  if (Object.keys(s.minions).length) throw new Error('미니언 모두 제거가 되지 않았습니다');

  console.log(`✓ 미니언 생성·이동 (웨이브 ${times.length}개/40분: ${fmt(FW)} 시작, 14분 뒤 25초·30분 뒤 20초 간격, 대포 3·2·1웨이브마다, 14분 근접 2·30분 원거리 2, 업그레이드 표, 0.5초 간격 한 마리씩, 라인 이동·끝에서 정지, 포탑 지형·챔피언·미니언 충돌, 생성 끄기·시간 건너뛰기·지금 웨이브·제거)`);
} catch (e) {
  fail(`미니언: ${e.message}`);
}

// 미니언 M2: 공격·피해 규칙, 대상 우선순위, 챔피언·스킬이 미니언을 공격, 죽음
try {
  const id = Object.keys(CHAMPIONS)[0];
  const champ = CHAMPIONS[id];
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  // 미니언·챔피언을 통로 좌표(u, v)에 놓은 상태
  const world = ({ minions = [], champs = [], turrets = false } = {}) => {
    let q = createGameState({ turrets });
    const ms = {};
    for (const m of minions) {
      const mm = createMinion({ id: m.id, team: m.team, type: m.type, upgrade: m.upgrade ?? 1, wave: 2, map: TEST_MAP });
      const pos = laneToWorldTest(m.u, m.v ?? 0);
      ms[m.id] = { ...mm, x: pos.x, y: pos.y, target: null, ...(m.patch ?? {}) };
    }
    q = { ...q, minions: ms };
    for (const c of champs) {
      const pos = laneToWorldTest(c.u, c.v ?? 0);
      q = addPlayer(q, createPlayer({ id: c.id, name: c.id, team: c.team, x: pos.x, y: pos.y, championId: id, isDummy: c.dummy ?? false }));
      if (c.patch) q = { ...q, players: { ...q.players, [c.id]: { ...q.players[c.id], ...c.patch } } };
    }
    return q;
  };
  const dmgEvents = (q, n, filter) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      q = step(q);
      for (const ev of q.events) if (ev.type === 'damage' && filter(ev)) out.push({ ...ev, tick: q.tick });
    }
    return { q, out };
  };

  // 근접 vs 근접: 선딜레이 0.2초(6틱) 뒤 피해 = 공격력 + 대상 현재 체력 2%, 이후 1/1.25초마다
  {
    let q = world({ minions: [{ id: 'b1', team: 'blue', type: 'melee', u: 3000 }, { id: 'r1', team: 'red', type: 'melee', u: 3000 + MINIONS.melee.gameplayRadius * 2 + MINIONS.melee.range - 10 }] });
    q = { ...q, minions: { ...q.minions, r1: { ...q.minions.r1, attackSpeed: 0.01 } } }; // r1은 거의 안 때림
    const { out } = dmgEvents(q, 60, (ev) => ev.sourceId === 'b1');
    if (!out.length) throw new Error('근접 미니언이 적 미니언을 때리지 않았습니다');
    if (out[0].tick !== Math.ceil(MINIONS.melee.windup / TICK_DT - 1e-6)) throw new Error(`근접 첫 타 틱 ${out[0].tick} (예상 ${Math.ceil(MINIONS.melee.windup / TICK_DT - 1e-6)})`);
    if (!near(out[0].raw, 11 + 465 * 0.02)) throw new Error(`근접 → 미니언 피해 ${out[0].raw} (예상 ${11 + 465 * 0.02})`);
    if (!near(out[1].raw, 11 + (465 - out[0].amount) * 0.02)) throw new Error('두 번째 타의 추가 피해가 현재 체력 기준이 아닙니다');
    const gap = out[1].tick - out[0].tick;
    if (Math.abs(gap * TICK_DT - 1 / 1.25) > TICK_DT + 1e-6) throw new Error(`근접 공격 간격 ${gap}틱`);
  }
  // 원거리 → 챔피언: 투사체, 60% (방어력 적용) / 대포 → 포탑: 84% / 근접 → 포탑: 60%
  {
    let q = world({ minions: [{ id: 'b1', team: 'blue', type: 'caster', u: 3000 }], champs: [{ id: 'c', team: 'red', u: 3400, dummy: true }] });
    let sawShot = false;
    let hit = null;
    for (let i = 0; i < 90 && !hit; i++) {
      q = step(q);
      if (q.projectiles.some((p) => p.kind === 'minion' && p.ownerId === 'b1')) sawShot = true;
      hit = q.events.find((ev) => ev.type === 'damage' && ev.sourceId === 'b1');
    }
    if (!sawShot || !hit) throw new Error('원거리 미니언 투사체가 챔피언을 맞히지 않았습니다');
    if (!near(hit.raw, 21 * 0.6) || !near(hit.amount, 21 * 0.6 * armorMultiplier(champ.armor))) throw new Error(`원거리 → 챔피언 피해 ${hit.raw}/${hit.amount}`);
    const tr = createGameState({ turrets: true }).turrets['turret-red'];
    const tu = worldToLane(TEST_MAP, tr.x, tr.y);
    for (const [type, mult] of [['cannon', 0.84], ['melee', 0.6]]) {
      let w = world({ minions: [{ id: 'b1', team: 'blue', type, u: tu.u - 250, v: tu.v }], turrets: true });
      w = { ...w, turrets: { ...w.turrets, 'turret-red': { ...w.turrets['turret-red'], attackTimer: 1e9 } } }; // 포탑은 쏘지 않게 (적 미니언이 사거리 안이라 강화 방어 없음)
      const { out } = dmgEvents(w, 90, (ev) => ev.sourceId === 'b1' && ev.targetId === 'turret-red');
      const ad = minionStat(MINIONS[type].attackDamage, 1);
      if (!out.length || !near(out[0].raw, ad * mult) || !near(out[0].amount, ad * mult * armorMultiplier(60))) throw new Error(`${type} → 포탑 피해 ${out[0]?.raw} (예상 ${ad * mult})`);
    }
  }
  // 우선순위: 적 미니언(5)이 적 챔피언(6)보다 먼저
  {
    let q = world({ minions: [{ id: 'b1', team: 'blue', type: 'caster', u: 3000 }, { id: 'r1', team: 'red', type: 'melee', u: 3450, patch: { attackSpeed: 0.01 } }], champs: [{ id: 'c', team: 'red', u: 3200, dummy: true }] });
    q = step(q);
    if (q.minions.b1.attackTargetId !== 'r1') throw new Error(`가까운 챔피언보다 미니언을 먼저 노려야 합니다 (${q.minions.b1.attackTargetId})`);
    // 아군 챔피언을 공격하는 적 챔피언(1): 1000 안이면 바꾼다 (다음 평타를 쏠 때)
    q = world({
      minions: [{ id: 'b1', team: 'blue', type: 'caster', u: 3000 }, { id: 'r1', team: 'red', type: 'melee', u: 3450, patch: { attackSpeed: 0.01, laneEnd: null } }],
      champs: [{ id: 'enemy', team: 'red', u: 3000, v: 700 }, { id: 'ally', team: 'blue', u: 3000 + 500, v: 700, patch: { invulnerable: true } }],
    });
    // enemy는 b1에서 700 떨어져 있다 (탐색 500 밖, 1000 안)
    q = step(q, [{ playerId: 'enemy', type: 'attack', targetId: 'ally' }]);
    let switched = false;
    for (let i = 0; i < 150 && !switched; i++) {
      q = step(q);
      switched = q.minions.b1.attackTargetId === 'enemy';
    }
    if (!switched) throw new Error('아군 챔피언을 공격하는 적 챔피언으로 대상을 바꾸지 않았습니다');
    // 같은 순위로는 바꾸지 않는다: 미니언 r1을 노리는 중에 더 가까운 미니언 r2가 와도 그대로
    q = world({ minions: [{ id: 'b1', team: 'blue', type: 'caster', u: 3000 }, { id: 'r1', team: 'red', type: 'melee', u: 3450, patch: { attackSpeed: 0.01 } }] });
    q = run3(q, 3);
    if (q.minions.b1.attackTargetId !== 'r1') throw new Error('같은 순위 검사 준비가 안 되었습니다');
    const r2 = createMinion({ id: 'r2', team: 'red', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP });
    const p2 = laneToWorldTest(3150);
    q = { ...q, minions: { ...q.minions, r2: { ...r2, x: p2.x, y: p2.y, target: null, attackSpeed: 0.01, hp: 5000, maxHp: 5000 } } };
    q = { ...q, minions: { ...q.minions, r1: { ...q.minions.r1, hp: 5000, maxHp: 5000 } } };
    for (let i = 0; i < 90; i++) {
      q = { ...q, minions: { ...q.minions, r1: { ...q.minions.r1, target: null }, r2: { ...q.minions.r2, target: null } } };
      q = step(q);
      if (q.minions.b1.attackTargetId !== 'r1') throw new Error('같은 순위의 더 가까운 대상으로 바꿨습니다');
    }
    // 쫓는 중에는 매 틱 다시 고른다: 도망치는 챔피언(6)을 쫓다가 적 미니언(5)이 탐색 범위에 들어오면 바로 바꾼다
    {
      let k = world({ minions: [{ id: 'r1', team: 'red', type: 'melee', u: 3000 }], champs: [{ id: 'me', team: 'blue', u: 2700 }] });
      k = run3(k, 2);
      if (k.minions.r1.attackTargetId !== 'me') throw new Error('추적 검사 준비: 미니언이 챔피언을 노리지 않았습니다');
      // 챔피언은 계속 도망 (사거리 밖 유지)
      const flee = laneToWorldTest(500);
      k = step(k, [{ playerId: 'me', type: 'move', x: flee.x, y: flee.y }]);
      k = run3(k, 15);
      if (k.minions.r1.attackTargetId !== 'me' || k.minions.r1.attackState !== 'chase') throw new Error('도망치는 챔피언을 쫓지 않습니다');
      const b = createMinion({ id: 'b1', team: 'blue', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP });
      const bp = { x: k.minions.r1.x + 400, y: k.minions.r1.y };
      k = { ...k, minions: { ...k.minions, b1: { ...b, ...bp, target: null, laneEnd: null, attackSpeed: 0.01 } } };
      k = step(k);
      if (k.minions.r1.attackTargetId !== 'b1') throw new Error('쫓는 중 더 높은 순위(적 미니언)가 생겼는데 바로 바꾸지 않았습니다');
    }
    // 대상이 leash(1000)보다 멀어지면 놓고 라인 끝으로 다시 걷는다
    q = { ...q, minions: { b1: q.minions.b1, r1: { ...q.minions.r1, ...laneToWorldTest(3000 + MINION_COMBAT.leashRange + 200, 0) } } };
    q = step(q);
    if (q.minions.b1.attackTargetId) throw new Error('너무 멀어진 대상을 놓지 않았습니다');
    if (!q.minions.b1.target) throw new Error('대상을 놓은 뒤 라인 끝으로 걷지 않습니다');
  }
  // 챔피언이 미니언을 공격 (우클릭), 스킬: Q는 첫 미니언에 막힘, W(챔피언만)는 통과. 죽으면 사라지고 막타 기록
  {
    let q = world({ minions: [{ id: 'r1', team: 'red', type: 'melee', u: 3300, patch: { laneEnd: null } }], champs: [{ id: 'a', team: 'blue', u: 3000, patch: { attackDamage: 1000 } }] });
    q = { ...q, minions: { ...q.minions, r1: { ...q.minions.r1, attackSpeed: 0.01 } } };
    q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'r1' }]);
    let death = null;
    for (let i = 0; i < 90 && !death; i++) {
      q = step(q);
      death = q.events.find((ev) => ev.type === 'minionDeath');
    }
    if (!death || death.killerId !== 'a' || q.minions.r1) throw new Error('챔피언 평타로 미니언이 죽지 않았거나 막타 기록이 다릅니다');
    q = step(q);
    if (q.players.a.attackTargetId) throw new Error('죽은 미니언을 계속 공격합니다');
    // Q: 미니언이 앞에 있으면 미니언이 맞고 뒤의 챔피언은 안 맞는다
    q = world({ minions: [{ id: 'r1', team: 'red', type: 'melee', u: 3300, patch: { attackSpeed: 0.01, hp: 5000, maxHp: 5000 } }], champs: [{ id: 'a', team: 'blue', u: 3000 }, { id: 'e', team: 'red', u: 3600, dummy: true }] });
    q = step(q, [{ playerId: 'a', type: 'cast', skill: 'Q', x: laneToWorldTest(4000).x, y: laneToWorldTest(4000).y }]);
    const { q: q2, out } = dmgEvents(q, 60, (ev) => ev.sourceId === 'a');
    if (!out.some((ev) => ev.targetId === 'r1' && ev.skill === 'Q') || out.some((ev) => ev.targetId === 'e')) throw new Error('Q가 앞의 미니언에 막히지 않았습니다');
    // W: 챔피언만 맞는 투사체는 미니언을 통과
    q = world({ minions: [{ id: 'r1', team: 'red', type: 'melee', u: 3300, patch: { attackSpeed: 0.01, hp: 5000, maxHp: 5000 } }], champs: [{ id: 'a', team: 'blue', u: 3000 }, { id: 'e', team: 'red', u: 3600, dummy: true }] });
    q = step(q, [{ playerId: 'a', type: 'cast', skill: 'W', x: laneToWorldTest(4000).x, y: laneToWorldTest(4000).y }]);
    const w = dmgEvents(q, 60, (ev) => ev.sourceId === 'a');
    if (w.q.minions.r1.marks.length || !w.q.players.e.marks.length) throw new Error('W가 미니언을 통과해 챔피언에게 붙지 않았습니다');
  }
  // 대상이 죽으면 날아가던 미니언 투사체도 사라진다
  {
    let q = world({ minions: [{ id: 'b1', team: 'blue', type: 'caster', u: 3000 }, { id: 'r1', team: 'red', type: 'melee', u: 3480, patch: { attackSpeed: 0.01, laneEnd: null } }] });
    for (let i = 0; i < 60 && !q.projectiles.some((p) => p.kind === 'minion'); i++) q = step(q);
    if (!q.projectiles.some((p) => p.kind === 'minion')) throw new Error('투사체 검사 준비가 안 되었습니다');
    q = step({ ...q, minions: { ...q.minions, r1: { ...q.minions.r1, hp: 0 } } });
    if (q.projectiles.some((p) => p.kind === 'minion') || q.minions.r1) throw new Error('죽은 미니언을 향한 투사체가 남았습니다');
  }

  console.log(`✓ 미니언 전투 (근접 즉시·원거리/대포 투사체, 선딜레이 ${MINIONS.melee.windup}/${MINIONS.caster.windup}초, 챔피언 60%·포탑 60%·대포→포탑 84%, 미니언끼리 현재 체력 % 추가, 우선순위 미니언>챔피언·아군 챔피언 공격자 1000까지·같은 순위 유지·쫓는 중 매 틱 재평가·leash, 챔피언 평타·Q 막힘·W 통과, 죽음·막타·투사체 소멸)`);
} catch (e) {
  fail(`미니언 전투: ${e.message}`);
}

// 막힘 처리: 앞이 막히면 둘레를 따라 돌아간다 (미니언·챔피언 공통)
try {
  const id = Object.keys(CHAMPIONS)[0];
  const mk = (mid, team, type, u, v, patch = {}) => {
    const m = createMinion({ id: mid, team, type, upgrade: 1, wave: 2, map: TEST_MAP });
    return { ...m, ...laneToWorldTest(u, v), target: null, laneEnd: null, ...patch };
  };
  // 1) 나란히 선 아군 2마리 뒤의 근접 미니언이 돌아서 앞의 적을 때린다
  {
    const wall = { moveSpeed: 0, attackSpeed: 0.001 };
    let q = createGameState();
    q = {
      ...q,
      minions: {
        back: mk('back', 'blue', 'melee', 3000, 0),
        w1: mk('w1', 'blue', 'melee', 3060, -28, wall),
        w2: mk('w2', 'blue', 'melee', 3060, 28, wall),
        enemy: mk('enemy', 'red', 'melee', 3300, 0, { moveSpeed: 0, attackSpeed: 0.001, hp: 99999, maxHp: 99999 }),
      },
    };
    let hit = false;
    for (let i = 0; i < 90 && !hit; i++) {
      q = step(q);
      hit = q.events.some((ev) => ev.type === 'damage' && ev.sourceId === 'back');
    }
    if (!hit) throw new Error(`아군 뒤에 막힌 근접 미니언이 돌아가지 못했습니다 (상태 ${q.minions.back.attackState}, 위치 u ${worldToLane(TEST_MAP, q.minions.back.x, q.minions.back.y).u.toFixed(0)})`);
  }
  // 2) 챔피언이 라인을 가로막은 미니언 줄을 돌아서 목적지에 도착하고, 도는 쪽을 바꾸며 떨지 않는다
  {
    let q = createGameState();
    const still = { moveSpeed: 0, attackSpeed: 0.001 };
    q = { ...q, minions: { m1: mk('m1', 'blue', 'melee', 2300, -55, still), m2: mk('m2', 'blue', 'melee', 2300, 0, still), m3: mk('m3', 'blue', 'melee', 2300, 55, still) } };
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(2000, 0), championId: id }));
    const dest = laneToWorldTest(2600, 0);
    q = step(q, [{ playerId: 'a', type: 'move', x: dest.x, y: dest.y }]);
    let flips = 0;
    let last = 0;
    let t;
    for (t = 0; t < 30 * 4 && q.players.a.target; t++) {
      q = step(q);
      const sd = q.players.a.avoidSide;
      if (sd && last && sd !== last) flips++;
      if (sd) last = sd;
    }
    if (q.players.a.target || Math.hypot(q.players.a.x - dest.x, q.players.a.y - dest.y) > 1e-6) throw new Error('미니언 줄을 돌아서 목적지에 도착하지 못했습니다');
    if (flips > 1) throw new Error(`돌아가는 쪽이 ${flips}번 바뀌었습니다 (떨림)`);
    const straight = 600 / CHAMPIONS[id].moveSpeed;
    if (t * TICK_DT > straight * 1.6) throw new Error(`돌아가는 데 너무 오래 걸렸습니다 (${(t * TICK_DT).toFixed(2)}초, 직선 ${straight.toFixed(2)}초)`);
  }
  // 3) 웨이브끼리 싸울 때 전투 구역의 미니언이 모두 전투에 참여한다 (걷기·멈춤 상태로 갇힌 미니언 없음)
  {
    let q = createGameState({ minions: true });
    const mid = TEST_MAP.lane.length / 2;
    // 첫 웨이브가 만나 싸우는 시점 (첫 웨이브 +30초 전후)
    for (const t of [60, 62, 64, 66].map((x) => x + MINION_WAVES.firstWave - 30)) {
      while (q.time < t) q = step(q);
      const idle = Object.values(q.minions).filter((m) => Math.abs(worldToLane(TEST_MAP, m.x, m.y).u - mid) < 900 && m.attackState === 'idle' && !m.attackTargetId);
      if (idle.length) throw new Error(`${t}초: 전투 구역에서 싸우지 않는 미니언 ${idle.length}마리`);
    }
  }
  // 4) 무리 전체를 보고 짧은 쪽으로 돈다
  {
    const still = { moveSpeed: 0, attackSpeed: 0.001 };
    // 챔피언이 미니언 줄을 지나 적을 평타로 쫓는다. 반환: 처음 때린 시각, 방향 바꾼 횟수, 지나간 v 범위
    const chase = (wallVs, startV = 0) => {
      let q = createGameState();
      const minions = {};
      wallVs.forEach((v, i) => (minions[`w${i}`] = mk(`w${i}`, 'blue', 'melee', 3300, v, still)));
      minions.e = mk('e', 'red', 'melee', 4100, startV, { ...still, hp: 99999, maxHp: 99999 });
      q = { ...q, minions };
      q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000, startV), championId: id }));
      q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'e' }]);
      let flips = 0;
      let last = 0;
      let minV = Infinity;
      let maxV = -Infinity;
      for (let i = 0; i < 30 * 6; i++) {
        q = step(q);
        const sd = q.players.a.avoidSide;
        if (sd && last && sd !== last) flips++;
        if (sd) last = sd;
        const l = worldToLane(TEST_MAP, q.players.a.x, q.players.a.y);
        minV = Math.min(minV, l.v);
        maxV = Math.max(maxV, l.v);
        if (q.events.some((ev) => ev.type === 'damage' && ev.sourceId === 'a')) return { t: q.time, flips, minV, maxV };
      }
      return { t: Infinity, flips, minV, maxV };
    };
    // 대칭 줄 4마리: 한쪽으로 끝까지 돌고 방향을 바꾸지 않는다 (시각은 평타가 맞은 시각: 선딜레이·투사체 비행 포함)
    const sym = chase([-120, -40, 40, 120]);
    if (sym.flips || sym.t > 3.0) throw new Error(`대칭 줄 우회: ${sym.t.toFixed(2)}초, 방향 바꿈 ${sym.flips}번`);
    // 한쪽(+v)으로 길게 늘어선 줄: 짧은 쪽(-v)으로 돈다
    const asym = chase([-40, 40, 120, 200, 280]);
    if (asym.maxV > 60 || asym.flips || asym.t === Infinity) throw new Error(`긴 줄을 짧은 쪽으로 돌지 않았습니다 (v ${asym.minV.toFixed(0)}~${asym.maxV.toFixed(0)}, 방향 바꿈 ${asym.flips}번)`);
    // 줄 한쪽 끝이 벽에 붙어 있으면 반대쪽으로 돈다 (벽 쪽이 더 짧아 보여도)
    const edge = TEST_MAP.lane.width / 2;
    const wall = chase([edge - 30, edge - 110, edge - 190, edge - 270, edge - 350], edge - 160);
    if (wall.t === Infinity || wall.flips || wall.minV > edge - 160) throw new Error(`벽에 붙은 줄을 반대쪽으로 돌지 않았습니다 (도착 ${wall.t}, 방향 바꿈 ${wall.flips}번)`);
  }
  // 5) 점멸·순간이동으로 미니언 위에 가면 밀려나 겹치지 않는다 (무리 한가운데도)
  {
    let q = createGameState();
    const minions = {};
    for (let i = 0; i < 7; i++) minions[`m${i}`] = mk(`m${i}`, 'blue', 'melee', 3300 + (i % 3) * 50, Math.floor(i / 3) * 50 - 50, { moveSpeed: 0, attackSpeed: 0.001 });
    q = { ...q, minions };
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000, 0), championId: id }));
    const center = laneToWorldTest(3350, 0);
    const overlap = (st) => Math.min(...Object.values(st.minions).map((m) => Math.hypot(m.x - st.players.a.x, m.y - st.players.a.y) - m.pathingRadius - st.players.a.pathingRadius));
    const f = step(q, [{ playerId: 'a', type: 'summoner', slot: 'F', x: center.x, y: center.y }]);
    if (overlap(f) < -1e-6) throw new Error(`점멸로 미니언 무리 안에 겹쳤습니다 (${overlap(f).toFixed(1)})`);
    const tp = step(q, [{ playerId: 'a', type: 'debug', action: 'teleport', x: center.x, y: center.y }]);
    if (overlap(tp) < -1e-6) throw new Error(`순간이동으로 미니언 무리 안에 겹쳤습니다 (${overlap(tp).toFixed(1)})`);
  }
  console.log('✓ 막힘 처리 (아군 뒤 근접 미니언 우회 후 공격, 챔피언이 미니언 줄 우회·떨림 없음, 웨이브 전투에서 갇힌 미니언 없음, 무리 전체를 보고 짧은 쪽·벽 반대쪽으로 우회, 점멸·순간이동 겹침 밀어내기)');
} catch (e) {
  fail(`막힘 처리: ${e.message}`);
}

// 첫 웨이브 특수 동작: 18초 유체화, 만나기 전 챔피언 무시(200 안 제외), 만나면 적 근접 셋에게 공격 나누기
try {
  const id = Object.keys(CHAMPIONS)[0];
  const R = MINION_WAVES.firstWaveRules;
  // 유체화: 생성 후 18초, 두 번째 웨이브는 아님
  let s = createGameState({ minions: true });
  s = run3(s, Math.round((MINION_WAVES.firstWave + 0.6) / TICK_DT));
  const first = Object.values(s.minions).find((m) => m.team === 'blue' && m.waveIndex === 0);
  if (!first?.firstWave || !first.ghosted) throw new Error('첫 웨이브 미니언이 유체화 상태가 아닙니다');
  while (s.time < MINION_WAVES.firstWave + R.ghostTime - 0.1) s = step(s);
  if (!s.minions[first.id].ghosted) throw new Error('18초 전에 유체화가 풀렸습니다');
  while (s.time < MINION_WAVES.firstWave + R.ghostTime + 0.1) s = step(s);
  if (s.minions[first.id].ghosted) throw new Error('18초가 지나도 유체화가 풀리지 않았습니다');
  while (s.time < MINION_WAVES.firstWave + 30.6) s = step(s);
  const second = Object.values(s.minions).find((m) => m.wave === 2);
  if (!second || second.ghosted || second.firstWave) throw new Error('두 번째 웨이브가 첫 웨이브 규칙을 받았습니다');

  // 만나기 전: 400 떨어진 적 챔피언은 무시, 200 안이면 노린다
  const mkFirst = (team, type, u, v = 0, i = 0) => ({ ...createMinion({ id: `${team}${i}`, team, type, upgrade: 1, wave: 1, waveIndex: i, map: TEST_MAP }), ...laneToWorldTest(u, v), target: null, laneEnd: null });
  {
    let q = createGameState();
    const m = mkFirst('blue', 'caster', 3000);
    q = { ...q, minions: { [m.id]: m } };
    q = addPlayer(q, createPlayer({ id: 'far', name: 'far', team: 'red', ...laneToWorldTest(3000, 400), championId: id, isDummy: true }));
    q = run3(q, 5);
    if (q.minions[m.id].attackTargetId) throw new Error('적 웨이브를 만나기 전인데 400 떨어진 챔피언을 노렸습니다');
    q = addPlayer(q, createPlayer({ id: 'near', name: 'near', team: 'red', ...laneToWorldTest(3000, R.championIgnoreRange + 30), championId: id, isDummy: true }));
    q = run3(q, 2);
    if (q.minions[m.id].attackTargetId !== 'near') throw new Error('200 안에 들어온 챔피언을 노리지 않았습니다');
    // 만난 뒤에는 일반 규칙 (400 떨어진 챔피언도 대상 후보)
    const met = { ...q.minions[m.id], metEnemyWave: true };
    if (minionPriority(met, q.players.far, { ...q.players, ...q.minions }, []) === Infinity) throw new Error('적 웨이브를 만난 뒤에도 챔피언을 무시합니다');
  }

  // 만나면 공격 나누기: 웨이브 안 순서대로 적 근접 1·2·3번에게 번갈아 (양쪽 대칭)
  s = createGameState({ minions: true });
  let metAt = null;
  for (let i = 0; i < 30 * 70 && metAt === null; i++) {
    s = step(s);
    const fw = Object.values(s.minions).filter((m) => m.wave === 1);
    if (fw.length === 12 && fw.every((m) => m.metEnemyWave)) metAt = s.time;
  }
  if (metAt === null) throw new Error('첫 웨이브끼리 만나지 않았습니다');
  for (const team of ['blue', 'red']) {
    const enemy = team === 'blue' ? 'red' : 'blue';
    const enemyMelee = Object.values(s.minions).filter((m) => m.team === enemy && m.wave === 1 && m.minionType === 'melee').sort((a, b) => a.waveIndex - b.waveIndex);
    for (const m of Object.values(s.minions).filter((x) => x.team === team && x.wave === 1)) {
      const expect = enemyMelee[m.waveIndex % enemyMelee.length].id;
      if (m.assignedTargetId !== expect || m.attackTargetId !== expect) throw new Error(`${team} ${m.waveIndex}번(${m.minionType})의 배정 대상이 ${m.assignedTargetId} (예상 ${expect})`);
    }
  }
  // 배정된 대상이 죽으면 일반 규칙으로
  const anyBlue = Object.values(s.minions).find((m) => m.team === 'blue' && m.wave === 1 && m.waveIndex === 0);
  let k = { ...s, minions: { ...s.minions, [anyBlue.assignedTargetId]: { ...s.minions[anyBlue.assignedTargetId], hp: 0 } } };
  k = run3(k, 2);
  const after = k.minions[anyBlue.id];
  if (after.assignedTargetId) throw new Error('배정된 대상이 죽었는데 배정이 남았습니다');
  // 첫 웨이브 싸움이 양쪽 대칭: 끝날 때까지 양쪽 남은 수가 같다
  let q = s;
  for (let i = 0; i < 30 * 25; i++) {
    q = step(q);
    const fw = Object.values(q.minions).filter((m) => m.wave === 1);
    const b = fw.filter((m) => m.team === 'blue').length;
    const r = fw.filter((m) => m.team === 'red').length;
    if (Math.abs(b - r) > 1) throw new Error(`첫 웨이브 싸움이 한쪽으로 기울었습니다 (파랑 ${b}, 빨강 ${r}, ${q.time.toFixed(1)}초)`);
  }
  console.log(`✓ 첫 웨이브 (생성 후 ${R.ghostTime}초 유체화, 만나기 전 챔피언 무시·${R.championIgnoreRange} 안은 노림, ${metAt.toFixed(1)}초에 만나 적 근접 셋에게 공격 나누기, 배정 대상 사망 시 일반 규칙, 양쪽 대칭)`);
} catch (e) {
  fail(`첫 웨이브: ${e.message}`);
}

// 미니언 M3: 포탑과 미니언 (미니언 우선, 최대 체력 % 피해, 강화 방어, 대포 공격속도, 포탑 치는 미니언의 도움 요청 무시)
try {
  const id = Object.keys(CHAMPIONS)[0];
  const champ = CHAMPIONS[id];
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  const T = createGameState({ turrets: true }).turrets['turret-red'];
  const tl = worldToLane(TEST_MAP, T.x, T.y);
  const at = (du, dv = 0) => laneToWorldTest(tl.u + du, tl.v + dv);
  const mk = (mid, team, type, du, dv = 0, patch = {}) => ({ ...createMinion({ id: mid, team, type, upgrade: 1, wave: 2, map: TEST_MAP }), ...at(du, dv), target: null, laneEnd: null, ...patch });
  const world = (minions = {}, champs = []) => {
    let q = { ...createGameState({ turrets: true }), minions };
    for (const c of champs) {
      q = addPlayer(q, createPlayer({ id: c.id, name: c.id, team: c.team, ...at(c.du, c.dv ?? 0), championId: id, isDummy: true }));
      if (c.patch) q = { ...q, players: { ...q.players, [c.id]: { ...q.players[c.id], ...c.patch } } };
    }
    return q;
  };
  const hold = { moveSpeed: 0, attackSpeed: 0.001 };

  // 새 대상: 더 가까운 챔피언보다 미니언이 먼저
  let q = world({ b1: mk('b1', 'blue', 'melee', -600, 0, hold) }, [{ id: 'c', team: 'blue', du: -300, patch: { invulnerable: true } }]);
  q = run3(q, 2);
  if (q.turrets['turret-red'].targetId !== 'b1') throw new Error(`포탑이 미니언보다 챔피언을 먼저 노렸습니다 (${q.turrets['turret-red'].targetId})`);

  // 미니언에게 주는 피해: 최대 체력 비율, 피해 증가 없음
  for (const [type, pct] of [['melee', 0.45], ['caster', 0.7], ['cannon', 0.14]]) {
    let w = world({ b1: mk('b1', 'blue', type, -500, 0, { ...hold, hp: 99999 }) });
    const hits = [];
    for (let i = 0; i < 30 * 4 && hits.length < 2; i++) {
      w = step(w);
      for (const ev of w.events) if (ev.type === 'damage' && ev.sourceId === 'turret-red') hits.push(ev);
    }
    const expect = w.minions.b1.maxHp * pct;
    if (hits.length < 2 || !near(hits[0].amount, expect) || !near(hits[1].amount, expect)) throw new Error(`포탑 → ${type} 피해 ${hits.map((h) => h.amount.toFixed(1))} (예상 ${expect.toFixed(1)} 두 번 같게)`);
  }
  // 근접 미니언은 포탑 세 방에 죽는다
  {
    let w = world({ b1: mk('b1', 'blue', 'melee', -500, 0, hold) });
    let shots = 0;
    for (let i = 0; i < 30 * 6 && w.minions.b1; i++) {
      w = step(w);
      shots += w.events.filter((ev) => ev.type === 'damage' && ev.sourceId === 'turret-red').length;
    }
    if (w.minions.b1 || shots !== 3) throw new Error(`근접 미니언이 포탑 ${shots}방에 ${w.minions.b1 ? '살아 있습니다' : '죽었습니다'} (예상 3방)`);
  }

  // 강화 방어: 사거리 안에 적 미니언이 없으면 받는 피해 80% 감소, 있으면 그대로
  {
    const attackT = (minions) => {
      let w = world(minions, [{ id: 'a', team: 'blue', du: -500, patch: { invulnerable: true } }]);
      w = step(w, [{ playerId: 'a', type: 'attack', targetId: 'turret-red' }]);
      for (let i = 0; i < 90; i++) {
        w = step(w);
        const ev = w.events.find((e) => e.type === 'damage' && e.targetId === 'turret-red' && e.sourceId === 'a');
        if (ev) return { ev, w };
      }
      return {};
    };
    const full = champ.attack.damage * armorMultiplier(60);
    const alone = attackT({});
    if (!alone.ev || !near(alone.ev.amount, full * 0.2) || alone.w.turrets['turret-red'].damageReduction !== TURRET.reinforcedReduction) throw new Error(`강화 방어 중 포탑 피해 ${alone.ev?.amount} (예상 ${full * 0.2})`);
    const withMinion = attackT({ b1: mk('b1', 'blue', 'melee', -700, 300, { ...hold, invulnerable: true }) });
    if (!withMinion.ev || !near(withMinion.ev.amount, full)) throw new Error(`적 미니언이 사거리 안인데 포탑 피해가 줄었습니다 (${withMinion.ev?.amount})`);
  }

  // 대포 미니언: 포탑을 맞히면 공격속도 +30%, 포탑이 아닌 대상을 맞히면 사라짐
  {
    let w = world({ c1: mk('c1', 'blue', 'cannon', -380, 0, { hp: 99999, maxHp: 99999 }) });
    w = { ...w, turrets: { ...w.turrets, 'turret-red': { ...w.turrets['turret-red'], attackTimer: 1e9 } } };
    const ticks = [];
    for (let i = 0; i < 30 * 5 && ticks.length < 3; i++) {
      w = step(w);
      if (w.events.some((ev) => ev.type === 'damage' && ev.sourceId === 'c1' && ev.targetId === 'turret-red')) ticks.push(w.tick);
    }
    if (ticks.length < 3 || !w.minions.c1.turretHaste) throw new Error('대포 미니언이 포탑을 맞혔는데 공격속도 증가가 없습니다');
    const gap = (ticks[2] - ticks[1]) * TICK_DT;
    const expect = 1 / (MINIONS.cannon.attackSpeed * (1 + MINION_COMBAT.cannonTurretAttackSpeed));
    if (Math.abs(gap - expect) > TICK_DT + 1e-6) throw new Error(`포탑 공격 중 대포 공격 간격 ${gap.toFixed(2)}초 (예상 ${expect.toFixed(2)})`);
    // 포탑이 아닌 대상(적 미니언)을 맞히면 사라진다
    const r1 = mk('r1', 'red', 'melee', -380, 120, { ...hold, hp: 99999, maxHp: 99999 });
    w = { ...w, minions: { ...w.minions, c1: { ...w.minions.c1, attackTargetId: 'r1' }, r1 } };
    let lost = false;
    for (let i = 0; i < 30 * 3 && !lost; i++) {
      w = step(w);
      if (w.events.some((ev) => ev.type === 'damage' && ev.sourceId === 'c1' && ev.targetId === 'r1')) lost = !w.minions.c1.turretHaste;
    }
    if (!lost) throw new Error('대포 미니언이 포탑이 아닌 대상을 맞혔는데 공격속도 증가가 남았습니다');
  }

  // 포탑이 아군 미니언을 치면 그 포탑이 4순위: 챔피언(6)을 노리던 미니언이 포탑으로 바꾼다
  {
    let w = world(
      // b1: 포탑까지 462 (탐색 500 안), b2가 포탑에 더 가까워 포탑은 b2를 친다
      { b1: mk('b1', 'blue', 'caster', -550, 0, { moveSpeed: 0 }), b2: mk('b2', 'blue', 'melee', -500, 200, { ...hold, hp: 99999, maxHp: 99999 }) },
      [{ id: 'enemy', team: 'red', du: -750, dv: 250, patch: { invulnerable: true } }],
    );
    w = run3(w, 2);
    if (w.minions.b1.attackTargetId !== 'enemy') throw new Error(`4순위 검사 준비: b1이 챔피언을 노리지 않았습니다 (${w.minions.b1.attackTargetId})`);
    let switched = false;
    for (let i = 0; i < 30 * 5 && !switched; i++) {
      w = step(w);
      switched = w.minions.b1?.attackTargetId === 'turret-red';
    }
    if (!switched) throw new Error('포탑이 아군 미니언을 공격하는데 미니언이 포탑으로 대상을 바꾸지 않았습니다');
  }

  // 포탑을 공격 중인 미니언은 도움 요청(1순위)을 무시한다. 첫 웨이브는 예외
  for (const firstWave of [false, true]) {
    const m = mk('b1', 'blue', 'melee', -200, 0, { moveSpeed: 0, hp: 99999, maxHp: 99999 });
    let w = world(
      { b1: { ...m, firstWave, metEnemyWave: true, ghosted: false, ghostTimer: 0 } },
      // enemy: b1에서 656 (탐색 500 밖, 도움 요청 1000 안) → 처음에는 포탑(7순위)만 보인다
      [{ id: 'enemy', team: 'red', du: -800, dv: 400, patch: { invulnerable: true } }, { id: 'ally', team: 'blue', du: -800, dv: -100, patch: { invulnerable: true } }],
    );
    w = { ...w, turrets: { ...w.turrets, 'turret-red': { ...w.turrets['turret-red'], attackTimer: 1e9 } } };
    w = run3(w, 3);
    if (w.minions.b1.attackTargetId !== 'turret-red') throw new Error(`도움 요청 검사 준비: 포탑을 노리지 않았습니다 (${w.minions.b1.attackTargetId})`);
    w = step(w, [{ playerId: 'enemy', type: 'attack', targetId: 'ally' }]);
    let toEnemy = false;
    for (let i = 0; i < 30 * 4; i++) {
      w = step(w);
      if (w.minions.b1.attackTargetId === 'enemy') toEnemy = true;
    }
    if (!firstWave && toEnemy) throw new Error('포탑을 공격 중인 미니언이 도움 요청에 응했습니다');
    if (firstWave && !toEnemy) throw new Error('첫 웨이브 미니언이 포탑을 공격 중이라고 도움 요청에 응하지 않았습니다');
  }

  console.log(`✓ 포탑과 미니언 (미니언 우선, 미니언 피해 45/70/14% 피해 증가 없음·근접 3방, 강화 방어 ${TURRET.reinforcedReduction * 100}%, 대포 포탑 공격속도 +30%·다른 대상 맞히면 해제, 포탑이 아군 미니언 공격 → 4순위 전환, 포탑 치는 미니언 도움 요청 무시·첫 웨이브 예외)`);
} catch (e) {
  fail(`포탑과 미니언: ${e.message}`);
}

// 미니언 M4: 골드·CS·경험치·레벨
try {
  const id = Object.keys(CHAMPIONS)[0];
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  const mk = (mid, team, type, u, v = 0, patch = {}) => ({ ...createMinion({ id: mid, team, type, upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(u, v), target: null, laneEnd: null, moveSpeed: 0, attackSpeed: 0.001, ...patch });
  // 레벨표
  if (levelFromXp(0) !== 1 || levelFromXp(279) !== 2 - 1 || levelFromXp(280) !== 2 || levelFromXp(18360) !== 18 || levelFromXp(99999) !== 18) throw new Error('경험치 → 레벨 변환이 다릅니다');
  // 시작 골드
  let q = createGameState();
  q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
  if (q.players.a.gold !== ECONOMY.startingGold || q.players.a.cs !== 0 || q.players.a.level !== 1) throw new Error('시작 골드·CS·레벨이 다릅니다');
  // 막타: 골드 + CS, 근처면 경험치
  q = { ...q, minions: { r1: mk('r1', 'red', 'melee', 3300, 0, { hp: 1 }) } };
  q = addPlayer(q, createPlayer({ id: 'far', name: 'far', team: 'blue', ...laneToWorldTest(3300 + ECONOMY.xpRange + 100), championId: id }));
  q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'r1' }]);
  for (let i = 0; i < 90 && q.minions.r1; i++) q = step(q);
  const a = q.players.a;
  if (q.minions.r1 || a.cs !== 1 || !near(a.gold, ECONOMY.startingGold + MINIONS.melee.gold.base) || a.xp !== MINIONS.melee.xp) throw new Error(`막타 보상 cs ${a.cs}, 골드 ${a.gold}, 경험치 ${a.xp}`);
  if (q.players.far.xp !== 0) throw new Error('경험치 거리 밖 챔피언이 경험치를 받았습니다');
  // 미니언이 막타를 치면 골드·CS는 없고, 근처 챔피언은 경험치만
  q = createGameState();
  q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
  q = { ...q, minions: { r1: mk('r1', 'red', 'caster', 3300, 0, { hp: 1 }), b1: mk('b1', 'blue', 'melee', 3230, 0, { attackSpeed: 1.25 }) } };
  for (let i = 0; i < 60 && q.minions.r1; i++) q = step(q);
  if (q.minions.r1 || q.players.a.cs !== 0 || q.players.a.gold !== ECONOMY.startingGold || q.players.a.xp !== MINIONS.caster.xp) throw new Error(`미니언 막타 시 보상이 다릅니다 (cs ${q.players.a.cs}, 골드 ${q.players.a.gold}, 경험치 ${q.players.a.xp})`);
  // 같은 팀 미니언이 죽으면 경험치 없음
  q = createGameState();
  q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
  q = { ...q, minions: { b1: mk('b1', 'blue', 'melee', 3200, 0, { hp: 0 }) } };
  q = step(q);
  if (q.minions.b1 || q.players.a.xp !== 0) throw new Error('같은 팀 미니언이 죽었는데 경험치를 받았습니다');
  // 대포 골드: 업그레이드마다 +1
  const cannon = createMinion({ id: 'c', team: 'red', type: 'cannon', upgrade: 4, wave: 9, map: TEST_MAP });
  if (cannon.gold !== MINIONS.cannon.gold.base + 3) throw new Error(`4회 업그레이드 대포 골드 ${cannon.gold}`);
  // 레벨업: 2레벨 경험치를 넘기면 levelUp 이벤트
  q = createGameState();
  q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
  q = { ...q, players: { ...q.players, a: { ...q.players.a, xp: 270 } }, minions: { r1: mk('r1', 'red', 'caster', 3300, 0, { hp: 0 }) } };
  q = step(q);
  if (q.players.a.level !== 2 || !q.events.some((e) => e.type === 'levelUp' && e.level === 2)) throw new Error('레벨업이 되지 않았습니다');
  // 자동 골드: 65초 전 없음, 이후 10초에 20.4
  q = createGameState();
  q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
  while (q.time < ECONOMY.passiveGold.startAt - 1e-6) q = step(q);
  if (!near(q.players.a.gold, ECONOMY.startingGold, 1e-6)) throw new Error(`65초 전에 자동 골드가 들어왔습니다 (${q.players.a.gold})`);
  while (q.time < ECONOMY.passiveGold.startAt + 10 - 1e-6) q = step(q);
  if (!near(q.players.a.gold, ECONOMY.startingGold + ECONOMY.passiveGold.amount, 1e-6)) throw new Error(`자동 골드 10초에 ${(q.players.a.gold - ECONOMY.startingGold).toFixed(3)} (예상 ${ECONOMY.passiveGold.amount})`);
  // 개발자 입력: 경험치를 바꾸면 레벨도 맞춘다
  q = step(q, [{ playerId: 'a', type: 'debug', action: 'setStat', stat: 'xp', value: 1720 }]);
  if (q.players.a.level !== 5) throw new Error('개발자 입력으로 경험치를 바꿨는데 레벨이 맞춰지지 않았습니다');
  // 포탑 파괴: 부순 팀 챔피언 모두에게 위치와 상관없이 (미니언이 부숴도), 부서진 팀은 없음, 한 번만
  {
    let w = createGameState({ turrets: true });
    w = addPlayer(w, createPlayer({ id: 'b', name: 'b', team: 'blue', ...laneToWorldTest(500), championId: id }));
    w = addPlayer(w, createPlayer({ id: 'r', name: 'r', team: 'red', ...laneToWorldTest(15500), championId: id }));
    const T = w.turrets['turret-red'];
    const tl = worldToLane(TEST_MAP, T.x, T.y);
    const killer = mk('k', 'blue', 'cannon', tl.u - 300, tl.v, { attackSpeed: 1 });
    w = { ...w, minions: { k: killer }, turrets: { ...w.turrets, 'turret-red': { ...T, hp: 5, attackTimer: 1e9 } } };
    const g0 = { b: w.players.b.gold, r: w.players.r.gold };
    let destroyedAt = null;
    for (let i = 0; i < 90 && destroyedAt === null; i++) {
      w = step(w);
      if (w.events.some((e) => e.type === 'turretDestroyed')) destroyedAt = w.tick;
    }
    if (destroyedAt === null) throw new Error('포탑 파괴 검사 준비: 포탑이 부서지지 않았습니다');
    const gotB = w.players.b.gold - g0.b;
    const gotR = w.players.r.gold - g0.r;
    if (!near(gotB, ECONOMY.turretReward, 0.5) || !near(gotR, 0, 0.5)) throw new Error(`포탑 파괴 보상 파랑 ${gotB.toFixed(1)}, 빨강 ${gotR.toFixed(1)} (예상 ${ECONOMY.turretReward}, 0)`);
    const after = w.players.b.gold;
    w = run3(w, 30);
    if (Math.abs(w.players.b.gold - after) > 1) throw new Error('포탑 파괴 보상이 한 번 넘게 들어왔습니다');
  }
  console.log(`✓ 골드·경험치 (포탑 파괴 전역 ${ECONOMY.turretReward}, 시작 ${ECONOMY.startingGold}, 막타 골드·CS, 경험치 ${ECONOMY.xpRange} 안·막타 무관, 미니언 막타는 골드 없음, 같은 팀 미니언 경험치 없음, 대포 골드 증가, 레벨업, 자동 골드 ${ECONOMY.passiveGold.startAt}초부터 ${ECONOMY.passiveGold.amount}/${ECONOMY.passiveGold.interval}초)`);
} catch (e) {
  fail(`골드·경험치: ${e.message}`);
}

// 사망·부활: 사망 처리, 입력 무시, 부활 시간·위치, 처치 인정·보상
try {
  const id = Object.keys(CHAMPIONS)[0];
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  const two = (opts = {}) => {
    let q = createGameState(opts);
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
    q = addPlayer(q, createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(3400), championId: id, isDummy: true }));
    return q;
  };
  const patch = (q, pid, p) => ({ ...q, players: { ...q.players, [pid]: { ...q.players[pid], ...p } } });
  if (respawnTimeFor(1) !== 6 || respawnTimeFor(5) !== 10 || respawnTimeFor(18) !== 52.5 || DEATH.respawnTime.length !== 18) throw new Error('부활 시간표가 다릅니다');

  // 챔피언이 챔피언을 처치: 사망 상태, 보상 300골드 + 1레벨 경험치 42
  let q = two();
  q = patch(q, 'b', { hp: 1, effects: [{ kind: 'slow', value: 0.4, remaining: 3 }], passive: { stacks: 2, remaining: 4 } });
  q = patch(q, 'a', { attackDamage: 500 });
  const g0 = q.players.a.gold;
  q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'b' }]);
  let kill = null;
  for (let i = 0; i < 60 && !kill; i++) {
    q = step(q);
    kill = q.events.find((e) => e.type === 'championKill');
  }
  if (!kill || kill.victimId !== 'b' || kill.killerId !== 'a') throw new Error(`챔피언 처치가 기록되지 않았습니다 (${JSON.stringify(kill)})`);
  const b = q.players.b;
  if (!b.dead || b.hp !== 0 || b.targetable !== false || b.effects.length || b.passive.stacks || !near(b.respawnTimer, respawnTimeFor(1))) throw new Error('사망 상태 정리가 다릅니다');
  if (!near(q.players.a.gold - g0, ECONOMY.championKill.gold, 0.5) || q.players.a.xp !== ECONOMY.championKill.xp[0]) throw new Error(`처치 보상 골드 ${q.players.a.gold - g0}, 경험치 ${q.players.a.xp}`);
  q = step(q);
  if (q.players.a.attackTargetId) throw new Error('죽은 챔피언을 계속 공격합니다');

  // 죽은 동안: 입력 무시, 쿨타임은 흐름, 몸 충돌 없음
  {
    let w = two();
    w = patch(w, 'a', { hp: 0 });
    w = step(w);
    if (!w.players.a.dead) throw new Error('체력 0인데 죽지 않았습니다');
    w = patch(w, 'a', { skills: { ...w.players.a.skills, Q: { ...w.players.a.skills.Q, cooldown: 2 } } });
    const pos = { x: w.players.a.x, y: w.players.a.y };
    const far = laneToWorldTest(3000 - 300);
    w = step(w, [{ playerId: 'a', type: 'move', x: far.x, y: far.y }]);
    w = step(w, [{ playerId: 'a', type: 'summoner', slot: 'F', x: far.x, y: far.y }]);
    w = step(w, [{ playerId: 'a', type: 'cast', skill: 'W', x: far.x, y: far.y }]);
    w = run3(w, 10);
    if (w.players.a.x !== pos.x || w.players.a.y !== pos.y || w.players.a.casting || w.players.a.summoners.F.cooldown > 0) throw new Error('죽은 챔피언이 입력대로 움직였습니다');
    if (!(w.players.a.skills.Q.cooldown < 2 - 0.3)) throw new Error('죽은 동안 쿨타임이 흐르지 않았습니다');
    // 부활: 1레벨 6초 뒤 시작 지점, 체력·마나 가득
    while (w.players.a.dead && w.time < 10) w = step(w);
    const sp = w.map.spawns.blue;
    if (w.players.a.dead || !near(w.time, 1 / 30 + respawnTimeFor(1), 2 / 30) || w.players.a.hp !== w.players.a.maxHp || w.players.a.mana !== w.players.a.maxMana || !near(w.players.a.x, sp.x) || !near(w.players.a.y, sp.y)) {
      throw new Error(`부활이 다릅니다 (시각 ${w.time.toFixed(2)}, 위치 ${w.players.a.x.toFixed(0)},${w.players.a.y.toFixed(0)})`);
    }
    // 5레벨은 10초
    let w5 = two();
    w5 = patch(w5, 'a', { hp: 0, level: 5 });
    w5 = step(w5);
    if (!near(w5.players.a.respawnTimer, 10)) throw new Error(`5레벨 부활 대기 ${w5.players.a.respawnTimer}`);
  }

  // 미니언·포탑이 마지막 일격: 10초 안에 때린 적 챔피언이 처치 인정, 10초가 지나면 아무도 아님
  for (const [wait, expectKiller] of [[5, 'a'], [11, null]]) {
    let w = two({ turrets: false });
    w = patch(w, 'b', { hp: 200, maxHp: 200 });
    w = patch(w, 'a', { attackDamage: 50 });
    w = step(w, [{ playerId: 'a', type: 'attack', targetId: 'b' }]);
    for (let i = 0; i < 60 && w.players.b.hp === 200; i++) w = step(w);
    w = step(w, [{ playerId: 'a', type: 'stop' }]);
    w = run3(w, Math.round(wait / TICK_DT));
    const m = { ...createMinion({ id: 'm', team: 'blue', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(3400 - 120), target: null, laneEnd: null, moveSpeed: 0, attackDamage: 9999 };
    w = { ...w, minions: { m } };
    let k = null;
    for (let i = 0; i < 60 && !k; i++) {
      w = step(w);
      k = w.events.find((e) => e.type === 'championKill');
    }
    if (!k || k.killerId !== expectKiller) throw new Error(`미니언 막타 ${wait}초 전 챔피언 공격: 처치 ${k?.killerId} (예상 ${expectKiller})`);
  }

  // 허수아비: 놓여 있던 자리에서 부활
  {
    let w = two();
    const anchor = laneToWorldTest(5000, 200);
    w = step(w, [{ playerId: 'a', type: 'debug', action: 'teleport', targetId: 'b', x: anchor.x, y: anchor.y }]);
    w = patch(w, 'b', { hp: 0, x: anchor.x + 300 });
    while (!w.players.b.dead) w = step(w);
    while (w.players.b.dead) w = step(w);
    if (!near(w.players.b.x, anchor.x) || !near(w.players.b.y, anchor.y)) throw new Error('허수아비가 놓여 있던 자리에서 부활하지 않았습니다');
  }

  // 죽은 동안 미니언 경험치 없음, 자동 골드는 들어옴. 무적은 죽지 않음. 회복·지금 부활
  {
    let w = two();
    w = { ...w, time: 100 };
    w = patch(w, 'a', { hp: 0 });
    w = step(w);
    const g = w.players.a.gold;
    const r = { ...createMinion({ id: 'r', team: 'red', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(3100), target: null, laneEnd: null, hp: 0 };
    w = step({ ...w, minions: { r } });
    if (w.players.a.xp !== 0) throw new Error('죽은 동안 미니언 경험치를 받았습니다');
    if (!(w.players.a.gold > g)) throw new Error('죽은 동안 자동 골드가 멈췄습니다');
    const dx = w.players.a.x;
    w = step(w, [{ playerId: 'a', type: 'debug', action: 'restore' }]);
    if (w.players.a.dead || w.players.a.hp !== w.players.a.maxHp || w.players.a.x !== dx) throw new Error('회복으로 그 자리에서 부활하지 않았습니다');
    w = patch(w, 'a', { hp: 0 });
    w = step(w);
    w = step(w, [{ playerId: 'a', type: 'debug', action: 'revive' }]);
    if (w.players.a.dead || !near(w.players.a.x, w.map.spawns.blue.x)) throw new Error('지금 부활이 시작 지점에서 되지 않았습니다');
    let inv = two();
    inv = patch(inv, 'a', { invulnerable: true });
    inv = step(inv, [{ playerId: 'a', type: 'debug', action: 'damage' }]);
    inv = run3(inv, 3);
    if (inv.players.a.dead) throw new Error('무적인데 죽었습니다');
  }

  console.log(`✓ 사망·부활 (처치 보상 ${ECONOMY.championKill.gold}골드·경험치, 사망 정리·입력 무시·쿨타임 흐름, 레벨별 부활 ${DEATH.respawnTime[0]}~${DEATH.respawnTime[17]}초·시작 지점, 미니언 막타 ${ECONOMY.championKill.assistWindow}초 처치 인정, 허수아비 제자리 부활, 회복·지금 부활)`);
} catch (e) {
  fail(`사망·부활: ${e.message}`);
}

// 자연 회복 (3-4): 5초당 회복량, 최대치까지만, 죽어 있으면 없음, 미니언·포탑은 없음
try {
  const id = Object.keys(CHAMPIONS)[0];
  const champ = CHAMPIONS[id];
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  let q = createGameState({ turrets: true });
  q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
  q = { ...q, players: { ...q.players, a: { ...q.players.a, hp: 100, mana: 50 } } };
  const ticks = Math.round(10 / TICK_DT);
  for (let i = 0; i < ticks; i++) q = step(q);
  const a = q.players.a;
  if (!near(a.hp, 100 + champ.hpRegen * 2, 1e-6) || !near(a.mana, 50 + champ.manaRegen * 2, 1e-6)) throw new Error(`10초 회복: 체력 ${a.hp.toFixed(3)} (예상 ${100 + champ.hpRegen * 2}), 마나 ${a.mana.toFixed(3)} (예상 ${50 + champ.manaRegen * 2})`);
  // 최대치를 넘지 않는다
  q = { ...q, players: { ...q.players, a: { ...q.players.a, hp: a.maxHp - 0.1, mana: a.maxMana - 0.1 } } };
  q = run3(q, 30);
  if (q.players.a.hp !== q.players.a.maxHp || q.players.a.mana !== q.players.a.maxMana) throw new Error('최대치를 넘거나 채워지지 않았습니다');
  // 죽어 있는 동안 회복 없음
  q = { ...q, players: { ...q.players, a: { ...q.players.a, hp: 0 } } };
  q = step(q);
  q = { ...q, players: { ...q.players, a: { ...q.players.a, mana: 10 } } };
  q = run3(q, 60);
  if (!q.players.a.dead || q.players.a.hp !== 0 || q.players.a.mana !== 10) throw new Error('죽어 있는 동안 회복했습니다');
  // 미니언·포탑은 회복하지 않는다
  const t = q.turrets['turret-blue'];
  const mm = { ...createMinion({ id: 'm', team: 'blue', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(1000), target: null, laneEnd: null, hp: 100 };
  let w = { ...q, minions: { m: mm }, turrets: { ...q.turrets, 'turret-blue': { ...t, hp: 1000 } } };
  w = run3(w, 60);
  if (w.minions.m.hp !== 100 || w.turrets['turret-blue'].hp !== 1000) throw new Error('미니언·포탑이 회복했습니다');
  // 개발자 입력으로 회복량을 바꿀 수 있다
  let d = createGameState();
  d = addPlayer(d, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
  d = step(d, [{ playerId: 'a', type: 'debug', action: 'setStat', stat: 'hpRegen', value: 50 }]);
  if (d.players.a.hpRegen !== 50) throw new Error('개발자 입력으로 회복량이 바뀌지 않았습니다');
  console.log(`✓ 자연 회복 (5초당 체력 ${champ.hpRegen}·마나 ${champ.manaRegen} → 10초에 +${champ.hpRegen * 2}/+${champ.manaRegen * 2}, 최대치까지만, 죽어 있으면 없음, 미니언·포탑 없음, 개발자 입력)`);
} catch (e) {
  fail(`자연 회복: ${e.message}`);
}

// 레벨업 성장과 스킬 포인트 (3-5)
try {
  const id = Object.keys(CHAMPIONS)[0];
  const champ = CHAMPIONS[id];
  const g = champ.growth;
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  if (!near(growthFactor(1), 0) || !near(growthFactor(2), 0.72) || !near(growthFactor(18), 17)) throw new Error('성장 비율이 다릅니다');
  const fresh = (patch = {}) => {
    let q = createGameState();
    q = addPlayer(q, createPlayerReal({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000), championId: id }));
    return { ...q, players: { ...q.players, a: { ...q.players.a, ...patch } } };
  };
  const setXp = (q, xp) => step(q, [{ playerId: 'a', type: 'debug', action: 'setStat', stat: 'xp', value: xp }]);
  const lv = (q, key) => step(q, [{ playerId: 'a', type: 'levelSkill', skill: key }]);

  // 시작: 모든 스킬 0레벨, 포인트 1, 0레벨 스킬은 시전 불가
  let q = fresh();
  const a0 = q.players.a;
  if (Object.values(a0.skills).some((st) => st.level !== 0) || a0.skillPoints !== 1) throw new Error('시작할 때 스킬 0레벨·포인트 1이 아닙니다');
  q = step(q, [{ playerId: 'a', type: 'cast', skill: 'Q', x: a0.x + 500, y: a0.y }]);
  if (q.players.a.casting || q.players.a.mana !== a0.maxMana) throw new Error('찍지 않은 스킬이 시전되었습니다');

  // 18레벨 능력치: 기본값 + 성장값 × 17
  q = setXp(fresh({ hp: 300 }), 18360);
  const a = q.players.a;
  if (a.level !== 18 || a.skillPoints !== 18) throw new Error(`18레벨·포인트 18이 아닙니다 (레벨 ${a.level}, 포인트 ${a.skillPoints})`);
  const checks = [['maxHp', champ.maxHp + g.maxHp * 17], ['maxMana', champ.maxMana + g.maxMana * 17], ['attackDamage', champ.attack.damage + g.attackDamage * 17], ['baseAttackDamage', champ.attack.damage + g.attackDamage * 17], ['armor', champ.armor + g.armor * 17], ['magicResist', champ.magicResist + g.magicResist * 17], ['hpRegen', champ.hpRegen + g.hpRegen * 17], ['manaRegen', champ.manaRegen + g.manaRegen * 17]];
  for (const [stat, expect] of checks) if (!near(a[stat], expect, 1e-6)) throw new Error(`18레벨 ${stat} ${a[stat]} (예상 ${expect})`);
  const asExpect = (champ.attack.attackSpeedRatio ?? champ.attack.attackSpeed) * (g.attackSpeed * 17) + champ.attack.attackSpeed;
  if (!near(computeAttackSpeed(a), asExpect, 1e-6)) throw new Error(`18레벨 공격속도 ${computeAttackSpeed(a)} (예상 ${asExpect})`);
  // 최대 체력이 오른 만큼 지금 체력도 오른다
  if (!near(a.hp, 300 + g.maxHp * 17, 0.1)) // 한 틱 체력 회복만큼 차이 허용
  throw new Error(`레벨업 후 체력 ${a.hp} (예상 ${300 + g.maxHp * 17})`);
  // 2레벨: 성장값 × 0.72
  q = setXp(fresh(), 280);
  if (!near(q.players.a.maxHp, champ.maxHp + g.maxHp * 0.72, 1e-6)) throw new Error('2레벨 체력 성장이 공식과 다릅니다');
  // 추가 공격력은 유지된다 (개발자 모드로 공격력 +40 뒤 레벨업)
  q = fresh();
  q = step(q, [{ playerId: 'a', type: 'debug', action: 'setStat', stat: 'attackDamage', value: champ.attack.damage + 40 }]);
  q = setXp(q, 1720);
  if (!near(q.players.a.attackDamage - q.players.a.baseAttackDamage, 40, 1e-6)) throw new Error('레벨업 후 추가 공격력이 바뀌었습니다');

  // 스킬 포인트 규칙
  q = fresh();
  q = lv(q, 'Q');
  if (q.players.a.skills.Q.level !== 1 || q.players.a.skillPoints !== 0) throw new Error('포인트로 Q가 찍히지 않았습니다');
  q = lv(q, 'W');
  if (q.players.a.skills.W.level !== 0) throw new Error('포인트가 없는데 찍혔습니다');
  q = setXp(q, 280); // 2레벨: 포인트 1, Q 2레벨은 아직 불가 (2 ÷ 2 = 1)
  q = lv(q, 'Q');
  if (q.players.a.skills.Q.level !== 1 || q.players.a.skillPoints !== 1) throw new Error('2레벨에 Q 2레벨이 찍혔습니다 (레벨 ÷ 2 제한)');
  q = setXp(q, 660); // 3레벨: Q 2레벨 가능
  q = lv(q, 'Q');
  if (q.players.a.skills.Q.level !== 2) throw new Error('3레벨에 Q 2레벨이 찍히지 않았습니다');
  // R: 5레벨 불가, 6레벨부터. 11레벨이 지나도 남겨 둔 포인트로 R 2레벨
  q = setXp(fresh(), 1720); // 5레벨, 포인트 5
  q = lv(q, 'R');
  if (q.players.a.skills.R.level !== 0) throw new Error('5레벨에 R이 찍혔습니다');
  q = setXp(q, 2400); // 6레벨
  q = lv(q, 'R');
  if (q.players.a.skills.R.level !== 1) throw new Error('6레벨에 R이 찍히지 않았습니다');
  q = setXp(q, 8580); // 12레벨 (11레벨 지남)
  q = lv(q, 'R');
  if (q.players.a.skills.R.level !== 2) throw new Error('11레벨이 지난 뒤 남은 포인트로 R 2레벨이 찍히지 않았습니다');
  q = lv(q, 'R');
  if (q.players.a.skills.R.level !== 2) throw new Error('16레벨 전에 R 3레벨이 찍혔습니다');
  if (ULTIMATE_LEVELS.join() !== '6,11,16') throw new Error('R 레벨 조건이 다릅니다');
  // 최대 레벨: Q 5 넘지 않음
  q = setXp(fresh(), 18360);
  for (let i = 0; i < 7; i++) q = lv(q, 'Q');
  if (q.players.a.skills.Q.level !== 5) throw new Error(`Q가 최대 5를 넘었습니다 (${q.players.a.skills.Q.level})`);
  // 죽어 있어도 찍을 수 있다
  q = fresh({ hp: 0 });
  q = step(q);
  q = lv(q, 'E');
  if (!q.players.a.dead || q.players.a.skills.E.level !== 1) throw new Error('죽어 있을 때 스킬을 찍지 못했습니다');
  // 미니언 경험치로 레벨업하면 포인트가 생긴다
  q = fresh({ xp: 270 });
  const r = { ...createMinion({ id: 'r', team: 'red', type: 'caster', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(3200), target: null, laneEnd: null, hp: 0 };
  q = step({ ...q, minions: { r } });
  if (q.players.a.level !== 2 || q.players.a.skillPoints !== 2) throw new Error('경험치로 레벨업했는데 포인트가 늘지 않았습니다');
  console.log(`✓ 레벨업 성장·스킬 포인트 (18레벨 = 기본 + 성장 × 17·2레벨 × 0.72, 체력 같이 오름, 추가 공격력 유지, 시작 0레벨·포인트 1, 레벨 ÷ 2 제한, R ${ULTIMATE_LEVELS.join('·')}레벨부터·남긴 포인트로, 최대 레벨, 죽어서도 찍기, 경험치 레벨업 포인트)`);
} catch (e) {
  fail(`레벨업: ${e.message}`);
}

// 귀환과 진영 회복 (3-6)
try {
  RECALL.fountainRadius = FOUNTAIN_RADIUS;
  const id = Object.keys(CHAMPIONS)[0];
  const T = RECALL.channelTime;
  const W = RECALL.windupTime;
  const ticks = (sec) => Math.round(sec * 30);
  const world = (players, { turrets = false } = {}) => {
    let q = createGameState({ map: TEST_MAP, turrets, minions: false });
    for (const p of players) q = addPlayer(q, createPlayer({ championId: id, ...p }));
    return q;
  };
  const run = (q, n, inputs = []) => {
    let evs = [];
    for (let i = 0; i < n; i++) {
      q = step(q, i === 0 ? inputs : []);
      evs = evs.concat(q.events);
    }
    return { q, evs };
  };
  const B = (pid = 'a') => [{ playerId: pid, type: 'recall' }];
  const spawn = TEST_MAP.spawns.blue;

  // 8초 뒤 시작 지점으로. 하던 이동은 멈춘다
  let q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }]);
  q = step(q, [{ playerId: 'a', type: 'move', ...laneToWorldTest(6000) }]);
  let r = run(q, ticks(W + T) - 2, B());
  if (!r.q.players.a.recall || r.q.players.a.target) throw new Error('귀환 중이 아니거나 이동을 멈추지 않았습니다');
  if (Math.abs(r.q.players.a.x - laneToWorldTest(5000).x) > 15) throw new Error('귀환 중에 움직였습니다');
  r = run(r.q, 3);
  if (r.q.players.a.recall || Math.hypot(r.q.players.a.x - spawn.x, r.q.players.a.y - spawn.y) > 1) throw new Error(`${T}초 뒤 시작 지점으로 가지 않았습니다`);
  if (!r.evs.some((e) => e.type === 'recallDone')) throw new Error('도착 이벤트가 없습니다');

  // B를 다시 눌러도 처음부터 다시 시작하지 않는다
  q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }]);
  r = run(q, ticks(4), B());
  r = run(r.q, ticks(W + T - 4) + 1, B());
  if (r.q.players.a.recall) throw new Error('B를 다시 누르자 귀환이 처음부터 다시 시작되었습니다');

  // 준비 동작(선딜레이): 그 사이에는 귀환 시간이 줄지 않는다. 이동하면 끊기고 저장 없이 바로 움직인다
  q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }]);
  r = run(q, ticks(W) - 2, B());
  if (!(r.q.players.a.recall?.windup > 0) || r.q.players.a.recall.remaining !== T) throw new Error('준비 동작 중에 귀환 시간이 줄었습니다');
  const after = run(r.q, 3).q.players.a.recall;
  if (!after || after.windup !== 0) throw new Error(`준비 동작이 끝났는데 windup이 0이 아닙니다 (${after?.windup})`);
  // 준비 동작 중에는 이동·평타·어택땅·스킬·점멸·S를 쓸 수 없다 (무시, 저장 없음, 귀환 계속). 스킬 찍기는 된다
  const blocked = [
    ['이동', { type: 'move', ...laneToWorldTest(5500) }],
    ['평타', { type: 'attack', targetId: 'b' }],
    ['어택땅', { type: 'attackMove', ...laneToWorldTest(5500) }],
    ['스킬', { type: 'cast', skill: 'Q', ...laneToWorldTest(5500) }],
    ['점멸', { type: 'summoner', slot: 'F', ...laneToWorldTest(5300) }],
    ['정지(S)', { type: 'stop' }],
  ];
  for (const [name, cmd] of blocked) {
    q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }, { id: 'b', name: 'B', team: 'red', ...laneToWorldTest(5400) }]);
    r = run(q, 2, B());
    r = run(r.q, 2, [{ playerId: 'a', ...cmd }]);
    const a = r.q.players.a;
    if (!a.recall) throw new Error(`준비 동작 중 ${name} 명령이 귀환을 끊었습니다`);
    if (a.target || a.attackTargetId || a.attackMoveTarget || a.casting || a.queuedCommand || Object.keys(a.queuedCasts ?? {}).length || a.skills.Q.cooldown > 0 || a.summoners.F.cooldown > 0) throw new Error(`준비 동작 중 ${name} 명령이 실행되거나 저장되었습니다`);
    // 준비 동작이 끝나도 실행되지 않고, 귀환은 계속된다
    r = run(r.q, ticks(W) + 3);
    const a2 = r.q.players.a;
    if (!a2.recall || Math.hypot(a2.x - laneToWorldTest(5000).x, a2.y - laneToWorldTest(5000).y) > 1) throw new Error(`준비 동작 뒤에 ${name} 명령이 실행되었습니다`);
  }
  q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }]);
  q = { ...q, players: { ...q.players, a: { ...q.players.a, skills: { ...q.players.a.skills, W: { ...q.players.a.skills.W, level: 0 } } } } };
  r = run(q, 2, B());
  r = run(r.q, 1, [{ playerId: 'a', type: 'levelSkill', skill: 'W' }]);
  if (!r.q.players.a.recall || r.q.players.a.skills.W.level !== 1) throw new Error('준비 동작 중에 스킬을 찍지 못했습니다');
  // 준비 동작 중에도 피해를 받으면 끊긴다
  {
    const pa = { ...r.q.players.a, recall: { ...r.q.players.a.recall } };
    const ctxD = { events: [{ type: 'damage', targetId: 'a', amount: 10 }] };
    updateRecall(pa, TEST_MAP, ctxD, TICK_DT);
    if (pa.recall || !ctxD.events.some((e) => e.type === 'recallCancel')) throw new Error('준비 동작 중 피해를 받았는데 귀환이 끊기지 않았습니다');
  }
  // 명령으로 끊기: 이동·S·어택땅·평타·스킬
  const cancels = [
    ['이동', { type: 'move', ...laneToWorldTest(5500) }],
    ['정지(S)', { type: 'stop' }],
    ['어택땅', { type: 'attackMove', ...laneToWorldTest(5500) }],
    ['스킬', { type: 'cast', skill: 'Q', ...laneToWorldTest(5500) }],
  ];
  for (const [name, cmd] of cancels) {
    q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }]);
    r = run(q, ticks(2), B());
    r = run(r.q, 2, [{ playerId: 'a', ...cmd }]);
    if (r.q.players.a.recall) throw new Error(`${name} 명령으로 귀환이 끊기지 않았습니다`);
    if (!r.evs.some((e) => e.type === 'recallCancel')) throw new Error(`${name}: 취소 이벤트가 없습니다`);
  }
  // 마나가 없어 막힌 스킬은 귀환을 끊지 않는다
  q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }]);
  q = { ...q, players: { ...q.players, a: { ...q.players.a, mana: 0 } } };
  r = run(q, ticks(1), B());
  r = run(r.q, 2, [{ playerId: 'a', type: 'cast', skill: 'Q', ...laneToWorldTest(5500) }]);
  if (!r.q.players.a.recall) throw new Error('마나 부족으로 막힌 스킬이 귀환을 끊었습니다');
  // 스킬 포인트 찍기는 귀환을 끊지 않는다
  r = run(r.q, 2, [{ playerId: 'a', type: 'levelSkill', skill: 'W' }]);
  if (!r.q.players.a.recall) throw new Error('스킬 찍기가 귀환을 끊었습니다');

  // 시작할 수 없는 때: 죽어 있음, 시전 중
  q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }]);
  q = step(q, [{ playerId: 'a', type: 'cast', skill: 'Q', ...laneToWorldTest(5500) }]);
  if (!q.players.a.casting) throw new Error('검사 준비: Q 시전이 안 됐습니다');
  q = step(q, B());
  if (q.players.a.recall) throw new Error('시전 중에 귀환이 시작되었습니다');
  q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000), hp: 0 }]);
  q = { ...q, players: { ...q.players, a: { ...q.players.a, hp: 0 } } };
  q = step(q);
  q = step(q, B());
  if (q.players.a.recall) throw new Error('죽어 있는데 귀환이 시작되었습니다');

  // 피해를 받으면 끊긴다: 챔피언 평타
  q = world([
    { id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) },
    { id: 'b', name: 'B', team: 'red', ...laneToWorldTest(5400) },
  ]);
  r = run(q, ticks(1), B());
  r = run(r.q, ticks(3), [{ playerId: 'b', type: 'attack', targetId: 'a' }]);
  if (r.q.players.a.recall || r.q.players.a.hp >= r.q.players.a.maxHp) throw new Error('챔피언에게 맞았는데 귀환이 끊기지 않았습니다');
  // 미니언
  q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000) }]);
  const m = { ...createMinion({ id: 'm', team: 'red', type: 'melee', upgrade: 0, wave: 2, map: TEST_MAP }), ...laneToWorldTest(5100), laneEnd: null };
  q = { ...q, minions: { m } };
  r = run(q, ticks(4), B());
  if (r.q.players.a.recall || !r.evs.some((e) => e.type === 'damage' && e.targetId === 'a')) throw new Error('미니언에게 맞았는데 귀환이 끊기지 않았습니다');
  // 포탑
  q = world([{ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(9300) }], { turrets: true });
  r = run(q, ticks(4), B());
  if (r.q.players.a.recall || !r.evs.some((e) => e.type === 'damage' && e.targetId === 'a')) throw new Error('포탑에게 맞았는데 귀환이 끊기지 않았습니다');

  // 진영 회복: 초당 최대 체력·마나의 fountainHeal 비율. 범위 밖·상대 진영·죽어 있으면 없음
  const heal = (pos, team = 'blue', patch = {}) => {
    let w = world([{ id: 'a', name: 'A', team, ...pos }]);
    w = { ...w, players: { ...w.players, a: { ...w.players.a, hp: 100, mana: 0, hpRegen: 0, manaRegen: 0, ...patch } } };
    const before = w.players.a;
    w = run(w, 30).q;
    return { hp: w.players.a.hp - before.hp, mana: w.players.a.mana - before.mana, a: w.players.a };
  };
  const inside = heal({ x: spawn.x + FOUNTAIN_RADIUS - 50, y: spawn.y });
  const expHp = inside.a.maxHp * RECALL.fountainHeal;
  if (Math.abs(inside.hp - expHp) > 0.5 || Math.abs(inside.mana - inside.a.maxMana * RECALL.fountainMana) > 0.5) throw new Error(`진영 1초 회복 체력 ${inside.hp.toFixed(1)}, 마나 ${inside.mana.toFixed(1)} (예상 ${expHp.toFixed(1)})`);
  if (heal({ x: spawn.x + FOUNTAIN_RADIUS + 100, y: spawn.y }).hp > 0.01) throw new Error('진영 범위 밖에서 회복되었습니다');
  if (heal(TEST_MAP.spawns.red).hp > 0.01) throw new Error('상대 진영에서 회복되었습니다');
  if (heal(spawn, 'blue', { hp: 0 }).hp > 0.01) throw new Error('죽어 있는데 진영에서 회복되었습니다');

  console.log(`✓ 귀환·진영 회복 (준비 동작 ${W}초 + ${T}초 뒤 시작 지점, 준비 동작 중 이동·평타·어택땅·스킬·점멸·S 무시(저장 없음)·스킬 찍기 가능·피해로 끊김, 시작하면 멈춤, B 다시 눌러도 유지, 이동·S·어택땅·스킬로 끊김, 막힌 스킬·스킬 찍기는 안 끊김, 시전 중·죽음엔 시작 불가, 챔피언·미니언·포탑 피해로 끊김, 진영 회복 초당 ${RECALL.fountainHeal * 100}%·범위 ${FOUNTAIN_RADIUS}·상대 진영·죽음 제외)`);
} catch (e) {
  fail(`귀환: ${e.message}`);
}

// 레인저 W 포탑 적중: 미니언은 통과, 포탑에 표식, 평타로 터짐 (강화 방어 적용, 마나 60), 4초 뒤 사라짐, 부서진 포탑 통과, Q는 포탑 안 맞음
try {
  const mkWorld = () => {
    let q = createGameState({ map: TEST_MAP, turrets: true, minions: false });
    const t = q.turrets['turret-red'];
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: 'ranger', x: t.x - 1000, y: t.y }));
    q = { ...q, players: { ...q.players, a: { ...q.players.a, mana: 200 } } };
    return q;
  };
  const runAll = (q, n, inputs = []) => {
    let evs = [];
    for (let i = 0; i < n; i++) {
      q = step(q, i === 0 ? inputs : []);
      evs = evs.concat(q.events);
    }
    return { q, evs };
  };
  const castAt = (q, skill) => {
    const t = q.turrets['turret-red'];
    return runAll(q, 30, [{ playerId: 'a', type: 'cast', skill, x: t.x, y: t.y }]);
  };

  // 사이에 적 미니언이 있어도 통과해서 포탑에 표식 (피해 없음)
  let q = mkWorld();
  const t0 = q.turrets['turret-red'];
  const mid = { ...createMinion({ id: 'm', team: 'red', type: 'melee', upgrade: 0, wave: 2, map: TEST_MAP }), x: t0.x - 500, y: t0.y, laneEnd: null, ghosted: true };
  q = { ...q, minions: { m: mid } };
  let r = castAt(q, 'W');
  const tm = r.q.turrets['turret-red'].marks;
  if (!tm.some((m) => m.ownerId === 'a' && m.skill === 'W')) throw new Error('W가 포탑에 표식을 붙이지 않았습니다');
  if (r.evs.some((e) => e.type === 'damage' && e.targetId === 'm')) throw new Error('W가 미니언을 맞혔습니다 (통과해야 함)');
  if (r.evs.some((e) => e.type === 'damage' && e.targetId === 'turret-red')) throw new Error('W가 맞는 순간 포탑에 피해를 줬습니다 (표식만 붙어야 함)');
  if (r.q.projectiles.some((p) => p.skill === 'W')) throw new Error('W가 포탑에 맞고도 계속 날아갑니다');

  // 평타로 터짐: 마법 피해(마법 저항력·강화 방어 적용), 마나 +60
  q = mkWorld();
  r = castAt(q, 'W');
  q = r.q;
  const tt = q.turrets['turret-red'];
  q = { ...q, minions: {}, players: { ...q.players, a: { ...q.players.a, x: tt.x - 600, y: tt.y, mana: 0, manaRegen: 0, target: null } } };
  r = runAll(q, 60, [{ playerId: 'a', type: 'attack', targetId: 'turret-red' }]);
  const det = r.evs.find((e) => e.type === 'markDetonate' && e.targetId === 'turret-red');
  const md = r.evs.find((e) => e.type === 'damage' && e.targetId === 'turret-red' && e.mark);
  if (!det || !md) throw new Error('평타로 포탑의 W 표식이 터지지 않았습니다');
  if (md.damageType !== 'magic') throw new Error('포탑에서 터진 W 피해가 마법 피해가 아닙니다');
  const mr = r.q.turrets['turret-red'].magicResist;
  const expectRatio = (100 / (100 + mr)) * (1 - TURRET.reinforcedReduction);
  if (Math.abs(md.amount / md.raw - expectRatio) > 1e-6) throw new Error(`포탑 W 피해 비율 ${(md.amount / md.raw).toFixed(4)} (예상 ${expectRatio.toFixed(4)}: 마법 저항력·강화 방어)`);
  const mana = r.evs.find((e) => e.type === 'manaRestore' && e.targetId === 'a');
  if (!mana || Math.abs(mana.amount - 60) > 1e-6) throw new Error(`포탑 표식을 평타로 터뜨렸는데 마나 회복이 60이 아닙니다 (${mana?.amount})`);
  if (r.q.turrets['turret-red'].marks.length) throw new Error('터진 표식이 남아 있습니다');

  // 4초 뒤 사라짐
  q = mkWorld();
  r = castAt(q, 'W');
  r = runAll(r.q, 4 * 30 + 2);
  if (r.q.turrets['turret-red'].marks.length) throw new Error('포탑 표식이 4초 뒤에도 남아 있습니다');

  // 부서진 포탑은 통과
  q = mkWorld();
  q = { ...q, turrets: { ...q.turrets, 'turret-red': { ...q.turrets['turret-red'], destroyed: true, hp: 0, targetable: false } } };
  r = castAt(q, 'W');
  if (r.q.turrets['turret-red'].marks.length) throw new Error('부서진 포탑에 W 표식이 붙었습니다');

  // Q는 여전히 포탑을 맞히지 않는다
  q = mkWorld();
  r = castAt(q, 'Q');
  if (r.evs.some((e) => e.type === 'damage' && e.targetId === 'turret-red')) throw new Error('Q가 포탑을 맞혔습니다');
  console.log('✓ 레인저 W 포탑 (미니언 통과·포탑에 표식만, 평타로 터짐: 마법 피해·마법 저항력·강화 방어·마나 60, 4초 뒤 사라짐, 부서진 포탑 통과, Q는 포탑 안 맞음)');
} catch (e) {
  fail(`W 포탑: ${e.message}`);
}

// 승리 조건 (5-2): 롤 1대1 = 퍼스트 블러드(포탑에게 죽어도) / CS 100 / 포탑 파괴, 같은 틱이면 무승부, 끝나면 멈춤. 자유 대전은 끝나지 않음
try {
  const duel2 = (rule, patchA = {}, patchB = {}) => {
    let q = createGameState({ turrets: true, rule });
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000) }));
    q = addPlayer(q, createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(13000) }));
    return { ...q, players: { ...q.players, a: { ...q.players.a, ...patchA }, b: { ...q.players.b, ...patchB } } };
  };
  // 퍼스트 블러드: 빨강이 파랑 포탑에게 죽어도 파랑 승리
  const bt = createGameState({ turrets: true }).turrets['turret-blue'];
  let q = duel2('classic', {}, { x: bt.x + 300, y: bt.y, hp: 5 });
  let evs = [];
  for (let i = 0; i < 90 && !q.match.ended; i++) {
    q = step(q);
    evs = evs.concat(q.events);
  }
  if (!q.match.ended || q.match.ended.winner !== 'blue' || q.match.ended.reason !== 'firstBlood') throw new Error(`포탑에게 죽은 퍼스트 블러드가 승리가 아닙니다 (${JSON.stringify(q.match.ended)})`);
  if (!evs.some((e) => e.type === 'matchEnd' && e.winner === 'blue')) throw new Error('matchEnd 이벤트가 없습니다');
  if (q.players.a.kills !== 1 || q.players.b.deaths !== 1) throw new Error(`킬/데스가 다릅니다 (${q.players.a.kills}/${q.players.b.deaths})`);
  // 끝난 뒤에는 멈춘다 (시간·입력)
  const frozen = q;
  q = step(q, [{ playerId: 'a', type: 'move', x: q.players.a.x + 500, y: q.players.a.y }]);
  q = step(q);
  if (q.time !== frozen.time || q.players.a.x !== frozen.players.a.x || q.events.length) throw new Error('경기가 끝난 뒤에도 진행되었습니다');
  // CS: 99면 계속, 100이면 승리
  q = step(duel2('classic', { cs: MATCH.csTarget - 1 }));
  if (q.match.ended) throw new Error(`CS ${MATCH.csTarget - 1}에 경기가 끝났습니다`);
  q = step(duel2('classic', {}, { cs: MATCH.csTarget }));
  if (q.match.ended?.winner !== 'red' || q.match.ended.reason !== 'cs') throw new Error(`CS ${MATCH.csTarget} 승리가 아닙니다`);
  // 포탑 파괴: 빨강 포탑이 부서지면 파랑 승리 (누가 부쉈는지 상관없음)
  q = duel2('classic');
  q = { ...q, turrets: { ...q.turrets, 'turret-red': { ...q.turrets['turret-red'], hp: 0 } } };
  q = step(q);
  if (q.match.ended?.winner !== 'blue' || q.match.ended.reason !== 'turret') throw new Error(`포탑 파괴 승리가 아닙니다 (${JSON.stringify(q.match.ended)})`);
  // 같은 틱에 둘 다 죽으면 무승부
  q = step(duel2('classic', { hp: 0 }, { hp: 0 }));
  if (!q.match.ended || q.match.ended.winner !== null || q.match.ended.reason !== 'draw') throw new Error(`같은 틱 퍼스트 블러드가 무승부가 아닙니다 (${JSON.stringify(q.match.ended)})`);
  // 자유 대전: 죽어도·CS 100이어도 끝나지 않고 킬/데스는 센다
  q = step(duel2('free', { cs: 150 }, { hp: 0 }));
  if (q.match.ended) throw new Error('자유 대전인데 경기가 끝났습니다');
  if (q.players.a.kills !== 1 || q.players.b.deaths !== 1) throw new Error('자유 대전에서 킬/데스를 세지 않았습니다');
  // [개발자] 승리 조건 바꾸기 (연습 모드)
  q = step(q, [{ playerId: 'a', type: 'debug', action: 'setMatchRule', value: 'classic' }]);
  if (q.match.rule !== 'classic' || q.match.ended?.reason !== 'cs') throw new Error('개발자 승리 조건 바꾸기가 적용되지 않았습니다 (CS 150이면 바로 승리)');
  console.log(`✓ 승리 조건 (롤 1대1: 퍼스트 블러드·포탑에게 죽어도, CS ${MATCH.csTarget}, 포탑 파괴, 같은 틱 무승부, 끝나면 멈춤, 킬/데스 / 자유 대전은 끝나지 않음, 개발자 승리 조건 바꾸기)`);
} catch (e) {
  fail(`승리 조건: ${e.message}`);
}

// 경기 종료 통계·항복 (5-3): 준·받은 피해 기록, 항복(롤 1대1·자유 대전), 끝난 뒤 항복 무시
try {
  const id = Object.keys(CHAMPIONS)[0];
  const mk = (rule) => {
    let q = createGameState({ rule });
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: id, ...laneToWorldTest(5000) }));
    q = addPlayer(q, createPlayer({ id: 'b', name: 'B', team: 'red', championId: id, ...laneToWorldTest(5400) }));
    return q;
  };
  // 피해 기록: a가 b를 평타로 여러 번 → a의 준 피해 = b의 받은 피해 = 이벤트 합
  let q = mk('free');
  let sum = 0;
  q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'b' }]);
  for (let i = 0; i < 90; i++) {
    q = step(q);
    for (const e of q.events) if (e.type === 'damage' && e.sourceId === 'a' && e.targetId === 'b') sum += e.amount;
  }
  if (!(sum > 0)) throw new Error('검사 준비: 평타가 맞지 않았습니다');
  if (Math.abs(q.players.a.damageDealt - sum) > 1e-6 || Math.abs(q.players.b.damageTaken - sum) > 1e-6) throw new Error(`피해 기록이 이벤트 합과 다릅니다 (준 ${q.players.a.damageDealt}, 받은 ${q.players.b.damageTaken}, 합 ${sum})`);
  if (q.players.a.damageTaken !== 0 || q.players.b.damageDealt !== 0) throw new Error('맞지 않은 쪽 피해 기록이 생겼습니다');
  // 항복: 롤 1대1·자유 대전 모두 상대 승리
  for (const rule of ['classic', 'free']) {
    q = step(mk(rule), [{ playerId: 'a', type: 'surrender' }]);
    const end = q.match.ended;
    if (end?.winner !== 'red' || end.reason !== 'surrender' || !q.events.some((e) => e.type === 'matchEnd')) throw new Error(`${rule} 항복이 상대 승리가 아닙니다 (${JSON.stringify(end)})`);
    // 끝난 뒤 항복은 무시 (결과 그대로)
    q = step(q, [{ playerId: 'b', type: 'surrender' }]);
    if (q.match.ended.winner !== 'red') throw new Error('경기가 끝난 뒤 항복으로 결과가 바뀌었습니다');
  }
  console.log('✓ 경기 종료 통계·항복 (준·받은 피해 = 이벤트 합, 항복: 롤 1대1·자유 대전 모두 상대 승리, 끝난 뒤 항복 무시)');
} catch (e) {
  fail(`경기 종료·항복: ${e.message}`);
}

// 스킬 가속: 쿨타임 × 100 / (100 + 스킬 가속), 소환사 주문은 그대로
try {
  const id = Object.keys(CHAMPIONS)[0];
  const data = CHAMPIONS[id].skills.Q;
  const cast = (haste) => {
    let q = createGameState();
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: id, ...laneToWorldTest(3000) }));
    q = { ...q, players: { ...q.players, a: { ...q.players.a, abilityHaste: haste } } };
    q = step(q, [{ playerId: 'a', type: 'cast', skill: 'Q', ...laneToWorldTest(3500) }, { playerId: 'a', type: 'summoner', slot: 'F', ...laneToWorldTest(3100) }]);
    return q.players.a;
  };
  const base = data.cooldown[0];
  const a0 = cast(0);
  const a100 = cast(100);
  const a25 = cast(25);
  // 시전한 틱에 쿨타임이 한 번 줄어들 수 있어 한 틱 오차 허용
  const near2 = (x, y) => Math.abs(x - y) <= TICK_DT + 1e-6;
  if (!near2(a0.skills.Q.cooldown, base) || !near2(a100.skills.Q.cooldown, base / 2) || !near2(a25.skills.Q.cooldown, base * 0.8)) throw new Error(`스킬 가속 쿨타임 (0: ${a0.skills.Q.cooldown}, 25: ${a25.skills.Q.cooldown}, 100: ${a100.skills.Q.cooldown}, 기본 ${base})`);
  if (Math.abs(a0.summoners.F.cooldown - a100.summoners.F.cooldown) > 1e-9) throw new Error('스킬 가속이 소환사 주문 쿨타임에 적용되었습니다');
  console.log(`✓ 스킬 가속 (Q ${base}초 → 가속 25: ${(base * 0.8).toFixed(2)}초, 100: ${(base / 2).toFixed(2)}초, 소환사 주문은 그대로)`);
} catch (e) {
  fail(`스킬 가속: ${e.message}`);
}

// 미니언 길 막기 어그로: 대상에게 가다 적 챔피언에게 0.5초 막히면 그 챔피언을 노린다
// (공격 사거리 안에 다른 대상이 있거나, 그 챔피언이 자기 포탑 사거리 안이거나, 아군 챔피언이면 아님)
try {
  const id = Object.keys(CHAMPIONS)[0];
  const T = MINION_COMBAT.blockAggroTime;
  // 다가간 정도 기록 (movement): 막힘 없으면 1, 바로 앞이 막히면 1보다 작음, 멈추면 null
  {
    const cp = createPlayer({ id: 'c', name: 'C', team: 'red', championId: id, x: 0, y: 0 });
    const mk = (u) => ({ ...createMinion({ id: 'b', team: 'blue', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(u), laneEnd: null, ghosted: false, target: laneToWorldTest(3600) });
    const free = mk(3000);
    movePlayer(free, { b: free }, TICK_DT, TEST_MAP);
    if (Math.abs(free.moveProgress - 1) > 1e-6) throw new Error(`막힘 없이 이동했는데 다가간 정도가 1이 아닙니다 (${free.moveProgress})`);
    const mm = mk(3000);
    const c = { ...cp, ...laneToWorldTest(3000 + cp.pathingRadius + mm.pathingRadius + 2) }; // 몸이 닿기 직전
    movePlayer(mm, { c, b: mm }, TICK_DT, TEST_MAP);
    if (!(mm.moveProgress < MINION_COMBAT.blockProgress)) throw new Error(`정면이 막혔는데 다가간 정도가 큽니다 (${mm.moveProgress})`);
    mm.target = null;
    movePlayer(mm, { c, b: mm }, TICK_DT, TEST_MAP);
    if (mm.moveProgress !== null) throw new Error('멈췄는데 다가간 정도 기록이 남아 있습니다');
  }
  // 어그로 판단 (minions): 파랑 근접 미니언이 사거리 밖의 빨강 미니언에게 가는 중, 막은 챔피언 c
  const scene = ({ blockedTime, champTeam = 'red', champU = 3100, otherInRange = false, turret = false, progress = 0 }) => {
    let q = createGameState({ turrets: turret });
    q = addPlayer(q, createPlayer({ id: 'c', name: 'C', team: champTeam, championId: id, ...laneToWorldTest(champU) }));
    // 지난 틱까지 blockedTime - 한 틱 동안 막혀 있었고(거의 못 나아감), 챔피언이 목표 쪽 앞에 닿아 있음 → 이번 틱에 blockedTime
    const b = { ...createMinion({ id: 'b', team: 'blue', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(champU - 66), laneEnd: null, attackTargetId: 'r', target: laneToWorldTest(champU + 380), moveProgress: progress, blockAggro: { id: 'c', time: blockedTime - TICK_DT } };
    const r = { ...createMinion({ id: 'r', team: 'red', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(champU + 380), laneEnd: null, moveSpeed: 0, attackSpeed: 0.001 };
    const minions = { b, r };
    if (otherInRange) minions.r2 = { ...createMinion({ id: 'r2', team: 'red', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(champU - 100, 80), laneEnd: null, moveSpeed: 0, attackSpeed: 0.001 };
    q = { ...q, minions };
    return step(q).minions.b.attackTargetId;
  };
  if (scene({ blockedTime: T }) !== 'c') throw new Error(`적 챔피언에게 ${T}초 막혔는데 그 챔피언을 노리지 않았습니다`);
  // 잘 나아가고 있었으면(다가간 정도가 크면) 세지 않는다
  if (scene({ blockedTime: T, progress: 0.9 }) === 'c') throw new Error('잘 나아가는 중인데 막은 챔피언을 노렸습니다');
  if (scene({ blockedTime: T - 0.1 }) === 'c') throw new Error(`${T}초 전에 막은 챔피언을 노렸습니다`);
  if (scene({ blockedTime: T, champTeam: 'blue' }) === 'c') throw new Error('아군 챔피언이 막았는데 노렸습니다');
  if (scene({ blockedTime: T, otherInRange: true }) === 'c') throw new Error('공격 사거리 안에 다른 대상이 있는데 막은 챔피언을 노렸습니다');
  // 빨강 포탑 사거리 안에 선 빨강 챔피언은 이 이유로 노리지 않는다
  const tr = createGameState({ turrets: true }).turrets['turret-red'];
  const trU = worldToLane(TEST_MAP, tr.x, tr.y).u;
  if (scene({ blockedTime: T, turret: true, champU: trU - 300 }) === 'c') throw new Error('자기 포탑 사거리 안의 챔피언을 길 막기로 노렸습니다');
  if (scene({ blockedTime: T, turret: true, champU: trU - 1300 }) !== 'c') throw new Error('포탑 사거리 밖인데 노리지 않았습니다');
  console.log(`✓ 미니언 길 막기 (다가간 정도 기록, 적 챔피언이 앞에 닿아 ${T}초 거의 못 나아가면 노림, 잘 나아가는 중·그 전·아군 챔피언·사거리 안 다른 대상·자기 포탑 사거리 안이면 아님)`);
} catch (e) {
  fail(`미니언 길 막기: ${e.message}`);
}

// 전장의 안개: 시야 거리, 죽은 챔피언·부서진 포탑은 시야 없음, revealed면 보임, 포탑은 항상, fogView 거르기
try {
  const id = Object.keys(CHAMPIONS)[0];
  const at = (u) => laneToWorldTest(u);
  const base = () => {
    let q = createGameState({ turrets: false });
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: id, ...at(3000) }));
    return q;
  };
  const withEnemy = (q, u, patch = {}) => addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', championId: id, ...at(u) }), ...patch });
  // 챔피언 시야 1200 안/밖
  if (!visibleSet(withEnemy(base(), 3000 + VISION.champion - 1), 'blue').has('b')) throw new Error('챔피언 시야 안의 상대가 안 보입니다');
  if (visibleSet(withEnemy(base(), 3000 + VISION.champion + 1), 'blue').has('b')) throw new Error('챔피언 시야 밖의 상대가 보입니다');
  // 죽은 내 챔피언은 시야를 주지 않는다
  let q = withEnemy(base(), 3500);
  q = { ...q, players: { ...q.players, a: { ...q.players.a, dead: true, hp: 0 } } };
  if (visibleSet(q, 'blue').has('b')) throw new Error('죽은 챔피언의 시야로 상대가 보입니다');
  // 시야가 밝혀진 상대(revealed)는 멀어도 보인다
  if (!visibleSet(withEnemy(base(), 9000, { revealed: 1 }), 'blue').has('b')) throw new Error('시야가 밝혀진 상대가 안 보입니다');
  // 미니언 시야 1100
  q = withEnemy(base(), 6000);
  const m = { ...createMinion({ id: 'm', team: 'blue', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...at(6000 - VISION.minion + 10) };
  if (!visibleSet({ ...q, minions: { m } }, 'blue').has('b')) throw new Error('미니언 시야 안의 상대가 안 보입니다');
  // 포탑: 항상 보이고, 시야(1350)를 준다. 부서지면 시야 없음
  let t = createGameState({ turrets: true });
  const bt = t.turrets['turret-blue'];
  t = addPlayer(t, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: id, ...at(100) }));
  t = addPlayer(t, createPlayer({ id: 'b', name: 'B', team: 'red', championId: id, x: bt.x + TURRET.visionRange - 50, y: bt.y }));
  if (!visibleSet(t, 'blue').has('b') || !visibleSet(t, 'red').has('turret-blue')) throw new Error('포탑 시야·포탑 보임이 다릅니다');
  const t2 = { ...t, turrets: { ...t.turrets, 'turret-blue': { ...bt, destroyed: true } } };
  if (visibleSet(t2, 'blue').has('b')) throw new Error('부서진 포탑의 시야로 상대가 보입니다');
  // fogView: 안 보이는 상대는 players에서 빠지고 roster에 공개 값만, 보이는 상대도 골드는 빠짐, 이벤트 거르기
  q = withEnemy(base(), 9000);
  q = { ...q, events: [{ type: 'damage', targetId: 'b', sourceId: 'x' }, { type: 'gold', targetId: 'b', amount: 20 }, { type: 'gold', targetId: 'a', amount: 20 }, { type: 'championKill', victimId: 'b' }] };
  const v = fogView(q, 'blue');
  if (v.players.b || !v.players.a || v.roster.b?.name !== 'B' || 'x' in v.roster.b || 'hp' in v.roster.b) throw new Error('안 보이는 상대 처리가 다릅니다');
  if (v.events.map((e) => e.type).join() !== 'gold,championKill' || v.events[0].targetId !== 'a') throw new Error(`이벤트 거르기가 다릅니다 (${JSON.stringify(v.events)})`);
  const v2 = fogView(withEnemy(base(), 3500), 'blue');
  if (!v2.players.b || 'gold' in v2.players.b || !('gold' in v2.players.a)) throw new Error('보이는 상대의 골드가 빠지지 않았습니다');
  // 경기가 끝나면 안개 없음
  const v3 = fogView({ ...withEnemy(base(), 9000), match: { rule: 'free', ended: { winner: 'blue' } } }, 'blue');
  if (!v3.players.b) throw new Error('경기가 끝났는데 안개가 남아 있습니다');
  console.log(`✓ 전장의 안개 (챔피언 ${VISION.champion}·미니언 ${VISION.minion}·포탑 ${TURRET.visionRange} 시야, 죽은 챔피언·부서진 포탑 시야 없음, 시야 밝힘, 포탑 항상 보임, 안 보이는 상대는 공개 값만, 상대 골드 제외, 이벤트 거르기, 경기 끝나면 안개 없음)`);
} catch (e) {
  fail(`전장의 안개: ${e.message}`);
}

// 미니언 이동속도 상승: 10·15·20·25분에 +25 (최대 425), 필드의 미니언에도 바로 적용, 시간 건너뛰기
try {
  const base = MINION_WAVES.moveSpeed;
  const exp = [[0, base], [599.9, base], [600, base + 25], [899, base + 25], [900, base + 50], [1200, base + 75], [1500, base + 100], [3600, base + 100]];
  for (const [t, v] of exp) if (minionMoveSpeed(t) !== v) throw new Error(`${t}초 미니언 이동속도 ${minionMoveSpeed(t)} (예상 ${v})`);
  // 걷고 있던 미니언이 10:00에 빨라진다
  let q = createGameState();
  const m = { ...createMinion({ id: 'm', team: 'blue', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(3000) };
  q = { ...q, time: 599, minions: { m } };
  q = step(q);
  if (q.minions.m.moveSpeed !== base) throw new Error(`9:59에 이동속도 ${q.minions.m.moveSpeed}`);
  while (q.time < 600.05) q = step(q);
  if (q.minions.m.moveSpeed !== base + 25) throw new Error(`10:00이 지났는데 걷던 미니언 이동속도 ${q.minions.m.moveSpeed}`);
  // 개발자 시간 건너뛰기: 바로 그 시각 속도
  q = step(q, [{ playerId: 'x', type: 'debug', action: 'skipTime', value: 15 * 60 }]);
  if (q.minions.m.moveSpeed !== base + 100) throw new Error(`25분으로 건너뛴 뒤 이동속도 ${q.minions.m.moveSpeed}`);
  console.log(`✓ 미니언 이동속도 상승 (${base} → 10:00 ${base + 25} → 15:00 ${base + 50} → 20:00 ${base + 75} → 25:00 ${base + 100}, 걷던 미니언에도 적용, 시간 건너뛰기)`);
} catch (e) {
  fail(`미니언 이동속도 상승: ${e.message}`);
}

// 민병대: 진영을 나갈 때 이동속도 증가, 끝 지점·전투에서 사라짐
try {
  RECALL.fountainRadius = FOUNTAIN_RADIUS;
  const near = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const L = TEST_MAP.lane.length;
  const make = (team, u, opts = {}) => {
    const q = createGameState({ turrets: true });
    return addPlayer(q, createPlayer({ id: 'a', name: 'A', team, ...laneToWorldTest(u), ...opts }));
  };
  const { early, late, lateAt, decayTime, turretGap, minionGap } = HOMEGUARD;
  const walk = (u) => [{ playerId: 'a', type: 'move', ...laneToWorldTest(u) }];
  const bonus = (q) => q.players.a.homeguard?.bonus ?? null;
  for (const team of ['blue', 'red']) {
    const at = (u) => (team === 'blue' ? u : L - u);
    // 경기 시작: 진영 안에서 바로 받고, 이동속도에 soft cap까지 반영
    let q = step(make(team, at(400)));
    near(bonus(q), early.start, `${team} 시작 때 증가`);
    near(q.players.a.moveSpeed, 325 * 1.8 * 0.5 + 230, `${team} 진영 안 이동속도`);
    // 나가면 decayTime초에 걸쳐 줄고, 그 뒤 유지
    q = step(q, walk(at(9000)));
    while (inFountainTest(q)) q = step(q);
    q = step(q);
    const half = Math.round(decayTime / 2 / TICK_DT) - q.players.a.homeguard.elapsed / TICK_DT;
    q = run3(q, Math.round(half));
    near(bonus(q), (early.start + early.end) / 2, `${team} 절반 지났을 때`, 0.001);
    q = run3(q, Math.round((decayTime / 2 + 1) / TICK_DT));
    near(bonus(q), early.end, `${team} 다 줄어든 뒤`);
    // 끝 지점(우리 포탑 500 뒤)에서 사라진다
    const uOf = () => (team === 'blue' ? 1 : -1) * worldToLane(TEST_MAP, q.players.a.x, q.players.a.y).u + (team === 'blue' ? 0 : L);
    let last = 0;
    for (let i = 0; i < 1500 && q.players.a.homeguard; i++) {
      last = uOf();
      q = step(q);
    }
    const turretU = team === 'blue' ? TURRET.positions.blue.u : L - TURRET.positions.red.u;
    if (q.players.a.homeguard) throw new Error(`${team} 끝 지점에서 사라지지 않습니다`);
    near(last, turretU - turretGap, `${team} 끝난 위치`, 20);
    near(q.players.a.moveSpeed, 325, `${team} 끝난 뒤 이동속도`);
  }
  function inFountainTest(q) {
    const p = q.players.a;
    const sp = q.map.spawns[p.team];
    return Math.hypot(p.x - sp.x, p.y - sp.y) <= RECALL.fountainRadius;
  }
  // 14분 이후 값, 미니언 기준 끝 지점 (포탑 기준보다 뒤면 포탑 기준)
  let q = step({ ...make('blue', 400), time: lateAt });
  near(bonus(q), late.start, '14분 뒤 증가');
  const m = (u, team = 'blue') => ({ m: { ...createMinion({ id: 'm', team, type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(u) } });
  const behind = TURRET.positions.blue.u - turretGap;
  near(homeguardEnd('blue', TEST_MAP, 60, {}, m(9000)), behind, '14분 전 끝 지점');
  near(homeguardEnd('blue', TEST_MAP, lateAt, {}, m(9000)), 9000 - minionGap, '14분 뒤 끝 지점', 0.01);
  near(homeguardEnd('blue', TEST_MAP, 60, { t: { destroyed: true } }, m(9000)), 9000 - minionGap, '포탑 파괴 뒤 끝 지점', 0.01);
  near(homeguardEnd('blue', TEST_MAP, lateAt, {}, m(3000)), behind, '미니언이 뒤에 있을 때');
  near(homeguardEnd('blue', TEST_MAP, lateAt, {}, m(12000, 'red')), behind, '적 미니언은 무시');
  near(homeguardEnd('red', TEST_MAP, lateAt, {}, m(7000, 'red')), L - 7000 - minionGap, '빨강 끝 지점', 0.01);
  // 전투: 피해를 주거나 받으면 사라지고, 밖에서는 다시 생기지 않는다
  for (const attacker of ['a', 'b']) {
    q = step(make('blue', 400));
    q = addPlayer(q, createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(2300) }));
    q.players.a = { ...q.players.a, ...laneToWorldTest(2000) };
    q = step(q);
    if (!q.players.a.homeguard) throw new Error('진영 밖에서 바로 사라졌습니다');
    q = step(q, [{ playerId: attacker, type: 'attack', targetId: attacker === 'a' ? 'b' : 'a' }]);
    for (let i = 0; i < 60 && !q.events.some((e) => e.type === 'damage'); i++) q = step(q);
    if (q.players.a.homeguard) throw new Error(`피해를 ${attacker === 'a' ? '줬' : '받았'}는데 남아 있습니다`);
    if (run3(q, 30).players.a.homeguard) throw new Error('진영 밖에서 다시 생겼습니다');
  }
  // 받지 않는 경우: 진영 밖에서 시작, 상대 진영, 허수아비
  if (step(make('blue', 3000)).players.a.homeguard || step(make('blue', L - 400)).players.a.homeguard) throw new Error('우리 진영 밖에서 받았습니다');
  if (step(make('blue', 400, { isDummy: true })).players.a.homeguard) throw new Error('허수아비가 받았습니다');
  // 귀환 도착과 부활
  q = step(make('blue', 5000), [{ playerId: 'a', type: 'recall' }]);
  q = run3(q, Math.ceil((RECALL.windupTime + RECALL.channelTime) / TICK_DT) + 3);
  near(bonus(q), early.start, '귀환 뒤');
  q = step(make('blue', 400));
  q.players.a = { ...q.players.a, hp: 0, lastChampionHit: null };
  q = step(q);
  if (!q.players.a.dead || q.players.a.homeguard) throw new Error('죽었는데 민병대가 남아 있습니다');
  q = run3(q, Math.ceil(respawnTimeFor(1) / TICK_DT) + 3);
  near(bonus(q), early.start, '부활 뒤');
  console.log('✓ 민병대 (시작·귀환·부활 때 +80% → 4초 뒤 +40% 유지, 14분부터 +150% → +65%, 포탑 500 뒤·미니언 2000 뒤에서 끝, 피해를 주거나 받으면 사라짐)');
} catch (e) {
  fail(`민병대: ${e.message}`);
} finally {
  RECALL.fountainRadius = -1;
}

// 포탑 방패: 깨지는 체력, 골드와 받는 조건, 단단해짐
try {
  const P = TURRET.plates;
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  for (const [t, g] of [[0, 120], [659.9, 120], [660, 110], [719, 110], [720, 100], [780, 90], [840, 80], [3000, 80]]) eq(plateGold(t), g, `${t}초 방패 골드`);
  const R0 = createGameState({ turrets: true }).turrets['turret-red'];
  const rl = worldToLane(TEST_MAP, R0.x, R0.y);
  // 파랑 챔피언을 포탑에서 dist 떨어진 곳에 두고, 포탑 체력을 hp로 바꾼 상태 (자동 골드가 없는 시간 0)
  const make = (dist, hp, turret = {}, player = {}) => {
    let q = createGameState({ turrets: true });
    q = addPlayer(q, { ...createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(rl.u - dist, rl.v) }), targetable: false, ...player });
    q = addPlayer(q, createPlayer({ id: 'r', name: 'R', team: 'red', ...laneToWorldTest(rl.u + 300, rl.v) }));
    return { ...q, turrets: { ...q.turrets, 'turret-red': { ...R0, hp, ...turret } } };
  };
  const T = (q) => q.turrets['turret-red'];
  const gain = (q, id = 'a') => q.players[id].gold - ECONOMY.startingGold;
  // 깨지는 체력
  const M = TURRET.maxHp;
  for (const [hp, left] of [[M, 5], [M * 0.9 + 1, 5], [M * 0.9, 4], [M * 0.75 + 1, 4], [M * 0.75, 3], [M * 0.55, 2], [M * 0.3 + 1, 2], [M * 0.3, 1], [1, 1], [0, 0]]) {
    eq(T(step(make(1000, hp))).plates, left, `체력 ${hp}일 때 남은 방패`);
  }
  // 한 칸: 가까이 있는 상대 챔피언만 골드, 한 번만. 방어력 +30, 20초 뒤 원래대로
  let q = step(make(P.goldRange - 5, M * 0.9));
  eq(gain(q), P.gold, '한 칸 골드');
  eq(gain(q, 'r'), 0, '포탑 팀 골드');
  if (q.events.filter((e) => e.type === 'plateBroken').length !== 1) throw new Error('plateBroken 이벤트가 하나가 아닙니다');
  q = step(q);
  eq(gain(q), P.gold, '한 번만 받기');
  eq(T(q).armor, TURRET.resist.early + P.resist, '방패가 깨진 뒤 방어력');
  eq(T(q).magicResist, TURRET.resist.early + P.resist, '방패가 깨진 뒤 마법 저항력');
  q = run3(q, Math.round(P.resistTime / TICK_DT) - 5);
  eq(T(q).armor, TURRET.resist.early + P.resist, '20초 직전 방어력');
  q = run3(q, 6);
  eq(T(q).armor, TURRET.resist.early, '20초 뒤 방어력');
  // 한 번에 여러 칸: 골드와 방어력이 합쳐진다. 11분 뒤에는 줄어든 골드
  q = step(step(make(1000, M * 0.55)));
  eq(gain(q), P.gold * 3, '세 칸 골드');
  eq(T(q).armor, TURRET.resist.early + P.resist * 3, '세 칸 방어력');
  const noPassive = make(1000, M * 0.9);
  const before = noPassive.players.a.gold;
  eq(step({ ...noPassive, time: 14 * 60 }).players.a.gold - before, P.goldDecay.min, '14분 골드', 0.1);
  // 받는 조건: 멀면 못 받음 / 최근 10초 안에 때렸으면 멀어도 받음 / 죽었으면 못 받음
  eq(gain(step(make(P.goldRange + 5, M * 0.9))), 0, '멀리 있을 때');
  eq(gain(step({ ...make(4000, M * 0.9, { plateHits: { a: 50 } }), time: 50 + P.hitWindow - 0.1 })), P.gold, '10초 안에 때렸을 때');
  eq(gain(step({ ...make(4000, M * 0.9, { plateHits: { a: 50 } }), time: 50 + P.hitWindow + 0.1 })), 0, '때린 지 10초가 지났을 때');
  eq(gain(step(make(300, M * 0.9, { plateHits: { a: 0 } }, { dead: true, hp: 0, respawnTimer: 5 }))), 0, '죽어 있을 때');
  // 마지막 칸 + 파괴 골드
  q = step(make(1000, 0, { plates: 1 }));
  eq(gain(q), P.gold + ECONOMY.turretReward, '파괴 때 골드');
  if (!T(q).destroyed) throw new Error('포탑이 부서지지 않았습니다');
  // 실제 평타로 때리면 때린 기록이 남고 방패가 깨진다
  q = make(500, M * 0.9 + 1);
  q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'turret-red' }]);
  for (let i = 0; i < 90 && T(q).plates === 5; i++) q = step(q);
  if (T(q).plates !== 4 || T(q).plateHits.a === undefined) throw new Error('평타로 방패가 깨지지 않거나 기록이 없습니다');
  console.log(`✓ 포탑 방패 (잃은 체력 10·25·45·70·100%에 한 칸씩, 칸당 ${P.gold} → 14분 ${P.goldDecay.min}골드, ${P.goldRange} 안이나 최근 ${P.hitWindow}초에 때린 챔피언, ${P.resistTime}초 방어력·마저 +${P.resist} 중첩, 파괴 골드 별도)`);
} catch (e) {
  fail(`포탑 방패: ${e.message}`);
}

// 군중 제어: 기절·속박·밀어내기
try {
  const id = 'ranger';
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const T1 = (sec) => Math.round(sec / TICK_DT);
  // a(파랑)와 멀리 있는 b(빨강). u: 라인 위치
  const make = (ua = 5000, ub = 5400, opts = {}) => {
    let q = createGameState(opts);
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(ua), championId: id }));
    return addPlayer(q, createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(ub), championId: id }));
  };
  const cmd = (type, extra = {}) => [{ playerId: 'a', type, ...extra }];
  const cc = (c) => [{ playerId: 'b', type: 'debug', action: 'addCC', targetId: 'a', cc: c }]; // b가 a에게
  const uOf = (p) => worldToLane(TEST_MAP, p.x, p.y).u;
  const far = laneToWorldTest(3000);

  // 시간과 강인함
  eq(ccDuration(2, 0), 2, '강인함 0');
  eq(ccDuration(2, 0.3), 1.4, '강인함 30%');
  eq(ccDuration(2, 1), CC.minDuration, '최소 시간');
  eq(ccDuration(0.2, 0.5), 0.2, '원래 짧은 CC는 늘지 않음');

  // 기절: 이동 멈춤 → 정확히 그 시간 뒤 이어서 이동
  let q = step(make(), cmd('move', far));
  let x0 = uOf(q.players.a);
  q = step(q, cc({ kind: 'stun', duration: 1 }));
  for (let i = 1; i < T1(1); i++) q = step(q);
  eq(uOf(q.players.a), x0, '기절 중 위치');
  q = step(q);
  ok(uOf(q.players.a) < x0 - 1, '기절이 끝났는데 하던 이동을 이어 가지 않습니다');
  // 기절 중 새 명령: 마지막 것만 저장했다가 풀리면 실행. 점멸·귀환은 버린다
  q = step(make(), cc({ kind: 'stun', duration: 1 }));
  q = step(q, cmd('cast', { skill: 'Q', ...laneToWorldTest(6000) }));
  ok(!q.players.a.casting && q.players.a.skills.Q.cooldown === 0, '기절 중 스킬이 나갔습니다');
  q = step(q, cmd('summoner', { slot: 'F', ...far }));
  ok(q.players.a.summoners.F.cooldown === 0, '기절 중 점멸이 나갔습니다');
  q = step(q, cmd('recall'));
  ok(!q.players.a.recall, '기절 중 귀환이 시작되었습니다');
  q = run3(q, T1(1) - 4);
  ok(!q.players.a.casting, '기절이 일찍 풀렸습니다');
  q = step(q);
  ok(q.players.a.casting?.skill === 'Q', '저장한 스킬이 풀린 뒤 나가지 않습니다');
  // 기절: 평타 선딜레이 취소, 공격 타이머 0, 풀리면 다시 공격
  q = step(make(5000, 5300), cmd('attack', { targetId: 'b' }));
  ok(q.players.a.attackWindup !== null, '준비: 평타 선딜레이가 아닙니다');
  q = step(q, cc({ kind: 'stun', duration: 0.5 }));
  ok(q.players.a.attackWindup === null && q.players.a.attackTimer === 0, '기절했는데 평타 선딜레이가 남아 있습니다');
  q = run3(q, T1(0.5) + 1);
  ok(q.players.a.attackWindup !== null, '기절이 풀린 뒤 평타를 이어 가지 않습니다');
  // 기절: 시전 중인 스킬은 끝까지 나간다
  q = step(make(5000, 9000), cmd('cast', { skill: 'Q', ...laneToWorldTest(6000) }));
  q = step(q, cc({ kind: 'stun', duration: 1 }));
  q = run3(q, 10);
  ok(q.projectiles.some((p) => p.skill === 'Q'), '시전 중 기절에 스킬이 끊겼습니다');

  // 속박: 이동·점멸·순간이동 스킬(E) 안 됨, 평타·Q는 됨. E는 저장했다가 풀리면 나간다
  q = step(make(5000, 5300), cc({ kind: 'root', duration: 1 }));
  x0 = uOf(q.players.a);
  q = step(q, cmd('attack', { targetId: 'b' }));
  ok(q.players.a.attackWindup !== null, '속박 중 평타를 못 합니다');
  q = step(q, cmd('cast', { skill: 'Q', ...laneToWorldTest(6000) }));
  ok(q.players.a.casting?.skill === 'Q', '속박 중 Q를 못 씁니다');
  q = step(q, cmd('summoner', { slot: 'F', ...far }));
  ok(q.players.a.summoners.F.cooldown === 0, '속박 중 점멸이 나갔습니다');
  q = run3(q, 10);
  q = step(q, cmd('cast', { skill: 'E', ...far }));
  ok(!q.players.a.casting && q.players.a.queuedCommand?.skill === 'E', '속박 중 E가 나갔거나 저장되지 않았습니다');
  q = run3(q, T1(1) - 15);
  eq(uOf(q.players.a), x0, '속박 중 위치');
  ok(!q.players.a.casting, '속박 중 E가 나갔습니다');
  q = run3(q, 2);
  ok(q.players.a.casting?.skill === 'E', '속박이 풀린 뒤 E가 나가지 않습니다');

  // 밀어내기: b에게서 멀어지는 쪽으로 정한 거리. 강인함 무시, 끝날 때까지 행동 불가
  q = make(5000, 5400);
  q.players.a = { ...q.players.a, tenacity: 1 };
  q = step(q, cc({ kind: 'knockback', distance: 300 }));
  q = run3(q, T1(CC.knockbackTime) - 2);
  ok(q.players.a.cc.length === 1, '밀어내기가 일찍 끝났습니다');
  q = step(q);
  ok(q.players.a.cc.length === 0, '밀어내기가 끝나지 않습니다');
  eq(uOf(q.players.a), 4700, '밀려난 위치', 0.01);
  // 벽에서 멈춤 (라인 끝)
  q = step(make(100, 500), cc({ kind: 'knockback', distance: 400 }));
  q = run3(q, T1(CC.knockbackTime));
  eq(uOf(q.players.a), q.players.a.pathingRadius, '벽에서 멈춘 위치', 0.01);
  // 포탑에서 멈춤
  q = make(0, 0, { turrets: true });
  const tur = q.turrets['turret-blue'];
  const tl = worldToLane(TEST_MAP, tur.x, tur.y);
  q.players.a = { ...q.players.a, ...laneToWorldTest(tl.u + 300, tl.v) };
  q.players.b = { ...q.players.b, ...laneToWorldTest(tl.u + 700, tl.v) };
  q = step(q, cc({ kind: 'knockback', distance: 600 }));
  q = run3(q, T1(CC.knockbackTime));
  eq(Math.hypot(q.players.a.x - tur.x, q.players.a.y - tur.y), TURRET.obstacleRadius + q.players.a.pathingRadius, '포탑에서 멈춘 거리', 0.5);
  // 다른 유닛은 통과하고, 겹친 채 끝나면 밀어낸다
  const mk = (u, team = 'red') => ({ ...createMinion({ id: 'm', team, type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(u), laneEnd: null, target: null });
  q = { ...make(5000, 5400), minions: { m: mk(4850, 'blue') } };
  q = run3(step(q, cc({ kind: 'knockback', distance: 300 })), T1(CC.knockbackTime));
  eq(uOf(q.players.a), 4700, '유닛을 통과해 밀려난 위치', 0.5);
  q = { ...make(5000, 5400), minions: { m: mk(4700, 'blue') } };
  q = run3(step(q, cc({ kind: 'knockback', distance: 300 })), T1(CC.knockbackTime));
  ok(Math.hypot(q.players.a.x - q.minions.m.x, q.players.a.y - q.minions.m.y) >= q.players.a.pathingRadius + q.minions.m.pathingRadius - 0.01, '밀려난 뒤 유닛과 겹쳐 있습니다');

  // 겹치기: 같은 종류는 더 오래 남은 쪽, 밀어내기는 새것
  const unit = () => ({ ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: 0, y: 0, championId: id }) });
  let u = unit();
  applyCC(u, { kind: 'stun', duration: 2 }, null);
  applyCC(u, { kind: 'stun', duration: 1 }, null);
  eq(u.cc.length, 1, '기절 개수');
  eq(u.cc[0].remaining, 2, '더 긴 기절 유지');
  applyCC(u, { kind: 'root', duration: 1 }, null);
  applyCC(u, { kind: 'knockback', distance: 100, dirX: 1, dirY: 0 }, null);
  applyCC(u, { kind: 'knockback', distance: 100, dirX: 0, dirY: 1 }, null);
  eq(u.cc.length, 3, '종류마다 하나');
  eq(u.cc.find((c) => c.kind === 'knockback').dirY, 1, '새 밀어내기로 덮어쓰기');
  // 포탑은 안 걸린다
  ok(!applyCC(createGameState({ turrets: true }).turrets['turret-red'], { kind: 'stun', duration: 1 }, null), '포탑이 기절했습니다');

  // 귀환: 세 종류 모두 끊는다
  for (const c of [{ kind: 'stun', duration: 1 }, { kind: 'root', duration: 1 }, { kind: 'knockback', distance: 100 }]) {
    q = run3(step(make(), cmd('recall')), 20);
    ok(q.players.a.recall, '준비: 귀환 중이 아닙니다');
    q = step(q, cc(c));
    ok(!q.players.a.recall, `${c.kind}이 귀환을 끊지 않습니다`);
  }

  // 스킬 적중 효과로 걸기: 챔피언과 미니언, 밀리는 방향은 투사체 방향
  const shot = (kind, extra) => ({
    id: 900, kind: 'skillshot', skill: 'Q', ownerId: 'b', team: 'red', x: laneToWorldTest(5200).x, y: laneToWorldTest(5200).y, dirX: -1, dirY: 0,
    speed: 3000, radius: 60, collision: 'first', targets: 'all', manaCost: 0, remaining: 2000, hitIds: [], onHit: [{ type: kind, ...extra }],
  });
  q = { ...make(5000, 9000), projectiles: [shot('stun', { duration: 1 })] };
  for (let i = 0; i < 10 && !q.players.a.cc.length; i++) q = step(q);
  ok(q.players.a.cc.length, '스킬로 기절이 걸리지 않습니다');
  q = step(q, cmd('move', far));
  x0 = uOf(q.players.a);
  q = run3(q, T1(1) - 1);
  eq(uOf(q.players.a), x0, '스킬 기절 30틱 동안 위치');
  ok(uOf(step(q).players.a) < x0 - 1, '스킬 기절이 1초보다 깁니다');
  q = { ...make(3000, 9000), minions: { m: mk(5000, 'blue') }, projectiles: [shot('knockback', { distance: 200 })] };
  q = run3(q, 20);
  eq(uOf(q.minions.m), 4800, '밀려난 미니언 위치', 0.01);
  // 기절한 미니언은 공격하지 않는다
  q = { ...make(5000, 9000), minions: { m: mk(5150) } };
  q.players.a = { ...q.players.a, hp: 500 };
  applyCC(q.minions.m, { kind: 'stun', duration: 1 }, null);
  q = run3(q, T1(1) - 1);
  ok(q.players.a.hp >= 500, '기절한 미니언이 공격했습니다');
  q = run3(q, 60);
  ok(q.players.a.hp < 500, '기절이 풀린 미니언이 공격하지 않습니다');

  // 죽으면 사라진다. 데이터 검사
  q = step(make(), cc({ kind: 'stun', duration: 5 }));
  q.players.a = { ...q.players.a, hp: 0 };
  ok(step(q).players.a.cc.length === 0, '죽었는데 군중 제어가 남아 있습니다');
  const champ = structuredClone(CHAMPIONS[id]);
  const onHit = champ.skills.Q.effects[0].onHit;
  onHit.push({ type: 'stun', duration: 1 }, { type: 'root', duration: 1 }, { type: 'knockback', distance: 300 });
  ok(validateChampion(champ).length === 0, `올바른 군중 제어 데이터가 거부됨: ${validateChampion(champ)[0]}`);
  onHit.push({ type: 'stun', duration: 0 });
  ok(validateChampion(champ).length > 0, '시간이 0인 기절 데이터를 통과시켰습니다');
  console.log(`✓ 군중 제어 (기절·속박·밀어내기: 이동·평타·스킬·점멸·귀환 막기, 시전 중 스킬 유지, 마지막 명령 저장, 강인함 최소 ${CC.minDuration}초, 벽·포탑에서 멈춤, 유닛 통과, 미니언, 스킬 데이터)`);
} catch (e) {
  fail(`군중 제어: ${e.message}`);
}

// 보호막·회복·흡혈
try {
  const id = 'ranger';
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const unit = (over = {}) => ({ ...createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000), championId: id }), hpRegen: 0, manaRegen: 0, ...over });

  // 보호막: 먼저 끝나는 것부터, 남은 피해는 체력으로
  let u = unit();
  addShield(u, 100, 5);
  addShield(u, 50, 2);
  let r = applyDamage(u, 80);
  eq(r.amount, 80, '들어간 피해');
  eq(r.shielded, 80, '보호막이 막은 피해');
  eq(u.hp, u.maxHp, '보호막이 막은 뒤 체력');
  ok(u.shields.length === 1 && u.shields[0].total === 5, '먼저 끝나는 보호막부터 깎이지 않습니다');
  eq(totalShield(u), 70, '남은 보호막');
  r = applyDamage(u, 100);
  eq(u.hp, u.maxHp - 30, '넘친 피해');
  eq(r.amount, 100, '보호막 + 체력 피해');
  ok(u.shields.length === 0, '다 깎인 보호막이 남아 있습니다');
  u = unit({ invulnerable: true });
  addShield(u, 50, 2);
  eq(applyDamage(u, 30).amount + 50 - totalShield(u), 0, '무적이면 보호막도 안 깎임');
  // 회복: 최대 체력까지, 죽었으면 안 됨
  u = unit();
  u.hp = u.maxHp - 30;
  const ctx = { events: [] };
  eq(heal(u, 100, ctx), 30, '최대 체력까지 회복');
  eq(ctx.events[0].amount, 30, '회복 이벤트');
  u.hp = 0;
  eq(heal(u, 100, ctx), 0, '죽은 뒤 회복');

  // 게임 안: 시간이 끝나면 사라짐, 방어력 적용 뒤 피해를 막음, 귀환은 전부 막으면 안 끊김
  const make = (over = {}, gap = 300) => {
    let q = createGameState();
    q = addPlayer(q, unit(over));
    return addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(5000 + gap), championId: id }), hpRegen: 0, critChance: 0 });
  };
  const dbg = (extra) => [{ playerId: 'a', type: 'debug', ...extra }];
  let q = step(make(), dbg({ action: 'addShield', value: 200, duration: 1 }));
  q = run3(q, 28);
  eq(totalShield(q.players.a), 200, '끝나기 직전 보호막');
  eq(totalShield(run3(q, 2).players.a), 0, '시간이 끝난 보호막');
  const hitA = (q) => {
    q = step(q, [{ playerId: 'b', type: 'attack', targetId: 'a' }]);
    for (let i = 0; i < 90 && !q.events.some((e) => e.type === 'damage'); i++) q = step(q);
    return { q, ev: q.events.find((e) => e.type === 'damage') };
  };
  q = step(make(), [{ playerId: 'a', type: 'recall' }]);
  q = step(q, dbg({ action: 'addShield', value: 500, duration: 20 }));
  let h = hitA(q);
  const dmg = 60 * armorMultiplier(q.players.a.armor);
  eq(h.ev.amount, dmg, '방어력 적용 뒤 피해');
  eq(totalShield(h.q.players.a), 500 - dmg, '보호막에서 깎인 양');
  ok(h.q.players.a.recall, '보호막이 전부 막았는데 귀환이 끊겼습니다');
  q = step(make(), [{ playerId: 'a', type: 'recall' }]);
  q = step(q, dbg({ action: 'addShield', value: 10, duration: 20 }));
  ok(!hitA(q).q.players.a.recall, '체력이 깎였는데 귀환이 끊기지 않았습니다');

  // 흡혈: 평타로 실제로 준 피해의 비율 (보호막이 막은 것 포함), 스킬·포탑은 없음
  const attackB = (q, targetId = 'b') => {
    q = step(q, [{ playerId: 'a', type: 'attack', targetId }]);
    for (let i = 0; i < 90 && !q.events.some((e) => e.type === 'damage' && e.sourceId === 'a'); i++) q = step(q);
    return q;
  };
  for (const shield of [0, 1000]) {
    q = make({ hp: 100, lifeSteal: 0.2 });
    addShield(q.players.b, shield, 30);
    q = attackB(q);
    eq(q.players.a.hp, 100 + 60 * armorMultiplier(q.players.b.armor) * 0.2, `흡혈 (상대 보호막 ${shield})`);
    ok(q.events.some((e) => e.type === 'heal' && e.targetId === 'a'), '흡혈 회복 이벤트가 없습니다');
  }
  q = step(make({ hp: 100, lifeSteal: 0.5 }), [{ playerId: 'a', type: 'cast', skill: 'Q', ...laneToWorldTest(6000) }]);
  for (let i = 0; i < 40 && !q.events.some((e) => e.type === 'damage'); i++) q = step(q);
  ok(q.events.some((e) => e.skill === 'Q'), '준비: Q가 맞지 않았습니다');
  eq(q.players.a.hp, 100, '스킬 피해 흡혈');
  q = createGameState({ turrets: true });
  const tr = q.turrets['turret-red'];
  const tl = worldToLane(TEST_MAP, tr.x, tr.y);
  q = addPlayer(q, unit({ ...laneToWorldTest(tl.u - 500, tl.v), hp: 100, lifeSteal: 0.5, targetable: false }));
  q = attackB(q, 'turret-red');
  ok(q.events.some((e) => e.type === 'damage' && e.targetId === 'turret-red'), '준비: 포탑을 때리지 못했습니다');
  eq(q.players.a.hp, 100, '포탑 흡혈');

  // 죽으면 보호막이 사라진다
  q = make();
  q.players.a.hp = 0;
  addShield(q.players.b, 100, 9);
  q.players.b.hp = 0;
  eq(totalShield(step(q).players.b), 0, '죽은 뒤 보호막');

  // 스킬 데이터: 시전자 회복·보호막
  const champ = CHAMPIONS[id];
  const saved = champ.skills.Q.effects;
  try {
    champ.skills.Q.effects = [{ type: 'heal', base: [50, 60, 70, 80, 90], apRatio: 0.5 }, { type: 'shield', base: [80, 90, 100, 110, 120], adRatio: 1, duration: 3 }];
    ok(validateChampion(champ).length === 0, `올바른 회복·보호막 데이터가 거부됨: ${validateChampion(champ)[0]}`);
    q = step(make({ hp: 100, abilityPower: 100 }), [{ playerId: 'a', type: 'cast', skill: 'Q', ...laneToWorldTest(6000) }]);
    for (let i = 0; i < 20 && !q.players.a.shields.length; i++) q = step(q);
    eq(q.players.a.hp, 200, '스킬 회복');
    eq(totalShield(q.players.a), 140, '스킬 보호막');
    champ.skills.Q.effects = [{ type: 'shield', base: [80, 90, 100, 110, 120] }];
    ok(validateChampion(champ).length > 0, '시간이 없는 보호막 데이터를 통과시켰습니다');
  } finally {
    champ.skills.Q.effects = saved;
  }
  console.log('✓ 보호막·회복·흡혈 (먼저 끝나는 보호막부터, 방어력 적용 뒤 피해, 전부 막으면 귀환 유지, 최대 체력까지 회복, 평타 흡혈·스킬과 포탑 제외, 스킬 데이터)');
} catch (e) {
  fail(`보호막·회복·흡혈: ${e.message}`);
}

// 아이템 데이터
try {
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const created = { ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: 0, y: 0 }), level: 18 }; // 영약은 9레벨부터
  for (const key in ITEMS) {
    const item = ITEMS[key];
    const id = Number(key);
    ok(item.name && item.cost > 0, `${key}: 이름이나 가격이 없습니다`);
    ok(ITEM_TIERS.some(([t]) => t === item.tier), `${item.name}: 없는 종류 ${item.tier}`);
    for (const c of item.from ?? []) ok(getItem(c), `${item.name}: 없는 재료 ${c}`);
    ok(combineCost(id) >= 0, `${item.name}: 재료 값이 총 가격보다 비쌉니다`);
    ok(Object.values(item.stats).every((v) => Number.isFinite(v) && v > 0), `${item.name}: 능력치 값이 잘못됐습니다`);
    ok(sellPrice(id) > 0 && sellPrice(id) < item.cost, `${item.name}: 판매 금액이 잘못됐습니다`);
    // 능력치 이름이 맞는지: 사면 플레이어 값이 능력치 개수만큼 바뀐다
    const p = { ...created, gold: 99999, dead: true };
    if (item.hidden) {
      ok(!buyItem(p, id, TEST_MAP), `${item.name}: 변신으로만 얻는 아이템을 샀습니다`);
      continue;
    }
    ok(buyItem(p, id, TEST_MAP), `${item.name}: 살 수 없습니다`);
    const changed = Object.keys(p).filter((k) => typeof p[k] === 'number' && k !== 'gold' && p[k] !== created[k]);
    // 고유 효과로 더 오르는 능력치가 있을 수 있다 (예: 스테락의 도전)
    const count = Object.keys(item.stats).length;
    ok(item.effects ? changed.length >= count : changed.length === count, `${item.name}: 적용되지 않은 능력치가 있습니다 (바뀐 값: ${changed})`);
    ok(sellItem(p, 0, id, TEST_MAP) && (count > 0 || item.use), `${item.name}: 팔 수 없습니다`);
    for (const k of changed) ok(Math.abs(p[k] - created[k]) < 1e-6, `${item.name}: 판 뒤 ${k}이(가) 원래대로 돌아오지 않았습니다`);
  }
  console.log(`✓ 아이템 데이터 (${Object.keys(ITEMS).length}개, 재료·가격·능력치 적용과 제거)`);
} catch (e) {
  fail(`아이템 데이터: ${e.message}`);
}

// 관통력·모든 피해 흡혈·장화 효과·마나 아이템
try {
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const map = createGameState().map;
  const unit = (id, team, over = {}) => ({ ...createPlayer({ id, name: id, team, x: 0, y: 0 }), dead: false, gold: 99999, ...over });
  const shopper = (over) => unit('a', 'blue', { dead: true, ...over }); // 죽어 있으면 어디서든 살 수 있다
  const buyAll = (p, ...ids) => {
    for (const id of ids) if (!buyItem(p, id, map)) throw new Error(`${getItem(id).name}을(를) 살 수 없습니다`);
    return p;
  };

  // 관통력: 비율 → 고정, 0 아래로 내려가지 않음, 0 이하 저항에는 없음, 공격자가 없으면 없음
  eq(penetrate(100, 0.4, 12), 48, '비율과 고정 관통');
  eq(penetrate(10, 0, 12), 0, '저항보다 큰 고정 관통');
  eq(penetrate(-20, 0.4, 12), -20, '음수 저항');
  const wall = unit('b', 'red', { armor: 100, magicResist: 50 });
  eq(mitigate(100, 'physical', wall, { lethality: 10, armorPen: 0.18, magicPen: 0.9 }), 10000 / 172, '물리 관통 피해');
  eq(mitigate(100, 'magic', wall, { magicPenFlat: 12, armorPen: 0.9 }), 10000 / 138, '마법 관통 피해');
  eq(mitigate(100, 'true', wall, { magicPenFlat: 12, armorPen: 0.9 }), 100, '고정 피해');
  eq(mitigate(100, 'physical', wall), 50, '관통력 없는 공격자');
  // 비율 관통은 곱으로 쌓이고, 팔면 정확히 돌아온다
  const pen = buyAll(shopper({ magicPen: 0.13 }), 3135);
  eq(pen.magicPen, 1 - 0.6 * 0.87, '비율 관통의 곱 누적');
  sellItem(pen, pen.items.indexOf(3135), 3135, map);
  eq(pen.magicPen, 0.13, '공허의 지팡이를 판 뒤');

  // 모든 피해 흡혈: 평타는 흡혈과 더하고, 스킬도 회복, 광역 스킬은 미니언에게 33%, 포탑 제외
  const vamp = (over, fn) => {
    const p = unit('a', 'blue', { hp: 100, ...over });
    fn(p, { events: [] });
    return p.hp - 100;
  };
  const soft = (unitType) => ({ ...unit('b', 'red', { armor: 0, magicResist: 0, hp: 500 }), unitType });
  const hit = { raw: 100, crit: false, critDamage: 2 };
  eq(vamp({ lifeSteal: 0.1, omnivamp: 0.05 }, (p, c) => dealAttackDamage(p, soft('champion'), hit, c)), 15, '평타 회복');
  eq(vamp({ lifeSteal: 0.1, omnivamp: 0.05 }, (p, c) => dealSkillDamage(p, soft('champion'), 100, 'magic', 'Q', c)), 5, '스킬 회복');
  eq(vamp({ omnivamp: 0.1 }, (p, c) => dealSkillDamage(p, soft('minion'), 100, 'magic', 'R', c, {}, true)), 3.3, '광역 스킬로 미니언');
  eq(vamp({ omnivamp: 0.1 }, (p, c) => dealSkillDamage(p, soft('champion'), 100, 'magic', 'R', c, {}, true)), 10, '광역 스킬로 챔피언');
  eq(vamp({ omnivamp: 0.1 }, (p, c) => dealSkillDamage(p, soft('turret'), 100, 'magic', 'W', c)), 0, '포탑에 스킬');

  // 판금 장화: 챔피언·미니언 평타만 10% 감소, 스킬은 그대로
  const lost = (fn) => {
    const t = buyAll(shopper(), 3047);
    Object.assign(t, { dead: false, armor: 0, magicResist: 0, hp: 500 });
    fn(t, { events: [] });
    return 500 - t.hp;
  };
  eq(lost((t, c) => dealAttackDamage(unit('x', 'red'), t, hit, c)), 90, '판금 장화: 챔피언 평타');
  eq(lost((t, c) => dealMinionDamage({ attackDamage: 100 }, 'm', t, c)), 100 * MINION_COMBAT.damageVsChampion * 0.9, '판금 장화: 미니언');
  eq(lost((t, c) => dealSkillDamage(unit('x', 'red'), t, 100, 'physical', 'Q', c)), 100, '판금 장화: 스킬');

  // 신속의 장화 둔화 저항, 명석함의 아이오니아 장화 소환사 주문 가속
  const swift = buyAll(shopper(), 3009);
  swift.effects = [{ kind: 'slow', value: 0.4, remaining: 1 }];
  eq(computeMoveSpeed(swift), computeMoveSpeed({ ...swift, slowResist: 0, effects: [] }) * 0.7, '40% 둔화가 30%로', 0.5);
  eq(summonerCooldown(buyAll(shopper(), 3158), { cooldown: 300 }), 300 / 1.1, '점멸 쿨타임');

  // 탐욕의 군화: 처치마다 0.6%씩 최대 10번, 팔면 사라지고 다시 사면 이어진다
  const greaves = buyAll(shopper(), 3008);
  for (let i = 0; i < 3; i++) addTakedownStacks(greaves);
  eq(greaves.omnivamp, 0.058, '처치 3번 뒤 모든 피해 흡혈');
  sellItem(greaves, 0, 3008, map);
  eq(greaves.omnivamp, 0, '탐욕의 군화를 판 뒤');
  buyAll(greaves, 3008);
  for (let i = 0; i < 20; i++) addTakedownStacks(greaves);
  eq(greaves.omnivamp, 0.1, '최대 중첩');
  const plain = buyAll(shopper(), 1036);
  addTakedownStacks(plain);
  if (Object.keys(plain.itemStacks).length) throw new Error('중첩 아이템이 없는데 중첩이 쌓였습니다');
  // 실제 처치에서 쌓인다
  let q = createGameState({ minions: false });
  q = addPlayer(q, unit('a', 'blue', { x: 3000, y: 3000, items: [3008, 0, 0, 0, 0, 0], omnivamp: 0.04, attackDamage: 5000 }));
  q = addPlayer(q, unit('b', 'red', { x: 3150, y: 3000 }));
  q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'b' }]);
  for (let i = 0; i < 60 && !q.players.b.dead; i++) q = step(q);
  eq(q.players.a.itemStacks[3008] ?? 0, 1, '처치 뒤 탐욕의 군화 중첩');

  // 마나: 사면 지금 마나도 오르고, 되돌리기를 반복해 마나를 채울 수 없다. 기본 마나 회복 비율
  const mage = unit('a', 'blue', { ...map.spawns.blue, mana: 10 });
  const fountain = RECALL.fountainRadius;
  RECALL.fountainRadius = FOUNTAIN_RADIUS;
  try {
    const base = mage.maxMana;
    buyAll(mage, 1027);
    eq(mage.maxMana, base + 300, '사파이어 수정 최대 마나');
    eq(mage.mana, 310, '사파이어 수정 구매 뒤 마나');
    undoShop(mage, map);
    eq(mage.mana, 10, '구매를 되돌린 뒤 마나');
    buyAll(mage, 1004);
    eq(totalManaRegen(mage), mage.manaRegen * 1.5, '요정의 부적 마나 회복');
  } finally {
    RECALL.fountainRadius = fountain;
  }
  console.log('✓ 아이템 효과 (관통력 순서와 곱 누적, 모든 피해 흡혈, 판금 장화, 둔화 저항, 소환사 주문 가속, 처치 중첩, 마나)');
} catch (e) {
  fail(`아이템 효과: ${e.message}`);
}

// 아이템 적중 시 효과·주문 검 (itemEffects.js)
try {
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const map = createGameState().map;
  const pad = (ids) => [...ids, 0, 0, 0, 0, 0, 0].slice(0, 6);
  const hero = (ids, over = {}) => ({ ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: 0, y: 0 }), attackDamage: 60, items: pad(ids), ...over });
  const target = (over = {}) => ({ ...createPlayer({ id: 'b', name: 'B', team: 'red', x: 200, y: 0 }), maxHp: 1000, hp: 1000, armor: 0, magicResist: 0, unitType: 'champion', ...over });
  const newCtx = () => ({ events: [], zones: [] });
  /** 아이템 효과만 한 번 적용하고 들어간 피해 */
  const proc = (a, t, ctx = newCtx()) => {
    const before = t.hp;
    applyItemOnHit(a, t, ctx);
    return before - t.hp;
  };

  // 추가 피해: 고정, 주문력 계수, 현재 체력 (원거리 6%, 미니언 최대 100), 같은 아이템은 한 번만
  eq(proc(hero([1043, 1043]), target()), 15, '곡궁 둘');
  eq(proc(hero([3115], { abilityPower: 100 }), target()), 30, '내셔의 이빨');
  eq(proc(hero([3091]), target({ magicResist: 100 })), 22.5, '마법사의 최후와 마법 저항력');
  eq(proc(hero([3153]), target({ hp: 500 })), 30, '몰락한 왕의 검');
  eq(proc(hero([3153]), target({ unitType: 'minion', hp: 3000, maxHp: 3000 })), 100, '몰락한 왕의 검: 미니언 최대');
  // 포탑: 고정 피해는 적용, 체력 비례·크라켄은 제외
  eq(proc(hero([3153, 6672]), target({ unitType: 'turret', hp: 3000, maxHp: 3000 })), 0, '포탑에 체력 비례');
  eq(proc(hero([1043]), target({ unitType: 'turret' })), 15, '포탑에 고정 피해');
  // 흡혈 적용
  const leech = hero([3091], { lifeSteal: 0.1, hp: 100 });
  proc(leech, target());
  eq(leech.hp, 104.5, '적중 시 피해의 흡혈');

  // 주문 검: 스킬을 써야 준비, 한 번 쓰면 재사용 대기시간, 그동안 쓴 스킬로는 준비되지 않음
  const sheen = hero([3057]);
  eq(proc(sheen, target()), 0, '스킬을 쓰지 않은 주문 검');
  onAbilityCast(sheen);
  eq(proc(sheen, target()), 60, '광휘의 검');
  onAbilityCast(sheen);
  eq(proc(sheen, target()), 0, '재사용 대기시간 중 주문 검');
  tickItemEffects(sheen, 1.6);
  onAbilityCast(sheen);
  eq(proc(sheen, target()), 60, '재사용 대기시간 뒤 주문 검');
  const late = hero([3057]);
  onAbilityCast(late);
  tickItemEffects(late, 10.1);
  eq(proc(late, target()), 0, '10초가 지난 주문 검');
  const blade = (id, over, t = target(), ctx = newCtx()) => {
    const a = hero([id], over);
    onAbilityCast(a);
    return { a, ctx, dealt: proc(a, t, ctx) };
  };
  eq(blade(3078).dealt, 120, '삼위일체');
  eq(blade(3100, { abilityPower: 100 }).dealt, 90, '리치베인');
  eq(blade(3508, { critChance: 0.5, mana: 0 }).dealt, 100, '정수 약탈자');
  eq(blade(3508, { critChance: 0.5, mana: 0 }).a.mana, 60 * 0.63 + 12.5, '정수 약탈자 마나');
  const lich = hero([3100]);
  eq(itemAttackSpeed(lich), 0, '준비 안 된 리치베인 공격속도');
  onAbilityCast(lich);
  eq(itemAttackSpeed(lich), 0.5, '준비된 리치베인 공격속도');
  // 황혼과 새벽: 적중 시 효과를 한 번 더, 회복 (추가 체력 = 최대 체력 − 레벨 기본 체력)
  const dawn = hero([2510, 1043], { abilityPower: 100, hp: 100, maxHp: 1600 });
  onAbilityCast(dawn);
  eq(proc(dawn, target()), 45 + 10 + 30, '황혼과 새벽 피해');
  eq(dawn.hp, 100 + 10 + 0.03 * 1000, '황혼과 새벽 회복');

  // 크라켄: 3번째마다, 잃은 체력 비례, 8 ~ 18레벨에 증가, 3초가 지나면 중첩이 사라짐
  const kraken = hero([6672]);
  eq(proc(kraken, target()) + proc(kraken, target()), 0, '크라켄 1·2번째');
  eq(proc(kraken, target({ hp: 500 })), 120 * 1.375, '크라켄 3번째 (체력 절반)');
  proc(kraken, target());
  proc(kraken, target());
  tickItemEffects(kraken, 3.1);
  eq(proc(kraken, target()), 0, '중첩이 끝난 크라켄');
  const k18 = hero([6672], { level: 18, itemState: { 6672: { count: 2, remaining: 1 } } });
  eq(proc(k18, target()), 160, '18레벨 크라켄');

  // 구인수: 중첩마다 공격속도, 최대 중첩에서 3번째마다 적중 시 효과 두 번
  const rage = hero([3124]);
  const hits = [];
  for (let i = 0; i < 10; i++) hits.push(proc(rage, target()));
  ok(hits.join() === '30,30,30,30,30,30,60,30,30,60', `구인수 피해: ${hits}`);
  eq(itemAttackSpeed(rage), 0.32, '구인수 공격속도');
  tickItemEffects(rage, 4.1);
  eq(itemAttackSpeed(rage), 0, '끝난 구인수 공격속도');

  // 경계: 저항 → 관통 번갈아, 최대 3중첩, 끝나거나 팔거나 죽으면 정확히 원래대로
  const base = hero([3302]);
  const guard = hero([3302]);
  proc(guard, target());
  eq(guard.armor, base.armor + 6, '빛 1중첩');
  eq(guard.armorPen, 0, '빛에는 관통력 없음');
  for (let i = 0; i < 9; i++) proc(guard, target());
  eq(guard.magicResist, base.magicResist + 18, '빛 3중첩');
  eq(guard.magicPen, 0.3, '어둠 3중첩');
  const same = (p, msg) => ['armor', 'magicResist', 'armorPen', 'magicPen'].forEach((s) => eq(p[s], base[s], `${msg} ${s}`));
  const sold = { ...guard, items: pad([]) };
  tickItemEffects(sold, 0.01);
  same(sold, '경계를 판 뒤');
  const died = { ...guard };
  clearItemState(died);
  same(died, '죽은 뒤');
  tickItemEffects(guard, 5.1);
  same(guard, '시간이 끝난 뒤');
  const vsMinion = hero([3302]);
  proc(vsMinion, target({ unitType: 'minion' }));
  same(vsMinion, '미니언을 때린 뒤');

  // 몰락한 왕의 검 둔화, 탐식의 망치 이동속도 (겹치지 않고 갱신)
  const king = hero([3153]);
  const slowed = target();
  for (let i = 0; i < 3; i++) proc(king, slowed);
  ok(slowed.effects.length === 1 && slowed.effects[0].kind === 'slow' && slowed.effects[0].value === 0.3, '몰락한 왕의 검 둔화가 없습니다');
  slowed.effects = [];
  for (let i = 0; i < 3; i++) proc(king, slowed);
  ok(slowed.effects.length === 0, '재사용 대기시간 중에 둔화가 걸렸습니다');
  const phage = hero([3044]);
  proc(phage, target());
  proc(phage, target());
  eq(computeMoveSpeed(phage) - computeMoveSpeed(hero([])), 20, '탐식의 망치 이동속도');

  // 수확의 낫: 적중 회복, 미니언 골드와 보너스
  const cull = hero([1083], { hp: 100, gold: 0 });
  proc(cull, target());
  eq(cull.hp, 103, '수확의 낫 회복');
  for (let i = 0; i < 120; i++) onMinionKill(cull, { x: 0, y: 0 }, newCtx());
  eq(cull.gold, 450, '수확의 낫 골드');

  // 서리 영역: 안의 적만 25% 둔화 (미니언 포함), 2초 뒤 사라짐
  const { ctx } = blade(6662);
  eq(ctx.zones.length, 1, '서리 영역');
  const inZone = target();
  const ally = { ...target(), team: 'blue' };
  const minion = { team: 'red', x: 200, y: 100, hp: 100, gameplayRadius: 40 };
  const left = updateZones(ctx.zones, { inZone, ally }, { m: minion }, 0.1);
  eq(computeMoveSpeed(inZone), computeMoveSpeed(target()) * 0.75, '서리 둔화', 0.5);
  ok(ally.effects.length === 0 && minion.zoneSlow === 0.25, '서리 영역 대상이 잘못됐습니다');
  eq(updateZones(left, {}, {}, 2).length, 0, '끝난 서리 영역');

  // 함께 가질 수 없는 아이템
  const reason = (have, id) => buyBlockReason(hero(have, { dead: true, gold: 99999 }), id, map);
  ok(reason([3078], 3100) === 'group' && reason([3078], 3057) === 'group', '주문 검 아이템을 둘 살 수 있습니다');
  ok(reason([3057], 3078) === null, '광휘의 검을 삼위일체로 조합할 수 없습니다');
  ok(reason([3302], 3135) === 'group' && reason([3302], 3035) === 'group' && reason([3035], 3135) === null, '관통력 아이템 제한이 잘못됐습니다');
  ok(reason([3031], 3031) === 'unique' && reason([1036], 1036) === null, '완성 아이템 제한이 잘못됐습니다');

  // 실제 게임: 스킬 Q는 자기 주문 검을 바로 쓰고, 평타도 추가 피해를 준다. 원본 상태는 그대로
  let q = createGameState({ minions: false });
  const mid = laneToWorldTest(5000);
  q = addPlayer(q, { ...createPlayer({ id: 'a', name: 'A', team: 'blue', ...mid, skillLevel: 1 }), items: pad([3057]) });
  q = addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', x: mid.x + 250, y: mid.y }), maxHp: 5000, hp: 5000 });
  const q0 = q;
  q = step(q, [{ playerId: 'a', type: 'cast', skill: 'Q', x: mid.x + 250, y: mid.y }]);
  const seen = [];
  for (let i = 0; i < 30; i++) {
    q = step(q);
    seen.push(...q.events.filter((e) => e.type === 'damage'));
  }
  ok(seen.length === 2 && seen[0].skill === 'Q' && seen[1].item && seen[1].raw === 60, `Q의 주문 검: ${JSON.stringify(seen)}`);
  ok(Object.keys(q0.players.a.itemState).length === 0 && q.players.a.itemState.spellblade.cooldown > 0, '아이템 상태가 잘못됐습니다');
  ok(!fogView(q, 'red').players.a.itemState && fogView(q, 'blue').players.a.itemState, '상대의 아이템 상태가 보입니다');
  console.log('✓ 아이템 적중 시 효과 (추가 피해, 주문 검 6종, 크라켄, 구인수, 경계, 둔화·이동속도, 수확의 낫, 서리 영역, 포탑 제외, 함께 못 사는 아이템, Q 적용)');
} catch (e) {
  fail(`아이템 적중 시 효과: ${e.message}`);
}

// 상점: 구매·조합·판매·되돌리기
try {
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  RECALL.fountainRadius = FOUNTAIN_RADIUS; // 상점은 진영 범위 안에서만
  const spawn = createGameState().map.spawns.blue;
  const make = (over = {}, enemyAt = null) => {
    let q = createGameState({ minions: false });
    q = addPlayer(q, { ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: spawn.x, y: spawn.y }), hpRegen: 0, gold: 10000, ...over });
    const red = enemyAt ?? q.map.spawns.red;
    return addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', x: red.x, y: red.y }), hpRegen: 0 });
  };
  const send = (q, ...cmds) => step(q, cmds.map((c) => ({ playerId: 'a', ...c })));
  const buy = (itemId) => ({ type: 'buy', itemId });
  const me = (q) => q.players.a;
  const filled = (q) => me(q).items.filter(Boolean).join(',');

  // 구매: 골드·능력치·추가 공격력, 원본 상태는 그대로
  const q0 = make();
  let q = send(q0, buy(1036));
  eq(me(q).gold, 10000 - 350, '롱소드 구매 뒤 골드');
  eq(me(q).attackDamage - me(q).baseAttackDamage, 10, '추가 공격력');
  ok(me(q0).items[0] === 0 && me(q0).shopUndo.length === 0, '구매가 이전 상태를 바꿨습니다');
  // 조합: 가진 재료만큼 싸지고 재료는 사라진다 (롱소드 → 흡혈의 낫 550 → 피바라기)
  q = send(q, buy(1053));
  eq(me(q).gold, 10000 - 900, '흡혈의 낫 조합 뒤 골드');
  ok(filled(q) === '1053', `조합 뒤 아이템: ${filled(q)}`);
  eq(purchasePlan([1036, 0, 0, 0, 0, 0], 3072).cost, 3400 - 350, '하위의 하위 재료 할인');
  eq(purchasePlan([1038, 1037, 1018, 0, 0, 0], 3031).cost, 725, '무한의 대검 조합 비용');
  eq(purchasePlan([1036, 0, 0, 0, 0, 0], 3133).cost, 1050 - 350, '같은 재료 둘 중 하나만 있을 때');
  q = send(q, buy(3072));
  eq(me(q).gold, 10000 - 3400, '피바라기까지 쓴 골드');
  eq(me(q).lifeSteal, 0.15, '피바라기 흡혈');
  // 판매 70%, 시작 아이템 40%, 칸의 아이템이 다르면 팔지 않음
  const g = me(q).gold;
  ok(filled(send(q, { type: 'sell', slot: 0, itemId: 1036 })) === '3072', '다른 아이템 번호로 팔렸습니다');
  q = send(q, { type: 'sell', slot: 0, itemId: 3072 });
  eq(me(q).gold - g, 2380, '피바라기 판매 금액');
  eq(me(q).attackDamage, me(q).baseAttackDamage, '판 뒤 공격력');
  eq(sellPrice(1055), 180, '도란의 검 판매 금액');

  // 못 사는 경우
  const reason = (over, id) => buyBlockReason({ ...me(make(over)) }, id, q0.map);
  ok(reason({ gold: 349 }, 1036) === 'gold', '골드가 모자란데 살 수 있습니다');
  ok(reason({}, 9999) === 'noItem' && reason({}, 'constructor') === 'noItem', '없는 아이템을 살 수 있습니다');
  ok(reason({ items: [3006, 0, 0, 0, 0, 0] }, 1001) === 'boots', '장화를 둘 살 수 있습니다');
  ok(reason({ items: [1001, 0, 0, 0, 0, 0] }, 3006) === null, '장화를 업그레이드할 수 없습니다');
  ok(reason({ items: [1028, 1028, 1028, 1028, 1028, 1028] }, 1036) === 'slots', '칸이 없는데 살 수 있습니다');
  ok(reason({ items: [1028, 1028, 1028, 1028, 1028, 1028] }, 1011) === null, '칸이 가득해도 재료를 쓰는 조합은 되어야 합니다');
  ok(reason({ x: spawn.x + 5000, y: spawn.y - 5000 }, 1036) === 'range', '진영 밖에서 살 수 있습니다');
  ok(reason({ x: spawn.x + 5000, y: spawn.y - 5000, dead: true, hp: 0 }, 1036) === null, '죽어 있을 때 살 수 없습니다');

  // 재료 구매 (UI-5b): 골드가 모자라면 살 수 있는 재료를 비싼 것부터. 되돌리기 한 번에 모두 취소
  const part = (over, id) => {
    const start = make(over);
    const plan = buyPlan(me(start), id, q0.map);
    const after = send(start, buy(id));
    eq(me(after).gold, me(start).gold - plan.cost, `${getItem(id).name} 재료 구매 골드`);
    if (plan.items.length) {
      const undone = send(after, { type: 'undo' });
      eq(me(undone).gold, me(start).gold, '재료 구매를 한 번에 되돌린 골드');
      ok(me(undone).items.join() === me(start).items.join() && !me(undone).shopUndo.length, '재료 구매가 한 번에 되돌려지지 않습니다');
    }
    return `${plan.items.join()}|${filled(after)}|${plan.reason ?? ''}`;
  };
  const expect = (got, want) => ok(got === want, `재료 구매: ${got} (기대 ${want})`);
  expect(part({ gold: 1300, items: [2420, 0, 0, 0, 0, 0] }, 3157), '1058|2420,1058|'); // 존야: 큰 지팡이
  expect(part({ gold: 1700, items: [2420, 0, 0, 0, 0, 0] }, 3157), '3157|3157|'); // 충분하면 그대로 완성
  expect(part({ gold: 850 }, 3157), '1052,1052|1052,1052|'); // 고서 둘, 남은 50으로는 못 산다
  expect(part({ gold: 3249 }, 3157), '2420,1058|2420,1058|'); // 비싼 것부터 여러 개
  expect(part({ gold: 100 }, 3157), '||gold');
  expect(part({ gold: 500 }, 1036), '1036|1036|');
  expect(part({ gold: 100 }, 1036), '||gold'); // 재료가 없는 아이템
  expect(part({ gold: 500, items: [1036, 1036, 1036, 1036, 1036, 1036] }, 3157), '|1036,1036,1036,1036,1036,1036|slots'); // 칸이 가득
  expect(part({ gold: 900, items: [1028, 1036, 1036, 1036, 1036, 1036] }, 3083), '1011|1011,1036,1036,1036,1036,1036|'); // 가득 차도 가진 재료를 합치는 것은 된다
  expect(part({ gold: 1000, items: [3006, 0, 0, 0, 0, 0] }, 3020), '|3006|boots'); // 골드 말고 다른 이유면 재료도 안 산다
  expect(part({ gold: 1300, items: [3157, 0, 0, 0, 0, 0] }, 3157), '|3157|unique');
  ok(buyPlan({ ...me(make({ gold: 1300 })), x: spawn.x + 5000, y: spawn.y - 5000 }, 3157, q0.map).reason === 'range', '진영 밖에서 재료를 살 수 있습니다');
  for (const id of Object.keys(ITEMS).map(Number)) {
    if (ITEMS[id].hidden) continue;
    for (const gold of [0, 700, 1500, 2500]) {
      const plan = buyPlan(me(make({ gold })), id, q0.map);
      ok(plan.cost <= gold && (plan.items.length > 0) === !plan.reason, `${getItem(id).name} ${gold}골드: ${JSON.stringify(plan)}`);
    }
  }

  // 체력: 사면 지금 체력도 오르고, 팔면 넘치는 만큼만 깎인다. 되돌리기로 체력을 채울 수 없다
  const p = { ...me(make({ hp: 300 })) };
  buyItem(p, 1028, q0.map);
  eq(p.hp, 450, '루비 수정 구매 뒤 체력');
  eq(p.maxHp, 750, '루비 수정 구매 뒤 최대 체력');
  undoShop(p, q0.map);
  eq(p.hp, 300, '구매를 되돌린 뒤 체력');
  eq(p.gold, 10000, '구매를 되돌린 뒤 골드');
  buyItem(p, 1028, q0.map);
  sellItem(p, 0, 1028, q0.map);
  eq(p.hp, 450, '판 뒤 체력');
  undoShop(p, q0.map);
  eq(p.hp, 450, '판매를 되돌린 뒤 체력');
  eq(p.maxHp, 750, '판매를 되돌린 뒤 최대 체력');
  const dead = { ...me(make({ hp: 0, dead: true })) };
  buyItem(dead, 1028, q0.map);
  eq(dead.hp, 0, '죽어 있을 때 산 뒤 체력');

  // 되돌리기: 조합하면 재료가 돌아오고, 범위를 벗어나거나 피해를 받으면 지워진다
  q = send(make(), buy(1036), buy(1053));
  q = send(q, { type: 'undo' });
  ok(filled(q) === '1036', `조합을 되돌린 뒤 아이템: ${filled(q)}`);
  eq(me(q).gold, 10000 - 350, '조합을 되돌린 뒤 골드');
  let away = { ...q, players: { ...q.players, a: { ...me(q), x: spawn.x + 5000, y: spawn.y - 5000 } } };
  away = send(away);
  ok(me(away).shopUndo.length === 0, '진영을 벗어났는데 되돌리기 기록이 남았습니다');
  let hit = make({}, { x: spawn.x + 400, y: spawn.y - 100 });
  hit = send(hit, buy(1036));
  hit = step(hit, [{ playerId: 'b', type: 'attack', targetId: 'a' }]);
  for (let i = 0; i < 60 && !hit.events.some((e) => e.type === 'damage'); i++) hit = step(hit);
  ok(hit.events.some((e) => e.type === 'damage') && me(hit).shopUndo.length === 0, '피해를 받았는데 되돌리기 기록이 남았습니다');

  // 능력치 반영: 이동속도, 공격속도, 기본 체력 회복
  q = send(make(), buy(1001), buy(1042));
  q = send(q);
  const homeOff = { ...me(q), homeguard: null };
  eq(computeMoveSpeed(homeOff), 350, '장화 이동속도');
  eq(me(q).attackSpeed, 0.625 * 1.1, '단검 공격속도');
  const regen = { ...createPlayer({ id: 'r', name: 'R', team: 'blue', x: 0, y: 0 }), gold: 9999, dead: true };
  buyItem(regen, 1006, q0.map);
  eq(totalHpRegen(regen), 8, '원기 회복의 구슬 체력 회복 (5초당)');

  // 상대에게는 마지막으로 봤을 때의 아이템만 보인다
  q = send(make(), buy(1036));
  ok(fogView(q, 'red').roster.a.items[0] === 0, '안 보이는 상대의 새 아이템이 보입니다');
  ok(fogView(q, 'blue').roster.a.items[0] === 1036, '내 아이템이 점수판에 없습니다');
  const mid = laneToWorldTest(5000);
  q = { ...q, players: { ...q.players, a: { ...me(q), ...mid }, b: { ...q.players.b, x: mid.x + 200, y: mid.y - 200 } } };
  q = step(q);
  ok(fogView(q, 'red').roster.a.items[0] === 1036, '보이는 상대의 아이템이 갱신되지 않았습니다');
  console.log('✓ 상점 (구매, 하위 재료 할인, 판매 70%·40%, 골드·칸·장화·범위 제한, 죽었을 때 구매, 되돌리기와 체력, 이동·공격속도·회복 반영, 안개 속 아이템)');
} catch (e) {
  fail(`상점: ${e.message}`);
} finally {
  RECALL.fountainRadius = -1;
}

// 아이템 고유 효과 (checkItems.js)
checkItems(fail);

if (failed) {
  console.log('\n검사 실패: 위 항목을 고친 뒤 다시 실행하세요.');
  process.exit(1);
}
console.log('\n검사 통과');
