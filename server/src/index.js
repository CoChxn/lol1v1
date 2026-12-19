// 서버 진입점: 매치룸 관리, 게임 루프 실행, 상태 브로드캐스트를 담당한다.
// - 4-1: 접속한 플레이어에게 ID를 주고, 대기열에서 2명씩 매치룸에 배정한다 (lobby.js)
// - 4-6: 방 목록 (방 만들기·들어가기·닫기, 비밀번호 선택). 방이 게임 중이 되면 게임을 만든다
// - 4-7: 재접속. 접속할 때 열쇠(socket.handshake.auth.token)를 확인하고, 게임 중에 끊긴 플레이어면 같은 게임으로 돌려보낸다
// - 4-2: 방이 만들어지면 그 방의 게임을 30Hz로 돌리고(game.js), 매 틱 상태를 두 플레이어에게 보낸다.
//   클라이언트는 입력만 보낸다 (socket 'input').
// - 4-5: netPing → netPong (핑 표시). 개발용 서버에서는 플레이어별 인위적 지연(setLag)을 걸 수 있다 (lag.js)
// 개발용 서버(`--dev`, npm run dev)에서만 개발자 입력(F2 패널)과 인위적 지연을 받는다.
import { createServer } from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { TICK_RATE, TICK_DT } from '@lol1v1/shared';
import { createLobby } from './lobby.js';
import { createRoomGame } from './game.js';
import { createLagLine } from './lag.js';
import { tickGames, endedGamesOlderThan } from './loop.js';

const PORT = process.env.PORT || 3000;
const DEV = process.argv.includes('--dev');

const app = express();
const httpServer = createServer(app);
// 메시지 압축: 1KB 이상 메시지는 압축해서 보낸다 (상태 약 7KB → 약 1.5KB, 4-5에서 측정)
const io = new Server(httpServer, { perMessageDeflate: { threshold: 1024 } });
const lobby = createLobby();

const socketsByPlayer = new Map(); // 플레이어 ID → 소켓
const lagByPlayer = new Map(); // 플레이어 ID → 인위적 지연 (개발용)
const games = new Map(); // roomId → 방 게임

const startedAt = Date.now();

/** 오류를 잡아 로그만 남기고 서버는 계속 돈다 (서버 안정성) */
function safe(label, fn) {
  try {
    return fn();
  } catch (err) {
    console.error(`[error] ${label}:`, err);
    return undefined;
  }
}

/** 서버가 방을 닫는다: 게임 오류(roomError) 또는 끝난 경기를 오래 둠(roomClosed) */
function closeRoom(roomId, notice) {
  games.delete(roomId);
  send(lobby.forceCloseRoom(roomId, notice));
  console.log(`[game] ${roomId} 닫음 (${notice})`);
}

/** 플레이어에게 보내기 (인위적 지연이 있으면 늦춰서) */
function emitTo(playerId, type, data) {
  const socket = socketsByPlayer.get(playerId);
  if (!socket) return;
  const lag = lagByPlayer.get(playerId);
  if (lag) lag.outbound(() => socket.emit(type, data));
  else socket.emit(type, data);
}

/** lobby가 돌려준 메시지를 보내고, 방 목록에 맞춰 게임을 만들거나 정리한다 */
function send(messages) {
  for (const m of messages) {
    if (m.type === 'opponentLeft') {
      // 상대가 나가거나 재접속 대기가 끝남 (5-3): 끝나지 않은 경기는 나간 사람 패배. 마지막 상태를 함께 보낸다
      const game = games.get(m.data.roomId);
      if (game) {
        const leaver = game.playerIds().find((pid) => pid !== m.to);
        if (leaver) game.forfeit(leaver, 'left');
        m.data = { ...m.data, final: game.snapshotFor(m.to) };
      }
    }
    if (m.type === 'rematchStart') restartGame(m.data.roomId, m.to);
    else emitTo(m.to, m.type, m.data);
  }
  syncGames();
}

/** 방의 게임 만들기 (처음 시작·재대결) */
function makeGame(room) {
  const players = new Map(lobby.snapshot().players.map((p) => [p.id, p]));
  const game = createRoomGame({
    roomId: room.id,
    players: room.players.map((s) => ({ id: s.id, name: players.get(s.id)?.name ?? s.id, team: s.team })),
    allowDebug: DEV,
    rule: room.rule, // 승리 조건 (5-2)
  });
  games.set(room.id, game);
  for (const id of game.playerIds()) emitTo(id, 'gameStart', game.startPayload(id));
  return game;
}

/** 재대결 (5-3): 같은 방·같은 팀으로 새 게임. 방 사람마다 rematchStart가 오므로 한 번만 만든다 */
function restartGame(roomId) {
  const old = games.get(roomId);
  if (old && !old.ended()) return; // 이미 새 게임으로 바뀜
  const room = lobby.snapshot().rooms.find((r) => r.id === roomId);
  if (!room) return;
  makeGame(room);
  console.log(`[game] ${roomId} 재대결`);
}

function syncGames() {
  // 게임은 '게임 중'인 방에만 (대기 중인 방은 아직 게임이 없다)
  const rooms = lobby.snapshot().rooms.filter((r) => r.status === 'playing');
  const live = new Set(rooms.map((r) => r.id));
  // 닫힌 방의 게임 정리
  for (const id of games.keys()) {
    if (!live.has(id)) {
      games.delete(id);
      console.log(`[game] ${id} 종료`);
    }
  }
  // 새 방: 게임을 만들고 바로 시작
  for (const room of rooms) {
    if (games.has(room.id)) continue;
    const game = makeGame(room);
    console.log(`[game] ${room.id} 시작 (${game.playerIds().join(' vs ')})`);
  }
}

io.on('connection', (socket) => {
  // 메시지 처리 중 오류가 나도 그 메시지만 무시하고 연결은 유지한다 (서버 안정성)
  const on = (event, handler) => socket.on(event, (...args) => safe(`메시지 ${event} (${id})`, () => handler(...args)));
  // 재접속 (4-7): 탭에 저장된 열쇠가 게임 중에 끊긴 플레이어 것이면 원래 자리로, 아니면 새 플레이어
  const resumed = lobby.resume(socket.handshake.auth?.token);
  const { id, messages } = resumed ?? lobby.connect(socket.handshake.auth?.name);
  socketsByPlayer.set(id, socket);
  const lag = createLagLine();
  lagByPlayer.set(id, lag);
  console.log(`Connected: ${socket.id} → ${id}${resumed ? ' (재접속)' : ''}`);
  send(messages);
  if (resumed) {
    // 같은 게임으로: 맵과 지금 상태를 다시 보낸다
    const game = games.get(resumed.roomId);
    if (game) emitTo(id, 'gameStart', { ...game.startPayload(id), resumed: true });
  }

  on('setName', (data) => send(lobby.setName(id, data?.name))); // 닉네임 (5-1)
  on('joinQueue', () => send(lobby.joinQueue(id)));
  on('leaveQueue', () => send(lobby.leaveQueue(id)));
  on('leaveRoom', () => send(lobby.leaveRoom(id)));
  // 방 목록 (4-6)
  on('listRooms', () => send(lobby.listRooms(id)));
  on('createRoom', (data) => send(lobby.createRoom(id, data ?? {})));
  on('joinRoom', (data) => send(lobby.joinRoom(id, data ?? {})));
  on('closeRoom', () => send(lobby.closeRoom(id)));
  // 재대결 (5-3): 경기가 끝난 방에서만
  on('rematch', () => {
    if (games.get(lobby.roomOf(id))?.ended()) send(lobby.rematch(id));
  });
  on('cancelRematch', () => send(lobby.cancelRematch(id)));
  // [개발용 서버] 전장의 안개 끄기 (내 화면만 시야 전체 보기)
  on('setSeeAll', (on) => {
    if (DEV) games.get(lobby.roomOf(id))?.setSeeAll(id, !!on);
  });
  // 게임 입력: 내가 있는 방의 게임에만 (보낸 사람은 서버가 정한다)
  on('input', (raw) => {
    lag.inbound(() => safe(`입력 (${id})`, () => games.get(lobby.roomOf(id))?.submit(id, raw)));
  });
  // 핑: 받은 값을 그대로 돌려준다 (인위적 지연도 똑같이 거친다)
  on('netPing', (data) => lag.inbound(() => emitTo(id, 'netPong', data)));
  // [개발용] 내 연결에 인위적 지연 걸기 { ms, jitter }
  on('setLag', (data) => {
    if (!DEV || !data) return;
    lag.set(data);
    console.log(`[lag] ${id}: 왕복 ${lag.get().ms}ms, 흔들림 ±${lag.get().jitter / 2}ms`);
    socket.emit('lag', lag.get());
  });

  on('disconnect', (reason) => {
    console.log(`Disconnected: ${socket.id} → ${id} (${reason})`);
    // 이미 다른 소켓으로 다시 접속했으면 그 연결은 건드리지 않는다
    if (socketsByPlayer.get(id) !== socket) return;
    socketsByPlayer.delete(id);
    lagByPlayer.delete(id);
    send(lobby.disconnect(id, Date.now()));
    // 게임 중에 끊겨 재접속을 기다리는 동안: 그 챔피언은 제자리에 멈춘다 (게임은 계속)
    if (lobby.isOffline(id)) games.get(lobby.roomOf(id))?.submit(id, { type: 'stop' });
  });
});

// --- 게임 루프: 실제 흐른 시간에 맞춰 30Hz로 틱을 진행한다 (밀리면 한 번에 최대 5틱까지 따라잡음) ---
const MAX_CATCH_UP = 5;
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += (now - last) / 1000;
  last = now;
  let steps = 0;
  while (acc >= TICK_DT && steps < MAX_CATCH_UP) {
    acc -= TICK_DT;
    steps++;
    // 방마다 오류를 따로 잡는다: 오류 난 방만 닫고 다른 방은 계속 (server/src/loop.js)
    const broken = [];
    tickGames(games, {
      emit: emitTo,
      onError: (roomId, err) => {
        console.error(`[error] 게임 ${roomId} 진행 중 오류:`, err);
        broken.push(roomId);
      },
    });
    for (const roomId of broken) safe(`방 닫기 ${roomId}`, () => closeRoom(roomId, 'roomError'));
  }
  if (steps === MAX_CATCH_UP) acc = 0; // 너무 밀렸으면 버린다
}, 1000 / TICK_RATE / 2);

// 1초마다: 재접속 기다림 시간이 지난 플레이어 정리, 끝난 지 5분이 지난 경기의 방 닫기
setInterval(() => {
  safe('재접속 정리', () => send(lobby.expire(Date.now())));
  for (const roomId of endedGamesOlderThan(games, Date.now())) safe(`방 닫기 ${roomId}`, () => closeRoom(roomId, 'roomClosed'));
}, 1000);

// 서버 상태 확인 (배포한 곳에서도 열려 있음)
app.get('/health', (req, res) => {
  const snap = lobby.snapshot();
  res.json({ ok: true, uptimeSec: Math.round((Date.now() - startedAt) / 1000), players: snap.players.length, rooms: snap.rooms.length, games: games.size });
});
// 확인용: 현재 대기열과 방 (개발용 서버에서만)
if (DEV) app.get('/lobby', (req, res) => res.json({ ...lobby.snapshot(), games: [...games.keys()] }));

// 처리하지 못한 오류: 서버를 끄지 않고 로그만 남긴다 (게임 오류는 방마다 따로 처리한다)
process.on('uncaughtException', (err) => console.error('[error] 처리하지 못한 오류:', err));
process.on('unhandledRejection', (err) => console.error('[error] 처리하지 못한 Promise 오류:', err));

httpServer.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT}${DEV ? ' (개발용: 개발자 입력 허용)' : ''}`);
  console.log('[shared] TICK_RATE =', TICK_RATE);
});
