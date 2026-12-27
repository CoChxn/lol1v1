// 화면 가운데 위 큰 알림 (예: "적을 처치했습니다!"). 화면 효과일 뿐, 게임 판정과 무관.
import { UI, uiFont, outlinedText } from './theme.js';

const DURATION = 2.5; // 초
const Y = 150;

export function createBanner() {
  let current = null;
  return {
    show(text, color = UI.text) {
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
      ctx.globalAlpha = Math.max(0, Math.min(1, t / 0.12, (DURATION - t) / 0.5));
      ctx.font = uiFont(28, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(current.text).width + 160;
      const x = width / 2 - w / 2;
      // 양끝으로 흐려지는 띠와 금색 선
      const fade = (color, clear) => {
        const g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0, clear);
        g.addColorStop(0.25, color);
        g.addColorStop(0.75, color);
        g.addColorStop(1, clear);
        return g;
      };
      ctx.fillStyle = fade('rgba(7, 13, 21, 0.85)', 'rgba(7, 13, 21, 0)');
      ctx.fillRect(x, Y - 26, w, 52);
      ctx.fillStyle = fade('rgba(201, 168, 96, 1)', 'rgba(201, 168, 96, 0)');
      ctx.fillRect(x, Y - 27, w, 1.5);
      ctx.fillRect(x, Y + 25.5, w, 1.5);
      outlinedText(ctx, current.text, width / 2, Y + 1, current.color, 4);
      ctx.globalAlpha = 1;
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    },
  };
}
