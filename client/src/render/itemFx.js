// 아이템 효과 표시 (이벤트 itemFx, 화면 효과일 뿐 판정과 무관): 퍼지는 원 / 두 점 사이 번개 / 부채꼴. 잠깐 보였다가 사라진다
const DURATION = 0.35; // 초
const COLORS = { magic: '120, 190, 255', physical: '255, 170, 90', heal: '110, 230, 140', gold: '255, 215, 90' };

export function createItemFx() {
  let items = [];
  return {
    add(ev) {
      items.push({ ...ev, start: performance.now() });
    },
    draw(ctx) {
      const now = performance.now();
      items = items.filter((it) => (now - it.start) / 1000 < DURATION);
      for (const it of items) {
        const t = (now - it.start) / 1000 / DURATION;
        const rgb = COLORS[it.color] ?? COLORS.magic;
        ctx.strokeStyle = `rgba(${rgb}, ${0.9 * (1 - t)})`;
        ctx.fillStyle = `rgba(${rgb}, ${0.25 * (1 - t)})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        if (it.shape === 'arc') {
          // 지그재그 번개
          const dx = it.tx - it.x;
          const dy = it.ty - it.y;
          const len = Math.hypot(dx, dy) || 1;
          ctx.moveTo(it.x, it.y);
          for (let i = 1; i < 5; i++) {
            const side = (i % 2 ? 14 : -14) / len;
            ctx.lineTo(it.x + (dx * i) / 5 - dy * side, it.y + (dy * i) / 5 + dx * side);
          }
          ctx.lineTo(it.tx, it.ty);
          ctx.stroke();
          continue;
        }
        const r = it.radius * (0.5 + 0.5 * Math.min(1, t * 2));
        if (it.shape === 'cone') {
          const a = Math.atan2(it.dirY, it.dirX);
          const half = ((it.angle / 2) * Math.PI) / 180;
          ctx.moveTo(it.x, it.y);
          ctx.arc(it.x, it.y, r, a - half, a + half);
          ctx.closePath();
        } else ctx.arc(it.x, it.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    },
  };
}
