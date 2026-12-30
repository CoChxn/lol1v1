// 성장과 생존: 골드·경험치, 사망·부활, 자연 회복, 레벨업, 귀환, 민병대
// 이 파일만 실행: node shared/scripts/check/growth.js
import { CHAMPIONS } from '../../champions/index.js';
import { addPlayer } from '../../state.js';
import { worldToLane } from '../../map.js';
import { createPlayer as createPlayerReal } from '../../player.js';
import { TICK_DT } from '../../constants.js';
import { TURRET } from '../../turret.js';
import { MINIONS, createMinion } from '../../minions.js';
import { ECONOMY, levelFromXp } from '../../economy.js';
import { DEATH, respawnTimeFor } from '../../death.js';
import { growthFactor, ULTIMATE_LEVELS } from '../../leveling.js';
import { computeAttackSpeed } from '../../attack.js';
import { RECALL, updateRecall } from '../../recall.js';
import { HOMEGUARD, homeguardEnd } from '../../homeguard.js';
import { heal } from '../../combat.js';
import { FOUNTAIN_RADIUS, TEST_MAP, createGameState, createPlayer, fail, laneToWorldTest, run3, step } from './common.js';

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
} finally {
  RECALL.fountainRadius = -1;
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
