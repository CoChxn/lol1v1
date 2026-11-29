// 매치룸 하나의 게임 (4-2). 서버가 shared/의 update를 돌리고, 클라이언트에는 입력만 받는다.
// 소켓·타이머와 분리된 순수 로직이다. 루프(30Hz)와 전송은 index.js가 한다. (server/scripts/check.js에서 검사)
//
// - 게임 상태: 맵, 포탑, 미니언 웨이브, 두 챔피언 (파랑 = 먼저 온 사람, 빨강 = 나중 사람, 각자 진영 시작 지점)
// - 입력 확인 (sanitizeInput): 보낸 사람은 서버가 정한다(입력 안의 playerId는 무시), 허용된 종류만, 숫자 확인.
//   개발자 입력(debug)은 개발용 서버(allowDebug)에서만 받는다.
// - 전송용 상태 (snapshot): 화면에 필요한 값만. 미니언은 줄인 값, 좌표·미니언 체력은 소수 첫째 자리까지.
//   서버 내부용 값(최근 피해 기록, 웨이브 대기열, 맵)은 빼고, 맵은 게임 시작 때 한 번만 보낸다.
import { createGameState, createPlayer, addPlayer, update, TICK_DT, SKILL_KEYS } from '@lol1v1/shared';

const MOVE_TYPES = ['move', 'attackMove'];
const SUMMONER_SLOTS = ['F'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * 클라이언트 입력을 확인해 서버가 쓸 입력으로 바꾼다. 받을 수 없으면 null
 * @param {string} playerId  보낸 사람 (소켓 주인)
 */
export function sanitizeInput(playerId, raw, { allowDebug = false } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw.type;
  if (MOVE_TYPES.includes(t)) {
    if (!isNum(raw.x) || !isNum(raw.y)) return null;
    return { playerId, type: t, x: raw.x, y: raw.y };
  }
  if (t === 'attack') {
    if (typeof raw.targetId !== 'string') return null;
    return { playerId, type: t, targetId: raw.targetId };
  }
  if (t === 'stop' || t === 'recall') return { playerId, type: t };
  if (t === 'levelSkill') {
    if (!SKILL_KEYS.includes(raw.skill)) return null;
    return { playerId, type: t, skill: raw.skill };
  }
  if (t === 'cast') {
    if (!SKILL_KEYS.includes(raw.skill) || !isNum(raw.x) || !isNum(raw.y)) return null;
    return { playerId, type: t, skill: raw.skill, x: raw.x, y: raw.y };
  }
  if (t === 'summoner') {
    if (!SUMMONER_SLOTS.includes(raw.slot) || !isNum(raw.x) || !isNum(raw.y)) return null;
    return { playerId, type: t, slot: raw.slot, x: raw.x, y: raw.y };
  }
  if (t === 'debug' && allowDebug) {
    // 개발용 서버에서만: 개발자 패널 입력 그대로 (보낸 사람만 서버가 정한다)
    const { playerId: _ignored, ...rest } = raw;
    return { ...rest, playerId };
  }
  return null;
}

const round1 = (v) => (isNum(v) ? Math.round(v * 10) / 10 : v);

/** 위치 값만 소수 첫째 자리로 */
function roundPos(o) {
  return { ...o, x: round1(o.x), y: round1(o.y) };
}

// 미니언에서 화면에 필요한 값. 이름·반경처럼 종류(minionType)로 정해지는 값은 보내지 않고
// 클라이언트가 shared 데이터(MINIONS)로 채운다 (client/src/net/snapshot.js)
const MINION_FIELDS = ['id', 'minionType', 'team', 'x', 'y', 'hp', 'maxHp', 'ghosted', 'attackTargetId', 'attackState'];

/** 전송용 상태: 화면에 필요한 값만 */
export function snapshot(state) {
  const players = {};
  for (const id in state.players) {
    const p = state.players[id];
    players[id] = { ...roundPos(p), target: p.target && roundPos(p.target), attackMoveTarget: p.attackMoveTarget && roundPos(p.attackMoveTarget) };
  }
  const minions = {};
  for (const id in state.minions) {
    const m = state.minions[id];
    const o = {};
    for (const f of MINION_FIELDS) o[f] = m[f];
    o.hp = round1(o.hp);
    minions[id] = roundPos(o);
  }
  return {
    time: state.time,
    tick: state.tick,
    players,
    turrets: state.turrets,
    minions,
    projectiles: state.projectiles.map(roundPos),
    waves: { enabled: state.waves.enabled, nextWaveTime: state.waves.nextWaveTime, waveCount: state.waves.waveCount },
    events: state.events,
  };
}

/**
 * @param {object} opts
 * @param {string} opts.roomId
 * @param {{ id: string, name: string, team: 'blue'|'red' }[]} opts.players
 * @param {boolean} [opts.allowDebug]  개발자 입력 허용 (개발용 서버)
 */
export function createRoomGame({ roomId, players, allowDebug = false, seed = 1 }) {
  let state = createGameState({ seed });
  for (const p of players) {
    const spawn = state.map.spawns[p.team];
    state = addPlayer(state, createPlayer({ id: p.id, name: p.name, team: p.team, x: spawn.x, y: spawn.y }));
  }
  let inputs = [];
  const ids = new Set(players.map((p) => p.id));

  return {
    roomId,
    allowDebug,
    playerIds: () => [...ids],
    state: () => state,

    /** 입력 받기 (다음 틱에 처리). 받았으면 true */
    submit(playerId, raw) {
      if (!ids.has(playerId)) return false;
      const input = sanitizeInput(playerId, raw, { allowDebug });
      if (!input) return false;
      inputs.push(input);
      return true;
    },

    /** 한 틱 진행 */
    step() {
      state = update(state, inputs, TICK_DT);
      inputs = [];
      return state;
    },

    snapshot: () => snapshot(state),

    /** 게임 시작 때 한 명에게 보낼 정보 */
    startPayload(playerId) {
      const me = players.find((p) => p.id === playerId);
      return { roomId, you: { id: playerId, team: me?.team }, players, map: state.map, allowDebug, state: snapshot(state) };
    },
  };
}
