// 챔피언 사망과 부활.
// - 체력이 0이 되면(이번 틱의 피해가 모두 끝난 뒤) 사망: 행동 불가, 대상 지정 불가, 몸 충돌 없음.
//   시전·평타·이동 명령·선입력, 효과, 표식, 패시브 중첩을 지운다. 쿨타임·자동 골드는 계속 흐른다.
// - 부활 대기(레벨별 respawnTime)가 끝나면 부활 지점에서 체력·마나를 채워 다시 나온다.
//   부활 지점: 진영 시작 지점. 허수아비는 놓여 있던 자리(patrolAnchor).
// - 처치 인정: 마지막 일격이 적 챔피언이면 그 챔피언. 미니언·포탑이면 최근 assistWindow초 안에
//   피해를 준 적 챔피언 중 가장 마지막 챔피언. 없으면 아무도 보상을 받지 않는다. (보상: economy.js)
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { ECONOMY, rewardChampionKill } from './economy.js';
import { cancelAttack } from './attack.js';
import { addTakedownStacks } from './items.js';
import { clearItemState } from './itemEffects.js';
import { clearItemBuffs, onItemDeath, onTakedown, tryRevive } from './itemPassive.js';

// 사망·부활 데이터 (숫자 조정은 여기서)
export const DEATH = {
  // 레벨별 부활 대기 시간 (초). respawnTime[0] = 1레벨 ... respawnTime[17] = 18레벨
  respawnTime: [6, 6, 8, 8, 10, 12, 16, 21, 26, 32.5, 35, 37.5, 40, 42.5, 45, 47.5, 50, 52.5],
};

const EPSILON = 1e-6;

/** 레벨의 부활 대기 시간 */
export function respawnTimeFor(level) {
  const t = DEATH.respawnTime;
  return t[Math.min(Math.max(level, 1), t.length) - 1];
}

/** 이번 틱 피해 이벤트로 '마지막으로 나를 때린 적 챔피언'을 기록한다 (처치 인정용) */
export function recordChampionHits(players, events, time) {
  for (const ev of events) {
    if (ev.type !== 'damage' || !(ev.amount > 0)) continue;
    const victim = players[ev.targetId];
    const source = players[ev.sourceId];
    if (victim && source && source.team !== victim.team) victim.lastChampionHit = { id: source.id, time };
  }
}

/** 처치한 챔피언 찾기 (없으면 null) */
function findKiller(victim, players, events, time) {
  const last = events.filter((e) => e.type === 'damage' && e.targetId === victim.id && e.amount > 0).pop();
  const direct = last && players[last.sourceId];
  if (direct && direct.team !== victim.team) return direct;
  const h = victim.lastChampionHit;
  if (h && time - h.time <= ECONOMY.championKill.assistWindow + EPSILON) {
    const p = players[h.id];
    if (p && p.team !== victim.team) return p;
  }
  return null;
}

/** 사망 처리: 상태를 지우고 부활 대기를 시작한다 */
export function killChampion(player) {
  cancelAttack(player);
  player.hp = 0;
  player.dead = true;
  player.targetable = false;
  player.respawnTimer = respawnTimeFor(player.level ?? 1);
  player.target = null;
  player.casting = null;
  player.queuedCommand = null;
  player.queuedCasts = {};
  player.commandLockTicks = 0;
  player.attackWindup = null;
  player.attackWindupTargetId = null;
  player.attackWindupKeepRange = false;
  player.attackTimer = 0;
  player.attackTimerTotal = 0;
  player.effects = [];
  clearItemState(player);
  clearItemBuffs(player);
  player.cc = [];
  player.shields = [];
  player.homeguard = null;
  player.marks = [];
  player.passive = { stacks: 0, remaining: 0 };
  player.lastChampionHit = null;
}

/** 부활: (x, y)에서 체력·마나를 가득 채워 다시 나온다 */
export function reviveChampion(player, x, y) {
  player.dead = false;
  player.targetable = true;
  player.respawnTimer = 0;
  player.hp = player.maxHp;
  player.mana = player.maxMana;
  if (Number.isFinite(x) && Number.isFinite(y)) {
    player.x = x;
    player.y = y;
  }
  player.target = null;
}

/** 부활 지점: 허수아비는 놓여 있던 자리, 나머지는 진영 시작 지점 */
export function respawnPoint(player, map) {
  if (player.isDummy && player.patrolAnchor) return player.patrolAnchor;
  return map.spawns[player.team];
}

/** 매 틱 (피해가 모두 끝난 뒤): 새로 죽은 챔피언 처리 */
export function updateDeaths(players, events, time, ctx = { events }) {
  recordChampionHits(players, events, time);
  for (const id in players) {
    const p = players[id];
    if (p.dead || p.hp > 0) continue;
    if (tryRevive(p, ctx)) continue; // 수호 천사
    const killer = findKiller(p, players, events, time);
    const recent = p.lastChampionHit && time - p.lastChampionHit.time <= 3 + EPSILON ? p.lastChampionHit.id : null;
    onItemDeath(p, players, ctx);
    killChampion(p);
    events.push({ type: 'championKill', victimId: p.id, killerId: killer?.id ?? null, respawnTime: p.respawnTimer, x: p.x, y: p.y });
    if (killer) {
      rewardChampionKill(p, killer, { events });
      addTakedownStacks(killer);
      onTakedown(killer, p, recent === killer.id, ctx);
    }
  }
}

/** 매 틱 (시작): 부활 대기 진행, 끝나면 부활 */
export function tickRespawn(player, map, dt, events) {
  if (!player.dead) return;
  player.respawnTimer = Math.max(0, player.respawnTimer - dt);
  if (player.respawnTimer > EPSILON) return;
  const pos = respawnPoint(player, map);
  reviveChampion(player, pos.x, pos.y);
  events.push({ type: 'respawn', targetId: player.id });
}
