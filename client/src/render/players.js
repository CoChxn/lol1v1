// 플레이어 그리기. 이전 상태와 현재 상태 사이를 보간해서 부드럽게 그린다.
import { drawOverhead } from './overhead.js';
import { drawCCBar } from './ccBar.js';

const TEAM_COLORS = {
  blue: { body: '#4a90ff', outline: '#cfe0ff' },
  red: { body: '#ff5a5a', outline: '#ffd0d0' },
};

/** 두 상태 사이의 플레이어 위치 (alpha: 0이면 prev, 1이면 curr) */
// 한 틱에 이보다 멀리 움직였으면 순간이동으로 보고 보간하지 않는다 (가장 빠른 이동도 한 틱에 수십 정도)
const TELEPORT_DISTANCE = 150;

export function lerpPlayerPos(prev, curr, alpha) {
  if (!prev) return { x: curr.x, y: curr.y };
  if (Math.hypot(curr.x - prev.x, curr.y - prev.y) > TELEPORT_DISTANCE) return { x: curr.x, y: curr.y };
  return {
    x: prev.x + (curr.x - prev.x) * alpha,
    y: prev.y + (curr.y - prev.y) * alpha,
  };
}

/**
 * @param {(wx: number, wy: number, fn: (x: number, y: number) => void) => void} [upright]
 *   화면이 회전되어 있어도 글자·바를 똑바로 그리기 위한 함수. fn에 그 지점의 그리기 좌표를 넘긴다
 */
const NO_ROTATION = (wx, wy, fn) => fn(wx, wy);

export function drawPlayers(ctx, prevState, state, alpha, myId, upright = NO_ROTATION) {
  for (const id in state.players) {
    drawBody(ctx, prevState, state, alpha, myId, id, upright);
  }
}

/** 머리 위 UI (닉네임·체력바·마나바·표식). 다른 어떤 것에도 가려지지 않도록 렌더러가 맨 마지막에 그린다 */
export function drawPlayerBars(ctx, prevState, state, alpha, myId, upright = NO_ROTATION) {
  for (const id in state.players) {
    const p = state.players[id];
    const { x, y } = lerpPlayerPos(prevState.players[id], p, alpha);
    upright(x, y, (ux, uy) => {
      if (p.dead) {
        // 죽어 있으면 체력바 대신 부활까지 남은 시간
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
        const label = `${p.name} · 부활 ${p.respawnTimer.toFixed(1)}`;
        ctx.strokeText(label, ux, uy - p.gameplayRadius - 12);
        ctx.fillStyle = '#ddd';
        ctx.fillText(label, ux, uy - p.gameplayRadius - 12);
        ctx.textAlign = 'start';
        return;
      }
      drawOverhead(ctx, p, ux, uy, id === myId);
      drawCCBar(ctx, p.cc, ux, uy - p.gameplayRadius - 48);
      drawMarks(ctx, p, ux, uy);
    });
  }
}

function drawBody(ctx, prevState, state, alpha, myId, id, upright) {
  const p = state.players[id];
  const { x, y } = lerpPlayerPos(prevState.players[id], p, alpha);
  const color = TEAM_COLORS[p.team];

  // 몸체는 게임플레이 반경(판정 크기)으로 그린다. 이동 충돌 반경은 그리지 않는다.
  const body = p.gameplayRadius;

  // 그림자 (화면 기준 아래쪽)
  upright(x, y, (ux, uy) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(ux, uy + body * 0.6, body * 0.9, body * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  // 죽어 있으면 회색 반투명
  if (p.dead) {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#777';
    ctx.strokeStyle = '#aaa';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, body, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }

  // 몸체
  ctx.fillStyle = color.body;
  ctx.strokeStyle = id === myId ? '#ffe066' : color.outline;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, body, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 경직(존야의 모래시계, 수호 천사): 금빛으로 굳는다
  if (p.stasis) {
    ctx.fillStyle = 'rgba(255, 205, 70, 0.75)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#fff0b0';
    ctx.beginPath();
    ctx.arc(x, y, body + 12, -Math.PI / 2, -Math.PI / 2 + (p.stasis.remaining / p.stasis.total) * Math.PI * 2);
    ctx.stroke();
  }
  // 주문 보호막(밴시의 장막 등): 얇은 막
  if (p.spellShield) {
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(190, 160, 255, 0.85)';
    ctx.fillStyle = 'rgba(190, 160, 255, 0.18)';
    ctx.beginPath();
    ctx.arc(x, y, body + 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

/** 캐릭터에 붙은 표식: 체력바 위쪽에 빛나는 구슬 + 남은 시간 */
function drawMarks(ctx, p, x, y) {
  drawMarkIcons(ctx, p.marks, x, y - p.gameplayRadius - (p.cc?.length ? 96 : 66)); // 군중 제어 표시와 겹치지 않게
}

/** 표식 아이콘 (빛나는 원 + 스킬 키·남은 시간). 챔피언·포탑이 같이 쓴다. top: 아이콘 중심 높이 */
export function drawMarkIcons(ctx, marks, x, top) {
  if (!marks?.length) return;
  marks.forEach((m, i) => {
    const mx = x + (i - (marks.length - 1) / 2) * 34;
    const pulse = 1 + 0.12 * Math.sin(performance.now() / 120);
    const r = 11 * pulse;
    const glow = ctx.createRadialGradient(mx, top, 0, mx, top, r * 1.8);
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    glow.addColorStop(0.4, 'rgba(255, 200, 80, 0.9)');
    glow.addColorStop(1, 'rgba(255, 160, 40, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(mx, top, r * 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.lineWidth = 3;
    const label = `${m.skill} ${m.remaining.toFixed(1)}`;
    ctx.strokeText(label, mx, top - 22);
    ctx.fillText(label, mx, top - 22);
    ctx.textAlign = 'start';
  });
}

/** [개발자 모드] 스킬 시전 중: 캐릭터 둘레에 차오르는 원 (overlays.js에서 그린다) */
export function drawCasting(ctx, p, x, y) {
  const c = p.casting;
  if (!c || !(c.total > 0)) return;
  const progress = Math.min(Math.max(1 - c.remaining / c.total, 0), 1);
  const r = p.gameplayRadius + 10;
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(190, 235, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
  ctx.stroke();
}
