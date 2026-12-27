// 오른쪽 위 경기 정보 (UI-2, 롤 배치): 팀 킬 스코어 | 내 킬/데스 | 내 CS | 게임 시간. 그 아래 작은 글씨로 경기 방식·핑.
// 롤 1대1이면 양쪽 CS 진행(먼저 100개)을 한 줄 더 보여 준다. 판정은 shared/match.js
import { MATCH, matchRuleText } from '@lol1v1/shared';
import { drawGlyph } from './icons.js';
import { UI, uiFont, drawPanel, outlinedText } from './theme.js';

export const MATCH_HUD_W = 322;
const ROW = 38; // 첫 줄 높이
const CS_ROW = 24; // 롤 1대1의 CS 줄 높이
const DEV_PANEL = 285; // 개발자 모드의 오른쪽 스탯 패널 자리

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** 그릴 값. 전장의 안개: 안 보이는 상대도 공개 값(roster)으로 센다 */
export function matchHudInfo(state, myId) {
  const players = Object.values(state.roster ?? state.players ?? {});
  const team = (t) => {
    const p = players.find((q) => q.team === t);
    return { kills: p?.kills ?? 0, cs: p?.cs ?? 0 };
  };
  const me = players.find((p) => p.id === myId);
  const rule = state.match?.rule ?? 'free';
  return {
    rule,
    blue: team('blue'),
    red: team('red'),
    me: { kills: me?.kills ?? 0, deaths: me?.deaths ?? 0, cs: me?.cs ?? 0 },
    time: formatTime(state.time ?? 0),
    csTarget: rule === 'classic' ? MATCH.csTarget : null,
  };
}

/**
 * @param {object} state  그릴 상태 (온라인이면 가장 최근 상태)
 * @param {{ ping?: number|null, devMode?: boolean, canDevMode?: boolean }} opts
 * @returns {{ right: number, y: number }} 처치 알림을 놓을 자리 (오른쪽 끝, 위쪽)
 */
export function drawMatchHud(ctx, width, state, myId, { ping, devMode = false, canDevMode = false } = {}) {
  const info = matchHudInfo(state, myId);
  const h = ROW + (info.csTarget ? CS_ROW : 0);
  const x = width - MATCH_HUD_W;
  drawPanel(ctx, x, -4, MATCH_HUD_W + 6, h + 4, [0, 0, 0, 10]); // 화면 위·오른쪽 끝에 붙는다
  ctx.textBaseline = 'middle';
  const mid = ROW / 2 - 1;

  // 팀 킬 스코어
  ctx.font = uiFont(21, 800);
  ctx.textAlign = 'right';
  ctx.fillStyle = UI.blue;
  ctx.fillText(String(info.blue.kills), x + 42, mid + 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = UI.red;
  ctx.fillText(String(info.red.kills), x + 60, mid + 1);
  ctx.font = uiFont(14, 600);
  ctx.textAlign = 'center';
  ctx.fillStyle = UI.textDim;
  ctx.fillText(':', x + 51, mid);
  // 내 킬/데스, 내 CS, 시간
  ctx.fillStyle = UI.gold;
  for (const dx of [98, 180, 246]) ctx.fillRect(x + dx, 9, 1, ROW - 18);
  drawGlyph(ctx, 'sword', x + 109, mid - 7, 14, UI.goldBright);
  drawGlyph(ctx, 'minion', x + 191, mid - 7, 14, UI.goldBright);
  ctx.font = uiFont(14, 700);
  ctx.fillStyle = UI.text;
  ctx.textAlign = 'left';
  ctx.fillText(`${info.me.kills} / ${info.me.deaths}`, x + 129, mid + 1);
  ctx.fillText(String(info.me.cs), x + 211, mid + 1);
  ctx.textAlign = 'right';
  ctx.fillText(info.time, width - 14, mid + 1);

  if (info.csTarget) drawCsRace(ctx, x, ROW + CS_ROW / 2 - 4, info);

  // 아래 작은 글씨: 경기 방식 · 핑 · 개발자 모드
  const parts = [[matchRuleText(info.rule), UI.text]];
  if (ping !== undefined) parts.push([ping === null ? '핑 …' : `핑 ${ping}ms`, pingColor(ping)]);
  if (devMode) parts.push(['개발자 모드', UI.red]);
  else if (canDevMode) parts.push(['F2: 개발자 모드', UI.textDim]);
  ctx.font = uiFont(12, 600);
  ctx.textAlign = 'right';
  let right = width - 12;
  const y = h + 15;
  for (let i = parts.length - 1; i >= 0; i--) {
    outlinedText(ctx, parts[i][0], right, y, parts[i][1]);
    right -= ctx.measureText(parts[i][0]).width;
    if (i > 0) {
      outlinedText(ctx, ' · ', right, y, UI.textDim);
      right -= ctx.measureText(' · ').width;
    }
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  return { right: width - 12 - (devMode ? DEV_PANEL : 0), y: h + 34 };
}

/** 롤 1대1: 가운데에서 양쪽으로 차오르는 CS 막대 */
function drawCsRace(ctx, x, y, info) {
  const center = x + MATCH_HUD_W / 2;
  const barW = 92;
  ctx.font = uiFont(12, 700);
  for (const [side, dir] of [['blue', -1], ['red', 1]]) {
    const cs = info[side].cs;
    const bx = dir < 0 ? center - 22 - barW : center + 22;
    const fill = barW * Math.min(1, cs / info.csTarget);
    ctx.fillStyle = '#04070b';
    ctx.fillRect(bx, y - 4, barW, 8);
    ctx.fillStyle = UI[side];
    ctx.fillRect(dir < 0 ? bx + barW - fill : bx, y - 4, fill, 8);
    ctx.strokeStyle = UI.slotEdge;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, y - 3.5, barW - 1, 7);
    ctx.textAlign = dir < 0 ? 'right' : 'left';
    ctx.fillText(String(cs), dir < 0 ? bx - 7 : bx + barW + 7, y + 1);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = UI.textDim;
  ctx.font = uiFont(10, 600);
  ctx.fillText(`CS ${info.csTarget}`, center, y + 1);
}

/** 80 미만 초록, 150 미만 노랑, 그 이상 빨강 */
function pingColor(ping) {
  if (ping === null) return UI.textDim;
  return ping < 80 ? '#6fdc6f' : ping < 150 ? '#ffd84a' : '#ff6b6b';
}
