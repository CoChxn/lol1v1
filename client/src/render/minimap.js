// 미니맵 (3-7, 화면 쪽 기능, 게임 판정과 무관).
// - 오른쪽 아래 정사각형(SIZE). 맵 전체(벽·라인·진영 회복 범위)와 포탑·미니언·챔피언, 지금 화면에 보이는 범위를 그린다
// - 챔피언은 작은 초상화, 포탑은 포탑 그림 (UI-3). 안개 속 상대는 받은 상태에 없어서 그려지지 않는다.
//   죽은 챔피언은 그리지 않고, 귀환 중이면 깜빡인다
// - 클릭 처리는 input.js: 좌클릭 = 카메라 이동 (cameraControl), 우클릭 = 그 지점으로 이동 명령
//
// 좌표 변환(미니맵 ↔ 월드)은 순수 함수라 client/scripts/check.js에서 검사한다.
import { laneToWorld, RECALL } from '@lol1v1/shared';
import { drawFogLayer } from './fog.js';
import { drawGlyph, drawPortrait } from './icons.js';
import { UI, drawPanel } from './theme.js';

export const MINIMAP_SIZE = 220; // 픽셀
export const MINIMAP_MARGIN = 16; // 화면 끝에서 떨어진 거리
const PAD = 6; // 미니맵 테두리 안쪽 여유
const CHAMPION_R = 10; // 챔피언 초상화 반지름
const TURRET_SIZE = 16;

const TEAM = {
  blue: { fill: '#4a90ff', zone: 'rgba(60, 130, 255, 0.25)' },
  red: { fill: '#ff5a5a', zone: 'rgba(255, 70, 70, 0.25)' },
};

/** 화면 크기 → 미니맵 위치 { x, y, size } (화면 좌표, 왼쪽 위 모서리) */
export function minimapLayout(viewWidth, viewHeight, size = MINIMAP_SIZE, margin = MINIMAP_MARGIN) {
  return { x: viewWidth - margin - size, y: viewHeight - margin - size, size };
}

/** 맵을 미니맵 안에 넣는 배율과 시작점 (가로세로 비율 유지, 가운데 정렬) */
function fit(layout, map) {
  const inner = layout.size - PAD * 2;
  const scale = inner / Math.max(map.width, map.height);
  return {
    scale,
    ox: layout.x + PAD + (inner - map.width * scale) / 2,
    oy: layout.y + PAD + (inner - map.height * scale) / 2,
  };
}

/** 월드 좌표 → 미니맵 화면 좌표 */
export function worldToMinimap(layout, map, x, y) {
  const f = fit(layout, map);
  return { x: f.ox + x * f.scale, y: f.oy + y * f.scale };
}

/**
 * 화면 좌표 → 월드 좌표. 미니맵 밖이면 null
 * @param {boolean} [clamp]  true면 미니맵 밖이어도 가장 가까운 맵 안 지점 (끌기용)
 */
export function minimapToWorld(layout, map, sx, sy, clamp = false) {
  const inside = sx >= layout.x && sx <= layout.x + layout.size && sy >= layout.y && sy <= layout.y + layout.size;
  if (!inside && !clamp) return null;
  const f = fit(layout, map);
  const x = (sx - f.ox) / f.scale;
  const y = (sy - f.oy) / f.scale;
  return { x: Math.min(Math.max(x, 0), map.width), y: Math.min(Math.max(y, 0), map.height) };
}

/**
 * 미니맵 그리기 (화면 고정 좌표에서)
 * @param {object} camera  render/camera.js (지금 보이는 범위 표시)
 */
export function drawMinimap(ctx, layout, state, myId, camera, fogSources = null) {
  const map = state.map;
  if (!map) return;
  const P = (x, y) => worldToMinimap(layout, map, x, y);
  const f = fit(layout, map);
  const { x: lx, y: ly, size } = layout;

  ctx.save();
  // 바탕·테두리
  drawPanel(ctx, lx, ly, size, size, 2);
  ctx.beginPath();
  ctx.rect(lx + 2, ly + 2, size - 4, size - 4);
  ctx.clip();

  // 벽(맵 전체)과 라인 바닥
  const tl = P(0, 0);
  ctx.fillStyle = '#1d262c';
  ctx.fillRect(tl.x, tl.y, map.width * f.scale, map.height * f.scale);
  if (map.lane) {
    const { length, width } = map.lane;
    const corners = [
      laneToWorld(map, 0, -width / 2),
      laneToWorld(map, length, -width / 2),
      laneToWorld(map, length, width / 2),
      laneToWorld(map, 0, width / 2),
    ].map((c) => P(c.x, c.y));
    ctx.fillStyle = '#35553c';
    ctx.beginPath();
    corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
    ctx.closePath();
    ctx.fill();
  }

  // 진영 회복 범위
  for (const team of Object.keys(map.spawns ?? {})) {
    const s = P(map.spawns[team].x, map.spawns[team].y);
    ctx.fillStyle = TEAM[team]?.zone ?? 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.arc(s.x, s.y, Math.max(RECALL.fountainRadius * f.scale, 4), 0, Math.PI * 2);
    ctx.fill();
  }

  // 전장의 안개: 시야 밖을 어둡게 (유닛 점보다 먼저)
  if (fogSources) {
    const circles = fogSources.map((s) => {
      const p = P(s.x, s.y);
      return { x: p.x, y: p.y, r: s.r * f.scale };
    });
    drawFogLayer(ctx, 'minimap', { x: lx, y: ly, w: size, h: size }, circles, 0.55);
  }

  // 포탑: 팀 색 포탑 그림(어두운 테두리), 부서지면 회색 X
  for (const id in state.turrets ?? {}) {
    const t = state.turrets[id];
    const p = P(t.x, t.y);
    const h = 6;
    if (t.destroyed) {
      ctx.strokeStyle = '#888';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x - h, p.y - h);
      ctx.lineTo(p.x + h, p.y + h);
      ctx.moveTo(p.x + h, p.y - h);
      ctx.lineTo(p.x - h, p.y + h);
      ctx.stroke();
    } else {
      const s = TURRET_SIZE;
      drawGlyph(ctx, 'tower', p.x - s / 2 - 2, p.y - s / 2 - 2, s + 4, '#05080d');
      drawGlyph(ctx, 'tower', p.x - s / 2, p.y - s / 2, s, UI[t.team] ?? '#ccc');
    }
  }

  // 미니언: 작은 점
  for (const id in state.minions ?? {}) {
    const m = state.minions[id];
    const p = P(m.x, m.y);
    ctx.fillStyle = TEAM[m.team]?.fill ?? '#ccc';
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }

  // 내 이동 목적지 (우클릭 표시)
  const me = state.players?.[myId];
  if (me && !me.dead && me.target) {
    const a = P(me.x, me.y);
    const b = P(me.target.x, me.target.y);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.fillStyle = '#7dff7d';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // 지금 화면에 보이는 범위 (화면 네 모서리를 월드로)
  if (camera?.viewWidth) {
    const pts = [
      [0, 0],
      [camera.viewWidth, 0],
      [camera.viewWidth, camera.viewHeight],
      [0, camera.viewHeight],
    ].map(([sx, sy]) => {
      const w = camera.screenToWorld(sx, sy);
      return P(w.x, w.y);
    });
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    pts.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
    ctx.closePath();
    ctx.stroke();
  }

  // 챔피언: 동그란 초상화 (팀 색 테두리, 내 챔피언은 금색 테두리로 맨 위에). 죽으면 안 보임, 귀환 중이면 깜빡임
  const ids = Object.keys(state.players ?? {}).sort((a, b) => (a === myId) - (b === myId));
  const blinkOff = Math.floor(performance.now() / 250) % 2 === 1;
  for (const id of ids) {
    const c = state.players[id];
    if (c.dead) continue;
    if (c.recall && blinkOff) continue;
    const p = P(c.x, c.y);
    const circle = (radius) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    };
    circle(CHAMPION_R + 1.5);
    ctx.fillStyle = UI.edge;
    ctx.fill();
    ctx.save();
    circle(CHAMPION_R);
    ctx.clip();
    drawPortrait(ctx, c.team, p.x - CHAMPION_R, p.y - CHAMPION_R, CHAMPION_R * 2);
    ctx.restore();
    circle(CHAMPION_R);
    ctx.lineWidth = 2;
    ctx.strokeStyle = id === myId ? '#ffe066' : UI[c.team] ?? '#ccc';
    ctx.stroke();
  }
  ctx.restore();
}
