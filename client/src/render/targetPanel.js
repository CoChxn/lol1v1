// 대상 정보창 (롤의 대상 창과 비슷한 형식, 화면 쪽 기능). 유닛을 좌클릭하면 화면 왼쪽 위에 보인다.
// 챔피언·미니언·포탑 모두 같은 틀이다.
// 값이 0인 것과 그 유닛에 없는 값은 다르게 보인다: 0은 다른 값처럼 밝게 "0", 없는 값은 칸 전체(아이콘 포함)를 어둡게 하고 "—"
//   왼쪽: 능력치 2열 × 4줄 (공격력·주문력 / 방어력·마법 저항력 / 공격속도·스킬 가속 / 치명타 확률·이동속도)
//   가운데: 초상화(미니언·포탑은 종류 그림) + 아래 레벨 배지 (미니언은 업그레이드 횟수)
//   오른쪽: CS·킬/데스, 체력 막대(아군 초록·적 빨강), 마나 막대 (닉네임·챔피언 이름 줄은 없음)
//   마나 막대 아래: 아이템 6칸 (챔피언만. 다른 유닛은 어두운 빈 칸)
// (아래 효과 칸은 나중에)
// targetInfo는 그리기와 분리된 순수 함수라 client/scripts/check.js에서 검사한다.
import { drawGlyph, drawUnitPortrait, drawItemTile } from './icons.js';
import { UI, uiFont, vertical, drawPanel, outlinedText } from './theme.js';
import { SHOP, TURRET, totalShield } from '@lol1v1/shared';

/** 선택한 유닛 찾기 (없거나 미니언이 죽었거나 포탑이 부서졌으면 null) */
export function findUnit(state, id) {
  if (!id) return null;
  const p = state.players?.[id];
  if (p) return { kind: 'champion', unit: p };
  const m = state.minions?.[id];
  if (m) return m.hp > 0 ? { kind: 'minion', unit: m } : null;
  const t = state.turrets?.[id];
  if (t) return t.destroyed ? null : { kind: 'turret', unit: t };
  return null;
}

/**
 * 창에 넣을 값. 모든 종류가 같은 항목을 갖고, 없는 값은 null ("—"로 표시), 값이 0이면 0
 * @returns {null | { kind, team, ally, portrait, level, cs, kd, hp, maxHp, mana, maxMana, dead, respawn, stats: { ad, ap, armor, mr, as, haste, crit, ms } }}
 */
export function targetInfo(state, id, myId) {
  const found = findUnit(state, id);
  if (!found) return null;
  const { kind, unit: u } = found;
  const myTeam = state.players?.[myId]?.team;
  const base = { kind, team: u.team, ally: u.team === myTeam, hp: Math.max(0, u.hp ?? 0), maxHp: u.maxHp ?? 0, shield: totalShield(u), items: kind === 'champion' ? u.items ?? null : null };
  if (kind === 'champion') {
    return {
      ...base,
      portrait: 'champion',
      level: u.level ?? 1,
      cs: u.cs ?? 0,
      kd: `${u.kills ?? 0}/${u.deaths ?? 0}`,
      mana: u.maxMana > 0 ? u.mana : null,
      maxMana: u.maxMana > 0 ? u.maxMana : null,
      dead: !!u.dead,
      respawn: u.dead ? Math.ceil(u.respawnTimer ?? 0) : null,
      stats: {
        ad: u.attackDamage,
        ap: u.abilityPower ?? 0,
        armor: u.armor,
        mr: u.magicResist,
        as: u.attackSpeed,
        haste: u.abilityHaste ?? 0,
        crit: Math.min(u.critChance ?? 0, 1),
        ms: u.moveSpeed,
      },
    };
  }
  if (kind === 'minion') {
    return {
      ...base,
      portrait: u.minionType ?? 'melee',
      level: u.upgrade ?? null,
      cs: null,
      kd: null,
      mana: null,
      maxMana: null,
      dead: false,
      respawn: null,
      stats: { ad: u.attackDamage ?? null, ap: null, armor: u.armor ?? null, mr: u.magicResist ?? null, as: u.attackSpeed ?? null, haste: null, crit: null, ms: u.moveSpeed ?? null },
    };
  }
  // 포탑
  return {
    ...base,
    portrait: 'turret',
    level: null,
    cs: null,
    kd: null,
    mana: null,
    maxMana: null,
    dead: false,
    respawn: null,
    stats: { ad: u.attackDamage ?? null, ap: null, armor: u.armor ?? null, mr: u.magicResist ?? null, as: TURRET.attackSpeed, haste: null, crit: null, ms: null },
  };
}

// 능력치 칸 순서 (2열 × 4줄): [값, 그림, 표시 방식]
const STAT_CELLS = [
  ['ad', 'sword', (v) => Math.round(v)],
  ['ap', 'staff', (v) => Math.round(v)],
  ['armor', 'shield', (v) => Math.round(v)],
  ['mr', 'gem', (v) => Math.round(v)],
  ['as', 'bow', (v) => v.toFixed(2)],
  ['haste', 'hourglass', (v) => Math.round(v)],
  ['crit', 'crit', (v) => `${Math.round(v * 100)}%`],
  ['ms', 'boot', (v) => Math.round(v)],
];

// 없는 값 색 (0과 구별되게 어둡게)
const MISSING_ICON = '#333b47';
const MISSING_TEXT = '#4f5866';

export const TARGET_PANEL_SIZE = { w: 402, h: 108 };
const PORTRAIT = { x: 140, y: 17, size: 62 };
const RIGHT = 220; // 막대·아이템 시작 위치
const PAD = 14;

/** 대상 정보창 그리기 (화면 고정 좌표, 왼쪽 위 x, y) */
export function drawTargetPanel(ctx, x, y, info) {
  if (!info) return;
  const { w, h } = TARGET_PANEL_SIZE;
  ctx.save();
  ctx.globalAlpha = 1;
  drawPanel(ctx, x, y, w, h, 3);
  ctx.textBaseline = 'middle';

  // 왼쪽: 능력치 2열 × 4줄
  ctx.textAlign = 'left';
  ctx.font = uiFont(13, 600);
  STAT_CELLS.forEach(([key, glyph, fmt], i) => {
    const cx = x + PAD + (i % 2) * 60;
    const cy = y + 21 + Math.floor(i / 2) * 22;
    const v = info.stats[key];
    const missing = v === null || v === undefined;
    drawGlyph(ctx, glyph, cx, cy - 7, 14, missing ? MISSING_ICON : UI.goldBright);
    ctx.fillStyle = missing ? MISSING_TEXT : UI.text;
    ctx.fillText(missing ? '—' : String(fmt(v)), cx + 20, cy + 1);
  });

  // 가운데: 초상화 + 레벨 배지
  const px = x + PORTRAIT.x;
  const py = y + PORTRAIT.y;
  const ps = PORTRAIT.size;
  const mid = px + ps / 2;
  drawUnitPortrait(ctx, info.portrait, info.team, px, py, ps, info.dead);
  ctx.lineWidth = 2;
  ctx.strokeStyle = info.dead ? '#5a626c' : UI[info.team] ?? UI.goldBright;
  ctx.strokeRect(px, py, ps, ps);
  ctx.textAlign = 'center';
  if (info.dead) {
    ctx.font = uiFont(28, 800);
    outlinedText(ctx, String(info.respawn), mid, py + ps / 2 - 2, '#fff', 5);
  }
  ctx.beginPath();
  ctx.arc(mid, py + ps, 12, 0, Math.PI * 2);
  ctx.fillStyle = UI.bgTop;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = info.level === null ? UI.gold : UI.goldBright;
  ctx.stroke();
  ctx.font = uiFont(12, 700);
  ctx.fillStyle = info.level === null ? MISSING_TEXT : '#fff';
  ctx.fillText(info.level === null ? '—' : String(info.level), mid, py + ps + 1);

  // 오른쪽 위: CS (왼쪽), 킬/데스 (오른쪽)
  const rx = x + RIGHT;
  const right = x + w - PAD;
  const pair = (label, value, valueRight) => {
    const missing = value === null;
    const text = missing ? '—' : String(value);
    ctx.textAlign = 'left';
    ctx.font = uiFont(12, 700);
    const vw = ctx.measureText(text).width;
    ctx.font = uiFont(12, 500);
    const lw = ctx.measureText(label).width + 5;
    const at = valueRight ? right - vw - lw : rx;
    ctx.fillStyle = missing ? MISSING_ICON : UI.textDim;
    ctx.fillText(label, at, y + 18);
    ctx.font = uiFont(12, 700);
    ctx.fillStyle = missing ? MISSING_TEXT : UI.text;
    ctx.fillText(text, at + lw, y + 18);
  };
  pair('CS', info.cs, false);
  pair('K/D', info.kd, true);

  // 체력·마나 막대 (없는 막대는 0인 막대보다 어둡고 "—")
  const barW = right - rx;
  const barH = 17;
  const bar = (by, value, max, colors, shield = 0) => {
    const missing = value === null;
    ctx.fillStyle = missing ? '#0b1017' : UI.edge;
    ctx.fillRect(rx, by, barW, barH);
    if (!missing && max > 0) {
      const full = Math.max(max, value + shield); // 보호막은 체력 뒤에 이어서
      const fw = barW * Math.max(value / full, 0);
      ctx.fillStyle = vertical(ctx, by, barH, colors);
      ctx.fillRect(rx, by, fw, barH);
      if (shield > 0) {
        ctx.fillStyle = UI.shield;
        ctx.fillRect(rx + fw, by, (barW * shield) / full, barH);
      }
    }
    ctx.strokeStyle = missing ? '#1a222d' : UI.slotEdge;
    ctx.lineWidth = 1;
    ctx.strokeRect(rx + 0.5, by + 0.5, barW - 1, barH - 1);
    ctx.textAlign = 'center';
    ctx.font = uiFont(12, 700);
    if (missing) {
      ctx.fillStyle = MISSING_TEXT;
      ctx.fillText('—', rx + barW / 2, by + barH / 2 + 1);
    } else {
      outlinedText(ctx, `${Math.ceil(value)}${shield > 0 ? ` (+${Math.ceil(shield)})` : ''} / ${Math.round(max)}`, rx + barW / 2, by + barH / 2 + 1, '#fff', 2.5);
    }
  };
  bar(y + 29, info.hp, info.maxHp, info.ally ? UI.hp : UI.enemyHp, info.shield);
  bar(y + 50, info.mana, info.maxMana, UI.mana);

  // 아이템 6칸
  const slot = 24;
  const gap = (barW - slot * SHOP.slots) / (SHOP.slots - 1);
  for (let i = 0; i < SHOP.slots; i++) drawItemTile(ctx, info.items?.[i], Math.round(rx + i * (slot + gap)), y + 74, slot, !info.items);
  ctx.restore();
}
