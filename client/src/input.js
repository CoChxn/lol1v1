// 입력 수집: 마우스·키보드 → 게임 입력 객체. 판정은 하지 않는다.
//
// - 우클릭: 적 위면 평타(attack), 아니면 이동(move). 누른 채 끌면 계속 갱신
// - A: 어택땅 모드 → 좌클릭: 적 위면 평타, 땅이면 어택땅(attackMove)
//      우클릭·S로 모드 취소 (우클릭은 원래 동작도 한다)
// - S: 정지(stop)
// - Q/W/E/R: 스킬 시전(cast). 키별 입력 방식(getCastMode)에 따라
//     normal         키를 누르면 범위 표시 → 좌클릭으로 시전
//     quick          키를 누르는 순간 커서 방향으로 시전 (범위 표시 없음)
//     quickIndicator 누르는 동안 범위 표시 → 키를 떼면(또는 좌클릭하면) 시전
//   조준 취소: 우클릭, A, S (Esc는 상점 닫기·설정 창, ui/settingsPanel.js)
// - 1~6: 그 칸의 아이템 사용 (물약, 존야의 모래시계 등). 누르는 순간 커서 위치로
// - F: 점멸 (소환사 주문). 누르는 순간 커서 위치로 (입력 방식 설정과 상관없이)
// - B: 귀환(recall). 스킬 조준·어택땅 모드 취소
// - P 또는 골드·아이템 칸 좌클릭: 상점 열기/닫기 (onToggleShop, ui/shop.js)
// - 미니맵(3-7): 좌클릭·끌기 = 카메라 이동(onMinimapPan, 떼면 onMinimapRelease). 스킬 조준·어택땅은 그대로 둔다
//               우클릭·끌기 = 그 지점으로 이동(move). 스킬 조준·어택땅 취소
// - 좌클릭 (조준·어택땅이 아닐 때): 유닛을 고르면 대상 정보창, 빈 땅이면 닫기 (onSelect)
// - Tab (누르고 있는 동안): 점수판 (5-4). 게임 화면에서만, 브라우저의 Tab 포커스 이동은 막는다
// - Alt+Q/W/E/R 또는 스킬 칸 위 "+" 좌클릭: 스킬 포인트로 스킬 올리기(levelSkill). 조준하지 않는다

import { toView } from './render/stage.js';

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} opts
 * @param {(sx: number, sy: number) => {x: number, y: number}} opts.screenToWorld
 * @param {(wx: number, wy: number) => string|null} opts.pickEnemy  그 지점에 있는 적 ID (없으면 null)
 * @param {(input: object) => void} opts.onInput  만들어진 입력 전달
 * @param {() => number|undefined} [opts.getDummyArmor]  [테스트용] 허수아비의 현재 방어력
 * @param {() => boolean} [opts.isDevMode]  개발자 모드 여부 (테스트 키는 개발자 모드에서만 동작)
 * @param {(skill: string) => string} [opts.getCastMode]  스킬 키의 입력 방식 ('normal' | 'quick' | 'quickIndicator')
 * @param {(skill: string) => boolean} [opts.canAim]  지금 그 스킬의 범위 표시를 띄울 수 있는지 (쿨타임 중이면 false)
 * @param {(sx: number, sy: number, clamp?: boolean) => {x: number, y: number}|null} [opts.pickMinimap]  화면 위치가 미니맵 위면 월드 좌표
 * @param {(x: number, y: number) => void} [opts.onMinimapPan]  미니맵 좌클릭·끌기 (카메라)
 * @param {() => void} [opts.onMinimapRelease]  미니맵 좌클릭을 뗌
 * @param {(wx: number, wy: number) => string|null} [opts.pickUnit]  그 지점의 유닛 ID (아군·적·미니언·포탑)
 * @param {() => boolean} [opts.isMenuOpen]  설정 창이 열려 있으면 게임 키를 받지 않는다
 * @param {(id: string|null) => void} [opts.onSelect]  대상 정보창 대상 바꾸기 (null이면 닫기)
 * @param {() => boolean} [opts.canScoreboard]  지금 Tab 점수판을 열 수 있는지 (게임 화면일 때)
 * @param {(sx: number, sy: number) => string|null} [opts.pickLevelButton]  그 화면 위치의 스킬 올리기 버튼 (스킬 키)
 * @param {(sx: number, sy: number) => boolean} [opts.pickShopArea]  그 화면 위치가 골드·아이템 칸인지
 * @param {(sx: number, sy: number) => boolean} [opts.pickHud]  그 화면 위치가 하단 HUD 위인지 (클릭이 땅으로 가지 않는다)
 * @param {(slot: number) => number|null} [opts.usableItem]  그 칸의 쓸 수 있는 아이템 번호
 * @param {() => void} [opts.onToggleShop]  상점 열기/닫기
 * @param {(sx: number, sy: number) => boolean} [opts.pickGoal]  그 화면 위치가 목표 아이템인지
 * @param {(clear: boolean) => void} [opts.onGoal]  목표 아이템 좌클릭(false: 상점에서 보기)·우클릭(true: 해제)
 * @returns {{ isAttackMoveMode: () => boolean, getAim: () => ({ skill: string, x: number, y: number } | null) }}
 */
export function setupInput(
  canvas,
  {
    screenToWorld,
    pickEnemy,
    onInput,
    getDummyArmor = () => 0,
    isDevMode = () => false,
    getCastMode = () => 'quickIndicator',
    canAim = () => true,
    pickLevelButton = () => null,
    pickShopArea = () => false,
    pickHud = () => false,
    usableItem = () => null,
    onToggleShop = () => {},
    pickGoal = () => false,
    onGoal = () => {},
    pickMinimap = () => null,
    onMinimapPan = () => {},
    onMinimapRelease = () => {},
    canScoreboard = () => false,
    pickUnit = () => null,
    onSelect = () => {},
    isMenuOpen = () => false,
  },
) {
  let rightHeld = false;
  let attackMoveMode = false;
  let lastMouse = null;
  let minimapDrag = false; // 미니맵에서 좌클릭을 누르고 있는 중
  let scoreboardHeld = false; // Tab을 누르고 있는 중 (5-4)
  // 우클릭 끌기로 보내는 이동 명령 간격 (서버 틱과 같은 1/30초)
  const DRAG_SEND_MS = 1000 / 30;
  let lastDragSend = 0;
  let aimingSkill = null; // 범위 표시 중인 스킬 키
  let aimingMode = null; // 조준 중인 스킬의 입력 방식
  const SKILL_KEYS = ['q', 'w', 'e', 'r'];

  // 조준 중인 스킬을 지금 커서 위치로 시전
  function castAimed() {
    if (aimingSkill && lastMouse) {
      const { x, y } = screenToWorld(lastMouse.x, lastMouse.y);
      onInput({ type: 'cast', skill: aimingSkill, x, y });
    }
    cancelAim();
  }

  function cancelAim() {
    aimingSkill = null;
    aimingMode = null;
  }

  // 스킬 키를 눌렀을 때
  function pressSkill(skill) {
    attackMoveMode = false;
    const mode = getCastMode(skill);
    if (mode === 'quick') {
      // 빠른 시전: 누르는 즉시 커서 방향으로
      cancelAim();
      aimingSkill = skill;
      castAimed();
      return;
    }
    // 일반 / 표시기와 함께 빠른 시전: 범위 표시 시작 (다른 스킬 조준 중이었으면 바꾼다)
    // 쿨타임 중이면 범위 표시를 띄우지 않는다 (선입력 허용 시간 안이면 띄움)
    if (!canAim(skill)) return;
    aimingSkill = skill;
    aimingMode = mode;
  }

  function updateCursor() {
    if (attackMoveMode) {
      canvas.style.cursor = 'crosshair';
      return;
    }
    if (!lastMouse) return;
    if (minimapDrag || pickMinimap(lastMouse.x, lastMouse.y)) {
      canvas.style.cursor = 'pointer';
      return;
    }
    if (pickHud(lastMouse.x, lastMouse.y)) {
      canvas.style.cursor = pickLevelButton(lastMouse.x, lastMouse.y) || pickShopArea(lastMouse.x, lastMouse.y) ? 'pointer' : 'default';
      return;
    }
    const { x, y } = screenToWorld(lastMouse.x, lastMouse.y);
    // 적 위에 마우스를 올리면 커서 변경
    canvas.style.cursor = pickEnemy(x, y) ? 'crosshair' : 'default';
  }

  // 브라우저 우클릭 메뉴 차단 (게임 화면과 그 바깥 여백)
  window.addEventListener('contextmenu', (e) => {
    if ([canvas, document.body, document.documentElement].includes(e.target)) e.preventDefault();
  });

  /** 마우스 위치 [x, y] (게임 화면 좌표) */
  const at = (e) => {
    const p = toView(e);
    return [p.x, p.y];
  };

  // 우클릭: 미니맵 위면 그 지점으로 이동, 적 위면 평타, 아니면 이동
  function sendRightClick(e) {
    const mm = pickMinimap(...at(e));
    if (mm) {
      onInput({ type: 'move', x: mm.x, y: mm.y });
      return;
    }
    const { x, y } = screenToWorld(...at(e));
    const enemyId = pickEnemy(x, y);
    if (enemyId) onInput({ type: 'attack', targetId: enemyId });
    else onInput({ type: 'move', x, y });
  }

  // 어택땅 좌클릭: 적 위면 평타, 아니면 어택땅
  function sendAttackMove(e) {
    const { x, y } = screenToWorld(...at(e));
    const enemyId = pickEnemy(x, y);
    if (enemyId) onInput({ type: 'attack', targetId: enemyId });
    else onInput({ type: 'attackMove', x, y });
  }

  canvas.addEventListener('mousedown', (e) => {
    const onHud = pickHud(...at(e));
    if (e.button === 2 && onHud) {
      cancelAim(); // HUD 위 우클릭: 이동하지 않고 조준만 취소
      attackMoveMode = false;
      if (pickGoal(...at(e))) onGoal(true);
    } else if (e.button === 2) {
      attackMoveMode = false;
      cancelAim(); // 우클릭(이동·공격 명령): 스킬 조준 취소
      rightHeld = true;
      sendRightClick(e);
    } else if (e.button === 0 && pickMinimap(...at(e))) {
      // 미니맵 좌클릭: 카메라만 (조준·어택땅·시전 없음)
      minimapDrag = true;
      const mm = pickMinimap(...at(e));
      onMinimapPan(mm.x, mm.y);
    } else if (e.button === 0 && pickLevelButton(...at(e))) {
      // 스킬 올리기 "+" 버튼 (조준 중이어도 시전하지 않는다)
      onInput({ type: 'levelSkill', skill: pickLevelButton(...at(e)) });
    } else if (e.button === 0 && pickGoal(...at(e))) {
      onGoal(false);
    } else if (e.button === 0 && pickShopArea(...at(e))) {
      onToggleShop();
    } else if (onHud) {
      // HUD의 나머지 부분: 아무 일도 없음 (뒤의 땅을 클릭하지 않는다)
    } else if (e.button === 0 && isDevMode() && (e.ctrlKey || e.shiftKey)) {
      // [개발자 모드] Ctrl+좌클릭: 허수아비 순간이동 / Shift+좌클릭: 내 캐릭터 순간이동
      const { x, y } = screenToWorld(...at(e));
      onInput({ type: 'debug', action: 'teleport', targetId: e.ctrlKey ? 'dummy' : undefined, x, y });
    } else if (e.button === 0 && aimingSkill) {
      lastMouse = toView(e);
      castAimed();
    } else if (e.button === 0 && attackMoveMode) {
      attackMoveMode = false;
      sendAttackMove(e);
    } else if (e.button === 0) {
      // 일반 좌클릭: 유닛이면 대상 정보창, 빈 땅이면 닫기
      const { x, y } = screenToWorld(...at(e));
      onSelect(pickUnit(x, y));
    }
    updateCursor();
  });

  canvas.addEventListener('mousemove', (e) => {
    lastMouse = toView(e);
    updateCursor();
    if (minimapDrag) {
      // 미니맵을 누른 채 끌면 카메라가 따라간다 (미니맵 밖으로 나가도 가장자리 기준)
      const mm = pickMinimap(...at(e), true);
      if (mm) onMinimapPan(mm.x, mm.y);
    }
    // 우클릭을 누른 채 움직이면 명령을 계속 갱신 (LoL 방식). 서버 입력 보호(초당 메시지 수)에 걸리지 않게 초당 30번까지만
    if (rightHeld && performance.now() - lastDragSend >= DRAG_SEND_MS) {
      lastDragSend = performance.now();
      sendRightClick(e);
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) rightHeld = false;
    if (e.button === 0 && minimapDrag) {
      minimapDrag = false;
      onMinimapRelease();
    }
  });
  window.addEventListener('blur', () => {
    rightHeld = false;
    scoreboardHeld = false;
    if (minimapDrag) onMinimapRelease();
    minimapDrag = false;
    attackMoveMode = false;
    cancelAim();
  });

  // [개발자 모드] 숫자 테스트 키: Shift+숫자 (그냥 숫자는 아이템 사용)
  const DEBUG_KEYS = { 1: 'damage', 2: 'spendMana', 3: 'restoreAll', 4: 'slow', 5: 'haste', 6: 'attackSpeed', 7: 'crit', 9: 'toggleNoCooldown' };

  window.addEventListener('keydown', (e) => {
    if (isMenuOpen()) return; // 설정 창이 열린 동안은 게임 키를 받지 않는다
    // 개발자 패널 입력칸에 글자를 치는 중에는 게임 키를 무시한다
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    // Tab: 점수판 (누르고 있는 동안). 게임 화면에서는 브라우저의 포커스 이동을 막는다 (꾹 누를 때 반복 입력도)
    if (e.key === 'Tab' && canScoreboard()) {
      e.preventDefault();
      scoreboardHeld = true;
      return;
    }
    if (e.repeat) return;
    // Alt+Q/W/E/R: 스킬 올리기. 키 이름 대신 e.code로 본다 (맥에서 Alt+Q는 다른 글자가 된다)
    const codeKey = /^Key([QWER])$/.exec(e.code ?? '')?.[1];
    if (e.altKey && codeKey) {
      e.preventDefault();
      onInput({ type: 'levelSkill', skill: codeKey });
      return;
    }
    if (e.key === 'Alt') e.preventDefault(); // 브라우저 메뉴 막대로 포커스가 가지 않게
    const key = e.key.toLowerCase();
    const digit = Number(/^(?:Digit|Numpad)([1-9])$/.exec(e.code ?? '')?.[1] ?? 0);
    if (key === 'd' || key === 'f') {
      // 소환사 주문: 즉시 커서 위치로. 스킬 조준 중이어도 조준은 그대로 둔다
      if (lastMouse) {
        const { x, y } = screenToWorld(lastMouse.x, lastMouse.y);
        onInput({ type: 'summoner', slot: key.toUpperCase(), x, y });
      }
    } else if (SKILL_KEYS.includes(key)) {
      pressSkill(key.toUpperCase());
    } else if (key === 'b') {
      attackMoveMode = false;
      cancelAim();
      onInput({ type: 'recall' });
    } else if (key === 'a') {
      cancelAim(); // 공격 명령: 스킬 조준 취소
      attackMoveMode = true;
    } else if (key === 'p') {
      onToggleShop();
    } else if (key === 's') {
      attackMoveMode = false;
      cancelAim();
      onInput({ type: 'stop' });
    } else if (digit >= 1 && digit <= 6 && !e.shiftKey) {
      // 아이템 사용: 스킬 조준·어택땅 모드는 그대로 둔다
      const itemId = usableItem(digit - 1);
      if (itemId && lastMouse) onInput({ type: 'useItem', slot: digit - 1, itemId, ...screenToWorld(lastMouse.x, lastMouse.y) });
    } else if (!isDevMode() || !digit || !e.shiftKey) {
      // 아래 테스트 키는 개발자 모드에서만
    } else if (digit === 8) {
      // [테스트용] 허수아비 방어력 변경
      const answer = window.prompt('허수아비 방어력 입력 (음수 가능)', String(getDummyArmor()));
      const value = Number(answer);
      if (answer !== null && answer.trim() !== '' && Number.isFinite(value)) {
        onInput({ type: 'debug', action: 'setArmor', targetId: 'dummy', value });
      }
    } else if (DEBUG_KEYS[digit]) {
      onInput({ type: 'debug', action: DEBUG_KEYS[digit] });
    }
    updateCursor();
  });

  // 표시기와 함께 빠른 시전: 스킬 키를 떼면 시전 (일반 시전은 좌클릭을 기다린다)
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Tab') scoreboardHeld = false;
    const key = e.key.toLowerCase();
    if (aimingSkill && aimingMode === 'quickIndicator' && key === aimingSkill.toLowerCase()) castAimed();
  });

  return {
    isAttackMoveMode: () => attackMoveMode,
    isScoreboardOpen: () => scoreboardHeld && canScoreboard(),
    /** 조준·어택땅·누르고 있는 상태 모두 풀기 (설정 창을 열 때) */
    cancelAll() {
      cancelAim();
      attackMoveMode = false;
      rightHeld = false;
      scoreboardHeld = false;
      if (minimapDrag) onMinimapRelease();
      minimapDrag = false;
    },
    getAim() {
      if (!aimingSkill || !lastMouse) return null;
      return { skill: aimingSkill, ...screenToWorld(lastMouse.x, lastMouse.y) };
    },
  };
}
