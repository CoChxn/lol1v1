// 클라이언트 검사: 스냅샷 보간(4-3), 미니맵 좌표 변환(3-7), Tab 점수판 값(5-4), 대상 정보창 값 로직을 화면 없이 확인한다. (루트 `npm run check`에서 함께 실행)
import { createSnapshotBuffer, INTERP_DELAY } from '../src/net/interpolation.js';
import { createPredictor } from '../src/net/predictor.js';
import { hydrateSnapshot } from '../src/net/snapshot.js';
import { createRoomGame } from '../../server/src/game.js';
import { minimapLayout, worldToMinimap, minimapToWorld, MINIMAP_SIZE, MINIMAP_MARGIN } from '../src/render/minimap.js';
import { createLaneMap, createGameState, createPlayer, addPlayer } from '@lol1v1/shared';
import { scoreboardRows } from '../src/render/scoreboard.js';
import { targetInfo } from '../src/render/targetPanel.js';
import { hpTicks } from '../src/render/overhead.js';
import { viewLayout, windowToView } from '../src/render/stage.js';
import { hudLayout, activeEffects, HUD_W } from '../src/render/hud.js';
import { matchHudInfo } from '../src/render/matchHud.js';
import { feedEntry } from '../src/render/killFeed.js';
import { itemIcon, skillIcon, hasGlyph } from '../src/render/icons.js';
import { createCombatLog } from '../src/render/debug/combatLog.js';
import { itemStatLines, missingText, itemMatches, ITEM_FILTERS } from '../src/render/itemIcon.js';
import { createMinion, ITEMS } from '@lol1v1/shared';

let failed = false;
const fail = (m) => {
  failed = true;
  console.log(`✗ ${m}`);
};
const DT = 1 / 30;
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
// 서버 틱 n의 상태: 시각 n·DT, 위치 x = n·10, 이벤트 하나
const snap = (n) => ({ time: n * DT, tick: n, players: { a: { x: n * 10 } }, events: [{ type: 'mark', tick: n }] });

try {
  // 고르게 도착: 그리는 지연은 최대에서 시작해 최소로 줄고, 두 상태 사이 위치가 정확
  let buf = createSnapshotBuffer();
  let now = 0;
  const latency = 0.05;
  const xs = [];
  const seenTicks = [];
  for (let frame = 0, n = 0; frame < 240; frame++) {
    now = frame / 60;
    while ((n + 1) * DT + latency <= now + 1e-9) {
      n++;
      buf.push(snap(n), n * DT + latency);
    }
    const s = buf.sample(now);
    if (!s) continue;
    const x = s.prev.players.a.x + (s.curr.players.a.x - s.prev.players.a.x) * s.alpha;
    xs.push(x);
    for (const e of s.events) seenTicks.push(e.tick);
  }
  // 위치는 거꾸로 가지 않고, 마지막에는 약 (지연 + 보간 지연)만큼 뒤
  for (let i = 1; i < xs.length; i++) if (xs[i] < xs[i - 1] - 1e-9) throw new Error('그리는 위치가 거꾸로 갔습니다');
  const serverX = (now / DT) * 10;
  const behind = (serverX - xs[xs.length - 1]) / 10 * DT;
  if (Math.abs(behind - (latency + INTERP_DELAY.min)) > 0.01) throw new Error(`그리는 시점이 ${(behind * 1000).toFixed(0)}ms 뒤 (예상 약 ${((latency + INTERP_DELAY.min) * 1000).toFixed(0)}ms)`);
  // 프레임마다 움직인 거리가 고르다 (60fps에 30Hz 상태 → 매 프레임 약 5)
  const steps = xs.slice(30).map((x, i, a) => (i ? x - a[i - 1] : null)).filter((v) => v !== null);
  const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
  const maxDev = Math.max(...steps.map((d) => Math.abs(d - mean)));
  if (!near(mean, 5, 0.3) || maxDev > 1) throw new Error(`프레임 이동량이 고르지 않습니다 (평균 ${mean.toFixed(2)}, 최대 차이 ${maxDev.toFixed(2)})`);
  // 이벤트: 한 번씩, 순서대로
  if (new Set(seenTicks).size !== seenTicks.length || seenTicks.some((t, i) => i && t < seenTicks[i - 1])) throw new Error('이벤트가 중복되거나 순서가 바뀌었습니다');

  // 들쭉날쭉한 도착 (0~60ms 무작위 지연, 순서 바뀜 포함): 위치가 거꾸로 가지 않고 이벤트도 한 번씩
  buf = createSnapshotBuffer();
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const arrivals = [];
  for (let n = 1; n <= 300; n++) arrivals.push({ n, at: n * DT + 0.03 + rand() * 0.06 });
  arrivals.sort((a, b) => a.at - b.at);
  let k = 0;
  let last = -Infinity;
  const ticks2 = [];
  for (let frame = 0; frame < 600; frame++) {
    now = frame / 60;
    while (k < arrivals.length && arrivals[k].at <= now) buf.push(snap(arrivals[k].n), arrivals[k++].at);
    const s = buf.sample(now);
    if (!s) continue;
    const x = s.prev.players.a.x + (s.curr.players.a.x - s.prev.players.a.x) * s.alpha;
    if (x < last - 1e-9) throw new Error('들쭉날쭉한 도착에서 위치가 거꾸로 갔습니다');
    last = x;
    for (const e of s.events) ticks2.push(e.tick);
  }
  if (new Set(ticks2).size !== ticks2.length) throw new Error('들쭉날쭉한 도착에서 이벤트가 중복되었습니다');

  // 지연 조절: 흔들리면 길게, 다시 고르면 짧게. 바뀌는 동안에도 위치가 튀지 않는다
  buf = createSnapshotBuffer();
  const target = {};
  let lastX = null;
  let lastAt = 0;
  for (let frame = 0, n = 0; frame < 60 * 45; frame++) {
    now = frame / 60;
    for (;;) {
      const sent = (n + 1) * DT;
      const shaky = sent > 10 && sent < 20;
      const at = Math.max(lastAt, sent + 0.03 + (shaky ? rand() * 0.06 : 0));
      if (at > now) break;
      n++;
      lastAt = at;
      buf.push(snap(n), at);
      rand();
    }
    const s = buf.sample(now);
    if (!s) continue;
    const x = s.prev.players.a.x + (s.curr.players.a.x - s.prev.players.a.x) * s.alpha;
    if (lastX !== null && now > 1 && (x < lastX - 1e-9 || x - lastX > 15)) throw new Error(`지연을 바꾸는 동안 위치가 튀었습니다 (${now.toFixed(1)}초, ${(x - lastX).toFixed(1)})`);
    lastX = x;
    for (const t of [9, 19, 44]) if (near(now, t)) target[t] = buf.stats(now).targetMs;
  }
  if (target[9] !== 50 || !(target[19] >= 60) || target[44] !== 50) throw new Error(`연결 상태에 맞춘 지연이 다릅니다 (고름 ${target[9]}, 흔들림 ${target[19]}, 다시 고름 ${target[44]}ms)`);

  // 끊김: 새 상태가 안 오면 마지막 상태에서 멈추고, 다시 오면 이어진다 (앞으로 예상해서 그리지 않음)
  buf = createSnapshotBuffer();
  for (let n = 1; n <= 30; n++) buf.push(snap(n), n * DT + 0.03);
  let s = buf.sample(30 * DT + 0.5); // 0.5초 동안 아무것도 안 옴
  const held = s.prev.players.a.x + (s.curr.players.a.x - s.prev.players.a.x) * s.alpha;
  if (!near(held, 300)) throw new Error(`끊겼을 때 마지막 상태(300)에서 멈추지 않았습니다 (${held})`);
  for (let n = 31; n <= 60; n++) buf.push(snap(n), 30 * DT + 0.5 + (n - 30) * DT);
  s = buf.sample(30 * DT + 0.5 + 30 * DT);
  const resumed = s.prev.players.a.x + (s.curr.players.a.x - s.prev.players.a.x) * s.alpha;
  if (!(resumed > 300)) throw new Error('다시 상태가 왔는데 이어지지 않았습니다');

  console.log(`✓ 스냅샷 보간 (그리는 지연 ${INTERP_DELAY.min * 1000}~${INTERP_DELAY.max * 1000}ms 자동 조절·거꾸로 가지 않음, 프레임 이동량 고름, 들쭉날쭉·순서 바뀐 도착, 끊기면 멈췄다가 이어짐, 이벤트 한 번씩·순서대로)`);
} catch (err) {
  fail(`스냅샷 보간: ${err.message}`);
}

// 이동 예측: 실제 방 게임(server/src/game.js)에 지연을 두고 연결해, 클릭하자마자 움직이고 서버와 맞는지 본다
try {
  /** 왕복 지연 rtt로 접속한 게임. at(시각, 입력)으로 명령을 예약하고 run(끝 시각)으로 60fps로 진행한다 */
  const connect = (rtt, setup) => {
    const game = createRoomGame({ roomId: 'r', players: [{ id: 'p1', name: 'A', team: 'blue' }, { id: 'p2', name: 'B', team: 'red' }], countdown: 0, rule: 'free', allowDebug: true });
    const map = game.state().map;
    setup?.(game);
    game.step();
    const pr = createPredictor();
    const up = [];
    const down = [];
    const plan = [];
    let tick = 0;
    const log = []; // { t, x, y, sx, sy, err }
    const wire = (s) => JSON.parse(JSON.stringify(s));
    return {
      game, map, log, pr,
      at: (t, input) => plan.push({ t, input }),
      run(until) {
        for (let f = Math.round((log.at(-1)?.t ?? -1 / 60) * 60) + 1; f / 60 <= until; f++) {
          const now = f / 60;
          while (plan[0]?.t <= now) up.push({ t: now + rtt / 2, input: pr.stamp(plan.shift().input, now) });
          while ((tick + 1) * DT + 0.007 <= now) {
            tick++;
            const T = tick * DT + 0.007;
            while (up[0]?.t <= T) game.submit('p1', up.shift().input);
            game.step();
            down.push({ t: T + rtt / 2, snap: wire(game.snapshotFor('p1')) });
          }
          while (down[0]?.t <= now) pr.push(hydrateSnapshot(down.shift().snap, map), 'p1', now, rtt);
          const s = game.state().players.p1;
          log.push({ t: now, ...pr.sample('p1', now, { x: s.x, y: s.y }), sx: s.x, sy: s.y, ...pr.stats(now) });
        }
      },
    };
  };
  const ux = Math.SQRT1_2; // 통로 방향 (오른쪽 위)
  const dir = (p, d, side = 0) => ({ x: p.x + (d + side) * ux, y: p.y + (-d + side) * ux });
  const jump = (log, from = 0) => Math.max(...log.slice(1).map((l, i) => (l.t > from ? Math.hypot(l.x - log[i].x, l.y - log[i].y) : 0)));
  let worst = 0;
  for (const rtt of [0.03, 0.08, 0.2]) {
    const c = connect(rtt);
    const p = c.game.state().players.p1;
    // 걷기, 방향 바꾸기, 정지
    c.at(1, { type: 'move', ...dir(p, 1500) });
    c.at(1.8, { type: 'move', ...dir(p, 600, 500) });
    c.at(2.5, { type: 'move', ...dir(p, 1500, -400) });
    c.at(3.2, { type: 'stop' });
    c.run(5);
    const first = c.log.find((l) => l.t >= 1 && Math.hypot(l.x - p.x, l.y - p.y) > 1);
    if (!(first.t - 1 < 0.05)) throw new Error(`핑 ${rtt * 1000}ms: 클릭하고 ${((first.t - 1) * 1000).toFixed(0)}ms 뒤에 움직였습니다`);
    const stopped = c.log.filter((l) => l.t > 3.25 && l.t < 3.2 + rtt); // 서버보다 먼저 멈춤
    if (stopped.length > 2 && Math.hypot(stopped[0].x - stopped.at(-1).x, stopped[0].y - stopped.at(-1).y) > 8) throw new Error(`핑 ${rtt * 1000}ms: 정지가 바로 되지 않았습니다`);
    const end = c.log.at(-1);
    if (Math.hypot(end.x - end.sx, end.y - end.sy) > 0.2) throw new Error(`핑 ${rtt * 1000}ms: 멈춘 자리가 서버와 다릅니다`);
    worst = Math.max(worst, ...c.log.map((l) => l.error));
    if (end.waiting) throw new Error('처리된 입력이 남아 있습니다');
    if (jump(c.log) > (p.moveSpeed / 60) * 2.5) throw new Error(`핑 ${rtt * 1000}ms: 걷는 동안 ${jump(c.log).toFixed(1)}만큼 튀었습니다`);
  }
  if (worst > 20) throw new Error(`걷기 예측이 서버와 ${worst}만큼 다릅니다`);

  // 평타: 사거리까지 걸어가 멈춘다. 멈춘 자리가 서버와 비슷하고 뒤로 끌려가지 않는다
  let c = connect(0.12, (g) => {
    const a = g.state().players.p1;
    g.submit('p1', { type: 'debug', action: 'teleport', targetId: 'p2', ...dir(a, 1100) });
  });
  c.at(1, { type: 'attack', targetId: 'p2' });
  c.run(4);
  let end = c.log.at(-1);
  if (!(Math.hypot(end.x - c.log[0].x, end.y - c.log[0].y) > 200) || Math.hypot(end.x - end.sx, end.y - end.sy) > 1) throw new Error('평타 추적 예측이 서버와 다릅니다');
  if (Math.max(...c.log.map((l) => l.error)) > 25) throw new Error(`평타 추적 예측 차이 ${Math.max(...c.log.map((l) => l.error))}`);

  // 큰 이동(점멸): 부드럽게 끌리지 않고 한 번에 옮긴다. 서버가 못 받은 입력은 잊는다
  c = connect(0.12);
  const from = c.game.state().players.p1;
  c.at(1, { type: 'summoner', slot: 'F', ...dir(from, 400) });
  c.run(2);
  const mid = c.log.filter((l) => { const d = Math.hypot(l.x - from.x, l.y - from.y); return d > 20 && d < 350; });
  end = c.log.at(-1);
  if (mid.length || Math.hypot(end.x - end.sx, end.y - end.sy) > 0.2 || Math.hypot(end.x - from.x, end.y - from.y) < 300) throw new Error('점멸이 한 번에 옮겨지지 않았습니다');
  c.pr.stamp({ type: 'move', ...dir(from, 3000) }, 2);
  c.run(4);
  end = c.log.at(-1);
  if (Math.hypot(end.x - end.sx, end.y - end.sy) > 0.2 || end.waiting) throw new Error('서버가 받지 못한 입력을 계속 예측합니다');

  // 끄면 보간 위치를 그대로 쓴다
  const off = createPredictor().sample('p1', 0, { x: 5, y: 6 }, false);
  if (off.x !== 5 || off.y !== 6) throw new Error('예측을 껐는데 위치가 다릅니다');
  console.log(`✓ 이동 예측 (핑 30·80·200ms에서 클릭·정지 바로 반응, 서버와 같은 자리에서 멈춤, 걷는 중 최대 차이 ${worst}, 평타 추적, 점멸은 한 번에, 못 받은 입력 잊기, 끄기)`);
} catch (err) {
  fail(`이동 예측: ${err.message}`);
}

// 미니맵 좌표 변환 (3-7)
try {
  const map = createLaneMap();
  const L = minimapLayout(1300, 800);
  if (L.x !== 1300 - MINIMAP_MARGIN - MINIMAP_SIZE || L.y !== 800 - MINIMAP_MARGIN - MINIMAP_SIZE || L.size !== MINIMAP_SIZE) throw new Error('미니맵 위치가 오른쪽 아래가 아닙니다');
  // 맵 모서리·진영 시작 지점이 미니맵 안에 들어가고, 되돌리면 같은 지점
  const pts = [{ x: 0, y: 0 }, { x: map.width, y: map.height }, map.spawns.blue, map.spawns.red];
  for (const w of pts) {
    const m = worldToMinimap(L, map, w.x, w.y);
    if (m.x < L.x || m.x > L.x + L.size || m.y < L.y || m.y > L.y + L.size) throw new Error(`(${w.x}, ${w.y})가 미니맵 밖에 그려집니다`);
    const back = minimapToWorld(L, map, m.x, m.y);
    if (!back || !near(back.x, w.x, 1e-6) || !near(back.y, w.y, 1e-6)) throw new Error(`좌표를 되돌리면 다른 지점입니다 (${w.x}, ${w.y})`);
  }
  // 파랑 진영은 왼쪽 아래, 빨강 진영은 오른쪽 위
  const b = worldToMinimap(L, map, map.spawns.blue.x, map.spawns.blue.y);
  const r = worldToMinimap(L, map, map.spawns.red.x, map.spawns.red.y);
  if (!(b.x < r.x && b.y > r.y)) throw new Error('진영 방향이 다릅니다 (파랑 왼쪽 아래, 빨강 오른쪽 위)');
  // 미니맵 밖 클릭은 null, 끌기(clamp)는 가장 가까운 맵 안 지점
  if (minimapToWorld(L, map, L.x - 5, L.y + 10) !== null || minimapToWorld(L, map, 10, 10) !== null) throw new Error('미니맵 밖 클릭이 월드 좌표가 되었습니다');
  const c = minimapToWorld(L, map, L.x - 500, L.y - 500, true);
  if (!c || c.x !== 0 || c.y !== 0) throw new Error('미니맵 밖으로 끈 위치가 맵 안으로 맞춰지지 않았습니다');
  console.log(`✓ 미니맵 (오른쪽 아래 ${MINIMAP_SIZE}px, 맵 모서리·진영 안에 그림·되돌리면 같은 지점, 파랑 왼쪽 아래·빨강 오른쪽 위, 밖 클릭 무시, 끌기는 맵 안으로)`);
} catch (e) {
  fail(`미니맵: ${e.message}`);
}

// Tab 점수판 값 (5-4): 파랑이 위, 값, 내 줄, 골드는 없음, 죽으면 부활까지 남은 초
try {
  let st = createGameState({ turrets: false, minions: false });
  // 빨강을 먼저 넣어도 파랑이 위
  st = addPlayer(st, { ...createPlayer({ id: 'r', name: '빨강', team: 'red', x: 0, y: 0 }), kills: 2, deaths: 1, cs: 40, level: 6, gold: 1234.7, dead: true, respawnTimer: 7.2 });
  st = addPlayer(st, { ...createPlayer({ id: 'b', name: '파랑', team: 'blue', x: 0, y: 0 }), kills: 1, deaths: 2, cs: 55, level: 7, gold: 987.9 });
  const rows = scoreboardRows(st, 'b');
  if (rows.map((r) => r.team).join() !== 'blue,red') throw new Error('파랑이 위가 아닙니다');
  const [b, r] = rows;
  if (!b.mine || r.mine) throw new Error('내 줄 표시가 다릅니다');
  if ('gold' in b || 'gold' in r) throw new Error('점수판에 골드가 들어 있습니다');
  if (b.level !== 7 || b.kills !== 1 || b.deaths !== 2 || b.cs !== 55 || b.name !== '파랑' || !b.champion) throw new Error('값이 다릅니다');
  if (!r.dead || r.respawn !== 8 || b.dead || b.respawn !== null) throw new Error(`죽음·부활 시간이 다릅니다 (${r.respawn})`);
  // 빨강 시점이면 빨강 줄이 내 줄
  const rows2 = scoreboardRows(st, 'r');
  if (rows2[0].mine || !rows2[1].mine) throw new Error('빨강 시점 내 줄 표시가 다릅니다');
  console.log('✓ Tab 점수판 값 (파랑 위, 레벨·킬/데스·CS, 내 줄, 골드 없음, 죽으면 부활까지 남은 초)');
} catch (e) {
  fail(`Tab 점수판: ${e.message}`);
}

// 대상 정보창 값: 챔피언·미니언·포탑 모두 같은 항목, 없는 값은 null, 사라진 대상은 null
try {
  let st = createGameState({ turrets: true, minions: false });
  st = addPlayer(st, { ...createPlayer({ id: 'me', name: '나', team: 'blue', x: 0, y: 0 }), abilityHaste: 20, cs: 12, kills: 1, deaths: 2 });
  st = addPlayer(st, { ...createPlayer({ id: 'op', name: '상대', team: 'red', x: 0, y: 0 }), dead: true, hp: 0, respawnTimer: 4.2 });
  const m = createMinion({ id: 'm1', team: 'red', type: 'caster', upgrade: 3, wave: 2, map: st.map });
  st = { ...st, minions: { m1: m } };
  const me = targetInfo(st, 'me', 'me');
  const op = targetInfo(st, 'op', 'me');
  const mi = targetInfo(st, 'm1', 'me');
  const tu = targetInfo(st, 'turret-red', 'me');
  const keysOf = (o) => Object.keys(o).sort().join() + '|' + Object.keys(o.stats).sort().join();
  if (!me || !op || !mi || !tu) throw new Error('대상 정보가 없습니다');
  if (new Set([keysOf(me), keysOf(op), keysOf(mi), keysOf(tu)]).size !== 1) throw new Error('대상 종류마다 항목 구성이 다릅니다');
  if (!me.ally || op.ally || mi.ally || tu.ally) throw new Error('아군/적 구분이 다릅니다');
  if (me.stats.haste !== 20 || me.cs !== 12 || me.kd !== '1/2' || me.level !== 1 || me.mana === null) throw new Error('챔피언 값이 다릅니다');
  if (!op.dead || op.respawn !== 5) throw new Error('죽은 챔피언의 부활 시간이 다릅니다');
  if (mi.level !== 3 || mi.stats.ad !== m.attackDamage || mi.mana !== null || mi.stats.ap !== null || mi.stats.haste !== null || mi.stats.crit !== null || mi.cs !== null) throw new Error('미니언 값이 다릅니다 (없는 값은 null)');
  // 0과 없는 값은 다르다: 챔피언 주문력 0, 미니언 방어력·마법 저항력 0은 null이 아니라 0
  if (me.stats.ap !== 0 || mi.stats.armor !== 0 || mi.stats.mr !== 0) throw new Error('값이 0인데 없는 값(null)으로 나옵니다');
  if (tu.level !== null || tu.stats.ms !== null || tu.mana !== null || !(tu.stats.ad > 0) || !(tu.stats.as > 0)) throw new Error('포탑 값이 다릅니다');
  if ([me, op, mi, tu].map((i) => i.portrait).join() !== `champion,champion,${m.minionType},turret`) throw new Error('초상화 종류가 다릅니다');
  // 사라진 대상: 죽은 미니언, 부서진 포탑, 없는 ID
  const gone = { ...st, minions: { m1: { ...m, hp: 0 } }, turrets: { ...st.turrets, 'turret-red': { ...st.turrets['turret-red'], destroyed: true } } };
  if (targetInfo(gone, 'm1', 'me') || targetInfo(gone, 'turret-red', 'me') || targetInfo(st, 'nope', 'me')) throw new Error('사라진 대상의 정보가 남아 있습니다');
  console.log('✓ 대상 정보창 값 (챔피언·미니언·포탑 같은 항목, 0과 없는 값 구별, 아군/적, 스킬 가속·CS·킬/데스, 미니언 업그레이드·공격력, 죽음·부활, 사라진 대상 닫힘)');
} catch (e) {
  fail(`대상 정보창: ${e.message}`);
}

// 아이템 설명: 모든 고유 효과·사용 효과에 설명이 있고, 빈 값이 글자에 섞이지 않는다
try {
  for (const id in ITEMS) {
    const missing = missingText(ITEMS[id]);
    if (missing.length) throw new Error(`${ITEMS[id].name}: 설명 없음 ${missing}`);
    const text = itemStatLines(Number(id)).join(' / ');
    if (/undefined|NaN|\[object|null|false/.test(text)) throw new Error(`${ITEMS[id].name}: ${text}`);
  }
  console.log(`✓ 아이템 설명 (${Object.keys(ITEMS).length}개, 고유 효과·사용 효과 모두 설명 있음)`);
} catch (e) {
  fail(`아이템 설명: ${e.message}`);
}

// [개발자 모드] 전투 기록의 피해 이름
try {
  const log = createCombatLog();
  const st = { time: 0, players: { a: { name: 'A' }, b: { name: 'B' } } };
  const hit = { type: 'damage', sourceId: 'a', targetId: 'b', raw: 1, amount: 1, damageType: 'magic' };
  for (const extra of [{}, { skill: 'Q' }, { skill: 'W', mark: true }, { item: true }, { item: true, dot: true }]) log.add({ ...hit, ...extra }, st);
  const labels = log.entries().map((e) => e.label).reverse().join();
  if (labels !== '평타,Q,W 표식,아이템,아이템') throw new Error(labels);
  console.log('✓ 전투 기록 이름 (평타, 스킬, 표식, 아이템)');
} catch (e) {
  fail(`전투 기록 이름: ${e.message}`);
}

// 하단 HUD (UI-1): 창 크기별 위치, 걸린 효과, 아이콘
try {
  for (const [w, h] of [[2560, 1440], [1920, 1080], [1440, 900], [1280, 720], [1024, 700]]) {
    const l = hudLayout(w, h);
    if (l.x < 0 || l.x + HUD_W * l.scale > minimapLayout(w, h).x) throw new Error(`${w}×${h}: HUD가 화면 밖이거나 미니맵과 겹칩니다`);
  }
  const wide = hudLayout(1920, 1080);
  if (wide.scale !== 1 || Math.abs(wide.x + HUD_W / 2 - 960) > 1) throw new Error('넓은 창에서 HUD가 가운데가 아닙니다');
  const list = activeEffects({ cc: [{ kind: 'stun', remaining: 1 }], effects: [{ kind: 'flat', remaining: 1 }, { kind: 'percent', remaining: 3 }, { kind: 'slow', remaining: 2 }] });
  if (JSON.stringify(list) !== JSON.stringify([{ kind: 'stun', remaining: 1 }, { kind: 'haste', remaining: 3 }, { kind: 'slow', remaining: 2 }])) throw new Error(`효과 목록이 다릅니다 ${JSON.stringify(list)}`);
  if (activeEffects({ dead: true, effects: [{ kind: 'slow', remaining: 1 }] }).length) throw new Error('죽었는데 효과가 보입니다');
  for (const id in ITEMS) if (!hasGlyph(itemIcon(Number(id))[0])) throw new Error(`${ITEMS[id].name}: 그림이 없습니다`);
  for (const key of ['P', 'Q', 'W', 'E', 'R']) if (!hasGlyph(skillIcon('ranger', key)[0]) || skillIcon('ranger', key)[0] === skillIcon('', key)[0]) throw new Error(`레인저 ${key}: 그림이 없습니다`);
  console.log('✓ 하단 HUD (창 크기 5가지에서 미니맵과 안 겹침, 걸린 효과 묶기, 아이템·스킬 그림)');
} catch (e) {
  fail(`하단 HUD: ${e.message}`);
}

// 상점 검색 (UI-5): 이름, 초성, 줄임말
try {
  const find = (q, stats) => Object.keys(ITEMS).map(Number).filter((id) => itemMatches(id, q, stats));
  const same = (q, names) => {
    const got = find(q).map((id) => ITEMS[id].name).sort().join();
    if (got !== [...names].sort().join()) throw new Error(`"${q}" → ${got}`);
  };
  same('존야', ['존야의 모래시계']);
  same('ㅈㅇㅇㅁㄹ', ['존야의 모래시계']);
  same('존ㅇ', ['존야의 모래시계']);
  same('죽음모자', ['라바돈의 죽음모자']);
  same('몰왕검', ['몰락한 왕의 검']);
  same('없는이름', []);
  if (find('').length !== Object.keys(ITEMS).length) throw new Error('빈 검색어');
  const ap = find('', ['abilityPower']).length;
  if (!ap || find('AP').length !== ap || find('주문력').length !== ap) throw new Error('ap');
  if (find('존야', ['attackDamage']).length) throw new Error('분류와 함께 찾기');
  if (find('constructor').length || find('(').length) throw new Error('이상한 검색어');
  for (const [label, stats, glyph] of ITEM_FILTERS) if (stats && !hasGlyph(glyph)) throw new Error(`${label}: 그림이 없습니다`);
  console.log('✓ 상점 검색 (이름, 초성, 줄임말, 분류)');
} catch (e) {
  fail(`상점 검색: ${e.message}`);
}

// 머리 위 체력바 눈금 (UI-3): 100마다 짧게, 1000마다 굵게
try {
  const t = hpTicks(2100, 108);
  if (t.length !== 20 || t.filter((k) => k.big).length !== 2 || !near(t[9].at, 1000 / 2100) || !t[9].big) throw new Error(`2100: ${JSON.stringify(t)}`);
  if (hpTicks(600, 108).length !== 5 || hpTicks(0).length) throw new Error('600 또는 0');
  if (hpTicks(9000, 108).some((k) => !k.big) || hpTicks(9000, 108).length !== 8) throw new Error('체력이 아주 많으면 굵은 눈금만');
  console.log('✓ 머리 위 체력바 눈금 (100·1000마다)');
} catch (e) {
  fail(`체력바 눈금: ${e.message}`);
}

// 오른쪽 위 경기 정보와 처치 알림 (UI-2): 안 보이는 상대도 공개 값으로
try {
  const a = { id: 'a', team: 'blue', name: '나', kills: 3, deaths: 1, cs: 42 };
  const b = { id: 'b', team: 'red', name: '친구', kills: 1, deaths: 3, cs: 38 };
  const s = { time: 767.9, players: { a }, roster: { a, b }, match: { rule: 'classic' }, turrets: { t: { team: 'red' } } };
  const i = matchHudInfo(s, 'a');
  if (i.blue.kills !== 3 || i.red.kills !== 1 || i.red.cs !== 38 || i.me.cs !== 42 || i.time !== '12:47' || i.csTarget !== 100) throw new Error(`값이 다릅니다 ${JSON.stringify(i)}`);
  if (matchHudInfo({ ...s, match: { rule: 'free' } }, 'b').csTarget !== null || matchHudInfo(s, 'b').me.cs !== 38) throw new Error('자유 대전이나 빨강 팀의 값이 다릅니다');
  const kill = feedEntry({ type: 'championKill', killerId: 'a', victimId: 'b' }, s);
  if (kill.left.name !== '나' || kill.right.name !== '친구' || kill.right.team !== 'red') throw new Error('안 보이는 상대의 처치 알림이 다릅니다');
  if (feedEntry({ type: 'championKill', killerId: null, victimId: 'a' }, s).left !== null) throw new Error('처형 알림에 처치자가 있습니다');
  const tower = feedEntry({ type: 'turretDestroyed', turretId: 't' }, s);
  if (tower.left.team !== 'blue' || tower.right.kind !== 'turret') throw new Error('포탑 파괴 알림이 다릅니다');
  if (feedEntry({ type: 'damage' }, s)) throw new Error('다른 이벤트가 처치 알림이 됩니다');
  if (!hasGlyph('minion') || !hasGlyph('tower')) throw new Error('그림이 없습니다');
  console.log('✓ 경기 정보·처치 알림 (안 보이는 상대도 표시, 처형, 포탑 파괴)');
} catch (e) {
  fail(`경기 정보·처치 알림: ${e.message}`);
}

try {
  const size = (w, h) => {
    const v = viewLayout(w, h);
    return `${Math.round(v.width)}x${v.height}`;
  };
  for (const [w, h, want] of [[1440, 810, '1600x900'], [2560, 1440, '1600x900'], [1280, 800, '1440x900'], [3440, 1440, '2150x900'], [1024, 768, '1200x900'], [2560, 400, '2150x900'], [600, 1000, '1200x900']]) {
    if (size(w, h) !== want) throw new Error(`${w}x${h} 창에서 ${size(w, h)}만큼 보입니다 (${want}이어야 함)`);
    // 게임 화면이 창 안에 가운데로 들어간다
    const v = viewLayout(w, h);
    if (v.x < -1e-6 || v.y < -1e-6 || !near(v.x * 2 + v.width * v.scale, w, 1e-6) || !near(v.y * 2 + v.height * v.scale, h, 1e-6)) throw new Error(`${w}x${h} 창에서 화면이 가운데에 있지 않습니다`);
    const p = windowToView(v, w / 2, h / 2);
    if (!near(p.x, v.width / 2) || !near(p.y, 450)) throw new Error(`${w}x${h} 창에서 마우스 위치가 어긋납니다`);
  }
  console.log('✓ 화면 크기 (세로 900 고정, 가로 4:3 ~ 21:9, 여백, 마우스 위치)');
} catch (e) {
  fail(`화면 크기: ${e.message}`);
}

if (failed) {
  console.log('\n클라이언트 검사 실패');
  process.exit(1);
}
console.log('클라이언트 검사 통과');
