// 맵과 이동: 점멸, 대각선 맵, 막힘 처리
// 이 파일만 실행: node shared/scripts/check/map.js
import { CHAMPIONS } from '../../champions/index.js';
import { createGameState as createRealGameState, addPlayer } from '../../state.js';
import { clampToMap, worldToLane, laneDirection } from '../../map.js';
import { SUMMONER_SPELLS } from '../../summoners.js';
import { TICK_DT } from '../../constants.js';
import { MINION_WAVES, createMinion } from '../../minions.js';
import { TEST_MAP, attackB, createGameState, createPlayer, duel, fail, laneToWorldTest, step } from './common.js';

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
