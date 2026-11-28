// 체력·마나 자연 회복 (3-4). 챔피언 데이터의 hpRegen·manaRegen은 "5초당" 회복량이다.
// 매 틱 (회복량 ÷ 5 × dt)만큼 채우고 최대치를 넘지 않는다. 죽어 있는 동안은 회복하지 않는다.
// 미니언·포탑은 회복하지 않는다 (챔피언만 부른다).
// player는 update에서 복사한 객체라 직접 바꿔도 된다.

export const REGEN_PERIOD = 5; // 회복량 기준 시간 (초)

export function tickRegen(player, dt) {
  if (player.dead || player.hp <= 0) return;
  if (player.hpRegen > 0 && player.hp < player.maxHp) {
    player.hp = Math.min(player.maxHp, player.hp + (player.hpRegen / REGEN_PERIOD) * dt);
  }
  if (player.manaRegen > 0 && player.mana < player.maxMana) {
    player.mana = Math.min(player.maxMana, player.mana + (player.manaRegen / REGEN_PERIOD) * dt);
  }
}
