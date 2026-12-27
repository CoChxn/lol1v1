// 캐릭터 머리 위 표시: 닉네임, 체력바(보호막 포함), 마나바.
import { totalShield } from '@lol1v1/shared';

const BAR_WIDTH = 80;
const HP_HEIGHT = 9;
const MANA_HEIGHT = 4;
const HP_TICK = 100; // 체력바 눈금 간격

const HP_COLORS = {
  me: '#4cd964',
  blue: '#4a90ff',
  red: '#ff4d4d',
};

/**
 * @param {number} x, y  캐릭터 중심(보간된 화면 위치)
 */
export function drawOverhead(ctx, p, x, y, isMe) {
  const left = Math.round(x - BAR_WIDTH / 2);
  const hpTop = Math.round(y - p.gameplayRadius - 26);
  const manaTop = hpTop + HP_HEIGHT + 1;

  // 바 배경(테두리)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.fillRect(left - 2, hpTop - 2, BAR_WIDTH + 4, HP_HEIGHT + MANA_HEIGHT + 5);

  // 체력
  // 보호막은 체력 뒤에 흰색으로 이어 그린다. 합이 최대 체력을 넘으면 막대 전체가 그 합을 나타낸다 (롤과 같음)
  const shield = totalShield(p);
  const full = Math.max(p.maxHp, p.hp + shield);
  const hpRatio = full > 0 ? p.hp / full : 0;
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(left, hpTop, BAR_WIDTH, HP_HEIGHT);
  ctx.fillStyle = isMe ? HP_COLORS.me : HP_COLORS[p.team];
  ctx.fillRect(left, hpTop, BAR_WIDTH * hpRatio, HP_HEIGHT);
  if (shield > 0) {
    ctx.fillStyle = p.shields.every((s) => s.type === 'magic') ? '#b98cff' : '#f2f5fa'; // 마법 피해만 막는 보호막은 보라
    ctx.fillRect(left + BAR_WIDTH * hpRatio, hpTop, (BAR_WIDTH * shield) / full, HP_HEIGHT);
  }

  // 체력 눈금
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  for (let v = HP_TICK; v < full; v += HP_TICK) {
    const tx = left + Math.round((v / full) * BAR_WIDTH);
    ctx.fillRect(tx, hpTop, 1, HP_HEIGHT);
  }

  // 마나
  const manaRatio = p.maxMana > 0 ? p.mana / p.maxMana : 0;
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(left, manaTop, BAR_WIDTH, MANA_HEIGHT);
  ctx.fillStyle = '#3d7bff';
  ctx.fillRect(left, manaTop, BAR_WIDTH * manaRatio, MANA_HEIGHT);

  // 닉네임
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.strokeText(p.name, x, hpTop - 4);
  ctx.fillStyle = '#fff';
  ctx.fillText(p.name, x, hpTop - 4);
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
