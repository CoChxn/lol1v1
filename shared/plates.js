// 포탑 방패 (롤 2026 시즌 규칙). 숫자는 turret.js의 TURRET.plates
//
// - 포탑마다 방패 5칸. 잃은 체력 비율이 breakAt의 각 값에 닿을 때마다 하나씩 깨진다 (누가 때렸는지와 무관).
//   경기 내내 유지된다 (14분에 사라지지 않는다). 한 번에 여러 칸이 깨질 수도 있다
// - 골드: 한 칸마다 gold. goldDecay.startAt초부터 1분마다 perMinute씩 줄어 min에서 멈춘다.
//   받는 사람: 살아 있는 상대 팀 챔피언 중 포탑 중심에서 goldRange 안(중심 ~ 중심)에 있거나,
//   최근 hitWindow초 안에 그 포탑에 피해를 준 챔피언. 여럿이면 나눠 갖고, 없으면 골드는 사라진다
//   (포탑 파괴 골드 ECONOMY.turretReward와는 따로 받는다)
// - 단단해짐: 깨질 때마다 resistTime초 동안 방어력·마법 저항력 +resist. 여러 칸이면 합쳐진다 (tickTurret)
//
// turret·player는 update에서 복사한 객체라 직접 바꿔도 된다. (안쪽 배열·객체는 새로 만들어 교체한다)
import { TURRET } from './turret.js';

const EPSILON = 1e-6;

/** 게임 시간(초)에 따른 방패 한 칸 골드 */
export function plateGold(time) {
  const { gold, goldDecay } = TURRET.plates;
  if (time + EPSILON < goldDecay.startAt) return gold;
  const minutes = Math.floor((time - goldDecay.startAt) / 60 + EPSILON) + 1;
  return Math.max(gold - goldDecay.perMinute * minutes, goldDecay.min);
}

/** 골드를 받을 챔피언들 */
function plateReceivers(turret, players, time) {
  const { goldRange, hitWindow } = TURRET.plates;
  return Object.values(players).filter((p) => {
    if (p.team === turret.team || p.dead || p.hp <= 0) return false;
    if (Math.hypot(p.x - turret.x, p.y - turret.y) <= goldRange) return true;
    const hitAt = turret.plateHits[p.id];
    return hitAt !== undefined && time - hitAt <= hitWindow + EPSILON;
  });
}

/** 이번 틱 피해로 깨진 방패 처리 (매 틱, 이번 틱 피해가 모두 끝난 뒤, 파괴 확인 전에) */
export function updatePlates(turret, players, ctx, time) {
  if (turret.destroyed) return;
  for (const ev of ctx.events) {
    if (ev.type !== 'damage' || ev.targetId !== turret.id || !(ev.amount > 0) || !players[ev.sourceId]) continue;
    turret.plateHits = { ...turret.plateHits, [ev.sourceId]: time };
  }
  const { breakAt, resistTime } = TURRET.plates;
  const lost = 1 - Math.max(turret.hp, 0) / turret.maxHp;
  const left = breakAt.filter((at) => lost + EPSILON < at).length;
  while (turret.plates > left) {
    turret.plates--;
    turret.plateBuffs = [...turret.plateBuffs, resistTime];
    ctx.events.push({ type: 'plateBroken', turretId: turret.id, x: turret.x, y: turret.y, left: turret.plates });
    const receivers = plateReceivers(turret, players, time);
    for (const p of receivers) {
      const amount = plateGold(time) / receivers.length;
      p.gold += amount;
      ctx.events.push({ type: 'gold', targetId: p.id, amount, x: turret.x, y: turret.y, plate: true });
    }
  }
}
