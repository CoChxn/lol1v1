// 아이템 사용 효과. 입력 { type: 'useItem', slot, itemId, x, y } (화면: 1~6 키). 숫자는 items.js의 use.
//
// - 시전 시간이 없다. 스킬 시전 중에도 바로 쓰고, 저장(선입력)하지 않는다
// - 기절·밀어내기·경직 중에는 못 쓴다 (군중 제어를 푸는 것만 기절·속박 중에도 쓸 수 있다)
// - 실제로 썼으면 귀환이 끊기고(물약·영약 제외) 상점 되돌리기 기록이 지워진다
// - 재사용 대기시간: player.timers['use' + 번호] (아이템 가속과 상관없다). 한 번만 쓰는 것(once)은 다시 사야 쓸 수 있다
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { getItem, consumeItem } from './items.js';
import { getBuff, setBuff, isReady, startTimer } from './buffs.js';
import { byRange, byLevel, bonusStat, enemiesNear, isChampion } from './itemUtil.js';
import { dealItemDamage } from './damage.js';
import { slowUnit } from './itemDamage.js';
import { startStasis, blockSpell } from './itemPassive.js';
import { setEffect } from './effects.js';
import { isDisabled, isImmobile, hasCC } from './cc.js';
import { resetAttackTimer } from './attack.js';
import { clampToMap, resolveOverlap } from './movement.js';
import { cancelRecall } from './recall.js';

const ONCE = 1e6; // 다시 살 때까지 쓸 수 없다
const POTION_KINDS = ['potion', 'elixir'];

// 종류별 처리. 쓰지 못했으면 false를 돌려준다 (소모·재사용 대기시간 없음)
const USE = {
  potion(p, use) {
    if (getBuff(p, 'potion')) return false; // 마시는 중에는 낭비하지 않게 막는다
    setBuff(p, 'potion', { remaining: use.duration, perSecond: use.heal / use.duration });
  },
  // 영약: 하나만. 새로 마시면 바뀐다
  elixir(p, use) {
    setBuff(p, 'elixir', { ...use.buff, remaining: use.duration });
  },
  stasis(p, use, cmd, { ctx }) {
    startStasis(p, use.duration, null, ctx);
  },
  cleanse(p, use) {
    if (hasCC(p, 'knockback')) return false;
    p.cc = [];
    p.effects = p.effects.filter((e) => e.kind !== 'slow');
    if (use.haste) setEffect(p, 'quicksilver', { kind: 'percent', value: use.haste, duration: use.duration });
  },
  wraith(p, use) {
    const duration = byRange(p, use.duration);
    setEffect(p, 'wraith', { kind: 'percent', value: byRange(p, use.haste), duration });
    setBuff(p, 'ghosted', { remaining: duration });
  },
  humility(p, use, cmd, { ctx }) {
    ring(ctx, p, use.radius, 'gold');
    for (const u of enemiesNear(ctx, p.team, p.x, p.y, use.radius)) slowUnit(p, u, 'humility', use.slow, use.duration);
  },
  // 사거리 안에서 커서에 가장 가까운 적 챔피언
  bolt(p, use, cmd, { ctx }) {
    const near = (u) => Math.hypot(u.x - cmd.x, u.y - cmd.y);
    const target = enemiesNear(ctx, p.team, p.x, p.y, use.range).filter(isChampion).sort((a, b) => near(a) - near(b))[0];
    if (!target) return false;
    ctx.events.push({ type: 'itemFx', shape: 'arc', sourceId: p.id, targetId: target.id, x: p.x, y: p.y, tx: target.x, ty: target.y, color: 'magic' });
    if (blockSpell(target, ctx)) return true;
    slowUnit(p, target, 'boltSlow', use.slow, use.duration);
    dealItemDamage(p, target, byLevel(p, use.base) + p.abilityPower * use.apRatio, 'magic', ctx);
  },
  // 커서 쪽으로 돌진하고, 도착한 곳에서 부채꼴 안의 적에게 피해
  supersonic(p, use, cmd, { map, ctx, bodies }) {
    if (isImmobile(p)) return false;
    const len = Math.hypot(cmd.x - p.x, cmd.y - p.y);
    if (!(len > 0)) return false;
    const dirX = (cmd.x - p.x) / len;
    const dirY = (cmd.y - p.y) / len;
    const dist = Math.min(len, use.dash);
    // 지형은 통과하지 못한다: 조금씩 나아가다 막히면 멈춘다
    for (let moved = 0; moved < dist; moved += 25) {
      const step = Math.min(25, dist - moved);
      const next = clampToMap(p.x + dirX * step, p.y + dirY * step, p.pathingRadius, map);
      const stuck = Math.hypot(next.x - p.x - dirX * step, next.y - p.y - dirY * step) > 1;
      p.x = next.x;
      p.y = next.y;
      if (stuck) break;
    }
    if (bodies) resolveOverlap(p, bodies, map, dirX, dirY);
    p.target = null;
    ctx.events.push({ type: 'itemFx', shape: 'cone', sourceId: p.id, x: p.x, y: p.y, dirX, dirY, radius: use.range, angle: use.angle, color: 'magic' });
    const cos = Math.cos(((use.angle / 2) * Math.PI) / 180);
    for (const u of enemiesNear(ctx, p.team, p.x, p.y, use.range)) {
      const d = Math.hypot(u.x - p.x, u.y - p.y);
      if (d > u.gameplayRadius && ((u.x - p.x) * dirX + (u.y - p.y) * dirY) / d < cos) continue;
      if (blockSpell(u, ctx)) continue;
      dealItemDamage(p, u, use.base + p.abilityPower * use.apRatio, 'magic', ctx, { area: true });
    }
  },
  // 히드라 계열: 내 주변 물리 피해
  crescent(p, use, cmd, { ctx }) {
    ring(ctx, p, use.radius, 'physical');
    let champions = 0;
    for (const u of enemiesNear(ctx, p.team, p.x, p.y, use.radius)) {
      if (isChampion(u)) champions += 1;
      if (use.slow) slowUnit(p, u, 'shockwave', use.slow, use.duration);
      dealItemDamage(p, u, p.attackDamage * byRange(p, use.ad), 'physical', ctx, { onHit: use.lifeSteal, area: true });
    }
    if (use.haste && champions) setEffect(p, 'shockwave', { kind: 'percent', value: use.haste * champions, duration: use.duration, decay: true });
  },
  // 거대한 히드라: 다음 평타 강화 + 평타 초기화
  titanic(p, use) {
    setBuff(p, 'titanic', { remaining: use.duration, maxHp: use.maxHp, behind: use.behind });
    if (p.attackWindup === null) resetAttackTimer(p);
  },
  empower(p, use) {
    setBuff(p, 'empowered', { remaining: use.duration, value: use.value + bonusStat(p, 'maxMana') * use.perBonusMana, manaCost: use.manaCost, cooldownRate: use.cooldownRate });
  },
};

const ring = (ctx, p, radius, color) => ctx.events.push({ type: 'itemFx', shape: 'ring', sourceId: p.id, targetId: p.id, x: p.x, y: p.y, radius, color });

/** 지금 쓸 수 없는 이유 ('noUse' | 'dead' | 'cc' | 'cooldown' | 'empty'), 쓸 수 있으면 null */
export function useBlockReason(player, slot) {
  const id = player.items?.[slot];
  const use = getItem(id)?.use;
  if (!use) return 'noUse';
  if (player.dead || player.hp <= 0) return 'dead';
  if (player.stasis || (isDisabled(player) && use.kind !== 'cleanse')) return 'cc';
  if (!isReady(player, `use${id}`)) return 'cooldown';
  if (use.refill && !(player.itemCharges?.[id] > 0)) return 'empty';
  return null;
}

/** 아이템 사용. 썼으면 true. itemId: 그 칸에 있다고 본 아이템 (다르면 쓰지 않는다) */
export function useItem(player, cmd, map, ctx, bodies) {
  const id = player.items?.[cmd.slot];
  if (!id || id !== cmd.itemId || useBlockReason(player, cmd.slot)) return false;
  const use = getItem(id).use;
  if (USE[use.kind](player, use, cmd, { map, ctx, bodies }) === false) return false;
  player.shopUndo = [];
  if (!POTION_KINDS.includes(use.kind)) cancelRecall(player, ctx);
  if (use.once) startTimer(player, `use${id}`, ONCE);
  else if (use.cooldown && !player.noCooldown) startTimer(player, `use${id}`, use.cooldown);
  if (use.consume || use.refill) consumeItem(player, cmd.slot);
  return true;
}
