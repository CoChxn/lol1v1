// 시작 화면과 온라인 매칭 화면 (HTML 오버레이). 게임 로직과 무관한 화면 UI.
// 화면: menu(연습 모드 / 빠른 대전 / 방 목록)
//   빠른 대전 → waiting(매칭 대기) → room(방 배정됨)
//   방 목록 → roomList(목록, 자동 갱신) → createRoom(방 만들기) → hosting(상대 기다림)
// 사용자가 입력한 글자(방 이름)는 textContent로만 넣는다 (HTML로 해석되지 않게)
// 게임 중에는 왼쪽 아래(설정 버튼 옆)에 "메뉴로" 버튼만 보인다.

const CSS = `
.lobby { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(5, 8, 12, 0.78); color: #e8ecf2; font: 15px sans-serif; z-index: 20; }
.lobby .card { min-width: 340px; padding: 28px 32px; background: rgba(18, 24, 34, 0.96); border: 1px solid #3a4a5e;
  border-radius: 10px; text-align: center; }
.lobby h1 { margin: 0 0 6px; font-size: 28px; letter-spacing: 1px; }
.lobby h2 { margin: 0 0 14px; font-size: 20px; }
.lobby p { margin: 6px 0; color: #aab4c2; }
.lobby h1.result { font-size: 44px; letter-spacing: 2px; }
.lobby h1.result.victory { color: #ffd84a; }
.lobby h1.result.defeat { color: #ff7a7a; }
.lobby h1.result.draw { color: #ccd; }
.lobby .me { margin-bottom: 18px; color: #8fa3bb; font-size: 13px; }
.lobby button { display: block; width: 100%; margin: 10px 0 0; padding: 12px; font: bold 16px sans-serif;
  color: #fff; background: #2d5d9c; border: 1px solid #4b7fc4; border-radius: 6px; cursor: pointer; }
.lobby button:hover { background: #3870b8; }
.lobby button.secondary { background: #2a2f38; border-color: #4a5260; }
.lobby button.secondary:hover { background: #353c48; }
.lobby button:disabled { opacity: 0.45; cursor: default; }
.lobby .team-blue { color: #6fa8ff; font-weight: bold; }
.lobby .rooms { max-height: 320px; overflow-y: auto; margin: 6px 0 4px; text-align: left; }
.lobby .room { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px; margin: 6px 0;
  background: #1f2a3a; border: 1px solid #3a4a5e; border-radius: 6px; cursor: pointer; }
.lobby .room:hover { background: #29384d; }
.lobby .room .name { font-weight: bold; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lobby .room .meta { color: #8fa3bb; font-size: 13px; white-space: nowrap; }
.lobby .room.playing { opacity: 0.45; cursor: default; background: #1a1f27; }
.lobby .room.playing:hover { background: #1a1f27; }
.lobby .empty { color: #8fa3bb; text-align: center; padding: 18px 0; }
.lobby input.field { width: 100%; box-sizing: border-box; margin: 6px 0; padding: 10px; font: 15px sans-serif; color: #fff;
  background: #10161f; border: 1px solid #4a5260; border-radius: 6px; }
.lobby input.field:focus { outline: none; border-color: #6fa8ff; }
.lobby label.small { display: block; margin-top: 10px; text-align: left; color: #aab4c2; font-size: 13px; }
.lobby .row { display: flex; gap: 8px; }
.lobby .row button { margin-top: 6px; }
.lobby .team-red { color: #ff7070; font-weight: bold; }
.lobby .dots::after { content: ''; animation: lobby-dots 1.2s steps(4) infinite; }
@keyframes lobby-dots { 0% { content: ''; } 25% { content: '.'; } 50% { content: '..'; } 75% { content: '...'; } }
.lobby-toast { position: fixed; top: 90px; left: 50%; transform: translateX(-50%); padding: 10px 18px; z-index: 30;
  background: rgba(120, 30, 30, 0.92); color: #fff; font: bold 15px sans-serif; border-radius: 6px; }
.lobby-menu-btn.surrender { left: 152px; color: #fbb; border-color: #7a4040; }
.lobby .stats { width: 100%; border-collapse: collapse; margin: 10px 0 4px; font-size: 14px; }
.lobby .stats th, .lobby .stats td { padding: 4px 6px; border-bottom: 1px solid #2a3140; text-align: center; }
.lobby .stats th { color: #9fb0c8; font-weight: normal; }
.lobby .stats td.label { color: #8fa3bb; text-align: left; }
.lobby .note { color: #ffd84a; font-size: 14px; min-height: 18px; }
.lobby-menu-btn { position: fixed; bottom: 10px; left: 86px; z-index: 15; padding: 6px 10px; font: 13px sans-serif;
  color: #dde; background: rgba(20, 26, 36, 0.85); border: 1px solid #4a5260; border-radius: 4px; cursor: pointer; }
`;

const TEAM = { blue: '파랑', red: '빨강' };
// 승리 조건 (5-2)
const RULES = [
  { id: 'classic', name: '롤 1대1', desc: '퍼스트 블러드 · CS 100 · 포탑 파괴 중 하나를 먼저 하면 승리' },
  { id: 'free', name: '자유 대전', desc: '승리 조건 없음 (나중에 승리 목적 추가 예정)' },
];
const ruleName = (id) => RULES.find((r) => r.id === id)?.name ?? '';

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
  // 항복 (5-3): 게임 중 "메뉴로" 옆
  const surrenderBtn = document.createElement('button');
  surrenderBtn.className = 'lobby-menu-btn surrender';
  surrenderBtn.textContent = '항복';
  surrenderBtn.style.display = 'none';
  surrenderBtn.onclick = () => actions.onSurrender?.();
  document.body.appendChild(surrenderBtn);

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
    surrenderBtn.style.display = 'none';
  }
  const el = (tag, html, cls = '') => {
    const e = document.createElement(tag);
    e.innerHTML = html;
    if (cls) e.className = cls;
    return e;
  };
  /** 사용자가 입력한 글자용 (HTML로 해석하지 않음) */
  const txt = (tag, text, cls = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const input = (placeholder, type = 'text', max = 20) => {
    const i = document.createElement('input');
    i.className = 'field';
    i.type = type;
    i.placeholder = placeholder;
    i.maxLength = max;
    // 입력하는 동안 게임 키(Q, F2 등)가 동작하지 않게
    i.addEventListener('keydown', (e) => e.stopPropagation());
    return i;
  };

  let rooms = []; // 방 목록 (서버가 보내 준 것)
  let menuRefs = null; // 메뉴 화면의 접속 표시·버튼·닉네임 입력칸
  let passwordFor = null; // 비밀번호를 입력 중인 방 ID

  const ui = {
    /** 서버 접속 정보 (온라인 버튼 활성화) */
    setMe(info) {
      me = info;
      // 메뉴면 다시 그리지 않고 접속 표시·버튼만 바꾼다 (닉네임 입력 중인 글자가 지워지지 않게)
      if (ui.current === 'menu' && menuRefs) {
        menuRefs.status.textContent = me ? `접속됨 · ${me.name}` : '서버에 접속하는 중…';
        menuRefs.quick.disabled = menuRefs.list.disabled = !me;
        menuRefs.nick.placeholder = me?.defaultName ?? '닉네임';
        if (document.activeElement !== menuRefs.nick) menuRefs.nick.value = actions.getNickname?.() ?? '';
      } else if (ui.current === 'menu') ui.showMenu();
    },
    current: 'menu',

    showMenu() {
      ui.current = 'menu';
      const quick = button('빠른 대전', () => actions.onOnline?.());
      const list = button('방 목록', () => actions.onRoomList?.());
      quick.disabled = list.disabled = !me;
      // 닉네임 (5-1): 바꾸면 저장하고 서버에 알린다. 비우면 서버가 정한 임시 이름(Player N)
      const nick = input(me?.defaultName ?? '닉네임', 'text', 12);
      nick.value = actions.getNickname?.() ?? '';
      const commit = () => {
        const v = nick.value.trim();
        if (v !== (actions.getNickname?.() ?? '')) actions.onNameChange?.(v);
      };
      nick.addEventListener('change', commit);
      nick.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') nick.blur();
      });
      const status = txt('div', me ? `접속됨 · ${me.name}` : '서버에 접속하는 중…', 'me');
      menuRefs = { status, quick, list, nick };
      card(
        el('h1', 'LoL 1v1'),
        el('p', '닉네임 (최대 12자, 비우면 임시 이름)'),
        nick,
        status,
        button('연습 모드', () => actions.onPractice?.(), 'secondary'),
        el('p', '혼자 허수아비와 연습 (개발자 모드 F2)'),
        quick,
        el('p', '기다리는 아무나와 1대1'),
        list,
        el('p', '방을 만들거나 골라서 1대1 (비밀번호로 친구끼리)'),
      );
    },

    /** 방 목록 화면 (목록이 바뀌면 setRooms로 다시 그린다) */
    showRoomList() {
      ui.current = 'roomList';
      passwordFor = null;
      renderRoomList();
    },
    /** 서버가 보낸 새 방 목록 */
    setRooms(list) {
      rooms = list ?? [];
      if (ui.current === 'roomList') renderRoomList();
    },

    showCreateRoom() {
      ui.current = 'createRoom';
      const name = input(me ? `${me.name}의 방` : '방 이름');
      const pw = input('비밀번호 (비워 두면 공개 방)', 'password');
      // 승리 조건 (5-2): 둘 중 하나 고르기 (기본 롤 1대1)
      let rule = 'classic';
      const ruleBox = document.createElement('div');
      ruleBox.className = 'row';
      const ruleDesc = txt('p', '', 'small');
      const ruleButtons = RULES.map((r) => {
        const b = button(r.name, () => pick(r.id), 'secondary');
        b.type = 'button';
        return [r.id, b];
      });
      const pick = (id) => {
        rule = id;
        for (const [rid, b] of ruleButtons) b.className = rid === id ? '' : 'secondary';
        ruleDesc.textContent = RULES.find((r) => r.id === id).desc;
      };
      ruleBox.append(...ruleButtons.map(([, b]) => b));
      pick('classic');
      const submit = () => actions.onCreateRoom?.(name.value, pw.value, rule);
      pw.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
      name.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
      const row = document.createElement('div');
      row.className = 'row';
      row.append(button('취소', () => ui.showRoomList(), 'secondary'), button('만들기', submit));
      card(el('h2', '방 만들기'), el('label', '방 이름 (최대 20자)', 'small'), name, el('label', '비밀번호 (선택)', 'small'), pw, el('label', '승리 조건', 'small'), ruleBox, ruleDesc, row);
      name.focus();
    },

    /** 방장: 상대를 기다리는 중 */
    showHosting(room) {
      ui.current = 'hosting';
      const title = document.createElement('p');
      title.append(txt('span', room.name), document.createTextNode(room.locked ? ' · 🔒 비밀번호 방' : ' · 공개 방'));
      card(el('h2', '상대를 기다리는 중<span class="dots"></span>'), title, el('p', '방 목록에서 이 방을 고르면 바로 시작해요'), button('방 닫기', () => actions.onCloseRoom?.(), 'secondary'));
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
        txt('p', data.roomName ? `방: ${data.roomName}` : `방 ${data.roomId}`),
        el('p', `나: ${data.you.name} · <span class="team-${data.team}">${TEAM[data.team]} 팀</span>`),
        el('p', `상대: ${data.opponent.name} · <span class="team-${data.opponent.team}">${TEAM[data.opponent.team]} 팀</span>`),
        el('p', '게임 시작은 다음 단계(4-2)에서 연결됩니다.'),
        button('나가기', () => actions.onLeaveRoom?.(), 'secondary'),
      );
    },

    /**
     * 경기 결과 (5-2): Victory / Defeat / Draw와 이유, 버튼들
     * @param {{ result: 'victory'|'defeat'|'draw', reason: string, buttons: [string, () => void][] }} opts
     */
    showResult({ result, reason, time, stats, note, buttons }) {
      ui.current = 'result';
      const title = { victory: 'Victory', defeat: 'Defeat', draw: 'Draw' }[result];
      const h = txt('h1', title, `result ${result}`);
      const parts = [h, txt('p', [reason, time].filter(Boolean).join(' · '))];
      // 통계 표 (5-3): 나 vs 상대
      if (stats) {
        const table = document.createElement('table');
        table.className = 'stats';
        const head = document.createElement('tr');
        head.append(txt('th', ''), txt('th', stats.me.name, ''), txt('th', stats.opponent.name, ''));
        table.append(head);
        for (const [label, key] of [['킬 / 데스', 'kd'], ['CS', 'cs'], ['레벨', 'level'], ['골드', 'gold'], ['챔피언에게 준 피해', 'dealt'], ['받은 피해', 'taken']]) {
          const tr = document.createElement('tr');
          tr.append(txt('td', label, 'label'), txt('td', String(stats.me[key])), txt('td', String(stats.opponent[key])));
          table.append(tr);
        }
        parts.push(table);
      }
      parts.push(txt('p', note ?? '', 'note'));
      // buttons: [label, onClick, { disabled }]
      parts.push(
        ...buttons.map(([label, fn, opt], i) => {
          const b = button(label, fn, i ? 'secondary' : '');
          b.disabled = !!opt?.disabled;
          return b;
        }),
      );
      card(...parts);
    },

    /** 확인 창 (항복·나가기). 예 → onYes, 아니요 → onNo */
    confirm(text, onYes, onNo, yesLabel = '예') {
      ui.current = 'confirm';
      card(txt('h2', text), txt('p', ''), button(yesLabel, onYes), button('아니요', onNo, 'secondary'));
    },

    /** 연습 중: 오버레이를 숨기고 "메뉴로" 버튼만 */
    hide() {
      ui.current = 'hidden';
      root.style.display = 'none';
      menuBtn.style.display = 'block';
      surrenderBtn.style.display = actions.canSurrender?.() ? 'block' : 'none';
    },

    /** 항복 버튼 보이기 (경기가 끝나면 숨긴다) */
    setSurrenderVisible(v) {
      if (ui.current === 'hidden') surrenderBtn.style.display = v ? 'block' : 'none';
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
  /** 방 목록 그리기: 대기 중인 방은 누를 수 있고, 게임 중인 방은 회색 */
  function renderRoomList() {
    const keepPw = document.querySelector('.lobby input.pw-join')?.value ?? '';
    const box = document.createElement('div');
    box.className = 'rooms';
    if (!rooms.length) box.append(el('div', '열린 방이 없어요. 방을 만들어 보세요.', 'empty'));
    for (const r of rooms) {
      const row = document.createElement('div');
      row.className = `room${r.status === 'playing' ? ' playing' : ''}`;
      const name = txt('span', `${r.locked ? '🔒 ' : ''}${r.name}`, 'name');
      const rule = r.rule ? ` · ${ruleName(r.rule)}` : '';
      const meta = txt('span', r.status === 'playing' ? `게임 중 · 2/2${rule}` : `${r.host} · ${r.count}/2${rule}`, 'meta');
      row.append(name, meta);
      if (r.status === 'open') {
        row.onclick = () => {
          if (r.locked) {
            passwordFor = r.id;
            renderRoomList();
          } else actions.onJoinRoom?.(r.id, '');
        };
      }
      box.append(row);
      if (passwordFor === r.id && r.status === 'open') {
        const pw = input('비밀번호', 'password');
        pw.classList.add('pw-join');
        pw.value = keepPw;
        const join = () => actions.onJoinRoom?.(r.id, pw.value);
        pw.addEventListener('keydown', (e) => e.key === 'Enter' && join());
        const line = document.createElement('div');
        line.className = 'row';
        line.append(pw, button('들어가기', join));
        box.append(line);
        setTimeout(() => pw.focus(), 0);
      }
    }
    const bottom = document.createElement('div');
    bottom.className = 'row';
    bottom.append(button('뒤로', () => actions.onBack?.(), 'secondary'), button('방 만들기', () => ui.showCreateRoom()));
    card(el('h2', '방 목록'), box, bottom);
  }

  ui.showMenu();
  return ui;
}
