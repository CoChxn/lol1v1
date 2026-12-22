// 민병대: 우리 진영(우물)에서 라인으로 나갈 때 이동속도가 크게 빨라지는 효과 (롤 26.1 규칙).
//
// - 받는 때: 우리 진영 회복 범위(RECALL.fountainRadius) 안에 있는 동안 항상
//   (경기 시작, 귀환 도착, 부활, 걸어서 돌아온 경우 모두). 허수아비는 받지 않는다
// - 속도: 진영 안에서는 start, 나가면 decayTime초에 걸쳐 end까지 일정하게 줄고, 그 뒤로는 end가 유지된다
//   lateAt초(14분)부터는 late 값을 쓴다. 퍼센트 증가라 다른 퍼센트 증가와 더해지고 soft cap도 적용된다 (movement.js)
// - 사라지는 때 (진영에 다시 들어가야 받는다):
//   - 끝 지점 도착: 우리 포탑보다 turretGap만큼 뒤.
//     lateAt 이후이거나 포탑이 하나라도 부서졌으면, 가장 앞선 아군 미니언보다 minionGap만큼 뒤
//     (그 지점이 우리 포탑 뒤 끝 지점보다 뒤면 포탑 쪽을 쓴다)
//   - 전투: 피해를 주거나 받음 (챔피언·미니언·포탑 모두)
//   - 죽음 (death.js)
//
// player.homeguard: null | { elapsed: 진영을 나온 뒤 흐른 시간(초), bonus: 지금 이동속도 증가 비율 }
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { worldToLane } from './map.js';
import { inFountain } from './recall.js';
import { TURRET } from './turret.js';

// 민병대 데이터 (숫자 조정은 여기서)
export const HOMEGUARD = {
  early: { start: 0.8, end: 0.4 }, // 이동속도 증가 비율: 진영 안 → 다 줄어든 뒤
  late: { start: 1.5, end: 0.65 }, // lateAt초부터
  lateAt: 14 * 60, // 이 시각(초)부터 late 값과 미니언 기준 끝 지점
  decayTime: 4, // 진영을 나온 뒤 start에서 end까지 줄어드는 시간 (초)
  turretGap: 500, // 끝 지점: 우리 포탑보다 이만큼 뒤 (라인 방향 거리)
  minionGap: 2000, // 끝 지점: 가장 앞선 아군 미니언보다 이만큼 뒤
};

/** 라인에서 우리 진영 끝부터 앞으로 나아간 거리 */
function progress(map, team, x, y) {
  const { u } = worldToLane(map, x, y);
  return team === 'red' ? map.lane.length - u : u;
}

/** 민병대가 끝나는 지점 (우리 진영 끝부터 라인 방향 거리) */
export function homeguardEnd(team, map, time, turrets = {}, minions = {}) {
  const turretU = TURRET.positions[team].u;
  const behindTurret = (team === 'red' ? map.lane.length - turretU : turretU) - HOMEGUARD.turretGap;
  const followMinions = time >= HOMEGUARD.lateAt || Object.values(turrets).some((t) => t.destroyed);
  if (!followMinions) return behindTurret;
  let front = -Infinity;
  for (const id in minions) {
    const m = minions[id];
    if (m.team === team && m.hp > 0) front = Math.max(front, progress(map, team, m.x, m.y));
  }
  return Math.max(behindTurret, front - HOMEGUARD.minionGap);
}

/** 매 틱 (이동속도 계산 전): 진영 안이면 받고, 밖이면 줄어들거나 끝 지점에서 사라진다 */
export function tickHomeguard(player, map, time, dt, turrets, minions) {
  if (player.dead || player.hp <= 0 || player.isDummy) {
    player.homeguard = null;
    return;
  }
  const { start, end } = time >= HOMEGUARD.lateAt ? HOMEGUARD.late : HOMEGUARD.early;
  if (inFountain(player, map)) {
    player.homeguard = { elapsed: 0, bonus: start };
    return;
  }
  if (!player.homeguard) return;
  if (progress(map, player.team, player.x, player.y) >= homeguardEnd(player.team, map, time, turrets, minions)) {
    player.homeguard = null;
    return;
  }
  const elapsed = player.homeguard.elapsed + dt;
  const t = Math.min(elapsed / HOMEGUARD.decayTime, 1);
  player.homeguard = { elapsed, bonus: start + (end - start) * t };
}

/** 이번 틱에 피해를 주거나 받았으면 사라진다 (매 틱, 이번 틱 피해가 모두 끝난 뒤) */
export function endHomeguardInCombat(player, events) {
  if (!player.homeguard) return;
  if (events.some((ev) => ev.type === 'damage' && (ev.targetId === player.id || ev.sourceId === player.id))) player.homeguard = null;
}
