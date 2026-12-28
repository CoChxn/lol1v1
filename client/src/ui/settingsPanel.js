// 설정 창: Esc(또는 미니맵 왼쪽 ⚙ 버튼)로 화면 가운데에 열고 닫는다. 메뉴·게임·결과 화면 어디서든 열린다.
// 탭: 조작(스킬 입력 방식) / 카메라 / 게임(항복·메뉴로 나가기·조작법)
// - 창이 열린 동안 게임은 계속 진행된다 (온라인이라 멈출 수 없음). 게임 키 입력은 막는다 (input.js가 isOpen을 본다)
// - 닫기: Esc, ✕ 버튼, 창 바깥 좌클릭. 창 크기는 탭과 상관없이 고정
// - 창이 열린 동안에도 창 바깥 우클릭(이동·평타 명령)은 게임으로 그대로 간다 (어두운 바탕은 클릭을 통과시킨다)
import { CAST_MODES, CAMERA_MODES, CAMERA_OFFSET_MODES, PAN_SPEED_RANGE } from './settings.js';

const CSS = `
.settings-btn { position: fixed; right: calc(var(--view-x) + 244px * var(--view-scale)); bottom: calc(var(--view-y) + 16px * var(--view-scale)); transform: scale(var(--view-scale)); transform-origin: 100% 100%; z-index: 25; width: 32px; height: 32px; padding: 0; background: #0a1420; color: #c9a860;
  border: 1px solid #7d6336; font: 20px/1 sans-serif; cursor: pointer; }
.settings-btn:hover { background: #1b2a3a; }
.settings-overlay { position: fixed; inset: 0; z-index: 60; background: rgba(0, 0, 0, 0.45); pointer-events: none;
  display: flex; align-items: center; justify-content: center; }
.settings-dialog { pointer-events: auto; width: 460px; height: 600px; max-width: calc(100vw - 32px); max-height: calc(100vh - 40px); overflow-y: auto;
  background: rgb(12, 16, 22); color: #dde; font: 13px sans-serif; border: 1px solid #8a7a50; border-radius: 8px;
  box-sizing: border-box; padding: 14px 18px 16px; }
.settings-dialog .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.settings-dialog .head h2 { margin: 0; font-size: 18px; color: #f0e6c8; }
.settings-dialog .close { background: none; border: none; color: #aab; font-size: 18px; cursor: pointer; padding: 2px 6px; }
.settings-dialog .close:hover { color: #fff; }
.settings-dialog .tabs { display: flex; gap: 4px; border-bottom: 1px solid #344; margin-bottom: 12px; }
.settings-dialog .tabs button { background: none; border: none; border-bottom: 2px solid transparent; color: #99a;
  font: bold 14px sans-serif; padding: 6px 14px; cursor: pointer; }
.settings-dialog .tabs button.on { color: #fd8; border-bottom-color: #fd8; }
.settings-dialog h3 { margin: 0 0 8px; font-size: 14px; color: #fd8; }
.settings-dialog label { display: flex; justify-content: space-between; align-items: center; margin: 6px 0; }
.settings-dialog select { background: #111; color: #fff; border: 1px solid #556; border-radius: 3px; padding: 3px 4px; font: 13px sans-serif; }
.settings-dialog .hint { color: #99a; font-size: 12px; line-height: 1.6; margin-top: 8px; }
.settings-dialog input[type=range] { width: 170px; }
.settings-dialog .action { display: block; width: 100%; margin: 8px 0 0; padding: 10px; font: bold 14px sans-serif;
  color: #fff; background: #2d5a96; border: 1px solid #4a7cc0; border-radius: 6px; cursor: pointer; }
.settings-dialog .action.danger { background: #6a2a2a; border-color: #a04848; }
.settings-dialog .action:disabled { opacity: 0.4; cursor: default; }
.settings-dialog .keys { display: grid; grid-template-columns: 170px 1fr; gap: 3px 10px; margin-top: 6px; color: #ccd; }
.settings-dialog .keys b { color: #f0e6c8; font-weight: bold; }
`;

const TABS = [
  ['control', '조작'],
  ['camera', '카메라'],
  ['game', '게임'],
];
const TAB_KEY = 'lol1v1.settingsTab';

// 조작법 (게임 탭)
const KEY_GUIDE = [
  ['우클릭', '이동 / 적 위면 평타'],
  ['A + 좌클릭', '어택땅'],
  ['S', '정지 (스킬 조준 취소)'],
  ['Q W E R', '스킬 (입력 방식은 조작 탭)'],
  ['Alt + Q W E R', '스킬 레벨 올리기'],
  ['F', '점멸'],
  ['B', '귀환'],
  ['P', '상점 (골드 칸 클릭도 됨)'],
  ['Tab (누르는 동안)', '점수판'],
  ['좌클릭', '대상 정보 (빈 땅이면 닫기)'],
  ['Y', '카메라 고정 / 자유'],
  ['Space · F1', '내 캐릭터로 카메라'],
  ['휠', '확대 / 축소'],
  ['미니맵 좌클릭 / 우클릭', '카메라 이동 / 그 지점으로 이동'],
  ['Esc', '상점 닫기 (열려 있을 때) / 설정 창'],
];

/**
 * @param {object} settings  ui/settings.js
 * @param {object} game  게임 탭 동작 { canSurrender(), onSurrender(), canLeave(), onLeave() }, closeShop(): 열린 상점을 닫았으면 true
 * @returns {{ isOpen: () => boolean, open: () => void, close: () => void, toggle: () => void, onOpen: (fn) => void }}
 */
export function createSettingsPanel(settings, game = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const button = document.createElement('button');
  button.className = 'settings-btn';
  button.textContent = '⚙';
  button.title = '설정 (Esc)';
  button.setAttribute('aria-label', '설정');
  document.body.appendChild(button);

  const overlay = document.createElement('div');
  overlay.className = 'settings-overlay';
  overlay.style.display = 'none';
  const dialog = document.createElement('div');
  dialog.className = 'settings-dialog';
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  // 머리: 제목 + 닫기
  const head = document.createElement('div');
  head.className = 'head';
  const h2 = document.createElement('h2');
  h2.textContent = '설정';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'close';
  closeBtn.textContent = '✕';
  closeBtn.title = '닫기 (Esc)';
  head.append(h2, closeBtn);
  dialog.appendChild(head);

  // 탭
  const tabBar = document.createElement('div');
  tabBar.className = 'tabs';
  dialog.appendChild(tabBar);
  const pages = {};
  const tabButtons = {};
  for (const [id, label] of TABS) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => showTab(id);
    tabBar.appendChild(b);
    tabButtons[id] = b;
    const page = document.createElement('div');
    page.style.display = 'none';
    dialog.appendChild(page);
    pages[id] = page;
  }
  let currentTab = 'control';
  try {
    const saved = localStorage.getItem(TAB_KEY);
    if (pages[saved]) currentTab = saved;
  } catch {
    // 저장소를 못 쓰면 첫 탭
  }
  function showTab(id) {
    currentTab = id;
    for (const t in pages) {
      pages[t].style.display = t === id ? 'block' : 'none';
      tabButtons[t].classList.toggle('on', t === id);
    }
    if (id === 'game') refreshGame();
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {
      // 저장 못 하면 다음에 첫 탭
    }
  }

  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };

  // --- 조작 탭: 스킬 입력 방식 ---
  const control = pages.control;
  control.appendChild(el('h3', '스킬 입력 방식'));
  const KEYS = ['Q', 'W', 'E', 'R'];
  const keySelects = {};
  function makeCastSelect() {
    const select = document.createElement('select');
    for (const mode in CAST_MODES) {
      const option = document.createElement('option');
      option.value = mode;
      option.textContent = CAST_MODES[mode];
      select.appendChild(option);
    }
    return select;
  }
  // 전체: 고르면 모든 키를 한 번에 바꾼다. 키별 방식이 다르면 "(키별로 다름)"
  const allRow = document.createElement('label');
  const allName = el('span', '전체');
  allName.style.fontWeight = 'bold';
  const allSelect = makeCastSelect();
  const mixed = document.createElement('option');
  mixed.value = 'mixed';
  mixed.textContent = '(키별로 다름)';
  mixed.disabled = true;
  allSelect.prepend(mixed);
  allSelect.addEventListener('change', () => {
    for (const key of KEYS) settings.setCastMode(key, allSelect.value);
    refreshCastSelects();
    allSelect.blur();
  });
  allRow.append(allName, allSelect);
  control.appendChild(allRow);
  for (const key of KEYS) {
    const row = document.createElement('label');
    const select = makeCastSelect();
    select.addEventListener('change', () => {
      settings.setCastMode(key, select.value);
      refreshCastSelects();
      select.blur();
    });
    row.append(el('span', key), select);
    control.appendChild(row);
    keySelects[key] = select;
  }
  function refreshCastSelects() {
    const modes = KEYS.map((k) => settings.getCastMode(k));
    for (const key of KEYS) keySelects[key].value = settings.getCastMode(key);
    allSelect.value = modes.every((m) => m === modes[0]) ? modes[0] : 'mixed';
  }
  refreshCastSelects();
  const hint = el('div', '', 'hint');
  hint.innerHTML =
    '일반: 키를 누르면 범위 표시 → 좌클릭으로 시전<br>' +
    '빠른: 키를 누르는 순간 커서 방향으로 시전<br>' +
    '표시기와 함께 빠른: 누르는 동안 범위 표시 → 떼면 시전<br>' +
    '조준 취소: 우클릭, A, S (빠른 시전은 취소 불가)';
  control.appendChild(hint);

  // --- 카메라 탭 ---
  const camera = pages.camera;
  camera.appendChild(el('h3', '카메라'));
  function selectRow(label, options, getValue, onChange) {
    const row = document.createElement('label');
    const select = document.createElement('select');
    for (const value in options) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = options[value];
      select.appendChild(option);
    }
    select.value = getValue();
    select.addEventListener('change', () => {
      onChange(select.value);
      select.blur();
    });
    row.append(el('span', label), select);
    camera.appendChild(row);
    return () => {
      if (document.activeElement !== select) select.value = getValue();
    };
  }
  const refreshMode = selectRow('모드 (Y)', CAMERA_MODES, () => settings.getCamera().mode, (mode) => settings.setCamera({ mode }));
  const refreshOffset = selectRow('고정 위치 방식', CAMERA_OFFSET_MODES, () => settings.getCamera().offsetMode, (offsetMode) => settings.setCamera({ offsetMode }));
  const speedRow = document.createElement('label');
  const speedName = el('span');
  const speed = document.createElement('input');
  speed.type = 'range';
  speed.min = String(PAN_SPEED_RANGE.min);
  speed.max = String(PAN_SPEED_RANGE.max);
  speed.step = '100';
  speed.value = String(settings.getCamera().panSpeed);
  const showSpeed = () => {
    speedName.textContent = `이동 속도 ${speed.value}`;
  };
  showSpeed();
  speed.addEventListener('input', showSpeed);
  speed.addEventListener('change', () => {
    settings.setCamera({ panSpeed: Number(speed.value) });
    speed.blur();
  });
  speedRow.append(speedName, speed);
  camera.appendChild(speedRow);
  const camHint = el('div', '', 'hint');
  camHint.innerHTML =
    '고정: 내 캐릭터를 따라감 / 자유: 마우스를 화면 끝에 대면 이동<br>' +
    'Space·F1: 누르는 동안 내 캐릭터로 / 휠: 확대 (1.0~1.5배)<br>' +
    '진영별 오프셋: 적 쪽을 더 넓게 / 고정 오프셋: 캐릭터를 화면 가운데에';
  camera.appendChild(camHint);
  // Y 키로 모드를 바꾸면 설정 창에도 반영
  settings.onChange(() => {
    refreshMode();
    refreshOffset();
  });

  // --- 게임 탭: 항복, 메뉴로 나가기, 조작법 ---
  const gamePage = pages.game;
  gamePage.appendChild(el('h3', '게임'));
  const surrenderBtn = el('button', '항복', 'action danger');
  surrenderBtn.onclick = () => {
    close();
    game.onSurrender?.();
  };
  const leaveBtn = el('button', '메뉴로 나가기', 'action');
  leaveBtn.onclick = () => {
    close();
    game.onLeave?.();
  };
  gamePage.append(surrenderBtn, leaveBtn);
  const gameNote = el('div', '', 'hint');
  gamePage.appendChild(gameNote);
  function refreshGame() {
    surrenderBtn.disabled = !game.canSurrender?.();
    leaveBtn.disabled = !game.canLeave?.();
    gameNote.textContent = leaveBtn.disabled ? '게임 중이 아니에요.' : '온라인 경기가 끝나기 전에 나가면 패배 처리돼요.';
  }
  const keysTitle = el('h3', '조작법');
  keysTitle.style.marginTop = '16px';
  gamePage.appendChild(keysTitle);
  const keys = el('div', '', 'keys');
  for (const [k, desc] of KEY_GUIDE) keys.append(el('b', k), el('span', desc));
  gamePage.appendChild(keys);

  // --- 열고 닫기 ---
  const openListeners = [];
  function isOpen() {
    return overlay.style.display !== 'none';
  }
  function open() {
    if (isOpen()) return;
    overlay.style.display = 'flex';
    refreshCastSelects();
    showTab(currentTab);
    for (const fn of openListeners) fn();
  }
  function close() {
    overlay.style.display = 'none';
  }
  function toggle() {
    if (isOpen()) close();
    else open();
  }
  closeBtn.onclick = close;
  // 창 바깥 좌클릭: 닫기만 하고 게임으로는 보내지 않는다. 우클릭은 그대로 게임으로 (이동 명령)
  window.addEventListener(
    'mousedown',
    (e) => {
      if (!isOpen() || e.button !== 0 || dialog.contains(e.target) || e.target === button) return;
      e.stopPropagation();
      e.preventDefault();
      close();
    },
    true,
  );
  button.addEventListener('click', () => {
    toggle();
    button.blur();
  });
  // Esc: 설정 창이 닫혀 있고 상점이 열려 있으면 상점 닫기, 아니면 설정 창 열기/닫기 (메뉴·게임·결과 화면 어디서든)
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.repeat) return;
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (!isOpen() && game.closeShop?.()) return;
    toggle();
  });

  return { isOpen, open, close, toggle, onOpen: (fn) => openListeners.push(fn) };
}
