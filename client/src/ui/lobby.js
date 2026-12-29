// 시작 화면과 온라인 매칭 화면 (HTML 오버레이). 게임 로직과 무관한 화면 UI.
// 화면: menu(빠른 대전 / 방 목록 / 연습 모드)
//   빠른 대전 → waiting(매칭 대기) → room(방 배정됨)
//   방 목록 → roomList(왼쪽 목록 자동 갱신, 오른쪽 방 만들기) → hosting(상대 기다림)
// 위 화면들은 맨 위 줄(로고·접속 상태·닉네임·설정)이 같다 (UI-6a). 결과·확인 창은 게임 화면 위에 뜬다 (UI-6b)
// 사용자가 입력한 글자(방 이름)는 textContent로만 넣는다 (HTML로 해석되지 않게)
import { el as make, canvasOf } from './dom.js';
import { drawGlyph, drawPortrait } from '../render/icons.js';
import { UI, uiFont } from '../render/theme.js';

const CSS = `
.lobby { position: fixed; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center; font: ${uiFont(14)}; color: ${UI.text}; background: rgba(0, 0, 0, 0.55); }
.lobby * { box-sizing: border-box; }
.lobby canvas { display: block; }
.lobby button { font: ${uiFont(14, 600)}; color: #d8c9a0; background: #121e2b; border: 1px solid ${UI.gold}; border-radius: 0; padding: 10px 18px; cursor: pointer; }
.lobby button:hover:enabled { color: #fff; border-color: ${UI.goldBright}; }
.lobby button:disabled { opacity: 0.45; cursor: default; }
.lobby button.primary { padding: 12px; font: ${uiFont(16, 700)}; color: #e8fbff; background: linear-gradient(#1f6f86, #0d3a4c); border: 2px solid #5cc4d8; }
.lobby button.primary:hover:enabled { background: linear-gradient(#2a8aa5, #114a60); border-color: #8fe0ee; }
.lobby button.danger { color: #ffd0cc; background: #4a1a1e; border-color: #a04848; }
.lobby button.danger:hover:enabled { background: #642429; border-color: #d06a6a; }
.lobby .panel { background: linear-gradient(${UI.bgTop}, ${UI.bgBottom}); border: 2px solid ${UI.gold}; outline: 1px solid ${UI.edge}; border-radius: 3px; }
/* 결과 화면과 확인 창 (UI-6b): 게임 화면 위에 뜬다 */
.lobby .result, .lobby .confirm { max-width: calc(100% - 24px); max-height: calc(100% - 24px); overflow-y: auto; text-align: center; }
.lobby .result { width: 860px; padding: 24px 40px; }
.lobby .result h1 { margin: 0 0 2px; padding-left: 0.4em; font: ${uiFont(58, 800)}; line-height: 1.25; letter-spacing: 0.4em; color: transparent; background: linear-gradient(#f4f6fa, #8f9bab); -webkit-background-clip: text; background-clip: text; }
.lobby .result.victory h1 { background-image: linear-gradient(#fff3c4, #d9a441); }
.lobby .result.defeat h1 { background-image: linear-gradient(#ffb0aa, #b8433f); }
.lobby .result .why { color: #d8c9a0; }
.lobby .result .line { height: 1px; margin: 18px 20px; background: linear-gradient(90deg, transparent, ${UI.goldBright}, transparent); }
.lobby .versus { display: flex; align-items: center; margin-bottom: 24px; }
.lobby .side { flex: 1; min-width: 0; display: flex; align-items: center; gap: 14px; text-align: left; }
.lobby .side.right { flex-direction: row-reverse; text-align: right; }
.lobby .side .pic { position: relative; flex: none; border: 2px solid var(--team); }
.lobby .side .pic span { position: absolute; bottom: -11px; left: 50%; width: 24px; height: 24px; margin-left: -12px; border: 2px solid ${UI.goldBright}; border-radius: 50%; background: ${UI.bgTop}; font: ${uiFont(11, 700)}; line-height: 20px; text-align: center; color: #fff; }
.lobby .side .who { min-width: 0; font-size: 12px; color: ${UI.textDim}; }
.lobby .side .who b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-bottom: 3px; font: ${uiFont(18, 700)}; line-height: 1.3; color: ${UI.text}; }
.lobby .versus .kills { flex: none; display: flex; align-items: center; gap: 14px; padding: 0 16px; font: ${uiFont(40, 800)}; }
.lobby .versus .kills i { font: ${uiFont(24, 800)}; color: #7d745c; }
.lobby .row { display: grid; grid-template-columns: 62px minmax(0, 1fr) 140px minmax(0, 1fr) 62px; gap: 12px; align-items: center; height: 33px; font-size: 13px; color: ${UI.textDim}; }
.lobby .row b { font: ${uiFont(15, 600)}; color: ${UI.text}; }
.lobby .row b.best { color: ${UI.coin}; }
.lobby .row .gauge { height: 8px; display: flex; background: #111b26; }
.lobby .row .gauge.left { justify-content: flex-end; }
.lobby .row .gauge div { background: var(--team); }
.lobby .result .note { height: 18px; margin: 14px 0 12px; font-size: 13px; color: ${UI.coin}; }
.lobby .buttons { display: flex; gap: 12px; justify-content: center; }
.lobby .buttons button { width: 200px; padding: 12px; }
.lobby .confirm { width: 400px; padding: 28px 30px; }
.lobby .confirm b { font: ${uiFont(20, 700)}; color: #f0e6d2; }
.lobby .confirm p { margin: 9px 0 22px; color: ${UI.textDim}; }
.lobby .confirm .buttons button { flex: 1; width: auto; }
.lobby-toast { position: fixed; top: 90px; left: 50%; transform: translateX(-50%); padding: 10px 18px; z-index: 30;
  background: rgba(120, 30, 30, 0.92); color: #fff; font: bold 15px sans-serif; border-radius: 6px; }
@media (max-height: 570px) {
  .lobby .result { padding-top: 10px; padding-bottom: 14px; }
  .lobby .result h1 { font-size: 38px; }
  .lobby .result .line { margin: 10px 20px; }
  .lobby .versus { margin-bottom: 16px; }
  .lobby .row { height: 27px; }
  .lobby .result .note { margin: 6px 0; }
}
/* 메뉴·방 목록·대기 화면 (UI-6a) */
.lobby.page { flex-direction: column; align-items: stretch; justify-content: flex-start; background: radial-gradient(ellipse at 50% 42%, #10303a 0, #0a1720 42%, #05090f 85%); }
.lobby.page input { width: 100%; padding: 9px 12px; font: ${uiFont(14)}; color: #fff; background: #05080d; border: 1px solid ${UI.gold}; border-radius: 0; outline: none; }
.lobby.page input:focus { border-color: #5cc4d8; }
.lobby.page input:disabled { opacity: 0.6; }
.lobby.page input::placeholder { color: #8a8068; }
.lobby .bar { flex: none; height: 64px; display: flex; align-items: center; gap: 22px; padding: 0 90px 0 32px; background: #060b12; border-bottom: 1px solid ${UI.gold}; }
.lobby .logo { font: ${uiFont(25, 800)}; letter-spacing: 1px; color: #f0e6d2; white-space: nowrap; }
.lobby .logo i { margin-left: 6px; font-size: 17px; color: ${UI.goldBright}; }
.lobby.page .bar .back { padding: 7px 14px; white-space: nowrap; }
.lobby .bar .status { margin-left: auto; font-size: 12px; color: #f0a070; white-space: nowrap; }
.lobby .bar .status::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 4px; background: currentColor; }
.lobby .bar .status.ok { color: #7fd08a; }
.lobby .bar .face { flex: none; border: 2px solid ${UI.goldBright}; border-radius: 50%; overflow: hidden; }
.lobby.page .bar input { width: 170px; }
.lobby .main { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; padding: 20px; }
.lobby .main > * { margin: auto; }
.lobby .menu { width: 100%; }
.lobby .modes { display: flex; flex-wrap: wrap; gap: 26px; justify-content: center; }
.lobby.page .mode { flex: 1 1 210px; max-width: 270px; height: 350px; padding: 0; display: grid; justify-items: center; align-content: center; gap: 9px; font: ${uiFont(13)}; color: ${UI.textDim};
  background: linear-gradient(#101c2b, #070d15); border: 2px solid #4c3f27; transition: box-shadow 0.15s; }
.lobby.page .mode:hover:enabled, .lobby.page .mode:focus-visible { color: ${UI.textDim}; background: linear-gradient(#1c3c52, #0a1522); border-color: ${UI.coin}; box-shadow: 0 0 28px rgba(240, 199, 80, 0.25); outline: none; }
.lobby .mode .round { width: 142px; height: 142px; margin-bottom: 22px; display: grid; place-items: center; background: #060b12; border: 2px solid ${UI.gold}; border-radius: 50%; }
.lobby .mode b { font: ${uiFont(22, 700)}; color: #f0e6d2; }
.lobby .tip { margin-top: 36px; text-align: center; font-size: 13px; color: #8a8068; }
.lobby .roomsPanel { width: 100%; max-width: 1100px; height: 100%; max-height: 600px; min-height: 480px; display: flex; flex-direction: column; }
.lobby .roomsPanel .title { flex: none; height: 52px; display: flex; align-items: center; gap: 14px; padding: 0 20px; border-bottom: 1px solid ${UI.gold}; font-size: 12px; color: ${UI.textDim}; }
.lobby .roomsPanel .title b { font: ${uiFont(17, 700)}; color: #f0e6d2; }
.lobby .cols { flex: 1; min-height: 0; display: flex; }
.lobby .rooms { flex: 1; min-width: 0; padding: 8px 18px; overflow-y: auto; }
.lobby .room { display: grid; grid-template-columns: minmax(0, 1fr) 13% 17% 40px 88px; gap: 12px; align-items: center; height: 52px; padding: 0 12px; border-bottom: 1px solid #1d2733; }
.lobby .room.head { height: 34px; font-size: 12px; color: ${UI.textDim}; border-color: #3a3222; }
.lobby .room > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lobby .room b { font: ${uiFont(15, 600)}; }
.lobby .room.open { cursor: pointer; }
.lobby .room.open:hover { background: rgba(58, 47, 24, 0.3); }
.lobby .room.on { background: rgba(58, 47, 24, 0.5); outline: 1px solid ${UI.goldBright}; }
.lobby .room.playing { opacity: 0.42; }
.lobby.page button.join { width: 88px; padding: 6px 0; font: ${uiFont(13, 600)}; color: #bfe8f0; background: #0d3a4c; border-color: #5cc4d8; }
.lobby.page button.join:hover:enabled { background: #155468; }
.lobby .pw { display: flex; gap: 10px; align-items: center; justify-content: flex-end; padding: 9px 12px; color: #a89a78; background: rgba(58, 47, 24, 0.25); border-bottom: 1px solid #1d2733; }
.lobby.page .pw input { width: 190px; }
.lobby .empty { padding: 60px 0; text-align: center; color: ${UI.textDim}; }
.lobby .create { width: 310px; flex: none; display: flex; flex-direction: column; gap: 7px; padding: 14px 20px 18px; overflow-y: auto; border-left: 1px solid #3a3222; }
.lobby .create h3 { margin: 0; padding-bottom: 8px; font: ${uiFont(14, 700)}; color: ${UI.goldBright}; border-bottom: 1px solid #2f2a1e; }
.lobby .create label { margin-top: 6px; font-size: 12px; color: ${UI.textDim}; }
.lobby.page .create .rule { padding: 9px 12px; text-align: left; font: ${uiFont(12)}; line-height: 1.5; color: ${UI.textDim}; background: none; border-color: ${UI.slotEdge}; }
.lobby .create .rule b { display: block; font: ${uiFont(14, 700)}; color: #f0e6d2; }
.lobby.page .create .rule.on { background: #3a2f18; border-color: ${UI.goldBright}; }
.lobby.page .create .primary { margin-top: auto; }
.lobby .wait { width: 400px; max-width: 100%; padding: 30px; text-align: center; }
.lobby .wait b { font: ${uiFont(20, 700)}; color: #f0e6d2; }
.lobby .wait p { margin: 8px 0 0; color: ${UI.textDim}; overflow-wrap: anywhere; }
.lobby.page .wait button { width: 100%; margin-top: 22px; }
.lobby .ring { position: relative; width: 92px; height: 92px; margin: 0 auto 18px; display: grid; place-items: center; }
.lobby .ring::before { content: ''; position: absolute; inset: 0; border: 4px solid ${UI.slotEdge}; border-top-color: ${UI.goldBright}; border-right-color: ${UI.goldBright}; border-radius: 50%; animation: lobby-spin 1.4s linear infinite; }
@keyframes lobby-spin { to { transform: rotate(360deg); } }
/* 이 화면들에서는 설정(⚙) 버튼이 맨 위 줄 오른쪽 끝으로 간다 (ui/settingsPanel.js의 버튼) */
body.lobby-page .settings-btn { top: 14px; right: 32px; bottom: auto; transform: none; width: 36px; height: 36px; }
`;

const TEAM = { blue: '파랑', red: '빨강' };
const TEAM_COLOR = { blue: UI.blue, red: UI.red };
const RESULT = { victory: '승리', defeat: '패배', draw: '무승부' };
// 승리 조건 (5-2)
const RULES = [
  { id: 'classic', name: '롤 1대1', desc: '퍼스트 블러드 · CS 100 · 포탑 파괴 중 하나를 먼저 하면 승리' },
  { id: 'free', name: '자유 대전', desc: '승리 조건 없음' },
];
const ruleName = (id) => RULES.find((r) => r.id === id)?.name ?? '';

/** 한글을 조합 중인 Enter는 빼고 (Safari는 조합을 끝내는 Enter를 keyCode 229로 보낸다) */
const isEnter = (e) => e.key === 'Enter' && !e.isComposing && e.keyCode !== 229;

/**
 * @param {object} actions  { onPractice, onOnline, onCancelQueue, onLeaveRoom, onMenu }
 */
export function createLobbyUI(actions) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'lobby';
  document.body.appendChild(root);

  let me = null; // 서버가 준 { id, name }
  let toastTimer = null;

  const button = (label, onClick, cls = '') => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.onclick = onClick;
    return b;
  };

  const input = (placeholder, type = 'text', max = 20) => {
    const i = document.createElement('input');
    i.type = type;
    i.placeholder = placeholder;
    i.maxLength = max;
    // 입력하는 동안 게임 키(Q, F2 등)가 동작하지 않게
    // (Esc는 뒤로 가기에 쓰므로 보낸다. 한글을 조합하는 중이면 조합만 끝낸다)
    i.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) e.stopPropagation();
    });
    return i;
  };

  // 맨 위 줄: 화면이 바뀌어도 같은 것을 계속 쓴다 (닉네임을 치는 중에 지워지지 않게)
  const bar = make('div', 'bar');
  const logo = make('div', 'logo', 'LoL');
  logo.appendChild(make('i', '', '1v1'));
  const back = button('← 메뉴로', () => actions.onBack?.(), 'back');
  const status = make('span', 'status');
  const face = make('div', 'face');
  face.appendChild(canvasOf(36, (ctx) => drawPortrait(ctx, 'blue', 0, 0, 36)));
  // 닉네임 (5-1): 바꾸면 저장하고 서버에 알린다. 비우면 서버가 정한 임시 이름(Player N)
  const nick = input('닉네임', 'text', 12);
  nick.title = '닉네임 (최대 12자, 비우면 임시 이름)';
  nick.addEventListener('change', () => {
    const v = nick.value.trim();
    if (v !== (actions.getNickname?.() ?? '')) actions.onNameChange?.(v);
  });
  nick.addEventListener('keydown', (e) => {
    if (isEnter(e)) nick.blur();
    if (e.key === 'Escape' && !e.isComposing) {
      e.stopPropagation(); // 닉네임 칸에서는 입력만 끝낸다
      nick.blur();
    }
  });
  bar.append(logo, back, status, face, nick);
  const main = make('div', 'main');

  function refreshBar() {
    status.textContent = me ? '접속됨' : '서버에 접속하는 중…';
    status.classList.toggle('ok', !!me);
    nick.placeholder = me?.defaultName ?? '닉네임';
    if (document.activeElement !== nick) nick.value = actions.getNickname?.() ?? '';
    nick.disabled = !['menu', 'roomList'].includes(ui.current); // 상대를 기다리는 동안은 바꾸지 않는다
    back.style.display = ui.current === 'roomList' ? '' : 'none';
  }

  let waitTimer = null; // 기다린 시간 표시
  function show(isPage) {
    clearInterval(waitTimer);
    root.classList.toggle('page', isPage);
    document.body.classList.toggle('lobby-page', isPage);
    root.style.display = 'flex';
  }
  /** 맨 위 줄이 있는 화면 */
  function page(...children) {
    show(true);
    refreshBar();
    main.replaceChildren(...children);
    if (bar.parentNode !== root) root.replaceChildren(bar, main);
  }
  /** 기다리는 화면: 도는 고리, 제목, 설명, 기다린 시간 */
  function waitPage(title, lines, cancel, timed = true) {
    const box = make('div', 'wait panel');
    const ring = make('div', 'ring');
    ring.appendChild(canvasOf(40, (ctx) => drawGlyph(ctx, 'swords', 0, 0, 40, UI.goldBright)));
    box.append(ring, make('b', '', title), ...lines.map((t) => make('p', '', t)));
    page(box);
    if (timed) {
      const time = make('p');
      const start = performance.now();
      const tick = () => {
        const sec = Math.floor((performance.now() - start) / 1000);
        time.textContent = `기다린 시간 ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      };
      tick();
      waitTimer = setInterval(tick, 500);
      box.append(time);
    }
    box.append(cancel);
  }

  /** 게임 화면 위에 뜨는 창 (결과·확인) */
  function popup(cls, ...children) {
    show(false);
    const box = make('div', `panel ${cls}`);
    box.append(...children);
    root.replaceChildren(box);
  }
  const buttonRow = (...list) => {
    const row = make('div', 'buttons');
    row.append(...list);
    return row;
  };

  let rooms = []; // 방 목록 (서버가 보내 준 것)
  let passwordFor = null; // 비밀번호를 입력 중인 방 ID
  let onCancelConfirm = null; // 확인 창의 취소
  let modeButtons = []; // 서버에 접속해야 누를 수 있는 메뉴 카드

  const ui = {
    /** 서버 접속 정보 (온라인 버튼 활성화). 화면을 다시 그리지 않고 표시만 바꾼다 */
    setMe(info) {
      me = info;
      refreshBar();
      for (const b of modeButtons) b.disabled = !me;
      createForm.name.placeholder = me ? `${me.name}의 방` : '방 이름';
    },
    current: 'menu',

    showMenu() {
      ui.current = 'menu';
      const mode = (glyph, title, desc, onClick) => {
        const b = make('button', 'mode');
        const round = make('div', 'round');
        round.appendChild(canvasOf(72, (ctx) => drawGlyph(ctx, glyph, 0, 0, 72, UI.goldBright)));
        b.append(round, make('b', '', title), make('span', '', desc));
        b.onclick = onClick;
        return b;
      };
      const quick = mode('swords', '빠른 대전', '기다리는 아무나와 1대1', () => actions.onOnline?.());
      const list = mode('list', '방 목록', '방을 만들거나 골라서 친구와 1대1', () => actions.onRoomList?.());
      modeButtons = [quick, list];
      quick.disabled = list.disabled = !me;
      const box = make('div', 'menu');
      const modes = make('div', 'modes');
      modes.append(quick, list, mode('target', '연습 모드', '혼자 허수아비와 연습 (개발자 모드 F2)', () => actions.onPractice?.()));
      box.append(modes, make('div', 'tip', '닉네임은 오른쪽 위에서 바꿀 수 있어요 (최대 12자, 비우면 임시 이름)'));
      page(box);
    },

    /** 방 목록 화면. 목록이 바뀌면 setRooms가 왼쪽 목록만 다시 그린다 (오른쪽에 치던 글자는 그대로) */
    showRoomList() {
      ui.current = 'roomList';
      passwordFor = null;
      createForm.reset();
      const panel = make('div', 'roomsPanel panel');
      const title = make('div', 'title');
      title.append(make('b', '', '방 목록'), make('span', '', '목록은 저절로 새로 바뀌어요'));
      const cols = make('div', 'cols');
      cols.append(roomBox, createForm.node);
      panel.append(title, cols);
      renderRooms();
      page(panel);
    },
    /** 서버가 보낸 새 방 목록 */
    setRooms(list) {
      rooms = list ?? [];
      if (ui.current === 'roomList') renderRooms();
    },

    /** 방장: 상대를 기다리는 중 */
    showHosting(room) {
      ui.current = 'hosting';
      waitPage('상대를 기다리는 중', [`${room.name} · ${room.locked ? '🔒 비밀번호 방' : '공개 방'}`, '방 목록에서 이 방을 고르면 바로 시작해요'], button('방 닫기', () => actions.onCloseRoom?.()));
    },

    showWaiting() {
      ui.current = 'waiting';
      waitPage('상대를 찾는 중', [], button('취소', () => actions.onCancelQueue?.()));
    },

    /** @param {{ roomId, team, you, opponent }} data */
    showRoom(data) {
      ui.current = 'room';
      waitPage('상대를 찾았습니다!', [`나: ${data.you.name} · ${TEAM[data.team]} 팀`, `상대: ${data.opponent.name} · ${TEAM[data.opponent.team]} 팀`], button('나가기', () => actions.onLeaveRoom?.()), false);
    },

    /**
     * 경기 결과 (5-2, 5-3): 승리·패배·무승부와 이유, 두 사람의 기록 (나는 언제나 왼쪽), 버튼들 (첫 번째가 중요한 버튼)
     * @param {{ result: 'victory'|'defeat'|'draw', reason: string, time: string, stats: { me: object, opponent: object }, note?: string,
     *   buttons: [string, () => void, { disabled?: boolean }?][] }} opts  stats: { name, team, level, kills, deaths, cs, gold, dealt, taken }
     */
    showResult({ result, reason, time, stats, note, buttons }) {
      ui.current = 'result';
      const { me: a, opponent: b } = stats;
      const team = (node, p) => {
        node.style.setProperty('--team', TEAM_COLOR[p.team]);
        return node;
      };
      const side = (p, cls = '') => {
        const pic = make('div', 'pic');
        pic.append(canvasOf(62, (ctx) => drawPortrait(ctx, p.team, 0, 0, 62)), make('span', '', String(p.level)));
        const who = make('div', 'who');
        who.append(make('b', '', p.name), `킬 ${p.kills} · 데스 ${p.deaths}`);
        const node = team(make('div', `side ${cls}`), p);
        node.append(pic, who);
        return node;
      };
      const kill = (p) => {
        const n = make('span', '', String(p.kills));
        n.style.color = TEAM_COLOR[p.team];
        return n;
      };
      const kills = make('div', 'kills');
      kills.append(kill(a), make('i', '', ':'), kill(b));
      const versus = make('div', 'versus');
      versus.append(side(a), kills, side(b, 'right'));

      // 막대: 둘 중 큰 쪽이 가득. 높은 쪽 숫자는 금색 (받은 피해는 많다고 좋은 것이 아니라서 빼고)
      const row = (label, key, best = true) => {
        const max = Math.max(a[key], b[key], 1);
        const num = (p, other) => make('b', best && p[key] > other[key] ? 'best' : '', p[key].toLocaleString('en-US'));
        const gauge = (p, cls = '') => {
          const g = team(make('div', `gauge ${cls}`), p);
          const fill = make('div');
          fill.style.width = `${(p[key] / max) * 100}%`;
          g.append(fill);
          return g;
        };
        const node = make('div', 'row');
        node.append(num(a, b), gauge(a, 'left'), make('span', '', label), gauge(b), num(b, a));
        return node;
      };

      popup(
        `result ${result}`,
        make('h1', '', RESULT[result]),
        make('div', 'why', [reason, time].filter(Boolean).join(' · ')),
        make('div', 'line'),
        versus,
        row('CS', 'cs'),
        row('골드', 'gold'),
        row('챔피언에게 준 피해', 'dealt'),
        row('받은 피해', 'taken', false),
        make('div', 'note', note ?? ''),
        buttonRow(
          ...buttons.map(([label, fn, opt], i) => {
            const btn = button(label, fn, i ? '' : 'primary');
            btn.disabled = !!opt?.disabled;
            return btn;
          }),
        ),
      );
    },

    /** 확인 창 (항복·나가기). 예 → onYes, 취소 → onNo */
    confirm(title, desc, onYes, onNo, yesLabel) {
      ui.current = 'confirm';
      onCancelConfirm = onNo;
      popup('confirm', make('b', '', title), make('p', '', desc), buttonRow(button(yesLabel, onYes, 'danger'), button('취소', onNo)));
    },

    /** Esc: 바로 전 화면으로 (뒤로·취소 버튼과 같다). 뒤로 갈 곳이 없는 화면이면 false */
    back() {
      const go = { roomList: actions.onBack, waiting: actions.onCancelQueue, hosting: actions.onCloseRoom, confirm: onCancelConfirm }[ui.current];
      go?.();
      return !!go;
    },

    /** 게임 중: 오버레이를 숨긴다 */
    hide() {
      ui.current = 'hidden';
      show(false);
      root.style.display = 'none';
    },

    toast(text, ms = 2500) {
      document.querySelectorAll('.lobby-toast').forEach((t) => t.remove());
      clearTimeout(toastTimer);
      const t = make('div', 'lobby-toast', text);
      document.body.appendChild(t);
      toastTimer = setTimeout(() => t.remove(), ms);
    },
  };

  // 방 만들기 (오른쪽)
  const createForm = (() => {
    const node = make('div', 'create');
    const name = input('방 이름');
    const pw = input('비밀번호', 'password');
    let rule = 'classic'; // 승리 조건 (5-2)
    const rules = RULES.map((r) => {
      const b = make('button', 'rule');
      b.append(make('b', '', r.name), r.desc);
      b.onclick = () => pick(r.id);
      return [r.id, b];
    });
    const pick = (id) => {
      rule = id;
      for (const [rid, b] of rules) b.classList.toggle('on', rid === id);
    };
    const submit = () => actions.onCreateRoom?.(name.value, pw.value, rule);
    for (const i of [name, pw]) i.addEventListener('keydown', (e) => isEnter(e) && submit());
    node.append(
      make('h3', '', '방 만들기'),
      make('label', '', '방 이름 (최대 20자)'), name,
      make('label', '', '비밀번호 (비워 두면 공개 방)'), pw,
      make('label', '', '경기 방식'), ...rules.map(([, b]) => b),
      button('방 만들기', submit, 'primary'),
    );
    const reset = () => {
      name.value = pw.value = '';
      pick('classic');
    };
    reset();
    return { node, name, reset };
  })();

  // 방 목록 (왼쪽). 비밀번호 줄은 목록이 다시 그려져도 같은 것을 쓴다
  const roomBox = make('div', 'rooms');
  const pwLine = make('div', 'pw');
  const pwInput = input('비밀번호', 'password');
  const joinLocked = () => passwordFor && actions.onJoinRoom?.(passwordFor, pwInput.value);
  pwInput.addEventListener('keydown', (e) => isEnter(e) && joinLocked());
  pwLine.append(make('span', '', '비밀번호 방이에요'), pwInput, button('들어가기', joinLocked, 'join'));

  /** 방 목록 그리기: 대기 중인 방은 누를 수 있고, 게임 중인 방은 회색 */
  function renderRooms() {
    const typing = document.activeElement === pwInput;
    const head = make('div', 'room head');
    head.append(...['방 이름', '경기 방식', '방장', '인원', ''].map((t) => make('span', '', t)));
    const nodes = [head];
    if (!rooms.length) nodes.push(make('div', 'empty', '열린 방이 없어요. 오른쪽에서 방을 만들어 보세요.'));
    for (const r of rooms) {
      const open = r.status === 'open';
      const on = open && passwordFor === r.id;
      const row = make('div', `room ${open ? 'open' : 'playing'}${on ? ' on' : ''}`);
      row.append(make('b', '', `${r.locked ? '🔒 ' : ''}${r.name}`), make('span', '', ruleName(r.rule)), make('span', '', r.host ?? ''), make('span', '', `${open ? r.count : 2} / 2`));
      row.append(!open ? make('span', '', '게임 중') : on ? make('span') : make('button', 'join', '들어가기'));
      if (open) {
        row.onclick = () => {
          if (!r.locked) actions.onJoinRoom?.(r.id, '');
          else if (passwordFor !== r.id) {
            passwordFor = r.id;
            pwInput.value = '';
            renderRooms();
            pwInput.focus();
          }
        };
      }
      nodes.push(row);
      if (on) nodes.push(pwLine);
    }
    const top = roomBox.scrollTop;
    roomBox.replaceChildren(...nodes);
    roomBox.scrollTop = top;
    if (typing && pwLine.isConnected) pwInput.focus();
  }

  ui.showMenu();
  return ui;
}
