// 서버 진입점: 매치룸 관리, 게임 루프 실행, 상태 브로드캐스트를 담당한다.
// - 4-1: 접속한 플레이어에게 ID를 주고, 대기열에서 2명씩 매치룸에 배정한다 (lobby.js)
// - 4-2: 방이 만들어지면 그 방의 게임을 30Hz로 돌리고(game.js), 매 틱 상태를 두 플레이어에게 보낸다.
//   클라이언트는 입력만 보낸다 (socket 'input').
// 개발용 서버(`--dev`, npm run dev)에서만 개발자 입력(F2 패널)을 받는다.
import { createServer } from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { TICK_RATE, TICK_DT } from '@lol1v1/shared';
import { createLobby } from './lobby.js';
import { createRoomGame } from './game.js';

const PORT = process.env.PORT || 3000;
const DEV = process.argv.includes('--dev');

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const lobby = createLobby();

const socketsByPlayer = new Map(); // 플레이어 ID → 소켓
const games = new Map(); // roomId → 방 게임

const emitTo = (playerId, type, data) => socketsByPlayer.get(playerId)?.emit(type, data);

/** lobby가 돌려준 메시지를 보내고, 방 목록에 맞춰 게임을 만들거나 정리한다 */
function send(messages) {
  for (const m of messages) emitTo(m.to, m.type, m.data);
  syncGames();
}

function syncGames() {
  const rooms = lobby.snapshot().rooms;
  const live = new Set(rooms.map((r) => r.id));
  // 닫힌 방의 게임 정리
  for (const id of games.keys()) {
    if (!live.has(id)) {
      games.delete(id);
      console.log(`[game] ${id} 종료`);
    }
  }
  // 새 방: 게임을 만들고 바로 시작
  const players = new Map(lobby.snapshot().players.map((p) => [p.id, p]));
  for (const room of rooms) {
    if (games.has(room.id)) continue;
    const game = createRoomGame({
      roomId: room.id,
      players: room.players.map((s) => ({ id: s.id, name: players.get(s.id)?.name ?? s.id, team: s.team })),
      allowDebug: DEV,
    });
    games.set(room.id, game);
    for (const id of game.playerIds()) emitTo(id, 'gameStart', game.startPayload(id));
    console.log(`[game] ${room.id} 시작 (${game.playerIds().join(' vs ')})`);
  }
}

io.on('connection', (socket) => {
  const { id, messages } = lobby.connect();
  socketsByPlayer.set(id, socket);
  console.log(`Connected: ${socket.id} → ${id}`);
  send(messages);

  socket.on('joinQueue', () => send(lobby.joinQueue(id)));
  socket.on('leaveQueue', () => send(lobby.leaveQueue(id)));
  socket.on('leaveRoom', () => send(lobby.leaveRoom(id)));
  // 게임 입력: 내가 있는 방의 게임에만 (보낸 사람은 서버가 정한다)
  socket.on('input', (raw) => {
    const roomId = lobby.roomOf(id);
    games.get(roomId)?.submit(id, raw);
  });

  socket.on('disconnect', (reason) => {
    console.log(`Disconnected: ${socket.id} → ${id} (${reason})`);
    send(lobby.disconnect(id));
    socketsByPlayer.delete(id);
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
    for (const game of games.values()) {
      game.step();
      const snap = game.snapshot();
      for (const pid of game.playerIds()) emitTo(pid, 'state', snap);
    }
  }
  if (steps === MAX_CATCH_UP) acc = 0; // 너무 밀렸으면 버린다
}, 1000 / TICK_RATE / 2);

app.get('/health', (req, res) => res.json({ ok: true }));
// 확인용: 현재 대기열과 방 (개발 중에만 쓰는 정보)
app.get('/lobby', (req, res) => res.json({ ...lobby.snapshot(), games: [...games.keys()] }));

httpServer.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT}${DEV ? ' (개발용: 개발자 입력 허용)' : ''}`);
  console.log('[shared] TICK_RATE =', TICK_RATE);
});
