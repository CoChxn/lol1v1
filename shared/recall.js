// 귀환과 진영 회복 (3-6).
//
// 귀환 (B, 입력 { type: 'recall' }):
//   - 먼저 windupTime초 준비 동작(선딜레이, 멈춰 섬), 이어서 channelTime초 동안 그 자리에 서 있으면
//     우리 진영 시작 지점(map.spawns[team])으로 순간이동. 준비 동작도 귀환의 일부라 끊기는 조건이 같다
//   - 준비 동작 중에는 이동·평타·어택땅·스킬·점멸·정지를 쓸 수 없다 (무시, 저장하지 않음). 스킬 찍기는 된다
//     피해를 받거나 죽으면 준비 동작 중에도 끊긴다
//   - 시작할 수 없는 때: 죽어 있을 때, 스킬 시전 중일 때, 기절·속박·밀어내기 중일 때. 이미 귀환 중이면 무시 (처음부터 다시 시작하지 않음)
//   - 시작하면 하던 이동·평타(선딜레이 포함)·선입력을 모두 멈춘다
//   - 끊기는 경우: 이동·평타·어택땅·정지 명령, 실제로 시전된 스킬, 사용된 소환사 주문(commands.js),
//     피해를 받음(챔피언·미니언·포탑 모두, 보호막이 전부 막으면 안 끊김), 기절·속박·밀어내기(cc.js), 죽음
//   - 이벤트: recallStart / recallCancel / recallDone
// 진영 회복:
//   - 우리 진영 시작 지점 중심 fountainRadius 안에 있으면 초당 최대 체력·마나의 일정 비율 회복 (살아 있을 때만)
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { orderStop } from './attack.js';
import { isImmobile } from './cc.js';
import { fullyShielded } from './combat.js';
import { resolveOverlap } from './movement.js';

// 귀환·진영 데이터 (숫자 조정은 여기서)
export const RECALL = {
  windupTime: 0.5, // 준비 동작 (선딜레이, 초). 이 시간이 지나야 귀환 시간이 줄기 시작한다
  channelTime: 8, // 귀환 시간 (초). 준비 동작 뒤부터 센다 (B부터 도착까지 windupTime + channelTime)
  fountainRadius: 600, // 진영 회복 범위 (시작 지점 중심 ~ 챔피언 중심)
  fountainHeal: 0.084, // 초당 최대 체력 비율 (0.084 = 8.4%)
  fountainMana: 0.084, // 초당 최대 마나 비율
};

/** 귀환 준비 동작(선딜레이) 중인지: 이때는 다른 행동을 할 수 없다 */
export function isRecallWindup(player) {
  return !!player.recall && player.recall.windup > 0;
}

/** 귀환을 시작할 수 없는 이유 (되면 null) */
export function recallBlockReason(player) {
  if (player.dead || player.hp <= 0) return 'dead';
  if (player.casting) return 'casting';
  if (isImmobile(player)) return 'cc'; // 기절·속박·밀어내기 (cc.js)
  if (player.recall) return 'recalling';
  return null;
}

/** 귀환 시작 (안 되면 아무 일도 없음) */
export function startRecall(player, ctx) {
  if (recallBlockReason(player)) return false;
  orderStop(player);
  player.queuedCommand = null;
  player.queuedCasts = {};
  player.recall = { windup: RECALL.windupTime, remaining: RECALL.channelTime, total: RECALL.channelTime };
  ctx?.events.push({ type: 'recallStart', targetId: player.id });
  return true;
}

/** 귀환 취소 (귀환 중이 아니면 아무 일도 없음) */
export function cancelRecall(player, ctx) {
  if (!player.recall) return;
  player.recall = null;
  ctx?.events.push({ type: 'recallCancel', targetId: player.id });
}

/**
 * 귀환 진행 (매 틱, 이번 틱 피해가 모두 끝난 뒤)
 * @param {object[]} events  이번 틱 이벤트 (피해를 받았는지 본다)
 * @param {object} bodies  몸 충돌 대상 (도착 지점에서 겹치면 밀어낸다)
 */
export function updateRecall(player, map, ctx, dt, bodies) {
  if (!player.recall) return;
  if (player.dead || player.hp <= 0) {
    cancelRecall(player, ctx);
    return;
  }
  // 피해를 받았거나(보호막이 전부 막은 피해는 제외), 선입력해 둔 스킬이 시전됐으면 끊긴다
  if (player.casting || ctx.events.some((ev) => ev.type === 'damage' && ev.targetId === player.id && !fullyShielded(ev))) {
    cancelRecall(player, ctx);
    return;
  }
  // 준비 동작(선딜레이) → 귀환 시간
  if (player.recall.windup > 0) {
    player.recall.windup -= dt;
    if (player.recall.windup < 1e-6) player.recall.windup = 0; // 소수 오차가 남지 않게 (화면이 0으로 판단)
    return;
  }
  player.recall.remaining -= dt;
  if (player.recall.remaining > 1e-6) return;
  // 도착: 시작 지점으로 순간이동
  const spawn = map.spawns[player.team];
  player.recall = null;
  player.x = spawn.x;
  player.y = spawn.y;
  orderStop(player);
  if (bodies) resolveOverlap(player, bodies, map);
  ctx.events.push({ type: 'recallDone', targetId: player.id, x: player.x, y: player.y });
}

/** 진영 회복 (매 틱): 우리 시작 지점 근처면 체력·마나가 빠르게 찬다 */
export function tickFountain(player, map, dt) {
  if (player.dead || player.hp <= 0 || player.isDummy) return;
  const spawn = map?.spawns?.[player.team];
  if (!spawn || !inFountain(player, map)) return;
  player.hp = Math.min(player.maxHp, player.hp + player.maxHp * RECALL.fountainHeal * dt);
  player.mana = Math.min(player.maxMana, player.mana + player.maxMana * RECALL.fountainMana * dt);
}

/** 우리 진영 회복 범위 안인지 */
export function inFountain(player, map) {
  const spawn = map?.spawns?.[player.team];
  return !!spawn && Math.hypot(player.x - spawn.x, player.y - spawn.y) <= RECALL.fountainRadius;
}
