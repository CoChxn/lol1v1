// 전장의 안개 그리기 (화면 쪽 기능): 시야 밖 땅을 어둡게 한다. 판정은 shared/vision.js
// 따로 만든 캔버스를 어둡게 칠한 뒤 시야 원 자리를 지워서(가장자리는 부드럽게) 화면 위에 덮는다.
const FOG_ALPHA = 0.5;

const layers = new Map(); // 이름 → 따로 그리는 캔버스 (화면용·미니맵용)

function layer(name, w, h) {
  let c = layers.get(name);
  if (!c) {
    c = document.createElement('canvas');
    layers.set(name, c);
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

/**
 * 안개 덮기
 * @param {CanvasRenderingContext2D} ctx  그릴 곳 (화면 좌표 기준으로 그린다)
 * @param {string} name  캔버스 이름 (화면·미니맵 따로)
 * @param {{x:number,y:number,w:number,h:number}} rect  덮을 영역 (화면 좌표)
 * @param {{x:number,y:number,r:number}[]} circles  시야 원 (화면 좌표)
 */
export function drawFogLayer(ctx, name, rect, circles, alpha = FOG_ALPHA) {
  const w = Math.max(1, Math.ceil(rect.w));
  const h = Math.max(1, Math.ceil(rect.h));
  const c = layer(name, w, h);
  const g = c.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  g.fillStyle = `rgba(4, 6, 12, ${alpha})`;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-out';
  for (const s of circles) {
    const x = s.x - rect.x;
    const y = s.y - rect.y;
    if (x + s.r < 0 || y + s.r < 0 || x - s.r > w || y - s.r > h) continue;
    const grad = g.createRadialGradient(x, y, s.r * 0.85, x, y, s.r);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, s.r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  ctx.drawImage(c, rect.x, rect.y);
}

/** 화면 전체에 안개 (월드 좌표 시야 원 → 화면 좌표) */
export function drawWorldFog(ctx, camera, width, height, sources) {
  const circles = sources.map((s) => {
    const p = camera.worldToScreen(s.x, s.y);
    return { x: p.x, y: p.y, r: s.r * camera.zoom };
  });
  ctx.save();
  ctx.setTransform(camera.pixelRatio, 0, 0, camera.pixelRatio, 0, 0);
  drawFogLayer(ctx, 'world', { x: 0, y: 0, w: width, h: height }, circles);
  ctx.restore();
}
