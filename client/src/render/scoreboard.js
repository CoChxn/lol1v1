// Tab 점수판 (5-4, UI-4): Tab을 누르고 있는 동안 화면 가운데에 두 팀을 좌우로 나누어 보여 준다. 화면 쪽 기능.
// - 왼쪽 파랑, 오른쪽 빨강 (거울 배치). 바깥에서 가운데로: 초상화·레벨 | 닉네임·챔피언 이름과 아이템 6칸 | 킬/데스 | CS
//   (안개 속 상대의 아이템은 마지막으로 봤을 때의 것, shared/vision.js)
// - 죽은 챔피언은 롤처럼 초상화가 회색이 되고 그 위에 부활까지 남은 초가 크게 보인다
// - 위쪽: 팀 킬 스코어, 게임 시간, 경기 방식. 롤 1대1이면 맨 아래에 승리 조건
// scoreboardRows는 그리기와 분리된 순수 함수라 client/scripts/check.js에서 검사한다.
import { drawPortrait, drawItemTile } from './icons.js';
import { formatTime } from './matchHud.js';
import { UI, uiFont, drawPanel, outlinedText } from './theme.js';
import { getChampion, matchRuleText, MATCH, SHOP } from '@lol1v1/shared';

const TEAM_ORDER = ['blue', 'red'];
const W = 940;
const HEAD = 70; // 킬 스코어·시간
const TITLE = 26; // 열 제목
const ROW = 92;
const FOOT = 26; // 승리 조건 (롤 1대1)
const ROW_GAP = 6;
// 바깥쪽 끝에서 잰 가로 위치
const COL = { portrait: 26, name: 104, kd: 371, cs: 438 };
const PORTRAIT = 62;
const SLOT = 34;
const SLOT_GAP = 4;
const ROW_COLORS = { blue: ['rgba(38, 84, 150, 0.6)', 'rgba(20, 40, 70, 0.25)'], red: ['rgba(140, 40, 46, 0.6)', 'rgba(70, 24, 30, 0.25)'] };

/** 표에 넣을 값 (파랑 먼저) */
export function scoreboardRows(state, myId) {
  // 전장의 안개: 안 보이는 상대도 공개 값(roster)으로 보여 준다 (롤 점수판처럼)
  const players = Object.values(state.roster ?? state.players ?? {});
  players.sort((a, b) => TEAM_ORDER.indexOf(a.team) - TEAM_ORDER.indexOf(b.team));
  return players.map((p) => {
    const mine = p.id === myId;
    return {
      id: p.id,
      team: p.team,
      mine,
      champion: getChampion(p.championId)?.name ?? p.championId ?? '',
      name: p.name ?? '',
      level: p.level ?? 1,
      kills: p.kills ?? 0,
      deaths: p.deaths ?? 0,
      cs: p.cs ?? 0,
      items: p.items ?? [],
      dead: !!p.dead,
      respawn: p.dead ? Math.max(0, Math.ceil(p.respawnTimer ?? 0)) : null,
    };
  });
}

function text(ctx, value, x, y, font, color, align = 'center') {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

/** 점수판 그리기 (화면 고정 좌표). 창이 좁으면 전체를 줄인다 */
export function drawScoreboard(ctx, width, height, state, myId) {
  const rows = scoreboardRows(state, myId);
  const teams = Object.fromEntries(TEAM_ORDER.map((t) => [t, rows.filter((r) => r.team === t)]));
  const lines = Math.max(1, teams.blue.length, teams.red.length);
  const rule = state.match?.rule ?? 'free';
  const classic = rule === 'classic';
  const h = HEAD + TITLE + lines * (ROW + ROW_GAP) + 8 + (classic ? FOOT : 0);
  const scale = Math.min(1, (width - 20) / W);

  ctx.save();
  ctx.globalAlpha = 1; // 앞에서 바뀐 투명도와 상관없이 또렷하게
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fillRect(0, 0, width, height);
  // 여기부터 점수판 안 좌표 (왼쪽 위가 0, 0). 바탕이 불투명해서 뒤의 부활 카운트다운 글자가 비치지 않는다
  ctx.translate(Math.round(width / 2 - (W * scale) / 2), Math.round(height / 2 - (h * scale) / 2 - 40));
  ctx.scale(scale, scale);
  drawPanel(ctx, 0, 0, W, h, 3);
  ctx.textBaseline = 'middle';

  // 위쪽: 팀 이름, 킬 스코어, 시간, 경기 방식
  const mid = W / 2;
  const kills = (team) => String(teams[team].reduce((sum, r) => sum + r.kills, 0));
  text(ctx, formatTime(state.time ?? 0), mid, 27, uiFont(20, 800), UI.text);
  text(ctx, matchRuleText(rule), mid, 49, uiFont(12, 500), UI.textDim);
  text(ctx, kills('blue'), mid - 90, 37, uiFont(36, 800), UI.blue);
  text(ctx, kills('red'), mid + 90, 37, uiFont(36, 800), UI.red);
  text(ctx, '파랑 팀', 20, 37, uiFont(16, 700), UI.blue, 'left');
  text(ctx, '빨강 팀', W - 20, 37, uiFont(16, 700), UI.red, 'right');
  ctx.fillStyle = UI.gold;
  ctx.fillRect(14, HEAD, W - 28, 1);
  ctx.fillRect(mid, HEAD + 8, 1, TITLE + lines * (ROW + ROW_GAP) - 8);

  for (const team of TEAM_ORDER) {
    // 바깥쪽 끝에서 잰 거리 → 가로 위치 (빨강은 거울처럼 뒤집힌다)
    const at = (d) => (team === 'blue' ? d : W - d);
    const itemsW = SHOP.slots * SLOT + (SHOP.slots - 1) * SLOT_GAP;
    const title = (label, d) => text(ctx, label, at(d), HEAD + TITLE - 11, uiFont(12, 500), UI.textDim);
    title('아이템', COL.name + itemsW / 2);
    title('킬 / 데스', COL.kd);
    title('CS', COL.cs);
    teams[team].forEach((r, i) => drawRow(ctx, r, at, HEAD + TITLE + i * (ROW + ROW_GAP)));
  }

  if (classic) text(ctx, `승리 조건: 퍼스트 블러드 · CS ${MATCH.csTarget} · 포탑 파괴 중 먼저 하면 승리`, mid, h - FOOT / 2 - 3, uiFont(12, 500), UI.textDim);
  ctx.restore();
}

function drawRow(ctx, r, at, y) {
  const blue = r.team === 'blue';
  const boxX = (d, size) => (blue ? at(d) : at(d) - size); // 바깥쪽 끝이 d인 상자의 왼쪽
  // 바탕과 팀 색 띠
  const inner = W / 2 - 6;
  const g = ctx.createLinearGradient(at(12), 0, at(inner), 0);
  g.addColorStop(0, ROW_COLORS[r.team][0]);
  g.addColorStop(1, ROW_COLORS[r.team][1]);
  ctx.fillStyle = g;
  ctx.fillRect(boxX(12, inner - 12), y, inner - 12, ROW);
  ctx.fillStyle = UI[r.team];
  ctx.fillRect(boxX(12, 4), y, 4, ROW);

  // 초상화와 레벨. 죽으면 회색 + 부활까지 남은 초
  const px = boxX(COL.portrait, PORTRAIT);
  const py = y + 11;
  const cx = px + PORTRAIT / 2;
  drawPortrait(ctx, r.team, px, py, PORTRAIT, r.dead);
  ctx.lineWidth = 2;
  ctx.strokeStyle = r.mine ? '#ffe066' : UI[r.team];
  ctx.strokeRect(px, py, PORTRAIT, PORTRAIT);
  if (r.dead) {
    ctx.font = uiFont(28, 800);
    ctx.textAlign = 'center';
    outlinedText(ctx, String(r.respawn), cx, py + PORTRAIT / 2 - 2, '#fff', 5);
  }
  ctx.beginPath();
  ctx.arc(cx, py + PORTRAIT, 12, 0, Math.PI * 2);
  ctx.fillStyle = UI.bgTop;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = UI.goldBright;
  ctx.stroke();
  text(ctx, String(r.level), cx, py + PORTRAIT + 1, uiFont(12, 700), '#fff');

  // 닉네임(내 것은 금빛)과 챔피언 이름, 그 아래 아이템
  const align = blue ? 'left' : 'right';
  text(ctx, r.name, at(COL.name), y + 23, uiFont(16, 700), r.mine ? '#ffe9a8' : UI.text, align);
  const nameW = ctx.measureText(r.name).width;
  text(ctx, r.champion, at(COL.name + nameW + 8), y + 24, uiFont(12, 500), UI.textDim, align);
  for (let i = 0; i < SHOP.slots; i++) drawItemTile(ctx, r.items[i], boxX(COL.name + i * (SLOT + SLOT_GAP), SLOT), y + 44, SLOT);

  text(ctx, `${r.kills} / ${r.deaths}`, at(COL.kd), y + ROW / 2, uiFont(20, 700), UI.text);
  text(ctx, String(r.cs), at(COL.cs), y + ROW / 2, uiFont(20, 700), UI.text);
}
