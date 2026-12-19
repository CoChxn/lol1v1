// 서버 연결과 메시지 (4-1 로비, 4-2 게임). 화면은 다루지 않고, 받은 메시지를 콜백으로 넘긴다.
// 서버 → 클라이언트: welcome, queued, matchFound, opponentLeft, left, gameStart, state, netPong, lag,
//   roomList, roomCreated, joinFailed, createFailed (방 목록, 4-6),
//   opponentDisconnected, opponentReconnected (재접속, 4-7),
//   rematchWaiting, rematchRequested, rematchCanceled (재대결, 5-3). opponentLeft에는 마지막 상태(final)가 실릴 수 있다
// 재접속 (4-7): 서버가 welcome으로 준 비밀 열쇠를 이 탭(sessionStorage)에 저장하고, 접속할 때마다 보낸다.
//   새로고침해도 같은 탭이면 열쇠가 남아 있어서, 게임 중에 끊겼던 자리로 돌아간다. 새 탭은 새 플레이어
// 닉네임 (5-1): 이 브라우저(localStorage)에 저장하고 접속할 때 함께 보낸다. 메뉴에서 바꾸면 setName → nameSet
// 클라이언트 → 서버: setName, joinQueue, leaveQueue, leaveRoom, input (게임 입력만. 좌표·체력은 보내지 않는다),
//   netPing (1초마다, 핑 측정), setLag ([개발용] 내 연결에 인위적 지연),
//   listRooms, createRoom, joinRoom, closeRoom (방 목록, 4-6)
import { io } from 'socket.io-client';

/**
 * @param {object} handlers  { onWelcome, onQueued, onMatchFound, onOpponentLeft, onLeft, onDisconnect, onGameStart, onState }
 */
const TOKEN_KEY = 'lol1v1.session';
function loadToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function saveToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // 저장할 수 없으면 재접속만 안 될 뿐 게임은 된다
  }
}

const NAME_KEY = 'lol1v1.nickname';
/** 저장해 둔 닉네임 (없으면 '') */
export function loadNickname() {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}
function saveNickname(name) {
  try {
    if (name) localStorage.setItem(NAME_KEY, name);
    else localStorage.removeItem(NAME_KEY);
  } catch {
    // 저장할 수 없으면 이번 접속에서만 쓴다
  }
}

export function createConnection(handlers = {}) {
  // 접속(재접속 포함)할 때마다 이 탭의 열쇠를 함께 보낸다
  const socket = io({ auth: (cb) => cb({ token: loadToken(), name: loadNickname() }) });
  let me = null; // { id, name, defaultName } (서버가 발급)

  socket.on('connect', () => console.log('Connected to server', socket.id));
  socket.on('disconnect', (reason) => {
    console.log('Disconnected from server:', reason);
    me = null;
    handlers.onDisconnect?.(reason);
  });
  socket.on('welcome', (data) => {
    saveToken(data.token);
    me = { id: data.id, name: data.name, defaultName: data.defaultName };
    handlers.onWelcome?.({ ...me, resumed: !!data.resumed });
  });
  socket.on('nameSet', (data) => {
    // 서버가 다듬은 이름으로 저장 (임시 이름이면 비워 둔다)
    saveNickname(data.name === data.defaultName ? '' : data.name);
    if (me) me = { ...me, name: data.name, defaultName: data.defaultName ?? me.defaultName };
    handlers.onNameSet?.(me);
  });
  socket.on('opponentDisconnected', (data) => handlers.onOpponentDisconnected?.(data));
  socket.on('opponentReconnected', (data) => handlers.onOpponentReconnected?.(data));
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
  // 재대결 (5-3)
  socket.on('rematchWaiting', (data) => handlers.onRematchWaiting?.(data));
  socket.on('rematchRequested', (data) => handlers.onRematchRequested?.(data));
  socket.on('rematchCanceled', (data) => handlers.onRematchCanceled?.(data));
  // 서버가 방을 닫음 (서버 안정성): 게임 오류 / 끝난 경기를 오래 둠
  socket.on('roomError', (data) => handlers.onRoomError?.(data));
  // 입력 보호: 같은 곳에서 너무 많이 접속했거나 서버가 가득 참
  socket.on('connectRefused', (data) => handlers.onConnectRefused?.(data));
  socket.on('roomClosed', (data) => handlers.onRoomClosed?.(data));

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
    /** 닉네임 바꾸기: 저장하고 서버에 알린다 (서버가 다듬은 이름을 nameSet으로 돌려줌) */
    setName(name) {
      saveNickname(name);
      if (socket.connected) socket.emit('setName', { name });
    },
    joinQueue: () => socket.emit('joinQueue'),
    leaveQueue: () => socket.emit('leaveQueue'),
    leaveRoom: () => socket.emit('leaveRoom'),
    listRooms: () => socket.emit('listRooms'),
    createRoom: (name, password, rule) => socket.emit('createRoom', { name, password, rule }),
    joinRoom: (roomId, password) => socket.emit('joinRoom', { roomId, password }),
    closeRoom: () => socket.emit('closeRoom'),
    rematch: () => socket.emit('rematch'),
    /** [개발용 서버] 전장의 안개 끄기 (내 화면만 시야 전체 보기) */
    setSeeAll: (on) => socket.emit('setSeeAll', !!on),
    cancelRematch: () => socket.emit('cancelRematch'),
    /** 게임 입력 보내기 (보낸 사람은 서버가 정한다) */
    sendInput: (input) => socket.emit('input', input),
  };
}
