// Canvas 2D 렌더러. 게임 상태를 읽어서 그리기만 하고, 상태를 바꾸지 않는다.
import { drawZones } from './zones.js';
import { createItemFx } from './itemFx.js';
import { createCamera } from './camera.js';
import { drawArena, WALL_THICKNESS } from './arena.js';
import { drawPlayers, drawPlayerBars, lerpPlayerPos } from './players.js';
import { createClickMarker } from './clickMarker.js';
import { drawProjectiles } from './projectiles.js';
import { drawTurrets, drawTurretBars, drawTurretWarnings, drawTurretDebug } from './turrets.js';
import { drawMinions, drawMinionBars, drawMinionDebug } from './minions.js';
import { drawRangeRing } from './rangeRing.js';
import { createDamageNumbers } from './damageNumbers.js';
import { drawSkillIndicator } from './skillIndicator.js';
import { drawHud } from './hud.js';
import { createFlashEffects } from './flashEffect.js';
import { createPlateEffects } from './plateEffect.js';
import { drawRecallEffects, drawRecallBars, createRecallArrivals } from './recall.js';
import { drawHomeguard } from './homeguard.js';
import { drawMinimap, minimapLayout, minimapToWorld } from './minimap.js';
import { drawMatchHud } from './matchHud.js';
import { drawScoreboard } from './scoreboard.js';
import { targetInfo, drawTargetPanel } from './targetPanel.js';
import { drawWorldFog } from './fog.js';
import { visionSources } from '@lol1v1/shared';
import { matchRuleText, MATCH } from '@lol1v1/shared';
import { createBanner } from './banner.js';
import { drawDebugOverlays, drawOverlayLegend } from './debug/overlays.js';
import { drawInfoPanel, drawModeBadge, drawTimeBanner } from './debug/infoPanel.js';
import { createCombatLog } from './debug/combatLog.js';
import { drawCameraDebug } from './debug/cameraDebug.js';

const MAX_PIXEL_RATIO = 2; // 이보다 촘촘하게는 그리지 않는다 (성능)

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const camera = createCamera(WALL_THICKNESS + 40);
  const clickMarker = createClickMarker();
  const damageNumbers = createDamageNumbers();
  const flashEffects = createFlashEffects();
  const plateEffects = createPlateEffects();
  const itemFx = createItemFx();
  const recallArrivals = createRecallArrivals();
  const combatLog = createCombatLog();
  const banner = createBanner();
  let minimapMap = null; // 마지막으로 미니맵에 그린 맵 (클릭 판정용)

  // FPS 측정용
  let frames = 0;
  let fps = 0;
  let fpsTimer = performance.now();

  // 화면 크기: 좌표는 모두 창 크기(CSS 픽셀) 기준이고, 고해상도 화면(레티나 등)에서는 캔버스만 ratio배 촘촘하게 그린다
  const view = { width: 0, height: 0, ratio: 1 };
  function resize() {
    view.width = window.innerWidth;
    view.height = window.innerHeight;
    view.ratio = Math.min(Math.max(window.devicePixelRatio || 1, 1), MAX_PIXEL_RATIO);
    canvas.width = Math.round(view.width * view.ratio);
    canvas.height = Math.round(view.height * view.ratio);
    canvas.style.width = `${view.width}px`;
    canvas.style.height = `${view.height}px`;
    camera.setViewport(view.width, view.height, view.ratio);
  }
  window.addEventListener('resize', resize);
  resize();

  /**
   * @param {object} prevState  직전 틱 상태
   * @param {object} state  현재 틱 상태
   * @param {number} alpha  두 틱 사이 진행 비율(0~1)
   * @param {string} myId  내 플레이어 ID (카메라가 따라감)
   * @param {object} [ui]  화면 상태 { attackMoveMode, devMode, time: { paused, scale }, aim: { skill, x, y }, cameraControl, net }
 *   net: 온라인 보간 정보 (개발자 모드 표시용)
 *   ping: 온라인 핑(ms, 아직 없으면 null). undefined면 표시하지 않음 (연습 모드)
 *   notice: 화면 위쪽에 계속 띄울 안내 (재접속 관련, 없으면 null)
 *   hud: 하단 HUD에 쓸 내 챔피언 (온라인: 가장 최근에 받은 상태. 없으면 그리는 상태의 나)
   */
  function render(prevState, state, alpha, myId, ui = {}) {
    frames++;
    const now = performance.now();
    if (now - fpsTimer >= 1000) {
      fps = frames;
      frames = 0;
      fpsTimer = now;
    }

    // 배경(맵 바깥)
    ctx.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, view.width, view.height);

    // 카메라: 내 캐릭터 위치(보간된 값)를 따라간다
    const me = state.players[myId];
    const focus = me ? lerpPlayerPos(prevState.players[myId], me, alpha) : state.map.spawns.blue;
    if (ui.cameraControl) ui.cameraControl.update(focus, me?.team, state.map);
    else camera.lookAt(focus.x, focus.y, state.map.width, state.map.height);

    // 화면이 회전되어 있어도 글자·바를 똑바로: 그 월드 지점에서 회전 없이(확대만) 그린다
    const upright = (wx, wy, fn) => {
      const sp = camera.worldToScreen(wx, wy);
      ctx.save();
      const k = view.ratio;
      ctx.setTransform(camera.zoom * k, 0, 0, camera.zoom * k, sp.x * k, sp.y * k);
      fn(0, 0);
      ctx.restore();
    };

    // 월드
    camera.apply(ctx);
    drawArena(ctx, state.map);
    // 전장의 안개: 우리 팀 시야 밖 땅을 어둡게 (유닛보다 먼저 그려서 유닛은 밝게). 시야 전체 보기면 없음
    const fogSources = me && !ui.fogOff ? visionSources(state, me.team) : null;
    if (fogSources) drawWorldFog(ctx, camera, view.width, view.height, fogSources);
    // 사거리 원: 어택땅 모드일 때 (LoL처럼)
    if (me && ui.attackMoveMode) drawRangeRing(ctx, me, focus.x, focus.y, true);
    if (me && ui.aim) drawSkillIndicator(ctx, me, focus.x, focus.y, ui.aim);
    drawTurrets(ctx, state);
    if (ui.devMode) drawTurretDebug(ctx, state, me?.gameplayRadius ?? 0, upright);
    else drawTurretWarnings(ctx, state, me, focus);
    drawZones(ctx, state, me?.team);
    clickMarker.draw(ctx);
    drawMinions(ctx, prevState, state, alpha);
    if (ui.devMode) drawMinionDebug(ctx, prevState, state, alpha);
    drawHomeguard(ctx, prevState, state, alpha); // 민병대 발밑 효과
    drawRecallEffects(ctx, prevState, state, alpha); // 귀환 중 발밑 효과 (몸 아래)
    drawPlayers(ctx, prevState, state, alpha, myId, upright);
    if (ui.devMode) drawDebugOverlays(ctx, prevState, state, alpha, upright);
    drawProjectiles(ctx, prevState, state, alpha);
    itemFx.draw(ctx);
    plateEffects.draw(ctx);
    flashEffects.draw(ctx);
    recallArrivals.draw(ctx);
    damageNumbers.draw(ctx, upright);
    // 체력바는 무조건 맨 앞: 월드의 다른 모든 것(몸체·투사체·효과·피해 숫자) 다음에 그린다
    drawTurretBars(ctx, state, upright);
    drawMinionBars(ctx, prevState, state, alpha, upright);
    drawPlayerBars(ctx, prevState, state, alpha, myId, upright);
    drawRecallBars(ctx, prevState, state, alpha, upright);

    // 화면 고정 UI
    ctx.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
    // 하단 HUD: 온라인이면 가장 최근에 받은 내 상태(ui.hud) — 쿨타임·마나가 보간 지연 없이 보인다
    const hudMe = ui.hud ?? me;
    if (hudMe) drawHud(ctx, view.width, view.height, hudMe);
    // 위쪽 경기 정보: 시간·킬 스코어·승리 조건 진행 (5-2). 온라인이면 가장 최근 상태
    drawMatchHud(ctx, view.width, ui.matchState ?? state);
    // 미니맵 (오른쪽 아래)
    minimapMap = state.map;
    drawMinimap(ctx, minimapLayout(view.width, view.height), state, myId, camera, fogSources);
    banner.draw(ctx, view.width);
    if (ui.notice) drawNotice(ctx, view.width, ui.notice);
    if (ui.countdown) drawStartCountdown(ctx, view.width, view.height, ui.countdown);
    if (me?.dead) drawRespawnCountdown(ctx, view.width, view.height, me);
    // Tab 점수판 (5-4): 누르고 있는 동안, 다른 화면 고정 UI 위에
    if (ui.scoreboard) drawScoreboard(ctx, view.width, view.height, ui.matchState ?? state, myId);
    // 대상 정보창 (왼쪽 위. 개발자 모드면 정보 패널 아래)
    let panelY = 10;
    if (ui.devMode) panelY = drawInfoPanel(ctx, state, myId, { fps, combatLog, net: ui.net }) + 8;
    if (ui.targetId) drawTargetPanel(ctx, 10, panelY, targetInfo(ui.matchState ?? state, ui.targetId, myId));
    if (ui.devMode) {
      drawOverlayLegend(ctx, view.width, view.height);
      if (ui.cameraControl) drawCameraDebug(ctx, camera, ui.cameraControl.status());
      if (ui.time) drawTimeBanner(ctx, view.width, state, ui.time);
    }
    drawModeBadge(ctx, view.width, ui.devMode);
    // 개발자 모드면 오른쪽 스탯 패널(폭 270)에 가리지 않게 그 왼쪽에
    if (ui.ping !== undefined) drawPing(ctx, ui.devMode ? view.width - 285 : view.width, ui.ping);
  }

  /** 화면 좌표가 미니맵 위면 그 월드 좌표, 아니면 null (clamp: 미니맵 밖이어도 가장 가까운 지점) */
  function pickMinimap(sx, sy, clamp = false) {
    if (!minimapMap) return null;
    return minimapToWorld(minimapLayout(view.width, view.height), minimapMap, sx, sy, clamp);
  }

  return { render, pickMinimap, camera, clickMarker, damageNumbers, combatLog, flashEffects, plateEffects, itemFx, recallArrivals, banner };
}

/** 시작 카운트다운 (5-1): 가운데 큰 숫자와 "파랑 닉네임 vs 빨강 닉네임" */
function drawStartCountdown(ctx, width, height, { remaining, players, rule }) {
  const byTeam = (team) => Object.values(players ?? {}).find((p) => p.team === team)?.name ?? '';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 닉네임 vs 닉네임
  // 화면 위쪽에 둔다 (가운데의 내 챔피언을 가리지 않게)
  const cy = Math.round(height * 0.16);
  ctx.font = 'bold 26px sans-serif';
  const vs = '  vs  ';
  const blue = byTeam('blue');
  const red = byTeam('red');
  const wBlue = ctx.measureText(blue).width;
  const wVs = ctx.measureText(vs).width;
  const wRed = ctx.measureText(red).width;
  let x = width / 2 - (wBlue + wVs + wRed) / 2;
  ctx.textAlign = 'left';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
  for (const [text, color, w] of [[blue, '#6fa8ff', wBlue], [vs, '#ddd', wVs], [red, '#ff7a7a', wRed]]) {
    ctx.strokeText(text, x, cy);
    ctx.fillStyle = color;
    ctx.fillText(text, x, cy);
    x += w;
  }
  // 남은 초 (3 → 2 → 1). 각 숫자가 나타날 때 크게 시작해서 줄어든다
  const n = Math.ceil(remaining);
  const frac = n - remaining; // 이 숫자가 보인 지 얼마나 지났는지 (0 → 1)
  const size = Math.round(120 - 30 * frac);
  ctx.textAlign = 'center';
  ctx.font = `bold ${size}px sans-serif`;
  ctx.lineWidth = 8;
  ctx.strokeText(String(n), width / 2, cy + 95);
  ctx.fillStyle = `rgba(255, 216, 74, ${1 - 0.4 * frac})`;
  ctx.fillText(String(n), width / 2, cy + 95);
  // 승리 조건 (5-2)
  ctx.font = 'bold 16px sans-serif';
  ctx.lineWidth = 3;
  const ruleText = rule === 'classic' ? `${matchRuleText(rule)} · 퍼스트 블러드 / CS ${MATCH.csTarget} / 포탑 파괴 중 먼저 하면 승리` : `${matchRuleText(rule)} · 승리 조건 없음`;
  ctx.strokeText(ruleText, width / 2, cy + 140);
  ctx.fillStyle = '#ffe9a8';
  ctx.fillText(ruleText, width / 2, cy + 140);
  ctx.font = '15px sans-serif';
  ctx.fillStyle = '#ccd';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.lineWidth = 3;
  ctx.strokeText('곧 시작합니다 · 스킬 찍기(Alt+Q/W/E/R)는 지금 할 수 있어요', width / 2, cy + 172);
  ctx.fillText('곧 시작합니다 · 스킬 찍기(Alt+Q/W/E/R)는 지금 할 수 있어요', width / 2, cy + 172);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

/** 내가 죽어 있을 때 화면을 어둡게 하고 부활까지 남은 시간을 크게 보여 준다 */
function drawRespawnCountdown(ctx, width, height, me) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillStyle = '#ddd';
  ctx.fillText('부활까지', width / 2, height / 2 - 40);
  ctx.font = 'bold 56px sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText(String(Math.ceil(me.respawnTimer)), width / 2, height / 2 + 10);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

/** 온라인: 핑(ms) 표시 (right 기준 오른쪽 위, 모드 표시 아래). 80 미만 초록, 150 미만 노랑, 그 이상 빨강 */
function drawPing(ctx, width, ping) {
  const text = ping === null ? '핑 …' : `핑 ${ping}ms`;
  const color = ping === null ? '#aaa' : ping < 80 ? '#6fdc6f' : ping < 150 ? '#ffd84a' : '#ff6b6b';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 16;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(width - 10 - w, 42, w, 22);
  ctx.fillStyle = color;
  ctx.fillText(text, width - 18, 53);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

/** 화면 위쪽 가운데 계속 떠 있는 안내 (예: 재접속 대기) */
function drawNotice(ctx, width, text) {
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 40;
  ctx.fillStyle = 'rgba(90, 20, 20, 0.85)';
  ctx.fillRect(width / 2 - w / 2, 82, w, 36); // 위쪽 경기 정보(5-2) 아래
  ctx.fillStyle = '#fff';
  ctx.fillText(text, width / 2, 100);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}
