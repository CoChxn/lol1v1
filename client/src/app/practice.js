// 연습 모드: 혼자 허수아비와. 게임 로직을 브라우저에서 실행한다
import { update } from '@lol1v1/shared';
import { game, parts, PRACTICE_ID, createInitialState, isPractice, viewOf } from './state.js';
import { handleEvents } from './events.js';

/** 연습 상태 처음부터. rule: 승리 조건 (기본: 지금 고른 것 유지) */
export function resetGame(rule = game.state.match?.rule) {
  if (!isPractice() && game.mode !== 'menu') return; // 온라인에서는 초기화 없음
  game.myId = PRACTICE_ID;
  game.state = createInitialState(rule);
  game.prevState = game.state;
  game.pendingInputs = [];
  game.resultShownFor = null;
  game.selectedId = null;
  parts.renderer.killFeed.clear();
}

/** 한 틱 진행. 연습 모드가 아니면 게임을 진행하지 않는다 (시작 화면·온라인 매칭 중) */
export function stepPractice(dt) {
  if (!isPractice()) {
    game.pendingInputs = [];
    return;
  }
  game.prevState = game.state;
  game.state = update(game.state, game.pendingInputs, dt);
  game.pendingInputs = [];
  handleEvents(viewOf(game.state).events); // 전장의 안개: 안 보이는 곳의 피해 숫자 등은 띄우지 않는다
}

/** 시작 화면 → 연습 모드 */
export function startPractice() {
  game.mode = 'menu';
  resetGame('free'); // 연습 모드는 자유 대전으로 시작 (개발자 패널에서 바꿀 수 있음)
  game.mode = 'practice';
  parts.cameraControl.snapToPlayer();
  parts.lobbyUI.hide();
}
