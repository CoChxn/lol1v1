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

//
// 그리는 지연(delay)은 연결 상태에 맞춰 저절로 바뀐다: 고르게 도착하면 짧게(빠른 반응), 들쭉날쭉하면 길게(끊기지 않게).
// - 필요한 지연 = 상태 사이 간격 + 최근에 가장 늦게 도착한 정도 + 여유
// - 늘릴 때는 빨리, 줄일 때는 천천히. 한 번에 바꾸지 않고 조금씩 바꿔서 화면이 튀지 않는다 (시간이 살짝 느리게·빠르게 흐른다)

export const INTERP_DELAY = { min: 0.05, max: 0.1 }; // 초. 처음에는 max에서 시작한다
const MARGIN = 0.005; // 여유 (초)
const LATE_MEMORY = 4; // 늦게 도착한 것을 기억하는 시간 (초, 지수적으로 잊는다)
const GROW = 0.2; // 지연을 늘리는 빠르기 (초당 초)
const SHRINK = 0.025; // 줄이는 빠르기

export function createSnapshotBuffer({ minDelay = INTERP_DELAY.min, maxDelay = INTERP_DELAY.max, keep = 1, maxBehind = 0.5 } = {}) {
  let snaps = []; // [{ time, state }] 서버 시각 순서
  let offset = null; // 추정: 서버 시각 − 내 시각
  let renderTime = null;
  let processedTime = -Infinity; // 이벤트를 보낸 마지막 상태의 서버 시각
  let lastArrival = null;
  let arrivalGap = 0; // 최근 도착 간격 (표시용, 부드럽게)
  let delay = maxDelay; // 지금 그리는 지연
  let spacing = 0; // 상태 사이의 서버 시각 간격 (부드럽게)
  let late = 0; // 최근에 가장 늦게 도착한 정도
  let lastSample = null;

  /** 지연을 필요한 만큼으로 조금씩 옮긴다 */
  function adjustDelay(now) {
    const dt = lastSample === null ? 0 : Math.max(0, now - lastSample);
    lastSample = now;
    late *= Math.exp(-dt / LATE_MEMORY);
    const need = Math.min(Math.max(spacing + late + MARGIN, minDelay), maxDelay);
    delay += Math.min(Math.max(need - delay, -SHRINK * dt), GROW * dt);
  }

  return {
    push(state, now) {
      const time = state.time;
      if (snaps.length && time <= snaps[snaps.length - 1].time) {
        // 순서가 뒤바뀌어 온 상태: 제자리에 끼워 넣는다 (같은 시각이면 버린다)
        if (snaps.some((s) => s.time === time)) return;
        snaps.push({ time, state });
        snaps.sort((a, b) => a.time - b.time);
      } else {
        if (snaps.length) {
          const gap = time - snaps[snaps.length - 1].time;
          spacing += (gap - spacing) * (spacing ? 0.1 : 1);
        }
        snaps.push({ time, state });
      }
      const newest = snaps[snaps.length - 1].time;
      snaps = snaps.filter((s) => s.time >= newest - keep);

      const o = time - now;
      if (offset === null) offset = o;
      else {
        late = Math.max(late, offset - o);
        offset += (o - offset) * (o > offset ? 0.5 : 0.05);
      }

      if (lastArrival !== null) arrivalGap += (now - lastArrival - arrivalGap) * 0.2;
      lastArrival = now;
    },

    /** 그릴 두 상태와 이번에 화면에 도달한 이벤트. 상태가 하나도 없으면 null */
    sample(now) {
      if (!snaps.length) return null;
      adjustDelay(now);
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
        targetMs: Math.round(delay * 1000), // 지금 맞춘 지연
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
      delay = maxDelay;
      spacing = 0;
      late = 0;
      lastSample = null;
    },
  };
}
