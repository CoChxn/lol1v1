// 로비: 접속한 플레이어, 빠른 대전 대기열, 방 목록, 매치룸 관리.
// 소켓과 분리된 순수 로직이다. 각 함수는 보낼 메시지 목록 [{ to: 플레이어ID, type, data }]을 돌려주고,
// 실제 전송은 index.js가 한다. (server/scripts/check.js에서 소켓 없이 검사)
//
// - 접속: 서버가 고유 ID(p1, p2, …)를 발급한다 → welcome. 이름은 접속할 때 보낸 닉네임(5-1), 없으면 임시 이름(Player 1, …)
// - 닉네임 (5-1): setName { name } → nameSet { name }. 메뉴에 있을 때(idle)만 바뀐다 (대기·방·게임 중에는 지금 이름을 그대로 돌려줌)
//   다듬기(cleanName): 앞뒤 공백·제어 문자 제거, 한글·영문·숫자·공백·_- 만, 최대 NAME_MAX자. 비면 임시 이름. 같은 닉네임 허용
// - 빠른 대전 (4-1): joinQueue → queued. 2명이 모이면 방을 만들어 둘을 배정한다 → matchFound
//   먼저 들어온 사람이 파랑, 나중 사람이 빨강. leaveQueue → left
// - 방 목록 (4-6):
//   · createRoom { name, password?, rule? } → 방장 1명의 '대기 중' 방 → roomCreated
//     rule: 승리 조건 (5-2) 'classic'(롤 1대1, 기본) | 'free'(자유 대전). 빠른 대전은 항상 기본값
//   · joinRoom { roomId, password? } → 들어가면 '게임 중'이 되고 둘에게 matchFound (방장 파랑, 들어온 사람 빨강)
//     실패하면 joinFailed { reason: 'notFound' | 'playing' | 'wrongPassword' | 'busy' }
//   · closeRoom: 방장이 대기 중인 방을 닫는다 → left
//   · listRooms → roomList. 방 목록이 바뀌면 게임 중이 아닌 모든 사람에게 roomList를 보낸다
//   · 목록에는 대기 중인 방과 게임 중인 방(회색 표시용)이 모두 들어가고, 비밀번호는 보내지 않는다 (locked만)
// - forceCloseRoom: 서버가 방을 닫는다 (게임 오류 → roomError, 끝난 경기를 오래 둠 → roomClosed)
// - leaveRoom: 게임 중이면 방을 닫고 남은 사람에게 알린다 → opponentLeft (끝나지 않은 경기는 index.js가 나간 사람 패배로 끝낸다, 5-3)
// - 재대결 (5-3): 경기가 끝난 방에서 rematch → 상대에게 rematchRequested. 둘 다 누르면 rematchStart (index.js가 새 게임)
//   cancelRematch → 상대에게 rematchCanceled. 경기가 끝났는지는 index.js가 확인하고 부른다
// - 재접속 (4-7):
//   · 접속할 때 서버가 비밀 열쇠(token)를 준다 (welcome, 본인에게만). 클라이언트는 탭에 저장해 두고 다시 접속할 때 보낸다
//   · 게임 중에 끊기면(disconnect) 바로 방을 닫지 않고 graceMs 동안 기다린다 → 상대에게 opponentDisconnected
//   · 그 안에 열쇠로 돌아오면(resume) 같은 ID·방·팀으로 → 상대에게 opponentReconnected
//   · 시간이 지나면(expire) 방을 닫고 상대에게 opponentLeft
//   · 게임 중이 아닐 때(대기열·방장) 끊기면 바로 정리한다. 이미 접속 중인 플레이어의 열쇠로는 들어갈 수 없다

import { MATCH_RULES, DEFAULT_MATCH_RULE } from '@lol1v1/shared';

export const ROOM_SIZE = 2;
export const ROOM_NAME_MAX = 20;
export const ROOM_PASSWORD_MAX = 20;
export const MAX_OPEN_ROOMS = 50;
export const RECONNECT_GRACE_MS = 30000;
export const NAME_MAX = 12;

/** 닉네임 다듬기: 허용 문자만 남기고, 공백을 하나로, 앞뒤 공백 제거, 최대 NAME_MAX자. 쓸 수 없으면 '' */
export function cleanName(v) {
  if (typeof v !== 'string') return '';
  return v
    .replace(/[^0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ _-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}

const defaultToken = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);

/**
 * @param {object} [opts]
 * @param {number} [opts.graceMs]  게임 중 끊겼을 때 기다리는 시간
 * @param {() => string} [opts.makeToken]  비밀 열쇠 만들기
 */
export function createLobby({ graceMs = RECONNECT_GRACE_MS, makeToken = defaultToken } = {}) {
  // status: 'idle' | 'queued' | 'hosting'(대기 중인 방의 방장) | 'inRoom'(게임 중)
  // online: 접속 중인지 (게임 중에 끊기면 false로 두고 graceMs 동안 기다린다), offlineSince: 끊긴 시각
  const players = new Map(); // id → { id, name, defaultName, status, roomId, token, online, offlineSince }
  const byToken = new Map(); // 열쇠 → 플레이어 ID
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
      rule: r.rule,
    };
  }
  function roomList() {
    // 대기 중인 방 먼저, 그다음 게임 중 (각각 만든 순서)
    const all = [...rooms.values()];
    return [...all.filter((r) => r.status === 'open'), ...all.filter((r) => r.status === 'playing')].map(publicRoom);
  }
  /** 게임 중이 아닌 (접속 중인) 모든 사람에게 새 목록 */
  function broadcastList() {
    const list = roomList();
    return [...players.values()].filter((p) => p.status !== 'inRoom' && p.online).map((p) => msg(p.id, 'roomList', { rooms: list }));
  }

  function deletePlayer(id) {
    const p = players.get(id);
    if (!p) return;
    byToken.delete(p.token);
    players.delete(id);
  }

  /** 같은 방의 상대 ID */
  function opponentOf(p) {
    const room = rooms.get(p.roomId);
    return room?.players.find((s) => s.id !== p.id)?.id ?? null;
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
      out.push(msg(slot.id, 'matchFound', { roomId: room.id, roomName: room.name, rule: room.rule, team: slot.team, you: info(players.get(slot.id)), opponent: { ...info(players.get(other.id)), team: other.team } }));
    }
    return out;
  }

  /** 빠른 대전: 대기열에서 2명씩 꺼내 방을 만든다 */
  function matchQueued() {
    const out = [];
    while (queue.length >= ROOM_SIZE) {
      const ids = queue.splice(0, ROOM_SIZE);
      const room = { id: `room${nextRoom++}`, name: '빠른 대전', password: '', kind: 'quick', rule: DEFAULT_MATCH_RULE, status: 'open', hostId: ids[0], players: [{ id: ids[0], team: 'blue' }, { id: ids[1], team: 'red' }] };
      rooms.set(room.id, room);
      out.push(...startRoom(room));
    }
    return out;
  }

  /** 재대결 표 초기화 */
  function clearRematch(room) {
    if (room) room.rematch = new Set();
  }

  /** 방을 없앤다. leaverId를 뺀 남은 사람에게 opponentLeft (게임 중이었을 때) */
  /**
   * @param {string} [notice]  남은 사람에게 보낼 알림 (기본 opponentLeft). 서버가 닫으면 roomError·roomClosed
   */
  function removeRoom(roomId, leaverId, notice = 'opponentLeft') {
    const room = rooms.get(roomId);
    if (!room) return [];
    rooms.delete(roomId);
    const out = [];
    for (const slot of room.players) {
      const p = players.get(slot.id);
      if (!p) continue;
      p.status = 'idle';
      p.roomId = null;
      // 끊긴 채로 남아 있던 사람은 이제 돌아올 곳이 없으니 정리한다
      if (!p.online) {
        deletePlayer(slot.id);
        continue;
      }
      if (slot.id !== leaverId && room.status === 'playing') out.push(msg(slot.id, notice, { roomId }));
    }
    return out;
  }

  function removeFromQueue(id) {
    const i = queue.indexOf(id);
    if (i >= 0) queue.splice(i, 1);
  }

  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

  return {
    /** 새 접속: ID 발급. name: 저장해 둔 닉네임 (없거나 쓸 수 없으면 임시 이름) */
    connect(name) {
      const n = nextPlayer++;
      const defaultName = `Player ${n}`;
      const p = { id: `p${n}`, name: cleanName(name) || defaultName, defaultName, status: 'idle', roomId: null, token: makeToken(), online: true, offlineSince: null };
      players.set(p.id, p);
      byToken.set(p.token, p.id);
      return { id: p.id, messages: [msg(p.id, 'welcome', { ...info(p), defaultName, token: p.token })] };
    },

    /**
     * 열쇠로 다시 접속: 게임 중에 끊겨 기다리는 플레이어면 원래 자리로. 아니면 null (새로 connect)
     * @returns {{ id, roomId, messages } | null}
     */
    resume(token) {
      const id = typeof token === 'string' ? byToken.get(token) : undefined;
      const p = id && players.get(id);
      if (!p || p.online || p.status !== 'inRoom') return null;
      p.online = true;
      p.offlineSince = null;
      const out = [msg(id, 'welcome', { ...info(p), defaultName: p.defaultName, token: p.token, resumed: true })];
      const other = opponentOf(p);
      if (other) out.push(msg(other, 'opponentReconnected', {}));
      return { id, roomId: p.roomId, messages: out };
    },

    /** 닉네임 바꾸기 (메뉴에 있을 때만). 결과 이름을 nameSet으로 돌려준다 */
    setName(id, name) {
      const p = players.get(id);
      if (!p) return [];
      if (p.status === 'idle') p.name = cleanName(name) || p.defaultName;
      return [msg(id, 'nameSet', { name: p.name, defaultName: p.defaultName })];
    },

    /** 재대결 요청 (경기가 끝난 방에서만 index.js가 부른다). 둘 다 요청하면 rematchStart */
    rematch(id) {
      const p = players.get(id);
      const room = p && rooms.get(p.roomId);
      if (!room || room.status !== 'playing') return [];
      room.rematch ??= new Set();
      room.rematch.add(id);
      const others = room.players.filter((s) => s.id !== id);
      if (room.players.every((s) => room.rematch.has(s.id))) {
        clearRematch(room);
        return room.players.map((s) => msg(s.id, 'rematchStart', { roomId: room.id }));
      }
      return [msg(id, 'rematchWaiting', {}), ...others.map((s) => msg(s.id, 'rematchRequested', {}))];
    },

    /** 재대결 요청 취소 */
    cancelRematch(id) {
      const p = players.get(id);
      const room = p && rooms.get(p.roomId);
      if (!room?.rematch?.has(id)) return [];
      room.rematch.delete(id);
      return room.players.filter((s) => s.id !== id).map((s) => msg(s.id, 'rematchCanceled', {}));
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
      const rule = MATCH_RULES.includes(opts.rule) ? opts.rule : DEFAULT_MATCH_RULE;
      const room = { id: `room${nextRoom++}`, name, password, kind: 'custom', rule, status: 'open', hostId: id, players: [{ id, team: 'blue' }] };
      rooms.set(room.id, room);
      p.status = 'hosting';
      p.roomId = room.id;
      return [msg(id, 'roomCreated', { room: publicRoom(room) }), ...broadcastList()];
    },

    /** 방 들어가기 { roomId, password } */
    joinRoom(id, opts = {}) {
      const p = players.get(id);
      if (!p) return [];
      const fail = (reason) => [msg(id, 'joinFailed', { reason, roomId: typeof opts.roomId === 'string' ? opts.roomId.slice(0, 32) : null })];
      if (typeof opts.roomId !== 'string' || opts.roomId.length > 32) return fail('notFound'); // 입력 보호: 방 ID는 짧은 글자만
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

    /**
     * 접속 종료: 게임 중이면 graceMs 동안 기다린다 (상대에게 알림). 아니면 대기열·방을 바로 정리한다
     * @param {number} now  지금 시각 (ms)
     */
    disconnect(id, now = Date.now()) {
      const p = players.get(id);
      if (!p) return [];
      if (p.status === 'inRoom') {
        p.online = false;
        p.offlineSince = now;
        const other = opponentOf(p);
        return other ? [msg(other, 'opponentDisconnected', { graceSeconds: Math.round(graceMs / 1000) })] : [];
      }
      let out = [];
      if (p.status === 'queued') removeFromQueue(id);
      const hadRoom = p.status === 'hosting';
      if (hadRoom) out = removeRoom(p.roomId, id);
      deletePlayer(id);
      return hadRoom ? [...out, ...broadcastList()] : out;
    },

    /** 끊긴 채 기다림 시간이 지난 플레이어 정리: 방을 닫고 상대에게 opponentLeft (서버가 1초마다 부른다) */
    expire(now = Date.now()) {
      let out = [];
      for (const p of [...players.values()]) {
        if (p.online || p.offlineSince === null || now - p.offlineSince < graceMs) continue;
        out = [...out, ...removeRoom(p.roomId, p.id)];
        deletePlayer(p.id);
        out.push(...broadcastList());
      }
      return out;
    },

    /**
     * 서버가 방을 닫는다 (서버 안정성): 게임 오류(roomError)나 끝난 경기를 오래 두었을 때(roomClosed).
     * 두 사람 모두 메뉴 상태(idle)가 되고 그 알림을 받는다
     */
    forceCloseRoom(roomId, notice) {
      if (!rooms.has(roomId)) return [];
      return [...removeRoom(roomId, null, notice), ...broadcastList()];
    },

    /** 끊겨서 재접속을 기다리는 중인지 */
    isOffline(id) {
      return players.get(id)?.online === false;
    },

    /** 플레이어가 있는 게임 중인 방 ID (없으면 null) */
    roomOf(id) {
      const p = players.get(id);
      return p?.status === 'inRoom' ? p.roomId : null;
    },

    /** 확인용 현재 상태 (비밀번호·열쇠 제외) */
    snapshot() {
      return {
        players: [...players.values()].map(({ token, ...p }) => ({ ...p })), // 열쇠는 빼고
        queue: [...queue],
        rooms: [...rooms.values()].map((r) => ({ id: r.id, name: r.name, kind: r.kind, rule: r.rule, status: r.status, locked: !!r.password, hostId: r.hostId, players: r.players.map((s) => ({ ...s })) })),
      };
    },
  };
}
