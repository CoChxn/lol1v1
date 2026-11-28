// 로비: 접속한 플레이어, 빠른 대전 대기열, 방 목록, 매치룸 관리.
// 소켓과 분리된 순수 로직이다. 각 함수는 보낼 메시지 목록 [{ to: 플레이어ID, type, data }]을 돌려주고,
// 실제 전송은 index.js가 한다. (server/scripts/check.js에서 소켓 없이 검사)
//
// - 접속: 서버가 고유 ID(p1, p2, …)와 임시 이름(Player 1, …)을 발급한다 → welcome
// - 빠른 대전 (4-1): joinQueue → queued. 2명이 모이면 방을 만들어 둘을 배정한다 → matchFound
//   먼저 들어온 사람이 파랑, 나중 사람이 빨강. leaveQueue → left
// - 방 목록 (4-6):
//   · createRoom { name, password? } → 방장 1명의 '대기 중' 방 → roomCreated
//   · joinRoom { roomId, password? } → 들어가면 '게임 중'이 되고 둘에게 matchFound (방장 파랑, 들어온 사람 빨강)
//     실패하면 joinFailed { reason: 'notFound' | 'playing' | 'wrongPassword' | 'busy' }
//   · closeRoom: 방장이 대기 중인 방을 닫는다 → left
//   · listRooms → roomList. 방 목록이 바뀌면 게임 중이 아닌 모든 사람에게 roomList를 보낸다
//   · 목록에는 대기 중인 방과 게임 중인 방(회색 표시용)이 모두 들어가고, 비밀번호는 보내지 않는다 (locked만)
// - leaveRoom / 접속 종료: 게임 중이면 방을 닫고 남은 사람에게 알린다 → opponentLeft. 대기 중인 방장은 방을 없앤다

export const ROOM_SIZE = 2;
export const ROOM_NAME_MAX = 20;
export const ROOM_PASSWORD_MAX = 20;
export const MAX_OPEN_ROOMS = 50;

export function createLobby() {
  // status: 'idle' | 'queued' | 'hosting'(대기 중인 방의 방장) | 'inRoom'(게임 중)
  const players = new Map(); // id → { id, name, status, roomId }
  const queue = []; // 빠른 대전 대기 중인 플레이어 ID (들어온 순서)
  // status: 'open'(대기 중) | 'playing'(게임 중). kind: 'quick'(빠른 대전) | 'custom'(방 목록)
  const rooms = new Map(); // roomId → { id, name, password, kind, status, hostId, players: [{ id, team }] }
  let nextPlayer = 1;
  let nextRoom = 1;

  const msg = (to, type, data = {}) => ({ to, type, data });
  const info = (p) => ({ id: p.id, name: p.name });

  /** 목록에 보낼 방 정보 (비밀번호 없음) */
  function publicRoom(r) {
    return {
      id: r.id,
      name: r.name,
      host: players.get(r.hostId)?.name ?? '',
      locked: !!r.password,
      status: r.status,
      count: r.players.length,
      kind: r.kind,
    };
  }
  function roomList() {
    // 대기 중인 방 먼저, 그다음 게임 중 (각각 만든 순서)
    const all = [...rooms.values()];
    return [...all.filter((r) => r.status === 'open'), ...all.filter((r) => r.status === 'playing')].map(publicRoom);
  }
  /** 게임 중이 아닌 모든 사람에게 새 목록 */
  function broadcastList() {
    const list = roomList();
    return [...players.values()].filter((p) => p.status !== 'inRoom').map((p) => msg(p.id, 'roomList', { rooms: list }));
  }

  /** 방을 게임 중으로 바꾸고 둘에게 matchFound */
  function startRoom(room) {
    room.status = 'playing';
    const out = [];
    for (const slot of room.players) {
      const p = players.get(slot.id);
      p.status = 'inRoom';
      p.roomId = room.id;
    }
    for (const slot of room.players) {
      const other = room.players.find((s) => s.id !== slot.id);
      out.push(msg(slot.id, 'matchFound', { roomId: room.id, roomName: room.name, team: slot.team, you: info(players.get(slot.id)), opponent: { ...info(players.get(other.id)), team: other.team } }));
    }
    return out;
  }

  /** 빠른 대전: 대기열에서 2명씩 꺼내 방을 만든다 */
  function matchQueued() {
    const out = [];
    while (queue.length >= ROOM_SIZE) {
      const ids = queue.splice(0, ROOM_SIZE);
      const room = { id: `room${nextRoom++}`, name: '빠른 대전', password: '', kind: 'quick', status: 'open', hostId: ids[0], players: [{ id: ids[0], team: 'blue' }, { id: ids[1], team: 'red' }] };
      rooms.set(room.id, room);
      out.push(...startRoom(room));
    }
    return out;
  }

  /** 방을 없앤다. leaverId를 뺀 남은 사람에게 opponentLeft (게임 중이었을 때) */
  function removeRoom(roomId, leaverId) {
    const room = rooms.get(roomId);
    if (!room) return [];
    rooms.delete(roomId);
    const out = [];
    for (const slot of room.players) {
      const p = players.get(slot.id);
      if (!p) continue;
      p.status = 'idle';
      p.roomId = null;
      if (slot.id !== leaverId && room.status === 'playing') out.push(msg(slot.id, 'opponentLeft', { roomId }));
    }
    return out;
  }

  function removeFromQueue(id) {
    const i = queue.indexOf(id);
    if (i >= 0) queue.splice(i, 1);
  }

  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

  return {
    /** 새 접속: ID 발급 */
    connect() {
      const n = nextPlayer++;
      const p = { id: `p${n}`, name: `Player ${n}`, status: 'idle', roomId: null };
      players.set(p.id, p);
      return { id: p.id, messages: [msg(p.id, 'welcome', info(p))] };
    },

    /** 빠른 대전 대기열 참가 (대기 중·방장·게임 중이면 무시) */
    joinQueue(id) {
      const p = players.get(id);
      if (!p || p.status !== 'idle') return [];
      p.status = 'queued';
      queue.push(id);
      const started = matchQueued();
      return [msg(id, 'queued', { position: queue.length }), ...started, ...(started.length ? broadcastList() : [])];
    },

    /** 빠른 대전 대기열에서 나가기 */
    leaveQueue(id) {
      const p = players.get(id);
      if (!p || p.status !== 'queued') return [];
      removeFromQueue(id);
      p.status = 'idle';
      return [msg(id, 'left', {})];
    },

    /** 방 목록 요청 */
    listRooms(id) {
      if (!players.has(id)) return [];
      return [msg(id, 'roomList', { rooms: roomList() })];
    },

    /** 방 만들기 { name, password } */
    createRoom(id, opts = {}) {
      const p = players.get(id);
      if (!p) return [];
      if (p.status !== 'idle') return [msg(id, 'createFailed', { reason: 'busy' })];
      const openCount = [...rooms.values()].filter((r) => r.status === 'open').length;
      if (openCount >= MAX_OPEN_ROOMS) return [msg(id, 'createFailed', { reason: 'tooMany' })];
      const name = clean(opts.name, ROOM_NAME_MAX) || `${p.name}의 방`;
      const password = clean(opts.password, ROOM_PASSWORD_MAX);
      const room = { id: `room${nextRoom++}`, name, password, kind: 'custom', status: 'open', hostId: id, players: [{ id, team: 'blue' }] };
      rooms.set(room.id, room);
      p.status = 'hosting';
      p.roomId = room.id;
      return [msg(id, 'roomCreated', { room: publicRoom(room) }), ...broadcastList()];
    },

    /** 방 들어가기 { roomId, password } */
    joinRoom(id, opts = {}) {
      const p = players.get(id);
      if (!p) return [];
      const fail = (reason) => [msg(id, 'joinFailed', { reason, roomId: opts.roomId ?? null })];
      if (p.status !== 'idle') return fail('busy');
      const room = rooms.get(opts.roomId);
      if (!room) return fail('notFound');
      if (room.status !== 'open' || room.players.length >= ROOM_SIZE) return fail('playing');
      if (room.password && clean(opts.password, ROOM_PASSWORD_MAX) !== room.password) return fail('wrongPassword');
      room.players.push({ id, team: 'red' });
      return [...startRoom(room), ...broadcastList()];
    },

    /** 방장이 대기 중인 방 닫기 */
    closeRoom(id) {
      const p = players.get(id);
      if (!p || p.status !== 'hosting') return [];
      return [...removeRoom(p.roomId, id), msg(id, 'left', {}), ...broadcastList()];
    },

    /** 게임 중인 방에서 나가기 (상대에게 알림) */
    leaveRoom(id) {
      const p = players.get(id);
      if (!p || p.status !== 'inRoom') return [];
      return [...removeRoom(p.roomId, id), msg(id, 'left', {}), ...broadcastList()];
    },

    /** 접속 종료: 대기열·방 정리 */
    disconnect(id) {
      const p = players.get(id);
      if (!p) return [];
      let out = [];
      if (p.status === 'queued') removeFromQueue(id);
      const hadRoom = p.status === 'inRoom' || p.status === 'hosting';
      if (hadRoom) out = removeRoom(p.roomId, id);
      players.delete(id);
      return hadRoom ? [...out, ...broadcastList()] : out;
    },

    /** 플레이어가 있는 게임 중인 방 ID (없으면 null) */
    roomOf(id) {
      const p = players.get(id);
      return p?.status === 'inRoom' ? p.roomId : null;
    },

    /** 확인용 현재 상태 (비밀번호 제외) */
    snapshot() {
      return {
        players: [...players.values()].map((p) => ({ ...p })),
        queue: [...queue],
        rooms: [...rooms.values()].map((r) => ({ id: r.id, name: r.name, kind: r.kind, status: r.status, locked: !!r.password, hostId: r.hostId, players: r.players.map((s) => ({ ...s })) })),
      };
    },
  };
}
