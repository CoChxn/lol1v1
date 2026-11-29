// 화면 가운데 위 알림 (예: "빨강 포탑 파괴!"). 화면 효과일 뿐, 게임 판정과 무관.
const DURATION = 2.5; // 초

export function createBanner() {
  let current = null;
  return {
    show(text, color = '#fff') {
      current = { text, color, start: performance.now() };
    },
    /** 화면 고정 좌표에서 그린다 */
    draw(ctx, width) {
      if (!current) return;
      const t = (performance.now() - current.start) / 1000;
      if (t > DURATION) {
        current = null;
        return;
      }
      ctx.globalAlpha = t > DURATION - 0.5 ? (DURATION - t) / 0.5 : 1;
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const y = 170; // 위쪽 경기 정보(5-2)·알림 줄 아래
      const w = ctx.measureText(current.text).width + 60;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillRect(width / 2 - w / 2, y - 28, w, 56);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
      ctx.strokeText(current.text, width / 2, y);
      ctx.fillStyle = current.color;
      ctx.fillText(current.text, width / 2, y);
      ctx.globalAlpha = 1;
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    },
  };
}
