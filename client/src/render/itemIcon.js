// 아이템을 화면에 나타내는 방법: 아이콘(임시: 색 + 두 글자), 능력치 글자, 아이템 칸 그리기.
// 상점 창(ui/shop.js), 스킬 바, 대상 정보창, 점수판이 같이 쓴다.
import { getItem, SHOP } from '@lol1v1/shared';

// 아이콘 색: 아이템 능력치 중 이 순서로 처음 있는 것
const COLORS = [
  ['lifeSteal', '#a33a4a'],
  ['omnivamp', '#a33a4a'],
  ['critChance', '#c2473a'],
  ['lethality', '#7d3b2e'],
  ['armorPen', '#7d3b2e'],
  ['magicPen', '#8a3fa0'],
  ['magicPenFlat', '#8a3fa0'],
  ['attackDamage', '#b8692c'],
  ['abilityPower', '#6a4bc0'],
  ['tenacity', '#3f7f9c'],
  ['attackSpeed', '#a08a2a'],
  ['armor', '#8a7440'],
  ['magicResist', '#3c6fb0'],
  ['slowResist', '#3f7f9c'],
  ['maxHp', '#3a8a4a'],
  ['maxMana', '#2f6fc0'],
  ['manaRegenBase', '#4a86b8'],
  ['hpRegenBase', '#4a9a6a'],
  ['abilityHaste', '#5a7f8c'],
  ['moveSpeed', '#6b6f78'],
];

// 앞 두 글자가 어색하거나 겹치는 것
const SHORT = { 1055: '도검', 1056: '도반', 1054: '도방', 1038: 'BF', 1029: '천', 1086: '도활', 3020: '마신', 1052: '증폭' };

const percent = (v) => `${Math.round(v * 1000) / 10}%`;
const STAT_TEXT = {
  attackDamage: (v) => `공격력 +${v}`,
  abilityPower: (v) => `주문력 +${v}`,
  attackSpeed: (v) => `공격속도 +${percent(v)}`,
  critChance: (v) => `치명타 확률 +${percent(v)}`,
  critDamage: (v) => `치명타 피해 +${percent(v)}`,
  maxHp: (v) => `체력 +${v}`,
  hpRegenBase: (v) => `기본 체력 회복 +${percent(v)}`,
  armor: (v) => `방어력 +${v}`,
  magicResist: (v) => `마법 저항력 +${v}`,
  abilityHaste: (v) => `스킬 가속 +${v}`,
  lifeSteal: (v) => `흡혈 +${percent(v)}`,
  moveSpeed: (v) => `이동속도 +${v}`,
  moveSpeedPercent: (v) => `이동속도 +${percent(v)}`,
  tenacity: (v) => `강인함 +${percent(v)}`,
  slowResist: (v) => `받는 둔화 효과 -${percent(v)}`,
  maxMana: (v) => `마나 +${v}`,
  manaRegenBase: (v) => `기본 마나 회복 +${percent(v)}`,
  omnivamp: (v) => `모든 피해 흡혈 +${percent(v)}`,
  lethality: (v) => `물리 관통력 +${v}`,
  armorPen: (v) => `방어구 관통력 +${percent(v)}`,
  magicPenFlat: (v) => `마법 관통력 +${v}`,
  magicPen: (v) => `마법 관통력 +${percent(v)}`,
  summonerHaste: (v) => `소환사 주문 가속 +${v}`,
  attackReduction: (v) => `받는 평타 피해 -${percent(v)} (포탑 제외)`,
};

export const itemShort = (id) => SHORT[id] ?? getItem(id)?.name.slice(0, 2) ?? '?';
export const itemColor = (id) => COLORS.find(([stat]) => getItem(id)?.stats[stat])?.[1] ?? '#555';

const statLine = (stat, v) => STAT_TEXT[stat]?.(v) ?? `${stat} +${v}`;

/** 능력치 글자 목록 (예: ['공격력 +10', '체력 +80']). 처치 중첩이 있으면 마지막 줄에 설명 */
export function itemStatLines(id) {
  const item = getItem(id);
  const lines = Object.entries(item?.stats ?? {}).map(([stat, v]) => statLine(stat, v));
  if (item?.takedown) lines.push(`상대 처치마다 ${statLine(item.takedown.stat, item.takedown.perStack)} (최대 ${item.takedown.maxStacks}번)`);
  return lines;
}

// 상점 분류 [이름, 이 능력치 중 하나라도 있으면 보인다]
export const ITEM_FILTERS = [
  ['전체', null],
  ['공격력', ['attackDamage']],
  ['주문력', ['abilityPower']],
  ['공격속도', ['attackSpeed']],
  ['치명타', ['critChance', 'critDamage']],
  ['관통력', ['lethality', 'armorPen', 'magicPenFlat', 'magicPen']],
  ['흡혈', ['lifeSteal', 'omnivamp']],
  ['체력', ['maxHp', 'hpRegenBase']],
  ['방어력', ['armor']],
  ['마법 저항력', ['magicResist']],
  ['마나', ['maxMana', 'manaRegenBase']],
  ['스킬 가속', ['abilityHaste']],
  ['이동속도', ['moveSpeed', 'moveSpeedPercent']],
];

/** 검색어(이름, 띄어쓰기 무시)와 분류에 모두 맞는지 */
export function itemMatches(id, query, stats) {
  const item = getItem(id);
  const norm = (s) => s.replace(/\s/g, '').toLowerCase();
  return norm(item.name).includes(norm(query)) && (!stats || stats.some((s) => item.stats[s]));
}

/**
 * 아이템 칸 그리기 (화면 고정 좌표). items가 없으면(미니언·포탑) 더 어두운 빈 칸
 * @param {{ size: number, gap: number, cols: number }} layout
 */
export function drawItemSlots(ctx, x, y, items, { size, gap, cols }) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(size * 0.42)}px sans-serif`;
  for (let i = 0; i < SHOP.slots; i++) {
    const sx = x + (i % cols) * (size + gap);
    const sy = y + Math.floor(i / cols) * (size + gap);
    const id = items?.[i];
    ctx.fillStyle = id ? itemColor(id) : items ? '#1f242e' : '#151922';
    ctx.fillRect(sx, sy, size, size);
    ctx.strokeStyle = id ? '#c8aa6e' : items ? '#454a55' : '#20242c';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, size - 1, size - 1);
    if (id) {
      ctx.fillStyle = '#fff';
      ctx.fillText(itemShort(id), sx + size / 2, sy + size / 2 + 1);
    }
  }
  ctx.restore();
}
