// 소환사 주문. 챔피언과 상관없이 모든 플레이어가 가진다. F = 점멸, D = 점화·회복·방어막·유체화 중 하나.
// - 입력: { type: 'summoner', slot: 'D' | 'F', x, y }  (x, y: 커서 위치)
// - 시전 시간이 없어 누르는 즉시 발동한다. 스킬 시전 중·평타 발사 직후에도 바로 쓸 수 있고, 진행 중인 스킬 시전은 끊지 않는다.
//
// 점멸(flash): 위치 지정 + 일반 발동(즉시) + 순간이동
// - 커서가 사거리 안이면 그 지점으로, 밖이면 커서 방향으로 사거리만큼
// - 벽 밖이면 가장 가까운 통로 안 지점, 다른 캐릭터 몸 안이면 바로 바깥으로 밀어냄
// - 이동 명령: 점멸 방향과 이동 방향의 각도 차이가 KEEP_MOVE_ANGLE 미만이면 유지, 아니면 멈춤
// - 평타 명령은 유지. 평타 선딜레이 중이면 그대로 진행하고, 점멸 뒤 사거리 밖이어도 그 평타는 취소되지 않음
//
// D 주문 (숫자와 규칙은 롤 위키, 2026-12 확인). 자세한 설명은 docs/SKILL_DESIGN.md 6번
// - 점화(ignite): 커서 근처의 보이는 적 챔피언에게 고정 피해를 나눠 준다 + 받는 회복 감소 + 시야가 밝혀짐.
//   대상이 없거나 사거리 밖이면 나가지 않는다 (쿨타임도 돌지 않음). 피해는 쓴 순간의 레벨로 정해진다
// - 회복(heal): 체력 회복 + 잠깐 이동속도 / 방어막(barrier): 보호막 / 유체화(ghost): 이동속도 + 유닛 통과
// - 기절·속박·밀어내기 중에도 쓸 수 있다 (순간이동인 점멸만 막힌다). 경직 중에는 모두 못 쓴다
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { clampToMap, resolveOverlap } from './movement.js';
import { isImmobile } from './cc.js';
import { addShield, heal } from './combat.js';
import { setEffect } from './effects.js';
import { setBuff } from './buffs.js';
import { addBurn, applyWounds } from './itemDamage.js';
import { byLevel, isChampion } from './itemUtil.js';
import { visibleSet } from './vision.js';

export const SUMMONER_SPELLS = {
  flash: {
    name: '점멸',
    cooldown: 300,
    queueTime: 0,
    targeting: { type: 'location', range: 400, outOfRange: 'maxRange' },
    activation: { type: 'normal', castTime: 0 },
    effects: [{ type: 'blink' }],
  },
  // [1레벨, 18레벨]은 그 사이를 고르게 오르는 값
  ignite: {
    name: '점화',
    cooldown: 180,
    range: 600, // 두 챔피언의 중심 거리
    cursorRadius: 200, // 커서에서 이 거리 안의 적 챔피언을 고른다
    duration: 5, // 회복 감소·시야 밝혀짐 시간 (초)
    damage: [70, 90, 110, 130, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375, 400, 425, 450, 475], // 레벨별 총 고정 피해
    ticks: 5, // 총 피해를 이 횟수로 나눠 준다
    firstTick: 0.25, // 첫 피해까지 (초)
    tickInterval: 1.056, // 그 뒤 피해 간격 (초)
  },
  heal: { name: '회복', cooldown: 240, heal: [80, 318], moveSpeed: 0.3, moveSpeedTime: 1 },
  barrier: { name: '방어막', cooldown: 180, shield: [100, 460], duration: 2.5 },
  ghost: { name: '유체화', cooldown: 240, moveSpeed: [0.24, 0.48], duration: 10 },
};

// D 칸에 고를 수 있는 주문
export const D_SUMMONERS = ['ignite', 'heal', 'barrier', 'ghost'];

// 기본 소환사 주문 배치 (화면에도 이 순서로 나온다)
export const DEFAULT_SUMMONERS = { D: 'ignite', F: 'flash' };

// 점멸 뒤 이동 명령을 유지할 최대 각도 (점멸 방향과 이동 방향의 차이)
export const KEEP_MOVE_ANGLE = Math.PI / 2;

const EPSILON = 1e-6;

/** 플레이어 소환사 주문 상태 초기값: { D: { spell: 'ignite', cooldown: 0 }, F: { spell: 'flash', cooldown: 0 } } */
export function createSummonerStates() {
  const states = {};
  for (const slot in DEFAULT_SUMMONERS) states[slot] = { spell: DEFAULT_SUMMONERS[slot], cooldown: 0 };
  return states;
}

export function getSummonerData(spellId) {
  return SUMMONER_SPELLS[spellId] ?? null;
}

/** 소환사 주문 가속을 반영한 쿨타임 (초): 쿨타임 × 100 / (100 + 소환사 주문 가속) */
export function summonerCooldown(player, data) {
  return (data.cooldown * 100) / (100 + Math.max(player.summonerHaste ?? 0, 0));
}

/** D 칸 주문을 바꾼다 (쿨타임은 0부터). 고를 수 없는 주문이면 아무 일도 없다 */
export function setSummonerD(player, spell) {
  if (!D_SUMMONERS.includes(spell)) return false;
  player.summoners = { ...player.summoners, D: { spell, cooldown: 0 } };
  return true;
}

/** 지금 상태 이상 때문에 쓸 수 없는 주문인지 (쿨타임은 보지 않는다) */
export function isSummonerBlocked(player, spell) {
  return !!player.stasis || (spell === 'flash' && isImmobile(player));
}

/** 매 틱 쿨타임 감소 */
export function tickSummonerCooldowns(player, dt) {
  for (const slot in player.summoners) {
    const st = player.summoners[slot];
    if (st.cooldown > 0) st.cooldown = Math.max(0, st.cooldown - dt);
  }
}

const CAST = { flash, ignite, heal: healSpell, barrier, ghost };

/** 소환사 주문 사용. 실제로 썼으면 true */
export function orderSummoner(player, players, slot, x, y, map, ctx) {
  const st = player.summoners?.[slot];
  const data = st && getSummonerData(st.spell);
  if (!data || player.hp <= 0 || st.cooldown > EPSILON || isSummonerBlocked(player, st.spell)) return false;

  if (CAST[st.spell](player, players, data, x, y, map, ctx) === false) return false; // 대상이 없음 (점화)
  if (!player.noCooldown) st.cooldown = summonerCooldown(player, data);
  return true;
}

/** 점화 대상: 커서 근처의 보이는 적 챔피언 중 커서에 가장 가까운 것 (사거리 밖이면 없음) */
function igniteTarget(player, units, data, x, y) {
  const visible = visibleSet({ players: units }, player.team);
  let best = null;
  let bestDist = Infinity;
  for (const u of Object.values(units)) {
    if (u.team === player.team || !isChampion(u) || u.hp <= 0 || u.targetable === false || !visible.has(u.id)) continue;
    if (Math.hypot(u.x - player.x, u.y - player.y) > data.range) continue;
    const d = Math.hypot(u.x - x, u.y - y);
    if (d <= data.cursorRadius && d < bestDist) {
      best = u;
      bestDist = d;
    }
  }
  return best;
}

function ignite(player, players, data, x, y, map, ctx) {
  const target = igniteTarget(player, ctx.units ?? players, data, x, y);
  if (!target) return false;
  const total = data.damage[Math.min(Math.max(player.level ?? 1, 1), data.damage.length) - 1];
  addBurn(target, 'ignite', { ownerId: player.id, summoner: 'ignite', type: 'true', raw: total / data.ticks, ticks: data.ticks, next: data.firstTick, interval: data.tickInterval });
  applyWounds(target, data.duration);
  target.revealed = Math.max(target.revealed ?? 0, data.duration);
}

function healSpell(player, players, data, x, y, map, ctx) {
  heal(player, byLevel(player, data.heal), ctx);
  setEffect(player, 'summonerHeal', { kind: 'mult', value: data.moveSpeed, duration: data.moveSpeedTime });
}

function barrier(player, players, data) {
  addShield(player, byLevel(player, data.shield), data.duration, { key: 'barrier' });
}

function ghost(player, players, data) {
  setEffect(player, 'ghost', { kind: 'percent', value: byLevel(player, data.moveSpeed), duration: data.duration });
  setBuff(player, 'summonerGhost', { remaining: data.duration }); // 유닛 통과 (itemPassive.js updateItemFlags)
}

function flash(player, players, data, x, y, map, ctx) {
  const fromX = player.x;
  const fromY = player.y;
  const dx = x - fromX;
  const dy = y - fromY;
  const len = Math.hypot(dx, dy);
  const dist = Math.min(len, data.targeting.range);
  const dirX = len > 0 ? dx / len : 1;
  const dirY = len > 0 ? dy / len : 0;

  const dest = clampToMap(fromX + dirX * dist, fromY + dirY * dist, player.pathingRadius, map);
  player.x = dest.x;
  player.y = dest.y;
  resolveOverlap(player, players, map, dirX, dirY);

  // 이동 명령: 점멸 방향과 비슷하면(각도 차이 KEEP_MOVE_ANGLE 미만) 유지, 아니면 멈춤
  if (player.target) {
    const mx = player.target.x - fromX;
    const my = player.target.y - fromY;
    const mlen = Math.hypot(mx, my);
    const cos = mlen > 0 && len > 0 ? (mx * dirX + my * dirY) / mlen : -1;
    if (!(cos > Math.cos(KEEP_MOVE_ANGLE) + EPSILON)) player.target = null;
  }

  // 평타 선딜레이 중이면: 이번 평타는 점멸 뒤 사거리 밖이어도 취소하지 않는다 (attack.js)
  if (player.attackWindup !== null) player.attackWindupKeepRange = true;

  ctx.events.push({ type: 'flash', sourceId: player.id, fromX, fromY, toX: player.x, toY: player.y });
}
