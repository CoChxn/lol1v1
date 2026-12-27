// 골드·경험치·레벨·CS.
// - 미니언 막타: 막타를 친 챔피언만 골드와 CS(+1). 미니언·포탑이 막타를 치면 아무도 받지 않는다.
// - 경험치: 적 미니언이 죽을 때 그 미니언 근처(xpRange, 중심 ~ 중심)에 있는 상대 팀 챔피언이 받는다 (막타와 무관).
// - 레벨: 누적 경험치로 정한다 (xpTable). 레벨이 오르면 능력치 성장·스킬 포인트 (leveling.js)
// - 시작 골드, 자동 골드(passiveGold)
// - 챔피언 처치: 처치한 챔피언에게 골드 + 죽은 챔피언 레벨에 따른 경험치 (처치 인정은 death.js)
// - 포탑 파괴: 부순 팀(포탑과 다른 팀) 챔피언 모두에게 turretReward 골드. 위치·막타와 상관없고 미니언이 부숴도 준다.
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.

import { onMinionKill } from './itemEffects.js';
import { onLevelUp, onUnitKill } from './itemPassive.js';
import { setChampionLevel } from './leveling.js';

// 경제 데이터 (숫자 조정은 여기서)
export const ECONOMY = {
  startingGold: 500, // 시작 골드
  // 자동 골드: startAt초부터 interval초마다 amount (매 틱 조금씩 나눠서 들어온다 = 초당 amount ÷ interval)
  passiveGold: { startAt: 65, amount: 20.4, interval: 10 },
  xpRange: 1400, // 경험치를 받는 거리 (죽은 미니언 중심 ~ 챔피언 중심)
  turretReward: 250, // 포탑 파괴: 부순 팀 챔피언 모두에게 (위치·막타와 상관없이)
  // 챔피언 처치 (death.js가 처치한 챔피언을 정한다)
  championKill: {
    gold: 300,
    assistWindow: 10, // 미니언·포탑이 마지막 일격이면, 이 시간(초) 안에 피해를 준 적 챔피언이 처치를 인정받는다
    // 죽은 챔피언 레벨별 경험치. xp[0] = 1레벨 ... xp[17] = 18레벨
    xp: [42, 114, 144, 174, 204, 234, 308, 392, 486, 590, 640, 690, 740, 790, 840, 890, 940, 990],
  },
  maxLevel: 18,
  // 레벨 n+1이 되는 데 필요한 누적 경험치 (xpTable[0] = 2레벨, ... xpTable[16] = 18레벨)
  xpTable: [280, 660, 1140, 1720, 2400, 3180, 4060, 5040, 6120, 7300, 8580, 9960, 11440, 13020, 14700, 16480, 18360],
};

const EPSILON = 1e-6;

/** 누적 경험치 → 레벨 (1 ~ maxLevel) */
export function levelFromXp(xp) {
  let level = 1;
  for (const need of ECONOMY.xpTable) {
    if (xp + EPSILON >= need) level++;
    else break;
  }
  return Math.min(level, ECONOMY.maxLevel);
}

/** 이번 레벨 안에서의 경험치 진행 { current, needed } (최대 레벨이면 needed = 0) */
export function levelProgress(xp) {
  const level = levelFromXp(xp);
  if (level >= ECONOMY.maxLevel) return { current: 0, needed: 0 };
  const prev = level === 1 ? 0 : ECONOMY.xpTable[level - 2];
  const next = ECONOMY.xpTable[level - 1];
  return { current: xp - prev, needed: next - prev };
}

/** 경험치를 더하고 레벨을 맞춘다. 오른 레벨 수를 돌려준다 */
export function addXp(player, amount) {
  const before = player.level;
  player.xp += amount;
  // 레벨이 오르면 능력치 성장·스킬 포인트 (leveling.js)
  setChampionLevel(player, levelFromXp(player.xp));
  if (player.level > before) onLevelUp(player); // 아이템 (itemPassive.js)
  return player.level - before;
}

/** 자동 골드 (매 틱). time: 이번 틱이 끝나는 시각 */
export function tickPassiveGold(player, time, dt) {
  const { startAt, amount, interval } = ECONOMY.passiveGold;
  const from = Math.max(time - dt, startAt);
  if (time <= from) return;
  player.gold += (amount / interval) * (time - from);
}

/**
 * 미니언이 죽었을 때 보상: 막타 챔피언에게 골드·CS, 근처 상대 팀 챔피언에게 경험치
 * @param {object} minion  죽은 미니언
 * @param {string|null} killerId  막타 유닛 ID
 * @param {object} players  챔피언 목록
 */
export function rewardMinionKill(minion, killerId, players, ctx) {
  const killer = killerId && players[killerId];
  if (killer && killer.team !== minion.team) {
    killer.gold += minion.gold;
    killer.cs += 1;
    ctx.events.push({ type: 'gold', targetId: killer.id, amount: minion.gold, x: minion.x, y: minion.y });
    onUnitKill(killer, minion, ctx); // 공허한 광휘 (itemPassive.js)
    onMinionKill(killer, minion, ctx); // 수확의 낫 (itemEffects.js)
  }
  const xp = minion.xp ?? 0;
  for (const id in players) {
    const p = players[id];
    if (p.team === minion.team || p.hp <= 0) continue;
    if (Math.hypot(p.x - minion.x, p.y - minion.y) > ECONOMY.xpRange) continue;
    const levels = addXp(p, xp);
    ctx.events.push({ type: 'xp', targetId: p.id, amount: xp });
    if (levels > 0) ctx.events.push({ type: 'levelUp', targetId: p.id, level: p.level });
  }
}

/** 포탑이 부서졌을 때 보상: 상대 팀 챔피언 모두에게 골드 (전역) */
export function rewardTurretKill(turret, players, ctx) {
  for (const id in players) {
    const p = players[id];
    if (p.team === turret.team) continue;
    p.gold += ECONOMY.turretReward;
    ctx.events.push({ type: 'gold', targetId: p.id, amount: ECONOMY.turretReward, x: turret.x, y: turret.y, turret: true });
  }
}

/** 챔피언 처치 보상: 처치한 챔피언에게 골드와 (죽은 챔피언 레벨에 따른) 경험치 */
export function rewardChampionKill(victim, killer, ctx) {
  const { gold, xp } = ECONOMY.championKill;
  killer.gold += gold;
  ctx.events.push({ type: 'gold', targetId: killer.id, amount: gold, x: victim.x, y: victim.y, kill: true });
  const amount = xp[Math.min(Math.max(victim.level ?? 1, 1), xp.length) - 1];
  const levels = addXp(killer, amount);
  ctx.events.push({ type: 'xp', targetId: killer.id, amount });
  if (levels > 0) ctx.events.push({ type: 'levelUp', targetId: killer.id, level: killer.level });
}
