// 시작 화면과 온라인 매칭 화면 (HTML 오버레이). 게임 로직과 무관한 화면 UI.
// 화면: menu(연습 모드 / 온라인 대전) → waiting(매칭 대기) → room(방 배정됨)
// 게임 중에는 왼쪽 아래(설정 버튼 옆)에 "메뉴로" 버튼만 보인다.

const CSS = `
.lobby { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(5, 8, 12, 0.78); color: #e8ecf2; font: 15px sans-serif; z-index: 20; }
.lobby .card { min-width: 340px; padding: 28px 32px; background: rgba(18, 24, 34, 0.96); border: 1px solid #3a4a5e;
  border-radius: 10px; text-align: center; }
.lobby h1 { margin: 0 0 6px; font-size: 28px; letter-spacing: 1px; }
.lobby h2 { margin: 0 0 14px; font-size: 20px; }
.lobby p { margin: 6px 0; color: #aab4c2; }
.lobby .me { margin-bottom: 18px; color: #8fa3bb; font-size: 13px; }
.lobby button { display: block; width: 100%; margin: 10px 0 0; padding: 12px; font: bold 16px sans-serif;
  color: #fff; background: #2d5d9c; border: 1px solid #4b7fc4; border-radius: 6px; cursor: pointer; }
.lobby button:hover { background: #3870b8; }
.lobby button.secondary { background: #2a2f38; border-color: #4a5260; }
.lobby button.secondary:hover { background: #353c48; }
.lobby button:disabled { opacity: 0.45; cursor: default; }
.lobby .team-blue { color: #6fa8ff; font-weight: bold; }
.lobby .team-red { color: #ff7070; font-weight: bold; }
.lobby .dots::after { content: ''; animation: lobby-dots 1.2s steps(4) infinite; }
@keyframes lobby-dots { 0% { content: ''; } 25% { content: '.'; } 50% { content: '..'; } 75% { content: '...'; } }
.lobby-toast { position: fixed; top: 24px; left: 50%; transform: translateX(-50%); padding: 10px 18px; z-index: 30;
  background: rgba(120, 30, 30, 0.92); color: #fff; font: bold 15px sans-serif; border-radius: 6px; }
.lobby-menu-btn { position: fixed; bottom: 10px; left: 86px; z-index: 15; padding: 6px 10px; font: 13px sans-serif;
  color: #dde; background: rgba(20, 26, 36, 0.85); border: 1px solid #4a5260; border-radius: 4px; cursor: pointer; }
`;

const TEAM = { blue: '파랑', red: '빨강' };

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

  const menuBtn = document.createElement('button');
  menuBtn.className = 'lobby-menu-btn';
  menuBtn.textContent = '메뉴로';
  menuBtn.style.display = 'none';
  menuBtn.onclick = () => actions.onMenu?.();
  document.body.appendChild(menuBtn);

  let me = null; // 서버가 준 { id, name }
  let toastTimer = null;

  const button = (label, onClick, cls = '') => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.onclick = onClick;
    return b;
  };

  function card(...children) {
    root.replaceChildren();
    const c = document.createElement('div');
    c.className = 'card';
    c.append(...children);
    root.appendChild(c);
    root.style.display = 'flex';
    menuBtn.style.display = 'none';
  }
  const el = (tag, html, cls = '') => {
    const e = document.createElement(tag);
    e.innerHTML = html;
    if (cls) e.className = cls;
    return e;
  };

  const ui = {
    /** 서버 접속 정보 (온라인 버튼 활성화) */
    setMe(info) {
      me = info;
      if (ui.current === 'menu') ui.showMenu();
    },
    current: 'menu',

    showMenu() {
      ui.current = 'menu';
      const online = button('온라인 대전', () => actions.onOnline?.());
      online.disabled = !me;
      card(
        el('h1', 'LoL 1v1'),
        el('div', me ? `접속됨 · ${me.name}` : '서버에 접속하는 중…', 'me'),
        button('연습 모드', () => actions.onPractice?.(), 'secondary'),
        el('p', '혼자 허수아비와 연습 (개발자 모드 F2)'),
        online,
        el('p', '다른 플레이어와 1대1'),
      );
    },

    showWaiting() {
      ui.current = 'waiting';
      card(el('h2', '상대를 찾는 중<span class="dots"></span>'), el('p', me ? me.name : ''), button('취소', () => actions.onCancelQueue?.(), 'secondary'));
    },

    /** @param {{ roomId, team, you, opponent }} data */
    showRoom(data) {
      ui.current = 'room';
      card(
        el('h2', '상대를 찾았습니다!'),
        el('p', `방 ${data.roomId}`),
        el('p', `나: ${data.you.name} · <span class="team-${data.team}">${TEAM[data.team]} 팀</span>`),
        el('p', `상대: ${data.opponent.name} · <span class="team-${data.opponent.team}">${TEAM[data.opponent.team]} 팀</span>`),
        el('p', '게임 시작은 다음 단계(4-2)에서 연결됩니다.'),
        button('나가기', () => actions.onLeaveRoom?.(), 'secondary'),
      );
    },

    /** 연습 중: 오버레이를 숨기고 "메뉴로" 버튼만 */
    hide() {
      ui.current = 'hidden';
      root.style.display = 'none';
      menuBtn.style.display = 'block';
    },

    toast(text, ms = 2500) {
      document.querySelectorAll('.lobby-toast').forEach((t) => t.remove());
      clearTimeout(toastTimer);
      const t = el('div', text, 'lobby-toast');
      t.textContent = text;
      document.body.appendChild(t);
      toastTimer = setTimeout(() => t.remove(), ms);
    },
  };
  ui.showMenu();
  return ui;
}
