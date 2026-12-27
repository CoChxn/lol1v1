// 화면 아래 스킬 칸: 키, 이름, 레벨(칸 위쪽 점), 마나, 쿨타임 숫자. 왼쪽에 챔피언 레벨·경험치·스킬 포인트, 오른쪽에 골드·CS와 아이템 6칸 (누르면 상점).
// 스킬 포인트가 있으면 올릴 수 있는 스킬 칸 위에 "+" 버튼 (누르거나 Alt+키로 찍는다, 3-5).
// 찍지 않은(0레벨) 스킬은 어둡게 그린다.
import { drawItemSlots } from './itemIcon.js';
import { SKILL_KEYS, getSkillData, levelValue, skillCooldown, skillManaCost, castBlockReason, getPassiveData, getSummonerData, summonerCooldown, levelProgress, skillLevelBlockReason, skillMaxLevel, isImmobile } from '@lol1v1/shared';

const SIZE = 64;
const GAP = 10;
const GOLD_WIDTH = 96;
const PLUS = 22; // "+" 버튼 크기

// 마지막으로 그린 "+" 버튼 위치 (클릭 판정용, 화면 좌표)
let levelButtons = [];

/** 화면 좌표 (sx, sy)에 있는 "+" 버튼의 스킬 키 (없으면 null) */
export function pickLevelButton(sx, sy) {
  for (const b of levelButtons) {
    if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) return b.key;
  }
  return null;
}

// 아이템 칸 (골드 오른쪽, 3칸 × 2줄)
const ITEM_LAYOUT = { size: 30, gap: 4, cols: 3 };
const ITEMS_WIDTH = 3 * 30 + 2 * 4;
let shopArea = null; // 골드 + 아이템 칸 위치 (클릭하면 상점)

/** 화면 좌표가 골드·아이템 칸 위인지 (상점 열기) */
export function pickShopArea(sx, sy) {
  const a = shopArea;
  return !!a && sx >= a.x && sx <= a.x + a.w && sy >= a.y && sy <= a.y + a.h;
}

export function drawSkillBar(ctx, width, height, player) {
  const keys = SKILL_KEYS.filter((k) => player.skills[k]);
  const passive = getPassiveData(player);
  const summonerSlots = Object.keys(player.summoners ?? {});
  const slots = keys.length + (passive ? 1 : 0) + summonerSlots.length;
  levelButtons = [];
  if (!slots) return;
  const total = slots * SIZE + (slots - 1) * GAP + (summonerSlots.length ? GAP * 2 : 0);
  let x = Math.round(width / 2 - total / 2 - (ITEMS_WIDTH + GAP) / 2); // 아이템 칸만큼 왼쪽으로
  const y = height - SIZE - 28;
  const left = x;

  if (passive) {
    drawPassiveSlot(ctx, x, y, player, passive);
    x += SIZE + GAP;
  }

  for (const key of keys) {
    const data = getSkillData(player, key);
    const st = player.skills[key];
    const cost = skillManaCost(player, data, st.level);
    const reason = castBlockReason(player, key);
    const learned = st.level >= 1;

    // 칸 (찍지 않은 스킬은 어둡게)
    ctx.fillStyle = 'rgba(15, 20, 30, 0.9)';
    ctx.fillRect(x, y, SIZE, SIZE);
    ctx.fillStyle = !learned ? 'rgba(35, 40, 50, 0.9)' : reason === 'mana' ? 'rgba(40, 60, 140, 0.9)' : 'rgba(60, 110, 160, 0.9)';
    ctx.fillRect(x + 3, y + 3, SIZE - 6, SIZE - 6);

    // 군중 제어로 막힘: 붉고 어둡게
    if (learned && reason === 'cc') {
      ctx.fillStyle = 'rgba(70, 15, 15, 0.75)';
      ctx.fillRect(x + 3, y + 3, SIZE - 6, SIZE - 6);
    }

    // 쿨타임: 남은 비율만큼 어둡게 + 숫자
    if (st.cooldown > 0) {
      const total = skillCooldown(player, data, st.level); // 스킬 가속 적용
      const ratio = total > 0 ? Math.min(st.cooldown / total, 1) : 0;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fillRect(x + 3, y + 3 + (SIZE - 6) * (1 - ratio), SIZE - 6, (SIZE - 6) * ratio);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.cooldown < 1 ? st.cooldown.toFixed(1) : String(Math.ceil(st.cooldown)), x + SIZE / 2, y + SIZE / 2);
    } else {
      ctx.fillStyle = !learned ? '#667' : reason === 'mana' ? '#9ab' : '#fff';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(key, x + SIZE / 2, y + SIZE / 2 - 4);
    }

    // 테두리, 레벨, 마나
    const queued = !!player.queuedCasts?.[key] || (player.queuedCommand?.type === 'cast' && player.queuedCommand.skill === key);
    if (queued) {
      // 선입력됨: 테두리가 깜빡인다 (곧 시전됨)
      const blink = 0.5 + 0.5 * Math.sin(performance.now() / 60);
      ctx.strokeStyle = `rgba(255, 230, 90, ${0.4 + 0.6 * blink})`;
      ctx.lineWidth = 4;
    } else {
      ctx.strokeStyle = reason === null ? '#cfa' : '#556';
      ctx.lineWidth = 2;
    }
    ctx.strokeRect(x, y, SIZE, SIZE);
    ctx.font = '11px sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.textAlign = 'right';
    ctx.fillStyle = !learned ? '#667' : reason === 'mana' ? '#f88' : '#8cf';
    if (learned) ctx.fillText(String(cost), x + SIZE - 5, y + SIZE - 6);
    drawLevelPips(ctx, x, y, st.level, skillMaxLevel(key));
    // 스킬 포인트로 올릴 수 있으면 "+" 버튼
    if (!skillLevelBlockReason(player, key)) drawPlusButton(ctx, x + SIZE / 2 - PLUS / 2, y - PLUS - 6, key);
    // 키·이름
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ccd';
    ctx.fillText(`${key} ${data.name}`, x + SIZE / 2, y + SIZE + 15);

    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
    x += SIZE + GAP;
  }

  // 소환사 주문 칸 (스킬 칸과 조금 떨어뜨림)
  x += GAP * 2;
  for (const slot of summonerSlots) {
    drawSummonerSlot(ctx, x, y, slot, player.summoners[slot], player);
    x += SIZE + GAP;
  }

  drawLevel(ctx, left - GAP * 2, y, player);
  const goldX = x + GAP;
  drawGold(ctx, goldX, y, player);
  const itemsX = goldX + GOLD_WIDTH + GAP;
  drawItemSlots(ctx, itemsX, y, player.items, ITEM_LAYOUT, player);
  shopArea = { x: goldX, y, w: itemsX + ITEMS_WIDTH - goldX, h: SIZE };
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ccd';
  ctx.fillText('P 상점', itemsX + ITEMS_WIDTH / 2, y + SIZE + 15);
  ctx.textAlign = 'start';
}

/** 스킬 레벨: 칸 위쪽에 점 (찍은 만큼 채움) */
function drawLevelPips(ctx, x, y, level, max) {
  const w = 8;
  const gap = 3;
  const total = max * w + (max - 1) * gap;
  let px = x + SIZE / 2 - total / 2;
  for (let i = 0; i < max; i++) {
    ctx.fillStyle = i < level ? '#fd8' : 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(px, y + 6, w, 4);
    px += w + gap;
  }
}

/** 스킬 올리기 "+" 버튼 (깜빡임) */
function drawPlusButton(ctx, x, y, key) {
  const blink = 0.5 + 0.5 * Math.sin(performance.now() / 200);
  ctx.fillStyle = `rgba(255, 200, 60, ${0.7 + 0.3 * blink})`;
  ctx.fillRect(x, y, PLUS, PLUS);
  ctx.strokeStyle = '#fff3c0';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, PLUS, PLUS);
  ctx.fillStyle = '#2a1d00';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('+', x + PLUS / 2, y + PLUS / 2 + 1);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  levelButtons.push({ key, x, y, w: PLUS, h: PLUS });
}

/** 스킬바 왼쪽: 레벨(원)과 이번 레벨 경험치 바, 남은 스킬 포인트 */
function drawLevel(ctx, right, y, player) {
  const r = SIZE / 2 - 2;
  const cx = right - r;
  const cy = y + SIZE / 2;
  const { current, needed } = levelProgress(player.xp ?? 0);
  const ratio = needed > 0 ? Math.min(current / needed, 1) : 1;
  ctx.fillStyle = 'rgba(15, 20, 30, 0.9)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  // 경험치: 원 둘레에 보라색으로 차오름
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(80, 60, 110, 0.9)';
  ctx.beginPath();
  ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#b48cff';
  ctx.beginPath();
  ctx.arc(cx, cy, r - 3, -Math.PI / 2, -Math.PI / 2 + ratio * Math.PI * 2);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(String(player.level ?? 1), cx, cy - 2);
  ctx.font = '11px sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ccd';
  ctx.fillText(needed > 0 ? `${Math.floor(current)} / ${needed}` : '최대 레벨', cx, y + SIZE + 15);
  if (player.skillPoints > 0) {
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = '#ffd84a';
    ctx.fillText(`스킬 포인트 ${player.skillPoints}`, cx, y - 12);
  }
  ctx.textAlign = 'start';
}

/** 스킬바 오른쪽: 골드와 CS */
function drawGold(ctx, x, y, player) {
  const w = GOLD_WIDTH;
  ctx.fillStyle = 'rgba(15, 20, 30, 0.9)';
  ctx.fillRect(x, y, w, SIZE);
  ctx.strokeStyle = '#665';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, SIZE);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillStyle = '#ffd84a';
  ctx.fillText(`${Math.floor(player.gold ?? 0)}`, x + 10, y + SIZE / 2 - 12);
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#ccd';
  ctx.fillText(`CS ${player.cs ?? 0}`, x + 10, y + SIZE / 2 + 14);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.font = '11px sans-serif';
  ctx.fillText('골드', x + w / 2, y + SIZE + 15);
  ctx.textAlign = 'start';
}

/** 패시브 칸: 중첩 수(가운데), 남은 시간 막대(아래), 이름 */
function drawPassiveSlot(ctx, x, y, player, data) {
  const { stacks, remaining } = player.passive;
  const active = stacks > 0;
  ctx.fillStyle = 'rgba(15, 20, 30, 0.9)';
  ctx.fillRect(x, y, SIZE, SIZE);
  ctx.fillStyle = active ? 'rgba(150, 110, 40, 0.95)' : 'rgba(55, 50, 45, 0.9)';
  ctx.fillRect(x + 3, y + 3, SIZE - 6, SIZE - 6);
  ctx.strokeStyle = active && stacks >= data.maxStacks ? '#ffd84a' : '#665';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, SIZE, SIZE);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = active ? '#fff' : '#998';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(active ? String(stacks) : 'P', x + SIZE / 2, y + SIZE / 2 - 4);

  // 남은 시간 막대
  if (active) {
    const ratio = Math.min(remaining / data.duration, 1);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(x + 5, y + SIZE - 10, SIZE - 10, 5);
    ctx.fillStyle = '#ffd84a';
    ctx.fillRect(x + 5, y + SIZE - 10, (SIZE - 10) * ratio, 5);
  }
  ctx.font = '11px sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ccd';
  ctx.fillText(data.name, x + SIZE / 2, y + SIZE + 15);
  ctx.textAlign = 'start';
}

/** 소환사 주문 칸: 키, 이름, 쿨타임 숫자 */
function drawSummonerSlot(ctx, x, y, slot, st, player) {
  const blocked = isImmobile(player);
  const data = getSummonerData(st.spell);
  const ready = st.cooldown <= 0;
  ctx.fillStyle = 'rgba(15, 20, 30, 0.9)';
  ctx.fillRect(x, y, SIZE, SIZE);
  ctx.fillStyle = blocked ? 'rgba(75, 40, 25, 0.9)' : 'rgba(200, 170, 60, 0.85)'; // 군중 제어로 막히면 어둡게
  ctx.fillRect(x + 3, y + 3, SIZE - 6, SIZE - 6);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!ready) {
    const ratio = Math.min(st.cooldown / summonerCooldown(player, data), 1);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(x + 3, y + 3 + (SIZE - 6) * (1 - ratio), SIZE - 6, (SIZE - 6) * ratio);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(st.cooldown < 1 ? st.cooldown.toFixed(1) : String(Math.ceil(st.cooldown)), x + SIZE / 2, y + SIZE / 2);
  } else {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(slot, x + SIZE / 2, y + SIZE / 2 - 4);
  }
  ctx.strokeStyle = ready && !blocked ? '#fe8' : '#665';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, SIZE, SIZE);
  ctx.font = '11px sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ccd';
  ctx.fillText(`${slot} ${data.name}`, x + SIZE / 2, y + SIZE + 15);
  ctx.textAlign = 'start';
}
