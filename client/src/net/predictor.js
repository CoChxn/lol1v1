// 내 캐릭터 이동 예측 (온라인 반응 빠르게 2단계). 화면·소켓과 분리된 순수 로직이다 (client/scripts/check.js에서 검사).
//
// - 보내는 입력마다 번호(seq)를 붙인다. 서버는 상태에 "여기까지 처리했다"는 번호(mine.ack)를 넣어 준다
// - 그릴 때마다: 가장 최근 상태에서 시작해, 아직 처리되지 않은 입력을 넣고 "지금"까지 계산한다 (shared/predict.js)
// - "지금"이 서버 시각으로 언제인지(clock)는 입력을 보낸 시각과 그 입력이 처리된 서버 시각의 차이로 잰다.
//   → 내가 클릭한 순간 = 서버가 그 클릭을 처리하는 순간으로 맞춰진다
// - 새 상태가 와서 계산이 달라지면 차이를 짧은 시간에 걸쳐 부드럽게 없앤다. 차이가 크면(점멸·귀환·부활) 바로 옮긴다
import { predictPosition, PREDICTED_INPUTS, TICK_DT } from '@lol1v1/shared';

const MAX_AHEAD = 0.5; // 이보다 더 앞서 계산하지 않는다 (초). 연결이 끊기면 여기서 멈춘다
const SMOOTH_TIME = 0.07; // 차이를 없애는 빠르기 (초)
const SNAP_DISTANCE = 200; // 차이가 이보다 크면 바로 옮긴다

export function createPredictor() {
  let seq = 0;
  let sent = []; // 아직 처리되지 않은 입력 [{ seq, at(내 시각), input }]
  let base = null; // 가장 최근 상태
  let clock = null; // 서버 시각 − 내 시각 (내 입력이 처리되는 시각 기준)
  let measured = false; // clock을 입력으로 재 봤는지 (아니면 핑으로 어림)
  let err = { x: 0, y: 0 }; // 화면 위치 − 계산한 위치
  let shown = null; // 마지막으로 그린 위치
  let predicting = false;
  let lastSample = null;

  const setErr = (from, to) => {
    err = { x: from.x - to.x, y: from.y - to.y };
    if (Math.hypot(err.x, err.y) > SNAP_DISTANCE) err = { x: 0, y: 0 };
  };

  function predictAt(id, now) {
    if (!base) return null;
    const inputs = sent.filter((s) => PREDICTED_INPUTS.includes(s.input.type)).map((s) => ({ at: s.at + clock - base.time, input: s.input }));
    const duration = Math.min(Math.max(now + clock - base.time, 0), MAX_AHEAD);
    return predictPosition(base, id, inputs, duration);
  }

  return {
    /** 새 게임·재접속. ack: 서버가 마지막으로 받은 번호 (이어서 센다) */
    reset(ack = 0) {
      seq = ack;
      sent = [];
      base = null;
      clock = null;
      measured = false;
      err = { x: 0, y: 0 };
      shown = null;
      predicting = false;
      lastSample = null;
    },

    /** 보낼 입력에 번호를 붙이고 기억한다 */
    stamp(input, now) {
      seq += 1;
      sent.push({ seq, at: now, input });
      return { ...input, seq };
    },

    /** 서버 상태를 받음 (맵까지 채운 상태). ping: 초, 모르면 0 */
    push(state, id, now, ping = 0) {
      if (base && state.time <= base.time) return;
      const before = predicting ? predictAt(id, now) : null;
      base = state;
      const ack = state.mine?.ack ?? 0;
      const done = sent.filter((s) => s.seq <= ack).pop();
      if (done) {
        const c = state.time - TICK_DT - done.at; // 이 틱이 시작할 때 처리됐다
        if (!measured) clock = c;
        else clock += (c - clock) * (Math.abs(c - clock) > 0.05 ? 0.5 : 0.2);
        measured = true;
      } else if (!measured) {
        clock = state.time - now + ping + TICK_DT / 2;
      }
      // 처리된 입력, 그리고 서버가 받지 못한 채 너무 오래된 입력은 버린다
      sent = sent.filter((s) => s.seq > ack && s.at + clock > base.time - MAX_AHEAD);
      const after = before && predictAt(id, now);
      if (after) setErr({ x: before.x + err.x, y: before.y + err.y }, after);
    },

    /**
     * 지금 그릴 내 위치
     * @param {{ x: number, y: number }} normal  예측하지 않을 때의 위치 (보간)
     * @param {boolean} enabled  설정에서 켰는지
     */
    sample(id, now, normal, enabled = true) {
      const p = enabled ? predictAt(id, now) : null;
      const dt = lastSample === null ? 0 : Math.max(0, now - lastSample);
      lastSample = now;
      const goal = p ?? normal;
      if (predicting !== !!p && shown) setErr(shown, goal); // 예측을 시작하거나 끝낼 때도 이어지게
      predicting = !!p;
      const k = Math.exp(-dt / SMOOTH_TIME);
      err = { x: err.x * k, y: err.y * k };
      shown = { x: goal.x + err.x, y: goal.y + err.y };
      return shown;
    },

    /** 개발자 모드 표시용 */
    stats: (now) => ({
      on: predicting,
      aheadMs: predicting ? Math.round(Math.min(Math.max(now + clock - base.time, 0), MAX_AHEAD) * 1000) : 0,
      waiting: sent.length,
      error: Math.round(Math.hypot(err.x, err.y)),
    }),
  };
}
