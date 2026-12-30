// 매치룸 하나의 게임 (4-2). 서버가 shared/의 update를 돌리고, 클라이언트에는 입력만 받는다.
// 소켓·타이머와 분리된 순수 로직이다. 루프(30Hz)와 전송은 index.js가 한다. (server/scripts/check.js에서 검사)
//
// - 게임 상태: 맵, 포탑, 미니언 웨이브, 두 챔피언 (파랑 = 먼저 온 사람, 빨강 = 나중 사람, 각자 진영 시작 지점)
// - 입력 확인 (sanitizeInput): 보낸 사람은 서버가 정한다(입력 안의 playerId는 무시), 허용된 종류만, 숫자 확인.
//   개발자 입력(debug)은 개발용 서버(allowDebug)에서만 받는다.
// - 전송용 상태 (snapshot): 화면에 필요한 값만. 미니언은 줄인 값, 좌표·미니언 체력은 소수 첫째 자리까지.
//   서버 내부용 값(최근 피해 기록, 웨이브 대기열, 맵)은 빼고, 맵은 게임 시작 때 한 번만 보낸다.
import { LIMITS } from './limits.js';
import { createGameState, createPlayer, addPlayer, update, TICK_DT, SKILL_KEYS, levelUpSkill, endMatch, opponentTeam, fogView, rosterOf, getItem, SHOP, SHOP_INPUTS, handleShopInput, itemBadges } from '@lol1v1/shared';

// 시작 카운트다운 (5-1): 이 시간 동안 게임은 멈춰 있다 (게임 시간·미니언 일정·자동 골드 모두).
// 입력은 스킬 찍기(levelSkill)와 상점(buy·sell·undo)만 처리하고 나머지는 버린다. 전송 상태에는 countdown(남은 초)을 넣고,
// time은 -countdown으로 보내서(0을 향해 늘어남) 클라이언트 보간이 같은 시각 상태를 버리지 않게 한다.
export const START_COUNTDOWN = 3;

const MOVE_TYPES = ['move', 'attackMove'];
const SUMMONER_SLOTS = ['D', 'F'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
// 이동·어택땅·평타 명령: 한 틱에 여러 번 오면 마지막 것만 의미가 있다 (우클릭을 끌면 계속 온다)
const COMMAND_TYPES = ['move', 'attackMove', 'attack'];

/**
 * 클라이언트 입력을 확인해 서버가 쓸 입력으로 바꾼다. 받을 수 없으면 null
 * @param {string} playerId  보낸 사람 (소켓 주인)
 */
export function sanitizeInput(playerId, raw, { allowDebug = false, map = null } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw.type;
  // 좌표가 맵에서 아주 멀면(맵 크기의 coordRange배 밖) 버린다 (입력 보호)
  const okPos = (x, y) => {
    if (!isNum(x) || !isNum(y)) return false;
    if (!map) return true;
    const k = LIMITS.coordRange;
    return x >= -map.width * (k - 1) && x <= map.width * k && y >= -map.height * (k - 1) && y <= map.height * k;
  };
  if (MOVE_TYPES.includes(t)) {
    if (!okPos(raw.x, raw.y)) return null;
    return { playerId, type: t, x: raw.x, y: raw.y };
  }
  if (t === 'attack') {
    if (typeof raw.targetId !== 'string' || raw.targetId.length > LIMITS.maxIdLength) return null;
    return { playerId, type: t, targetId: raw.targetId };
  }
  if (t === 'stop' || t === 'recall' || t === 'surrender') return { playerId, type: t };
  if (t === 'levelSkill') {
    if (!SKILL_KEYS.includes(raw.skill)) return null;
    return { playerId, type: t, skill: raw.skill };
  }
  if (t === 'buy') {
    if (!Number.isInteger(raw.itemId) || !getItem(raw.itemId)) return null;
    return { playerId, type: t, itemId: raw.itemId };
  }
  if (t === 'sell') {
    if (!Number.isInteger(raw.slot) || raw.slot < 0 || raw.slot >= SHOP.slots) return null;
    if (!Number.isInteger(raw.itemId) || !getItem(raw.itemId)) return null;
    return { playerId, type: t, slot: raw.slot, itemId: raw.itemId };
  }
  if (t === 'useItem') {
    if (!Number.isInteger(raw.slot) || raw.slot < 0 || raw.slot >= SHOP.slots) return null;
    if (!Number.isInteger(raw.itemId) || !getItem(raw.itemId) || !okPos(raw.x, raw.y)) return null;
    return { playerId, type: t, slot: raw.slot, itemId: raw.itemId, x: raw.x, y: raw.y };
  }
  if (t === 'undo') return { playerId, type: t };
  if (t === 'cast') {
    if (!SKILL_KEYS.includes(raw.skill) || !okPos(raw.x, raw.y)) return null;
    return { playerId, type: t, skill: raw.skill, x: raw.x, y: raw.y };
  }
  if (t === 'summoner') {
    if (!SUMMONER_SLOTS.includes(raw.slot) || !okPos(raw.x, raw.y)) return null;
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
/** 안쪽까지 모든 숫자를 소수 셋째 자리로 (화면용이라 충분하고, 긴 소수를 보내지 않는다) */
function roundDeep(v) {
  if (typeof v === 'number') return Math.round(v * 1000) / 1000;
  if (Array.isArray(v)) return v.map(roundDeep);
  if (v === null || typeof v !== 'object') return v;
  const o = {};
  for (const k in v) o[k] = roundDeep(v[k]);
  return o;
}

function roundPos(o) {
  return { ...o, x: round1(o.x), y: round1(o.y) };
}

// 미니언에서 화면에 필요한 값. 이름·반경처럼 종류(minionType)로 정해지는 값은 보내지 않고
// 클라이언트가 shared 데이터(MINIONS)로 채운다 (client/src/net/snapshot.js)
// upgrade: 업그레이드 횟수 (대상 정보창의 공격력·레벨 배지 계산용)
const MINION_FIELDS = ['id', 'minionType', 'team', 'x', 'y', 'hp', 'maxHp', 'ghosted', 'attackTargetId', 'attackState', 'upgrade'];

// 챔피언에서 서버만 쓰는 값: 보내지 않는다 (화면 코드에서 필요해지면 여기서 뺀다)
const SERVER_ONLY_FIELDS = ['avoidSide', 'avoidTicks', 'patrolAnchor', 'lastChampionHit', 'attackWindupKeepRange', 'attackMoveWalking', 'seenItems', 'shopUndo',
  'itemMoveSpeed', 'itemMoveSpeedPercent', 'hpRegenBase', 'manaRegenBase', 'attackReduction', 'lethality', 'armorPen', 'magicPenFlat', 'magicPen', 'omnivamp', 'slowResist', 'tenacity', 'lifeSteal', 'moveProgress', 'growthAttackSpeed', 'attackWindupTargetId', 'revealed',
  'buffs', 'timers', 'burns', 'derived', 'energy', 'momentum', 'anguishTime', 'timelessTime', 'unseen', 'sizeBonus'];

/** 전송용 상태: 화면에 필요한 값만 */
export function snapshot(state) {
  const players = {};
  for (const id in state.players) {
    const p = state.players[id];
    players[id] = { ...roundPos(p), target: p.target && roundPos(p.target), attackMoveTarget: p.attackMoveTarget && roundPos(p.attackMoveTarget) };
    for (const f of SERVER_ONLY_FIELDS) delete players[id][f];
    // 민병대: 화면에는 있는지만 필요하다 (속도는 moveSpeed로 간다)
    players[id].homeguard = !!p.homeguard;
    if (!p.isDummy) delete players[id].dummyMode; // 허수아비 행동 (연습용)
    if (!Object.keys(p.itemStacks).length) delete players[id].itemStacks; // 처치 중첩은 있을 때만
    // 아이템 고유 효과: 내 스킬 바에 표시할 값만 (상대 것은 vision.js가 itemState를 빼서 없다)
    const badges = p.itemState && itemBadges(p);
    delete players[id].itemState;
    if (!Object.keys(p.itemCharges ?? {}).length) delete players[id].itemCharges;
    if (p.buffs.empowered) players[id].buffs = { empowered: p.buffs.empowered }; // 스킬 마나 표시용 (실체화 장비)
    for (const f of ['bonusRange', 'spellShield', 'stasis', 'itemGhosted']) if (!p[f]) delete players[id][f]; // 있을 때만
    for (const k in players[id].skills) {
      const { total, ...skill } = players[id].skills[k];
      players[id].skills = { ...players[id].skills, [k]: skill };
    }
    if (badges) players[id].itemBadges = badges;
    players[id] = roundDeep(players[id]);
    if (p.shopUndo.length) players[id].canUndo = true; // 상점 되돌리기 버튼
    if (isNum(p.gold)) players[id].gold = Math.floor(p.gold * 10) / 10; // 내림: 살 수 있는지 화면과 서버가 다르게 보지 않게
  }
  const minions = {};
  for (const id in state.minions) {
    const m = state.minions[id];
    const o = {};
    for (const f of MINION_FIELDS) o[f] = m[f];
    o.hp = round1(o.hp);
    if (m.cc.length) o.cc = m.cc; // 군중 제어 표시 (걸렸을 때만)
    minions[id] = roundPos(o);
  }
  return {
    time: state.time,
    tick: state.tick,
    players,
    turrets: Object.fromEntries(Object.entries(state.turrets).map(([id, { plateHits, burns, ...t }]) => [id, roundDeep(t)])), // plateHits·burns는 서버만 쓴다
    minions,
    projectiles: state.projectiles.map(({ hit, onHit, hitIds, raw, manaCost, speed, attackDamage, minionBonusDamage, landed, ...p }) => roundDeep(roundPos(p))), // 피해 계산용 값은 서버만 쓴다
    waves: { enabled: state.waves.enabled, nextWaveTime: state.waves.nextWaveTime, waveCount: state.waves.waveCount },
    ...(state.zones?.length ? { zones: state.zones.map(({ slow, perSecond, magicResist, next, ...z }) => roundPos(z)) } : {}), // 땅에 깔린 영역 (있을 때만)
    events: state.events,
    match: state.match, // 승리 조건과 결과 (5-2)
    ...(state.roster ? { roster: state.roster } : {}), // 모든 챔피언의 공개 값 (전장의 안개, shared/vision.js)
  };
}

/**
 * @param {object} opts
 * @param {string} opts.roomId
 * @param {{ id: string, name: string, team: 'blue'|'red' }[]} opts.players
 * @param {boolean} [opts.allowDebug]  개발자 입력 허용 (개발용 서버)
 * @param {number} [opts.countdown]  시작 카운트다운 (초)
 * @param {string} [opts.rule]  승리 조건 'classic' | 'free' (5-2)
 */
export function createRoomGame({ roomId, players, allowDebug = false, seed = 1, countdown = START_COUNTDOWN, rule = 'classic' }) {
  let state = createGameState({ seed, rule });
  for (const p of players) {
    const spawn = state.map.spawns[p.team];
    state = addPlayer(state, createPlayer({ id: p.id, name: p.name, team: p.team, x: spawn.x, y: spawn.y }));
  }
  let inputs = [];
  const ids = new Set(players.map((p) => p.id));
  let remaining = Math.max(0, countdown); // 시작 카운트다운 남은 시간

  /** 카운트다운 중 스킬 찍기·상점: 그 챔피언만 복사해서 바꾼다 (게임은 진행하지 않음) */
  function prepareNow(input) {
    const p = state.players[input.playerId];
    if (!p) return;
    const skills = {};
    for (const k in p.skills) skills[k] = { ...p.skills[k] };
    const copy = { ...p, skills };
    const done = input.type === 'levelSkill' ? levelUpSkill(copy, input.skill) : handleShopInput(copy, input, state.map);
    if (done) state = { ...state, players: { ...state.players, [copy.id]: copy } };
  }

  /** 전송용 상태 + 카운트다운. view: 보낼 상태 (기본은 안개 없는 전체) */
  const snap = (view = state) => (remaining > 0 ? { ...snapshot(view), time: -remaining, countdown: remaining } : snapshot(view));
  // 전장의 안개: [개발용 서버] '시야 전체 보기'를 켠 플레이어
  const seeAll = new Set();
  /** 한 플레이어에게 보낼 상태: 그 플레이어 팀 시야로 거른 것 (shared/vision.js fogView) */
  const viewFor = (playerId) => {
    const team = state.players[playerId]?.team;
    if (!team) return snap();
    if (seeAll.has(playerId)) return snap({ ...state, roster: rosterOf(state) });
    return snap(fogView(state, team));
  };
  // 이동 예측 (client/src/net/predictor.js): 입력 번호(seq)와 어디까지 처리했는지
  const received = new Map(); // playerId → 마지막으로 받은 번호
  const acked = new Map(); // playerId → 마지막 틱까지 처리한 번호
  /** viewFor + 그 플레이어만 보는 값(mine): 처리한 입력 번호, 돌아가는 쪽 (예측이 서버와 같은 쪽으로 돌게) */
  const snapFor = (playerId) => {
    const p = state.players[playerId];
    const mine = { ack: acked.get(playerId) ?? 0 };
    if (p?.avoidSide) Object.assign(mine, { avoidSide: p.avoidSide, avoidTicks: p.avoidTicks });
    return { ...viewFor(playerId), mine };
  };

  return {
    roomId,
    allowDebug,
    playerIds: () => [...ids],
    state: () => state,

    /** 입력 받기 (다음 틱에 처리). 받았으면 true */
    submit(playerId, raw) {
      if (!ids.has(playerId)) return false;
      if (Number.isSafeInteger(raw?.seq) && raw.seq >= 0) received.set(playerId, raw.seq); // 버리는 입력도 번호는 센다
      const input = sanitizeInput(playerId, raw, { allowDebug, map: state.map });
      if (!input) return false;
      // 입력 보호: 이동·어택땅·평타 명령은 이번 틱의 마지막 것 하나만, 나머지는 한 사람당 inputsPerTick개까지
      if (COMMAND_TYPES.includes(input.type)) {
        inputs = inputs.filter((i) => !(i.playerId === playerId && COMMAND_TYPES.includes(i.type)));
      } else {
        const n = inputs.filter((i) => i.playerId === playerId && !COMMAND_TYPES.includes(i.type)).length;
        if (n >= LIMITS.inputsPerTick) return false;
      }
      inputs.push(input);
      return true;
    },

    /** 한 틱 진행 (카운트다운 중에는 스킬 찍기·상점만) */
    step() {
      for (const [id, seq] of received) acked.set(id, seq);
      if (remaining > 0) {
        for (const input of inputs) if (input.type === 'levelSkill' || SHOP_INPUTS.includes(input.type)) prepareNow(input);
        inputs = [];
        remaining -= TICK_DT;
        if (remaining < 1e-6) remaining = 0;
        return state;
      }
      state = update(state, inputs, TICK_DT);
      inputs = [];
      return state;
    },

    /**
     * 나감·연결 끊김 (5-3): 끝나지 않은 경기를 이 플레이어 패배로 끝낸다 (카운트다운 중이어도). 끝냈으면 true
     * 마지막 상태의 events에 matchEnd를 넣어 둔다 (남은 사람에게 보낼 snapshot에 실린다)
     */
    forfeit(playerId, reason = 'left') {
      const p = state.players[playerId];
      if (!p || state.match?.ended) return false;
      const events = [];
      state = { ...state, match: endMatch(state.match, opponentTeam(p.team), reason, state.time, events), events };
      remaining = 0;
      return true;
    },

    /** 안개 없는 전체 상태 (검사·확인용) */
    snapshot: () => snap(),
    /** 이 플레이어에게 보낼 상태 (전장의 안개) */
    snapshotFor: snapFor,
    /** [개발용 서버] 이 플레이어의 '시야 전체 보기' 켜기/끄기 */
    setSeeAll(playerId, on) {
      if (!allowDebug || !ids.has(playerId)) return false;
      if (on) seeAll.add(playerId);
      else seeAll.delete(playerId);
      return true;
    },
    ended: () => state.match?.ended ?? null,
    countdown: () => remaining,

    /** 게임 시작 때 한 명에게 보낼 정보 */
    startPayload(playerId) {
      const me = players.find((p) => p.id === playerId);
      return { roomId, you: { id: playerId, team: me?.team }, players, map: state.map, allowDebug, countdown: remaining, state: snapFor(playerId) };
    },
  };
}
