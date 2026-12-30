// 포탑: 공격, 레인저 W 적중, 방패
// 이 파일만 실행: node shared/scripts/check/turret.js
import { CHAMPIONS } from '../../champions/index.js';
import { createGameState as createRealGameState, addPlayer } from '../../state.js';
import { worldToLane, laneToWorld as laneToWorldReal } from '../../map.js';
import { TICK_DT } from '../../constants.js';
import { armorMultiplier } from '../../damage.js';
import { TURRET, turretAttackDamage, turretResist, updateTurret } from '../../turret.js';
import { MINIONS, createMinion } from '../../minions.js';
import { ECONOMY } from '../../economy.js';
import { plateGold } from '../../plates.js';
import { TEST_MAP, createGameState, createPlayer, fail, laneToWorldTest, run3, step } from './common.js';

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
