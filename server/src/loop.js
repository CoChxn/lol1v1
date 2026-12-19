// 게임 루프 한 틱 (서버 안정성). 소켓·타이머와 분리해서 검사할 수 있게 했다 (server/scripts/check.js)
// - 방마다 오류를 따로 잡는다: 한 방의 게임에서 오류가 나도 다른 방은 계속 진행하고, 오류 난 방은 onError로 알린다
// - 끝난 경기는 진행·전송을 멈춘다 (마지막 상태는 끝난 틱에 이미 보냈다). 처음 끝난 것을 본 시각을 기록한다
// - 끝난 지 오래된 경기 찾기 (endedGamesOlderThan): 서버가 방을 닫는다

/** 끝난 경기를 이만큼 두면 방을 닫는다 (재대결이 없을 때) */
export const ENDED_ROOM_TTL_MS = 5 * 60 * 1000;

/**
 * 모든 방의 게임을 한 틱 진행하고 플레이어마다 상태를 보낸다
 * @param {Map<string, object>} games  roomId → 방 게임 (server/src/game.js)
 * @param {object} opts
 * @param {(playerId: string, type: string, data: any) => void} opts.emit
 * @param {(roomId: string, error: Error) => void} opts.onError
 * @param {number} [opts.now]  지금 시각 (ms)
 */
export function tickGames(games, { emit, onError, now = Date.now() }) {
  for (const [roomId, game] of games) {
    try {
      if (game.ended()) {
        if (!game.endedAtMs) game.endedAtMs = now; // 나감·연결 끊김으로 루프 밖에서 끝난 경우
        continue;
      }
      game.step();
      // 전장의 안개: 플레이어마다 자기 시야로 거른 상태를 보낸다 (경기가 끝난 틱의 상태까지 보낸다)
      for (const pid of game.playerIds()) emit(pid, 'state', game.snapshotFor(pid));
      if (game.ended()) game.endedAtMs = now;
    } catch (err) {
      onError(roomId, err);
    }
  }
}

/** 끝난 지 ttlMs가 지난 방 ID 목록 */
export function endedGamesOlderThan(games, now, ttlMs = ENDED_ROOM_TTL_MS) {
  const out = [];
  for (const [roomId, game] of games) {
    if (game.endedAtMs && now - game.endedAtMs >= ttlMs) out.push(roomId);
  }
  return out;
}
