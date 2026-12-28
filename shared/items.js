// 아이템과 상점.
//
// - 번호(키)·가격·능력치·조합식은 롤 16.24.1 데이터 그대로. 평타·스킬에 반응하는 고유 효과는 itemEffects.js 
//   피해에 끼어드는 것은 itemDamage.js, 상시 효과·다른 능력치에서 계산되는 능력치는 itemPassive.js, 사용 효과는 itemActive.js
// - player.items: 6칸 [번호, …], 빈 칸은 0. 배열은 바꿀 때마다 새로 만든다
// - 능력치는 사고팔 때 차이만큼 player 값에 더하고 뺀다 (applyItems). 레벨 성장·개발자 모드 값과 섞여도 유지된다
// - 사고팔 수 있는 때: 우리 진영 회복 범위(RECALL.fountainRadius) 안, 또는 죽어 있을 때 (canShop)
// - 조합: 갖고 있는 하위 아이템은 재료로 쓰이고 그 값만큼 싸진다. 하위의 하위도 같다
// - 되돌리기(undo): 구매·판매를 마지막 것부터 취소한다. 상점 범위를 벗어나거나, 피해를 주고받거나, 부활하면 지워진다
// - 재료 구매(buyPlan, buyToward): 골드가 모자란 아이템을 사면 아직 없는 재료 중 살 수 있는 것을 비싼 것부터 산다. 되돌리기 한 번에 모두 취소
// - 관통력(%)·둔화 저항·강인함은 여러 개면 곱으로 쌓인다 (MULTIPLY_STATS): 13%와 40% → 1 − 0.87 × 0.6 = 47.8%
// - 같이 가질 수 없는 아이템: 같은 groups(주문 검, 관통력)는 하나만, 완성(legendary) 아이템은 종류마다 하나만, 장화는 하나만
// - 처치 중첩(takedown): 상대 챔피언을 처치할 때마다 능력치가 오른다 (player.itemStacks { 번호: 중첩 }). 팔면 사라지지만 다시 사면 이어진다
// - 중첩(stacking): 평타·시간·처치로 쌓이는 능력치. 같은 key를 쓰는 아이템끼리 중첩이 이어진다 (암흑의 인장 → 메자이, 여신의 눈물 → 상위)
// - 남은 횟수(player.itemCharges { 번호: 횟수 }): 물약처럼 여러 개를 한 칸에 두는 것(stackable), 상점에서 채워지는 것(use.refill)
// - 상대가 점수판에서 보는 아이템은 마지막으로 보였을 때의 것 (player.seenItems, vision.js)
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { inFountain } from './recall.js';
import { getChampion } from './champions/index.js';

// 아이템 데이터 (숫자 조정은 여기서)
//   cost: 총 가격 (조합 비용 = cost − 재료 cost의 합), from: 재료, tier: 상점에서 묶는 종류
//   stats: attackDamage 공격력 / abilityPower 주문력 / attackSpeed 추가 공격속도 비율 / critChance, critDamage 치명타 확률·추가 배율
//          maxHp / hpRegenBase 기본 체력 회복 증가 비율 (1 = +100%) / armor / magicResist / abilityHaste / lifeSteal
//          moveSpeed 이동속도 / moveSpeedPercent 이동속도 비율 / tenacity 강인함 / slowResist 둔화 저항
//          maxMana / manaRegenBase 기본 마나 회복 증가 비율 / omnivamp 모든 피해 흡혈
//          lethality 물리 관통력(고정) / armorPen 방어구 관통력(비율) / magicPenFlat, magicPen 마법 관통력(고정, 비율)
//          summonerHaste 소환사 주문 가속 / attackReduction 받는 평타 피해 감소 비율 (포탑 제외)
//   groups: 같이 가질 수 없는 묶음 (예: 'spellblade' 주문 검 / 'fatality' 방어구 관통 / 'blight' 마법 관통)
//   effects: 고유 효과 (종류 설명은 itemEffects.js). 시간은 초, { melee, ranged }는 근접·원거리 값, [처음, 끝]은 레벨에 따라 오르는 값
//   stacking: { key?, max, per: { 능력치: 중첩 하나당 값 } } 중첩
//   use: 사용 효과 (itemActive.js), stackable: 한 칸에 둘 수 있는 개수, minLevel: 살 수 있는 레벨
//   rangedOnly: 원거리 챔피언만, hidden: 살 수 없다 (다른 아이템이 변해서 된다)
//   takedown: { stat, perStack, maxStacks } 처치 중첩
//   sellRatio: 판매 비율 (없으면 SHOP.sellRatio), boots: 장화 (하나만 가질 수 있다)
export const ITEMS = {
  // 소모품
  2003: { name: '체력 물약', tier: 'consumable', cost: 50, sellRatio: 0.4, stats: {}, stackable: 5, use: { kind: 'potion', heal: 120, duration: 15, consume: true } },
  2031: { name: '충전형 물약', tier: 'consumable', cost: 150, sellRatio: 0.4, stats: {}, use: { kind: 'potion', heal: 100, duration: 12, refill: 2 } },
  2138: { name: '강철의 영약', tier: 'consumable', cost: 500, sellRatio: 0.4, stats: {}, minLevel: 9, use: { kind: 'elixir', duration: 180, consume: true, buff: { maxHp: 300, tenacity: 0.25, size: 0.1 } } },
  2139: { name: '마법의 영약', tier: 'consumable', cost: 500, sellRatio: 0.4, stats: {}, minLevel: 9, use: { kind: 'elixir', duration: 180, consume: true, buff: { abilityPower: 50, manaRegen: 0.15, trueDamage: 25 } } },
  2140: { name: '분노의 영약', tier: 'consumable', cost: 500, sellRatio: 0.4, stats: {}, minLevel: 9, use: { kind: 'elixir', duration: 180, consume: true, buff: { attackDamage: 30, physicalVamp: 0.12 } } },
  // 시작
  1055: { name: '도란의 검', tier: 'starter', cost: 450, sellRatio: 0.4, stats: { attackDamage: 10, maxHp: 80, omnivamp: 0.025 } },
  1056: { name: '도란의 반지', tier: 'starter', cost: 400, sellRatio: 0.4, stats: { abilityPower: 18, maxHp: 90 }, effects: { helpingHand: 5, drain: { perSecond: 1, combat: 2, duration: 5, healRatio: 0.45 } } },
  1054: { name: '도란의 방패', tier: 'starter', cost: 450, sellRatio: 0.4, stats: { maxHp: 110 }, effects: { helpingHand: 5, enduringFocus: { per5: 4, afterHit: { melee: 45, ranged: 30 }, duration: 8, fullBelow: 0.25 } } },
  1086: { name: '도란의 활', tier: 'starter', cost: 400, sellRatio: 0.4, stats: { attackDamage: 7, attackSpeed: 0.15, omnivamp: 0.015 } },
  1083: { name: '수확의 낫', tier: 'starter', cost: 450, sellRatio: 0.4, stats: { attackDamage: 7 }, effects: { reap: { heal: 3, gold: 1, maxKills: 100, bonusGold: 350 } } },
  1120: { name: '도란의 투구', tier: 'starter', cost: 450, sellRatio: 0.4, stats: { maxHp: 150, armor: 8, magicResist: 8 }, effects: { helpingHand: 5 } },
  1082: { name: '암흑의 인장', tier: 'starter', cost: 350, sellRatio: 0.4, stats: { abilityPower: 15, maxHp: 50 }, groups: ['glory'], stacking: { key: 'glory', max: 10, per: { abilityPower: 4 } }, effects: { glory: { kill: 4, loss: 5 } } },
  3070: { name: '여신의 눈물', tier: 'starter', cost: 400, stats: { maxMana: 240 }, groups: ['manaflow'], stacking: { key: 'manaflow', max: 360, per: { maxMana: 1 } }, effects: { helpingHand: 5, manaflow: { mana: 3, charges: 4, recharge: 8 } } },
  // 기본
  1036: { name: '롱소드', tier: 'basic', cost: 350, stats: { attackDamage: 10 } },
  1037: { name: '곡괭이', tier: 'basic', cost: 875, stats: { attackDamage: 25 } },
  1038: { name: 'B.F. 대검', tier: 'basic', cost: 1300, stats: { attackDamage: 40 } },
  1042: { name: '단검', tier: 'basic', cost: 250, stats: { attackSpeed: 0.1 } },
  1018: { name: '민첩성의 망토', tier: 'basic', cost: 600, stats: { critChance: 0.15 } },
  1052: { name: '증폭의 고서', tier: 'basic', cost: 400, stats: { abilityPower: 20 } },
  1058: { name: '쓸데없이 큰 지팡이', tier: 'basic', cost: 1200, stats: { abilityPower: 65 } },
  1028: { name: '루비 수정', tier: 'basic', cost: 400, stats: { maxHp: 150 } },
  1006: { name: '원기 회복의 구슬', tier: 'basic', cost: 300, sellRatio: 0.4, stats: { hpRegenBase: 1 } },
  1029: { name: '천 갑옷', tier: 'basic', cost: 300, stats: { armor: 15 } },
  1033: { name: '마법무효화의 망토', tier: 'basic', cost: 400, stats: { magicResist: 20 } },
  2022: { name: '빛나는 티끌', tier: 'basic', cost: 250, stats: { abilityHaste: 5 } },
  1004: { name: '요정의 부적', tier: 'basic', cost: 200, stats: { manaRegenBase: 0.5 } },
  1027: { name: '사파이어 수정', tier: 'basic', cost: 300, stats: { maxMana: 300 } },
  1026: { name: '방출의 마법봉', tier: 'basic', cost: 850, stats: { abilityPower: 45 } },
  1001: { name: '장화', tier: 'boots', cost: 300, boots: true, stats: { moveSpeed: 25 } },
  // 중간
  1053: { name: '흡혈의 낫', tier: 'epic', cost: 900, from: [1036], stats: { attackDamage: 15, lifeSteal: 0.07 } },
  3086: { name: '열정의 검', tier: 'epic', cost: 1200, from: [1018, 1042], stats: { attackSpeed: 0.15, critChance: 0.15, moveSpeedPercent: 0.04 } },
  3133: { name: '콜필드의 전투 망치', tier: 'epic', cost: 1050, from: [1036, 2022, 1036], stats: { attackDamage: 20, abilityHaste: 10 } },
  3067: { name: '점화석', tier: 'epic', cost: 800, from: [1028, 2022], stats: { maxHp: 200, abilityHaste: 10 } },
  1011: { name: '거인의 허리띠', tier: 'epic', cost: 900, from: [1028], stats: { maxHp: 350 } },
  3801: { name: '수정 팔 보호구', tier: 'epic', cost: 800, from: [1028, 1006], stats: { maxHp: 200, hpRegenBase: 1 } },
  1031: { name: '쇠사슬 조끼', tier: 'epic', cost: 800, from: [1029], stats: { armor: 40 } },
  3076: { name: '덤불 조끼', tier: 'epic', cost: 800, from: [1029, 1029], stats: { armor: 30 }, effects: { thorns: { base: 10 } } },
  1057: { name: '음전자 망토', tier: 'epic', cost: 850, from: [1033], stats: { magicResist: 45 } },
  6690: { name: '꽁지깃', tier: 'epic', cost: 775, from: [1036], stats: { attackDamage: 15, moveSpeedPercent: 0.04 } },
  3066: { name: '비상의 월갑', tier: 'epic', cost: 800, from: [1028], stats: { maxHp: 200, moveSpeedPercent: 0.04 } },
  3108: { name: '악마의 마법서', tier: 'epic', cost: 850, from: [1052, 2022], stats: { abilityPower: 25, abilityHaste: 10 } },
  3024: { name: '얼음 방패', tier: 'epic', cost: 900, from: [1029, 1027, 2022], stats: { armor: 25, maxMana: 300, abilityHaste: 10 } },
  3113: { name: '에테르 환영', tier: 'epic', cost: 900, from: [1052], stats: { abilityPower: 30, moveSpeedPercent: 0.04 } },
  4642: { name: '밴들유리 거울', tier: 'epic', cost: 900, from: [1004, 1052, 2022], stats: { abilityPower: 20, manaRegenBase: 1, abilityHaste: 10 } },
  3134: { name: '톱날 단검', tier: 'epic', cost: 1000, from: [1036, 1036], stats: { attackDamage: 20, lethality: 10 } },
  2019: { name: '강철 인장', tier: 'epic', cost: 1100, from: [1029, 1036, 1029], stats: { attackDamage: 15, armor: 30 } },
  4630: { name: '역병의 보석', tier: 'epic', cost: 1100, from: [1052], stats: { abilityPower: 25, magicPen: 0.13 }, groups: ['blight'] },
  2021: { name: '땅굴 채굴기', tier: 'epic', cost: 1150, from: [1036, 1028], stats: { attackDamage: 15, maxHp: 250 } },
  3051: { name: '온기가 필요한 자의 도끼', tier: 'epic', cost: 1200, from: [1036, 1042, 1036], stats: { attackDamage: 20, attackSpeed: 0.2 } },
  3211: { name: '망령의 두건', tier: 'epic', cost: 1250, from: [1028, 1033, 1006], stats: { maxHp: 200, magicResist: 35, hpRegenBase: 1 } },
  6670: { name: '절정의 화살', tier: 'epic', cost: 1300, from: [1036, 1018], stats: { attackDamage: 15, critChance: 0.2 } },
  2020: { name: '야수화', tier: 'epic', cost: 1337, from: [2022, 1037], stats: { attackDamage: 25, abilityHaste: 10, lethality: 5 } },
  3035: { name: '최후의 속삭임', tier: 'epic', cost: 1450, from: [1036, 1036], stats: { attackDamage: 20, armorPen: 0.18 }, groups: ['fatality'] },
  1043: { name: '곡궁', tier: 'epic', cost: 700, from: [1042], stats: { attackSpeed: 0.15 }, effects: { onHit: { damageType: 'physical', base: 15 } } },
  3057: { name: '광휘의 검', tier: 'epic', cost: 900, from: [2022], stats: { abilityHaste: 10 }, groups: ['spellblade'], effects: { spellblade: { damageType: 'physical', baseAd: 1, cooldown: 1.5, duration: 10 } } },
  3044: { name: '탐식의 망치', tier: 'epic', cost: 1100, from: [1028, 1036], stats: { attackDamage: 15, maxHp: 200 }, effects: { hitSpeed: { moveSpeed: 20, duration: 2 } } },
  3144: { name: '정찰병의 새총', tier: 'epic', cost: 600, from: [1042, 1042], stats: { attackSpeed: 0.2 }, effects: { firstHit: { damage: 40, cooldown: 40, perAttack: 1 } } },
  3802: { name: '사라진 양피지', tier: 'epic', cost: 1200, from: [1052, 1027, 2022], stats: { abilityPower: 40, maxMana: 300, abilityHaste: 10 }, effects: { enlighten: { maxMana: 0.2, duration: 3 } } },
  3123: { name: '처형인의 대검', tier: 'epic', cost: 800, from: [1036], stats: { attackDamage: 15 }, effects: { wounds: 'physical' } },
  3916: { name: '망각의 구', tier: 'epic', cost: 800, from: [1052], stats: { abilityPower: 25 }, effects: { wounds: 'magic' } },
  2508: { name: '운명의 재', tier: 'epic', cost: 900, from: [1052], stats: { abilityPower: 30 }, effects: { burn: { base: 5, duration: 3 } } },
  3145: { name: '마법공학 교류 발전기', tier: 'epic', cost: 1100, from: [1052, 1052], stats: { abilityPower: 45 }, effects: { firstHit: { damage: 65, cooldown: 40 } } },
  3147: { name: '기괴한 가면', tier: 'epic', cost: 1300, from: [1052, 1028], stats: { abilityPower: 30, maxHp: 200 }, effects: { madness: { perSecond: 0.02, maxStacks: 3 } } },
  3082: { name: '파수꾼의 갑옷', tier: 'epic', cost: 1000, from: [1029, 1029], stats: { armor: 40 }, effects: { rockSolid: { flat: 15, maxRatio: 0.2 } } },
  6660: { name: '바미의 불씨', tier: 'epic', cost: 900, from: [1028, 2022], stats: { maxHp: 150, abilityHaste: 5 }, groups: ['immolate'], effects: { immolate: { base: 15, radius: 325, minion: 0.5 } } },
  3155: { name: '주문포식자', tier: 'epic', cost: 1300, from: [1036, 1033, 1036], stats: { attackDamage: 25, magicResist: 25 }, groups: ['lifeline'], effects: { lifeline: { below: 0.3, magicOnly: true, shield: { melee: [110, 280], ranged: [83, 210] }, duration: 2.5, cooldown: 90 } } },
  4632: { name: '신록의 장벽', tier: 'epic', cost: 1600, from: [1052, 1033, 1052], stats: { abilityPower: 40, magicResist: 25 }, groups: ['annul'], effects: { annul: 60 } },
  2420: { name: '추적자의 팔목 보호대', tier: 'epic', cost: 1600, sellRatio: 0.4, from: [1052, 1029, 1052], stats: { abilityPower: 40, armor: 25 }, groups: ['stasis'], use: { kind: 'stasis', duration: 2.5, once: true } },
  3140: { name: '수은 장식띠', tier: 'epic', cost: 1300, from: [1033], stats: { magicResist: 30 }, groups: ['quicksilver'], use: { kind: 'cleanse', cooldown: 90 } },
  3077: { name: '티아맷', tier: 'epic', cost: 1200, from: [1036, 1036], stats: { attackDamage: 25 }, groups: ['hydra'], use: { kind: 'crescent', ad: 0.75, radius: 450, cooldown: 10 }, effects: { cleave: { ad: { melee: 0.4, ranged: 0.2 }, radius: 350 } } },
  3803: { name: '억겁의 카탈리스트', tier: 'epic', cost: 1300, from: [1028, 1028, 1027], stats: { maxHp: 300, maxMana: 375 }, groups: ['eternity'], effects: { eternity: { damageToMana: 0.1, manaToHeal: 0.25, maxHeal: 20 } } },
  // 장화
  3006: { name: '광전사의 군화', tier: 'boots', cost: 1100, from: [1001, 1042, 1042], boots: true, stats: { attackSpeed: 0.3, moveSpeed: 45 } },
  3047: { name: '판금 장화', tier: 'boots', cost: 1200, from: [1001, 1029], boots: true, stats: { armor: 25, moveSpeed: 45, attackReduction: 0.1 } },
  3111: { name: '헤르메스의 발걸음', tier: 'boots', cost: 1250, from: [1001, 1033], boots: true, stats: { magicResist: 20, moveSpeed: 45, tenacity: 0.3 } },
  3158: { name: '명석함의 아이오니아 장화', tier: 'boots', cost: 900, from: [1001, 2022], boots: true, stats: { abilityHaste: 10, moveSpeed: 45, summonerHaste: 10 } },
  3009: { name: '신속의 장화', tier: 'boots', cost: 1000, from: [1001], boots: true, stats: { moveSpeed: 55, slowResist: 0.25 } },
  3020: { name: '마법사의 신발', tier: 'boots', cost: 1100, from: [1001], boots: true, stats: { magicPenFlat: 12, moveSpeed: 45 } },
  3008: { name: '탐욕의 군화', tier: 'boots', cost: 1100, from: [1001], boots: true, stats: { moveSpeed: 45, omnivamp: 0.04 }, takedown: { stat: 'omnivamp', perStack: 0.006, maxStacks: 10 } },
  // 완성
  3031: { name: '무한의 대검', tier: 'legendary', cost: 3500, from: [1038, 1037, 1018], stats: { attackDamage: 75, critChance: 0.25, critDamage: 0.3 } },
  3072: { name: '피바라기', tier: 'legendary', cost: 3400, from: [1038, 1037, 1053], stats: { attackDamage: 80, lifeSteal: 0.15 }, effects: { ichorShield: { max: [165, 315], duration: 40 } } },
  3046: { name: '유령 무희', tier: 'legendary', cost: 2650, from: [1042, 3086, 1042], stats: { attackSpeed: 0.65, critChance: 0.25, moveSpeedPercent: 0.1 }, effects: { ghosted: true } },
  3089: { name: '라바돈의 죽음모자', tier: 'legendary', cost: 3500, from: [1058, 1058], stats: { abilityPower: 130 }, effects: { apMult: 0.3 } },
  3075: { name: '가시 갑옷', tier: 'legendary', cost: 2450, from: [3076, 1031, 1028], stats: { maxHp: 150, armor: 75 }, effects: { thorns: { base: 20, bonusArmor: 0.1 } } },
  3083: { name: '워모그의 갑옷', tier: 'legendary', cost: 3100, from: [1011, 1011, 3801], stats: { maxHp: 1000, hpRegenBase: 1 }, effects: { itemHp: 0.12, warmogHeart: { bonusHp: 2000, perSecond: 0.03, after: 8, afterOther: 3 } } },
  3135: { name: '공허의 지팡이', tier: 'legendary', cost: 3000, from: [4630, 1026], stats: { abilityPower: 95, magicPen: 0.4 }, groups: ['blight'] },
  3078: { name: '삼위일체', tier: 'legendary', cost: 3333, from: [3057, 3044, 3051], stats: { attackDamage: 36, attackSpeed: 0.3, maxHp: 333, abilityHaste: 15 }, groups: ['spellblade'],
    effects: { spellblade: { damageType: 'physical', baseAd: 2, cooldown: 1.5, duration: 10 }, hitSpeed: { moveSpeed: 20, duration: 2 } } },
  3100: { name: '리치베인', tier: 'legendary', cost: 2900, from: [3057, 3113, 1026], stats: { abilityPower: 100, moveSpeedPercent: 0.06, abilityHaste: 10 }, groups: ['spellblade'],
    effects: { spellblade: { damageType: 'magic', baseAd: 0.75, apRatio: 0.45, attackSpeed: 0.5, cooldown: 1.5, duration: 10 } } },
  6662: { name: '얼어붙은 건틀릿', tier: 'legendary', cost: 2900, from: [3057, 1028, 1031], stats: { maxHp: 300, armor: 50, abilityHaste: 20 }, groups: ['spellblade'],
    effects: { spellblade: { damageType: 'physical', baseAd: 1.5, frost: { radius: 300, slow: 0.25, duration: 2 }, cooldown: 1.5, duration: 10 } } },
  3508: { name: '정수 약탈자', tier: 'legendary', cost: 3050, from: [3057, 3133, 1018], stats: { attackDamage: 50, abilityHaste: 20, critChance: 0.25 }, groups: ['spellblade'],
    effects: { spellblade: { damageType: 'physical', baseAd: 1.25, critFlat: 50, mana: { baseAd: 0.63, critFlat: 25 }, cooldown: 1.5, duration: 10 } } },
  2510: { name: '황혼과 새벽', tier: 'legendary', cost: 3100, from: [3057, 1026, 3067, 1042], stats: { maxHp: 300, abilityPower: 60, abilityHaste: 20, attackSpeed: 0.2 }, groups: ['spellblade'],
    effects: { spellblade: { damageType: 'magic', baseAd: 0.75, apRatio: 0.1, extraOnHit: 1, heal: { apRatio: 0.1, bonusHp: 0.03 }, cooldown: 2, duration: 10 } } },
  3153: { name: '몰락한 왕의 검', tier: 'legendary', cost: 3200, from: [1053, 1043, 1037], stats: { attackDamage: 40, attackSpeed: 0.25, lifeSteal: 0.1 },
    effects: { onHit: { damageType: 'physical', currentHp: { melee: 0.09, ranged: 0.06 }, minionMax: 100 }, slowHit: { hits: 3, window: 3, slow: 0.3, duration: 1, cooldown: 15 } } },
  6672: { name: '크라켄 학살자', tier: 'legendary', cost: 3000, from: [6690, 3051, 1043], stats: { attackDamage: 45, attackSpeed: 0.4, moveSpeedPercent: 0.04 },
    effects: { thirdHit: { hits: 3, window: 3, melee: [150, 200], ranged: [120, 160], levels: [8, 18], missingHp: 0.75 } } },
  3115: { name: '내셔의 이빨', tier: 'legendary', cost: 2900, from: [1043, 1026, 3108], stats: { abilityPower: 80, attackSpeed: 0.5, abilityHaste: 15 }, effects: { onHit: { damageType: 'magic', base: 15, apRatio: 0.15 } } },
  3091: { name: '마법사의 최후', tier: 'legendary', cost: 2800, from: [1043, 1057, 1043], stats: { attackSpeed: 0.5, magicResist: 45, tenacity: 0.2 }, effects: { onHit: { damageType: 'magic', base: 45 } } },
  3124: { name: '구인수의 격노검', tier: 'legendary', cost: 3000, from: [1052, 1043, 1037], stats: { attackDamage: 30, abilityPower: 30, attackSpeed: 0.25 },
    effects: { onHit: { damageType: 'magic', base: 30 }, rage: { attackSpeed: 0.08, maxStacks: 4, duration: 4, everyHit: 3 } } },
  3302: { name: '경계', tier: 'legendary', cost: 3000, from: [3051, 1043], stats: { attackDamage: 30, attackSpeed: 0.35 }, groups: ['fatality', 'blight'],
    effects: { onHit: { damageType: 'magic', base: 30 }, lightDark: { resist: [6, 8], pen: 0.1, maxStacks: 3, duration: 5 } } },
  3085: { name: '루난의 허리케인', tier: 'legendary', cost: 2650, from: [3086, 3144], stats: { attackSpeed: 0.4, critChance: 0.25, moveSpeedPercent: 0.05 }, rangedOnly: true, effects: { bolts: { count: 2, adRatio: 0.65 } } },
  3087: { name: '스태틱의 단검', tier: 'legendary', cost: 3000, from: [3144, 3113, 1037], stats: { attackDamage: 45, abilityPower: 45, attackSpeed: 0.3, moveSpeedPercent: 0.04 }, effects: { energized: { magic: 60, minion: 90, chain: [4, 8], radius: 500, extraCharge: 9 } } },
  3094: { name: '고속 연사포', tier: 'legendary', cost: 2650, from: [3086, 3144], stats: { attackSpeed: 0.35, critChance: 0.25, moveSpeedPercent: 0.04 }, effects: { energized: { magic: 40, range: 0.35, maxRange: 150 } } },
  3095: { name: '폭풍갈퀴', tier: 'legendary', cost: 3200, from: [1038, 1018, 3144], stats: { attackDamage: 50, attackSpeed: 0.25, critChance: 0.25 }, effects: { energized: { magic: 100, haste: 0.45, hasteTime: 1.5 } } },
  6699: { name: '벼락폭풍검', tier: 'legendary', cost: 3000, from: [2020, 1036, 1036], stats: { attackDamage: 55, lethality: 10, abilityHaste: 10 }, effects: { energized: { currentHp: { melee: 0.09, ranged: 0.07 }, cap: 200, lethality: { melee: 15, ranged: 12 }, lethalityTime: 4, bySkill: true } } },
  3032: { name: '윤 탈 야생화살', tier: 'legendary', cost: 3000, from: [1038, 3144, 1036], stats: { attackDamage: 50, attackSpeed: 0.45 }, stacking: { max: 250, per: { critChance: 0.001 } }, effects: { practice: { melee: 4, ranged: 2 }, flurry: { attackSpeed: 0.3, duration: 6, cooldown: 30, perAttack: 1, perCrit: 2 } } },
  6675: { name: '나보리 명멸검', tier: 'legendary', cost: 2650, from: [1042, 3086, 1042], stats: { attackSpeed: 0.4, critChance: 0.25, moveSpeedPercent: 0.04 }, effects: { transcend: 0.15 } },
  2512: { name: '악마사냥꾼의 화살', tier: 'legendary', cost: 2650, from: [3086, 3144], stats: { attackSpeed: 0.45, critChance: 0.25, moveSpeedPercent: 0.04 }, effects: { ultHaste: 30, barrage: { attacks: 3, attackSpeed: 0.5, critRatio: 0.8, trueRatio: 0.15, duration: 8, cooldown: 45 } } },
  3181: { name: '선체파괴자', tier: 'legendary', cost: 3000, from: [2021, 3066, 1037], stats: { attackDamage: 40, maxHp: 500, moveSpeedPercent: 0.04 }, effects: { skipper: { hits: 5, window: 10, champion: { melee: { baseAd: 1.2, maxHp: 0.05 }, ranged: { baseAd: 0.84, maxHp: 0.035 } }, structure: { melee: { baseAd: 3, maxHp: 0.1 }, ranged: { baseAd: 2.1, maxHp: 0.07 } } }, boardingParty: { radius: 1200, resist: { melee: [70, 130], ranged: [35, 65] } } } },
  3084: { name: '강철심장', tier: 'legendary', cost: 3000, from: [1011, 3801, 1011], stats: { maxHp: 900, hpRegenBase: 1 }, stacking: { max: Infinity, per: { maxHp: 1 } }, effects: { colossal: { radius: 700, charge: 3, base: 70, maxHp: 0.06, growth: 0.1, cooldown: 30, sizePer1000: 0.03, maxSize: 0.3 } } },
  3742: { name: '망자의 갑옷', tier: 'legendary', cost: 2900, from: [3066, 1028, 1031], stats: { maxHp: 350, armor: 55, moveSpeedPercent: 0.04 }, effects: { momentum: { moveSpeed: 20, distance: 1000, base: 40, baseAd: 1 } } },
  6610: { name: '갈라진 하늘', tier: 'legendary', cost: 3100, from: [2021, 3133], stats: { attackDamage: 40, maxHp: 400, abilityHaste: 10 }, effects: { lightshield: { cooldown: 10, critRatio: 0.8, baseAd: { melee: 1, ranged: 0.45 }, missingHp: 0.04, shieldTime: 3 } } },
  2523: { name: '마법광학 장치 C44', tier: 'legendary', cost: 2800, from: [1037, 6670, 1036], stats: { attackDamage: 55, critChance: 0.25 }, effects: { magnify: { max: 0.1, atRange: 500 }, arcaneAim: { range: 100, duration: 8 } } },
  3165: { name: '모렐로노미콘', tier: 'legendary', cost: 2850, from: [3916, 1026, 3067], stats: { abilityPower: 75, maxHp: 350, abilityHaste: 15 }, effects: { wounds: 'magic' } },
  3033: { name: '필멸자의 운명', tier: 'legendary', cost: 3000, from: [3123, 3035, 1018], stats: { attackDamage: 35, armorPen: 0.3, critChance: 0.25 }, groups: ['fatality'], effects: { wounds: 'physical' } },
  6609: { name: '화공 펑크 사슬검', tier: 'legendary', cost: 3000, from: [3123, 1011, 3133], stats: { attackDamage: 45, maxHp: 450, abilityHaste: 15 }, effects: { wounds: 'physical' } },
  3071: { name: '칠흑의 양날 도끼', tier: 'legendary', cost: 3000, from: [3044, 3067, 1037], stats: { attackDamage: 45, maxHp: 400, abilityHaste: 20 }, groups: ['fatality'], effects: { carve: { perStack: 0.06, maxStacks: 5, duration: 6 }, fervor: { moveSpeed: 20, duration: 2 } } },
  8010: { name: '핏빛 저주', tier: 'legendary', cost: 2900, from: [3147, 3108], stats: { abilityPower: 65, maxHp: 400, abilityHaste: 15 }, groups: ['blight'], effects: { vileDecay: { perStack: 0.075, maxStacks: 4, duration: 6 } } },
  8020: { name: '심연의 가면', tier: 'legendary', cost: 2650, from: [3067, 1057], stats: { maxHp: 350, magicResist: 45, abilityHaste: 15 }, groups: ['blight'], effects: { magicAmp: { radius: 700, value: 0.12 } } },
  6653: { name: '리안드리의 고통', tier: 'legendary', cost: 3000, from: [3147, 2508], stats: { abilityPower: 60, maxHp: 300 }, effects: { burn: { maxHp: 0.02, duration: 3 }, madness: { perSecond: 0.02, maxStacks: 3 } } },
  2503: { name: '어둠불꽃 횃불', tier: 'legendary', cost: 2800, from: [3802, 2508], stats: { abilityPower: 80, maxMana: 600, abilityHaste: 20 }, effects: { burn: { base: 20, apRatio: 0.02, duration: 3, apPerChampion: 0.04 } } },
  3118: { name: '악의', tier: 'legendary', cost: 2700, from: [3802, 1026], stats: { abilityPower: 90, maxMana: 600, abilityHaste: 15 }, effects: { ultHaste: 20, hatefog: { duration: 3, base: 60, apRatio: 0.05, magicResist: 10, minRadius: 250, radiusPerDamage: 0.5, maxRadius: 550 } } },
  6655: { name: '루덴의 메아리', tier: 'legendary', cost: 2750, from: [3802, 3145], stats: { abilityPower: 100, maxMana: 600, abilityHaste: 10 }, effects: { echo: { base: 75, apRatio: 0.05, count: 6, extraRatio: 0.2, radius: 600, cooldown: 12 } } },
  4646: { name: '폭풍 쇄도', tier: 'legendary', cost: 2800, from: [3145, 3113], stats: { abilityPower: 90, magicPenFlat: 15, moveSpeedPercent: 0.06 }, effects: { stormsurge: { ratio: 0.25, window: 2.5, delay: 2, base: 125, apRatio: 0.1, radius: 500, cooldown: 30 } } },
  4633: { name: '균열 생성기', tier: 'legendary', cost: 3100, from: [3147, 3108], stats: { abilityPower: 70, maxHp: 350, abilityHaste: 15 }, effects: { madness: { perSecond: 0.02, maxStacks: 4, omnivamp: { melee: 0.1, ranged: 0.06 } }, voidInfusion: 0.02 } },
  4645: { name: '그림자불꽃', tier: 'legendary', cost: 3200, from: [3145, 1058], stats: { abilityPower: 110, magicPenFlat: 15 }, effects: { cinderbloom: { below: 0.4, value: 0.2 } } },
  3036: { name: '도미닉 경의 인사', tier: 'legendary', cost: 3300, from: [3035, 6670], stats: { attackDamage: 35, armorPen: 0.35, critChance: 0.25 }, groups: ['fatality'], effects: { giantSlayer: { max: 0.15, atBonusHp: 1500 } } },
  6676: { name: '징수의 총', tier: 'legendary', cost: 3000, from: [1037, 3134, 1018], stats: { attackDamage: 50, lethality: 10, critChance: 0.25 }, effects: { execute: { below: 0.05, gold: 25 } } },
  3161: { name: '쇼진의 창', tier: 'legendary', cost: 3100, from: [1037, 2021, 1028], stats: { attackDamage: 45, maxHp: 450 }, effects: { basicHaste: 25, focusedWill: { perStack: 0.03, maxStacks: 4, duration: 6 } } },
  6694: { name: '세릴다의 원한', tier: 'legendary', cost: 3000, from: [3133, 3035], stats: { attackDamage: 45, armorPen: 0.35, abilityHaste: 15 }, groups: ['fatality'], effects: { skillSlow: { slow: 0.3, duration: 1, below: 0.5 } } },
  3116: { name: '라일라이의 수정홀', tier: 'legendary', cost: 2600, from: [1026, 1011, 1052], stats: { abilityPower: 65, maxHp: 400 }, effects: { skillSlow: { slow: 0.3, duration: 1 } } },
  4628: { name: '지평선의 초점', tier: 'legendary', cost: 2700, from: [3108, 3108, 1052], stats: { abilityPower: 75, abilityHaste: 25 }, effects: { hypershot: { range: 600, duration: 6 } } },
  2520: { name: '요새파괴자', tier: 'legendary', cost: 3000, from: [2020, 3134], stats: { attackDamage: 55, lethality: 18, abilityHaste: 15 }, effects: { shapedCharge: { base: { melee: 30, ranged: 15 }, lethality: { melee: 1.5, ranged: 0.75 }, cooldown: 20 }, sabotage: { base: { melee: 300, ranged: 240 }, lethality: { melee: 25, ranged: 20 }, duration: 3, keep: 90 } } },
  6695: { name: '독사의 송곳니', tier: 'legendary', cost: 2500, from: [3134, 1037], stats: { attackDamage: 55, lethality: 15 }, effects: { shieldReaver: { value: { melee: 0.5, ranged: 0.35 }, duration: 3 } } },
  4629: { name: '우주의 추진력', tier: 'legendary', cost: 3000, from: [3067, 3113, 3108], stats: { abilityPower: 70, maxHp: 350, abilityHaste: 25, moveSpeedPercent: 0.04 }, effects: { spelldance: { moveSpeed: 20, duration: 4 } } },
  2522: { name: '실체화 장비', tier: 'legendary', cost: 2800, from: [3802, 1026], stats: { abilityPower: 90, maxMana: 300, abilityHaste: 10 }, use: { kind: 'empower', duration: 8, cooldown: 60, value: 0.15, perBonusMana: 0.00005, manaCost: 1, cooldownRate: 0.3 } },
  3026: { name: '수호 천사', tier: 'legendary', cost: 3200, sellRatio: 0.4, from: [2019, 1038], stats: { attackDamage: 55, armor: 45 }, effects: { rebirth: { duration: 4, baseHp: 0.5, cooldown: 300 } } },
  3053: { name: '스테락의 도전', tier: 'legendary', cost: 3200, from: [1037, 2021, 1028], stats: { maxHp: 400, tenacity: 0.2 }, groups: ['lifeline'], effects: { baseAd: 0.45, lifeline: { below: 0.3, bonusHp: 0.6, duration: 4.5, decay: true, size: 0.1, sizeTime: 8, cooldown: 90 } } },
  6673: { name: '불멸의 철갑궁', tier: 'legendary', cost: 3000, from: [1037, 6670], stats: { attackDamage: 55, critChance: 0.25 }, groups: ['lifeline'], effects: { lifeline: { below: 0.3, shield: { melee: [400, 700], ranged: [320, 560] }, levels: [8, 18], duration: 3, cooldown: 90 } } },
  3156: { name: '맬모셔스의 아귀', tier: 'legendary', cost: 3100, from: [3155, 3133], stats: { attackDamage: 60, abilityHaste: 15, magicResist: 40 }, groups: ['lifeline'], effects: { lifeline: { below: 0.3, magicOnly: true, shield: { melee: 200, ranged: 150 }, bonusAd: { melee: 1.5, ranged: 1.125 }, duration: 3, omnivamp: 0.1, cooldown: 90 } } },
  3102: { name: '밴시의 장막', tier: 'legendary', cost: 3000, from: [1058, 4632], stats: { abilityPower: 105, magicResist: 40 }, groups: ['annul'], effects: { annul: 40 } },
  3814: { name: '밤의 끝자락', tier: 'legendary', cost: 3000, from: [3134, 2021], stats: { attackDamage: 50, lethality: 15, maxHp: 250 }, groups: ['annul'], effects: { annul: 40 } },
  3065: { name: '정령의 형상', tier: 'legendary', cost: 2700, from: [3211, 3067], stats: { maxHp: 400, magicResist: 50, abilityHaste: 10, hpRegenBase: 1 }, effects: { vitality: 0.25 } },
  3068: { name: '태양불꽃 방패', tier: 'legendary', cost: 2800, from: [6660, 1031, 1028], stats: { maxHp: 350, armor: 50, abilityHaste: 10 }, groups: ['immolate'], effects: { immolate: { base: 20, bonusHp: 0.01, radius: 325, minion: 0.6 } } },
  6664: { name: '공허한 광휘', tier: 'legendary', cost: 2800, from: [6660, 3211], stats: { maxHp: 400, magicResist: 40, abilityHaste: 10, hpRegenBase: 1 }, groups: ['immolate'], effects: { immolate: { base: 15, bonusHp: 0.01, radius: 325, minion: 0.25 }, desolate: { base: 30, bonusHp: 0.02, radius: 325 } } },
  2504: { name: '케이닉 루컨', tier: 'legendary', cost: 2900, from: [3211, 1057], stats: { maxHp: 400, magicResist: 80, hpRegenBase: 1 }, effects: { magebane: { after: 15, maxHp: 0.15 } } },
  2502: { name: '끝없는 절망', tier: 'legendary', cost: 2800, from: [1031, 3067, 1028], stats: { maxHp: 400, armor: 50, abilityHaste: 15 }, effects: { anguish: { interval: 4, bonusHp: 0.03, healRatio: 2.5, radius: 650 } } },
  2525: { name: '원형질 안전벨트', tier: 'legendary', cost: 2600, from: [3067, 1011], stats: { maxHp: 600, abilityHaste: 20 }, groups: ['lifeline'], effects: { lifeline: { below: 0.3, cooldown: 90, regrow: { duration: 5, maxHp: [200, 300], heal: [200, 400], bonusResist: 1.75, moveSpeed: 0.1, tenacity: 0.25, size: 0.15 } } } },
  3110: { name: '얼어붙은 심장', tier: 'legendary', cost: 2500, from: [3082, 3024], stats: { armor: 75, maxMana: 400, abilityHaste: 20 }, effects: { wintersCaress: { radius: 700, value: 0.2, duration: 1 } } },
  4401: { name: '대자연의 힘', tier: 'legendary', cost: 2800, from: [1057, 1028, 3066], stats: { maxHp: 400, magicResist: 55, moveSpeedPercent: 0.04 }, effects: { steadfast: { maxStacks: 8, duration: 7, magicResist: 70, moveSpeed: 0.06 } } },
  6665: { name: '해신 작쇼', tier: 'legendary', cost: 3200, from: [1011, 1031, 1057], stats: { maxHp: 350, armor: 45, magicResist: 45 }, effects: { resilience: { after: 5, value: 0.3 } } },
  6333: { name: '죽음의 무도', tier: 'legendary', cost: 3300, from: [2019, 1037, 3133], stats: { attackDamage: 60, armor: 50, abilityHaste: 15 }, effects: { ignorePain: { ratio: { melee: 0.3, ranged: 0.1 }, duration: 3 }, defy: { bonusAd: 0.75, duration: 2 } } },
  6692: { name: '월식', tier: 'legendary', cost: 2900, from: [3133, 1037, 1036], stats: { attackDamage: 60, abilityHaste: 15 }, effects: { eclipse: { window: 2, maxHp: { melee: 0.06, ranged: 0.04 }, shield: { melee: 160, ranged: 80 }, bonusAd: { melee: 0.4, ranged: 0.2 }, duration: 2, cooldown: 6 } } },
  3157: { name: '존야의 모래시계', tier: 'legendary', cost: 3250, from: [1058, 2420], stats: { abilityPower: 105, armor: 50 }, groups: ['stasis'], use: { kind: 'stasis', duration: 2.5, cooldown: 120 } },
  3139: { name: '헤르메스의 시미터', tier: 'legendary', cost: 3200, from: [3140, 1037, 1053], stats: { attackDamage: 50, magicResist: 35, lifeSteal: 0.1 }, groups: ['quicksilver'], use: { kind: 'cleanse', haste: 0.5, duration: 2, cooldown: 90 } },
  3142: { name: '요우무의 유령검', tier: 'legendary', cost: 2800, from: [3134, 6690, 1036], stats: { attackDamage: 55, lethality: 18, moveSpeedPercent: 0.04 }, use: { kind: 'wraith', haste: { melee: 0.2, ranged: 0.15 }, duration: { melee: 6, ranged: 4 }, cooldown: 45 }, effects: { haunt: { melee: 20, ranged: 10 } } },
  3143: { name: '란두인의 예언', tier: 'legendary', cost: 2700, from: [3082, 1011], stats: { maxHp: 350, armor: 75 }, use: { kind: 'humility', slow: 0.7, duration: 2, radius: 500, cooldown: 90 }, effects: { critReduction: 0.3 } },
  3146: { name: '마법공학 총검', tier: 'legendary', cost: 3000, from: [1053, 3145, 1052], stats: { abilityPower: 80, attackDamage: 40, omnivamp: 0.1 }, use: { kind: 'bolt', range: 700, base: [175, 253], apRatio: 0.3, slow: 0.25, duration: 1.5, cooldown: 60 } },
  3152: { name: '마법공학 로켓 벨트', tier: 'legendary', cost: 2650, from: [3145, 3067, 1028], stats: { abilityPower: 60, maxHp: 350, abilityHaste: 10 }, use: { kind: 'supersonic', dash: 275, base: 100, apRatio: 0.1, range: 700, angle: 60, cooldown: 40 } },
  3074: { name: '굶주린 히드라', tier: 'legendary', cost: 3300, from: [3077, 1053, 3133], stats: { attackDamage: 65, abilityHaste: 15, lifeSteal: 0.12 }, groups: ['hydra'], use: { kind: 'crescent', ad: 0.8, radius: 450, lifeSteal: true, cooldown: 10 }, effects: { cleave: { ad: { melee: 0.4, ranged: 0.2 }, radius: 350, lifeSteal: true } } },
  6698: { name: '불경한 히드라', tier: 'legendary', cost: 2850, from: [3077, 2020], stats: { attackDamage: 55, lethality: 18, abilityHaste: 10 }, groups: ['hydra'], use: { kind: 'crescent', ad: 0.8, radius: 450, cooldown: 10 }, effects: { cleave: { ad: { melee: 0.4, ranged: 0.2 }, radius: 350 } } },
  6631: { name: '발걸음 분쇄기', tier: 'legendary', cost: 3300, from: [3077, 3044, 1042], stats: { attackDamage: 40, attackSpeed: 0.25, maxHp: 450 }, groups: ['hydra'], use: { kind: 'crescent', ad: { melee: 0.8, ranged: 0.4 }, radius: 450, slow: 0.35, haste: 0.35, duration: 3, cooldown: 15 }, effects: { cleave: { ad: { melee: 0.4, ranged: 0.2 }, radius: 350 } } },
  3748: { name: '거대한 히드라', tier: 'legendary', cost: 3300, from: [3077, 2021, 1011], stats: { attackDamage: 40, maxHp: 600 }, groups: ['hydra'], use: { kind: 'titanic', maxHp: { melee: 0.04, ranged: 0.02 }, behind: { melee: 0.09, ranged: 0.045 }, duration: 10, cooldown: 10 }, effects: { onHit: { damageType: 'physical', maxHp: { melee: 0.01, ranged: 0.005 } }, cleave: { maxHp: { melee: 0.03, ranged: 0.015 }, radius: 350, behind: true } } },
  3041: { name: '메자이의 영혼약탈자', tier: 'legendary', cost: 1500, from: [1082], stats: { abilityPower: 20, maxHp: 100 }, groups: ['glory'], stacking: { key: 'glory', max: 25, per: { abilityPower: 5 } }, effects: { glory: { kill: 4, loss: 10, speedAt: 10, moveSpeed: 0.1 } } },
  3003: { name: '대천사의 지팡이', tier: 'legendary', cost: 2900, from: [3070, 3802, 3108], stats: { abilityPower: 70, maxMana: 600, abilityHaste: 25 }, groups: ['manaflow'], stacking: { key: 'manaflow', max: 360, per: { maxMana: 1 } }, effects: { awe: { stat: 'abilityPower', bonusMana: 0.01 }, manaflow: { mana: 5, charges: 5, recharge: 8, into: 3040 } } },
  3004: { name: '마나무네', tier: 'legendary', cost: 2900, from: [3070, 3133, 1036], stats: { attackDamage: 35, maxMana: 500, abilityHaste: 15 }, groups: ['manaflow'], stacking: { key: 'manaflow', max: 360, per: { maxMana: 1 } }, effects: { awe: { stat: 'attackDamage', mana: 0.02 }, manaflow: { mana: 3, charges: 4, recharge: 8, onAttack: true, into: 3042 } } },
  3119: { name: '혹한의 손길', tier: 'legendary', cost: 2400, from: [3070, 1011, 3067], stats: { maxHp: 550, maxMana: 500, abilityHaste: 15 }, groups: ['manaflow'], stacking: { key: 'manaflow', max: 360, per: { maxMana: 1 } }, effects: { awe: { stat: 'maxHp', bonusMana: 0.15 }, manaflow: { mana: 3, charges: 4, recharge: 8, onAttack: true, into: 3121 } } },
  3040: { name: '대천사의 포옹', tier: 'legendary', cost: 2900, stats: { abilityPower: 70, maxMana: 1000, abilityHaste: 25 }, groups: ['manaflow', 'lifeline'], hidden: true, effects: { awe: { stat: 'abilityPower', bonusMana: 0.02 }, lifeline: { below: 0.3, mana: 0.18, duration: 3, cooldown: 90 } } },
  3042: { name: '무라마나', tier: 'legendary', cost: 2900, stats: { attackDamage: 35, maxMana: 1000, abilityHaste: 15 }, groups: ['manaflow'], hidden: true, effects: { awe: { stat: 'attackDamage', mana: 0.02 }, onHit: { damageType: 'physical', mana: 0.012, championsOnly: true }, skillShock: { mana: { melee: 0.04, ranged: 0.03 } } } },
  3121: { name: '종말의 겨울', tier: 'legendary', cost: 2400, stats: { maxHp: 550, maxMana: 1000, abilityHaste: 15 }, groups: ['manaflow'], hidden: true, effects: { awe: { stat: 'maxHp', bonusMana: 0.15 }, everlasting: { base: 100, mana: 0.045, duration: 3, cooldown: 8 } } },
  6657: { name: '영겁의 지팡이', tier: 'legendary', cost: 2600, from: [1026, 3803], stats: { abilityPower: 45, maxHp: 350, maxMana: 500 }, groups: ['eternity'], stacking: { max: 10, per: { maxHp: 10, maxMana: 30, abilityPower: 3 } }, effects: { timeless: { interval: 60 }, eternity: { damageToMana: 0.1, manaToHeal: 0.25, maxHeal: 20 } } },
  6696: { name: '원칙의 원형낫', tier: 'legendary', cost: 2750, from: [2020, 3133], stats: { attackDamage: 55, lethality: 18, abilityHaste: 20 }, effects: { flux: { base: 0.1, perLethality: 0.0025 } } },
  6697: { name: '오만', tier: 'legendary', cost: 2800, from: [3134, 3133], stats: { attackDamage: 55, lethality: 18, abilityHaste: 10 }, stacking: { max: Infinity, per: {} }, effects: { eminence: { base: 12, perKill: 3, duration: 90 } } },
  3137: { name: '무덤꽃', tier: 'legendary', cost: 3000, from: [4630, 3108, 3108], stats: { abilityPower: 75, magicPen: 0.3, abilityHaste: 20 }, groups: ['blight'], effects: { cryptbloom: { base: 100, apRatio: 0.2, radius: 1200, cooldown: 60 } } },
  3179: { name: '그림자 검', tier: 'legendary', cost: 2800, from: [3134, 3133], stats: { attackDamage: 60, lethality: 18, abilityHaste: 15 }, effects: { nightstalker: { unseen: 1, keep: 3, base: 50, lethality: 1.5 } } },
  2501: { name: '지배자의 피갑옷', tier: 'legendary', cost: 3300, from: [2021, 2021], stats: { attackDamage: 40, maxHp: 550 }, effects: { tyranny: { bonusHp: 0.025, missingHp: 0.1, fullBelow: 0.3 } } },
  2517: { name: '끝없는 갈망', tier: 'legendary', cost: 3100, from: [3133, 1037, 1036], stats: { attackDamage: 65, omnivamp: 0.05, tenacity: 0.2 }, effects: { famine: { base: 5, bonusAd: { melee: 0.13, ranged: 0.1 } }, feast: { omnivamp: 0.15, duration: 8 } } },
  3073: { name: '실험적 마공학판', tier: 'legendary', cost: 3000, from: [2021, 1042, 3044], stats: { attackDamage: 40, attackSpeed: 0.2, maxHp: 450 }, effects: { ultHaste: 30, overdrive: { attackSpeed: { melee: 0.5, ranged: 0.35 }, moveSpeed: { melee: 0.2, ranged: 0.14 }, duration: 8, cooldown: 30 } } },
  4005: { name: '제국의 명령', tier: 'legendary', cost: 2400, from: [1052, 4642, 1052], stats: { abilityPower: 60, abilityHaste: 15, manaRegenBase: 1.5 }, effects: { command: { haste: 20, value: 0.07, duration: 4 } } },
};

export const SHOP = {
  slots: 6, // 아이템 칸 수
  sellRatio: 0.7, // 판매: 총 가격의 비율
};

// 상점에서 보여 주는 순서와 이름
export const ITEM_TIERS = [
  ['consumable', '소모품'],
  ['starter', '시작 아이템'],
  ['basic', '기본 아이템'],
  ['boots', '장화'],
  ['epic', '서사급 아이템'],
  ['legendary', '전설급 아이템'],
];

// 아이템 능력치 → player에서 바뀌는 값
const STAT_FIELDS = {
  attackDamage: 'attackDamage', // 기본 공격력(baseAttackDamage)은 그대로라 추가 공격력이 된다
  abilityPower: 'abilityPower',
  attackSpeed: 'bonusAttackSpeed',
  critChance: 'critChance',
  critDamage: 'critDamage',
  maxHp: 'maxHp',
  hpRegenBase: 'hpRegenBase',
  armor: 'armor',
  magicResist: 'magicResist',
  abilityHaste: 'abilityHaste',
  lifeSteal: 'lifeSteal',
  moveSpeed: 'itemMoveSpeed',
  moveSpeedPercent: 'itemMoveSpeedPercent',
  tenacity: 'tenacity',
  slowResist: 'slowResist',
  maxMana: 'maxMana',
  manaRegenBase: 'manaRegenBase',
  omnivamp: 'omnivamp',
  lethality: 'lethality',
  armorPen: 'armorPen',
  magicPenFlat: 'magicPenFlat',
  magicPen: 'magicPen',
  summonerHaste: 'summonerHaste',
  attackReduction: 'attackReduction',
};

// 여러 개면 곱으로 쌓이는 비율 능력치: 1 − (1 − a)(1 − b)
export const MULTIPLY = ['armorPen', 'magicPen', 'slowResist', 'tenacity'];
const MULTIPLY_STATS = MULTIPLY;

const EPSILON = 1e-6;

export const getItem = (id) => (Object.hasOwn(ITEMS, id) ? ITEMS[id] : null);
export const emptyItems = () => Array(SHOP.slots).fill(0);

/** 조합 비용 (재료를 모두 갖고 있을 때 내는 돈) */
export function combineCost(id) {
  const item = getItem(id);
  return item.cost - (item.from ?? []).reduce((sum, c) => sum + getItem(c).cost, 0);
}

/** 판매 금액 */
export function sellPrice(id) {
  const item = getItem(id);
  return Math.round(item.cost * (item.sellRatio ?? SHOP.sellRatio) + EPSILON);
}

/** 이 아이템을 재료로 쓰는 아이템 번호들 */
export function buildsInto(id) {
  return Object.keys(ITEMS).map(Number).filter((k) => ITEMS[k].from?.includes(Number(id)) || ITEMS[k].effects?.manaflow?.into === Number(id));
}

/**
 * 지금 가진 아이템으로 살 때의 가격과, 재료를 쓴 뒤의 칸
 * @returns {{ cost: number, items: number[] }}
 */
export function purchasePlan(items, id) {
  const left = [...items];
  const priceOf = (itemId) => {
    let cost = combineCost(itemId);
    for (const c of getItem(itemId).from ?? []) {
      const slot = left.indexOf(c);
      if (slot >= 0) left[slot] = 0; // 갖고 있는 재료
      else cost += priceOf(c);
    }
    return cost;
  };
  const cost = priceOf(id);
  return { cost, items: left };
}

/** 지금 상점을 쓸 수 있는지: 우리 진영 회복 범위 안이거나 죽어 있을 때 */
export function canShop(player, map) {
  return !!player.dead || inFountain(player, map);
}

/** 살 수 없는 이유 ('noItem' | 'range' | 'level' | 'melee' | 'full' | 'boots' | 'group' | 'unique' | 'slots' | 'gold'), 살 수 있으면 null */
export function buyBlockReason(player, id, map) {
  const item = getItem(id);
  if (!item || item.hidden) return 'noItem';
  if (!canShop(player, map)) return 'range';
  if (item.minLevel > (player.level ?? 1)) return 'level';
  if (item.rangedOnly && getChampion(player.championId).attack.type === 'melee') return 'melee';
  const plan = purchasePlan(player.items, id);
  if (item.stackable && player.items.includes(Number(id))) {
    if ((player.itemCharges?.[id] ?? 1) >= item.stackable) return 'full';
    return (player.gold ?? 0) + EPSILON < plan.cost ? 'gold' : null;
  }
  if (item.boots && plan.items.some((i) => getItem(i)?.boots)) return 'boots';
  if (item.tier === 'legendary' && plan.items.includes(Number(id))) return 'unique';
  if (item.groups && plan.items.some((i) => getItem(i)?.groups?.some((g) => item.groups.includes(g)))) return 'group';
  if (!plan.items.includes(0)) return 'slots';
  if ((player.gold ?? 0) + EPSILON < plan.cost) return 'gold';
  return null;
}

/** 아이템을 만드는 데 아직 없는 재료들 (재료의 재료까지, 그 아이템 자신은 빼고) */
function missingParts(items, id) {
  const left = [...items];
  const out = [];
  const walk = (itemId) => {
    for (const c of getItem(itemId).from ?? []) {
      const slot = left.indexOf(c);
      if (slot >= 0) left[slot] = 0;
      else {
        out.push(c);
        walk(c);
      }
    }
  };
  walk(id);
  return out;
}

/**
 * 구매를 눌렀을 때 실제로 사는 것 (UI-5b). 골드가 모자라면 아직 없는 재료 중 살 수 있는 것을 비싼 것부터 산다
 * @returns {{ items: number[], cost: number, reason: string|null }}  items: 차례로 살 아이템 (비었으면 reason이 살 수 없는 이유)
 */
export function buyPlan(player, id, map) {
  const reason = buyBlockReason(player, id, map);
  if (!reason) return { items: [Number(id)], cost: purchasePlan(player.items, id).cost, reason: null };
  const short = reason === 'gold' || (reason === 'slots' && (player.gold ?? 0) + EPSILON < purchasePlan(player.items, id).cost); // 칸이 가득 차도 가진 재료를 합치는 것은 살 수 있다
  const out = { items: [], cost: 0, reason };
  if (!short || getItem(id).stackable) return out;
  const trial = { ...player };
  for (;;) {
    const next = missingParts(trial.items, id)
      .sort((a, b) => getItem(b).cost - getItem(a).cost)
      .find((c) => !buyBlockReason(trial, c, map));
    if (!next) break;
    const { cost, items } = purchasePlan(trial.items, next);
    items[items.indexOf(0)] = next;
    trial.items = items;
    trial.gold -= cost;
    out.items.push(next);
    out.cost += cost;
  }
  if (out.items.length) out.reason = null;
  return out;
}

/** 되돌릴 구매·판매가 있는지 (서버가 보낸 상태에는 canUndo로 온다) */
export function canUndoShop(player, map) {
  return (!!player.canUndo || player.shopUndo?.length > 0) && canShop(player, map);
}

/** 아이템 하나가 주는 능력치 (중첩 포함) */
function itemStat(id, stat, stacks) {
  const item = getItem(id);
  if (!item) return 0;
  const stacked = item.takedown?.stat === stat ? (stacks?.[id] ?? 0) * item.takedown.perStack : 0;
  const s = item.stacking;
  const grown = s?.per[stat] ? Math.min(s.max, stacks?.[s.key ?? id] ?? 0) * s.per[stat] : 0;
  return (item.stats[stat] ?? 0) + stacked + grown;
}

/** 아이템 전체가 주는 능력치 합 (비율 관통 등은 곱으로) */
function totalStat(items, stat, stacks) {
  if (MULTIPLY_STATS.includes(stat)) return 1 - items.reduce((left, id) => left * (1 - itemStat(id, stat, stacks)), 1);
  return items.reduce((sum, id) => sum + itemStat(id, stat, stacks), 0);
}

/** 능력치 하나의 보너스를 before에서 after로 바꾼다 (비율 관통 등은 곱으로) */
export function changeStat(player, stat, before, after, field = STAT_FIELDS[stat]) {
  if (Math.abs(after - before) < 1e-9) return;
  const now = player[field] ?? 0;
  const value = MULTIPLY_STATS.includes(stat) ? 1 - ((1 - now) * (1 - after)) / (1 - before) : now + after - before;
  player[field] = Math.round(value * 1e9) / 1e9; // 더하고 빼며 생기는 소수 오차 정리
}

/** 아이템 칸을 next로(처치 중첩은 stacks로) 바꾸고 능력치 차이를 적용한다. 바뀐 현재 체력·마나 양을 돌려준다 */
function applyItems(player, next, stacks = player.itemStacks) {
  const hpBefore = player.hp;
  const manaBefore = player.mana;
  for (const stat in STAT_FIELDS) {
    const before = totalStat(player.items, stat, player.itemStacks);
    const after = totalStat(next, stat, stacks);
    const diff = after - before;
    if (Math.abs(diff) < 1e-9) continue;
    changeStat(player, stat, before, after);
    if (stat === 'maxHp') {
      // 늘면 지금 체력도 같이 늘고, 줄면 넘치는 만큼만 깎인다 (죽어 있으면 그대로 0)
      player.maxHp = Math.max(1, player.maxHp);
      if (!player.dead && player.hp > 0) player.hp = Math.min(player.maxHp, player.hp + Math.max(0, diff));
    }
    if (stat === 'maxMana' && !player.dead) player.mana = Math.min(player.maxMana, player.mana + Math.max(0, diff));
  }
  player.items = next;
  player.itemStacks = stacks;
  return { hpDiff: player.hp - hpBefore, manaDiff: player.mana - manaBefore };
}

/** 거래 하나: 칸과 골드를 바꾸고 되돌리기 기록을 남긴다 */
function trade(player, next, goldDiff, charges = player.itemCharges) {
  const before = player.items;
  const chargesBefore = player.itemCharges;
  player.itemCharges = charges;
  const { hpDiff, manaDiff } = applyItems(player, next);
  player.gold += goldDiff;
  player.shopUndo = [...player.shopUndo, { items: before, goldDiff, hpDiff, manaDiff, charges: chargesBefore }];
}

/** 구매. 샀으면 true */
export function buyItem(player, id, map) {
  if (buyBlockReason(player, id, map)) return false;
  const plan = purchasePlan(player.items, id);
  const { stackable, use } = getItem(id);
  if (stackable && player.items.includes(Number(id))) {
    trade(player, player.items, -plan.cost, { ...player.itemCharges, [id]: (player.itemCharges[id] ?? 1) + 1 }); // 같은 칸에 하나 더
    return true;
  }
  plan.items[plan.items.indexOf(0)] = Number(id);
  const charges = stackable ? 1 : use?.refill;
  if (use?.once) player.timers = { ...player.timers, [`use${id}`]: 0 }; // 새로 산 것은 다시 쓸 수 있다
  trade(player, plan.items, -plan.cost, charges ? { ...player.itemCharges, [id]: charges } : player.itemCharges);
  return true;
}

/** 구매, 골드가 모자라면 재료 구매. 하나라도 샀으면 true. 함께 산 것은 되돌리기 한 번에 모두 취소된다 */
export function buyToward(player, id, map) {
  const first = player.shopUndo.length;
  for (const itemId of buyPlan(player, id, map).items) buyItem(player, itemId, map);
  player.shopUndo = player.shopUndo.map((u, i) => (i > first ? { ...u, linked: true } : u));
  return player.shopUndo.length > first;
}

/** 판매. id: 그 칸에 있다고 본 아이템 (다르면 팔지 않는다: 늦게 도착한 입력이 다른 아이템을 팔지 않게) */
export function sellItem(player, slot, id, map) {
  const have = player.items[slot];
  if (!have || have !== Number(id) || !canShop(player, map)) return false;
  const next = [...player.items];
  const left = getItem(have).stackable ? (player.itemCharges[have] ?? 1) - 1 : 0; // 물약은 하나씩 판다
  if (!left) next[slot] = 0;
  trade(player, next, sellPrice(have), left ? { ...player.itemCharges, [have]: left } : player.itemCharges);
  return true;
}

/** 마지막 구매·판매 되돌리기 (골드·아이템·그때 바뀐 체력·마나까지) */
export function undoShop(player, map) {
  if (!canUndoShop(player, map)) return false;
  const last = player.shopUndo[player.shopUndo.length - 1];
  const { hp, mana } = player;
  player.itemCharges = last.charges;
  applyItems(player, last.items);
  player.gold -= last.goldDiff;
  // 체력·마나는 거래할 때 바뀐 만큼만 되돌린다 (사고 되돌리기를 반복해 체력을 채우지 못하게)
  if (!player.dead && hp > 0) player.hp = Math.min(player.maxHp, Math.max(1, hp - last.hpDiff));
  if (!player.dead) player.mana = Math.min(player.maxMana, Math.max(0, mana - last.manaDiff));
  player.shopUndo = player.shopUndo.slice(0, -1);
  if (last.linked) undoShop(player, map); // 한 번에 산 재료는 모두
  return true;
}

/** 상대 챔피언을 처치했을 때: 갖고 있는 처치 중첩 아이템의 중첩 +1 (death.js) */
export function addTakedownStacks(player) {
  const stacks = { ...player.itemStacks };
  for (const id of new Set(player.items)) {
    const max = getItem(id)?.takedown?.maxStacks;
    if (max) stacks[id] = Math.min(max, (stacks[id] ?? 0) + 1);
  }
  applyItems(player, player.items, stacks);
}

/** 중첩을 amount만큼 바꾼다 (0 ~ max). key: 같이 쓰는 이름 또는 아이템 번호. 그 아이템이 없으면 아무 일도 없다 */
export function addItemStacks(player, key, amount) {
  const id = player.items.find((i) => i && getItem(i)?.stacking && (getItem(i).stacking.key ?? i) === key);
  if (!id) return;
  const now = Math.min(getItem(id).stacking.max, player.itemStacks[key] ?? 0);
  const next = Math.min(getItem(id).stacking.max, Math.max(0, now + amount));
  if (next !== player.itemStacks[key]) applyItems(player, player.items, { ...player.itemStacks, [key]: next });
}

/** 아이템이 다른 아이템으로 변한다 (여신의 눈물 계열) */
export function transformItem(player, id, into) {
  applyItems(player, player.items.map((i) => (i === id ? into : i)));
  player.shopUndo = [];
}

/** 소모품 하나를 쓴다: 남은 횟수를 줄이고, 다 쓰면 칸을 비운다 (충전형은 칸이 남는다) */
export function consumeItem(player, slot) {
  const id = player.items[slot];
  const left = Math.max(0, (player.itemCharges[id] ?? 1) - 1);
  player.itemCharges = { ...player.itemCharges, [id]: left };
  if (!left && !getItem(id).use.refill) applyItems(player, player.items.map((i, k) => (k === slot ? 0 : i)));
}

export const SHOP_INPUTS = ['buy', 'sell', 'undo'];

/** 상점 입력 처리: { type: 'buy', itemId } | { type: 'sell', slot, itemId } | { type: 'undo' } */
export function handleShopInput(player, input, map) {
  if (input.type === 'buy') return buyToward(player, input.itemId, map);
  if (input.type === 'sell') return sellItem(player, input.slot, input.itemId, map);
  if (input.type === 'undo') return undoShop(player, map);
  return false;
}

/** 되돌리기 기록 지우기 (매 틱 끝): 범위를 벗어남, 피해를 주고받음, 부활 */
export function tickShopUndo(player, map, events) {
  if (!player.shopUndo?.length) return;
  const ended =
    !canShop(player, map) ||
    events.some(
      (ev) =>
        (ev.type === 'damage' && ev.amount > 0 && (ev.targetId === player.id || ev.sourceId === player.id)) ||
        (ev.type === 'respawn' && ev.targetId === player.id),
    );
  if (ended) player.shopUndo = [];
}
