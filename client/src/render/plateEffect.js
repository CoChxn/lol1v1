// 포탑 방패가 깨지는 효과 (화면 효과일 뿐, 판정과 무관): 퍼지는 고리와 튀는 조각.

const DURATION = 0.6; // 초
const SHARDS = 10;

export function createPlateEffects() {
  let items = [];
  return {
    add(ev) {
      items.push({ x: ev.x, y: ev.y, start: performance.now() });
    },
    draw(ctx) {
      const now = performance.now();
      items = items.filter((it) => (now - it.start) / 1000 < DURATION);
      for (const it of items) {
        const t = (now - it.start) / 1000 / DURATION;
        const r = 95 + 110 * t;
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.strokeStyle = '#ffe9a0';
        ctx.lineWidth = 10 * (1 - t) + 1;
        ctx.beginPath();
        ctx.arc(it.x, it.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffd84a';
        for (let i = 0; i < SHARDS; i++) {
          ctx.save();
          const a = (i / SHARDS) * Math.PI * 2 + 0.3;
          ctx.translate(it.x + Math.cos(a) * (r + 15), it.y + Math.sin(a) * (r + 15));
          ctx.rotate(a + t * 5);
          ctx.fillRect(-9, -5, 18, 10);
          ctx.restore();
        }
        ctx.restore();
      }
    },
  };
}
