// 캐릭터 머리 위 표시 (UI-3, 롤 배치): 닉네임 | 레벨 칸 + 체력바(보호막 포함)·마나바.
import { totalShield } from '@lol1v1/shared';
import { UI, uiFont, vertical, outlinedText } from './theme.js';

const LEVEL_WIDTH = 22;
const BAR_WIDTH = 108;
const HP_HEIGHT = 12;
const MANA_HEIGHT = 4;
const HEIGHT = HP_HEIGHT + 1 + MANA_HEIGHT;
const HP_TICK = 100; // 짧은 눈금 간격
const HP_BIG_TICK = 1000; // 굵은 눈금 간격

/** 체력 눈금 [{ at: 0~1, big }]. 짧은 눈금이 2픽셀보다 촘촘해지면 굵은 눈금만 */
export function hpTicks(full, width = BAR_WIDTH) {
  if (!(full > 0)) return [];
  const step = (width * HP_TICK) / full < 2 ? HP_BIG_TICK : HP_TICK;
  const out = [];
  for (let v = step; v < full; v += step) out.push({ at: v / full, big: v % HP_BIG_TICK === 0 });
  return out;
}

/**
 * @param {number} x, y  캐릭터 중심(보간된 화면 위치)
 */
export function drawOverhead(ctx, p, x, y, isMe) {
  const total = LEVEL_WIDTH + BAR_WIDTH;
  const x0 = Math.round(x - total / 2);
  const left = x0 + LEVEL_WIDTH;
  const top = Math.round(y - p.gameplayRadius - 30);

  // 바탕
  ctx.fillStyle = 'rgba(4, 7, 11, 0.92)';
  ctx.fillRect(x0 - 2, top - 2, total + 4, HEIGHT + 4);

  // 레벨
  ctx.fillStyle = '#16212e';
  ctx.fillRect(x0, top, LEVEL_WIDTH - 2, HEIGHT);
  ctx.font = uiFont(13, 800);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = UI[p.team] ?? UI.text;
  ctx.fillText(String(p.level ?? 1), x0 + LEVEL_WIDTH / 2 - 1, top + HEIGHT / 2 + 1);

  // 체력. 보호막은 체력 뒤에 이어 그리고, 합이 최대 체력을 넘으면 막대 전체가 그 합을 나타낸다 (롤과 같음)
  const shield = totalShield(p);
  const full = Math.max(p.maxHp, p.hp + shield);
  const hpWidth = full > 0 ? BAR_WIDTH * Math.max(0, p.hp / full) : 0;
  ctx.fillStyle = vertical(ctx, top, HP_HEIGHT, isMe ? UI.hp : UI.enemyHp);
  ctx.fillRect(left, top, hpWidth, HP_HEIGHT);
  if (shield > 0) {
    ctx.fillStyle = p.shields.every((s) => s.type === 'magic') ? '#b98cff' : '#f2f5fa'; // 마법 피해만 막는 보호막은 보라
    ctx.fillRect(left + hpWidth, top, (BAR_WIDTH * shield) / full, HP_HEIGHT);
  }

  // 체력 눈금: 100마다 짧게, 1000마다 굵게
  ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
  for (const { at, big } of hpTicks(full)) ctx.fillRect(left + Math.round(at * BAR_WIDTH), top, big ? 2 : 1, big ? HP_HEIGHT : HP_HEIGHT * 0.55);

  // 마나
  const manaRatio = p.maxMana > 0 ? Math.min(1, Math.max(0, p.mana / p.maxMana)) : 0;
  ctx.fillStyle = UI.mana[0];
  ctx.fillRect(left, top + HP_HEIGHT + 1, BAR_WIDTH * manaRatio, MANA_HEIGHT);

  // 닉네임 (팀 색)
  ctx.font = uiFont(13, 700);
  outlinedText(ctx, p.name, x, top - 11, UI[p.team] ?? UI.text);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

const TIMER_WIDTH = 60;
const TIMER_HEIGHT = 5;

/**
 * 공격 타이머 바 (캐릭터 아래). 선딜레이: 노란색으로 차오름 / 쿨다운: 회색이 줄어듦.
 * 타이머가 0이면 그리지 않는다.
 */
export function drawAttackTimer(ctx, p, x, y) {
  const left = Math.round(x - TIMER_WIDTH / 2);
  const top = Math.round(y + p.gameplayRadius + 10);

  let color;
  let ratio;
  if (p.attackWindup !== null && p.attackWindupTotal > 0) {
    color = '#ffd84a';
    ratio = 1 - p.attackWindup / p.attackWindupTotal;
  } else if (p.attackTimer > 0 && p.attackTimerTotal > 0) {
    color = '#9a9a9a';
    const cooldownTotal = p.attackTimerTotal - p.attackWindupTotal;
    ratio = cooldownTotal > 0 ? p.attackTimer / cooldownTotal : 0;
  } else {
    return;
  }

  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.fillRect(left - 1, top - 1, TIMER_WIDTH + 2, TIMER_HEIGHT + 2);
  ctx.fillStyle = color;
  ctx.fillRect(left, top, TIMER_WIDTH * Math.min(Math.max(ratio, 0), 1), TIMER_HEIGHT);
}
