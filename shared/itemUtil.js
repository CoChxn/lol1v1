// 아이템 효과 파일들이 같이 쓰는 도구: 가진 효과 찾기, 근접·원거리·레벨 값, 주변 적 찾기.
import { getItem } from './items.js';
import { getChampion } from './champions/index.js';
import { statAtLevel } from './leveling.js';

/** 갖고 있는 아이템 중 그 효과가 있는 것 [{ id, data }] (같은 아이템은 한 번만) */
export function owned(player, kind) {
  const out = [];
  for (const id of new Set(player?.items ?? [])) {
    const data = getItem(id)?.effects?.[kind];
    if (data) out.push({ id, data });
  }
  return out;
}

/** 그 효과의 데이터 하나 (없으면 null) */
export const ownedOne = (player, kind) => owned(player, kind)[0]?.data ?? null;

export const isMelee = (player) => getChampion(player.championId).attack.type === 'melee';

/** 근접·원거리에 따라 다른 값 { melee, ranged }, 또는 값 하나 */
export const byRange = (player, v) => (v?.melee === undefined ? v : isMelee(player) ? v.melee : v.ranged);

/** 레벨에 따라 고르게 오르는 값 [처음, 끝] (levels: 오르기 시작하는 레벨과 끝나는 레벨). 숫자면 그대로 */
export function byLevel(player, value, [start, end] = [1, 18]) {
  if (!Array.isArray(value)) return value;
  const t = Math.min(Math.max(((player.level ?? 1) - start) / (end - start), 0), 1);
  return value[0] + (value[1] - value[0]) * t;
}

/** 레벨만으로 정해지는 기본 능력치 (추가 체력·마나·방어력 계산용) */
export function baseStat(player, stat) {
  const champ = getChampion(player.championId);
  return statAtLevel(champ[stat] ?? 0, champ.growth?.[stat], player.level ?? 1);
}
export const bonusStat = (player, stat) => Math.max(0, player[stat] - baseStat(player, stat));
export const bonusAd = (player) => Math.max(0, player.attackDamage - player.baseAttackDamage);

export const isChampion = (u) => (u.unitType ?? 'champion') === 'champion';
export const isTurret = (u) => u.unitType === 'turret';
const alive = (u) => u.hp > 0 && u.targetable !== false && !u.destroyed;

/** (x, y)에서 radius 안(가장자리 기준)의 적 챔피언·미니언, 가까운 순서. ctx.units: 모든 유닛 (update.js) */
export function enemiesNear(ctx, team, x, y, radius, except = null) {
  const out = [];
  for (const u of Object.values(ctx.units ?? {})) {
    if (u.team === team || isTurret(u) || !alive(u) || u === except) continue;
    const d = Math.hypot(u.x - x, u.y - y) - u.gameplayRadius;
    if (d <= radius) out.push({ u, d });
  }
  return out.sort((a, b) => a.d - b.d).map((e) => e.u);
}

export const enemyChampionsNear = (ctx, player, radius) => enemiesNear(ctx, player.team, player.x, player.y, radius).filter(isChampion);
