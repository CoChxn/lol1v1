// 귀환 그리기 (3-6, 화면 효과일 뿐 판정과 무관. 판정은 shared/recall.js)
// - 귀환 중인 챔피언: 발밑에 팀 색 원이 돌며 빛나고, 위로 빛기둥이 점점 밝아진다
// - 몸 아래: 귀환 게이지 (롤처럼 준비 동작 동안 끝까지 차오르고, 그 뒤 귀환 시간을 세며 줄어든다)
// - 도착(recallDone): 시작 지점에 짧게 퍼지는 빛
import { RECALL } from '@lol1v1/shared';
import { lerpPlayerPos } from './players.js';

const COLORS = { blue: '90, 160, 255', red: '255, 110, 110' };
const ARRIVE_DURATION = 0.6; // 초

function progressOf(p) {
  const r = p.recall;
  if (!r || !(r.total > 0)) return 0;
  return Math.min(Math.max(1 - r.remaining / r.total, 0), 1);
}

/** 게이지 길이 (0~1): 준비 동작 중에는 0 → 1로 차오르고, 귀환 시간 동안 1 → 0으로 줄어든다 */
function gaugeOf(p) {
  const r = p.recall;
  if (!r) return 0;
  if (r.windup > 0) {
    const w = RECALL.windupTime;
    return w > 0 ? Math.min(Math.max(1 - r.windup / w, 0), 1) : 1;
  }
  return r.total > 0 ? Math.min(Math.max(r.remaining / r.total, 0), 1) : 0;
}

/** 귀환 중인 챔피언 발밑 효과 (몸보다 먼저 그린다) */
export function drawRecallEffects(ctx, prevState, state, alpha) {
  const now = performance.now() / 1000;
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.recall || p.dead) continue;
    const { x, y } = lerpPlayerPos(prevState.players[id], p, alpha);
    const c = COLORS[p.team] ?? COLORS.blue;
    const t = progressOf(p);
    const r = p.gameplayRadius + 30;
    // 바닥 빛
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r + 20);
    glow.addColorStop(0, `rgba(${c}, ${0.15 + 0.35 * t})`);
    glow.addColorStop(1, `rgba(${c}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r + 20, 0, Math.PI * 2);
    ctx.fill();
    // 도는 원 (점선 두 겹)
    ctx.save();
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(${c}, 0.9)`;
    ctx.setLineDash([14, 10]);
    ctx.lineDashOffset = -now * 40;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineDashOffset = now * 60;
    ctx.beginPath();
    ctx.arc(x, y, r - 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/** 몸 아래 귀환 진행 막대 (맨 앞에 그린다) */
export function drawRecallBars(ctx, prevState, state, alpha, upright) {
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.recall || p.dead) continue;
    const { x, y } = lerpPlayerPos(prevState.players[id], p, alpha);
    const c = COLORS[p.team] ?? COLORS.blue;
    upright(x, y, (ux, uy) => {
      const w = 90;
      const h = 8;
      const bx = ux - w / 2;
      const by = uy + p.gameplayRadius + 16;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(bx - 2, by - 2, w + 4, h + 4);
      ctx.fillStyle = `rgb(${c})`;
      ctx.fillRect(bx, by, w * gaugeOf(p), h);
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
      // 준비 동작(선딜레이) 중에는 막대가 비어 있고 "귀환 준비"
      const label = p.recall.windup > 0 ? '귀환 준비' : `귀환 ${Math.max(p.recall.remaining, 0).toFixed(1)}`;
      ctx.strokeText(label, ux, by + h + 14);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, ux, by + h + 14);
      ctx.textAlign = 'start';
    });
  }
}

/** 도착 효과: 시작 지점에 짧게 퍼지는 빛 */
export function createRecallArrivals() {
  let items = [];
  return {
    add(ev, team) {
      items.push({ x: ev.x, y: ev.y, c: COLORS[team] ?? COLORS.blue, start: performance.now() });
    },
    draw(ctx) {
      const now = performance.now();
      items = items.filter((it) => (now - it.start) / 1000 < ARRIVE_DURATION);
      for (const it of items) {
        const t = (now - it.start) / 1000 / ARRIVE_DURATION;
        const r = 40 + 120 * t;
        const glow = ctx.createRadialGradient(it.x, it.y, 0, it.x, it.y, r);
        glow.addColorStop(0, `rgba(255, 255, 255, ${0.8 * (1 - t)})`);
        glow.addColorStop(0.5, `rgba(${it.c}, ${0.6 * (1 - t)})`);
        glow.addColorStop(1, `rgba(${it.c}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(it.x, it.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}
