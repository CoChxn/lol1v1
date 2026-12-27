// 처치 알림 (UI-2): 오른쪽 위에 "초상화 이름 ⚔ 이름 초상화"로 잠깐 쌓인다. 화면 효과일 뿐, 게임 판정과 무관.
import { drawGlyph, drawPortrait } from './icons.js';
import { UI, uiFont } from './theme.js';

const DURATION = 6; // 초
const FADE = 0.5;
const MAX = 4; // 한 번에 보이는 줄 수
const H = 38;
const GAP = 6;
const PIC = 30;
const NAME_MAX = 175; // 이름이 이보다 길면 … (닉네임 최대 12자는 다 들어간다)

const other = (team) => (team === 'blue' ? 'red' : 'blue');
const teamName = (team) => (team === 'blue' ? '파랑 팀' : '빨강 팀');

/**
 * 이벤트 → 알림 한 줄 (처치·포탑 파괴가 아니면 null)
 * @param {object} state  이름을 찾을 상태 (안 보이는 챔피언은 roster에서)
 * @returns {{ left: object|null, right: object }|null} left가 null이면 챔피언이 아닌 것(포탑·미니언 등)에 죽음
 */
export function feedEntry(ev, state) {
  if (ev.type === 'championKill') {
    const champion = (id) => {
      const p = state.players?.[id] ?? state.roster?.[id];
      return p ? { kind: 'champion', team: p.team, name: p.name ?? '' } : null;
    };
    const right = champion(ev.victimId);
    return right && { left: ev.killerId ? champion(ev.killerId) : null, right };
  }
  if (ev.type === 'turretDestroyed') {
    const team = state.turrets?.[ev.turretId]?.team;
    if (!team) return null;
    return { left: { kind: 'team', team: other(team), name: teamName(other(team)) }, right: { kind: 'turret', team, name: '포탑' } };
  }
  return null;
}

export function createKillFeed() {
  let list = [];
  return {
    add(ev, state) {
      const entry = feedEntry(ev, state);
      if (entry) list = [...list, { ...entry, start: performance.now() }].slice(-MAX);
    },
    /** 새 게임이 시작될 때 */
    clear() {
      list = [];
    },
    /** 화면 고정 좌표: right가 오른쪽 끝, y부터 아래로 쌓는다 */
    draw(ctx, right, y) {
      const now = performance.now();
      list = list.filter((e) => now - e.start < DURATION * 1000);
      for (const e of list) {
        const t = (now - e.start) / 1000;
        ctx.globalAlpha = Math.min(1, t / 0.15, (DURATION - t) / FADE);
        drawEntry(ctx, right, y, e);
        y += H + GAP;
      }
      ctx.globalAlpha = 1;
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    },
  };
}

function fit(ctx, text) {
  if (ctx.measureText(text).width <= NAME_MAX) return text;
  const chars = [...text];
  while (chars.length && ctx.measureText(`${chars.join('')}…`).width > NAME_MAX) chars.pop();
  return `${chars.join('')}…`;
}

function drawEntry(ctx, right, y, { left, right: victim }) {
  ctx.font = uiFont(14, 700);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const pic = (side) => (side && side.kind !== 'team' ? PIC + 8 : 4);
  const leftName = left ? fit(ctx, left.name) : '처형';
  const rightName = fit(ctx, victim.name);
  const wl = ctx.measureText(leftName).width;
  const wr = ctx.measureText(rightName).width;
  const w = Math.ceil(4 + pic(left) + wl + 36 + wr + pic(victim) + 4);
  const x = Math.round(right - w);
  const mid = y + H / 2;

  // 바탕: 왼쪽은 처치한 팀 색, 오른쪽은 당한 팀 색
  const tint = { blue: 'rgba(28, 58, 98, 0.95)', red: 'rgba(98, 30, 36, 0.95)' };
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, left ? tint[left.team] : 'rgba(30, 34, 40, 0.95)');
  g.addColorStop(0.5, 'rgba(8, 13, 20, 0.95)');
  g.addColorStop(1, tint[victim.team]);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, H);
  ctx.strokeStyle = UI.gold;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, H - 1);

  const drawPic = (side, px) => {
    if (side.kind === 'champion') drawPortrait(ctx, side.team, px, y + 4, PIC);
    else drawGlyph(ctx, 'tower', px + 3, y + 7, PIC - 6, UI[side.team]);
    ctx.strokeStyle = UI.goldBright;
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, y + 4.5, PIC - 1, PIC - 1);
  };
  let cx = x + 4;
  if (left && left.kind !== 'team') drawPic(left, cx);
  cx += pic(left);
  ctx.fillStyle = left ? UI[left.team] : UI.textDim;
  ctx.fillText(leftName, cx, mid + 1);
  cx += wl;
  drawGlyph(ctx, 'sword', cx + 10, mid - 8, 16, UI.goldBright);
  cx += 36;
  ctx.fillStyle = UI[victim.team];
  ctx.fillText(rightName, cx, mid + 1);
  if (victim.kind !== 'team') drawPic(victim, x + w - 4 - PIC);
}
