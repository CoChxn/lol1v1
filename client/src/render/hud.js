// 하단 HUD (UI-1, 롤 배치): 능력치 | 초상화(둘레가 경험치)·레벨 | 스킬 칸·체력·마나 | 아이템 6칸·골드 가 한 덩어리.
// - 스킬 칸: 왼쪽 위 키, 오른쪽 아래 마나, 아래 레벨 칸. 찍지 않은 스킬은 회색, 마나 부족은 파랗게, 군중 제어로 막히면 붉게,
//   쿨타임은 시계 방향으로 걷히는 그늘 + 숫자, 선입력은 테두리 깜빡임
// - 스킬 포인트가 있으면 올릴 수 있는 스킬 위에 "+" 버튼 (누르거나 Alt+키)
// - 능력치 판 위: 걸린 효과(둔화·이동속도 증가·군중 제어 등)와 남은 시간
// - 골드·아이템 칸을 누르면 상점. HUD 위의 클릭은 게임 땅으로 가지 않는다 (input.js)
// 창이 좁으면 미니맵과 겹치지 않게 왼쪽으로 옮기고, 그래도 모자라면 전체를 줄인다 (hudLayout)
import { UI, uiFont, vertical, drawPanel, outlinedText } from './theme.js';
import { drawIcon, drawGlyph, drawPortrait, skillIcon, summonerIcon, itemIcon } from './icons.js';
import { MINIMAP_SIZE, MINIMAP_MARGIN } from './minimap.js';
import {
  SKILL_KEYS, SHOP, REGEN_PERIOD, getItem, itemBadge, getSkillData, skillCooldown, skillManaCost, castBlockReason, getPassiveData,
  getSummonerData, summonerCooldown, levelProgress, skillLevelBlockReason, skillMaxLevel, isImmobile, totalShield, totalHpRegen, totalManaRegen,
} from '@lol1v1/shared';

// 크기 (배율 1 기준). y는 HUD 아래 끝에서 위로 잰 높이
export const HUD_W = 864;
export const HUD_H = 134;
const STATS = { x: 0, w: 160, h: 104 };
const PORT = { cx: 186, r: 57, up: 58 }; // 초상화 가운데와 바깥 반지름
const MID = { x: 230, w: 482, h: HUD_H, pad: 24 };
const RIGHT = { x: 710, w: 154, h: 126, slot: 40, gap: 4 };
const GOAL = { x: RIGHT.x + RIGHT.w - 38, y: -30, size: 28 }; // 목표 아이템 (골드 오른쪽)
const SKILL = 58;
const PASSIVE = 40;
const SUMMONER = 48;
const GAP = 10;
const PLUS = 26;
const SKILL_UP = 122; // 스킬 칸 위쪽 높이
export const HUD_TOP = SKILL_UP + PLUS + 20; // "+" 버튼까지 포함한 높이 (상점 창이 이만큼 비운다)
const GEAR = 46; // 미니맵 왼쪽 설정 버튼 자리

/** 창 크기 → HUD 위치와 배율 { x, bottom, scale } */
export function hudLayout(width, height) {
  const left = 8;
  const right = width - MINIMAP_SIZE - MINIMAP_MARGIN - GEAR;
  const scale = Math.min(1, Math.max(0.5, (right - left) / HUD_W));
  const w = HUD_W * scale;
  const x = Math.max(left, Math.min(width / 2 - w / 2, right - w));
  return { x: Math.round(x), bottom: height, scale };
}

let layout = null; // 마지막으로 그린 위치 (클릭 판정용)
let goalShown = false; // 목표 아이템을 그렸는지
let levelButtons = []; // 마지막으로 그린 "+" 버튼 (HUD 좌표)

/** 화면 좌표 → HUD 좌표 (y는 아래 끝이 0, 위로 갈수록 음수) */
const toHud = (sx, sy) => (layout ? { x: (sx - layout.x) / layout.scale, y: (sy - layout.bottom) / layout.scale } : null);
const inBox = (p, x, y, w, h) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;

/** 화면 좌표에 있는 "+" 버튼의 스킬 키 (없으면 null) */
export function pickLevelButton(sx, sy) {
  const p = toHud(sx, sy);
  return (p && levelButtons.find((b) => inBox(p, b.x, b.y, PLUS, PLUS))?.key) ?? null;
}

/** 화면 좌표가 골드·아이템 칸 위인지 (상점 열기) */
export function pickShopArea(sx, sy) {
  const p = toHud(sx, sy);
  return !!p && inBox(p, RIGHT.x, -RIGHT.h, RIGHT.w, RIGHT.h);
}

/** 화면 좌표가 골드 옆 목표 아이템 위인지 */
export function pickGoal(sx, sy) {
  const p = toHud(sx, sy);
  return !!p && goalShown && inBox(p, GOAL.x, GOAL.y, GOAL.size, GOAL.size);
}

/** 화면 좌표가 HUD 판 위인지 (땅 클릭으로 보내지 않게) */
export function pickHud(sx, sy) {
  const p = toHud(sx, sy);
  if (!p) return false;
  return (
    inBox(p, STATS.x, -STATS.h, STATS.w, STATS.h) ||
    inBox(p, MID.x, -MID.h, MID.w, MID.h) ||
    inBox(p, RIGHT.x, -RIGHT.h, RIGHT.w, RIGHT.h) ||
    Math.hypot(p.x - PORT.cx, p.y + PORT.up) <= PORT.r ||
    !!pickLevelButton(sx, sy)
  );
}

/** HUD 그리기 (화면 고정 좌표에서). goal: 목표 아이템 { id, progress: 0~1 } */
export function drawHud(ctx, width, height, player, goal = null) {
  layout = hudLayout(width, height);
  levelButtons = [];
  ctx.save();
  ctx.translate(layout.x, layout.bottom);
  ctx.scale(layout.scale, layout.scale);
  ctx.textBaseline = 'middle';
  drawPanel(ctx, STATS.x, -STATS.h, STATS.w, STATS.h + 4, [8, 0, 0, 0]);
  drawPanel(ctx, RIGHT.x, -RIGHT.h, RIGHT.w, RIGHT.h + 4, [0, 8, 0, 0]);
  drawPanel(ctx, MID.x, -MID.h, MID.w, MID.h + 4);
  drawStats(ctx, player);
  drawPortraitCircle(ctx, player);
  drawSkills(ctx, player);
  drawBars(ctx, player);
  drawItems(ctx, player, goal);
  goalShown = !!goal;
  if (goal) drawGoal(ctx, goal);
  drawEffects(ctx, player);
  ctx.restore();
}

// --- 능력치 ---
const STAT_CELLS = [
  ['sword', (p) => Math.round(p.attackDamage)],
  ['staff', (p) => Math.round(p.abilityPower ?? 0)],
  ['shield', (p) => Math.round(p.armor)],
  ['gem', (p) => Math.round(p.magicResist)],
  ['bow', (p) => p.attackSpeed.toFixed(2)],
  ['hourglass', (p) => Math.round(p.abilityHaste ?? 0)],
  ['crit', (p) => `${Math.round(Math.min(p.critChance ?? 0, 1) * 100)}%`],
  ['boot', (p) => Math.round(p.moveSpeed)],
];

function drawStats(ctx, player) {
  ctx.font = uiFont(13, 600);
  ctx.textAlign = 'left';
  STAT_CELLS.forEach(([glyph, value], i) => {
    const x = 13 + (i % 2) * 58;
    const y = -STATS.h + 19 + Math.floor(i / 2) * 22;
    drawGlyph(ctx, glyph, x, y - 7, 14, UI.goldBright);
    ctx.fillStyle = UI.text;
    ctx.fillText(String(value(player)), x + 20, y);
  });
}

// --- 초상화·레벨·경험치 ---
function drawPortraitCircle(ctx, player) {
  const { cx, r } = PORT;
  const cy = -PORT.up;
  const { current, needed } = levelProgress(player.xp ?? 0);
  const ratio = needed > 0 ? Math.min(current / needed, 1) : 1;
  const disc = (radius, color) => {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  disc(r + 1, UI.edge);
  disc(r, UI.gold);
  disc(r - 2, UI.xpEmpty);
  if (ratio > 0) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r - 2, -Math.PI / 2, -Math.PI / 2 + ratio * Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = UI.xp;
    ctx.fill();
  }
  disc(r - 10, UI.goldBright);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 12, 0, Math.PI * 2);
  ctx.clip();
  drawPortrait(ctx, player.team, cx - r + 12, cy - r + 12, (r - 12) * 2, player.dead);
  ctx.restore();
  ctx.textAlign = 'center';
  if (player.dead) {
    ctx.font = uiFont(34, 800);
    outlinedText(ctx, String(Math.ceil(player.respawnTimer ?? 0)), cx, cy, '#fff', 5);
  }
  // 레벨
  const ly = -16;
  ctx.beginPath();
  ctx.arc(cx, ly, 14, 0, Math.PI * 2);
  ctx.fillStyle = UI.bgTop;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = UI.goldBright;
  ctx.stroke();
  ctx.font = uiFont(14, 700);
  ctx.fillStyle = '#fff';
  ctx.fillText(String(player.level ?? 1), cx, ly + 1);
  if (player.skillPoints > 0) {
    ctx.font = uiFont(12, 700);
    outlinedText(ctx, `스킬 포인트 ${player.skillPoints}`, cx, -PORT.up - r - 10, UI.coin);
  }
}

// --- 칸 공통 ---
/** 쿨타임 그늘: 남은 비율만큼 어둡고 시계 방향으로 걷힌다. 가운데 남은 초 */
function drawCooldown(ctx, x, y, size, remaining, total) {
  const ratio = total > 0 ? Math.min(remaining / total, 1) : 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(x + size / 2, y + size / 2);
  ctx.arc(x + size / 2, y + size / 2, size, -Math.PI / 2 + (1 - ratio) * Math.PI * 2, Math.PI * 1.5);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fill();
  ctx.restore();
  drawSeconds(ctx, x, y, size, remaining);
}

function drawSeconds(ctx, x, y, size, remaining) {
  ctx.font = uiFont(Math.round(size * 0.4), 700);
  ctx.textAlign = 'center';
  outlinedText(ctx, remaining < 1 ? remaining.toFixed(1) : String(Math.ceil(remaining)), x + size / 2, y + size / 2 + 1, '#fff', 4);
}

function tint(ctx, x, y, size, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, size, size);
}

function frame(ctx, x, y, size, color, width = 2) {
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.strokeRect(x, y, size, size);
}

function keyLabel(ctx, x, y, key) {
  ctx.font = uiFont(12, 700);
  ctx.textAlign = 'left';
  outlinedText(ctx, key, x + 4, y + 9, UI.text);
}

function cornerNumber(ctx, x, y, size, text, color, font = 12) {
  ctx.font = uiFont(font, 700);
  ctx.textAlign = 'right';
  outlinedText(ctx, String(text), x + size - 3, y + size - font / 2 - 2, color);
}

// --- 스킬 ---
function drawSkills(ctx, player) {
  let x = MID.x + MID.pad;
  const bottom = -SKILL_UP + SKILL;
  const passive = getPassiveData(player);
  if (passive) {
    drawPassive(ctx, x, bottom - PASSIVE, player, passive);
    x += PASSIVE + GAP;
  }
  for (const key of SKILL_KEYS.filter((k) => player.skills[k])) {
    drawSkill(ctx, x, -SKILL_UP, player, key);
    x += SKILL + GAP;
  }
  ctx.fillStyle = UI.gold;
  ctx.fillRect(x + 1, -SKILL_UP + 6, 1, SKILL - 6);
  x += GAP + 2;
  for (const slot of Object.keys(player.summoners ?? {})) {
    drawSummoner(ctx, x, bottom - SUMMONER, player, slot);
    x += SUMMONER + GAP;
  }
}

function drawSkill(ctx, x, y, player, key) {
  const data = getSkillData(player, key);
  const st = player.skills[key];
  const reason = castBlockReason(player, key);
  const learned = st.level >= 1;
  const [glyph, color] = skillIcon(player.championId, key);
  drawIcon(ctx, [glyph, learned ? color : '#5a626c'], x, y, SKILL);
  if (!learned) tint(ctx, x, y, SKILL, 'rgba(0, 0, 0, 0.5)');
  if (learned && reason === 'cc') tint(ctx, x, y, SKILL, 'rgba(110, 10, 10, 0.6)');
  if (learned && reason === 'mana') tint(ctx, x, y, SKILL, 'rgba(20, 50, 160, 0.6)');
  if (st.cooldown > 0) drawCooldown(ctx, x, y, SKILL, st.cooldown, st.total ?? skillCooldown(player, data, st.level));
  // 선입력됨: 테두리가 깜빡인다 (곧 시전됨)
  const queued = !!player.queuedCasts?.[key] || (player.queuedCommand?.type === 'cast' && player.queuedCommand.skill === key);
  if (queued) frame(ctx, x, y, SKILL, `rgba(255, 230, 90, ${0.7 + 0.3 * Math.sin(performance.now() / 60)})`, 4);
  else frame(ctx, x, y, SKILL, reason === null ? UI.goldBright : '#5a5038');
  keyLabel(ctx, x, y, key);
  if (learned) cornerNumber(ctx, x, y, SKILL, skillManaCost(player, data, st.level), reason === 'mana' ? '#ff9a9a' : '#9fd6ff');
  // 레벨 칸
  const max = skillMaxLevel(key);
  const px = x + SKILL / 2 - (max * 10 - 3) / 2;
  for (let i = 0; i < max; i++) {
    ctx.fillStyle = i < st.level ? UI.coin : '#222c38';
    ctx.fillRect(px + i * 10, y + SKILL + 5, 7, 4);
  }
  if (!skillLevelBlockReason(player, key)) drawPlus(ctx, x + SKILL / 2 - PLUS / 2, -HUD_H - PLUS - 5, key);
}

function drawPlus(ctx, x, y, key) {
  ctx.save();
  ctx.shadowColor = '#ffcf4a';
  ctx.shadowBlur = 8 + 6 * Math.sin(performance.now() / 200);
  ctx.fillStyle = vertical(ctx, y, PLUS, ['#ffe38a', '#c08a2a']);
  ctx.fillRect(x, y, PLUS, PLUS);
  ctx.restore();
  frame(ctx, x, y, PLUS, '#fff0b8');
  ctx.fillStyle = '#3a2500';
  ctx.fillRect(x + 6, y + PLUS / 2 - 2, PLUS - 12, 4);
  ctx.fillRect(x + PLUS / 2 - 2, y + 6, 4, PLUS - 12);
  levelButtons.push({ key, x, y });
}

/** 패시브: 중첩 수와 남은 시간 막대 */
function drawPassive(ctx, x, y, player, data) {
  const { stacks, remaining } = player.passive;
  drawIcon(ctx, skillIcon(player.championId, 'P'), x, y, PASSIVE);
  if (!(stacks > 0)) tint(ctx, x, y, PASSIVE, 'rgba(0, 0, 0, 0.5)');
  frame(ctx, x, y, PASSIVE, stacks >= data.maxStacks ? '#ffd84a' : UI.gold);
  if (!(stacks > 0)) return;
  ctx.font = uiFont(18, 800);
  ctx.textAlign = 'center';
  outlinedText(ctx, String(stacks), x + PASSIVE / 2, y + PASSIVE / 2 + 1, '#fff', 4);
  ctx.fillStyle = '#222c38';
  ctx.fillRect(x, y + PASSIVE + 5, PASSIVE, 4);
  ctx.fillStyle = UI.coin;
  ctx.fillRect(x, y + PASSIVE + 5, PASSIVE * Math.min(remaining / data.duration, 1), 4);
}

function drawSummoner(ctx, x, y, player, slot) {
  const st = player.summoners[slot];
  const blocked = isImmobile(player);
  drawIcon(ctx, summonerIcon(st.spell), x, y, SUMMONER);
  if (blocked) tint(ctx, x, y, SUMMONER, 'rgba(110, 10, 10, 0.6)');
  if (st.cooldown > 0) drawCooldown(ctx, x, y, SUMMONER, st.cooldown, summonerCooldown(player, getSummonerData(st.spell)));
  frame(ctx, x, y, SUMMONER, st.cooldown > 0 || blocked ? '#5a5038' : UI.goldBright);
  keyLabel(ctx, x, y, slot);
}

// --- 체력·마나 ---
function drawBars(ctx, player) {
  const x = MID.x + MID.pad;
  const w = MID.w - MID.pad - 16;
  const regen = (v, max, value) => (value < max && v > 0 && !player.dead ? `+${(v / REGEN_PERIOD).toFixed(1)}` : '');
  bar(ctx, x, -49, w, player.hp, player.maxHp, UI.hp, regen(totalHpRegen(player), player.maxHp, player.hp), totalShield(player));
  bar(ctx, x, -27, w, player.mana, player.maxMana, UI.mana, regen(totalManaRegen(player), player.maxMana, player.mana));
}

function bar(ctx, x, y, w, value, max, colors, right, shield = 0) {
  const h = 18;
  const v = Math.max(0, value ?? 0);
  ctx.fillStyle = UI.edge;
  ctx.fillRect(x, y, w, h);
  if (max > 0) {
    const full = Math.max(max, v + shield); // 보호막은 체력 뒤에 이어서
    ctx.fillStyle = vertical(ctx, y, h, colors);
    ctx.fillRect(x, y, (w * v) / full, h);
    if (shield > 0) {
      ctx.fillStyle = UI.shield;
      ctx.fillRect(x + (w * v) / full, y, (w * shield) / full, h);
    }
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = UI.slotEdge;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.font = uiFont(12, 700);
  ctx.textAlign = 'center';
  outlinedText(ctx, `${Math.ceil(v)}${shield > 0 ? ` (+${Math.ceil(shield)})` : ''} / ${Math.round(max ?? 0)}`, x + w / 2, y + h / 2 + 1, '#fff', 2.5);
  if (right) {
    ctx.font = uiFont(11, 600);
    ctx.textAlign = 'right';
    outlinedText(ctx, right, x + w - 6, y + h / 2 + 1, UI.text, 2.5);
  }
}

// --- 아이템·골드 ---
/** 목표 아이템: 그림과, 가진 재료 + 골드만큼 위쪽 가운데에서 시계 방향으로 차는 금색 테두리 */
function drawGoal(ctx, { id, progress }) {
  const { x, y, size } = GOAL;
  drawIcon(ctx, itemIcon(id), x + 3, y + 3, size - 6);
  const s = size - 3;
  const ring = new Path2D(`M${x + size / 2} ${y + 1.5}h${s / 2}v${s}h${-s}v${-s}h${s / 2}`);
  ctx.lineWidth = 3;
  ctx.strokeStyle = UI.slotEdge;
  ctx.stroke(ring);
  if (progress <= 0) return;
  ctx.save();
  ctx.setLineDash([s * 4 * Math.min(1, progress), s * 8]);
  ctx.strokeStyle = UI.coin;
  ctx.stroke(ring);
  ctx.restore();
}

function drawItems(ctx, player, goal) {
  const { slot, gap } = RIGHT;
  const left = RIGHT.x + (RIGHT.w - slot * 3 - gap * 2) / 2;
  for (let i = 0; i < SHOP.slots; i++) {
    drawItem(ctx, left + (i % 3) * (slot + gap), -RIGHT.h + 10 + Math.floor(i / 3) * (slot + gap), slot, player, i);
  }
  // 골드 (동전과 숫자를 가운데로)
  const gold = Math.floor(player.gold ?? 0).toLocaleString('en-US');
  ctx.font = uiFont(16, 700);
  const coinX = RIGHT.x + (goal ? RIGHT.w - GOAL.size : RIGHT.w) / 2 - (20 + ctx.measureText(gold).width) / 2;
  const y = -16;
  const coin = ctx.createRadialGradient(coinX + 5, y - 2, 0, coinX + 7, y, 7);
  coin.addColorStop(0, '#fff3b0');
  coin.addColorStop(1, '#d19a28');
  ctx.beginPath();
  ctx.arc(coinX + 7, y, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = coin;
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = UI.coin;
  ctx.fillText(gold, coinX + 20, y + 1);
}

function drawItem(ctx, x, y, size, player, index) {
  const id = player.items?.[index];
  const item = id && getItem(id);
  if (!item) {
    tint(ctx, x, y, size, UI.slot);
    frame(ctx, x + 0.5, y + 0.5, size - 1, UI.slotEdge, 1);
    return;
  }
  drawIcon(ctx, itemIcon(id), x, y, size);
  const badge = itemBadge(player, id);
  if (badge?.used) tint(ctx, x, y, size, 'rgba(0, 0, 0, 0.7)'); // 한 번 쓰고 끝난 아이템
  else if (badge?.cooldown) {
    tint(ctx, x, y, size, 'rgba(0, 0, 0, 0.6)');
    drawSeconds(ctx, x, y, size, badge.cooldown);
  }
  frame(ctx, x + 1, y + 1, size - 2, badge?.ready ? '#fff27a' : item.tier === 'legendary' ? '#d9a441' : '#6b5630', badge?.ready ? 3 : 1.5);
  if (badge?.count > 0) cornerNumber(ctx, x, y, size, badge.count, '#fff', 12);
  if (item.use && !badge?.cooldown) keyLabel(ctx, x, y, String(index + 1)); // 쓸 수 있는 아이템만 누를 키 (대기 중에는 숫자와 겹치지 않게 숨김)
}

// --- 걸린 효과 ---
const EFFECT_ICONS = {
  slow: ['snail', '#6fc4ff'],
  haste: ['boot', '#7fe0a0'],
  attackSpeed: ['bow', '#ffd860'],
  critChance: ['crit', '#ff8a50'],
  stun: ['crit', '#ffe04a'],
  root: ['chain', '#8fe36a'],
  knockback: ['wave', '#ffb03c'],
};
const KIND_OF = { flat: 'haste', percent: 'haste', mult: 'haste' }; // 이동속도 증가는 하나로 묶는다

/** 효과 목록: 같은 종류는 가장 오래 남은 것 하나 [{ kind, remaining }] (군중 제어가 먼저) */
export function activeEffects(player) {
  if (player.dead) return [];
  const out = new Map();
  for (const e of [...(player.cc ?? []), ...(player.effects ?? [])]) {
    const kind = KIND_OF[e.kind] ?? e.kind;
    if (EFFECT_ICONS[kind] && !(out.get(kind) >= e.remaining)) out.set(kind, e.remaining);
  }
  return [...out].map(([kind, remaining]) => ({ kind, remaining }));
}

function drawEffects(ctx, player) {
  const size = 26;
  activeEffects(player).slice(0, 4).forEach(({ kind, remaining }, i) => {
    const x = 2 + i * (size + 5);
    const y = -STATS.h - size - 18;
    drawIcon(ctx, EFFECT_ICONS[kind], x, y, size);
    frame(ctx, x, y, size, ['slow', 'stun', 'root', 'knockback'].includes(kind) ? '#d0453c' : UI.goldBright, 1.5);
    ctx.font = uiFont(11, 700);
    ctx.textAlign = 'center';
    outlinedText(ctx, remaining.toFixed(1), x + size / 2, y + size + 7, '#fff');
  });
}
