// 아이템을 화면에 나타내는 방법: 아이콘(임시: 색 + 두 글자), 능력치 글자, 아이템 칸 그리기.
// 상점 창(ui/shop.js), 스킬 바, 대상 정보창, 점수판이 같이 쓴다.
import { getItem, SHOP } from '@lol1v1/shared';

// 아이콘 색: 아이템 능력치 중 이 순서로 처음 있는 것
const COLORS = [
  ['lifeSteal', '#a33a4a'],
  ['critChance', '#c2473a'],
  ['attackDamage', '#b8692c'],
  ['abilityPower', '#6a4bc0'],
  ['tenacity', '#3f7f9c'],
  ['attackSpeed', '#a08a2a'],
  ['armor', '#8a7440'],
  ['magicResist', '#3c6fb0'],
  ['maxHp', '#3a8a4a'],
  ['hpRegenBase', '#4a9a6a'],
  ['abilityHaste', '#5a7f8c'],
  ['moveSpeed', '#6b6f78'],
];

// 앞 두 글자가 어색하거나 겹치는 것
const SHORT = { 1055: '도검', 1056: '도반', 1054: '도방', 1038: 'BF', 1029: '천' };

const percent = (v) => `${Math.round(v * 100)}%`;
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
};

export const itemShort = (id) => SHORT[id] ?? getItem(id)?.name.slice(0, 2) ?? '?';
export const itemColor = (id) => COLORS.find(([stat]) => getItem(id)?.stats[stat])?.[1] ?? '#555';

/** 능력치 글자 목록 (예: ['공격력 +10', '체력 +80']) */
export function itemStatLines(id) {
  return Object.entries(getItem(id)?.stats ?? {}).map(([stat, v]) => STAT_TEXT[stat]?.(v) ?? `${stat} +${v}`);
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
