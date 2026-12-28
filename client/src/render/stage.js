// 게임 화면의 크기 (화면 쪽 기능, 게임 판정과 무관).
// 창 크기와 상관없이 모두 같은 범위를 보도록, 게임은 언제나 "세로 900" 화면에 그리고 창에 맞춰 통째로 늘이거나 줄인다 (롤 방식).
// - 가로는 창 비율을 따른다. 16:9면 1600, 21:9면 2150
// - 가로 한계: 4:3(1200) ~ 21:9(2150). 창이 더 납작하면 양옆, 더 길쭉하면 위아래에 여백이 생긴다
//   (웹에서는 창을 납작하게 줄여서 옆을 끝없이 넓힐 수 있으므로)
// - render/와 input.js의 "화면 좌표"는 모두 이 화면 기준이다. 마우스 위치는 toView로 바꿔서 쓴다
// - HTML 화면(상점, ⚙ 버튼, 개발자 패널)은 CSS 변수 --view-scale, --view-x, --view-y로 맞춘다
export const VIEW_HEIGHT = 900;
export const VIEW_WIDTH = { min: 1200, max: 2150 };

/** 창 크기 → { width, height: 게임 화면 크기, scale: 창에 그리는 배율, x, y: 창 안에서의 왼쪽 위 (CSS 픽셀) } */
export function viewLayout(windowWidth, windowHeight) {
  const w = Math.max(windowWidth, 1);
  const h = Math.max(windowHeight, 1);
  const width = Math.min(Math.max((VIEW_HEIGHT * w) / h, VIEW_WIDTH.min), VIEW_WIDTH.max);
  const scale = Math.min(w / width, h / VIEW_HEIGHT);
  return { width, height: VIEW_HEIGHT, scale, x: (w - width * scale) / 2, y: (h - VIEW_HEIGHT * scale) / 2 };
}

/** 창 안의 위치(CSS 픽셀) → 게임 화면 좌표 */
export const windowToView = (layout, x, y) => ({ x: (x - layout.x) / layout.scale, y: (y - layout.y) / layout.scale });

let current = viewLayout(1600, 900);

/** 지금 창의 배치 */
export const getView = () => current;

/** 창 크기가 바뀌면 부른다 (render/renderer.js) */
export function updateView() {
  current = viewLayout(window.innerWidth, window.innerHeight);
  const css = document.documentElement.style;
  css.setProperty('--view-scale', current.scale);
  css.setProperty('--view-x', `${current.x}px`);
  css.setProperty('--view-y', `${current.y}px`);
  return current;
}

/** 마우스 이벤트 → 게임 화면 좌표 */
export const toView = (e) => windowToView(current, e.clientX, e.clientY);
