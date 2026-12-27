// 체력·마나 자연 회복 (3-4). 챔피언 데이터의 hpRegen·manaRegen은 "5초당" 회복량이다.
// 매 틱 (회복량 ÷ 5 × dt)만큼 채우고 최대치를 넘지 않는다. 죽어 있는 동안은 회복하지 않는다.
// 미니언·포탑은 회복하지 않는다 (챔피언만 부른다).
// player는 update에서 복사한 객체라 직접 바꿔도 된다.

import { getChampion } from './champions/index.js';
import { statAtLevel } from './leveling.js';
import { healPower } from './combat.js';

export const REGEN_PERIOD = 5; // 회복량 기준 시간 (초)

/** 총 체력 회복 (5초당): 지금 값 + 아이템의 "기본 체력 회복 +n%" (챔피언의 지금 레벨 기본값 기준) */
export function totalHpRegen(player) {
  if (!(player.hpRegenBase > 0)) return player.hpRegen;
  const champ = getChampion(player.championId);
  return player.hpRegen + statAtLevel(champ.hpRegen ?? 0, champ.growth?.hpRegen, player.level ?? 1) * player.hpRegenBase;
}

/** 총 마나 회복 (5초당): 체력과 같은 방식 */
export function totalManaRegen(player) {
  if (!(player.manaRegenBase > 0)) return player.manaRegen;
  const champ = getChampion(player.championId);
  return player.manaRegen + statAtLevel(champ.manaRegen ?? 0, champ.growth?.manaRegen, player.level ?? 1) * player.manaRegenBase;
}

export function tickRegen(player, dt) {
  if (player.dead || player.hp <= 0) return;
  const hpRegen = totalHpRegen(player);
  if (hpRegen > 0 && player.hp < player.maxHp) {
    player.hp = Math.min(player.maxHp, player.hp + (hpRegen / REGEN_PERIOD) * dt * healPower(player));
  }
  const manaRegen = totalManaRegen(player);
  if (manaRegen > 0 && player.mana < player.maxMana) {
    player.mana = Math.min(player.maxMana, player.mana + (manaRegen / REGEN_PERIOD) * dt);
  }
}
