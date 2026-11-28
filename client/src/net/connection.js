// 서버 연결과 로비 메시지 (4-1). 화면은 다루지 않고, 받은 메시지를 콜백으로 넘긴다.
// 서버 → 클라이언트: welcome, queued, matchFound, opponentLeft, left
// 클라이언트 → 서버: joinQueue, leaveQueue, leaveRoom
import { io } from 'socket.io-client';

/**
 * @param {object} handlers  { onWelcome, onQueued, onMatchFound, onOpponentLeft, onLeft, onDisconnect }
 */
export function createConnection(handlers = {}) {
  const socket = io();
  let me = null; // { id, name } (서버가 발급)

  socket.on('connect', () => console.log('Connected to server', socket.id));
  socket.on('disconnect', (reason) => {
    console.log('Disconnected from server:', reason);
    me = null;
    handlers.onDisconnect?.(reason);
  });
  socket.on('welcome', (data) => {
    me = data;
    handlers.onWelcome?.(data);
  });
  socket.on('queued', (data) => handlers.onQueued?.(data));
  socket.on('matchFound', (data) => handlers.onMatchFound?.(data));
  socket.on('opponentLeft', (data) => handlers.onOpponentLeft?.(data));
  socket.on('left', (data) => handlers.onLeft?.(data));

  return {
    me: () => me,
    isConnected: () => socket.connected && !!me,
    joinQueue: () => socket.emit('joinQueue'),
    leaveQueue: () => socket.emit('leaveQueue'),
    leaveRoom: () => socket.emit('leaveRoom'),
  };
}
