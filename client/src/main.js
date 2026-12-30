// 클라이언트 진입점: 렌더링, 입력 수집, 서버 통신을 담당한다.
// 시작 화면에서 모드를 고른다:
// - 연습 모드: 혼자 허수아비와 (게임 로직을 브라우저에서 실행, 개발자 모드 사용 가능)
// - 온라인 대전: 서버 대기열 → 매치룸 배정 (4-1) → 서버가 게임을 돌리고 상태를 보낸다 (4-2).
//   온라인 게임 중에는 브라우저에서 update를 돌리지 않고, 입력만 서버로 보내고 받은 상태를 그린다.
//
// 이 파일은 부품을 만들어 서로 이어 주기만 한다. 실제 동작은 app/ 아래에 있다:
// - state.js 공통 상태 / practice.js 연습 모드 / online.js 온라인 게임 / result.js 결과·항복·나가기
// - commands.js 입력 보내기 / events.js 이벤트 → 화면 효과 / pick.js 클릭한 유닛 / lobbyActions.js 메뉴 버튼
import { TICK_DT, getItem, getSkillData, isRecallWindup } from '@lol1v1/shared';
import { startLoop } from './game/loop.js';
import { createRenderer } from './render/renderer.js';
import { setupInput } from './input.js';
import { createShop } from './ui/shop.js';
import { pickLevelButton, pickShopArea, pickGoal, pickHud } from './render/hud.js';
import { findUnit } from './render/targetPanel.js';
import { createDevMode } from './dev/devMode.js';
import { createStatPanel } from './dev/statPanel.js';
import { createTimeControl } from './dev/timeControl.js';
import { createSettings } from './ui/settings.js';
import { createSettingsPanel } from './ui/settingsPanel.js';
import { createCameraControl } from './ui/cameraControl.js';
import { createLobbyUI } from './ui/lobby.js';
import { createConnection } from './net/connection.js';
import { game, parts, devLog, hudState, inGameScreen, isOnlineGame, isPractice, onlineCountdown, setSeeAll, viewOf } from './app/state.js';
import { resetGame, stepPractice } from './app/practice.js';
import { connectionHandlers, netStats, onlineNotice, sampleOnline } from './app/online.js';
import { canSurrender, checkMatchEnd, leaveToMenu, surrenderWithConfirm } from './app/result.js';
import { inputBlocked, sendInput } from './app/commands.js';
import { pickEnemy, pickUnit } from './app/pick.js';
import { lobbyActions } from './app/lobbyActions.js';

const canvas = document.getElementById('game');
const renderer = (parts.renderer = createRenderer(canvas));
const devMode = createDevMode();
// 개발자 모드: 연습 모드, 또는 개발용 서버의 온라인 게임에서만. 시간 조절(일시정지·배속)은 연습 모드에서만
const canDevMode = () => isPractice() || (isOnlineGame() && game.serverAllowsDebug);
const devActive = () => devMode.isEnabled() && canDevMode();
const timeControl = createTimeControl(() => isPractice() && devMode.isEnabled());
const settings = (parts.settings = createSettings());
// 설정 창 (Esc): 게임 탭의 항복·메뉴로 나가기는 아래 함수로
const settingsPanel = createSettingsPanel(settings, {
  canSurrender: () => canSurrender(),
  onSurrender: () => surrenderWithConfirm(),
  canLeave: () => isPractice() || isOnlineGame(),
  onLeave: () => leaveToMenu(),
  closeShop: () => shop.isOpen() && (shop.close(), true),
  back: () => lobbyUI.back(),
  championId: () => game.state.players[game.myId]?.championId,
});
const cameraControl = (parts.cameraControl = createCameraControl({ camera: renderer.camera, canvas, settings, isDevMode: devActive, isMenuOpen: () => settingsPanel.isOpen() }));

// 스킬 키의 실제 입력 방식: 설정값. 단, 지정할 대상이 없는 스킬(자동·자기·근접 조준)은 항상 빠른 시전
const ALWAYS_QUICK_TARGETING = ['auto', 'self', 'proximity'];
function getCastMode(skill) {
  const me = game.state.players[game.myId];
  const data = me && getSkillData(me, skill);
  if (data && ALWAYS_QUICK_TARGETING.includes(data.targeting.type)) return 'quick';
  return settings.getCastMode(skill);
}

/** 상대 ID: 연습은 허수아비, 온라인은 다른 플레이어 */
function opponentId() {
  for (const id in game.state.players) if (id !== game.myId) return id;
  return null;
}

const statPanel = createStatPanel({
  getState: () => game.state,
  getMyId: () => game.myId,
  getOpponentId: opponentId,
  onInput: sendInput,
  timeControl,
  onReset: () => resetGame(),
  // [개발용] 온라인 게임 중 내 연결에 인위적 지연 (개발용 서버에서만)
  // [개발자] 전장의 안개 끄기: 연습은 이 화면에서, 온라인은 개발용 서버에서만
  fogControl: {
    available: () => isPractice() || (isOnlineGame() && game.serverAllowsDebug),
    get: () => game.seeAll,
    set: (on) => setSeeAll(on),
  },
  lagControl: {
    available: () => isOnlineGame() && game.serverAllowsDebug,
    get: () => connection.lag(),
    set: (ms, jitter) => connection.setLag(ms, jitter),
  },
});

// 상점 (P): 게임 화면에서만. 결과 화면·메뉴로 가면 닫힌다 (render)
const shop = (parts.shop = createShop({ onInput: sendInput }));

const inputControl = setupInput(canvas, {
  screenToWorld: (sx, sy) => renderer.camera.screenToWorld(sx, sy),
  pickEnemy,
  getDummyArmor: () => game.state.players.dummy?.armor,
  isDevMode: devActive,
  getCastMode,
  pickLevelButton,
  pickShopArea,
  pickHud,
  onToggleShop: () => inGameScreen() && shop.toggle(),
  pickGoal,
  onGoal: (clear) => inGameScreen() && (clear ? shop.clearGoal() : shop.showGoal()),
  pickMinimap: (sx, sy, clamp) => renderer.pickMinimap(sx, sy, clamp),
  onMinimapPan: (x, y) => cameraControl.minimapPan(x, y),
  onMinimapRelease: () => cameraControl.minimapRelease(),
  // Tab 점수판 (5-4): 연습·온라인 게임 화면에서만 (결과 화면·메뉴·확인 창이 떠 있으면 안 됨)
  canScoreboard: () => inGameScreen() && !settingsPanel.isOpen(),
  isMenuOpen: () => settingsPanel.isOpen(),
  // 아이템 사용 (1~6): 그 칸에 쓸 수 있는 아이템이 있으면 번호
  usableItem(slot) {
    const id = hudState().players[game.myId]?.items?.[slot];
    return getItem(id)?.use ? id : null;
  },
  // 대상 정보창
  pickUnit,
  onSelect: (id) => (game.selectedId = id),
  // 쿨타임이 선입력 허용 시간(queueTime)보다 많이 남았으면 범위 표시를 띄우지 않는다
  canAim(skill) {
    const me = hudState().players[game.myId];
    if (me && isRecallWindup(me)) return false; // 귀환 준비 동작 중에는 범위 표시 없음
    const st = me?.skills[skill];
    const data = me && getSkillData(me, skill);
    if (!st || !data) return false;
    return st.cooldown <= (data.queueTime ?? 0) + 1e-6;
  },
  onInput(input) {
    sendInput(input);
    if (inputBlocked(input)) return; // 보내지 않았으니 클릭 표시도 없음
    if (input.type === 'move') renderer.clickMarker.show(input.x, input.y);
    if (input.type === 'attackMove') renderer.clickMarker.show(input.x, input.y, '255, 90, 90');
  },
});
// 설정 창을 열면 조준·어택땅·누르고 있던 키를 모두 푼다
settingsPanel.onOpen(() => inputControl.cancelAll());

// --- 게임 루프 ---
startLoop({
  stepDt: TICK_DT,
  getScale: timeControl.getScale,
  isPaused: timeControl.isPaused,
  takeStepRequest: timeControl.takeStepRequest,
  step: stepPractice,
  render(alpha) {
    const drawAlpha = isOnlineGame() ? sampleOnline(alpha) : alpha; // 온라인: 보간·예측한 상태를 고른다
    const net = isOnlineGame() ? netStats() : null;
    game.lastDrawAlpha = drawAlpha;
    statPanel.update(devActive());
    // 전장의 안개: 연습 모드는 여기서 내 팀 시야로 거른다 (온라인은 서버가 이미 거른 상태)
    const view = viewOf(game.state);
    const prevView = viewOf(game.prevState);
    game.lastView = view;
    renderer.render(prevView, view, drawAlpha, game.myId, { attackMoveMode: inputControl.isAttackMoveMode(), devMode: devActive(), canDevMode: canDevMode(), time: timeControl.status(), aim: inputControl.getAim(), cameraControl, net, hud: isOnlineGame() ? game.latestState?.players[game.myId] : null, ping: isOnlineGame() ? connection.ping() : undefined, notice: isOnlineGame() ? onlineNotice() : null, countdown: onlineCountdown() > 0 ? { remaining: onlineCountdown(), players: game.latestState.roster ?? game.latestState.players, rule: game.latestState.match?.rule } : null, matchState: isOnlineGame() ? game.latestState : view, fogOff: game.seeAll, scoreboard: inputControl.isScoreboardOpen(), targetId: game.selectedId, goal: shop.goal() });
    // 대상이 사라지면(미니언 죽음·포탑 파괴·게임이 바뀜) 정보창을 닫는다
    if (game.selectedId && !findUnit(isOnlineGame() ? hudState() : view, game.selectedId)) game.selectedId = null;
    checkMatchEnd();
    shop.update(inGameScreen() ? hudState().players[game.myId] ?? null : null, game.state.map, hudState().time);
  },
});

// --- 시작 화면과 서버 연결 ---
const lobbyUI = (parts.lobbyUI = createLobbyUI(lobbyActions));
const connection = (parts.connection = createConnection(connectionHandlers));

// 개발용: 브라우저 콘솔에서 상태 확인 (window.__game.state)
if (import.meta.env.DEV) {
  window.__game = { get state() { return game.state; }, get prevState() { return game.prevState; }, get alpha() { return game.lastDrawAlpha; }, get mode() { return game.mode; }, get ping() { return connection.ping(); }, get net() { return netStats(); }, get myId() { return game.myId; }, get camera() { return renderer.camera; }, get selectedId() { return game.selectedId; }, log: devLog };
  window.__cam = renderer.camera;
  window.__aim = () => inputControl.getAim()?.skill ?? null;
}
