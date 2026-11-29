// 대상 정보창 (롤의 대상 창과 비슷한 형식, 화면 쪽 기능). 유닛을 좌클릭하면 화면 왼쪽 위에 보인다.
// 챔피언·미니언·포탑 모두 같은 틀이다.
// 값이 0인 것과 그 유닛에 없는 값은 다르게 보인다: 0은 다른 값처럼 밝게 "0", 없는 값은 칸 전체(아이콘 포함)를 어둡게 하고 "없음"
//   왼쪽: 능력치 2열 × 4줄 (공격력·주문력 / 방어력·마법 저항력 / 공격속도·스킬 가속 / 치명타 확률·이동속도)
//   가운데: 초상화 + 왼쪽 아래 레벨 배지 (미니언은 업그레이드 횟수)
//   오른쪽: CS·킬/데스, 체력 막대(아군 초록·적 빨강), 마나 막대, 이름 줄
// (아래 효과 칸, 아이템 칸은 나중에)
// targetInfo는 그리기와 분리된 순수 함수라 client/scripts/check.js에서 검사한다.
import { getChampion, TURRET } from '@lol1v1/shared';

const MINION_SHORT = { melee: '근', caster: '원', cannon: '포' };
const TEAM_FILL = { blue: '#4a90ff', red: '#ff5a5a' };

/** 선택한 유닛 찾기 (없거나 미니언이 죽었거나 포탑이 부서졌으면 null) */
export function findUnit(state, id) {
  if (!id) return null;
  const p = state.players?.[id];
  if (p) return { kind: 'champion', unit: p };
  const m = state.minions?.[id];
  if (m) return m.hp > 0 ? { kind: 'minion', unit: m } : null;
  const t = state.turrets?.[id];
  if (t) return t.destroyed ? null : { kind: 'turret', unit: t };
  return null;
}

/**
 * 창에 넣을 값. 모든 종류가 같은 항목을 갖고, 없는 값은 null ("없음"으로 표시), 값이 0이면 0
 * @returns {null | { kind, team, ally, portrait, name, level, cs, kd, hp, maxHp, mana, maxMana, dead, respawn, stats: { ad, ap, armor, mr, as, haste, crit, ms } }}
 */
export function targetInfo(state, id, myId) {
  const found = findUnit(state, id);
  if (!found) return null;
  const { kind, unit: u } = found;
  const myTeam = state.players?.[myId]?.team;
  const base = { kind, team: u.team, ally: u.team === myTeam, hp: Math.max(0, u.hp ?? 0), maxHp: u.maxHp ?? 0 };
  if (kind === 'champion') {
    const champ = getChampion(u.championId);
    return {
      ...base,
      portrait: (champ?.name ?? '?').slice(0, 1),
      name: `${u.name} · ${champ?.name ?? u.championId}`,
      level: u.level ?? 1,
      cs: u.cs ?? 0,
      kd: `${u.kills ?? 0}/${u.deaths ?? 0}`,
      mana: u.maxMana > 0 ? u.mana : null,
      maxMana: u.maxMana > 0 ? u.maxMana : null,
      dead: !!u.dead,
      respawn: u.dead ? Math.ceil(u.respawnTimer ?? 0) : null,
      stats: {
        ad: u.attackDamage,
        ap: u.abilityPower ?? 0,
        armor: u.armor,
        mr: u.magicResist,
        as: u.attackSpeed,
        haste: u.abilityHaste ?? 0,
        crit: u.critChance ?? 0,
        ms: u.moveSpeed,
      },
    };
  }
  if (kind === 'minion') {
    return {
      ...base,
      portrait: MINION_SHORT[u.minionType] ?? '미',
      name: u.name ?? '미니언',
      level: u.upgrade ?? null,
      cs: null,
      kd: null,
      mana: null,
      maxMana: null,
      dead: false,
      respawn: null,
      stats: { ad: u.attackDamage ?? null, ap: null, armor: u.armor ?? null, mr: u.magicResist ?? null, as: u.attackSpeed ?? null, haste: null, crit: null, ms: u.moveSpeed ?? null },
    };
  }
  // 포탑
  return {
    ...base,
    portrait: '탑',
    name: u.name ?? '포탑',
    level: null,
    cs: null,
    kd: null,
    mana: null,
    maxMana: null,
    dead: false,
    respawn: null,
    stats: { ad: u.attackDamage ?? null, ap: null, armor: u.armor ?? null, mr: u.magicResist ?? null, as: TURRET.attackSpeed, haste: null, crit: null, ms: null },
  };
}

// 능력치 칸 순서 (2열 × 4줄)와 표시 방식
const STAT_CELLS = [
  ['ad', '⚔', '공격력', (v) => Math.round(v)],
  ['ap', '✦', '주문력', (v) => Math.round(v)],
  ['armor', '⛨', '방어력', (v) => Math.round(v)],
  ['mr', '◈', '마법 저항력', (v) => Math.round(v)],
  ['as', '➶', '공격속도', (v) => v.toFixed(2)],
  ['haste', '⧗', '스킬 가속', (v) => Math.round(v)],
  ['crit', '✸', '치명타 확률', (v) => `${Math.round(v * 100)}%`],
  ['ms', '➤', '이동속도', (v) => Math.round(v)],
];

// 없는 값 색 (0과 구별되게 어둡게)
const MISSING_ICON = '#3a404c';
const MISSING_TEXT = '#4f5664';

export const TARGET_PANEL_SIZE = { w: 330, h: 112 };

/** 대상 정보창 그리기 (화면 고정 좌표, 왼쪽 위 x, y) */
export function drawTargetPanel(ctx, x, y, info) {
  if (!info) return;
  const { w, h } = TARGET_PANEL_SIZE;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgb(12, 15, 22)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(138, 122, 80, 0.9)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.textBaseline = 'middle';

  // 왼쪽: 능력치 2열 × 4줄
  const colW = 58;
  STAT_CELLS.forEach(([key, icon, , fmt], i) => {
    const cx = x + 10 + (i % 2) * colW;
    const cy = y + 18 + Math.floor(i / 2) * 22;
    const v = info.stats[key];
    const missing = v === null || v === undefined;
    ctx.textAlign = 'left';
    ctx.font = '13px sans-serif';
    ctx.fillStyle = missing ? MISSING_ICON : '#b8a878';
    ctx.fillText(icon, cx, cy);
    if (missing) {
      ctx.font = '11px sans-serif';
      ctx.fillStyle = MISSING_TEXT;
      ctx.fillText('없음', cx + 17, cy);
    } else {
      ctx.fillStyle = '#e6e9ef';
      ctx.fillText(String(fmt(v)), cx + 17, cy);
    }
  });

  // 가운데: 초상화 + 레벨 배지
  const px = x + 160;
  const py = y + 42;
  const pr = 28;
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, Math.PI * 2);
  ctx.fillStyle = info.dead ? '#3a3a3a' : TEAM_FILL[info.team] ?? '#888';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#c8aa6e';
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = info.dead ? 'bold 24px sans-serif' : 'bold 22px sans-serif';
  ctx.fillText(info.dead ? String(info.respawn) : info.portrait, px, py + 1);
  // 레벨 배지
  const bx = px - pr + 4;
  const by = py + pr - 4;
  ctx.beginPath();
  ctx.arc(bx, by, 11, 0, Math.PI * 2);
  ctx.fillStyle = '#10141c';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#c8aa6e';
  ctx.stroke();
  ctx.font = 'bold 12px sans-serif';
  ctx.fillStyle = info.level === null ? MISSING_TEXT : '#fff';
  ctx.fillText(info.level === null ? '·' : String(info.level), bx, by + 1);

  // 오른쪽 위: CS, 킬/데스
  const rx = x + 200;
  ctx.textAlign = 'left';
  ctx.font = '12px sans-serif';
  ctx.fillStyle = info.cs === null ? MISSING_ICON : '#b8a878';
  ctx.fillText('CS', rx, y + 16);
  ctx.fillStyle = info.cs === null ? MISSING_TEXT : '#e6e9ef';
  ctx.fillText(info.cs === null ? '없음' : String(info.cs), rx + 22, y + 16);
  ctx.fillStyle = info.kd === null ? MISSING_ICON : '#b8a878';
  ctx.fillText('K/D', rx + 58, y + 16);
  ctx.fillStyle = info.kd === null ? MISSING_TEXT : '#e6e9ef';
  ctx.fillText(info.kd === null ? '없음' : info.kd, rx + 86, y + 16);

  // 체력·마나 막대
  const barW = w - (rx - x) - 10;
  const bar = (by0, value, max, color) => {
    ctx.fillStyle = value === null ? '#151922' : '#1f242e'; // 없는 막대는 더 어둡게 (0이면 빈 막대)
    ctx.fillRect(rx, by0, barW, 15);
    if (value !== null && max > 0) {
      ctx.fillStyle = color;
      ctx.fillRect(rx, by0, barW * Math.min(Math.max(value / max, 0), 1), 15);
    }
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx + 0.5, by0 + 0.5, barW - 1, 14);
    ctx.textAlign = 'center';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = value === null ? MISSING_TEXT : '#fff';
    ctx.fillText(value === null ? '없음' : `${Math.ceil(value)} / ${Math.round(max)}`, rx + barW / 2, by0 + 8);
  };
  bar(y + 30, info.hp, info.maxHp, info.ally ? '#3fae4a' : '#c23b3b');
  bar(y + 49, info.mana, info.maxMana, '#3b6fd1');

  // 이름 줄
  ctx.textAlign = 'center';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillStyle = info.ally ? '#bfe3c4' : '#ffc2c2';
  ctx.fillText(info.name, rx + barW / 2, y + 80);
  ctx.restore();
}

/** 선택한 유닛 발밑의 얇은 원 (월드 좌표에서, 아군 초록·적 빨강) */
export function drawSelectionRing(ctx, x, y, radius, ally) {
  ctx.save();
  ctx.strokeStyle = ally ? 'rgba(90, 230, 110, 0.9)' : 'rgba(255, 80, 80, 0.9)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, radius + 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
