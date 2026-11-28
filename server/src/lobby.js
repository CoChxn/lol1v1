// 로비: 접속한 플레이어, 매칭 대기열, 매치룸 관리.
// 소켓과 분리된 순수 로직이다. 각 함수는 보낼 메시지 목록 [{ to: 플레이어ID, type, data }]을 돌려주고,
// 실제 전송은 index.js가 한다. (server/scripts/check.js에서 소켓 없이 검사)
//
// - 접속: 서버가 고유 ID(p1, p2, …)와 임시 이름(Player 1, …)을 발급한다 → welcome
// - joinQueue: 대기열에 넣는다 → queued. 2명이 모이면 방을 만들어 둘을 배정한다 → matchFound
//   먼저 들어온 사람이 파랑, 나중 사람이 빨강
// - leaveQueue: 대기열에서 뺀다 → left
// - leaveRoom / 접속 종료: 방을 닫고 남은 사람에게 알린다 → opponentLeft (남은 사람은 방 없음 상태로)

export const ROOM_SIZE = 2;

export function createLobby() {
  const players = new Map(); // id → { id, name, status: 'idle' | 'queued' | 'inRoom', roomId }
  const queue = []; // 대기 중인 플레이어 ID (들어온 순서)
  const rooms = new Map(); // roomId → { id, players: [{ id, team }] }
  let nextPlayer = 1;
  let nextRoom = 1;

  const msg = (to, type, data = {}) => ({ to, type, data });
  const info = (p) => ({ id: p.id, name: p.name });

  /** 대기열에서 2명씩 꺼내 방을 만든다 */
  function matchQueued() {
    const out = [];
    while (queue.length >= ROOM_SIZE) {
      const ids = queue.splice(0, ROOM_SIZE);
      const room = { id: `room${nextRoom++}`, players: [{ id: ids[0], team: 'blue' }, { id: ids[1], team: 'red' }] };
      rooms.set(room.id, room);
      for (const slot of room.players) {
        const p = players.get(slot.id);
        p.status = 'inRoom';
        p.roomId = room.id;
      }
      for (const slot of room.players) {
        const other = room.players.find((s) => s.id !== slot.id);
        out.push(msg(slot.id, 'matchFound', { roomId: room.id, team: slot.team, you: info(players.get(slot.id)), opponent: { ...info(players.get(other.id)), team: other.team } }));
      }
    }
    return out;
  }

  /** 방을 닫는다. leaverId를 뺀 남은 사람에게 opponentLeft */
  function closeRoom(roomId, leaverId) {
    const room = rooms.get(roomId);
    if (!room) return [];
    rooms.delete(roomId);
    const out = [];
    for (const slot of room.players) {
      const p = players.get(slot.id);
      if (!p) continue;
      p.status = 'idle';
      p.roomId = null;
      if (slot.id !== leaverId) out.push(msg(slot.id, 'opponentLeft', { roomId }));
    }
    return out;
  }

  function removeFromQueue(id) {
    const i = queue.indexOf(id);
    if (i >= 0) queue.splice(i, 1);
  }

  return {
    /** 새 접속: ID 발급 */
    connect() {
      const n = nextPlayer++;
      const p = { id: `p${n}`, name: `Player ${n}`, status: 'idle', roomId: null };
      players.set(p.id, p);
      return { id: p.id, messages: [msg(p.id, 'welcome', info(p))] };
    },

    /** 매칭 대기열 참가 (이미 대기 중이거나 방에 있으면 무시) */
    joinQueue(id) {
      const p = players.get(id);
      if (!p || p.status !== 'idle') return [];
      p.status = 'queued';
      queue.push(id);
      return [msg(id, 'queued', { position: queue.length }), ...matchQueued()];
    },

    /** 대기열에서 나가기 */
    leaveQueue(id) {
      const p = players.get(id);
      if (!p || p.status !== 'queued') return [];
      removeFromQueue(id);
      p.status = 'idle';
      return [msg(id, 'left', {})];
    },

    /** 방에서 나가기 (상대에게 알림) */
    leaveRoom(id) {
      const p = players.get(id);
      if (!p || p.status !== 'inRoom') return [];
      return [...closeRoom(p.roomId, id), msg(id, 'left', {})];
    },

    /** 접속 종료: 대기열·방 정리 */
    disconnect(id) {
      const p = players.get(id);
      if (!p) return [];
      let out = [];
      if (p.status === 'queued') removeFromQueue(id);
      if (p.status === 'inRoom') out = closeRoom(p.roomId, id);
      players.delete(id);
      return out;
    },

    /** 플레이어가 있는 방 ID (없으면 null) */
    roomOf(id) {
      return players.get(id)?.roomId ?? null;
    },

    /** 확인용 현재 상태 */
    snapshot() {
      return {
        players: [...players.values()].map((p) => ({ ...p })),
        queue: [...queue],
        rooms: [...rooms.values()].map((r) => ({ id: r.id, players: r.players.map((s) => ({ ...s })) })),
      };
    },
  };
}
