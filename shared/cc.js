// 군중 제어(CC): 기절·속박·밀어내기 (둔화는 effects.js).
//
// | 종류      | 이동 | 평타 | 스킬                | 점멸 | 귀환 |
// | stun      |  ✕  |  ✕  | ✕                  |  ✕  | 끊김 |
// | root      |  ✕  |  ○  | ○ (순간이동 스킬 ✕) |  ✕  | 끊김 |
// | knockback | 밀림 |  ✕  | ✕                  |  ✕  | 끊김 |
//
// - 대상: 챔피언·미니언 (포탑은 걸리지 않는다). 죽으면 모두 사라진다
// - 이미 시전 중인 스킬은 끊기지 않고 끝까지 나간다. 평타 선딜레이는 끊기고 공격 타이머가 0이 된다 (기절·밀어내기)
// - 하던 이동·평타 명령은 남아 있어 풀리면 이어 간다.
//   막힌 동안 새로 누른 명령은 마지막 것 하나만 저장했다가 풀리는 틱에 실행한다 (commands.js)
// - 강인함(tenacity, 0~1): 기절·속박 시간을 줄인다. 원래 시간이 minDuration보다 길면 그 아래로는 줄지 않는다.
//   밀어내기는 줄이지 못한다
// - 같은 종류가 겹치면 더 오래 남은 쪽. 밀어내기는 새로 맞은 것이 이전 것을 덮어쓴다
// - 밀어내기: 정해진 방향으로 distance만큼 duration초에 걸쳐 일정하게 밀린다. 벽·포탑에 닿으면 거기서 멈추고
//   (남은 시간은 그대로 행동 불가), 다른 유닛은 통과한다. 끝났을 때 겹치면 밖으로 밀어낸다
//
// unit.cc: [{ kind, remaining, total, dirX?, dirY?, speed? }] 종류마다 최대 하나.
// unit은 update에서 복사한 객체라 직접 바꿔도 된다. (cc 배열과 그 안의 객체는 새로 만들어 교체한다)
import { cancelWindup } from './attack.js';
import { cancelRecall } from './recall.js';
import { clampToMap, resolveOverlap } from './movement.js';

export const CC = {
  minDuration: 0.3, // 강인함으로 줄여도 이보다 짧아지지 않는다 (초)
  knockbackTime: 0.5, // 밀어내기 기본 시간 (초). 스킬 데이터의 duration으로 바꿀 수 있다
};

export const CC_KINDS = ['stun', 'root', 'knockback'];

const EPSILON = 1e-6;

export function hasCC(unit, kind) {
  return !!unit.cc?.some((c) => c.kind === kind);
}

/** 아무 행동도 할 수 없는지 (기절·밀어내기, 경직: itemPassive.js) */
export function isDisabled(unit) {
  return !!unit.stasis || hasCC(unit, 'stun') || hasCC(unit, 'knockback');
}

/** 스스로 움직일 수 없는지 (기절·속박·밀어내기). 순간이동 스킬과 점멸도 막힌다 */
export function isImmobile(unit) {
  return !!unit.stasis || !!unit.cc?.length;
}

/** 강인함을 적용한 시간 */
export function ccDuration(duration, tenacity = 0) {
  const t = Math.min(Math.max(tenacity, 0), 1);
  return Math.max(duration * (1 - t), Math.min(duration, CC.minDuration));
}

/**
 * CC 걸기
 * @param {object} cc  { kind: 'stun' | 'root', duration } 또는 { kind: 'knockback', distance, dirX, dirY, duration? }
 * @returns {boolean} 걸렸는지
 */
export function applyCC(target, cc, ctx) {
  if (!target.cc || target.dead || target.stasis || target.hp <= 0 || !CC_KINDS.includes(cc.kind)) return false;
  let next;
  if (cc.kind === 'knockback') {
    const len = Math.hypot(cc.dirX, cc.dirY);
    const total = cc.duration ?? CC.knockbackTime;
    if (!(total > 0) || !(cc.distance >= 0) || !(len > 0)) return false;
    next = { kind: 'knockback', remaining: total, total, dirX: cc.dirX / len, dirY: cc.dirY / len, speed: cc.distance / total };
  } else {
    const total = ccDuration(cc.duration, target.tenacity);
    if (!(total > 0)) return false;
    next = { kind: cc.kind, remaining: total, total };
    const old = target.cc.find((c) => c.kind === cc.kind);
    if (old && old.remaining >= total) next = old;
  }
  target.cc = [...target.cc.filter((c) => c.kind !== cc.kind), next];
  if (cc.kind !== 'root') {
    if (target.unitType === 'minion') {
      target.windupTimer = null;
      target.windupTargetId = null;
      target.attackTimer = 0;
      target.attackTimerTotal = 0;
    } else cancelWindup(target, true);
  }
  if (target.recall) cancelRecall(target, ctx);
  return true;
}

/**
 * 밀려남과 남은 시간 (매 틱, 이동 단계 뒤 · 이번 틱 적중 전)
 * 적중으로 걸린 CC는 다음 틱부터 정해진 시간만큼 막는다.
 */
export function updateCC(unit, bodies, map, dt) {
  if (!unit.cc?.length) return;
  let landed = null;
  unit.cc = unit.cc
    .map((c) => {
      const next = { ...c, remaining: c.remaining - dt };
      if (c.kind !== 'knockback') return next;
      if (c.speed > 0) {
        const len = c.speed * Math.min(dt, c.remaining);
        const x = unit.x + c.dirX * len;
        const y = unit.y + c.dirY * len;
        const p = clampToMap(x, y, unit.pathingRadius, map);
        unit.x = p.x;
        unit.y = p.y;
        if (Math.hypot(p.x - x, p.y - y) > EPSILON) next.speed = 0; // 벽·포탑에 닿음
      }
      if (next.remaining <= EPSILON) landed = c;
      return next;
    })
    .filter((c) => c.remaining > EPSILON);
  if (landed) resolveOverlap(unit, bodies, map, landed.dirX, landed.dirY);
}
