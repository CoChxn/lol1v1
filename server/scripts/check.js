// 서버 검사: 로비(대기열·매치룸) 로직을 소켓 없이 확인한다. (루트 `npm run check`에서 함께 실행)
import { createLobby, cleanName, NAME_MAX } from '../src/lobby.js';
import { createRoomGame, sanitizeInput, START_COUNTDOWN } from '../src/game.js';
import { createLagLine } from '../src/lag.js';
import { tickGames, endedGamesOlderThan, ENDED_ROOM_TTL_MS } from '../src/loop.js';
import { LIMITS, createRateLimiter, createAbuseTracker, createConnectionCounter, clientIp } from '../src/limits.js';
import { originAllowed } from '../src/web.js';

let failed = false;
const fail = (m) => {
  failed = true;
  console.log(`✗ ${m}`);
};
const find = (msgs, to, type) => msgs.find((m) => m.to === to && m.type === type);

try {
  const lobby = createLobby();
  const a = lobby.connect();
  const b = lobby.connect();
  const c = lobby.connect();
  if (a.id === b.id || !find(a.messages, a.id, 'welcome')) throw new Error('접속 시 고유 ID·welcome이 없습니다');

  // 1명: 대기만
  let m = lobby.joinQueue(a.id);
  if (!find(m, a.id, 'queued') || m.some((x) => x.type === 'matchFound')) throw new Error('혼자인데 방이 만들어졌습니다');
  if (lobby.joinQueue(a.id).length) throw new Error('이미 대기 중인데 다시 대기열에 들어갔습니다');
  // 2명: 같은 방, 먼저 온 사람 파랑
  m = lobby.joinQueue(b.id);
  const ma = find(m, a.id, 'matchFound');
  const mb = find(m, b.id, 'matchFound');
  if (!ma || !mb || ma.data.roomId !== mb.data.roomId) throw new Error('두 명이 같은 방에 들어가지 않았습니다');
  if (ma.data.team !== 'blue' || mb.data.team !== 'red' || ma.data.opponent.id !== b.id || mb.data.opponent.id !== a.id) throw new Error('팀·상대 정보가 다릅니다');
  // 3번째: 대기
  m = lobby.joinQueue(c.id);
  if (m.some((x) => x.type === 'matchFound')) throw new Error('세 번째 사람이 혼자 방에 들어갔습니다');
  // 방에 있는 사람은 대기열에 다시 못 들어감
  if (lobby.joinQueue(a.id).length) throw new Error('방에 있는데 대기열에 들어갔습니다');

  // 접속 종료: 게임 중이면 바로 닫지 않고 상대에게 '끊김' 알림 → 기다림 시간이 지나면 방 정리 (4-7)
  const t0 = Date.now();
  m = lobby.disconnect(a.id, t0);
  if (!find(m, b.id, 'opponentDisconnected')) throw new Error('상대가 끊겼는데 알림이 없습니다');
  if (lobby.expire(t0 + 1000).length) throw new Error('기다림 시간 전에 방이 닫혔습니다');
  m = lobby.expire(t0 + 31000);
  if (!find(m, b.id, 'opponentLeft')) throw new Error('기다림 시간이 지났는데 상대에게 알림이 없습니다');
  let snap = lobby.snapshot();
  if (snap.rooms.length || snap.players.find((p) => p.id === b.id).status !== 'idle' || snap.players.some((p) => p.id === a.id)) throw new Error('나간 뒤 방·플레이어 정리가 다릅니다');
  // b가 다시 대기 → 대기 중이던 c와 매칭
  m = lobby.joinQueue(b.id);
  const mc = find(m, c.id, 'matchFound');
  if (!mc || mc.data.team !== 'blue' || find(m, b.id, 'matchFound')?.data.team !== 'red') throw new Error('다시 대기한 사람이 기존 대기자와 매칭되지 않았습니다');

  // 방에서 나가기(leaveRoom): 상대에게 알림
  m = lobby.leaveRoom(c.id);
  if (!find(m, b.id, 'opponentLeft') || !find(m, c.id, 'left') || lobby.snapshot().rooms.length) throw new Error('방 나가기 처리가 다릅니다');

  // 대기 중 나가기·접속 종료: 대기열에서 빠진다
  const d = lobby.connect();
  lobby.joinQueue(d.id);
  m = lobby.leaveQueue(d.id);
  if (!find(m, d.id, 'left') || lobby.snapshot().queue.includes(d.id)) throw new Error('대기 취소가 되지 않았습니다');
  lobby.joinQueue(d.id);
  lobby.disconnect(d.id);
  if (lobby.snapshot().queue.includes(d.id)) throw new Error('대기 중 접속이 끊겼는데 대기열에 남았습니다');
  const e = lobby.connect();
  m = lobby.joinQueue(e.id);
  if (m.some((x) => x.type === 'matchFound')) throw new Error('나간 사람과 매칭되었습니다');

  console.log('✓ 로비 (고유 ID, 2명 같은 방·파랑/빨강, 3번째 대기, 접속 종료·방 나가기 시 상대 알림·방 정리, 대기 취소·대기 중 종료)');
} catch (err) {
  fail(`로비: ${err.message}`);
}

// 방 게임 (4-2): 입력은 보낸 사람 캐릭터만, 허용된 입력만, 전송 상태 크기
try {
  const players = [{ id: 'p1', name: 'Player 1', team: 'blue' }, { id: 'p2', name: 'Player 2', team: 'red' }];
  const game = createRoomGame({ roomId: 'room1', players, countdown: 0, rule: 'free' }); // 카운트다운·승리 조건 없이 (5-1·5-2 검사는 따로)
  const s0 = game.state();
  if (!s0.players.p1 || !s0.players.p2 || s0.players.p1.team !== 'blue' || s0.players.p2.team !== 'red') throw new Error('방 게임에 두 챔피언이 없습니다');
  if (Math.hypot(s0.players.p1.x - s0.map.spawns.blue.x, s0.players.p1.y - s0.map.spawns.blue.y) > 1e-6) throw new Error('파랑이 시작 지점에 있지 않습니다');
  if (Object.values(s0.players).some((p) => p.isDummy)) throw new Error('온라인 방에 허수아비가 있습니다');
  const start = game.startPayload('p2');
  // 시작 지점끼리는 시야 밖이라 상대(p1)는 공개 값(roster)으로만 온다 (전장의 안개)
  if (start.you.id !== 'p2' || start.you.team !== 'red' || !start.map || !start.state.players.p2 || start.state.players.p1 || !start.state.roster?.p1) throw new Error('게임 시작 정보가 다릅니다');

  // p1 이동 입력: p1만 움직인다. 입력 안의 playerId로 남을 조종할 수 없다
  const p1 = s0.players.p1;
  const p2 = s0.players.p2;
  if (!game.submit('p1', { type: 'move', x: p1.x + 300, y: p1.y - 300, playerId: 'p2' })) throw new Error('정상 이동 입력을 받지 않았습니다');
  for (let i = 0; i < 15; i++) game.step();
  const s1 = game.state();
  if (!(Math.hypot(s1.players.p1.x - p1.x, s1.players.p1.y - p1.y) > 50)) throw new Error('p1이 움직이지 않았습니다');
  if (Math.hypot(s1.players.p2.x - p2.x, s1.players.p2.y - p2.y) > 1e-6) throw new Error('p1의 입력으로 p2가 움직였습니다');

  // 받지 않는 입력
  const bad = [
    { type: 'move', x: 'a', y: 1 },
    { type: 'move', x: NaN, y: 1 },
    { type: 'cast', skill: 'Z', x: 1, y: 1 },
    { type: 'summoner', slot: 'D', x: 1, y: 1 },
    { type: 'teleport', x: 1, y: 1 },
    { type: 'buy', itemId: 1 },
    { type: 'useItem', slot: 6, itemId: 2003, x: 0, y: 0 },
    { type: 'useItem', slot: 0, itemId: 1, x: 0, y: 0 },
    { type: 'useItem', slot: 0, itemId: 2003, x: 'a', y: 0 },
    { type: 'buy', itemId: '1036' },
    { type: 'sell', slot: 6, itemId: 1036 },
    { type: 'sell', slot: 0 },
    { type: 'debug', action: 'setStat', stat: 'hp', value: 1 },
    null,
  ];
  for (const b of bad) if (game.submit('p1', b)) throw new Error(`받으면 안 되는 입력을 받았습니다: ${JSON.stringify(b)}`);
  if (game.submit('p9', { type: 'stop' })) throw new Error('방에 없는 사람의 입력을 받았습니다');
  // 개발용 서버에서는 개발자 입력을 받는다 (보낸 사람은 서버가 정함)
  if (!sanitizeInput('p1', { type: 'debug', action: 'restore' }, { allowDebug: true })) throw new Error('개발용 서버에서 개발자 입력을 받지 않았습니다');
  if (sanitizeInput('p1', { type: 'debug', action: 'restore', playerId: 'p2' }, { allowDebug: true }).playerId !== 'p1') throw new Error('개발자 입력의 보낸 사람을 바꿀 수 있습니다');

  // 상점: 카운트다운 중에도 살 수 있고, 되돌리기 기록·안 보이는 상대의 아이템은 보내지 않는다
  const shop = createRoomGame({ roomId: 'shop', players, countdown: 1 });
  if (!shop.submit('p1', { type: 'buy', itemId: 1036 })) throw new Error('서버가 구매 입력을 받지 않았습니다');
  shop.step();
  if (shop.state().players.p1.items[0] !== 1036) throw new Error('카운트다운 중 구매가 되지 않았습니다');
  const mine = shop.snapshotFor('p1').players.p1;
  if (!mine.canUndo || mine.shopUndo || mine.seenItems) throw new Error('상점 전송 값이 잘못됐습니다');
  if (shop.snapshotFor('p2').roster.p1.items[0] !== 0) throw new Error('안 보이는 상대의 아이템을 보냈습니다');
  shop.submit('p1', { type: 'undo' });
  shop.step();
  if (shop.state().players.p1.items[0] !== 0) throw new Error('되돌리기가 되지 않았습니다');

  // 아이템 사용: 산 물약을 쓰면 회복 중이고, 내부 값(버프·대기시간)은 보내지 않는다
  shop.submit('p1', { type: 'buy', itemId: 2003 });
  for (let i = 0; i < 40; i++) shop.step(); // 카운트다운이 끝날 때까지
  if (!shop.submit('p1', { type: 'useItem', slot: 0, itemId: 2003, x: 100, y: 100 })) throw new Error('서버가 아이템 사용 입력을 받지 않았습니다');
  shop.step();
  if (!shop.state().players.p1.buffs.potion || shop.state().players.p1.items[0] !== 0) throw new Error('물약이 쓰이지 않았습니다');
  const sent = shop.snapshotFor('p1').players.p1;
  if (sent.buffs || sent.timers || sent.derived) throw new Error('아이템 내부 값을 보냈습니다');

  // 전송 상태: 맵·내부 값 없음, 크기 기준 이하 (미니언이 많을 때)
  const g2 = createRoomGame({ roomId: 'room2', players, countdown: 0, rule: 'free' });
  for (const id in g2.state().players) Object.assign(g2.state().players[id], { items: [3078, 3153, 6672, 3124, 3302, 1083], itemStacks: { 1083: 50 },
    itemState: { spellblade: { ready: 1000, cooldown: 0 }, 3153: { count: 1, remaining: 1000 }, 6672: { count: 1, remaining: 1000 }, 3124: { count: 4, hits: 1, remaining: 1000 }, 3302: { light: 3, lightTime: 1000, dark: 3, darkTime: 1000, next: 'light', resist: 18, pen: 0.3 } },
    timers: { lifeline: 9000, use3157: 9000 }, buffs: { champCombat: { remaining: 9000, elapsed: 1 }, empowered: { remaining: 9000, value: 0.2, manaCost: 1, cooldownRate: 0.3 } }, energy: 40 }); // 아이템과 효과가 가득할 때의 크기
  let maxBytes = 0;
  let maxMinions = 0;
  for (let i = 0; i < 30 * 60 * 3; i++) {
    g2.step();
    if (i % 30 === 0) {
      const snap = g2.snapshot();
      const n = JSON.stringify(snap).length;
      if (n > maxBytes) {
        maxBytes = n;
        maxMinions = Object.keys(snap.minions).length;
      }
    }
  }
  const snap = g2.snapshot();
  if (snap.map || snap.recentHits || snap.waves.queue) throw new Error('전송 상태에 서버 내부 값이 들어 있습니다');
  const someMinion = Object.values(snap.minions)[0];
  if (someMinion && !(someMinion.upgrade >= 1)) throw new Error('미니언 전송 값에 업그레이드 횟수가 없습니다');
  if (maxBytes > 10000) throw new Error(`전송 상태가 너무 큽니다 (${maxBytes}B, 미니언 ${maxMinions})`);
  console.log(`✓ 방 게임 (두 챔피언 시작 지점, 보낸 사람 캐릭터만 이동, 잘못된 입력·다른 방 무시, 개발용 서버만 개발자 입력, 전송 상태 최대 ${(maxBytes / 1024).toFixed(1)}KB·미니언 ${maxMinions})`);
} catch (err) {
  fail(`방 게임: ${err.message}`);
}

// 전투 동기화 (4-4): 입력만으로 서버 판정대로 전투가 진행된다
try {
  const players = [{ id: 'p1', name: 'Player 1', team: 'blue' }, { id: 'p2', name: 'Player 2', team: 'red' }];
  const game = createRoomGame({ roomId: 'room3', players, countdown: 0, rule: 'free' });
  // 두 챔피언을 라인 가운데 근처에 붙여 둔다 (검사 준비: 서버 상태를 직접 옮김)
  const st = game.state();
  const mid = { x: st.map.width / 2, y: st.map.height / 2 };
  const dir = { x: st.map.lane.dirX, y: st.map.lane.dirY };
  st.players.p1 = { ...st.players.p1, x: mid.x - dir.x * 250, y: mid.y - dir.y * 250 };
  st.players.p2 = { ...st.players.p2, x: mid.x + dir.x * 250, y: mid.y + dir.y * 250 };
  const events = [];
  const run = (n) => {
    for (let i = 0; i < n; i++) {
      game.step();
      events.push(...game.state().events.map((e) => ({ ...e, tick: game.state().tick })));
    }
  };
  // p1이 스킬 포인트로 Q를 찍고(levelSkill, 3-5) Q가 p2에 맞는다
  if (game.state().players.p1.skills.Q.level !== 0 || game.state().players.p1.skillPoints !== 1) throw new Error('온라인 시작 시 스킬 0레벨·포인트 1이 아닙니다');
  if (!game.submit('p1', { type: 'levelSkill', skill: 'Q' })) throw new Error('서버가 스킬 찍기 입력을 받지 않았습니다');
  if (game.submit('p1', { type: 'levelSkill', skill: 'Z' })) throw new Error('없는 스킬 찍기 입력을 받았습니다');
  run(1);
  if (game.state().players.p1.skills.Q.level !== 1) throw new Error('서버에서 Q가 찍히지 않았습니다');
  const hp0 = game.state().players.p2.hp;
  game.submit('p1', { type: 'cast', skill: 'Q', x: game.state().players.p2.x, y: game.state().players.p2.y });
  run(30);
  const qHit = events.find((e) => e.type === 'damage' && e.sourceId === 'p1' && e.targetId === 'p2' && e.skill === 'Q');
  if (!qHit || !(game.state().players.p2.hp < hp0)) throw new Error('p1의 Q가 p2에 맞지 않았습니다');
  // p1 평타로 처치 → 사망·처치 보상
  const gold0 = game.state().players.p1.gold;
  game.state().players.p2 = { ...game.state().players.p2, hp: 30 };
  game.submit('p1', { type: 'attack', targetId: 'p2' });
  run(60);
  const kill = events.find((e) => e.type === 'championKill' && e.victimId === 'p2');
  if (!kill || kill.killerId !== 'p1' || !game.state().players.p2.dead) throw new Error('평타 처치가 서버에서 처리되지 않았습니다');
  if (!(game.state().players.p1.gold - gold0 >= 300)) throw new Error('처치 골드가 들어오지 않았습니다');
  // 죽은 p2의 입력은 무시된다
  const deadPos = { x: game.state().players.p2.x, y: game.state().players.p2.y };
  game.submit('p2', { type: 'move', x: deadPos.x + 300, y: deadPos.y });
  game.submit('p2', { type: 'summoner', slot: 'F', x: deadPos.x + 300, y: deadPos.y });
  run(10);
  if (game.state().players.p2.x !== deadPos.x || game.state().players.p2.y !== deadPos.y) throw new Error('죽은 플레이어의 입력이 처리되었습니다');
  // 부활: 빨강 시작 지점
  run(30 * 8);
  const p2 = game.state().players.p2;
  if (p2.dead || Math.hypot(p2.x - st.map.spawns.red.x, p2.y - st.map.spawns.red.y) > 1 || !events.some((e) => e.type === 'respawn' && e.targetId === 'p2')) throw new Error('p2가 빨강 시작 지점에서 부활하지 않았습니다');
  // 귀환 (3-6): p2가 B로 8초 뒤 빨강 시작 지점, 전송 상태에 귀환 진행이 실린다
  game.state().players.p2 = { ...game.state().players.p2, x: mid.x + dir.x * 1500, y: mid.y + dir.y * 1500, target: null };
  if (!game.submit('p2', { type: 'recall' })) throw new Error('서버가 귀환 입력을 받지 않았습니다');
  run(30 * 4);
  if (!(game.snapshot().players.p2.recall?.remaining > 0)) throw new Error('전송 상태에 귀환 진행이 없습니다');
  run(30 * 4.5 + 2);
  const p2r = game.state().players.p2;
  if (p2r.recall || Math.hypot(p2r.x - st.map.spawns.red.x, p2r.y - st.map.spawns.red.y) > 1 || !events.some((e) => e.type === 'recallDone' && e.targetId === 'p2')) throw new Error('온라인 귀환으로 빨강 시작 지점에 가지 않았습니다');
  // 포탑: p1이 빨강 포탑 사거리 안에 들어가면 맞는다
  const t = game.state().turrets['turret-red'];
  game.state().players.p1 = { ...game.state().players.p1, x: t.x - dir.x * 500, y: t.y - dir.y * 500, target: null, attackTargetId: null };
  run(30 * 2);
  if (!events.some((e) => e.type === 'damage' && e.sourceId === 'turret-red' && e.targetId === 'p1')) throw new Error('포탑이 사거리 안의 p1을 공격하지 않았습니다');
  // 전송 상태에 이벤트가 그대로 실린다 (두 플레이어가 같은 걸 받는다)
  if (JSON.stringify(game.snapshot().events) !== JSON.stringify(game.state().events)) throw new Error('전송 상태의 이벤트가 서버 이벤트와 다릅니다');
  console.log('✓ 전투 동기화 (서버 판정: Q 적중, 평타 처치·보상, 죽은 플레이어 입력 무시, 시작 지점 부활, 귀환, 포탑 공격, 이벤트 그대로 전송)');
} catch (err) {
  fail(`전투 동기화: ${err.message}`);
}

// 인위적 지연 (4-5): 정한 만큼 늦게, 흔들려도 순서는 그대로
try {
  const lag = createLagLine();
  // 지연 없음: 바로 실행
  let ran = false;
  lag.inbound(() => (ran = true));
  if (!ran) throw new Error('지연이 0인데 바로 실행되지 않았습니다');
  lag.set({ ms: 80, jitter: 40 });
  if (lag.get().ms !== 80 || lag.get().jitter !== 40) throw new Error('지연 설정이 반영되지 않았습니다');
  const start = Date.now();
  const order = [];
  const times = [];
  for (let i = 0; i < 20; i++) lag.outbound(() => { order.push(i); times.push(Date.now() - start); });
  await new Promise((r) => setTimeout(r, 250));
  if (order.length !== 20 || order.some((v, i) => v !== i)) throw new Error(`순서가 바뀌었습니다: ${order.join(',')}`);
  if (Math.min(...times) < 80 / 2 - 40 / 2 - 2) throw new Error(`너무 일찍 보냈습니다 (${Math.min(...times)}ms)`);
  if (Math.max(...times) > 80 / 2 + 40 / 2 + 60) throw new Error(`너무 늦게 보냈습니다 (${Math.max(...times)}ms)`);
  lag.set({ ms: -5, jitter: 99999 });
  if (lag.get().ms !== 0 || lag.get().jitter !== 500) throw new Error('지연 값 범위 제한이 다릅니다');
  console.log(`✓ 인위적 지연 (지연 0이면 즉시, 왕복 80ms ±20ms → 한쪽 ${Math.min(...times)}~${Math.max(...times)}ms, 순서 유지, 값 범위 제한)`);
} catch (err) {
  fail(`인위적 지연: ${err.message}`);
}

// 방 목록 (4-6): 만들기·목록·비밀번호·들어가기·닫기, 게임 중인 방도 목록에 (회색 표시용)
try {
  const lobby = createLobby();
  const A = lobby.connect().id;
  const B = lobby.connect().id;
  const C = lobby.connect().id;
  const lastList = (msgs, to) => msgs.filter((x) => x.to === to && x.type === 'roomList').pop()?.data.rooms;
  // A가 비밀번호 방을 만든다 → C의 목록에 보이고 비밀번호는 없다
  let m = lobby.createRoom(A, { name: '  철수의 방  ', password: 'pw12' });
  const created = find(m, A, 'roomCreated');
  if (!created || created.data.room.name !== '철수의 방' || !created.data.room.locked) throw new Error('방 만들기 결과가 다릅니다');
  const roomId = created.data.room.id;
  let listC = lastList(m, C);
  if (!listC || listC.length !== 1 || listC[0].status !== 'open' || listC[0].count !== 1 || listC[0].host !== 'Player 1') throw new Error('다른 사람 목록에 대기 중인 방이 없습니다');
  if (JSON.stringify(m).includes('pw12')) throw new Error('목록·메시지에 비밀번호가 들어 있습니다');
  if (JSON.stringify(lobby.snapshot()).includes('pw12')) throw new Error('확인용 상태에 비밀번호가 들어 있습니다');
  // 방장은 대기열·다른 방 불가
  if (lobby.joinQueue(A).length) throw new Error('방장이 빠른 대전 대기열에 들어갔습니다');
  if (!find(lobby.createRoom(A, { name: 'x' }), A, 'createFailed')) throw new Error('방장이 방을 하나 더 만들었습니다');
  // 틀린 비밀번호·없는 방
  if (find(lobby.joinRoom(B, { roomId, password: 'nope' }), B, 'joinFailed')?.data.reason !== 'wrongPassword') throw new Error('틀린 비밀번호로 들어갔습니다');
  if (find(lobby.joinRoom(B, { roomId: 'room999' }), B, 'joinFailed')?.data.reason !== 'notFound') throw new Error('없는 방 처리 오류');
  // 맞는 비밀번호 → 게임 시작, 방장 파랑·들어온 사람 빨강, 목록에서는 게임 중
  m = lobby.joinRoom(B, { roomId, password: 'pw12' });
  const fa = find(m, A, 'matchFound');
  const fb = find(m, B, 'matchFound');
  if (!fa || !fb || fa.data.team !== 'blue' || fb.data.team !== 'red' || fa.data.roomId !== roomId) throw new Error('들어간 뒤 게임 시작 정보가 다릅니다');
  listC = lastList(m, C);
  if (!listC || listC[0].status !== 'playing' || listC[0].count !== 2) throw new Error('게임 중인 방이 목록에 게임 중으로 보이지 않습니다');
  if (lastList(m, A)) throw new Error('게임 중인 사람에게도 목록을 보냈습니다');
  if (lobby.roomOf(A) !== roomId || lobby.roomOf(B) !== roomId) throw new Error('게임 중인 방 연결이 다릅니다');
  // 꽉 찬 방에는 못 들어감
  if (find(lobby.joinRoom(C, { roomId, password: 'pw12' }), C, 'joinFailed')?.data.reason !== 'playing') throw new Error('게임 중인 방에 들어갔습니다');
  // 게임 중 나가기 → 상대 알림, 목록에서 사라짐
  m = lobby.leaveRoom(B);
  if (!find(m, A, 'opponentLeft') || lastList(m, C).length !== 0) throw new Error('게임 중 나가기 후 정리가 다릅니다');
  // 공개 방: 비밀번호 없이 들어감
  const D = lobby.connect().id;
  m = lobby.createRoom(C, { name: '' });
  const open2 = find(m, C, 'roomCreated').data.room;
  if (open2.locked || open2.name !== 'Player 3의 방') throw new Error('공개 방·기본 이름이 다릅니다');
  // 방장이 방을 닫으면 목록에서 사라짐
  m = lobby.closeRoom(C);
  if (!find(m, C, 'left') || lastList(m, D).length !== 0) throw new Error('방 닫기 후 목록에서 사라지지 않았습니다');
  // 대기 중인 방장이 접속을 끊으면 방이 없어진다
  m = lobby.createRoom(D, { name: '긴 이름'.repeat(10) });
  if (find(m, D, 'roomCreated').data.room.name.length > 20) throw new Error('방 이름이 20자를 넘습니다');
  m = lobby.disconnect(D);
  if (lastList(m, C).length !== 0 || lobby.snapshot().rooms.length) throw new Error('방장이 끊겼는데 방이 남았습니다');
  // 빠른 대전으로 만든 방도 목록에 게임 중으로 보인다
  lobby.joinQueue(B);
  m = lobby.joinQueue(C);
  if (lastList(m, A)?.[0]?.kind !== 'quick' || lastList(m, A)[0].status !== 'playing') throw new Error('빠른 대전 방이 목록에 보이지 않습니다');
  console.log('✓ 방 목록 (만들기·목록 자동 갱신, 비밀번호 숨김·틀리면 거절, 방장 파랑·들어온 사람 빨강, 게임 중인 방은 목록에 게임 중, 꽉 찬 방 거절, 닫기·방장 끊김 시 사라짐, 이름 20자, 빠른 대전 방도 표시)');
} catch (err) {
  fail(`방 목록: ${err.message}`);
}

// 재접속 (4-7): 열쇠로 같은 자리, 기다림 시간, 남의 열쇠·접속 중인 열쇠 거절, 게임 중이 아니면 바로 정리
try {
  let n = 0;
  const lobby = createLobby({ graceMs: 5000, makeToken: () => `tok${++n}` });
  const a = lobby.connect();
  const b = lobby.connect();
  const tokA = find(a.messages, a.id, 'welcome').data.token;
  if (!tokA || tokA === find(b.messages, b.id, 'welcome').data.token) throw new Error('접속마다 다른 열쇠를 주지 않았습니다');
  if (JSON.stringify(lobby.snapshot()).includes(tokA)) throw new Error('확인용 상태에 열쇠가 들어 있습니다');
  lobby.joinQueue(a.id);
  lobby.joinQueue(b.id);
  const roomId = lobby.roomOf(a.id);
  // 접속 중인 플레이어의 열쇠로는 못 들어간다 (탭 복제 등)
  if (lobby.resume(tokA)) throw new Error('접속 중인 플레이어의 열쇠로 들어갔습니다');
  // 끊김 → 상대 알림, 방 유지
  let m = lobby.disconnect(a.id, 1000);
  if (find(m, b.id, 'opponentDisconnected')?.data.graceSeconds !== 5) throw new Error('끊김 알림·기다림 시간이 다릅니다');
  if (lobby.roomOf(a.id) !== roomId || !lobby.isOffline(a.id)) throw new Error('끊긴 동안 방이 유지되지 않았습니다');
  if (lobby.expire(1000 + 4900).length) throw new Error('기다림 시간 전에 정리되었습니다');
  // 틀린 열쇠 → null, 맞는 열쇠 → 같은 ID·방, 상대에게 재접속 알림
  if (lobby.resume('nope') || lobby.resume(undefined)) throw new Error('틀린 열쇠로 들어갔습니다');
  const r = lobby.resume(tokA);
  if (!r || r.id !== a.id || r.roomId !== roomId || !find(r.messages, a.id, 'welcome')?.data.resumed || !find(r.messages, b.id, 'opponentReconnected')) throw new Error('열쇠로 같은 자리에 돌아오지 않았습니다');
  if (lobby.isOffline(a.id) || lobby.expire(1000 + 99999).length) throw new Error('돌아온 뒤에도 끊긴 상태로 남았습니다');
  // 다시 끊기고 기다림 시간이 지나면 방 정리, 열쇠도 무효
  lobby.disconnect(a.id, 10000);
  m = lobby.expire(10000 + 5000);
  if (!find(m, b.id, 'opponentLeft') || lobby.roomOf(b.id) || lobby.resume(tokA)) throw new Error('기다림 시간이 지난 뒤 정리가 다릅니다');
  // 둘 다 끊긴 채 시간이 지나도 남는 것 없음
  const c = lobby.connect();
  const d = lobby.connect();
  lobby.createRoom(c.id, { name: 'x' });
  lobby.joinRoom(d.id, { roomId: lobby.snapshot().rooms.find((x) => x.status === 'open').id });
  lobby.disconnect(c.id, 20000);
  lobby.disconnect(d.id, 20001);
  lobby.expire(30000);
  const snap = lobby.snapshot();
  if (snap.rooms.length || snap.players.some((p) => p.id === c.id || p.id === d.id)) throw new Error('둘 다 끊긴 방이 남았습니다');
  // 게임 중이 아니면 바로 정리 (대기열·방장)
  const e = lobby.connect();
  const tokE = find(e.messages, e.id, 'welcome').data.token;
  lobby.joinQueue(e.id);
  lobby.disconnect(e.id, 40000);
  if (lobby.snapshot().queue.includes(e.id) || lobby.resume(tokE)) throw new Error('대기 중 끊긴 사람이 남았습니다');
  const f = lobby.connect();
  lobby.createRoom(f.id, { name: 'y' });
  lobby.disconnect(f.id, 40000);
  if (lobby.snapshot().rooms.length) throw new Error('방장이 끊겼는데 대기 중인 방이 남았습니다');
  console.log('✓ 재접속 (접속마다 열쇠·상태에 안 보임, 게임 중 끊기면 방 유지·상대 알림, 열쇠로 같은 ID·방, 틀린·접속 중 열쇠 거절, 기다림 시간 뒤 정리·열쇠 무효, 둘 다 끊김, 대기열·방장은 바로 정리)');
} catch (err) {
  fail(`재접속: ${err.message}`);
}

// 닉네임 (5-1): 다듬기, 비면 임시 이름, 메뉴에서만 바뀜, 방 목록·matchFound에 반영
try {
  const cases = [
    ['  레인저  장인 ', '레인저 장인'],
    ['abc<script>', 'abcscript'],
    ['a\nb\tc', 'abc'], // 제어 문자(줄바꿈·탭)는 지운다
    ['가나다라마바사아자차카타파하', '가나다라마바사아자차카타'],
    ['   ', ''],
    [123, ''],
    ['😀😀', ''],
    ['Faker_1-2', 'Faker_1-2'],
  ];
  for (const [input, expect] of cases) {
    if (cleanName(input) !== expect) throw new Error(`닉네임 다듬기 ${JSON.stringify(input)} → ${JSON.stringify(cleanName(input))} (예상 ${JSON.stringify(expect)})`);
  }
  if (cleanName('가'.repeat(30)).length !== NAME_MAX) throw new Error(`닉네임이 ${NAME_MAX}자로 잘리지 않았습니다`);
  const lobby = createLobby();
  const a = lobby.connect('  해적 선장 ');
  const b = lobby.connect('');
  const welcomeA = a.messages.find((m) => m.type === 'welcome').data;
  const welcomeB = b.messages.find((m) => m.type === 'welcome').data;
  if (welcomeA.name !== '해적 선장' || welcomeB.name !== welcomeB.defaultName || !/^Player \d+$/.test(welcomeB.name)) throw new Error(`접속 닉네임이 다릅니다 (${welcomeA.name}, ${welcomeB.name})`);
  // 메뉴에서 바꾸기, 비우면 임시 이름
  let r = lobby.setName(b.id, '미드 장인');
  if (r[0]?.type !== 'nameSet' || r[0].data.name !== '미드 장인') throw new Error('메뉴에서 닉네임이 바뀌지 않았습니다');
  r = lobby.setName(b.id, '  ');
  if (r[0].data.name !== welcomeB.defaultName) throw new Error('닉네임을 비우면 임시 이름이 되어야 합니다');
  lobby.setName(b.id, '미드 장인');
  // 방 목록에 방장 닉네임
  lobby.createRoom(a.id, {});
  const list = lobby.listRooms(b.id)[0].data.rooms;
  if (list[0]?.host !== '해적 선장' || list[0]?.name !== '해적 선장의 방') throw new Error(`방 목록에 방장 닉네임이 없습니다 (${list[0]?.host}, ${list[0]?.name})`);
  // 방장(대기 중)일 때는 바뀌지 않는다
  r = lobby.setName(a.id, '다른 이름');
  if (r[0].data.name !== '해적 선장') throw new Error('방장 대기 중에 닉네임이 바뀌었습니다');
  // 들어가면 matchFound에 서로의 닉네임
  const roomId = list[0].id;
  const out = lobby.joinRoom(b.id, { roomId });
  const mfA = out.find((m) => m.to === a.id && m.type === 'matchFound')?.data;
  if (mfA?.you.name !== '해적 선장' || mfA?.opponent.name !== '미드 장인') throw new Error('matchFound에 닉네임이 들어가지 않았습니다');
  // 게임 중에도 바뀌지 않는다
  r = lobby.setName(b.id, '바꿈');
  if (r[0].data.name !== '미드 장인') throw new Error('게임 중에 닉네임이 바뀌었습니다');
  console.log(`✓ 닉네임 (다듬기: 공백·허용 문자·${NAME_MAX}자, 비면 임시 이름, 메뉴에서만 바뀜, 방 목록·matchFound에 반영)`);
} catch (err) {
  fail(`닉네임: ${err.message}`);
}

// 시작 카운트다운 (5-1): 게임이 멈춰 있고 스킬 찍기만, 끝나면 정상 진행
try {
  const players = [{ id: 'p1', name: '해적 선장', team: 'blue' }, { id: 'p2', name: '미드 장인', team: 'red' }];
  const game = createRoomGame({ roomId: 'roomC', players });
  const start = game.startPayload('p1');
  if (!(start.countdown === START_COUNTDOWN && start.state.countdown === START_COUNTDOWN)) throw new Error('시작 정보에 카운트다운이 없습니다');
  if (start.state.players.p1.name !== '해적 선장') throw new Error('게임 상태에 닉네임이 없습니다');
  const p0 = { ...game.state().players.p1 };
  game.submit('p1', { type: 'move', x: p0.x + 500, y: p0.y });
  game.submit('p1', { type: 'levelSkill', skill: 'Q' });
  game.submit('p2', { type: 'recall' });
  const times = [];
  const ticks = Math.round(START_COUNTDOWN * 30);
  for (let i = 0; i < ticks - 1; i++) {
    game.step();
    times.push(game.snapshot().time);
  }
  const st = game.state();
  if (st.time !== 0 || st.tick !== 0) throw new Error(`카운트다운 중에 게임 시간이 흘렀습니다 (${st.time})`);
  if (st.players.p1.x !== p0.x || st.players.p1.target) throw new Error('카운트다운 중에 이동했습니다');
  if (st.players.p2.recall) throw new Error('카운트다운 중에 귀환이 시작되었습니다');
  if (st.players.p1.skills.Q.level !== 1 || st.players.p1.skillPoints !== 0) throw new Error('카운트다운 중에 스킬을 찍지 못했습니다');
  if (!times.every((t, i) => t < 0 && (i === 0 || t > times[i - 1]))) throw new Error('카운트다운 중 전송 시각이 0을 향해 늘어나지 않습니다');
  const snapMid = game.snapshot();
  if (!(snapMid.countdown > 0 && snapMid.countdown < 0.1)) throw new Error(`전송 상태의 남은 카운트다운이 다릅니다 (${snapMid.countdown})`);
  // 카운트다운 중 재접속하면 남은 시간부터
  if (Math.abs(game.startPayload('p2').countdown - snapMid.countdown) > 1e-9) throw new Error('재접속 시작 정보의 카운트다운이 남은 시간이 아닙니다');
  game.step(); // 마지막 카운트다운 틱
  if (game.countdown() !== 0 || 'countdown' in game.snapshot()) throw new Error('카운트다운이 끝나지 않았습니다');
  game.submit('p1', { type: 'move', x: p0.x + 500, y: p0.y });
  for (let i = 0; i < 10; i++) game.step();
  if (!(game.state().players.p1.x !== p0.x) || !(game.state().time > 0)) throw new Error('카운트다운이 끝난 뒤 움직이지 않았습니다');
  console.log(`✓ 시작 카운트다운 (${START_COUNTDOWN}초 동안 게임 시간·이동·귀환 멈춤, 스킬 찍기는 됨, 전송 시각 −남은 시간, 재접속 시 남은 시간부터, 끝나면 정상 진행)`);
} catch (err) {
  fail(`시작 카운트다운: ${err.message}`);
}

// 승리 조건 (5-2): 방장이 고른 조건, 잘못된 값·빠른 대전은 롤 1대1, 온라인에서 경기가 끝나면 두 사람에게 같은 결과
try {
  const lobby = createLobby();
  const a = lobby.connect('A');
  const b = lobby.connect('B');
  const c = lobby.connect('C');
  const d = lobby.connect('D');
  lobby.createRoom(a.id, { rule: 'free' });
  lobby.createRoom(b.id, { rule: 'hack' });
  const list = lobby.listRooms(c.id)[0].data.rooms;
  const ra = list.find((r) => r.host === 'A');
  const rb = list.find((r) => r.host === 'B');
  if (ra?.rule !== 'free' || rb?.rule !== 'classic') throw new Error(`방 승리 조건이 다릅니다 (${ra?.rule}, ${rb?.rule})`);
  const mf = lobby.joinRoom(c.id, { roomId: ra.id }).find((m) => m.to === c.id && m.type === 'matchFound');
  if (mf?.data.rule !== 'free') throw new Error('matchFound에 승리 조건이 없습니다');
  lobby.leaveRoom(c.id);
  lobby.closeRoom(b.id);
  lobby.joinQueue(c.id);
  const q = lobby.joinQueue(d.id).find((m) => m.type === 'matchFound');
  if (q?.data.rule !== 'classic') throw new Error('빠른 대전이 롤 1대1이 아닙니다');

  // 온라인: CS 100에 도달하면 경기가 끝나고 두 사람이 같은 결과를 받는다
  const players = [{ id: 'p1', name: 'A', team: 'blue' }, { id: 'p2', name: 'B', team: 'red' }];
  const game = createRoomGame({ roomId: 'roomM', players, countdown: 0, rule: 'classic' });
  if (game.snapshot().match?.rule !== 'classic') throw new Error('전송 상태에 승리 조건이 없습니다');
  game.state().players.p2 = { ...game.state().players.p2, cs: 100 };
  game.step();
  const end = game.snapshot().match.ended;
  if (end?.winner !== 'red' || end.reason !== 'cs' || game.ended()?.winner !== 'red') throw new Error(`온라인 CS 승리가 아닙니다 (${JSON.stringify(end)})`);
  if (!game.snapshot().events.some((e) => e.type === 'matchEnd')) throw new Error('전송 상태에 matchEnd 이벤트가 없습니다');
  const t = game.state().time;
  game.submit('p1', { type: 'move', x: 0, y: 0 });
  game.step();
  if (game.state().time !== t) throw new Error('온라인 경기가 끝난 뒤에도 진행되었습니다');
  console.log('✓ 승리 조건 방 설정 (방장 선택·잘못된 값은 롤 1대1, matchFound·방 목록에 표시, 빠른 대전 롤 1대1, 온라인 경기 종료·전송·멈춤)');
} catch (err) {
  fail(`승리 조건 방 설정: ${err.message}`);
}

// 경기 종료·재대결 (5-3): 항복 입력, 나감·끊김 패배(forfeit), 재대결 투표
try {
  const players = [{ id: 'p1', name: 'A', team: 'blue' }, { id: 'p2', name: 'B', team: 'red' }];
  // 항복: 카운트다운 중에는 무시, 끝난 뒤 받으면 상대 승리 (자유 대전에서도)
  let game = createRoomGame({ roomId: 'roomS', players, rule: 'free' });
  if (!game.submit('p1', { type: 'surrender' })) throw new Error('서버가 항복 입력을 받지 않았습니다');
  game.step();
  if (game.ended()) throw new Error('카운트다운 중 항복이 처리되었습니다');
  while (game.countdown() > 0) game.step();
  game.submit('p1', { type: 'surrender' });
  game.step();
  if (game.ended()?.winner !== 'red' || game.ended().reason !== 'surrender') throw new Error(`항복이 상대 승리가 아닙니다 (${JSON.stringify(game.ended())})`);
  // 나감: 끝나지 않은 경기는 나간 사람 패배, 전송 상태에 matchEnd
  game = createRoomGame({ roomId: 'roomL', players, countdown: 0, rule: 'classic' });
  game.step();
  if (!game.forfeit('p2', 'left') || game.ended()?.winner !== 'blue' || game.ended().reason !== 'left') throw new Error('나간 사람 패배 처리가 되지 않았습니다');
  if (!game.snapshot().events.some((e) => e.type === 'matchEnd')) throw new Error('나감 처리 뒤 전송 상태에 matchEnd가 없습니다');
  if (game.forfeit('p1', 'left') || game.ended().winner !== 'blue') throw new Error('이미 끝난 경기의 결과가 바뀌었습니다');
  // 카운트다운 중에 나가도 패배
  game = createRoomGame({ roomId: 'roomL2', players, rule: 'classic' });
  game.forfeit('p1', 'left');
  if (game.ended()?.winner !== 'red' || game.countdown() !== 0) throw new Error('카운트다운 중 나감이 패배 처리되지 않았습니다');

  // 재대결 투표 (lobby)
  const lobby = createLobby();
  const a = lobby.connect('A');
  const b = lobby.connect('B');
  lobby.joinQueue(a.id);
  lobby.joinQueue(b.id);
  let out = lobby.rematch(a.id);
  if (!out.some((m) => m.to === a.id && m.type === 'rematchWaiting') || !out.some((m) => m.to === b.id && m.type === 'rematchRequested')) throw new Error('한 명만 재대결을 눌렀을 때 대기·요청 알림이 없습니다');
  out = lobby.cancelRematch(a.id);
  if (!out.some((m) => m.to === b.id && m.type === 'rematchCanceled')) throw new Error('재대결 취소 알림이 없습니다');
  out = lobby.rematch(b.id);
  if (out.some((m) => m.type === 'rematchStart')) throw new Error('취소한 표가 남아 있습니다');
  out = lobby.rematch(a.id);
  const starts = out.filter((m) => m.type === 'rematchStart');
  if (starts.length !== 2) throw new Error('둘 다 재대결을 눌렀는데 시작되지 않았습니다');
  // 시작하면 표가 비워진다 (다음 경기 뒤 다시 투표)
  out = lobby.rematch(a.id);
  if (out.some((m) => m.type === 'rematchStart')) throw new Error('재대결 시작 뒤 표가 남아 있습니다');
  // 상대가 나가면 재대결할 수 없다
  lobby.leaveRoom(b.id);
  if (lobby.rematch(a.id).length) throw new Error('상대가 나간 뒤에도 재대결 요청이 처리되었습니다');
  console.log('✓ 경기 종료·재대결 (항복: 카운트다운 중 무시·자유 대전도 상대 승리, 나감·끊김 = 나간 사람 패배(카운트다운 중 포함), 재대결 투표: 대기·요청·취소·둘 다면 시작·표 초기화·상대가 나가면 불가)');
} catch (err) {
  fail(`경기 종료·재대결: ${err.message}`);
}

// 전장의 안개 (서버): 플레이어마다 자기 시야로 거른 상태, 시야 전체 보기(개발용 서버만)
try {
  const players = [{ id: 'p1', name: 'A', team: 'blue' }, { id: 'p2', name: 'B', team: 'red' }];
  const game = createRoomGame({ roomId: 'roomF', players, countdown: 0, rule: 'free' });
  game.step();
  // 시작 지점끼리는 멀다 → 서로 안 보임 (공개 값만)
  let s1 = game.snapshotFor('p1');
  if (s1.players.p2 || !s1.players.p1 || s1.roster?.p2?.name !== 'B' || s1.roster.p2.x !== undefined) throw new Error('시야 밖 상대의 위치가 전송되었습니다');
  if (!s1.turrets['turret-red']) throw new Error('포탑이 전송 상태에 없습니다 (항상 보여야 함)');
  // 가까이 오면 보이고, 상대 골드는 없다
  const st = game.state();
  st.players.p2 = { ...st.players.p2, x: st.players.p1.x + 300, y: st.players.p1.y };
  s1 = game.snapshotFor('p1');
  if (!s1.players.p2 || 'gold' in s1.players.p2 || !('gold' in s1.players.p1)) throw new Error('시야 안 상대 전송이 다릅니다');
  // 시야 전체 보기: 개발용 서버에서만
  st.players.p2 = { ...st.players.p2, x: st.map.spawns.red.x, y: st.map.spawns.red.y };
  if (game.setSeeAll('p1', true)) throw new Error('개발용 서버가 아닌데 시야 전체 보기가 켜졌습니다');
  const dev = createRoomGame({ roomId: 'roomF2', players, countdown: 0, rule: 'free', allowDebug: true });
  dev.step();
  if (dev.snapshotFor('p1').players.p2) throw new Error('검사 준비: 시작부터 상대가 보입니다');
  dev.setSeeAll('p1', true);
  if (!dev.snapshotFor('p1').players.p2 || dev.snapshotFor('p2').players.p1) throw new Error('시야 전체 보기가 그 플레이어에게만 적용되지 않았습니다');
  console.log('✓ 전장의 안개 서버 (플레이어별 시야 전송, 시야 밖 상대는 공개 값만, 포탑 항상, 상대 골드 제외, 시야 전체 보기는 개발용 서버·본인만)');
} catch (err) {
  fail(`전장의 안개 서버: ${err.message}`);
}

// 서버 안정성: 한 방의 오류는 그 방만, 끝난 경기는 진행·전송 멈춤, 끝난 지 오래된 방 찾기, 서버가 방 닫기
try {
  const players = [{ id: 'p1', name: 'A', team: 'blue' }, { id: 'p2', name: 'B', team: 'red' }];
  const ok = createRoomGame({ roomId: 'ok', players, countdown: 0, rule: 'free' });
  const bad = createRoomGame({ roomId: 'bad', players: [{ id: 'p3', name: 'C', team: 'blue' }, { id: 'p4', name: 'D', team: 'red' }], countdown: 0, rule: 'free' });
  bad.step = () => {
    throw new Error('일부러 낸 오류');
  };
  const games = new Map([['bad', bad], ['ok', ok]]); // 오류 나는 방이 먼저
  const sent = [];
  const errors = [];
  tickGames(games, { emit: (pid, type) => sent.push(`${pid}:${type}`), onError: (roomId) => errors.push(roomId), now: 1000 });
  if (errors.join() !== 'bad') throw new Error(`오류 난 방 알림이 다릅니다 (${errors})`);
  if (ok.state().tick !== 1 || !sent.includes('p1:state') || !sent.includes('p2:state')) throw new Error('다른 방이 진행·전송되지 않았습니다');
  // 끝난 경기: 끝난 틱까지는 보내고, 그 뒤로는 진행·전송하지 않는다
  ok.state().players.p1 = { ...ok.state().players.p1 };
  ok.submit('p1', { type: 'surrender' });
  sent.length = 0;
  tickGames(new Map([['ok', ok]]), { emit: (pid, type) => sent.push(`${pid}:${type}`), onError: () => {}, now: 2000 });
  if (!ok.ended() || sent.length !== 2 || ok.endedAtMs !== 2000) throw new Error('경기가 끝난 틱의 상태 전송·끝난 시각 기록이 다릅니다');
  const tick = ok.state().tick;
  sent.length = 0;
  tickGames(new Map([['ok', ok]]), { emit: (pid, type) => sent.push(`${pid}:${type}`), onError: () => {}, now: 3000 });
  if (sent.length || ok.state().tick !== tick) throw new Error('끝난 경기를 계속 진행·전송합니다');
  // 나감으로 루프 밖에서 끝난 경기도 끝난 시각을 기록한다
  const left = createRoomGame({ roomId: 'left', players, countdown: 0, rule: 'free' });
  left.forfeit('p2', 'left');
  tickGames(new Map([['left', left]]), { emit: () => {}, onError: () => {}, now: 5000 });
  if (left.endedAtMs !== 5000) throw new Error('나감으로 끝난 경기의 끝난 시각이 없습니다');
  // 끝난 지 5분 지난 방
  const all = new Map([['ok', ok], ['left', left]]);
  if (endedGamesOlderThan(all, 2000 + ENDED_ROOM_TTL_MS - 1).length !== 0) throw new Error('5분 전에 방을 닫으려 합니다');
  if (endedGamesOlderThan(all, 2000 + ENDED_ROOM_TTL_MS).join() !== 'ok') throw new Error('끝난 지 5분 지난 방을 찾지 못했습니다');
  // 서버가 방 닫기 (lobby): 두 사람 모두 메뉴 상태 + 알림, 그 뒤 재대결 불가
  const lobby = createLobby();
  const a = lobby.connect('A');
  const b = lobby.connect('B');
  lobby.joinQueue(a.id);
  const roomId = lobby.joinQueue(b.id).find((m) => m.type === 'matchFound').data.roomId;
  const out = lobby.forceCloseRoom(roomId, 'roomClosed');
  if (!out.some((m) => m.to === a.id && m.type === 'roomClosed') || !out.some((m) => m.to === b.id && m.type === 'roomClosed')) throw new Error('방을 닫을 때 두 사람에게 알림이 가지 않았습니다');
  if (lobby.roomOf(a.id) || lobby.rematch(a.id).length) throw new Error('닫힌 방이 남아 있습니다');
  if (!lobby.joinQueue(a.id).some((m) => m.type === 'queued')) throw new Error('방이 닫힌 뒤 다시 대전에 들어가지 못합니다');
  console.log(`✓ 서버 안정성 (한 방 오류는 그 방만·다른 방 계속, 끝난 경기 진행·전송 멈춤, 끝난 지 ${ENDED_ROOM_TTL_MS / 60000}분 지난 방 찾기, 서버가 방 닫기·알림·다시 대전 가능)`);
} catch (err) {
  fail(`서버 안정성: ${err.message}`);
}

// 서버 입력 보호: 속도 제한기, 계속 넘으면 끊기, 접속 수, IP, 틱당 입력 개수, 좌표 범위, 방 ID 길이
try {
  // 속도 제한기: 처음 burst개, 그 뒤 초당 rate개
  const lim = createRateLimiter({ rate: LIMITS.messageRate, burst: LIMITS.messageBurst });
  let ok = 0;
  for (let i = 0; i < 300; i++) if (lim.take(0)) ok++;
  if (ok !== LIMITS.messageBurst) throw new Error(`처음 허용 개수 ${ok} (예상 ${LIMITS.messageBurst})`);
  ok = 0;
  for (let i = 0; i < 300; i++) if (lim.take(1000)) ok++;
  if (ok !== LIMITS.messageRate) throw new Error(`1초 뒤 허용 개수 ${ok} (예상 ${LIMITS.messageRate})`);
  // 계속 넘을 때만 끊기: 10초 동안 계속 버려지면 true, 중간에 1초 넘게 끊기면 다시 셈
  const ab = createAbuseTracker({ seconds: LIMITS.abuseSeconds });
  let kick = false;
  for (let t = 0; t <= 9900; t += 100) kick = ab.dropped(t) || kick;
  if (kick) throw new Error('10초 전에 끊었습니다');
  if (!ab.dropped(10000)) throw new Error('10초 동안 계속 넘었는데 끊지 않았습니다');
  const ab2 = createAbuseTracker({ seconds: LIMITS.abuseSeconds });
  ab2.dropped(0);
  ab2.dropped(5000); // 1초 넘게 끊김 → 다시 셈
  if (ab2.dropped(10000)) throw new Error('중간에 끊겼는데도 끊었습니다');
  // 접속 수: 같은 IP 10개, 전체 200명
  const cc = createConnectionCounter({ maxPerIp: LIMITS.maxPerIp, maxTotal: 12 });
  for (let i = 0; i < LIMITS.maxPerIp; i++) if (cc.tryAdd('1.1.1.1') !== true) throw new Error('같은 IP 접속이 너무 일찍 막혔습니다');
  if (cc.tryAdd('1.1.1.1') !== 'perIp') throw new Error('같은 IP 접속 수 제한이 없습니다');
  cc.tryAdd('2.2.2.2');
  cc.tryAdd('3.3.3.3');
  if (cc.tryAdd('4.4.4.4') !== 'full') throw new Error('전체 접속 수 제한이 없습니다');
  cc.remove('1.1.1.1');
  if (cc.tryAdd('1.1.1.1') !== true) throw new Error('접속이 끊긴 뒤 자리가 돌아오지 않았습니다');
  if (clientIp({ headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' }, address: '127.0.0.1' }) !== '9.9.9.9' || clientIp({ headers: {}, address: '127.0.0.1' }) !== '127.0.0.1') throw new Error('접속 IP 읽기가 다릅니다');
  // 틱당 입력: 이동·어택땅·평타는 마지막 것만, 나머지는 8개까지
  const players = [{ id: 'p1', name: 'A', team: 'blue' }, { id: 'p2', name: 'B', team: 'red' }];
  const g = createRoomGame({ roomId: 'roomI', players, countdown: 0, rule: 'free' });
  const sp = g.state().players.p1;
  for (let i = 0; i < 50; i++) g.submit('p1', { type: 'move', x: sp.x + 100 + i, y: sp.y });
  let accepted = 0;
  for (let i = 0; i < 20; i++) if (g.submit('p1', { type: 'levelSkill', skill: 'Q' })) accepted++;
  if (accepted !== LIMITS.inputsPerTick) throw new Error(`틱당 입력 ${accepted}개 받음 (예상 ${LIMITS.inputsPerTick})`);
  if (!g.submit('p2', { type: 'levelSkill', skill: 'Q' })) throw new Error('다른 플레이어 입력까지 막혔습니다');
  g.step();
  if (Math.abs(g.state().players.p1.target?.x - (sp.x + 149)) > 1) throw new Error('여러 이동 입력 중 마지막 것이 적용되지 않았습니다');
  if (!g.submit('p1', { type: 'levelSkill', skill: 'W' })) throw new Error('다음 틱에 입력 개수가 초기화되지 않았습니다');
  // 좌표 범위: 맵 크기의 2배 밖은 버림
  const W = g.state().map.width;
  if (g.submit('p1', { type: 'move', x: W * 3, y: 0 }) || g.submit('p1', { type: 'cast', skill: 'Q', x: 0, y: -W * 2 })) throw new Error('맵에서 아주 먼 좌표를 받았습니다');
  if (!g.submit('p1', { type: 'move', x: W + 10, y: 0 })) throw new Error('맵 바로 밖 좌표까지 막혔습니다 (벽 밖 클릭은 받아야 함)');
  if (g.submit('p1', { type: 'attack', targetId: 'x'.repeat(100) })) throw new Error('너무 긴 대상 ID를 받았습니다');
  // 방 ID 길이
  const lobby = createLobby();
  const a = lobby.connect('A');
  const bad = lobby.joinRoom(a.id, { roomId: 'r'.repeat(5000) }).find((m) => m.type === 'joinFailed');
  if (bad?.data.reason !== 'notFound' || bad.data.roomId.length > 32) throw new Error('너무 긴 방 ID 처리가 다릅니다');
  console.log(`✓ 서버 입력 보호 (초당 ${LIMITS.messageRate}개·몰리면 ${LIMITS.messageBurst}, ${LIMITS.abuseSeconds}초 계속 넘으면 끊기, 같은 IP ${LIMITS.maxPerIp}·전체 ${LIMITS.maxPlayers}, 이동은 틱당 마지막 것만·다른 입력 ${LIMITS.inputsPerTick}개, 먼 좌표·긴 ID 버림)`);
} catch (err) {
  fail(`서버 입력 보호: ${err.message}`);
}

// 이동 예측용 입력 번호: 틱이 처리한 뒤에만 알려 주고, 버린 입력도 세고, 각자 자기 것만 받는다
try {
  const g = createRoomGame({ roomId: 'roomA', players: [{ id: 'p1', name: 'A', team: 'blue' }, { id: 'p2', name: 'B', team: 'red' }], countdown: 0 });
  const ack = (id) => g.snapshotFor(id).mine.ack;
  g.submit('p1', { type: 'move', x: 2000, y: 11000, seq: 7 });
  if (ack('p1') !== 0) throw new Error('처리하기 전에 번호를 알려 줬습니다');
  g.step();
  if (ack('p1') !== 7 || ack('p2') !== 0) throw new Error(`번호가 다릅니다 (${ack('p1')}, ${ack('p2')})`);
  g.submit('p1', { type: 'nope', seq: 8 });
  for (const seq of ['9', -1, 1.5, NaN, null]) g.submit('p1', { type: 'stop', seq });
  g.step();
  if (ack('p1') !== 8) throw new Error(`버린 입력·잘못된 번호 처리가 다릅니다 (${ack('p1')})`);
  console.log('✓ 입력 번호 (처리한 뒤 알림, 버린 입력도 셈, 잘못된 번호 무시, 자기 것만)');
} catch (err) {
  fail(`입력 번호: ${err.message}`);
}

// 배포 (7-1): 같은 사이트에서 온 소켓 접속만 받는다
try {
  const host = 'game.onrender.com';
  const cases = [
    [{ host }, undefined, true],
    [{ host, origin: `https://${host}` }, undefined, true],
    [{ host: 'localhost:3000', origin: 'http://localhost:3000' }, undefined, true],
    [{ host: 'inner:10000', origin: `https://${host}` }, `https://${host}`, true],
    [{ host, origin: 'https://evil.com' }, `https://${host}`, false],
    [{ host, origin: `https://${host}.evil.com` }, `https://${host}`, false],
    [{ host, origin: 'null' }, `https://${host}`, false],
  ];
  for (const [headers, url, want] of cases) if (originAllowed(headers, url) !== want) throw new Error(`${headers.origin} → ${!want}`);
  console.log('✓ 다른 사이트에서의 접속 막기');
} catch (err) {
  fail(`다른 사이트에서의 접속 막기: ${err.message}`);
}

if (failed) {
  console.log('\n서버 검사 실패');
  process.exit(1);
}
console.log('서버 검사 통과');
