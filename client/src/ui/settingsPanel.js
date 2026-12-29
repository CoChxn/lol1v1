// 설정 창: Esc(또는 미니맵 왼쪽 ⚙ 버튼)로 화면 가운데에 열고 닫는다. 메뉴·게임·결과 화면 어디서든 열린다.
// 탭: 조작(스킬 입력 방식) / 카메라 / 게임(항복·메뉴로 나가기·조작법)
// - 창이 열린 동안 게임은 계속 진행된다 (온라인이라 멈출 수 없음). 게임 키 입력은 막는다 (input.js가 isOpen을 본다)
// - 닫기: Esc, ✕ 버튼, 창 바깥 좌클릭. 창 크기는 탭과 상관없이 고정
// - 창이 열린 동안에도 창 바깥 우클릭(이동·평타 명령)은 게임으로 그대로 간다 (어두운 바탕은 클릭을 통과시킨다)
import { CAST_MODES, CAMERA_MODES, CAMERA_OFFSET_MODES, PAN_SPEED_RANGE } from './settings.js';
import { el, canvasOf } from './dom.js';
import { drawIcon, skillIcon } from '../render/icons.js';
import { UI, uiFont } from '../render/theme.js';

const CSS = `
.settings-btn { position: fixed; right: calc(var(--view-x) + 244px * var(--view-scale)); bottom: calc(var(--view-y) + 16px * var(--view-scale)); transform: scale(var(--view-scale)); transform-origin: 100% 100%; z-index: 25; width: 32px; height: 32px; padding: 0; background: #0a1420; color: #c9a860;
  border: 1px solid #7d6336; font: 20px/1 sans-serif; cursor: pointer; }
.settings-btn:hover { background: #1b2a3a; }
.settings-overlay { position: fixed; inset: 0; z-index: 60; background: rgba(0, 0, 0, 0.45); pointer-events: none;
  display: flex; align-items: center; justify-content: center; }
.settings-dialog { pointer-events: auto; width: 680px; height: 560px; max-width: calc(100vw - 24px); max-height: calc(100vh - 24px); display: flex; flex-direction: column; box-sizing: border-box;
  font: ${uiFont(13.5)}; color: ${UI.text}; background: linear-gradient(${UI.bgTop}, ${UI.bgBottom}); border: 2px solid ${UI.gold}; outline: 1px solid ${UI.edge}; border-radius: 3px; user-select: none; -webkit-user-select: none; }
.settings-dialog * { box-sizing: border-box; }
.settings-dialog canvas { display: block; }
.settings-dialog button { font: ${uiFont(13.5, 600)}; color: ${UI.textDim}; background: none; border: none; border-radius: 0; margin: 0; cursor: pointer; }
.settings-dialog .head { flex: none; height: 52px; display: flex; justify-content: space-between; align-items: center; padding: 0 14px 0 20px; border-bottom: 1px solid ${UI.gold}; }
.settings-dialog .head h2 { margin: 0; font: ${uiFont(17, 700)}; color: #f0e6d2; }
.settings-dialog .close { padding: 6px; font-size: 17px; color: ${UI.goldBright}; }
.settings-dialog .close:hover { color: #fff; }
.settings-dialog .cols { flex: 1; min-height: 0; display: flex; }
.settings-dialog .tabs { flex: none; width: 120px; padding: 12px 0; border-right: 1px solid #3a3222; }
.settings-dialog .tabs button { display: block; width: 100%; padding: 11px 20px; text-align: left; border-left: 3px solid transparent; }
.settings-dialog .tabs button:hover { color: #fff; }
.settings-dialog .tabs button.on { color: #f0e6d2; background: #3a2f18; border-left-color: ${UI.goldBright}; }
.settings-dialog .page { flex: 1; min-width: 0; padding: 16px 24px; overflow-y: auto; }
.settings-dialog h3 { margin: 0 0 10px; padding-bottom: 8px; font: ${uiFont(14, 700)}; color: ${UI.goldBright}; border-bottom: 1px solid #2f2a1e; }
.settings-dialog .line { display: flex; align-items: center; gap: 12px; min-height: 42px; }
.settings-dialog .line .name { flex: 1; }
.settings-dialog .line .pic { border: 1px solid #6b5630; }
.settings-dialog .line .value { width: 40px; text-align: right; color: ${UI.goldBright}; }
.settings-dialog .choice { display: flex; border: 1px solid ${UI.gold}; }
.settings-dialog .choice button { padding: 7px 12px; font: ${uiFont(12.5)}; white-space: nowrap; }
.settings-dialog .choice button + button { border-left: 1px solid #3a3222; }
.settings-dialog .choice button:hover { color: #fff; }
.settings-dialog .choice button.on { font-weight: 600; color: #e8fbff; background: linear-gradient(#1f6f86, #0d3a4c); }
.settings-dialog .hint { margin-top: 12px; padding-top: 10px; font-size: 12px; line-height: 1.75; color: #8a8068; border-top: 1px solid #2f2a1e; }
.settings-dialog input[type=range] { width: 210px; height: 18px; margin: 0; background: none; -webkit-appearance: none; appearance: none; cursor: pointer; }
.settings-dialog input[type=range]::-webkit-slider-runnable-track { height: 4px; background: linear-gradient(90deg, ${UI.goldBright} var(--at), #2b3440 var(--at)); }
.settings-dialog input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 18px; margin-top: -7px; background: linear-gradient(#f0d890, #a07c3c); border: 1px solid #05080d; }
.settings-dialog input[type=range]::-moz-range-track { height: 4px; background: linear-gradient(90deg, ${UI.goldBright} var(--at), #2b3440 var(--at)); }
.settings-dialog input[type=range]::-moz-range-thumb { width: 10px; height: 16px; background: linear-gradient(#f0d890, #a07c3c); border: 1px solid #05080d; border-radius: 0; }
.settings-dialog .actions { display: flex; gap: 12px; }
.settings-dialog .action { flex: 1; padding: 10px; color: #d8c9a0; background: #121e2b; border: 1px solid ${UI.gold}; }
.settings-dialog .action:hover:enabled { color: #fff; border-color: ${UI.goldBright}; }
.settings-dialog .action.danger { color: #ffd0cc; background: #4a1a1e; border-color: #a04848; }
.settings-dialog .action.danger:hover:enabled { background: #642429; border-color: #d06a6a; }
.settings-dialog .action:disabled { opacity: 0.4; cursor: default; }
.settings-dialog .note { margin: 9px 0 14px; font-size: 12px; color: #8a8068; }
.settings-dialog .keys { display: grid; grid-template-columns: 176px 1fr; gap: 4px 10px; font-size: 12.5px; color: ${UI.textDim}; }
.settings-dialog .keys b { font-weight: 600; color: ${UI.text}; }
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
  ['Esc', '뒤로 · 상점 닫기 / 설정 창'],
];

/**
 * @param {object} settings  ui/settings.js
 * @param {object} game  게임 탭 동작 { canSurrender(), onSurrender(), canLeave(), onLeave() }, closeShop(): 열린 상점을 닫았으면 true, back(): 전 화면으로 갔으면 true, championId(): 스킬 그림에 쓸 내 챔피언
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
  const head = el('div', 'head');
  const closeBtn = el('button', 'close', '✕');
  closeBtn.title = '닫기 (Esc)';
  head.append(el('h2', '', '설정'), closeBtn);

  // 왼쪽: 탭, 오른쪽: 내용
  const tabBar = el('div', 'tabs');
  const cols = el('div', 'cols');
  cols.append(tabBar);
  dialog.append(head, cols);
  const pages = {};
  const tabButtons = {};
  for (const [id, label] of TABS) {
    const b = el('button', '', label);
    b.onclick = () => showTab(id);
    tabBar.append(b);
    tabButtons[id] = b;
    pages[id] = el('div', 'page');
    cols.append(pages[id]);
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

  /** 한 줄: 이름(왼쪽)과 조작 칸(오른쪽) */
  function line(page, name, ...controls) {
    const row = el('div', 'line');
    row.append(...(name instanceof Array ? name : [el('span', 'name', name)]), ...controls);
    page.append(row);
    return row;
  }
  /** 여러 값 중 하나를 고르는 버튼 묶음. set(null)이면 아무것도 켜지지 않는다 */
  function choice(options, onPick) {
    const node = el('div', 'choice');
    const list = Object.entries(options).map(([value, label]) => {
      const b = el('button', '', label);
      b.onclick = () => {
        onPick(value);
        b.blur(); // 게임 키(Space 등)가 버튼을 누르지 않게
      };
      return [value, b];
    });
    node.append(...list.map(([, b]) => b));
    return {
      node,
      set(now) {
        for (const [value, b] of list) b.classList.toggle('on', value === now);
      },
    };
  }
  const hint = (page, ...lines) => {
    const node = el('div', 'hint');
    node.append(...lines.map((t) => el('div', '', t)));
    page.append(node);
  };

  // --- 조작 탭: 스킬 입력 방식 ---
  const KEYS = ['Q', 'W', 'E', 'R'];
  pages.control.append(el('h3', '', '스킬 입력 방식'));
  // 전체: 고르면 모든 키를 한 번에 바꾼다. 키별 방식이 다르면 아무것도 켜지지 않는다
  const castAll = choice(CAST_MODES, (mode) => {
    for (const key of KEYS) settings.setCastMode(key, mode);
    refreshCast();
  });
  line(pages.control, [el('b', 'name', '전체')], castAll.node);
  const castKeys = {};
  const skillPics = {};
  for (const key of KEYS) {
    castKeys[key] = choice(CAST_MODES, (mode) => {
      settings.setCastMode(key, mode);
      refreshCast();
    });
    skillPics[key] = el('div', 'pic');
    line(pages.control, [skillPics[key], el('span', 'name', key)], castKeys[key].node);
  }
  function refreshCast() {
    const modes = KEYS.map((k) => settings.getCastMode(k));
    KEYS.forEach((key, i) => castKeys[key].set(modes[i]));
    castAll.set(modes.every((m) => m === modes[0]) ? modes[0] : null);
  }
  function refreshSkillPics() {
    for (const key of KEYS) skillPics[key].replaceChildren(canvasOf(28, (ctx) => drawIcon(ctx, skillIcon(game.championId?.(), key), 0, 0, 28)));
  }
  refreshCast();
  hint(
    pages.control,
    '일반: 키를 누르면 범위 표시 → 좌클릭으로 시전',
    '빠른: 키를 누르는 순간 커서 방향으로 시전',
    '표시기와 함께 빠른: 누르는 동안 범위 표시 → 떼면 시전',
    '조준 취소: 우클릭, A, S (빠른 시전은 취소 불가)',
  );

  // --- 카메라 탭 ---
  pages.camera.append(el('h3', '', '카메라'));
  const camMode = choice(CAMERA_MODES, (mode) => settings.setCamera({ mode }));
  const camOffset = choice(CAMERA_OFFSET_MODES, (offsetMode) => settings.setCamera({ offsetMode }));
  line(pages.camera, '모드 (Y)', camMode.node);
  line(pages.camera, '고정 위치 방식', camOffset.node);
  const speed = el('input');
  speed.type = 'range';
  speed.min = String(PAN_SPEED_RANGE.min);
  speed.max = String(PAN_SPEED_RANGE.max);
  speed.step = '100';
  speed.value = String(settings.getCamera().panSpeed);
  const speedValue = el('span', 'value');
  const showSpeed = () => {
    speedValue.textContent = speed.value;
    speed.style.setProperty('--at', `${((speed.value - speed.min) / (speed.max - speed.min)) * 100}%`);
  };
  showSpeed();
  speed.addEventListener('input', showSpeed);
  speed.addEventListener('change', () => {
    settings.setCamera({ panSpeed: Number(speed.value) });
    speed.blur();
  });
  line(pages.camera, '이동 속도', speed, speedValue);
  hint(
    pages.camera,
    '고정: 내 캐릭터를 따라감 / 자유: 마우스를 화면 끝에 대면 이동',
    'Space·F1: 누르는 동안 내 캐릭터로 / 휠: 확대 (1.0~1.5배)',
    '진영별 오프셋: 적 쪽을 더 넓게 / 고정 오프셋: 캐릭터를 화면 가운데에',
  );
  // Y 키로 모드를 바꿔도 설정 창에 반영된다
  const refreshCamera = () => {
    camMode.set(settings.getCamera().mode);
    camOffset.set(settings.getCamera().offsetMode);
  };
  refreshCamera();
  settings.onChange(refreshCamera);

  // --- 게임 탭: 항복, 메뉴로 나가기, 조작법 ---
  const surrenderBtn = el('button', 'action danger', '항복');
  surrenderBtn.onclick = () => {
    close();
    game.onSurrender?.();
  };
  const leaveBtn = el('button', 'action', '메뉴로 나가기');
  leaveBtn.onclick = () => {
    close();
    game.onLeave?.();
  };
  const actionRow = el('div', 'actions');
  actionRow.append(surrenderBtn, leaveBtn);
  const gameNote = el('div', 'note');
  function refreshGame() {
    surrenderBtn.disabled = !game.canSurrender?.();
    leaveBtn.disabled = !game.canLeave?.();
    gameNote.textContent = leaveBtn.disabled ? '게임 중이 아니에요.' : '온라인 경기가 끝나기 전에 나가면 패배 처리돼요.';
  }
  // 이동 예측 (온라인)
  const predict = choice({ on: '켜기', off: '끄기' }, (v) => {
    settings.setPrediction(v === 'on');
    predict.set(v);
  });
  predict.set(settings.getPrediction() ? 'on' : 'off');
  const keys = el('div', 'keys');
  for (const [k, desc] of KEY_GUIDE) keys.append(el('b', '', k), el('span', '', desc));
  pages.game.append(el('h3', '', '게임'), actionRow, gameNote, el('h3', '', '온라인'));
  line(pages.game, '이동 예측', predict.node);
  pages.game.append(el('div', 'note', '클릭하면 내 캐릭터가 바로 움직여요. 핑이 높으면 피한 스킬에 맞은 것처럼 보일 수 있어요.'), el('h3', '', '조작법'), keys);

  // --- 열고 닫기 ---
  const openListeners = [];
  function isOpen() {
    return overlay.style.display !== 'none';
  }
  function open() {
    if (isOpen()) return;
    overlay.style.display = 'flex';
    refreshCast();
    refreshSkillPics();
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
  // Esc: 설정 창이 열려 있으면 닫기 → 뒤로 갈 화면이면 뒤로(방 목록·기다리는 화면·확인 창) → 상점 닫기 → 설정 창 열기 (메뉴·게임·결과 화면)
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.repeat) return;
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (!isOpen() && (game.back?.() || game.closeShop?.())) return;
    toggle();
  });

  return { isOpen, open, close, toggle, onOpen: (fn) => openListeners.push(fn) };
}
