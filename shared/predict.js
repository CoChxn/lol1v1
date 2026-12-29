// 이동 예측 (온라인 반응 빠르게 2단계). 클라이언트가 내 챔피언의 위치만 앞서 계산할 때 쓴다.
// 판정은 언제나 서버가 한다. 여기서 계산한 위치는 화면에만 쓰이고 서버로 보내지 않는다.
//
// - 받은 상태에서 시작해, 서버가 아직 처리하지 않은 내 명령을 넣으며 duration초만큼 진행한다
// - 명령 처리·이동은 게임과 같은 함수(commands.js, movement.js)를 그대로 쓴다. 기절·속박·시전 중에는 똑같이 멈춘다
// - 평타: 사거리까지 걸어가서 멈추는 것만 계산한다 (발사·피해는 서버 결과를 기다린다)
// - 점멸·순간이동 스킬: 계산하지 않는다. 서버 결과가 올 때까지 제자리에서 기다리거나 가던 길을 간다
// - 다른 유닛은 받은 상태의 자리에 그대로 있다고 본다
import { TICK_DT } from './constants.js';
import { movePlayer, setMoveTarget } from './movement.js';
import { attackRange, canAttack, computeWindup, edgeDistance, updateAttackMove } from './attack.js';
import { runQueuedCommands, submitCommand } from './commands.js';
import { isMobilitySkill, tickSkillCooldowns } from './skills.js';
import { isDisabled, updateCC } from './cc.js';
import { getChampion } from './champions/index.js';

const EPSILON = 1e-6;

/** 예측에 넣는 명령. 나머지(점멸, 귀환, 상점 등)는 서버 결과를 기다린다 */
export const PREDICTED_INPUTS = ['move', 'attackMove', 'attack', 'stop', 'cast'];

/** 지금 이 챔피언을 예측할 수 있는 상태인지 */
export function canPredict(state, id) {
  const p = state?.players?.[id];
  return !!p && !p.dead && p.hp > 0 && !(state.countdown > 0) && !state.match?.ended;
}

/** 평타 명령의 이동 부분만: 사거리 밖이면 쫓아가고, 안이면 멈춰서 선딜레이를 기다린다 (attack.js updateAttack) */
function stepAttack(me, units, map, dt) {
  me.attackTimer = Math.max(0, me.attackTimer - dt);
  if (me.attackTargetId && !canAttack(me, units[me.attackTargetId])) me.attackTargetId = null;
  if (me.casting || isDisabled(me)) return;
  if (me.attackWindup === null && me.attackTargetId) {
    const target = units[me.attackTargetId];
    if (edgeDistance(me, target) > attackRange(me)) setMoveTarget(me, target.x, target.y, map);
    else {
      me.target = null;
      if (me.attackTimer <= EPSILON) {
        me.attackTimer = 1 / me.attackSpeed;
        me.attackWindup = computeWindup(getChampion(me.championId).attack, me.attackSpeed, me.baseAttackSpeed);
        me.attackWindupTargetId = target.id;
      }
    }
  }
  if (me.attackWindup !== null) {
    me.attackWindup -= dt;
    if (me.attackWindup <= EPSILON) me.attackWindup = null;
  }
}

/**
 * 내 챔피언의 앞선 위치
 * @param {object} state  서버가 보낸 상태 (바꾸지 않는다)
 * @param {string} id  내 플레이어 ID
 * @param {{ at: number, input: object }[]} inputs  서버가 아직 처리하지 않은 명령. at: 이 상태 뒤 몇 초에 들어가는지 (0 이하면 바로)
 * @param {number} duration  진행할 시간 (초)
 * @returns {{ x: number, y: number } | null}  예측할 수 없으면 null
 */
export function predictPosition(state, id, inputs, duration) {
  if (!canPredict(state, id)) return null;
  const { map } = state;
  // 이 챔피언만 복사해서 진행한다. 서버만 쓰는 값은 전송 상태에 없어서 기본값으로 채운다
  const me = {
    avoidSide: 0, avoidTicks: 0, buffs: {}, timers: {}, itemStacks: {}, itemCharges: {}, slowResist: 0,
    ...structuredClone(state.players[id]),
    ...(state.mine?.avoidSide ? { avoidSide: state.mine.avoidSide, avoidTicks: state.mine.avoidTicks } : {}),
    commandLockTicks: 0,
  };
  me.attackMoveWalking = !!me.target;
  me.attackWindupTargetId = me.attackWindup === null ? null : me.attackTargetId;
  const players = { ...state.players, [id]: me };
  const bodies = { ...players, ...state.minions };
  const units = { ...players, ...state.turrets, ...state.minions };
  const ctx = { events: [] }; // 쓰지 않는다

  let t = 0;
  let next = 0; // 다음에 넣을 명령
  while (t < duration - EPSILON) {
    runQueuedCommands(players, me, map, units);
    while (next < inputs.length && inputs[next].at <= t + EPSILON) submitCommand(players, me, inputs[next++].input, map, ctx, units, bodies);
    // 서버 틱 경계, 다음 명령, 끝 중 가장 가까운 곳까지
    let end = Math.min(duration, (Math.floor(t / TICK_DT + EPSILON) + 1) * TICK_DT);
    if (next < inputs.length) end = Math.min(end, inputs[next].at);
    const dt = end - t;

    tickSkillCooldowns(me, dt);
    if (me.casting) {
      me.casting.remaining -= dt;
      if (me.casting.remaining <= EPSILON) {
        if (isMobilitySkill(me, me.casting.skill)) break; // 순간이동: 도착 자리는 서버가 정한다
        me.casting = null;
        runQueuedCommands(players, me, map, units);
      }
    }
    updateAttackMove(me, units, map);
    stepAttack(me, units, map, dt);
    movePlayer(me, bodies, dt, map);
    updateCC(me, bodies, map, dt);
    t = end;
  }
  return { x: me.x, y: me.y };
}
