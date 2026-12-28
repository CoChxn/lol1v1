// 화면 UI 공통 모양 (UI-1): 색, 글꼴, 판(어두운 남색 바탕 + 금색 테두리). 새 UI는 여기 값을 쓴다.
export const UI = {
  bgTop: '#0e1a26',
  bgBottom: '#070d15',
  edge: '#05080d', // 가장 바깥 검은 선
  gold: '#7d6336', // 테두리
  goldBright: '#c9a860', // 아이콘·초상화 테두리
  text: '#e9e2cf',
  textDim: '#a89a78',
  coin: '#f0c750',
  hp: ['#5fd673', '#218a3c'],
  mana: ['#5fa8f5', '#1f56a8'],
  shield: '#c3ccd8',
  xp: '#9a6bff',
  xpEmpty: '#1c1630',
  slot: '#0b131c', // 빈 칸
  slotEdge: '#2b3440',
  blue: '#6fb0ff',
  red: '#ff6e6a',
  enemyHp: ['#ff7a70', '#b02a2a'], // 적 챔피언 체력
  teamBar: { blue: ['#74b0ff', '#2f6fd8'], red: ['#ff7f78', '#c23636'] }, // 미니언·포탑 체력
};

export const uiFont = (size, weight = 400) => `${weight} ${size}px system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;

/** 위에서 아래로 바뀌는 색 */
export function vertical(ctx, y, h, [top, bottom]) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

/** 판 그리기. radii: 모서리 둥글기 [왼위, 오른위, 오른아래, 왼아래] */
export function drawPanel(ctx, x, y, w, h, radii = 0) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radii);
  ctx.fillStyle = vertical(ctx, y, h, [UI.bgTop, UI.bgBottom]);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = UI.edge;
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = UI.gold;
  ctx.stroke();
}

/** 테두리 글자 (그림 위에서도 읽히게) */
export function outlinedText(ctx, text, x, y, color, width = 3) {
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
