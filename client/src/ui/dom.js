// HTML 화면(상점, 메뉴 등)이 같이 쓰는 작은 도구

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text; // 사용자가 입력한 글자도 HTML로 해석되지 않는다
  return e;
}

/** 값이 바뀔 때만 글자를 바꾼다 */
export function setText(e, text) {
  if (e.textContent !== text) e.textContent = text;
}

/** size 크기의 그림판. 고해상도 화면에서도 또렷하게 두 배로 그린다 */
export function canvasOf(size, paint) {
  const c = el('canvas');
  c.width = c.height = size * 2;
  c.style.width = c.style.height = `${size}px`;
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);
  paint(ctx);
  return c;
}
