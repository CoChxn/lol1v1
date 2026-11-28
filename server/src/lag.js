// [개발용] 인위적 지연 (4-5). 플레이어별로 받는 메시지와 보내는 메시지를 일부러 늦춘다.
// - 왕복 지연 ms: 받을 때 ms/2, 보낼 때 ms/2 만큼 늦춘다 (실제 인터넷 핑과 같은 효과)
// - 흔들림 jitter: 매 메시지마다 ±jitter/2 ms를 더한다 (방향마다)
// - 순서는 지킨다: 늦춰도 먼저 온 메시지가 먼저 처리·전송된다 (실제 연결(TCP)처럼)
// 타이머만 다루고 게임 로직과는 무관하다.

export function createLagLine(random = Math.random) {
  let ms = 0;
  let jitter = 0;

  /** 방향 하나: 예약 시각 순서대로 쌓아 두고, 타이머 하나로 맨 앞부터 처리한다 (순서 보장) */
  function createQueue() {
    const queue = []; // [{ at, fn }] (at은 늘어나기만 한다)
    let last = 0;
    let timer = null;
    function flush() {
      timer = null;
      const now = Date.now();
      while (queue.length && queue[0].at <= now) queue.shift().fn();
      if (queue.length) timer = setTimeout(flush, Math.max(0, queue[0].at - now));
    }
    return (fn, now = Date.now()) => {
      if (!ms && !jitter && !queue.length) return fn();
      const d = ms / 2 + (jitter ? (random() - 0.5) * jitter : 0);
      last = Math.max(last, now + Math.max(0, d));
      queue.push({ at: last, fn });
      if (!timer) timer = setTimeout(flush, Math.max(0, queue[0].at - now));
    };
  }
  const inbound = createQueue();
  const outbound = createQueue();

  return {
    set(next) {
      ms = Math.min(Math.max(Number(next.ms) || 0, 0), 1000);
      jitter = Math.min(Math.max(Number(next.jitter) || 0, 0), 500);
    },
    get: () => ({ ms, jitter }),
    /** 받은 메시지 처리 (늦춰서) */
    inbound,
    /** 보낼 메시지 (늦춰서) */
    outbound,
  };
}
