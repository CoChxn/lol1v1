// 서버 입력 보호. 소켓과 분리된 순수 로직이라 server/scripts/check.js에서 검사한다.
// - 메시지 크기: socket.io의 maxHttpBufferSize (index.js)
// - 연결마다 메시지 속도 제한 (토큰 버킷): 전체 메시지, 로비 메시지 따로. 계속 넘으면 연결을 끊는다
// - IP별·전체 동시 접속 수 제한
// - 게임 입력 개수 제한은 game.js (틱마다 이동 명령은 마지막 것만, 나머지는 inputsPerTick개까지)

export const LIMITS = {
  maxMessageBytes: 16 * 1024, // 메시지 하나의 최대 크기 (넘으면 socket.io가 연결을 끊는다)
  messageRate: 60, // 한 연결의 초당 메시지 수
  messageBurst: 120, // 잠깐 몰릴 때 허용하는 개수
  abuseSeconds: 10, // 이만큼 계속 제한을 넘으면 연결을 끊는다
  lobbyRate: 5, // 로비 메시지(방 만들기·목록·닉네임·대전 참가 등) 초당 개수
  lobbyBurst: 5,
  inputsPerTick: 8, // 한 사람의 틱당 게임 입력 (이동·어택땅·평타 명령 제외, 그것들은 마지막 하나만)
  maxPerIp: 10, // 같은 IP 동시 접속
  maxPlayers: 200, // 서버 전체 동시 접속
  maxIdLength: 32, // 방 ID 등 글자 길이
  coordRange: 2, // 좌표가 맵 크기의 이 배수보다 멀면 버린다
};

/**
 * 토큰 버킷 속도 제한기: 초당 rate개씩 채워지고 최대 burst개까지 쌓인다
 * @returns {{ take: (now: number) => boolean }}  take: 하나 쓰기 (없으면 false)
 */
export function createRateLimiter({ rate, burst }) {
  let tokens = burst;
  let last = null;
  return {
    take(now) {
      if (last !== null) tokens = Math.min(burst, tokens + ((now - last) / 1000) * rate);
      last = now;
      if (tokens >= 1) {
        tokens -= 1;
        return true;
      }
      return false;
    },
  };
}

/**
 * 계속 제한을 넘는지 판단: 버려진 메시지가 1초 넘게 끊기지 않고 seconds초 동안 이어지면 true (연결 끊기)
 * @returns {{ dropped: (now: number) => boolean }}
 */
export function createAbuseTracker({ seconds }) {
  let since = null;
  let lastDrop = null;
  return {
    dropped(now) {
      if (since === null || now - lastDrop > 1000) since = now;
      lastDrop = now;
      return now - since >= seconds * 1000;
    },
  };
}

/** IP별·전체 동시 접속 수 세기 */
export function createConnectionCounter({ maxPerIp, maxTotal }) {
  const byIp = new Map();
  let total = 0;
  return {
    /** 접속을 받을 수 있으면 세고 true, 아니면 이유 ('perIp' | 'full') */
    tryAdd(ip) {
      if (total >= maxTotal) return 'full';
      const n = byIp.get(ip) ?? 0;
      if (n >= maxPerIp) return 'perIp';
      byIp.set(ip, n + 1);
      total += 1;
      return true;
    },
    remove(ip) {
      const n = byIp.get(ip) ?? 0;
      if (n <= 0) return;
      if (n === 1) byIp.delete(ip);
      else byIp.set(ip, n - 1);
      total -= 1;
    },
    count: () => total,
  };
}

/** 접속한 곳의 IP (배포 환경의 프록시 뒤에서는 x-forwarded-for의 첫 값) */
export function clientIp(handshake) {
  const fwd = handshake?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return handshake?.address ?? 'unknown';
}
