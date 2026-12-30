// 화면 앱의 공통 상태. main.js와 app/ 아래 파일들이 같이 쓴다.
// - game: 바뀌는 값 (화면 모드, 그리는 게임 상태, 내 ID 등)
// - parts: main.js가 한 번 만들어 넣는 부품 (화면, 로비, 서버 연결, 상점, 설정, 카메라)
import { createGameState, createPlayer, addPlayer, fogView, rosterOf } from '@lol1v1/shared';
import { loadNickname } from '../net/connection.js';

export const PRACTICE_ID = 'local';

export const parts = { renderer: null, lobbyUI: null, connection: null, cameraControl: null, shop: null, settings: null };

// 처음 상태 (개발자 모드 "전체 초기화"도 이 함수를 쓴다. Phase 4에서는 서버가 만든다)
// rule: 승리 조건 (5-2). 연습 모드 기본은 자유 대전, 개발자 패널에서 바꾼다
export function createInitialState(rule = 'free') {
  let s = createGameState({ rule });
  const spawn = s.map.spawns.blue;
  s = addPlayer(s, createPlayer({ id: PRACTICE_ID, name: loadNickname() || 'Player', team: 'blue', x: spawn.x, y: spawn.y }));
  // 연습용 허수아비: 빨강 진영 시작 지점 (실제 상대가 나오고 부활하는 자리). 개발자 모드에서 행동·위치를 바꿀 수 있다
  const red = s.map.spawns.red;
  s = addPlayer(s, createPlayer({ id: 'dummy', name: 'Dummy', team: 'red', x: red.x, y: red.y, isDummy: true }));
  return s;
}

// 연습 모드: 로직을 브라우저에서 직접 실행. 온라인: 서버가 보낸 상태를 그대로 쓴다
const first = createInitialState();
export const game = {
  // 'menu': 시작 화면 / 'practice': 연습 모드 / 'online': 온라인 매칭 (대기) / 'onlineGame': 온라인 게임 중
  mode: 'menu',
  myId: PRACTICE_ID, // 온라인에서는 서버가 준 ID
  state: first, // 그리는 상태
  prevState: first,
  latestState: null, // 온라인: 가장 최근에 받은 상태 (내 HUD·스킬 조준 가능 여부에 쓴다)
  pendingInputs: [], // 연습: 다음 틱에 처리할 입력
  serverAllowsDebug: false, // 개발용 서버면 온라인에서도 개발자 입력 가능
  selectedId: null, // 대상 정보창에 보이는 유닛
  resultShownFor: null, // 결과 화면을 띄운 경기 (같은 경기에 두 번 띄우지 않게)
  seeAll: false, // [개발자] 시야 전체 보기 (연습: 이 화면에서, 온라인: 개발용 서버에 요청)
  lastView: null, // 마지막으로 그린 화면용 상태 (클릭 판정도 보이는 것만)
  lastDrawAlpha: 1, // 개발 확인용 (window.__game)
};

export const isPractice = () => game.mode === 'practice';
export const isOnlineGame = () => game.mode === 'onlineGame';
export const nowSec = () => performance.now() / 1000;
/** 내 HUD용 상태: 온라인이면 가장 최근 상태, 연습이면 지금 상태 */
export const hudState = () => (isOnlineGame() && game.latestState) || game.state;
/** 메뉴·결과·확인 창 없이 게임 화면이 보이는지 */
export const inGameScreen = () => (isPractice() || isOnlineGame()) && parts.lobbyUI.current === 'hidden';

/** 온라인 시작 카운트다운 남은 초 (없으면 0) */
export const onlineCountdown = () => (isOnlineGame() ? game.latestState?.countdown ?? 0 : 0);

// --- 전장의 안개 ---
/** 화면용 상태: 연습 모드는 내 팀 시야로 거르고, 온라인 상태는 서버가 이미 걸렀으므로 그대로 */
export function viewOf(s) {
  if (!s || isOnlineGame()) return s;
  if (game.seeAll) return { ...s, roster: rosterOf(s) };
  return fogView(s, s.players[game.myId]?.team ?? 'blue');
}
/** 시야 전체 보기 켜기/끄기 (개발자 패널) */
export function setSeeAll(on) {
  game.seeAll = !!on;
  if (isOnlineGame()) parts.connection.setSeeAll(game.seeAll);
}

// 개발용 기록 (자동 확인용): 화면에 띄운 이벤트, 받은 상태의 틱별 체력
export const devLog = import.meta.env.DEV ? { events: [], hpByTick: {} } : null;
