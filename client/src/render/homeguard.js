// 민병대 효과 (화면 효과일 뿐, 판정과 무관): 발밑 빛나는 고리와 뒤로 흐르는 빛줄기.
import { lerpPlayerPos } from './players.js';

const COLORS = { blue: '120, 200, 255', red: '255, 150, 120' };

export function drawHomeguard(ctx, prevState, state, alpha) {
  const now = performance.now() / 1000;
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.homeguard || p.dead) continue;
    const { x, y } = lerpPlayerPos(prevState.players[id], p, alpha);
    const rgb = COLORS[p.team];
    const r = p.gameplayRadius;
    ctx.save();
    ctx.translate(x, y);
    // 발밑 빛
    const glow = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 1.6);
    glow.addColorStop(0, `rgba(${rgb}, 0.55)`);
    glow.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.6, 0, Math.PI * 2);
    ctx.fill();
    // 움직이는 중이면 반대쪽으로 흐르는 빛줄기
    const prev = prevState.players[id];
    const dx = prev ? p.x - prev.x : 0;
    const dy = prev ? p.y - prev.y : 0;
    const d = Math.hypot(dx, dy);
    if (d > 0.5 && d < 150) {
      ctx.rotate(Math.atan2(dy, dx));
      ctx.lineCap = 'round';
      ctx.lineWidth = 5;
      [-0.7, -0.25, 0.25, 0.7].forEach((side, i) => {
        const flow = (now * 3 + i * 0.37) % 1;
        const from = -r * (0.9 + flow * 1.2);
        ctx.strokeStyle = `rgba(${rgb}, ${0.85 * (1 - flow)})`;
        ctx.beginPath();
        ctx.moveTo(from, side * r);
        ctx.lineTo(from - r * 0.9, side * r);
        ctx.stroke();
      });
    }
    ctx.restore();
  }
}
