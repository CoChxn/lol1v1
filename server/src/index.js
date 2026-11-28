// 서버 진입점: 매치룸 관리, 게임 루프 실행, 상태 브로드캐스트를 담당한다.
// 4-1: 접속한 플레이어에게 ID를 주고, 대기열에서 2명씩 매치룸에 배정한다 (lobby.js).
import { createServer } from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { TICK_RATE } from '@lol1v1/shared';
import { createLobby } from './lobby.js';

const PORT = process.env.PORT || 3000;

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const lobby = createLobby();

// 플레이어 ID ↔ 소켓
const socketsByPlayer = new Map();

/** lobby가 돌려준 메시지를 해당 플레이어 소켓으로 보낸다 */
function send(messages) {
  for (const m of messages) {
    socketsByPlayer.get(m.to)?.emit(m.type, m.data);
    if (m.type === 'matchFound') console.log(`[lobby] ${m.data.roomId}: ${m.data.you.name}(${m.data.team})`);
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

  socket.on('disconnect', (reason) => {
    console.log(`Disconnected: ${socket.id} → ${id} (${reason})`);
    send(lobby.disconnect(id));
    socketsByPlayer.delete(id);
  });
});

app.get('/health', (req, res) => res.json({ ok: true }));
// 확인용: 현재 대기열과 방 (개발 중에만 쓰는 정보)
app.get('/lobby', (req, res) => res.json(lobby.snapshot()));

httpServer.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT}`);
  console.log('[shared] TICK_RATE =', TICK_RATE);
});
