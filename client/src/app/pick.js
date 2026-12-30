// 클릭한 지점의 유닛 찾기.
// - pickEnemy: 선택 반경(selectionRadius) 안에 있는 적 중 마우스에 가장 가까운 적.
//   (클릭은 넉넉하게 선택 반경, 공격 판정은 정확하게 게임플레이 반경. 실제 공격 가능 여부는 shared 로직이 다시 확인한다)
import { game, hudState, isOnlineGame } from './state.js';

export function pickEnemy(wx, wy) {
  const view = (isOnlineGame() ? game.state : game.lastView) ?? game.state; // 보이는 것만 (전장의 안개)
  const me = view.players[game.myId];
  if (!me) return null;
  let best = null;
  let bestDist = Infinity;
  // 챔피언·포탑·미니언 모두 우클릭으로 평타 대상이 된다
  const units = [...Object.values(view.players), ...Object.values(view.turrets ?? {}), ...Object.values(view.minions ?? {})];
  for (const p of units) {
    const id = p.id;
    if (p.team === me.team || p.hp <= 0 || p.targetable === false) continue;
    const d = Math.hypot(p.x - wx, p.y - wy);
    if (d <= p.selectionRadius && d < bestDist) {
      best = id;
      bestDist = d;
    }
  }
  return best;
}

/** 그 지점의 유닛 (대상 정보창): 살아 있는 챔피언·미니언, 부서지지 않은 포탑 중 가장 가까운 것 */
export function pickUnit(wx, wy) {
  const s = (isOnlineGame() ? hudState() : game.lastView) ?? hudState(); // 보이는 것만 (전장의 안개)
  let best = null;
  let bestDist = Infinity;
  const units = [...Object.values(s.players), ...Object.values(s.turrets ?? {}).filter((t) => !t.destroyed), ...Object.values(s.minions ?? {})];
  for (const u of units) {
    if (u.hp <= 0) continue;
    const d = Math.hypot(u.x - wx, u.y - wy);
    if (d <= (u.selectionRadius ?? u.gameplayRadius) && d < bestDist) {
      best = u.id;
      bestDist = d;
    }
  }
  return best;
}
