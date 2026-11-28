// 서버 연결과 메시지 (4-1 로비, 4-2 게임). 화면은 다루지 않고, 받은 메시지를 콜백으로 넘긴다.
// 서버 → 클라이언트: welcome, queued, matchFound, opponentLeft, left, gameStart, state, netPong, lag,
//   roomList, roomCreated, joinFailed, createFailed (방 목록, 4-6)
// 클라이언트 → 서버: joinQueue, leaveQueue, leaveRoom, input (게임 입력만. 좌표·체력은 보내지 않는다),
//   netPing (1초마다, 핑 측정), setLag ([개발용] 내 연결에 인위적 지연),
//   listRooms, createRoom, joinRoom, closeRoom (방 목록, 4-6)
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
  socket.on('roomList', (data) => handlers.onRoomList?.(data));
  socket.on('roomCreated', (data) => handlers.onRoomCreated?.(data));
  socket.on('joinFailed', (data) => handlers.onJoinFailed?.(data));
  socket.on('createFailed', (data) => handlers.onCreateFailed?.(data));

  // 핑: 1초마다 보내고 돌아온 시간을 잰다. 최근 5번 평균
  const PING_INTERVAL = 1000;
  const recent = [];
  let lag = { ms: 0, jitter: 0 }; // [개발용] 서버가 알려 준 내 연결의 인위적 지연
  socket.on('netPong', (data) => {
    const rtt = performance.now() - data.t;
    recent.push(rtt);
    if (recent.length > 5) recent.shift();
  });
  socket.on('lag', (data) => (lag = data));
  socket.on('disconnect', () => (recent.length = 0));
  setInterval(() => {
    if (socket.connected) socket.emit('netPing', { t: performance.now() });
  }, PING_INTERVAL);

  return {
    me: () => me,
    /** 최근 평균 핑(ms). 아직 없으면 null */
    ping: () => (recent.length ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length) : null),
    /** [개발용] 내 연결에 인위적 지연 걸기 (개발용 서버에서만 동작) */
    setLag: (ms, jitter) => socket.emit('setLag', { ms, jitter }),
    lag: () => lag,
    isConnected: () => socket.connected && !!me,
    joinQueue: () => socket.emit('joinQueue'),
    leaveQueue: () => socket.emit('leaveQueue'),
    leaveRoom: () => socket.emit('leaveRoom'),
    listRooms: () => socket.emit('listRooms'),
    createRoom: (name, password) => socket.emit('createRoom', { name, password }),
    joinRoom: (roomId, password) => socket.emit('joinRoom', { roomId, password }),
    closeRoom: () => socket.emit('closeRoom'),
    /** 게임 입력 보내기 (보낸 사람은 서버가 정한다) */
    sendInput: (input) => socket.emit('input', input),
  };
}
