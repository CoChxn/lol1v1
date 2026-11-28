// 레벨업 성장과 스킬 포인트 (3-5).
//
// 성장 (롤과 같은 공식): 레벨 n의 값 = 기본값 + 성장값 × f(n),  f(n) = (n − 1) × (0.7025 + 0.0175 × (n − 1))
//   18레벨에서 f = 17 → "성장값 × 17". 낮은 레벨에서는 조금씩, 높은 레벨에서는 많이 오른다.
//   오르는 항목은 챔피언 데이터의 growth: 최대 체력·마나, 공격력, 방어력, 마법 저항력, 체력·마나 회복, 공격속도(%)
//   레벨이 바뀌면 차이만큼 더한다 → 개발자 모드로 바꾼 값이나 아이템 보너스는 그대로 유지된다
//   최대 체력·마나가 오른 만큼 지금 체력·마나도 같이 오른다 (죽어 있으면 체력은 그대로 0)
//   공격력은 기본 공격력(baseAttackDamage)도 같이 올라 추가 공격력이 유지된다
//   공격속도 성장은 추가 공격속도(growthAttackSpeed)로 따로 쌓는다 (attack.js computeAttackSpeed)
//
// 스킬 포인트 (롤과 같은 규칙):
//   1레벨에 1개, 레벨이 오를 때마다 1개. 시작할 때 모든 스킬은 0레벨 (찍기 전에는 쓸 수 없다)
//   Q·W·E: 최대 5, 스킬 레벨이 "챔피언 레벨 ÷ 2 (올림)"을 넘을 수 없다
//   R: 최대 3, 1·2·3레벨은 각각 챔피언 레벨 6·11·16 이상부터 (그 레벨이 지나도 남겨 둔 포인트로 찍을 수 있다)
//   죽어 있어도 찍을 수 있다. 입력 { type: 'levelSkill', skill } (commands.js, 선입력에 저장하지 않고 바로)
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { getChampion } from './champions/index.js';
import { SKILL_KEYS, skillMaxLevel } from './champions/validate.js';

export { skillMaxLevel };

export const ULTIMATE_LEVELS = [6, 11, 16]; // R 1·2·3레벨을 찍을 수 있는 챔피언 레벨

/** 성장 비율 f(n): 레벨 n에서 성장값에 곱하는 수 */
export function growthFactor(level) {
  const k = Math.max(level, 1) - 1;
  return k * (0.7025 + 0.0175 * k);
}

/** 기본값과 성장값으로 레벨 n의 값 */
export function statAtLevel(base, growth, level) {
  return base + (growth ?? 0) * growthFactor(level);
}

/** 레벨이 from에서 to로 바뀔 때 능력치를 차이만큼 바꾼다 */
export function applyLevelGrowth(player, from, to) {
  if (from === to) return;
  const g = getChampion(player.championId).growth ?? {};
  const d = growthFactor(to) - growthFactor(from);
  const add = (stat, value) => (player[stat] = (player[stat] ?? 0) + value);

  const dHp = (g.maxHp ?? 0) * d;
  add('maxHp', dHp);
  if (!player.dead && player.hp > 0) player.hp = Math.min(player.maxHp, Math.max(1, player.hp + dHp));
  else player.hp = Math.min(player.hp, player.maxHp);
  const dMana = (g.maxMana ?? 0) * d;
  add('maxMana', dMana);
  player.mana = Math.min(player.maxMana, Math.max(0, player.mana + dMana));

  const dAd = (g.attackDamage ?? 0) * d;
  add('attackDamage', dAd);
  add('baseAttackDamage', dAd);
  add('armor', (g.armor ?? 0) * d);
  add('magicResist', (g.magicResist ?? 0) * d);
  add('hpRegen', (g.hpRegen ?? 0) * d);
  add('manaRegen', (g.manaRegen ?? 0) * d);
  add('growthAttackSpeed', (g.attackSpeed ?? 0) * d);
}

/** 레벨을 바꾼다: 성장 적용 + 스킬 포인트 (레벨이 오른 만큼 더함, 내려가면 그만큼 뺌·0 아래로는 안 감) */
export function setChampionLevel(player, level) {
  const from = player.level ?? 1;
  if (level === from) return;
  applyLevelGrowth(player, from, level);
  player.level = level;
  player.skillPoints = Math.max(0, (player.skillPoints ?? 0) + (level - from));
}

/** 이 스킬을 지금 한 단계 올릴 수 있는지. 안 되면 이유, 되면 null */
export function skillLevelBlockReason(player, key) {
  const st = player.skills?.[key];
  if (!SKILL_KEYS.includes(key) || !st) return 'noSkill';
  if (!(player.skillPoints > 0)) return 'noPoints';
  if (st.level >= skillMaxLevel(key)) return 'max';
  const next = st.level + 1;
  if (key === 'R') {
    if ((player.level ?? 1) < ULTIMATE_LEVELS[next - 1]) return 'championLevel';
  } else if (next > Math.ceil((player.level ?? 1) / 2)) {
    return 'championLevel';
  }
  return null;
}

/** 스킬 포인트로 스킬 한 단계 올리기 (안 되면 아무 일도 없음) */
export function levelUpSkill(player, key) {
  if (skillLevelBlockReason(player, key)) return false;
  player.skills[key].level += 1;
  player.skillPoints -= 1;
  return true;
}
