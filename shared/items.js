// 아이템과 상점.
//
// - 번호(키)·가격·능력치·조합식은 롤 16.24.1 데이터 그대로. 고유 효과(가시 반사, 라바돈의 주문력 % 증가 등)는 아직 없다
// - player.items: 6칸 [번호, …], 빈 칸은 0. 배열은 바꿀 때마다 새로 만든다
// - 능력치는 사고팔 때 차이만큼 player 값에 더하고 뺀다 (applyItems). 레벨 성장·개발자 모드 값과 섞여도 유지된다
// - 사고팔 수 있는 때: 우리 진영 회복 범위(RECALL.fountainRadius) 안, 또는 죽어 있을 때 (canShop)
// - 조합: 갖고 있는 하위 아이템은 재료로 쓰이고 그 값만큼 싸진다. 하위의 하위도 같다
// - 되돌리기(undo): 구매·판매를 마지막 것부터 취소한다. 상점 범위를 벗어나거나, 피해를 주고받거나, 부활하면 지워진다
// - 상대가 점수판에서 보는 아이템은 마지막으로 보였을 때의 것 (player.seenItems, vision.js)
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { inFountain } from './recall.js';

// 아이템 데이터 (숫자 조정은 여기서)
//   cost: 총 가격 (조합 비용 = cost − 재료 cost의 합), from: 재료, tier: 상점에서 묶는 종류
//   stats: attackDamage 공격력 / abilityPower 주문력 / attackSpeed 추가 공격속도 비율 / critChance, critDamage 치명타 확률·추가 배율
//          maxHp / hpRegenBase 기본 체력 회복 증가 비율 (1 = +100%) / armor / magicResist / abilityHaste / lifeSteal
//          moveSpeed 이동속도 / moveSpeedPercent 이동속도 비율 / tenacity 강인함
//   sellRatio: 판매 비율 (없으면 SHOP.sellRatio), boots: 장화 (하나만 가질 수 있다)
export const ITEMS = {
  // 시작
  1055: { name: '도란의 검', tier: 'starter', cost: 450, sellRatio: 0.4, stats: { attackDamage: 10, maxHp: 80 } },
  1056: { name: '도란의 반지', tier: 'starter', cost: 400, sellRatio: 0.4, stats: { abilityPower: 18, maxHp: 90 } },
  1054: { name: '도란의 방패', tier: 'starter', cost: 450, sellRatio: 0.4, stats: { maxHp: 110 } },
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
  1001: { name: '장화', tier: 'boots', cost: 300, boots: true, stats: { moveSpeed: 25 } },
  // 중간
  1053: { name: '흡혈의 낫', tier: 'epic', cost: 900, from: [1036], stats: { attackDamage: 15, lifeSteal: 0.07 } },
  3086: { name: '열정의 검', tier: 'epic', cost: 1200, from: [1018, 1042], stats: { attackSpeed: 0.15, critChance: 0.15, moveSpeedPercent: 0.04 } },
  3133: { name: '콜필드의 전투 망치', tier: 'epic', cost: 1050, from: [1036, 2022, 1036], stats: { attackDamage: 20, abilityHaste: 10 } },
  3067: { name: '점화석', tier: 'epic', cost: 800, from: [1028, 2022], stats: { maxHp: 200, abilityHaste: 10 } },
  1011: { name: '거인의 허리띠', tier: 'epic', cost: 900, from: [1028], stats: { maxHp: 350 } },
  3801: { name: '수정 팔 보호구', tier: 'epic', cost: 800, from: [1028, 1006], stats: { maxHp: 200, hpRegenBase: 1 } },
  1031: { name: '쇠사슬 조끼', tier: 'epic', cost: 800, from: [1029], stats: { armor: 40 } },
  3076: { name: '덤불 조끼', tier: 'epic', cost: 800, from: [1029, 1029], stats: { armor: 30 } },
  1057: { name: '음전자 망토', tier: 'epic', cost: 850, from: [1033], stats: { magicResist: 45 } },
  // 장화
  3006: { name: '광전사의 군화', tier: 'boots', cost: 1100, from: [1001, 1042, 1042], boots: true, stats: { attackSpeed: 0.3, moveSpeed: 45 } },
  3047: { name: '판금 장화', tier: 'boots', cost: 1200, from: [1001, 1029], boots: true, stats: { armor: 25, moveSpeed: 45 } },
  3111: { name: '헤르메스의 발걸음', tier: 'boots', cost: 1250, from: [1001, 1033], boots: true, stats: { magicResist: 20, moveSpeed: 45, tenacity: 0.3 } },
  3158: { name: '명석함의 아이오니아 장화', tier: 'boots', cost: 900, from: [1001, 2022], boots: true, stats: { abilityHaste: 10, moveSpeed: 45 } },
  // 완성
  3031: { name: '무한의 대검', tier: 'legendary', cost: 3500, from: [1038, 1037, 1018], stats: { attackDamage: 75, critChance: 0.25, critDamage: 0.3 } },
  3072: { name: '피바라기', tier: 'legendary', cost: 3400, from: [1038, 1037, 1053], stats: { attackDamage: 80, lifeSteal: 0.15 } },
  3046: { name: '유령 무희', tier: 'legendary', cost: 2650, from: [1042, 3086, 1042], stats: { attackSpeed: 0.65, critChance: 0.25, moveSpeedPercent: 0.1 } },
  3089: { name: '라바돈의 죽음모자', tier: 'legendary', cost: 3500, from: [1058, 1058], stats: { abilityPower: 130 } },
  3075: { name: '가시 갑옷', tier: 'legendary', cost: 2450, from: [3076, 1031, 1028], stats: { maxHp: 150, armor: 75 } },
  3083: { name: '워모그의 갑옷', tier: 'legendary', cost: 3100, from: [1011, 1011, 3801], stats: { maxHp: 1000, hpRegenBase: 1 } },
};

export const SHOP = {
  slots: 6, // 아이템 칸 수
  sellRatio: 0.7, // 판매: 총 가격의 비율
};

// 상점에서 보여 주는 순서와 이름
export const ITEM_TIERS = [
  ['starter', '시작'],
  ['basic', '기본'],
  ['boots', '장화'],
  ['epic', '중간'],
  ['legendary', '완성'],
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
};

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
  return Object.keys(ITEMS).map(Number).filter((k) => ITEMS[k].from?.includes(Number(id)));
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

/** 살 수 없는 이유 ('noItem' | 'range' | 'boots' | 'slots' | 'gold'), 살 수 있으면 null */
export function buyBlockReason(player, id, map) {
  const item = getItem(id);
  if (!item) return 'noItem';
  if (!canShop(player, map)) return 'range';
  const plan = purchasePlan(player.items, id);
  if (item.boots && plan.items.some((i) => getItem(i)?.boots)) return 'boots';
  if (!plan.items.includes(0)) return 'slots';
  if ((player.gold ?? 0) + EPSILON < plan.cost) return 'gold';
  return null;
}

/** 되돌릴 구매·판매가 있는지 (서버가 보낸 상태에는 canUndo로 온다) */
export function canUndoShop(player, map) {
  return (!!player.canUndo || player.shopUndo?.length > 0) && canShop(player, map);
}

const totalStat = (items, stat) => items.reduce((sum, id) => sum + (getItem(id)?.stats[stat] ?? 0), 0);

/** 아이템 칸을 next로 바꾸고 능력치 차이를 적용한다. 바뀐 현재 체력 양을 돌려준다 */
function applyItems(player, next) {
  const hpBefore = player.hp;
  for (const stat in STAT_FIELDS) {
    const diff = totalStat(next, stat) - totalStat(player.items, stat);
    if (Math.abs(diff) < 1e-9) continue;
    const field = STAT_FIELDS[stat];
    player[field] = Math.round(((player[field] ?? 0) + diff) * 1e9) / 1e9; // 더하고 빼며 생기는 소수 오차 정리
    if (stat === 'maxHp') {
      // 늘면 지금 체력도 같이 늘고, 줄면 넘치는 만큼만 깎인다 (죽어 있으면 그대로 0)
      player.maxHp = Math.max(1, player.maxHp);
      if (!player.dead && player.hp > 0) player.hp = Math.min(player.maxHp, player.hp + Math.max(0, diff));
    }
  }
  player.items = next;
  return player.hp - hpBefore;
}

/** 거래 하나: 칸과 골드를 바꾸고 되돌리기 기록을 남긴다 */
function trade(player, next, goldDiff) {
  const before = player.items;
  const hpDiff = applyItems(player, next);
  player.gold += goldDiff;
  player.shopUndo = [...player.shopUndo, { items: before, goldDiff, hpDiff }];
}

/** 구매. 샀으면 true */
export function buyItem(player, id, map) {
  if (buyBlockReason(player, id, map)) return false;
  const plan = purchasePlan(player.items, id);
  plan.items[plan.items.indexOf(0)] = Number(id);
  trade(player, plan.items, -plan.cost);
  return true;
}

/** 판매. id: 그 칸에 있다고 본 아이템 (다르면 팔지 않는다: 늦게 도착한 입력이 다른 아이템을 팔지 않게) */
export function sellItem(player, slot, id, map) {
  const have = player.items[slot];
  if (!have || have !== Number(id) || !canShop(player, map)) return false;
  const next = [...player.items];
  next[slot] = 0;
  trade(player, next, sellPrice(have));
  return true;
}

/** 마지막 구매·판매 되돌리기 (골드·아이템·그때 바뀐 체력까지) */
export function undoShop(player, map) {
  if (!canUndoShop(player, map)) return false;
  const last = player.shopUndo[player.shopUndo.length - 1];
  const hp = player.hp;
  applyItems(player, last.items);
  player.gold -= last.goldDiff;
  // 체력은 거래할 때 바뀐 만큼만 되돌린다 (사고 되돌리기를 반복해 체력을 채우지 못하게)
  if (!player.dead && hp > 0) player.hp = Math.min(player.maxHp, Math.max(1, hp - last.hpDiff));
  player.shopUndo = player.shopUndo.slice(0, -1);
  return true;
}

export const SHOP_INPUTS = ['buy', 'sell', 'undo'];

/** 상점 입력 처리: { type: 'buy', itemId } | { type: 'sell', slot, itemId } | { type: 'undo' } */
export function handleShopInput(player, input, map) {
  if (input.type === 'buy') return buyItem(player, input.itemId, map);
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
