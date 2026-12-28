// 미니언 그리기: 팀 색 원 + 작은 체력바. 근접 = 원, 원거리 = 가운데 점, 대포 = 네모. 유체화 중이면 반투명.
// 이전 틱 위치와 보간해서 부드럽게 그린다.
import { lerpPlayerPos } from './players.js';
import { drawCCBar } from './ccBar.js';
import { UI, vertical } from './theme.js';

const COLORS = {
  blue: { body: '#3f7fe8', edge: '#bcd4ff' },
  red: { body: '#e04848', edge: '#ffc4c4' },
};
const BAR_WIDTH = 56;
const BAR_HEIGHT = 6;

const NO_ROTATION = (wx, wy, fn) => fn(wx, wy);

export function drawMinions(ctx, prevState, state, alpha) {
  const prev = prevState.minions ?? {};
  for (const m of Object.values(state.minions ?? {})) {
    const { x, y } = lerpPlayerPos(prev[m.id], m, alpha);
    const c = COLORS[m.team];
    const r = m.gameplayRadius;
    ctx.globalAlpha = m.ghosted ? 0.45 : 1; // 유체화 중(첫 웨이브)이면 반투명
    ctx.fillStyle = c.body;
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (m.minionType === 'cannon') ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
    else ctx.arc(x, y, m.minionType === 'caster' ? r * 0.8 : r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (m.minionType === 'caster') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
  }
}

/** 미니언 체력바. 다른 어떤 것에도 가려지지 않도록 렌더러가 맨 마지막에 그린다 */
export function drawMinionBars(ctx, prevState, state, alpha, upright = NO_ROTATION) {
  const prev = prevState.minions ?? {};
  for (const m of Object.values(state.minions ?? {})) {
    const { x, y } = lerpPlayerPos(prev[m.id], m, alpha);
    upright(x, y, (ux, uy) => {
      const left = Math.round(ux - BAR_WIDTH / 2);
      const top = Math.round(uy - m.gameplayRadius - 14);
      ctx.fillStyle = 'rgba(4, 7, 11, 0.92)';
      ctx.fillRect(left - 1, top - 1, BAR_WIDTH + 2, BAR_HEIGHT + 2);
      ctx.fillStyle = vertical(ctx, top, BAR_HEIGHT, UI.teamBar[m.team]);
      ctx.fillRect(left, top, BAR_WIDTH * Math.max(0, m.hp / m.maxHp), BAR_HEIGHT);
      drawCCBar(ctx, m.cc, ux, top - 5, BAR_WIDTH);
    });
  }
}

/** [개발자 모드] 미니언 판정·이동 충돌 반경, 공격 대상 선 */
export function drawMinionDebug(ctx, prevState, state, alpha) {
  const prev = prevState.minions ?? {};
  for (const m of Object.values(state.minions ?? {})) {
    const { x, y } = lerpPlayerPos(prev[m.id], m, alpha);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.beginPath();
    ctx.arc(x, y, m.gameplayRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = 'rgba(90, 220, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(x, y, m.pathingRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const t = m.attackTargetId && (state.players[m.attackTargetId] ?? state.minions[m.attackTargetId] ?? state.turrets?.[m.attackTargetId]);
    if (t) {
      ctx.strokeStyle = m.team === 'blue' ? 'rgba(120, 180, 255, 0.45)' : 'rgba(255, 130, 130, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
    }
  }
}
