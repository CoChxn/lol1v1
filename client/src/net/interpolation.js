// 스냅샷 보간 (4-3). 서버가 보낸 상태를 모아 두고, "추정한 지금 서버 시각 − delay" 시점을 그린다.
// 화면·소켓과 분리된 순수 로직이다 (client/scripts/check.js에서 검사).
//
// - push(state, now): 받은 상태를 서버 시각(state.time)과 함께 보관한다. now: 내 컴퓨터 시각(초)
// - sample(now): 그릴 두 상태 { prev, curr, alpha }와, 이번에 화면에 도달한 상태들의 이벤트를 돌려준다
//   · 그리는 시점(renderTime)은 거꾸로 가지 않는다
//   · 새 상태가 늦으면 가장 최근 상태에서 멈춘다 (앞으로 예상해서 그리지 않음)
//   · 너무 뒤처지면(maxBehind) 최신 상태 근처로 바로 맞춘다
// - 서버 시각 추정: (상태의 서버 시각 − 받은 시각) 차이를 부드럽게 따라간다.
//   빨리 도착한 상태(차이가 큰 쪽)는 빠르게, 늦게 도착한 상태는 천천히 반영해서 들쭉날쭉한 도착에 흔들리지 않게 한다.

export const INTERP_DELAY = 0.1; // 초

export function createSnapshotBuffer({ delay = INTERP_DELAY, keep = 1, maxBehind = 0.5 } = {}) {
  let snaps = []; // [{ time, state }] 서버 시각 순서
  let offset = null; // 추정: 서버 시각 − 내 시각
  let renderTime = null;
  let processedTime = -Infinity; // 이벤트를 보낸 마지막 상태의 서버 시각
  let lastArrival = null;
  let arrivalGap = 0; // 최근 도착 간격 (표시용, 부드럽게)

  return {
    push(state, now) {
      const time = state.time;
      if (snaps.length && time <= snaps[snaps.length - 1].time) {
        // 순서가 뒤바뀌어 온 상태: 제자리에 끼워 넣는다 (같은 시각이면 버린다)
        if (snaps.some((s) => s.time === time)) return;
        snaps.push({ time, state });
        snaps.sort((a, b) => a.time - b.time);
      } else {
        snaps.push({ time, state });
      }
      const newest = snaps[snaps.length - 1].time;
      snaps = snaps.filter((s) => s.time >= newest - keep);

      const o = time - now;
      if (offset === null) offset = o;
      else offset += (o - offset) * (o > offset ? 0.5 : 0.05);

      if (lastArrival !== null) arrivalGap += (now - lastArrival - arrivalGap) * 0.2;
      lastArrival = now;
    },

    /** 그릴 두 상태와 이번에 화면에 도달한 이벤트. 상태가 하나도 없으면 null */
    sample(now) {
      if (!snaps.length) return null;
      const newest = snaps[snaps.length - 1];
      const oldest = snaps[0];
      const target = now + offset - delay;
      if (renderTime === null || target - renderTime > maxBehind || newest.time - renderTime > maxBehind + delay) {
        // 처음이거나 너무 뒤처짐: 바로 맞춘다
        renderTime = Math.max(oldest.time, Math.min(target, newest.time));
      } else {
        renderTime = Math.max(renderTime, target); // 거꾸로 가지 않는다
      }
      if (renderTime > newest.time) renderTime = newest.time; // 늦으면 최근 상태에서 멈춘다

      // renderTime을 사이에 둔 두 상태
      let prev = oldest;
      let curr = oldest;
      for (let i = 0; i < snaps.length; i++) {
        if (snaps[i].time <= renderTime) {
          prev = snaps[i];
          curr = snaps[i + 1] ?? snaps[i];
        }
      }
      const span = curr.time - prev.time;
      const alpha = span > 0 ? Math.min(Math.max((renderTime - prev.time) / span, 0), 1) : 1;

      // 이벤트: 화면 시점이 지나간 상태의 이벤트를 순서대로 한 번씩
      const events = [];
      for (const s of snaps) {
        if (s.time > processedTime && s.time <= renderTime + 1e-9) {
          if (s.state.events?.length) events.push(...s.state.events);
          processedTime = s.time;
        }
      }
      return { prev: prev.state, curr: curr.state, alpha, events, latest: newest.state };
    },

    /** 개발자 모드 표시용 */
    stats(now) {
      const newest = snaps[snaps.length - 1];
      return {
        buffered: snaps.length,
        delayMs: newest && renderTime !== null ? Math.round((newest.time - renderTime) * 1000) : 0,
        arrivalGapMs: Math.round(arrivalGap * 1000),
        sinceLastMs: lastArrival === null ? 0 : Math.round((now - lastArrival) * 1000),
      };
    },

    reset() {
      snaps = [];
      offset = null;
      renderTime = null;
      processedTime = -Infinity;
      lastArrival = null;
      arrivalGap = 0;
    },
  };
}
