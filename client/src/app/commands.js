// 입력 보내기: 온라인이면 서버로, 연습이면 다음 틱에 브라우저에서 처리
import { SHOP_INPUTS, isRecallWindup } from '@lol1v1/shared';
import { game, parts, hudState, isOnlineGame, nowSec, onlineCountdown } from './state.js';
import { predictor } from './online.js';

/** 지금 막혀 있는 입력인지: 시작 카운트다운·귀환 준비 동작 중에는 스킬 찍기·상점(과 개발자 입력)만 된다 (판정은 shared가 한다) */
export function inputBlocked(input) {
  if (input.type === 'levelSkill' || input.type === 'debug' || SHOP_INPUTS.includes(input.type)) return false;
  if (onlineCountdown() > 0) return true;
  if (input.type === 'surrender') return false; // 항복은 귀환 준비 동작 중에도 된다
  const me = hudState().players[game.myId];
  return !!me && isRecallWindup(me);
}

export function sendInput(input) {
  // 막힌 입력은 보내지 않는다 (서버·연습 로직도 버린다)
  if (inputBlocked(input)) return;
  // 온라인: 입력만 서버로 (보낸 사람은 서버가 정한다). 연습: 다음 틱에 브라우저에서 처리
  if (isOnlineGame()) parts.connection.sendInput(predictor.stamp(input, nowSec()));
  else game.pendingInputs.push({ ...input, playerId: game.myId });
}
