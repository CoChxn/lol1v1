// 경기 결과 화면, 재대결, 항복, 메뉴로 나가기
import { matchReasonText } from '@lol1v1/shared';
import { game, parts, hudState, isOnlineGame, isPractice, onlineCountdown } from './state.js';
import { resetGame } from './practice.js';
import { sendInput } from './commands.js';

/**
 * 경기 결과 화면 (5-2): 그리는 상태에서 경기가 끝났으면 한 번 띄운다
 * - 온라인: "메뉴로" (방에서 나감). 연습: "계속 연습"(같은 승리 조건으로 처음부터) / "메뉴로"
 */
export function checkMatchEnd() {
  if (!(isPractice() || isOnlineGame())) return;
  const ended = game.state.match?.ended;
  if (!ended || game.resultShownFor === ended) return;
  game.resultShownFor = ended;
  // 재대결 상태는 여기서 지우지 않는다: 결과 화면이 뜨기 전에 상대의 재대결 요청이 먼저 올 수 있다
  // (예: 탭이 뒤에 있으면 브라우저가 화면 그리기를 멈춰서 결과 화면이 늦게 뜬다). 새 게임이 시작될 때 지운다
  showResultScreen();
}

// 재대결 상태 (5-3): 서버 연결(online.js)이 바꾼다
export const rematch = {
  status: 'none', // 'none' | 'waiting'(내가 누름) | 'requested'(상대가 누름). 게임 시작(onGameStart)·메뉴로 갈 때 초기화
  opponentGone: false, // 경기가 끝난 뒤 상대가 나감 (재대결 불가)
  roomClosed: false, // 끝난 경기를 오래 둬서 서버가 방을 닫음 (재대결 불가)
};

/** 결과 화면이 떠 있으면 다시 그린다 */
export function refreshResult() {
  if (game.resultShownFor) showResultScreen();
}

/** 결과 화면 그리기 (재대결 상태가 바뀔 때마다 다시 그린다) */
export function showResultScreen() {
  const ended = game.state.match?.ended;
  if (!ended) return;
  const me = game.state.players[game.myId];
  const opp = Object.values(game.state.players).find((p) => p.id !== game.myId);
  const result = ended.winner === null ? 'draw' : ended.winner === me?.team ? 'victory' : 'defeat';
  const t = Math.max(0, Math.floor(ended.time ?? game.state.time));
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
    if (isOnlineGame()) parts.connection.leaveRoom();
    game.resultShownFor = null;
    rematch.status = 'none';
    game.mode = 'menu';
    parts.lobbyUI.showMenu();
  };
  let buttons;
  let note = '';
  if (isPractice()) {
    const again = () => {
      resetGame();
      parts.cameraControl.snapToPlayer();
      parts.lobbyUI.hide();
    };
    buttons = [['계속 연습', again], ['메뉴로', toMenu]];
  } else {
    if (rematch.roomClosed) note = '방이 닫혔어요 (경기가 끝나고 5분이 지났어요)';
    else if (rematch.opponentGone) note = '상대가 나갔습니다';
    else if (rematch.status === 'waiting') note = '상대를 기다리는 중…';
    else if (rematch.status === 'requested') note = '상대가 재대결을 원해요';
    const rematchBtn =
      rematch.status === 'waiting'
        ? ['재대결 취소', () => { rematch.status = 'none'; parts.connection.cancelRematch(); showResultScreen(); }]
        : [rematch.status === 'requested' && !rematch.opponentGone && !rematch.roomClosed ? '재대결 수락' : '재대결', () => parts.connection.rematch(), { disabled: rematch.opponentGone || rematch.roomClosed }];
    buttons = [rematchBtn, ['메뉴로', toMenu]];
  }
  parts.lobbyUI.showResult({ result, reason: matchReasonText(ended.reason), time, stats: { me: row(me), opponent: row(opp) }, note, buttons });
}

/** 항복할 수 있는지 (5-3): 게임 중, 카운트다운이 끝났고, 경기가 끝나지 않았을 때 */
export function canSurrender() {
  if (!(isPractice() || isOnlineGame())) return false;
  if (onlineCountdown() > 0) return false;
  return !hudState().match?.ended;
}

/** 메뉴로 나가기 (설정 창 게임 탭). 온라인 경기가 끝나기 전이면 확인 (나가면 패배, 5-3) */
export function leaveToMenu() {
  const leave = () => {
    if (isOnlineGame()) parts.connection.leaveRoom();
    game.resultShownFor = null;
    game.mode = 'menu';
    parts.lobbyUI.showMenu();
  };
  if (isOnlineGame() && !hudState().match?.ended) {
    parts.lobbyUI.confirm('메뉴로 나갈까요?', '경기가 끝나기 전이라 패배 처리돼요', leave, backToConfirmOrigin, '나가기');
    return;
  }
  leave();
}

/** 항복 (5-3, 설정 창 게임 탭): 확인 → 상대 승리 */
export function surrenderWithConfirm() {
  if (!canSurrender()) return;
  parts.lobbyUI.confirm('정말 항복할까요?', '상대의 승리로 끝나요', () => {
    sendInput({ type: 'surrender' });
    backToConfirmOrigin();
  }, backToConfirmOrigin, '항복');
}

/** 확인 창을 닫고 원래 화면으로 (결과 화면이 떠 있었으면 결과 화면) */
function backToConfirmOrigin() {
  if (game.resultShownFor) showResultScreen();
  else parts.lobbyUI.hide();
}

