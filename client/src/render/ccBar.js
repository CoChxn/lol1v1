// 군중 제어 표시: 머리 위 글자 + 남은 시간 바. 챔피언·미니언이 같이 쓴다.

const STYLES = {
  knockback: ['밀려남', '#ffb03c'],
  stun: ['기절', '#ffe04a'],
  root: ['속박', '#8fe36a'],
};
const ORDER = ['knockback', 'stun', 'root']; // 여러 개면 앞의 것 하나만 보인다

/** bottom: 바의 아래쪽 높이 */
export function drawCCBar(ctx, cc, x, bottom, width = 80) {
  if (!cc?.length) return;
  const c = ORDER.map((k) => cc.find((e) => e.kind === k)).find(Boolean);
  if (!c) return;
  const [label, color] = STYLES[c.kind];
  const left = Math.round(x - width / 2);
  const top = Math.round(bottom - 5);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.fillRect(left - 1, top - 1, width + 2, 7);
  ctx.fillStyle = color;
  ctx.fillRect(left, top, width * Math.min(Math.max(c.remaining / c.total, 0), 1), 5);
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.strokeText(label, x, top - 5);
  ctx.fillText(label, x, top - 5);
  ctx.textAlign = 'start';
}
