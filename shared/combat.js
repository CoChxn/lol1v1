// 체력·보호막·마나 변화, 흡혈. player는 update에서 복사한 객체라 직접 바꿔도 된다.
//
// 보호막: player.shields [{ amount, remaining, total }]
// - 방어력으로 줄어든 뒤의 피해를 체력 대신 받는다. 여러 개면 먼저 끝나는 것부터 깎인다
// - 시간이 끝나거나 다 깎이거나 죽으면 사라진다. 배열과 그 안의 객체는 새로 만들어 교체한다
// 흡혈(lifeSteal, 0~1): 평타로 실제로 준 피해(방어력 적용 뒤, 보호막이 막은 피해 포함)의 비율만큼 회복한다.
//   스킬·표식 피해와 포탑을 때린 평타는 해당 없음
// 모든 피해 흡혈(omnivamp, 0~1): 평타·스킬·표식으로 실제로 준 피해의 비율만큼 회복한다. 포탑은 해당 없음.
//   광역 스킬(관통 투사체)로 미니언을 맞히면 OMNIVAMP_AREA_MINION만큼만

const EPSILON = 1e-6;

export const OMNIVAMP_AREA_MINION = 0.33;

/**
 * 피해를 준다: 보호막 → 체력 순서. 체력은 0 아래로 내려가지 않는다. 무적(invulnerable)이면 깎이지 않는다.
 * @returns {{ amount: number, shielded: number }} amount: 실제로 들어간 피해 (보호막이 막은 것 포함), shielded: 그중 보호막이 막은 양
 */
export function applyDamage(player, amount) {
  if (player.invulnerable || player.hp <= 0) return { amount: 0, shielded: 0 };
  const shielded = player.shields?.length ? absorb(player, amount) : 0;
  const before = player.hp;
  player.hp = Math.max(0, player.hp - (amount - shielded));
  return { amount: shielded + before - player.hp, shielded };
}

/** 보호막으로 막은 양 (먼저 끝나는 보호막부터) */
function absorb(player, amount) {
  let left = amount;
  player.shields = [...player.shields]
    .sort((a, b) => a.remaining - b.remaining)
    .map((s) => {
      const used = Math.min(s.amount, left);
      left -= used;
      return { ...s, amount: s.amount - used };
    })
    .filter((s) => s.amount > EPSILON);
  return amount - left;
}

/** 피해 이벤트에 덧붙일 값 { amount, shielded? } */
export function damageResult({ amount, shielded }) {
  return shielded > 0 ? { amount, shielded } : { amount };
}

/** 보호막이 전부 막아 체력이 깎이지 않은 피해인지 (귀환이 끊기지 않는다, recall.js) */
export function fullyShielded(ev) {
  return ev.shielded > 0 && ev.amount - ev.shielded <= EPSILON;
}

/** 보호막을 준다. duration은 초 */
export function addShield(player, amount, duration) {
  if (!player.shields || player.hp <= 0 || !(amount > 0) || !(duration > 0)) return;
  player.shields = [...player.shields, { amount, remaining: duration, total: duration }];
}

/** 보호막 시간 감소 (매 틱) */
export function tickShields(player, dt) {
  if (!player.shields?.length) return;
  player.shields = player.shields.map((s) => ({ ...s, remaining: s.remaining - dt })).filter((s) => s.remaining > EPSILON);
}

/** 남은 보호막 합계 */
export function totalShield(player) {
  return (player.shields ?? []).reduce((sum, s) => sum + s.amount, 0);
}

/**
 * 체력을 amount만큼 회복한다. 최대 체력을 넘지 않고, 죽었으면 회복하지 않는다.
 * ctx를 넘기면 회복 숫자용 이벤트를 낸다: { type: 'heal', targetId, amount }
 * @returns {number} 실제로 회복한 양
 */
export function heal(player, amount, ctx) {
  if (player.hp <= 0 || !(amount > 0)) return 0;
  const before = player.hp;
  player.hp = Math.min(player.maxHp, player.hp + amount);
  const healed = player.hp - before;
  if (healed > 0) ctx?.events.push({ type: 'heal', targetId: player.id, amount: healed });
  return healed;
}

/** 평타 흡혈 (모든 피해 흡혈 포함): dealt = 실제로 준 피해 */
export function applyLifeSteal(attacker, target, dealt, ctx) {
  if (!attacker || target.unitType === 'turret') return;
  heal(attacker, dealt * ((attacker.lifeSteal ?? 0) + (attacker.omnivamp ?? 0)), ctx);
}

/** 스킬 피해의 모든 피해 흡혈. area: 여러 대상을 맞히는 스킬인지 */
export function applySkillVamp(attacker, target, dealt, area, ctx) {
  if (!attacker || target.unitType === 'turret') return;
  const rate = area && target.unitType === 'minion' ? OMNIVAMP_AREA_MINION : 1;
  heal(attacker, dealt * (attacker.omnivamp ?? 0) * rate, ctx);
}

/** 마나를 amount만큼 쓴다. 0 아래로 내려가지 않는다. 무한 마나(infiniteMana)면 줄지 않는다. */
export function spendMana(player, amount) {
  if (player.infiniteMana) return;
  player.mana = Math.max(0, player.mana - amount);
}

/** 체력·마나를 최대치로 채운다. */
export function restoreFull(player) {
  player.hp = player.maxHp;
  player.mana = player.maxMana;
}
