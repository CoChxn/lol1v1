// 미니언: 웨이브, 공격, 첫 웨이브, 포탑과 미니언, 길 막기, 이동속도
// 이 파일만 실행: node shared/scripts/check/minions.js
import { CHAMPIONS } from '../../champions/index.js';
import { addPlayer } from '../../state.js';
import { worldToLane } from '../../map.js';
import { movePlayer } from '../../movement.js';
import { TICK_DT } from '../../constants.js';
import { armorMultiplier } from '../../damage.js';
import { TURRET } from '../../turret.js';
import { minionMoveSpeed, MINIONS, MINION_WAVES, MINION_COMBAT, createWaveState, updateWaves, upgradeCount, minionStat, waveInterval, createMinion, minionPriority } from '../../minions.js';
import { TEST_MAP, createGameState, createPlayer, fail, laneToWorldTest, run3, step } from './common.js';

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
