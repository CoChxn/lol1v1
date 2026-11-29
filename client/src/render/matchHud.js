// 화면 위쪽 경기 정보 (5-2): 게임 시간, 킬 스코어(파랑 닉네임 K : K 빨강 닉네임), 승리 조건 진행.
// 롤 1대1이면 양쪽 CS n/100을 함께 보여 준다. 판정은 shared/match.js
import { MATCH, matchRuleText } from '@lol1v1/shared';

const COLORS = { blue: '#6fa8ff', red: '#ff7a7a' };

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** @param {object} state  그릴 상태 (온라인이면 가장 최근 상태) */
export function drawMatchHud(ctx, width, state) {
  // 전장의 안개: 안 보이는 상대도 공개 값(roster)으로 이름·킬·CS를 보여 준다
  const players = Object.values(state.roster ?? state.players ?? {});
  const blue = players.find((p) => p.team === 'blue');
  const red = players.find((p) => p.team === 'red');
  const rule = state.match?.rule ?? 'free';
  const classic = rule === 'classic';

  const w = 420;
  const h = classic ? 64 : 46;
  const x = Math.round(width / 2 - w / 2);
  const y = 8;
  ctx.fillStyle = 'rgba(12, 16, 24, 0.82)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(138, 122, 80, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  ctx.textBaseline = 'middle';
  const row1 = y + 22;
  // 가운데: 킬 스코어
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.blue;
  ctx.fillText(String(blue?.kills ?? 0), width / 2 - 12, row1);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#aab';
  ctx.fillText(':', width / 2, row1 - 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.red;
  ctx.fillText(String(red?.kills ?? 0), width / 2 + 12, row1);
  // 양옆: 닉네임
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.blue;
  ctx.fillText(blue?.name ?? '', width / 2 - 40, row1);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.red;
  ctx.fillText(red?.name ?? '', width / 2 + 40, row1);
  // 왼쪽 끝: 게임 시간, 오른쪽 끝: 승리 조건 이름
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#dde';
  ctx.textAlign = 'left';
  ctx.fillText(formatTime(state.time ?? 0), x + 10, row1);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#99a';
  ctx.fillText(matchRuleText(rule), x + w - 10, row1);

  // 롤 1대1: 양쪽 CS 진행
  if (classic) {
    const row2 = y + 48;
    ctx.font = '12px sans-serif';
    for (const [p, side] of [[blue, -1], [red, 1]]) {
      if (!p) continue;
      const cs = Math.min(p.cs ?? 0, MATCH.csTarget);
      const barW = 120;
      const bx = side < 0 ? width / 2 - 20 - barW : width / 2 + 20;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillRect(bx, row2 - 4, barW, 8);
      ctx.fillStyle = COLORS[p.team];
      const fill = barW * (cs / MATCH.csTarget);
      ctx.fillRect(side < 0 ? bx + barW - fill : bx, row2 - 4, fill, 8);
      ctx.fillStyle = '#ccd';
      ctx.textAlign = side < 0 ? 'right' : 'left';
      ctx.fillText(`CS ${p.cs ?? 0}/${MATCH.csTarget}`, side < 0 ? bx - 6 : bx + barW + 6, row2);
    }
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}
