// Tab 점수판 (5-4, 화면 쪽 기능): Tab을 누르고 있는 동안 화면 가운데에 두 사람의 정보를 표로 보여 준다.
// - 위 파랑, 아래 빨강. 줄마다 초상화(챔피언 첫 글자), 챔피언 이름, 닉네임(내 줄 강조), 레벨, 킬/데스, CS, 골드
// - 골드는 내 것만 보인다 (롤처럼 상대 골드는 숨김)
// - 죽은 챔피언은 롤처럼 초상화가 회색이 되고 그 위에 부활까지 남은 초가 크게 보인다
// - 위쪽: 게임 시간, 승리 조건, 양쪽 포탑 상태
// scoreboardRows는 그리기와 분리된 순수 함수라 client/scripts/check.js에서 검사한다.
import { getChampion, matchRuleText, MATCH } from '@lol1v1/shared';

const TEAM_ORDER = ['blue', 'red'];
const COLORS = { blue: { main: '#4a90ff', text: '#9fc4ff' }, red: { main: '#ff5a5a', text: '#ffaaaa' } };

/** 표에 넣을 값 (파랑 먼저). 내 줄이 아니면 골드는 null(숨김) */
export function scoreboardRows(state, myId) {
  const players = Object.values(state.players ?? {});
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
      gold: mine ? Math.floor(p.gold ?? 0) : null,
      dead: !!p.dead,
      respawn: p.dead ? Math.max(0, Math.ceil(p.respawnTimer ?? 0)) : null,
    };
  });
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** 점수판 그리기 (화면 고정 좌표) */
export function drawScoreboard(ctx, width, height, state, myId) {
  const rows = scoreboardRows(state, myId);
  const w = 620;
  const rowH = 64;
  const headH = 64;
  const colH = 26;
  const h = headH + colH + rows.length * rowH + 16;
  const x = Math.round(width / 2 - w / 2);
  const y = Math.round(height / 2 - h / 2 - 40);

  ctx.save();
  ctx.fillStyle = 'rgba(10, 13, 20, 0.98)'; // 뒤의 부활 카운트다운 글자가 비치지 않게
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(138, 122, 80, 0.9)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

  // 위쪽: 게임 시간 · 승리 조건 · 포탑
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillStyle = '#eee';
  ctx.fillText(formatTime(state.time ?? 0), x + 18, y + 24);
  const rule = state.match?.rule ?? 'free';
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#b8a878';
  ctx.fillText(rule === 'classic' ? `${matchRuleText(rule)} · 퍼스트 블러드 / CS ${MATCH.csTarget} / 포탑 파괴` : matchRuleText(rule), x + 90, y + 24);
  ctx.textAlign = 'right';
  let tx = x + w - 18;
  for (const team of [...TEAM_ORDER].reverse()) {
    const t = Object.values(state.turrets ?? {}).find((tt) => tt.team === team);
    if (!t) continue;
    const label = `${team === 'blue' ? '파랑' : '빨강'} 포탑 ${t.destroyed ? '파괴' : '●'}`;
    ctx.fillStyle = t.destroyed ? '#777' : COLORS[team].text;
    ctx.fillText(label, tx, y + 24);
    tx -= ctx.measureText(label).width + 16;
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.beginPath();
  ctx.moveTo(x + 12, y + headH - 16);
  ctx.lineTo(x + w - 12, y + headH - 16);
  ctx.stroke();

  // 열 제목
  const cols = { level: x + 330, kd: x + 410, cs: x + 490, gold: x + 570 };
  const cy = y + headH + colH / 2 - 8;
  ctx.font = '12px sans-serif';
  ctx.fillStyle = '#8a96a8';
  ctx.textAlign = 'center';
  ctx.fillText('레벨', cols.level, cy);
  ctx.fillText('킬 / 데스', cols.kd, cy);
  ctx.fillText('CS', cols.cs, cy);
  ctx.fillText('골드', cols.gold, cy);

  // 줄
  rows.forEach((r, i) => {
    const ry = y + headH + colH + i * rowH;
    const mid = ry + rowH / 2 - 6;
    const c = COLORS[r.team] ?? COLORS.blue;
    // 팀 색 띠, 내 줄 강조
    ctx.fillStyle = r.mine ? 'rgba(255, 216, 74, 0.08)' : 'rgba(255, 255, 255, 0.03)';
    ctx.fillRect(x + 12, ry, w - 24, rowH - 12);
    ctx.fillStyle = c.main;
    ctx.fillRect(x + 12, ry, 4, rowH - 12);

    // 초상화: 챔피언 첫 글자. 죽으면 회색 + 부활까지 남은 초 (롤처럼)
    const px = x + 46;
    const pr = 21;
    ctx.beginPath();
    ctx.arc(px, mid, pr, 0, Math.PI * 2);
    ctx.fillStyle = r.dead ? '#3a3a3a' : c.main;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = r.mine ? '#ffd84a' : r.dead ? '#666' : '#111';
    ctx.stroke();
    ctx.textAlign = 'center';
    if (r.dead) {
      ctx.font = 'bold 20px sans-serif';
      ctx.fillStyle = '#fff';
      ctx.fillText(String(r.respawn), px, mid + 1);
    } else {
      ctx.font = 'bold 18px sans-serif';
      ctx.fillStyle = '#fff';
      ctx.fillText(r.champion.slice(0, 1), px, mid + 1);
    }

    // 챔피언 이름 · 닉네임
    ctx.textAlign = 'left';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = r.dead ? '#888' : r.mine ? '#ffe9a8' : '#e6e9ef';
    ctx.fillText(r.name, x + 80, mid - 9);
    ctx.font = '12px sans-serif';
    ctx.fillStyle = r.dead ? '#666' : c.text;
    ctx.fillText(r.champion, x + 80, mid + 11);

    // 값
    ctx.textAlign = 'center';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = r.dead ? '#888' : '#e6e9ef';
    ctx.fillText(String(r.level), cols.level, mid);
    ctx.fillText(`${r.kills} / ${r.deaths}`, cols.kd, mid);
    ctx.fillText(String(r.cs), cols.cs, mid);
    ctx.fillStyle = r.gold === null ? '#555' : '#ffd84a';
    ctx.fillText(r.gold === null ? '—' : String(r.gold), cols.gold, mid);
  });
  ctx.restore();
}
