// 온라인 게임: 서버에서 온 메시지 처리, 받은 상태를 보간·예측해서 그릴 상태 만들기
// 온라인 게임 중에는 브라우저에서 update를 돌리지 않고, 입력만 서버로 보내고 받은 상태를 그린다.
import { hydrateSnapshot } from '../net/snapshot.js';
import { createSnapshotBuffer } from '../net/interpolation.js';
import { createPredictor } from '../net/predictor.js';
import { lerpPlayerPos } from '../render/players.js';
import { game, parts, devLog, isOnlineGame, nowSec } from './state.js';
import { handleEvents } from './events.js';
import { rematch, refreshResult } from './result.js';

let onlineMap = null; // 온라인 게임의 맵 (게임 시작 때 한 번 받음)
// 받은 상태를 모아 두고 약 50~100ms 전 시점을 보간해서 그린다 (4-3, 지연은 연결 상태에 맞춰 저절로)
const netBuffer = createSnapshotBuffer();
export const predictor = createPredictor(); // 내 캐릭터 이동 예측 (설정에서 끌 수 있다)
// 재접속 (4-7)
let reconnecting = false; // 게임 중에 내 연결이 끊겨 다시 연결하는 중
let opponentOfflineUntil = null; // 상대가 끊겼을 때 재접속 기다림이 끝나는 시각 (performance.now 기준)

/** 개발자 모드 표시용: 보간·예측 상태 */
export const netStats = () => ({ ...netBuffer.stats(nowSec()), predict: predictor.stats(nowSec()) });

/**
 * 그릴 상태 고르기 (매 프레임): 버퍼에서 "추정 서버 시각 − 50~100ms" 시점의 두 상태를 골라 game.prevState·state에 넣는다.
 * 이벤트(피해 숫자 등)도 그 상태가 화면에 그려지는 순간에 띄운다
 * @returns {number} 두 상태 사이 비율
 */
export function sampleOnline(alpha) {
  const s = netBuffer.sample(nowSec());
  if (!s) return alpha;
  game.prevState = s.prev;
  game.state = s.curr;
  const drawAlpha = s.alpha;
  // 내 캐릭터: 예측한 위치로 바꿔 그린다 (카메라·체력바·미니맵도 이 위치를 쓴다)
  const me = game.state.players[game.myId];
  if (me) {
    const pos = predictor.sample(game.myId, nowSec(), lerpPlayerPos(game.prevState.players[game.myId], me, drawAlpha), parts.settings.getPrediction());
    const moved = (st) => (st.players[game.myId] ? { ...st, players: { ...st.players, [game.myId]: { ...st.players[game.myId], ...pos } } } : st);
    game.prevState = moved(game.prevState);
    game.state = moved(game.state);
  }
  const wasCounting = (game.latestState?.countdown ?? 0) > 0;
  game.latestState = s.latest;
  if (wasCounting && !(game.latestState.countdown > 0)) parts.renderer.banner.show('시작!', '#ffd84a'); // 카운트다운 끝
  handleEvents(s.events);
  return drawAlpha;
}

/** 온라인 게임 중 화면 위쪽 안내 (재접속 관련). 없으면 null */
export function onlineNotice() {
  if (reconnecting) return '연결이 끊겼습니다 · 다시 연결하는 중…';
  if (opponentOfflineUntil !== null) {
    const left = Math.max(0, Math.ceil((opponentOfflineUntil - performance.now()) / 1000));
    return `상대 연결 끊김 · 재접속 대기 ${left}초`;
  }
  return null;
}

/** 서버 메시지 처리 (createConnection에 넘긴다) */
export const connectionHandlers = {
  onNameSet(me) {
    parts.lobbyUI.setMe(me);
  },
  onWelcome(me) {
    parts.lobbyUI.setMe(me);
    // 게임 중에 끊겼다가 다시 연결됐는데 서버가 원래 자리를 못 찾으면(기다림 시간이 지났거나 서버가 다시 켜짐) 시작 화면으로
    if (!me.resumed && (reconnecting || isOnlineGame())) {
      reconnecting = false;
      opponentOfflineUntil = null;
      game.mode = 'menu';
      parts.lobbyUI.showMenu();
      parts.lobbyUI.toast('게임에 다시 들어가지 못했습니다');
    }
  },
  onOpponentDisconnected(data) {
    opponentOfflineUntil = performance.now() + (data.graceSeconds ?? 30) * 1000;
  },
  onOpponentReconnected() {
    opponentOfflineUntil = null;
    parts.renderer.banner.show('상대가 다시 접속했습니다', '#9fd0ff');
  },
  onMatchFound(data) {
    if (game.mode !== 'online') return;
    parts.lobbyUI.showRoom(data);
  },
  onRoomList: (data) => parts.lobbyUI.setRooms(data.rooms),
  onRoomCreated(data) {
    if (game.mode !== 'online') return;
    parts.lobbyUI.showHosting(data.room);
  },
  onJoinFailed(data) {
    const why = { wrongPassword: '비밀번호가 틀렸습니다', playing: '이미 시작된 방입니다', notFound: '없어진 방입니다', busy: '지금은 들어갈 수 없습니다' };
    parts.lobbyUI.toast(why[data.reason] ?? '방에 들어가지 못했습니다');
  },
  onCreateFailed(data) {
    parts.lobbyUI.toast(data.reason === 'tooMany' ? '열린 방이 너무 많습니다. 잠시 뒤에 다시 해 주세요' : '지금은 방을 만들 수 없습니다');
  },
  onConnectRefused(data) {
    parts.lobbyUI.toast(data?.reason === 'full' ? '서버에 사람이 너무 많아 접속할 수 없어요' : '같은 곳에서 너무 많이 접속했어요 (창을 몇 개 닫아 주세요)', 5000);
  },
  // 서버가 방을 닫음 (서버 안정성)
  onRoomError() {
    // 게임 진행 중 서버 오류: 그 방만 닫혔다 → 메뉴로
    if (!isOnlineGame() && game.mode !== 'online') return;
    game.resultShownFor = null;
    game.mode = 'menu';
    parts.lobbyUI.showMenu();
    parts.lobbyUI.toast('게임에 문제가 생겨 방을 닫았어요', 4000);
  },
  onRoomClosed() {
    // 끝난 경기를 오래 둠: 결과 화면은 그대로, 재대결만 끈다
    rematch.roomClosed = true;
    rematch.status = 'none';
    refreshResult();
  },
  // 재대결 (5-3)
  onRematchWaiting() {
    rematch.status = 'waiting';
    refreshResult();
  },
  onRematchRequested() {
    if (rematch.status !== 'waiting') rematch.status = 'requested';
    refreshResult();
  },
  onRematchCanceled() {
    if (rematch.status === 'requested') rematch.status = 'none';
    refreshResult();
  },
  onGameStart(data) {
    // 재접속(resumed)이면 새로고침 직후 시작 화면이어도 바로 그 게임으로 들어간다. 재대결이면 게임 중에 새 게임이 온다
    if (game.mode !== 'online' && game.mode !== 'onlineGame' && !data.resumed) return;
    rematch.status = 'none';
    rematch.opponentGone = false;
    rematch.roomClosed = false;
    game.selectedId = null;
    parts.renderer.killFeed.clear();
    if (game.seeAll && data.allowDebug) parts.connection.setSeeAll(true); // 새 게임에도 시야 전체 보기 유지 (개발용 서버)
    reconnecting = false;
    opponentOfflineUntil = null;
    game.resultShownFor = null;
    game.myId = data.you.id;
    onlineMap = data.map;
    game.serverAllowsDebug = !!data.allowDebug;
    game.state = hydrateSnapshot(data.state, onlineMap);
    game.prevState = game.state;
    netBuffer.reset();
    netBuffer.push(game.state, nowSec());
    predictor.reset(game.state.mine?.ack);
    predictor.push(game.state, game.myId, nowSec(), (parts.connection.ping() ?? 0) / 1000);
    game.latestState = game.state;
    game.pendingInputs = [];
    game.mode = 'onlineGame';
    parts.cameraControl.snapToPlayer(); // 자유 모드여도 내 진영(빨강이면 빨강 시작 지점)에서 시작
    parts.lobbyUI.hide();
    parts.lobbyUI.toast(data.resumed ? '게임에 다시 접속했습니다' : `게임 시작 · ${data.you.team === 'blue' ? '파랑' : '빨강'} 팀`, 2000);
  },
  onState(snap) {
    if (!isOnlineGame()) return;
    const received = hydrateSnapshot(snap, onlineMap);
    netBuffer.push(received, nowSec()); // 그리는 건 render에서 (보간)
    predictor.push(received, game.myId, nowSec(), (parts.connection.ping() ?? 0) / 1000);
    if (devLog) devLog.hpByTick[snap.tick] = Object.fromEntries(Object.entries(snap.players).map(([id, p]) => [id, p.hp]));
  },
  onOpponentLeft(data) {
    opponentOfflineUntil = null;
    if (isOnlineGame() && data?.final?.match?.ended) {
      // 상대가 나감·연결 끊김 (5-3): 서버가 보낸 마지막 상태로 결과 화면 (경기가 안 끝났으면 내 승리로 끝나 있다)
      rematch.opponentGone = true;
      game.state = hydrateSnapshot(data.final, onlineMap);
      game.prevState = game.state;
      game.latestState = game.state;
      netBuffer.reset();
      netBuffer.push(game.state, nowSec());
      refreshResult(); // 이미 결과 화면이면 "상대가 나갔습니다"만 표시
      return;
    }
    if (game.resultShownFor) return; // 경기가 끝난 뒤에는 결과 화면을 그대로 둔다
    if (game.mode !== 'online' && !isOnlineGame()) return;
    game.mode = 'menu';
    parts.lobbyUI.showMenu();
    parts.lobbyUI.toast('상대가 나갔습니다');
  },
  onDisconnect() {
    parts.lobbyUI.setMe(null);
    // 게임 중이면 그대로 두고 다시 연결을 기다린다 (socket.io가 자동으로 다시 연결하고, 서버가 30초 동안 자리를 지킨다)
    if (isOnlineGame()) {
      reconnecting = true;
      return;
    }
    if (game.mode === 'online') {
      game.mode = 'menu';
      parts.lobbyUI.showMenu();
      parts.lobbyUI.toast('서버 연결이 끊겼습니다');
    }
  },
};
