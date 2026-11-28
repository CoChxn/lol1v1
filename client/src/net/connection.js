// 서버 연결과 메시지 (4-1 로비, 4-2 게임). 화면은 다루지 않고, 받은 메시지를 콜백으로 넘긴다.
// 서버 → 클라이언트: welcome, queued, matchFound, opponentLeft, left, gameStart, state
// 클라이언트 → 서버: joinQueue, leaveQueue, leaveRoom, input (게임 입력만. 좌표·체력은 보내지 않는다)
import { io } from 'socket.io-client';

/**
 * @param {object} handlers  { onWelcome, onQueued, onMatchFound, onOpponentLeft, onLeft, onDisconnect, onGameStart, onState }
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
  socket.on('gameStart', (data) => handlers.onGameStart?.(data));
  socket.on('state', (data) => handlers.onState?.(data));

  return {
    me: () => me,
    isConnected: () => socket.connected && !!me,
    joinQueue: () => socket.emit('joinQueue'),
    leaveQueue: () => socket.emit('leaveQueue'),
    leaveRoom: () => socket.emit('leaveRoom'),
    /** 게임 입력 보내기 (보낸 사람은 서버가 정한다) */
    sendInput: (input) => socket.emit('input', input),
  };
}
