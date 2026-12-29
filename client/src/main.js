// 클라이언트 진입점: 렌더링, 입력 수집, 서버 통신을 담당한다.
// 시작 화면에서 모드를 고른다:
// - 연습 모드: 혼자 허수아비와 (게임 로직을 브라우저에서 실행, 개발자 모드 사용 가능)
// - 온라인 대전: 서버 대기열 → 매치룸 배정 (4-1) → 서버가 게임을 돌리고 상태를 보낸다 (4-2).
//   온라인 게임 중에는 브라우저에서 update를 돌리지 않고, 입력만 서버로 보내고 받은 상태를 그린다.
import { TICK_DT, createGameState, createPlayer, addPlayer, update, getItem, getSkillData, matchReasonText, isRecallWindup, SHOP_INPUTS, fogView, rosterOf } from '@lol1v1/shared';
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
import { createConnection, loadNickname } from './net/connection.js';
import { hydrateSnapshot } from './net/snapshot.js';
import { createSnapshotBuffer } from './net/interpolation.js';
import { createPredictor } from './net/predictor.js';
import { lerpPlayerPos } from './render/players.js';

// --- 화면 모드 ---
// 'menu': 시작 화면 / 'practice': 연습 모드 / 'online': 온라인 매칭 (대기) / 'onlineGame': 온라인 게임 중
let mode = 'menu';
const isPractice = () => mode === 'practice';
const isOnlineGame = () => mode === 'onlineGame';

// --- 게임 상태 ---
// 연습 모드: 로직을 브라우저에서 직접 실행. 온라인: 서버가 보낸 상태를 그대로 쓴다
const PRACTICE_ID = 'local';
let myId = PRACTICE_ID; // 온라인에서는 서버가 준 ID
let onlineMap = null; // 온라인 게임의 맵 (게임 시작 때 한 번 받음)
let serverAllowsDebug = false; // 개발용 서버면 온라인에서도 개발자 입력 가능
// 온라인: 받은 상태를 모아 두고 약 50~100ms 전 시점을 보간해서 그린다 (4-3, 지연은 연결 상태에 맞춰 저절로)
const netBuffer = createSnapshotBuffer();
const predictor = createPredictor(); // 내 캐릭터 이동 예측 (설정에서 끌 수 있다)
const nowSec = () => performance.now() / 1000;
let lastDrawAlpha = 1; // 개발 확인용 (window.__game)
let latestState = null; // 온라인: 가장 최근에 받은 상태 (내 HUD·스킬 조준 가능 여부에 쓴다)
// 재접속 (4-7)
let reconnecting = false; // 게임 중에 내 연결이 끊겨 다시 연결하는 중
let opponentOfflineUntil = null; // 상대가 끊겼을 때 재접속 기다림이 끝나는 시각 (performance.now 기준)
/** 내 HUD용 상태: 온라인이면 가장 최근 상태, 연습이면 지금 상태 */
const hudState = () => (isOnlineGame() && latestState) || state;

// 처음 상태 (개발자 모드 "전체 초기화"도 이 함수를 쓴다. Phase 4에서는 서버가 만든다)
// rule: 승리 조건 (5-2). 연습 모드 기본은 자유 대전, 개발자 패널에서 바꾼다
function createInitialState(rule = 'free') {
  let s = createGameState({ rule });
  const spawn = s.map.spawns.blue;
  s = addPlayer(s, createPlayer({ id: PRACTICE_ID, name: loadNickname() || 'Player', team: 'blue', x: spawn.x, y: spawn.y }));
  // 연습용 허수아비: 빨강 진영 시작 지점 (실제 상대가 나오고 부활하는 자리). 개발자 모드에서 행동·위치를 바꿀 수 있다
  const red = s.map.spawns.red;
  s = addPlayer(s, createPlayer({ id: 'dummy', name: 'Dummy', team: 'red', x: red.x, y: red.y, isDummy: true }));
  return s;
}

let state = createInitialState();
let resultShownFor = null; // 결과 화면을 띄운 경기 (같은 경기에 두 번 띄우지 않게)
let prevState = state;
let pendingInputs = [];

const canvas = document.getElementById('game');
const renderer = createRenderer(canvas);
const devMode = createDevMode();
// 개발자 모드: 연습 모드, 또는 개발용 서버의 온라인 게임에서만. 시간 조절(일시정지·배속)은 연습 모드에서만
const canDevMode = () => isPractice() || (isOnlineGame() && serverAllowsDebug);
const devActive = () => devMode.isEnabled() && canDevMode();
const timeControl = createTimeControl(() => isPractice() && devMode.isEnabled());
const settings = createSettings();
// 설정 창 (Esc): 게임 탭의 항복·메뉴로 나가기는 아래 함수로
const settingsPanel = createSettingsPanel(settings, {
  canSurrender: () => canSurrender(),
  onSurrender: () => surrenderWithConfirm(),
  canLeave: () => isPractice() || isOnlineGame(),
  onLeave: () => leaveToMenu(),
  closeShop: () => shop.isOpen() && (shop.close(), true),
  back: () => lobbyUI.back(),
  championId: () => state.players[myId]?.championId,
});
const cameraControl = createCameraControl({ camera: renderer.camera, canvas, settings, isDevMode: devActive, isMenuOpen: () => settingsPanel.isOpen() });

// 스킬 키의 실제 입력 방식: 설정값. 단, 지정할 대상이 없는 스킬(자동·자기·근접 조준)은 항상 빠른 시전
const ALWAYS_QUICK_TARGETING = ['auto', 'self', 'proximity'];
function getCastMode(skill) {
  const me = state.players[myId];
  const data = me && getSkillData(me, skill);
  if (data && ALWAYS_QUICK_TARGETING.includes(data.targeting.type)) return 'quick';
  return settings.getCastMode(skill);
}

// --- 입력 ---
// 클릭한 지점의 적 찾기: 선택 반경(selectionRadius) 안에 있는 적 중 마우스에 가장 가까운 적.
// (클릭은 넉넉하게 선택 반경, 공격 판정은 정확하게 게임플레이 반경. 실제 공격 가능 여부는 shared 로직이 다시 확인한다)
// --- 전장의 안개 ---
let seeAll = false; // [개발자] 시야 전체 보기 (연습: 이 화면에서, 온라인: 개발용 서버에 요청)
let lastView = null; // 마지막으로 그린 화면용 상태 (클릭 판정도 보이는 것만)
/** 화면용 상태: 연습 모드는 내 팀 시야로 거르고, 온라인 상태는 서버가 이미 걸렀으므로 그대로 */
function viewOf(s) {
  if (!s || isOnlineGame()) return s;
  if (seeAll) return { ...s, roster: rosterOf(s) };
  return fogView(s, s.players[myId]?.team ?? 'blue');
}
/** 시야 전체 보기 켜기/끄기 (개발자 패널) */
function setSeeAll(on) {
  seeAll = !!on;
  if (isOnlineGame()) connection.setSeeAll(seeAll);
}

function pickEnemy(wx, wy) {
  const view = (isOnlineGame() ? state : lastView) ?? state; // 보이는 것만 (전장의 안개)
  const me = view.players[myId];
  if (!me) return null;
  let best = null;
  let bestDist = Infinity;
  // 챔피언·포탑·미니언 모두 우클릭으로 평타 대상이 된다
  const units = [...Object.values(view.players), ...Object.values(view.turrets ?? {}), ...Object.values(view.minions ?? {})];
  for (const p of units) {
    const id = p.id;
    if (p.team === me.team || p.hp <= 0 || p.targetable === false) continue;
    const d = Math.hypot(p.x - wx, p.y - wy);
    if (d <= p.selectionRadius && d < bestDist) {
      best = id;
      bestDist = d;
    }
  }
  return best;
}

/** 그 지점의 유닛 (대상 정보창): 살아 있는 챔피언·미니언, 부서지지 않은 포탑 중 가장 가까운 것 */
function pickUnit(wx, wy) {
  const s = (isOnlineGame() ? hudState() : lastView) ?? hudState(); // 보이는 것만 (전장의 안개)
  let best = null;
  let bestDist = Infinity;
  const units = [...Object.values(s.players), ...Object.values(s.turrets ?? {}).filter((t) => !t.destroyed), ...Object.values(s.minions ?? {})];
  for (const u of units) {
    if (u.hp <= 0) continue;
    const d = Math.hypot(u.x - wx, u.y - wy);
    if (d <= (u.selectionRadius ?? u.gameplayRadius) && d < bestDist) {
      best = u.id;
      bestDist = d;
    }
  }
  return best;
}
let selectedId = null; // 대상 정보창에 보이는 유닛

/**
 * 경기 결과 화면 (5-2): 그리는 상태에서 경기가 끝났으면 한 번 띄운다
 * - 온라인: "메뉴로" (방에서 나감). 연습: "계속 연습"(같은 승리 조건으로 처음부터) / "메뉴로"
 */
function checkMatchEnd() {
  if (!(isPractice() || isOnlineGame())) return;
  const ended = state.match?.ended;
  if (!ended || resultShownFor === ended) return;
  resultShownFor = ended;
  // 재대결 상태는 여기서 지우지 않는다: 결과 화면이 뜨기 전에 상대의 재대결 요청이 먼저 올 수 있다
  // (예: 탭이 뒤에 있으면 브라우저가 화면 그리기를 멈춰서 결과 화면이 늦게 뜬다). 새 게임이 시작될 때 지운다
  showResultScreen();
}

// 재대결 상태 (5-3): 'none' | 'waiting'(내가 누름) | 'requested'(상대가 누름). 게임 시작(onGameStart)·메뉴로 갈 때 초기화
let rematch = 'none';
let opponentGone = false; // 경기가 끝난 뒤 상대가 나감 (재대결 불가)
let roomClosedByServer = false; // 끝난 경기를 오래 둬서 서버가 방을 닫음 (재대결 불가)

/** 결과 화면 그리기 (재대결 상태가 바뀔 때마다 다시 그린다) */
function showResultScreen() {
  const ended = state.match?.ended;
  if (!ended) return;
  const me = state.players[myId];
  const opp = Object.values(state.players).find((p) => p.id !== myId);
  const result = ended.winner === null ? 'draw' : ended.winner === me?.team ? 'victory' : 'defeat';
  const t = Math.max(0, Math.floor(ended.time ?? state.time));
  const time = `${Math.floor(t / 60)}분 ${t % 60}초`;
  const row = (p) => ({
    name: p?.name ?? '',
    team: p?.team ?? 'red',
    kills: p?.kills ?? 0,
    deaths: p?.deaths ?? 0,
    cs: p?.cs ?? 0,
    level: p?.level ?? 1,
    gold: Math.floor(p?.gold ?? 0),
    dealt: Math.round(p?.damageDealt ?? 0),
    taken: Math.round(p?.damageTaken ?? 0),
  });
  const toMenu = () => {
    if (isOnlineGame()) connection.leaveRoom();
    resultShownFor = null;
    rematch = 'none';
    mode = 'menu';
    lobbyUI.showMenu();
  };
  let buttons;
  let note = '';
  if (isPractice()) {
    const again = () => {
      resetGame();
      cameraControl.snapToPlayer();
      lobbyUI.hide();
    };
    buttons = [['계속 연습', again], ['메뉴로', toMenu]];
  } else {
    if (roomClosedByServer) note = '방이 닫혔어요 (경기가 끝나고 5분이 지났어요)';
    else if (opponentGone) note = '상대가 나갔습니다';
    else if (rematch === 'waiting') note = '상대를 기다리는 중…';
    else if (rematch === 'requested') note = '상대가 재대결을 원해요';
    const rematchBtn =
      rematch === 'waiting'
        ? ['재대결 취소', () => { rematch = 'none'; connection.cancelRematch(); showResultScreen(); }]
        : [rematch === 'requested' && !opponentGone && !roomClosedByServer ? '재대결 수락' : '재대결', () => connection.rematch(), { disabled: opponentGone || roomClosedByServer }];
    buttons = [rematchBtn, ['메뉴로', toMenu]];
  }
  lobbyUI.showResult({ result, reason: matchReasonText(ended.reason), time, stats: { me: row(me), opponent: row(opp) }, note, buttons });
}

/** 항복할 수 있는지 (5-3): 게임 중, 카운트다운이 끝났고, 경기가 끝나지 않았을 때 */
function canSurrender() {
  if (!(isPractice() || isOnlineGame())) return false;
  if (onlineCountdown() > 0) return false;
  return !hudState().match?.ended;
}

/** 메뉴로 나가기 (설정 창 게임 탭). 온라인 경기가 끝나기 전이면 확인 (나가면 패배, 5-3) */
function leaveToMenu() {
  const leave = () => {
    if (isOnlineGame()) connection.leaveRoom();
    resultShownFor = null;
    mode = 'menu';
    lobbyUI.showMenu();
  };
  if (isOnlineGame() && !hudState().match?.ended) {
    lobbyUI.confirm('메뉴로 나갈까요?', '경기가 끝나기 전이라 패배 처리돼요', leave, backToConfirmOrigin, '나가기');
    return;
  }
  leave();
}

/** 항복 (5-3, 설정 창 게임 탭): 확인 → 상대 승리 */
function surrenderWithConfirm() {
  if (!canSurrender()) return;
  lobbyUI.confirm('정말 항복할까요?', '상대의 승리로 끝나요', () => {
    sendInput({ type: 'surrender' });
    backToConfirmOrigin();
  }, backToConfirmOrigin, '항복');
}

/** 확인 창을 닫고 원래 화면으로 (결과 화면이 떠 있었으면 결과 화면) */
function backToConfirmOrigin() {
  if (resultShownFor) showResultScreen();
  else lobbyUI.hide();
}

/** 확인 창을 닫고 게임 화면으로 */
function backToGame() {
  lobbyUI.hide();
}

/** 온라인 시작 카운트다운 남은 초 (없으면 0) */
const onlineCountdown = () => (isOnlineGame() ? latestState?.countdown ?? 0 : 0);

/** 지금 막혀 있는 입력인지: 시작 카운트다운·귀환 준비 동작 중에는 스킬 찍기·상점(과 개발자 입력)만 된다 (판정은 shared가 한다) */
function inputBlocked(input) {
  if (input.type === 'levelSkill' || input.type === 'debug' || SHOP_INPUTS.includes(input.type)) return false;
  if (onlineCountdown() > 0) return true;
  if (input.type === 'surrender') return false; // 항복은 귀환 준비 동작 중에도 된다
  const me = hudState().players[myId];
  return !!me && isRecallWindup(me);
}

function sendInput(input) {
  // 막힌 입력은 보내지 않는다 (서버·연습 로직도 버린다)
  if (inputBlocked(input)) return;
  // 온라인: 입력만 서버로 (보낸 사람은 서버가 정한다). 연습: 다음 틱에 브라우저에서 처리
  if (isOnlineGame()) connection.sendInput(predictor.stamp(input, nowSec()));
  else pendingInputs.push({ ...input, playerId: myId });
}

/** 연습 상태 처음부터. rule: 승리 조건 (기본: 지금 고른 것 유지) */
function resetGame(rule = state.match?.rule) {
  if (!isPractice() && mode !== 'menu') return; // 온라인에서는 초기화 없음
  myId = PRACTICE_ID;
  state = createInitialState(rule);
  prevState = state;
  pendingInputs = [];
  resultShownFor = null;
  selectedId = null;
  renderer.killFeed.clear();
}

/** 상대 ID: 연습은 허수아비, 온라인은 다른 플레이어 */
function opponentId() {
  for (const id in state.players) if (id !== myId) return id;
  return null;
}

const statPanel = createStatPanel({
  getState: () => state,
  getMyId: () => myId,
  getOpponentId: opponentId,
  onInput: sendInput,
  timeControl,
  onReset: () => resetGame(),
  // [개발용] 온라인 게임 중 내 연결에 인위적 지연 (개발용 서버에서만)
  // [개발자] 전장의 안개 끄기: 연습은 이 화면에서, 온라인은 개발용 서버에서만
  fogControl: {
    available: () => isPractice() || (isOnlineGame() && serverAllowsDebug),
    get: () => seeAll,
    set: (on) => setSeeAll(on),
  },
  lagControl: {
    available: () => isOnlineGame() && serverAllowsDebug,
    get: () => connection.lag(),
    set: (ms, jitter) => connection.setLag(ms, jitter),
  },
});

// 상점 (P): 게임 화면에서만. 결과 화면·메뉴로 가면 닫힌다 (render)
const shop = createShop({ onInput: sendInput });
const inGameScreen = () => (isPractice() || isOnlineGame()) && lobbyUI.current === 'hidden';

const inputControl = setupInput(canvas, {
  screenToWorld: (sx, sy) => renderer.camera.screenToWorld(sx, sy),
  pickEnemy,
  getDummyArmor: () => state.players.dummy?.armor,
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
    const id = hudState().players[myId]?.items?.[slot];
    return getItem(id)?.use ? id : null;
  },
  // 대상 정보창
  pickUnit,
  onSelect: (id) => (selectedId = id),
  // 쿨타임이 선입력 허용 시간(queueTime)보다 많이 남았으면 범위 표시를 띄우지 않는다
  canAim(skill) {
    const me = hudState().players[myId];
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
  step(dt) {
    // 연습 모드가 아니면 게임을 진행하지 않는다 (시작 화면·온라인 매칭 중)
    if (!isPractice()) {
      pendingInputs = [];
      return;
    }
    prevState = state;
    state = update(state, pendingInputs, dt);
    pendingInputs = [];
    handleEvents(viewOf(state).events); // 전장의 안개: 안 보이는 곳의 피해 숫자 등은 띄우지 않는다
  },
  render(alpha) {
    // 온라인: 버퍼에서 "추정 서버 시각 − 50~100ms" 시점의 두 상태를 골라 보간해서 그린다.
    // 이벤트(피해 숫자 등)도 그 상태가 화면에 그려지는 순간에 띄운다
    let drawAlpha = alpha;
    let net = null;
    if (isOnlineGame()) {
      const s = netBuffer.sample(nowSec());
      if (s) {
        prevState = s.prev;
        state = s.curr;
        drawAlpha = s.alpha;
        // 내 캐릭터: 예측한 위치로 바꿔 그린다 (카메라·체력바·미니맵도 이 위치를 쓴다)
        const me = state.players[myId];
        if (me) {
          const pos = predictor.sample(myId, nowSec(), lerpPlayerPos(prevState.players[myId], me, drawAlpha), settings.getPrediction());
          const moved = (st) => (st.players[myId] ? { ...st, players: { ...st.players, [myId]: { ...st.players[myId], ...pos } } } : st);
          prevState = moved(prevState);
          state = moved(state);
        }
        const wasCounting = (latestState?.countdown ?? 0) > 0;
        latestState = s.latest;
        if (wasCounting && !(latestState.countdown > 0)) renderer.banner.show('시작!', '#ffd84a'); // 카운트다운 끝
        handleEvents(s.events);
      }
      net = { ...netBuffer.stats(nowSec()), predict: predictor.stats(nowSec()) };
    }
    lastDrawAlpha = drawAlpha;
    statPanel.update(devActive());
    // 전장의 안개: 연습 모드는 여기서 내 팀 시야로 거른다 (온라인은 서버가 이미 거른 상태)
    const view = viewOf(state);
    const prevView = viewOf(prevState);
    lastView = view;
    renderer.render(prevView, view, drawAlpha, myId, { attackMoveMode: inputControl.isAttackMoveMode(), devMode: devActive(), canDevMode: canDevMode(), time: timeControl.status(), aim: inputControl.getAim(), cameraControl, net, hud: isOnlineGame() ? latestState?.players[myId] : null, ping: isOnlineGame() ? connection.ping() : undefined, notice: isOnlineGame() ? onlineNotice() : null, countdown: onlineCountdown() > 0 ? { remaining: onlineCountdown(), players: latestState.roster ?? latestState.players, rule: latestState.match?.rule } : null, matchState: isOnlineGame() ? latestState : view, fogOff: seeAll, scoreboard: inputControl.isScoreboardOpen(), targetId: selectedId, goal: shop.goal() });
    // 대상이 사라지면(미니언 죽음·포탑 파괴·게임이 바뀜) 정보창을 닫는다
    if (selectedId && !findUnit(isOnlineGame() ? hudState() : view, selectedId)) selectedId = null;
    checkMatchEnd();
    shop.update(inGameScreen() ? hudState().players[myId] ?? null : null, state.map, hudState().time);
  },
});

/** 온라인 게임 중 화면 위쪽 안내 (재접속 관련). 없으면 null */
function onlineNotice() {
  if (reconnecting) return '연결이 끊겼습니다 · 다시 연결하는 중…';
  if (opponentOfflineUntil !== null) {
    const left = Math.max(0, Math.ceil((opponentOfflineUntil - performance.now()) / 1000));
    return `상대 연결 끊김 · 재접속 대기 ${left}초`;
  }
  return null;
}

/** 이벤트 → 화면 효과 (연습·온라인 공통) */
function handleEvents(events) {
  if (devLog) for (const ev of events) if (devLog.events.length < 5000) devLog.events.push(ev);
  const unit = (id) => state.players[id] ?? state.turrets?.[id] ?? state.minions?.[id] ?? prevState.minions?.[id];
  const isChampion = (id) => !!state.players[id];
  for (const ev of events) {
    const target = unit(ev.targetId);
    // 챔피언이 끼지 않은 피해(미니언끼리, 포탑 ↔ 미니언)는 숫자를 띄우지 않는다 (너무 많아서)
    if (ev.type === 'damage' && !isChampion(ev.targetId) && !isChampion(ev.sourceId)) continue;
    if (ev.type === 'damage' && target) {
      renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 40 });
    }
    if (ev.type === 'itemFx') renderer.itemFx.add(ev);
    if (ev.type === 'spellBlocked' && target) renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 40 });
    if (ev.type === 'manaRestore' && target && ev.amount > 0) {
      renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 40 });
    }
    if (ev.type === 'heal' && target && ev.amount >= 1) {
      renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 40 });
    }
    // 내 골드(막타한 미니언 자리)·레벨업
    if (ev.type === 'gold' && ev.targetId === myId) renderer.damageNumbers.add(ev, { x: ev.x, y: ev.y + (ev.plate ? 10 : -50) });
    if (ev.type === 'plateBroken') renderer.plateEffects.add(ev); // 포탑 방패 깨짐
    if (ev.type === 'levelUp' && target) renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 60 });
    // 챔피언 처치·포탑 파괴: 오른쪽 위 처치 알림 (UI-2), 내가 처치했거나 처치당했으면 가운데에도 크게
    renderer.killFeed.add(ev, state);
    if (ev.type === 'championKill') {
      if (ev.killerId === myId) renderer.banner.show('적을 처치했습니다!', '#ffd84a');
      else if (ev.victimId === myId) renderer.banner.show(ev.killerId ? '처치당했습니다' : '처형당했습니다', '#ff8080');
    }
    if (ev.type === 'turretDestroyed') {
      const t = state.turrets?.[ev.turretId];
      const mine = t && t.team === state.players[myId]?.team;
      renderer.banner.show(`${t?.team === 'blue' ? '파랑' : '빨강'} 포탑 파괴!`, mine ? '#ff8080' : '#9fd0ff');
    }
    // 내가 부활하면 카메라를 내 캐릭터로 (자유 카메라 모드여도)
    if (ev.type === 'respawn' && ev.targetId === myId) cameraControl.snapToPlayer();
    if (ev.type === 'flash') renderer.flashEffects.add(ev);
    // 귀환 도착: 시작 지점에 빛, 내가 도착했으면 카메라를 내 캐릭터로 (자유 카메라 모드여도)
    if (ev.type === 'recallDone') {
      renderer.recallArrivals.add(ev, state.players[ev.targetId]?.team);
      if (ev.targetId === myId) cameraControl.snapToPlayer();
    }
    renderer.combatLog.add(ev, state);
  }
}

// --- 시작 화면과 온라인 매칭 (4-1) ---
const lobbyUI = createLobbyUI({
  // 닉네임 (5-1)
  getNickname: loadNickname,
  onNameChange(name) {
    connection.setName(name);
  },
  onPractice() {
    mode = 'menu';
    resetGame('free'); // 연습 모드는 자유 대전으로 시작 (개발자 패널에서 바꿀 수 있음)
    mode = 'practice';
    cameraControl.snapToPlayer();
    lobbyUI.hide();
  },
  onMenu: () => leaveToMenu(),
  onOnline() {
    if (!connection.isConnected()) return;
    mode = 'online';
    connection.joinQueue();
    lobbyUI.showWaiting();
  },
  // 방 목록 (4-6)
  onRoomList() {
    if (!connection.isConnected()) return;
    mode = 'online';
    lobbyUI.showRoomList();
    connection.listRooms();
  },
  onBack() {
    mode = 'menu';
    lobbyUI.showMenu();
  },
  onCreateRoom(name, password, rule) {
    connection.createRoom(name, password, rule);
  },
  onJoinRoom(roomId, password) {
    connection.joinRoom(roomId, password);
  },
  onCloseRoom() {
    connection.closeRoom();
    lobbyUI.showRoomList();
    connection.listRooms();
  },
  onCancelQueue() {
    connection.leaveQueue();
    mode = 'menu';
    lobbyUI.showMenu();
  },
  onLeaveRoom() {
    connection.leaveRoom();
    mode = 'menu';
    lobbyUI.showMenu();
  },
});

const connection = createConnection({
  onNameSet(me) {
    lobbyUI.setMe(me);
  },
  onWelcome(me) {
    lobbyUI.setMe(me);
    // 게임 중에 끊겼다가 다시 연결됐는데 서버가 원래 자리를 못 찾으면(기다림 시간이 지났거나 서버가 다시 켜짐) 시작 화면으로
    if (!me.resumed && (reconnecting || isOnlineGame())) {
      reconnecting = false;
      opponentOfflineUntil = null;
      mode = 'menu';
      lobbyUI.showMenu();
      lobbyUI.toast('게임에 다시 들어가지 못했습니다');
    }
  },
  onOpponentDisconnected(data) {
    opponentOfflineUntil = performance.now() + (data.graceSeconds ?? 30) * 1000;
  },
  onOpponentReconnected() {
    opponentOfflineUntil = null;
    renderer.banner.show('상대가 다시 접속했습니다', '#9fd0ff');
  },
  onMatchFound(data) {
    if (mode !== 'online') return;
    lobbyUI.showRoom(data);
  },
  onRoomList: (data) => lobbyUI.setRooms(data.rooms),
  onRoomCreated(data) {
    if (mode !== 'online') return;
    lobbyUI.showHosting(data.room);
  },
  onJoinFailed(data) {
    const why = { wrongPassword: '비밀번호가 틀렸습니다', playing: '이미 시작된 방입니다', notFound: '없어진 방입니다', busy: '지금은 들어갈 수 없습니다' };
    lobbyUI.toast(why[data.reason] ?? '방에 들어가지 못했습니다');
  },
  onCreateFailed(data) {
    lobbyUI.toast(data.reason === 'tooMany' ? '열린 방이 너무 많습니다. 잠시 뒤에 다시 해 주세요' : '지금은 방을 만들 수 없습니다');
  },
  onConnectRefused(data) {
    lobbyUI.toast(data?.reason === 'full' ? '서버에 사람이 너무 많아 접속할 수 없어요' : '같은 곳에서 너무 많이 접속했어요 (창을 몇 개 닫아 주세요)', 5000);
  },
  // 서버가 방을 닫음 (서버 안정성)
  onRoomError() {
    // 게임 진행 중 서버 오류: 그 방만 닫혔다 → 메뉴로
    if (!isOnlineGame() && mode !== 'online') return;
    resultShownFor = null;
    mode = 'menu';
    lobbyUI.showMenu();
    lobbyUI.toast('게임에 문제가 생겨 방을 닫았어요', 4000);
  },
  onRoomClosed() {
    // 끝난 경기를 오래 둠: 결과 화면은 그대로, 재대결만 끈다
    roomClosedByServer = true;
    rematch = 'none';
    if (resultShownFor) showResultScreen();
  },
  // 재대결 (5-3)
  onRematchWaiting() {
    rematch = 'waiting';
    if (resultShownFor) showResultScreen();
  },
  onRematchRequested() {
    if (rematch !== 'waiting') rematch = 'requested';
    if (resultShownFor) showResultScreen();
  },
  onRematchCanceled() {
    if (rematch === 'requested') rematch = 'none';
    if (resultShownFor) showResultScreen();
  },
  onGameStart(data) {
    // 재접속(resumed)이면 새로고침 직후 시작 화면이어도 바로 그 게임으로 들어간다. 재대결이면 게임 중에 새 게임이 온다
    if (mode !== 'online' && mode !== 'onlineGame' && !data.resumed) return;
    rematch = 'none';
    opponentGone = false;
    roomClosedByServer = false;
    selectedId = null;
    renderer.killFeed.clear();
    if (seeAll && data.allowDebug) connection.setSeeAll(true); // 새 게임에도 시야 전체 보기 유지 (개발용 서버)
    reconnecting = false;
    opponentOfflineUntil = null;
    resultShownFor = null;
    myId = data.you.id;
    onlineMap = data.map;
    serverAllowsDebug = !!data.allowDebug;
    state = hydrateSnapshot(data.state, onlineMap);
    prevState = state;
    netBuffer.reset();
    netBuffer.push(state, nowSec());
    predictor.reset(state.mine?.ack);
    predictor.push(state, myId, nowSec(), (connection.ping() ?? 0) / 1000);
    latestState = state;
    pendingInputs = [];
    mode = 'onlineGame';
    cameraControl.snapToPlayer(); // 자유 모드여도 내 진영(빨강이면 빨강 시작 지점)에서 시작
    lobbyUI.hide();
    lobbyUI.toast(data.resumed ? '게임에 다시 접속했습니다' : `게임 시작 · ${data.you.team === 'blue' ? '파랑' : '빨강'} 팀`, 2000);
  },
  onState(snap) {
    if (!isOnlineGame()) return;
    const received = hydrateSnapshot(snap, onlineMap);
    netBuffer.push(received, nowSec()); // 그리는 건 render에서 (보간)
    predictor.push(received, myId, nowSec(), (connection.ping() ?? 0) / 1000);
    if (devLog) devLog.hpByTick[snap.tick] = Object.fromEntries(Object.entries(snap.players).map(([id, p]) => [id, p.hp]));
  },
  onOpponentLeft(data) {
    opponentOfflineUntil = null;
    if (isOnlineGame() && data?.final?.match?.ended) {
      // 상대가 나감·연결 끊김 (5-3): 서버가 보낸 마지막 상태로 결과 화면 (경기가 안 끝났으면 내 승리로 끝나 있다)
      opponentGone = true;
      state = hydrateSnapshot(data.final, onlineMap);
      prevState = state;
      latestState = state;
      netBuffer.reset();
      netBuffer.push(state, nowSec());
      if (resultShownFor) showResultScreen(); // 이미 결과 화면이면 "상대가 나갔습니다"만 표시
      return;
    }
    if (resultShownFor) return; // 경기가 끝난 뒤에는 결과 화면을 그대로 둔다
    if (mode !== 'online' && !isOnlineGame()) return;
    mode = 'menu';
    lobbyUI.showMenu();
    lobbyUI.toast('상대가 나갔습니다');
  },
  onDisconnect() {
    lobbyUI.setMe(null);
    // 게임 중이면 그대로 두고 다시 연결을 기다린다 (socket.io가 자동으로 다시 연결하고, 서버가 30초 동안 자리를 지킨다)
    if (isOnlineGame()) {
      reconnecting = true;
      return;
    }
    if (mode === 'online') {
      mode = 'menu';
      lobbyUI.showMenu();
      lobbyUI.toast('서버 연결이 끊겼습니다');
    }
  },
});

// 개발용 기록 (자동 확인용): 화면에 띄운 이벤트, 받은 상태의 틱별 체력
const devLog = import.meta.env.DEV ? { events: [], hpByTick: {} } : null;

// 개발용: 브라우저 콘솔에서 상태 확인 (window.__game.state)
if (import.meta.env.DEV) {
  window.__game = { get state() { return state; }, get prevState() { return prevState; }, get alpha() { return lastDrawAlpha; }, get mode() { return mode; }, get ping() { return connection.ping(); }, get net() { return { ...netBuffer.stats(nowSec()), predict: predictor.stats(nowSec()) }; }, get myId() { return myId; }, get camera() { return renderer.camera; }, get selectedId() { return selectedId; }, log: devLog };
  window.__cam = renderer.camera;
  window.__aim = () => inputControl.getAim()?.skill ?? null;
}
