import { getSkillData, getSummonerData, D_SUMMONERS } from '@lol1v1/shared';
import { TIME_SPEEDS } from './timeControl.js';
// [개발자 모드] 스탯 조절 패널 (화면 오른쪽 HTML 패널).
// 값을 직접 바꾸지 않고 { type: 'debug', ... } 입력으로 보내서 shared 로직이 처리한다.

// 패널에 보여 줄 스탯: [스탯 이름, 표시 이름, 입력 간격, 소수 자릿수]
const FIELDS = [
  ['hp', '체력', 10, 0],
  ['maxHp', '최대 체력', 10, 0],
  ['mana', '마나', 10, 0],
  ['maxMana', '최대 마나', 10, 0],
  ['attackDamage', '공격력 (AD)', 1, 1],
  ['abilityPower', '주문력 (AP)', 1, 1],
  ['abilityHaste', '스킬 가속', 1, 1],
  ['baseAttackSpeed', '공격속도 (초당, 0.2~3.003)', 0.05, 3],
  ['armor', '방어력', 1, 1],
  ['magicResist', '마법 저항력', 1, 1],
  ['critChance', '치명타 확률 (0~1)', 0.05, 2],
  ['critDamage', '치명타 배율', 0.05, 2],
  ['baseMoveSpeed', '기본 이동속도', 5, 0],
  ['slowResist', '둔화 저항 (0~1)', 0.05, 2],
  ['tenacity', '강인함 (0~1)', 0.05, 2],
  ['lifeSteal', '흡혈 (0~1)', 0.05, 2],
  ['omnivamp', '모든 피해 흡혈 (0~1)', 0.05, 3],
  ['lethality', '물리 관통력', 1, 1],
  ['armorPen', '방어구 관통력 (0~1)', 0.05, 2],
  ['magicPenFlat', '마법 관통력', 1, 1],
  ['magicPen', '마법 관통력 비율 (0~1)', 0.05, 2],
  ['hpRegen', '체력 회복 (5초당)', 1, 2],
  ['manaRegen', '마나 회복 (5초당)', 1, 2],
  ['gold', '골드', 100, 0],
  ['xp', '경험치 (레벨도 맞춰짐)', 50, 0],
];

const EFFECT_BUTTONS = [
  ['둔화 40% 3초', { kind: 'slow', value: 0.4, duration: 3 }],
  ['이속 +50% 3초', { kind: 'percent', value: 0.5, duration: 3 }],
  ['공속 +100% 3초', { kind: 'attackSpeed', value: 1, duration: 3 }],
  ['치명타 100% 3초', { kind: 'critChance', value: 1, duration: 3 }],
];

// 군중 제어 (cc.js). 밀어내기는 다른 챔피언에게서 멀어지는 쪽으로
const CC_BUTTONS = [
  ['기절 1.5초', { kind: 'stun', duration: 1.5 }],
  ['속박 2초', { kind: 'root', duration: 2 }],
  ['밀어내기 400', { kind: 'knockback', distance: 400 }],
];

const CSS = `
.dev-panel { position: fixed; top: calc(var(--view-y) + 92px * var(--view-scale)); right: calc(var(--view-x) + 10px); width: 270px; max-height: calc(100vh - 2 * var(--view-y) - 248px * var(--view-scale)); overflow-y: auto;
  background: rgba(10, 14, 18, 0.88); color: #dde; font: 12px sans-serif; border: 1px solid #455; border-radius: 6px;
  padding: 8px 10px; box-sizing: border-box; user-select: none; }
.dev-panel h3 { margin: 4px 0 6px; font-size: 13px; color: #fd8; }
.dev-panel .tabs { display: flex; gap: 4px; margin-bottom: 8px; }
.dev-panel .tabs button { flex: 1; }
.dev-panel .tabs button.on, .dev-panel .grid button.on { background: #3a6; color: #fff; border-color: #5c8; }
.dev-panel label { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin: 3px 0; }
.dev-panel input { width: 80px; background: #111; color: #fff; border: 1px solid #556; border-radius: 3px; padding: 2px 4px; font: 12px monospace; text-align: right; }
.dev-panel input:focus { border-color: #fd8; outline: none; }
.dev-panel button { background: #223; color: #dde; border: 1px solid #556; border-radius: 3px; padding: 4px 6px; font: 12px sans-serif; cursor: pointer; }
.dev-panel button:hover { background: #335; }
.dev-panel button:disabled { opacity: 0.4; cursor: default; }
.dev-panel .grid.time { margin-bottom: 4px; }
.dev-panel .grid.speeds { grid-template-columns: repeat(3, 1fr); margin-bottom: 8px; }
.dev-panel .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.dev-panel .hint { color: #889; margin-top: 6px; line-height: 1.4; }
`;

/**
 * @param {object} opts
 * @param {() => object} opts.getState
 * @param {() => string} opts.getMyId  내 플레이어 ID (연습: local, 온라인: 서버가 준 ID)
 * @param {() => string|null} opts.getOpponentId  상대 ID (연습: 허수아비)
 * @param {{ available, get, set }} [opts.lagControl]  [온라인] 내 연결의 인위적 지연
 * @param {(input: object) => void} opts.onInput
 * @param {object} opts.timeControl  시간 조절 (timeControl.js)
 * @param {() => void} opts.onReset  전체 초기화
 * @returns {{ update: (devMode: boolean) => void }}
 */
export function createStatPanel({ getState, getMyId, getOpponentId, onInput, timeControl, onReset, lagControl, fogControl }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'dev-panel';
  root.style.display = 'none';
  document.body.appendChild(root);

  // 선택한 대상: 'me' 또는 'opponent' (실제 ID는 그때그때 정한다)
  let targetKey = 'me';
  const currentTarget = () => (targetKey === 'me' ? getMyId() : getOpponentId());
  const send = (input) => onInput({ type: 'debug', targetId: currentTarget(), ...input });

  // 시간 조절
  const timeTitle = document.createElement('h3');
  timeTitle.textContent = '시간 (O: 일시정지  N: 한 틱  M: 속도)';
  const timeRow = document.createElement('div');
  timeRow.className = 'grid time';
  const pauseBtn = document.createElement('button');
  pauseBtn.onclick = () => timeControl.togglePause();
  const stepBtn = document.createElement('button');
  stepBtn.textContent = '한 틱 진행';
  stepBtn.onclick = () => timeControl.stepOnce();
  timeRow.append(pauseBtn, stepBtn);
  const speedRow = document.createElement('div');
  speedRow.className = 'grid speeds';
  const speedButtons = TIME_SPEEDS.map((scale) => {
    const b = document.createElement('button');
    b.textContent = `×${scale}`;
    b.onclick = () => timeControl.setSpeed(scale);
    speedRow.appendChild(b);
    return [scale, b];
  });
  function refreshTime() {
    const { paused, scale } = timeControl.status();
    pauseBtn.textContent = paused ? '▶ 재생' : '⏸ 일시정지';
    stepBtn.disabled = !paused;
    for (const [s, b] of speedButtons) b.classList.toggle('on', s === scale);
  }

  // 대상 탭
  const tabs = document.createElement('div');
  tabs.className = 'tabs';
  const tabButtons = {};
  for (const [id, label] of [['me', '나'], ['opponent', '상대 / 허수아비']]) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      targetKey = id;
      refreshTabs();
      refreshValues(true);
    };
    tabButtons[id] = b;
    tabs.appendChild(b);
  }
  function refreshTabs() {
    for (const id in tabButtons) tabButtons[id].classList.toggle('on', id === targetKey);
  }

  // 스탯 입력칸
  const statsTitle = document.createElement('h3');
  statsTitle.textContent = '스탯 (Enter 또는 칸 밖 클릭으로 적용)';
  const inputs = {};
  const statsBox = document.createElement('div');
  for (const [stat, label, step] of FIELDS) {
    const row = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = label;
    const input = document.createElement('input');
    input.type = 'number';
    input.step = String(step);
    const apply = () => {
      const value = Number(input.value);
      if (input.value.trim() !== '' && Number.isFinite(value)) send({ action: 'setStat', stat, value });
    };
    input.addEventListener('change', apply);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        apply();
        input.blur();
      }
    });
    row.append(name, input);
    statsBox.appendChild(row);
    inputs[stat] = input;
  }

  // 효과·회복 버튼
  const effectTitle = document.createElement('h3');
  effectTitle.textContent = '효과';
  const grid = document.createElement('div');
  grid.className = 'grid';
  for (const [label, effect] of EFFECT_BUTTONS) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => send({ action: 'addEffect', effect });
    grid.appendChild(b);
  }
  for (const [label, cc] of CC_BUTTONS) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => send({ action: 'addCC', cc });
    grid.appendChild(b);
  }
  for (const [label, input] of [['보호막 200 5초', { action: 'addShield', value: 200, duration: 5 }], ['회복 100', { action: 'heal', value: 100 }]]) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => send(input);
    grid.appendChild(b);
  }
  const clear = document.createElement('button');
  clear.textContent = '효과 모두 제거';
  clear.onclick = () => send({ action: 'clearEffects' });
  const restore = document.createElement('button');
  restore.textContent = '체력·마나 회복 (죽었으면 그 자리 부활)';
  restore.onclick = () => send({ action: 'restore' });
  const revive = document.createElement('button');
  revive.textContent = '지금 부활 (시작 지점)';
  revive.onclick = () => send({ action: 'revive' });
  grid.append(clear, restore, revive);

  // 무적·무한 마나 (선택한 대상)
  const flagTitle = document.createElement('h3');
  flagTitle.textContent = '치트 (선택한 대상)';
  const flagGrid = document.createElement('div');
  flagGrid.className = 'grid';
  const flagButtons = [
    ['invulnerable', '무적'],
    ['infiniteMana', '무한 마나'],
    ['noCooldown', '쿨타임 없음'],
  ].map(([flag, label]) => {
    const b = document.createElement('button');
    b.onclick = () => {
      const p = getState().players[currentTarget()];
      if (p) send({ action: 'setFlag', flag, value: !p[flag] });
    };
    flagGrid.appendChild(b);
    return [flag, label, b];
  });

  // 스킬 레벨 (선택한 대상)
  const skillTitle = document.createElement('h3');
  skillTitle.textContent = '스킬 레벨';
  const skillBox = document.createElement('div');
  const skillInputs = {};
  for (const key of ['Q', 'W', 'E', 'R']) {
    const row = document.createElement('label');
    const name = document.createElement('span');
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = key === 'R' ? '3' : '5';
    input.step = '1';
    const apply = () => {
      const value = Number(input.value);
      if (input.value.trim() !== '' && Number.isFinite(value)) send({ action: 'setSkillLevel', skill: key, value });
    };
    input.addEventListener('change', apply);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        apply();
        input.blur();
      }
    });
    row.append(name, input);
    skillBox.appendChild(row);
    skillInputs[key] = { row, name, input };
  }
  function refreshSkills() {
    const p = getState().players[currentTarget()];
    for (const key in skillInputs) {
      const { row, name, input } = skillInputs[key];
      const st = p?.skills?.[key];
      row.style.display = st ? 'flex' : 'none';
      if (!st) continue;
      const max = getSkillData(p, key)?.manaCost.length ?? 5;
      name.textContent = `${key} 레벨 (1~${max})`;
      input.max = String(max);
      if (document.activeElement !== input && input.value !== String(st.level)) input.value = String(st.level);
    }
  }

  // D 칸 소환사 주문 (선택한 대상)
  const summonerTitle = document.createElement('h3');
  summonerTitle.textContent = 'D 주문 (바꾸면 쿨타임 0)';
  const summonerRow = document.createElement('div');
  summonerRow.className = 'grid';
  const summonerButtons = D_SUMMONERS.map((spell) => {
    const b = document.createElement('button');
    b.textContent = getSummonerData(spell).name;
    b.onclick = () => send({ action: 'setSummonerD', spell });
    summonerRow.appendChild(b);
    return [spell, b];
  });

  // 허수아비 행동
  const dummyTitle = document.createElement('h3');
  dummyTitle.textContent = '허수아비 행동';
  const dummyRow = document.createElement('div');
  dummyRow.className = 'tabs';
  const dummyButtons = [
    ['idle', '가만히'],
    ['patrol', '왔다 갔다'],
    ['attack', '나를 공격'],
  ].map(([mode, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => onInput({ type: 'debug', targetId: 'dummy', action: 'setDummyMode', mode });
    dummyRow.appendChild(b);
    return [mode, b];
  });

  // 미니언 (게임 전체)
  const minionTitle = document.createElement('h3');
  minionTitle.textContent = '미니언 · 게임 시간 · 승리 조건 · 시야';
  const minionGrid = document.createElement('div');
  minionGrid.className = 'grid';
  const world = (input) => onInput({ type: 'debug', ...input });
  const spawnToggle = document.createElement('button');
  spawnToggle.onclick = () => world({ action: 'setMinionSpawning', value: !getState().waves?.enabled });
  const minionButtons = [
    ['지금 웨이브', () => world({ action: 'spawnWave', cannon: false })],
    ['지금 웨이브 (대포)', () => world({ action: 'spawnWave', cannon: true })],
    ['미니언 모두 제거', () => world({ action: 'clearMinions' })],
    ['시간 +1분', () => world({ action: 'skipTime', value: 60 })],
    ['시간 +5분', () => world({ action: 'skipTime', value: 300 })],
  ].map(([label, fn]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    return b;
  });
  // 승리 조건 (5-2): 자유 대전 ↔ 롤 1대1 (바꾸면 퍼스트 블러드 기록도 새로)
  const ruleToggle = document.createElement('button');
  ruleToggle.onclick = () => world({ action: 'setMatchRule', value: getState().match?.rule === 'classic' ? 'free' : 'classic' });
  // 전장의 안개: 시야 전체 보기 (연습 모드, 개발용 서버의 온라인 게임)
  const fogToggle = document.createElement('button');
  fogToggle.onclick = () => fogControl?.set(!fogControl.get());
  minionGrid.append(spawnToggle, ruleToggle, fogToggle, ...minionButtons);
  function refreshMinions() {
    const on = !!getState().waves?.enabled;
    spawnToggle.textContent = `웨이브 생성: ${on ? '켜짐' : '꺼짐'}`;
    spawnToggle.classList.toggle('on', on);
    const classic = getState().match?.rule === 'classic';
    ruleToggle.textContent = `승리 조건: ${classic ? '롤 1대1' : '자유 대전'}`;
    ruleToggle.classList.toggle('on', classic);
    const fogAvail = !!fogControl?.available();
    fogToggle.style.display = fogAvail ? '' : 'none';
    const all = !!fogControl?.get();
    fogToggle.textContent = `시야 전체 보기: ${all ? '켜짐' : '꺼짐'}`;
    fogToggle.classList.toggle('on', all);
  }

  // 네트워크 지연 (온라인 게임 + 개발용 서버에서만 보임): 내 연결의 왕복 지연과 흔들림
  const lagTitle = document.createElement('h3');
  lagTitle.textContent = '네트워크 지연 (내 연결, 왕복)';
  const lagGrid = document.createElement('div');
  lagGrid.className = 'grid speeds';
  const LAG_STEPS = [0, 50, 100, 150];
  const lagButtons = LAG_STEPS.map((ms) => {
    const b = document.createElement('button');
    b.textContent = `${ms}ms`;
    b.onclick = () => lagControl?.set(ms, lagControl.get().jitter);
    lagGrid.appendChild(b);
    return [ms, b];
  });
  const jitterBtn = document.createElement('button');
  jitterBtn.onclick = () => lagControl?.set(lagControl.get().ms, lagControl.get().jitter ? 0 : 40);
  lagGrid.appendChild(jitterBtn);
  const lagBox = document.createElement('div');
  lagBox.append(lagTitle, lagGrid);
  function refreshLag() {
    const show = !!lagControl?.available();
    lagBox.style.display = show ? 'block' : 'none';
    if (!show) return;
    const { ms, jitter } = lagControl.get();
    for (const [m, b] of lagButtons) b.classList.toggle('on', m === ms);
    jitterBtn.textContent = `흔들림 ±20 ${jitter ? '켜짐' : '꺼짐'}`;
    jitterBtn.classList.toggle('on', !!jitter);
  }

  const resetBtn = document.createElement('button');
  resetBtn.textContent = '전체 초기화 (위치·체력·효과)';
  resetBtn.style.width = '100%';
  resetBtn.style.marginTop = '8px';
  resetBtn.onclick = () => onReset();

  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.innerHTML =
    'Ctrl+좌클릭: 허수아비 순간이동<br>Shift+좌클릭: 내 캐릭터 순간이동<br>칸에 입력하는 동안에는 게임 키(A, S, 숫자)가 동작하지 않습니다.';

  function refreshCheats() {
    const players = getState().players;
    const p = players[currentTarget()];
    for (const [flag, label, b] of flagButtons) {
      const on = !!p?.[flag];
      b.textContent = `${label}: ${on ? '켜짐' : '꺼짐'}`;
      b.classList.toggle('on', on);
    }
    for (const [spell, b] of summonerButtons) b.classList.toggle('on', spell === p?.summoners?.D?.spell);
    const mode = players.dummy?.dummyMode;
    for (const [m, b] of dummyButtons) b.classList.toggle('on', m === mode);
  }

  root.append(timeTitle, timeRow, speedRow, tabs, statsTitle, statsBox, effectTitle, grid, skillTitle, skillBox, summonerTitle, summonerRow, flagTitle, flagGrid, dummyTitle, dummyRow, minionTitle, minionGrid, lagBox, resetBtn, hint);
  refreshTabs();

  // 입력 중이 아닌 칸은 현재 값으로 계속 갱신
  function refreshValues(force = false) {
    const p = getState().players[currentTarget()];
    if (!p) return;
    for (const [stat, , , digits] of FIELDS) {
      const input = inputs[stat];
      if (!force && document.activeElement === input) continue;
      let text = p[stat] === undefined ? '' : Number(p[stat]).toFixed(digits); // 온라인에서는 서버가 보내지 않는 값이 있다
      if (text.includes('.')) text = text.replace(/\.?0+$/, ''); // 소수점 뒤 불필요한 0만 제거
      if (input.value !== text) input.value = text;
    }
  }

  let lastRefresh = 0;
  return {
    update(devMode) {
      root.style.display = devMode ? 'block' : 'none';
      if (!devMode) return;
      refreshTime();
      refreshCheats();
      refreshSkills();
      refreshMinions();
      refreshLag();
      const now = performance.now();
      if (now - lastRefresh > 100) {
        refreshValues();
        lastRefresh = now;
      }
    },
  };
}
