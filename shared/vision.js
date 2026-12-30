// 시야 (전장의 안개). 렌더링·네트워크와 무관한 순수 함수.
// - 시야를 주는 것: 살아 있는 우리 챔피언, 우리 미니언, 부서지지 않은 우리 포탑. 각각 반지름 안을 본다
// - 상대 유닛은 중심이 우리 시야 원 안이거나, 시야가 밝혀진 동안(revealed > 0, 예: 레인저 E) 보인다
// - 포탑은 항상 보인다 (위치·체력·파괴). 우리 팀 유닛은 당연히 보인다
// 서버는 이 결과로 플레이어마다 보이는 것만 보내고(server/src/game.js), 연습 모드는 화면에서 같은 함수로 거른다.
import { TURRET } from './turret.js';

// 시야 거리 (숫자 조정은 여기서). 포탑은 TURRET.visionRange
export const VISION = {
  champion: 1200,
  minion: 1100,
};

/** 유닛의 시야 거리 (시야를 주지 않으면 0) */
function sightOf(u) {
  const kind = u.unitType ?? 'champion';
  if (kind === 'turret') return u.destroyed ? 0 : u.visionRange ?? TURRET.visionRange;
  if (u.dead || u.hp <= 0) return 0;
  if (kind === 'minion') return VISION.minion;
  return VISION.champion;
}

/** 모든 유닛 (챔피언·미니언·포탑) */
function allUnits(state) {
  return [...Object.values(state.players ?? {}), ...Object.values(state.minions ?? {}), ...Object.values(state.turrets ?? {})];
}

/** 그 팀의 시야 원 목록 [{ x, y, r }] (안개 그리기·보임 판정용) */
export function visionSources(state, team) {
  const out = [];
  for (const u of allUnits(state)) {
    if (u.team !== team) continue;
    const r = sightOf(u);
    if (r > 0) out.push({ x: u.x, y: u.y, r });
  }
  return out;
}

/** (x, y)가 시야 원들 안인지 */
export function inVision(sources, x, y) {
  for (const s of sources) {
    if (Math.hypot(x - s.x, y - s.y) <= s.r) return true;
  }
  return false;
}

/**
 * 그 팀이 볼 수 있는 유닛 ID 집합 (우리 팀 유닛, 포탑, 시야 안이거나 시야가 밝혀진 상대 유닛)
 * @param {Array} [sources]  미리 구한 시야 원 (없으면 계산)
 */
export function visibleSet(state, team, sources = visionSources(state, team)) {
  const ids = new Set();
  for (const u of allUnits(state)) {
    const kind = u.unitType ?? 'champion';
    if (u.team === team || kind === 'turret' || (u.revealed ?? 0) > 0 || inVision(sources, u.x, u.y)) ids.add(u.id);
  }
  return ids;
}

// 항상 보내는 이벤트 (위치를 드러내지 않는 경기 소식)
const GLOBAL_EVENTS = new Set(['championKill', 'turretDestroyed', 'plateBroken', 'matchEnd', 'minionDeath']);
// 본인 팀에게만 보내는 이벤트 (골드·경험치·레벨)
const OWN_EVENTS = new Set(['gold', 'xp', 'levelUp']);
// 점수판·위쪽 정보에 쓰는 챔피언 공개 값 (시야와 상관없이 보낸다. 롤 점수판처럼)
const ROSTER_FIELDS = ['id', 'name', 'team', 'championId', 'level', 'kills', 'deaths', 'cs', 'dead', 'respawnTimer'];

/** 아이템이 바뀐 챔피언이 상대에게 보이면, 상대가 아는 아이템(seenItems)을 새로 맞춘다. players를 직접 바꾼다 (update.js) */
export function updateSeenItems(state) {
  for (const id in state.players) {
    const p = state.players[id];
    if (p.seenItems === p.items) continue;
    const enemy = p.team === 'blue' ? 'red' : 'blue';
    if (visibleSet(state, enemy).has(id)) p.seenItems = p.items;
  }
}

/**
 * 모든 챔피언의 공개 값 { [id]: { id, name, team, championId, level, kills, deaths, cs, dead, respawnTimer, items } }
 * @param {string} [team]  보는 팀. 있으면 상대의 아이템은 마지막으로 봤을 때의 것
 */
export function rosterOf(state, team) {
  const roster = {};
  for (const id in state.players ?? {}) {
    const p = state.players[id];
    const r = {};
    for (const f of ROSTER_FIELDS) r[f] = p[f];
    r.items = team && p.team !== team ? p.seenItems : p.items;
    roster[id] = r;
  }
  return roster;
}

const hideCooldowns = (summoners = {}) => Object.fromEntries(Object.entries(summoners).map(([slot, { spell }]) => [slot, { spell, cooldown: 0 }]));

/**
 * 그 팀이 보는 화면용 상태 (전장의 안개). 원본은 바꾸지 않는다.
 * - players: 보이는 챔피언만 (상대 챔피언에게서는 골드와 소환사 주문 쿨타임을 뺀다)
 * - roster: 모든 챔피언의 공개 값 (점수판·오른쪽 위 경기 정보·카운트다운 이름)
 * - minions: 보이는 미니언만 / turrets: 모두
 * - projectiles: 우리 팀 것, 보이는 위치의 것, 우리 유닛을 노리는 것
 * - zones: 우리 팀 것과 중심이 보이는 것
 * - events: 경기 소식은 항상, 골드·경험치·레벨은 우리 팀 것만, 나머지는 우리 팀이나 보이는 유닛에 관한 것만
 * - 경기가 끝났으면 안개 없이 모두 보낸다 (결과 화면 통계)
 */
export function fogView(state, team) {
  if (state.match?.ended) return { ...state, roster: rosterOf(state) };
  const roster = rosterOf(state, team);

  const sources = visionSources(state, team);
  const visible = visibleSet(state, team, sources);
  const players = {};
  for (const id in state.players ?? {}) {
    const p = state.players[id];
    if (!visible.has(id)) continue;
    if (p.team === team) players[id] = p;
    else {
      const { gold: _hidden, itemState: _state, itemCharges: _charges, timers: _timers, energy: _energy, momentum: _momentum, unseen: _unseen, ...rest } = p; // 상대 골드·아이템 상태는 보내지 않는다
      // 상대 소환사 주문은 종류만. 남은 쿨타임은 롤처럼 알려 주지 않는다 (항상 0으로 보인다)
      players[id] = { ...rest, summoners: hideCooldowns(p.summoners) };
    }
  }
  const minions = {};
  for (const id in state.minions ?? {}) if (visible.has(id)) minions[id] = state.minions[id];
  const units = { ...state.players, ...state.minions, ...state.turrets };
  const mine = (id) => units[id]?.team === team;
  const seen = (id) => id != null && (visible.has(id) || mine(id));
  const projectiles = (state.projectiles ?? []).filter(
    (pr) => pr.team === team || mine(pr.ownerId) || mine(pr.targetId) || inVision(sources, pr.x, pr.y),
  );
  const events = (state.events ?? []).filter((ev) => {
    if (GLOBAL_EVENTS.has(ev.type)) return true;
    if (OWN_EVENTS.has(ev.type)) return mine(ev.targetId);
    return seen(ev.targetId) || seen(ev.sourceId);
  });
  const zones = (state.zones ?? []).filter((z) => z.team === team || inVision(sources, z.x, z.y));
  return { ...state, players, roster, minions, projectiles, zones, events };
}
