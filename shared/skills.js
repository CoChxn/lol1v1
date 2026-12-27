// 스킬 로직. 스킬은 조준(targeting) / 발동(activation) / 효과(effects) 세 축의 조합이다 (docs/SKILL_DESIGN.md).
// - 입력: { type: 'cast', skill: 'Q', x, y }  (x, y: 마우스 월드 좌표)
// - 시전 조건: 살아 있음, 스킬 레벨 1 이상, 쿨타임 0, 마나 충분, 다른 스킬 시전 중 아님
// - 시전하면 마나 소모·쿨타임 시작 → 시전 시간(activation.castTime) 동안 멈춰 섬 → 효과 발동
// - 시전 중에는 이동·평타를 하지 않는다. 시전이 끝나면 하던 이동·평타 명령을 이어 간다.
//
// 구현된 축:
// - 조준: direction (마우스 방향, 사거리 밖이면 최대 사거리로)
//         location (땅 클릭, 사거리 밖이면 그 방향으로 최대 사거리. 방향·거리를 저장해서 발동 순간 위치 기준으로 적용)
// - 발동: normal (+ 시전 시간)
// - 효과: projectile (직선, collision: first | pierce, targets: all | champions | 유닛 종류 목록, origin: castEnd | castStart)
//   targets: 'all' = 챔피언 + 미니언, 'champions' = 챔피언만, ['champion', 'turret'] 처럼 목록이면 그 종류만.
//   포탑은 목록에 'turret'이 있을 때만 맞는다 (부서진 포탑은 통과)
//         blink (조준한 위치로 순간이동)
//         heal·shield (시전자 회복·보호막, combat.js)
//         homingProjectile (자동 대상 선택 → 유도 투사체)
//         → 적중 시 onHit: damage(physical·magic·true), reduceCooldowns, applyMark(표식, marks.js), reveal(시야),
//           stun·root·knockback(군중 제어, cc.js. 밀어내는 방향은 투사체 방향)
//
// player·projectile은 update에서 복사한 객체라 직접 바꿔도 된다.
import { getChampion } from './champions/index.js';
import { SKILL_KEYS, SKILL_MAX_LEVEL, skillMaxLevel } from './champions/validate.js';
import { spendMana, heal, addShield } from './combat.js';
import { cancelWindup } from './attack.js';
import { dealSkillDamage, damageRaw } from './damage.js';
import { applyItemOnHit, onAbilityCast, onSkillLanded } from './itemEffects.js';
import { blockSpell, onManaSpent, skillHaste } from './itemPassive.js';
import { onImmobilize } from './itemDamage.js';
import { getBuff } from './buffs.js';
import { ownedOne } from './itemUtil.js';
import { clampToMap, resolveOverlap } from './movement.js';
import { applyMark, triggerMarks } from './marks.js';
import { onSkillHit } from './passive.js';
import { CC_KINDS, applyCC, isDisabled, isImmobile } from './cc.js';

const EPSILON = 1e-6;

export { SKILL_KEYS, SKILL_MAX_LEVEL, skillMaxLevel };

/** 챔피언 데이터의 스킬 정보 (없으면 null) */
export function getSkillData(player, key) {
  return getChampion(player.championId).skills?.[key] ?? null;
}

/**
 * 스킬 가속을 적용한 쿨타임 (롤과 같은 공식): 쿨타임 × 100 / (100 + 스킬 가속)
 * 예: 스킬 가속 100이면 쿨타임 절반. 소환사 주문에는 적용하지 않는다
 */
export function skillCooldown(player, data, level) {
  // 아이템: 궁극기·기본 스킬에만 붙는 가속, 이동 불가 효과가 있는 스킬의 가속 (제국의 명령)
  const ult = getChampion(player.championId).skills?.R === data;
  const control = data.effects?.some((e) => e.onHit?.some((h) => CC_KINDS.includes(h.type))) ? (ownedOne(player, 'command')?.haste ?? 0) : 0;
  const haste = Math.max(player.abilityHaste ?? 0, 0) + skillHaste(player, ult) + control;
  return (levelValue(data.cooldown, level) * 100) / (100 + haste);
}

/** 지금 이 스킬에 드는 마나 (실체화 장비를 쓰는 동안 두 배) */
export function skillManaCost(player, data, level) {
  return levelValue(data.manaCost, level) * (1 + (getBuff(player, 'empowered')?.manaCost ?? 0));
}

/** 레벨별 배열에서 현재 레벨 값 */
export function levelValue(values, level) {
  return values[Math.min(Math.max(level, 1), values.length) - 1];
}

/**
 * 플레이어 스킬 상태 초기값: { Q: { level, cooldown }, ... } (챔피언이 가진 스킬만)
 * level: 시작 스킬 레벨. 기본 0 (스킬 포인트로 찍기 전에는 쓸 수 없다, leveling.js)
 */
export function createSkillStates(champ, level = 0) {
  const skills = {};
  for (const key of SKILL_KEYS) {
    if (champ.skills?.[key]) skills[key] = { level: Math.min(level, key === 'R' ? 3 : 5), cooldown: 0 };
  }
  return skills;
}

/** 시전자가 순간이동하는 스킬인지 (속박 중에는 쓸 수 없다) */
export function isMobilitySkill(player, key) {
  return !!getSkillData(player, key)?.effects.some((e) => e.type === 'blink');
}

/** 지금 시전할 수 있는지. 안 되면 이유 문자열, 되면 null */
export function castBlockReason(player, key) {
  const data = getSkillData(player, key);
  const st = player.skills[key];
  if (!data || !st) return 'noSkill';
  if (player.hp <= 0) return 'dead';
  if (st.level < 1) return 'notLearned';
  if (player.casting) return 'casting';
  if (isDisabled(player) || (isImmobile(player) && isMobilitySkill(player, key))) return 'cc'; // 군중 제어 (cc.js)
  if (st.cooldown > EPSILON) return 'cooldown';
  if (!player.infiniteMana && player.mana < skillManaCost(player, data, st.level)) return 'mana';
  return null;
}

// --- 1. 조준: 입력을 시전 정보로 바꾼다 (실패하면 null) ---
const TARGETING = {
  // 방향: 마우스 방향의 단위 벡터. 사거리와 무관하게 방향만 쓴다 (outOfRange: 'maxRange')
  direction(player, targeting, x, y) {
    const dx = x - player.x;
    const dy = y - player.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 0)) return null;
    return { dirX: dx / len, dirY: dy / len };
  },
  // 위치: 땅 클릭 지점. 사거리 밖이면 그 방향으로 최대 사거리 (outOfRange: 'maxRange')
  // 지점이 아니라 '방향과 거리'를 저장한다. 발동 순간 시전자 위치에서 그 방향으로 그 거리만큼 적용한다.
  // → 시전 중 밀리거나 점멸해도, 밀린 위치에서 처음 정한 방향·거리 그대로 (예: 점멸 400 + E 475 = 875)
  location(player, targeting, x, y) {
    const dx = x - player.x;
    const dy = y - player.y;
    const len = Math.hypot(dx, dy);
    return {
      dirX: len > 0 ? dx / len : 1,
      dirY: len > 0 ? dy / len : 0,
      dist: Math.min(len, targeting.range),
    };
  },
};

/** 스킬 시전 명령 */
export function orderCast(player, key, x, y) {
  if (castBlockReason(player, key)) return;
  const data = getSkillData(player, key);
  const aim = TARGETING[data.targeting.type]?.(player, data.targeting, x, y);
  if (!aim) return;

  const st = player.skills[key];
  const cost = skillManaCost(player, data, st.level);
  spendMana(player, cost);
  if (!player.infiniteMana) onManaSpent(player, cost);
  if (!player.noCooldown) st.cooldown = st.total = skillCooldown(player, data, st.level); // 스킬 가속 적용
  // 평타 선딜레이 중이었다면 취소된다 (스킬 시전도 다른 명령)
  cancelWindup(player);
  // 2. 발동: normal → 시전 시간 뒤 효과 발동
  // 시전 시작 위치도 저장한다 (origin: 'castStart' 투사체는 여기서 발사)
  player.casting = { skill: key, ...aim, startX: player.x, startY: player.y, remaining: data.activation.castTime, total: data.activation.castTime };
}

/** 매 틱 스킬 쿨타임 감소 */
export function tickSkillCooldowns(player, dt) {
  const rate = 1 + (getBuff(player, 'empowered')?.cooldownRate ?? 0); // 실체화 장비: 기본 스킬만
  for (const key in player.skills) {
    const st = player.skills[key];
    if (st.cooldown > 0) st.cooldown = Math.max(0, st.cooldown - dt * (key === 'R' ? 1 : rate));
  }
}

/** 모든 스킬 쿨타임을 amount초 줄인다 */
export function reduceAllCooldowns(player, amount) {
  for (const key in player.skills) {
    const st = player.skills[key];
    st.cooldown = Math.max(0, st.cooldown - amount);
  }
}

/**
 * 적중 시 효과 목록을 발동 시점 값으로 고정한다 (피해량은 시전자의 그 순간 스탯 기준).
 * 방어력은 맞는 순간 대상의 값으로 계산한다.
 */
function snapshotOnHit(player, onHit, level) {
  return onHit.map((e) => {
    if (e.type === 'damage') {
      return {
        type: 'damage',
        damageType: e.damageType,
        raw: damageRaw(player, e, level),
        // 챔피언이 아닌 대상에게 다른 기본 피해를 쓰는 스킬
        rawNonChampion: e.nonChampionBase ? damageRaw(player, e, level, e.nonChampionBase) : undefined,
      };
    }
    return { ...e };
  });
}

/** 적중 시 효과 적용 */
function applyOnHit(proj, owner, target, ctx) {
  if (blockSpell(target, ctx)) return; // 주문 보호막 (밴시의 장막 등)
  if (owner && !proj.landed) onSkillLanded(owner, target); // 시전 한 번에 한 번 (여신의 눈물)
  proj.landed = true;
  for (const e of proj.onHit) {
    if (e.type === 'damage') {
      const raw = target.unitType !== 'champion' && e.rawNonChampion !== undefined ? e.rawNonChampion : e.raw;
      dealSkillDamage(owner, target, raw, e.damageType, proj.skill, ctx, {}, proj.collision === 'pierce');
    }
    else if (e.type === 'reduceCooldowns' && owner) reduceAllCooldowns(owner, e.amount);
    else if (e.type === 'applyMark') applyMark(proj.ownerId, target, proj.skill, e.duration);
    else if (e.type === 'reveal') target.revealed = Math.max(target.revealed ?? 0, e.duration);
    else if (CC_KINDS.includes(e.type)) {
      if (applyCC(target, { ...e, kind: e.type, dirX: proj.dirX ?? target.x - proj.x, dirY: proj.dirY ?? target.y - proj.y }, ctx)) onImmobilize(owner, target);
    }
  }
  // 적중 시 효과가 발동하는 스킬 (champions의 onHitSkills): 아이템 효과를 평타처럼 적용
  if (owner && getChampion(owner.championId).onHitSkills?.includes(proj.skill)) applyItemOnHit(owner, target, ctx);
  // 이 스킬로 시전자의 표식이 터진다 (같은 스킬의 표식은 제외)
  triggerMarks(owner, target, { by: 'skill', skill: proj.skill, manaCost: proj.manaCost }, ctx);
  // 패시브: 스킬이 적을 맞힘 (맞은 적 하나당 1번)
  onSkillHit(owner, target);
}

/**
 * 유도 투사체의 대상 고르기: 시전자 위치에서 acquireRadius 안(대상 가장자리 기준)의 적
 * - nearest: 가장 가까운 적
 * - markedFirst: 시전자의 표식이 붙은 적 중 가장 가까운 적 → 없으면 가장 가까운 적
 */
export function pickHomingTarget(player, players, effect) {
  let best = null;
  let bestDist = Infinity;
  let bestMarked = false;
  for (const id in players) {
    const p = players[id];
    if (p.team === player.team || p.hp <= 0 || p.targetable === false) continue;
    const d = Math.hypot(p.x - player.x, p.y - player.y);
    if (d - p.gameplayRadius > effect.acquireRadius) continue;
    const marked = effect.priority === 'markedFirst' && p.marks.some((m) => m.ownerId === player.id);
    if ((marked && !bestMarked) || (marked === bestMarked && d < bestDist)) {
      best = p;
      bestDist = d;
      bestMarked = marked;
    }
  }
  return best;
}

// --- 3. 효과: 발동 순간 실행. 투사체 효과는 새 투사체를 돌려준다 ---
const EFFECTS = {
  // 순간이동: 발동 순간 위치에서 조준할 때 정한 방향으로 정한 거리만큼. 벽 밖이면 가장 가까운 통로 안, 다른 캐릭터와 겹치면 밀어냄
  blink(player, effect, cast, data, level, players, map) {
    const { dirX, dirY, dist } = cast;
    const dest = clampToMap(player.x + dirX * dist, player.y + dirY * dist, player.pathingRadius, map);
    player.x = dest.x;
    player.y = dest.y;
    resolveOverlap(player, players, map, dirX, dirY);
    player.target = null; // 가던 이동은 멈춘다 (평타 명령은 유지)
    return null;
  },

  // 시전자 회복 (기본 회복량 + 계수, 피해와 같은 계산식)
  heal(player, effect, cast, data, level, players, map, ctx) {
    heal(player, damageRaw(player, effect, level) * (1 + (getBuff(player, 'empowered')?.value ?? 0)), ctx);
    return null;
  },

  // 시전자 보호막 (기본량 + 계수, duration초)
  shield(player, effect, cast, data, level) {
    addShield(player, damageRaw(player, effect, level) * (1 + (getBuff(player, 'empowered')?.value ?? 0)), effect.duration);
    return null;
  },

  // 유도 투사체: 대상이 없으면 나가지 않는다
  homingProjectile(player, effect, cast, data, level, players) {
    const target = pickHomingTarget(player, players, effect);
    if (!target) return null;
    return {
      kind: 'homingSkill',
      skill: cast.skill,
      ownerId: player.id,
      team: player.team,
      x: player.x,
      y: player.y,
      targetId: target.id,
      speed: effect.speed,
      radius: 12, // 그리기용 (적중은 대상 판정 원에 닿을 때)
      manaCost: levelValue(data.manaCost, level),
      onHit: snapshotOnHit(player, effect.onHit, level),
    };
  },

  projectile(player, effect, cast, data, level) {
    return {
      kind: 'skillshot',
      skill: cast.skill,
      ownerId: player.id,
      team: player.team,
      // 발사 위치: 기본은 시전 시간이 끝나는 순간의 시전자 위치, origin 'castStart'면 시전을 시작한 위치
      x: effect.origin === 'castStart' ? cast.startX : player.x,
      y: effect.origin === 'castStart' ? cast.startY : player.y,
      dirX: cast.dirX,
      dirY: cast.dirY,
      speed: effect.speed,
      radius: effect.radius,
      collision: effect.collision,
      targets: effect.targets ?? 'all',
      shape: effect.shape ?? 'bolt',
      manaCost: levelValue(data.manaCost, level), // 표식을 터뜨릴 때 마나 회복 계산용
      remaining: data.targeting.range, // 남은 비행 거리
      hitIds: [], // 관통 투사체가 이미 맞힌 대상
      onHit: snapshotOnHit(player, effect.onHit, level),
    };
  },
};

/**
 * 시전 진행. 시전 시간이 끝나면 효과를 발동하고, 새 투사체 목록을 돌려준다.
 * @returns {object[]} 새 투사체들(아이디 없음)
 */
export function updateCasting(player, dt, players, map, ctx) {
  const c = player.casting;
  if (!c) return [];
  if (player.hp <= 0) {
    player.casting = null;
    return [];
  }
  c.remaining -= dt;
  if (c.remaining > EPSILON) return [];

  player.casting = null;
  const data = getSkillData(player, c.skill);
  const level = player.skills[c.skill].level;
  onAbilityCast(player, c.skill); // 주문 검 준비 (이 스킬이 적중 시 스킬이면 이 스킬로도 발동한다)
  const spawned = [];
  for (const effect of data.effects) {
    const out = EFFECTS[effect.type]?.(player, effect, c, data, level, players, map, ctx);
    if (out) spawned.push(out);
  }
  return spawned;
}

/** 점(px, py)에서 선분(ax,ay)-(bx,by)까지 가장 가까운 지점의 비율 t (0~1)와 거리 */
function closestOnSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? Math.min(Math.max(((px - ax) * vx + (py - ay) * vy) / len2, 0), 1) : 0;
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  return { t, dist: Math.hypot(px - cx, py - cy) };
}

/**
 * 스킬 투사체(skillshot) 이동과 적중 (원-선분 충돌: 이번 틱 이동 경로에 닿는 적).
 * - collision 'first': 가장 먼저 닿는 적 하나에게 적중하고 사라짐
 * - collision 'pierce': 닿는 적 모두에게 한 번씩 적중하고 계속 날아감
 * @returns {boolean} 투사체를 계속 유지할지 (false면 제거)
 */
/** 직선 투사체가 이 유닛을 맞힐 수 있는 종류인지 (targets: 'all' | 'champions' | 유닛 종류 목록) */
export function canHitUnit(targets, unit) {
  const type = unit.unitType ?? 'champion';
  if (unit.destroyed) return false;
  if (Array.isArray(targets)) return targets.includes(type);
  if (targets === 'champions') return type === 'champion';
  return type !== 'turret'; // 'all': 챔피언 + 미니언
}

export function updateSkillshot(proj, players, dt, ctx) {
  const step = Math.min(proj.speed * dt, proj.remaining);
  const ax = proj.x;
  const ay = proj.y;
  const bx = ax + proj.dirX * step;
  const by = ay + proj.dirY * step;

  const hits = [];
  for (const id in players) {
    const p = players[id];
    if (p.team === proj.team || p.hp <= 0 || p.targetable === false || proj.hitIds.includes(id)) continue;
    if (!canHitUnit(proj.targets, p)) continue; // 맞을 수 없는 종류는 통과
    const { t, dist } = closestOnSegment(p.x, p.y, ax, ay, bx, by);
    if (dist <= p.gameplayRadius + proj.radius) hits.push({ p, t });
  }
  hits.sort((a, b) => a.t - b.t);

  const owner = players[proj.ownerId];
  if (hits.length && proj.collision === 'first') {
    applyOnHit(proj, owner, hits[0].p, ctx);
    return false;
  }
  for (const { p } of hits) {
    applyOnHit(proj, owner, p, ctx);
    proj.hitIds = [...proj.hitIds, p.id];
  }

  proj.x = bx;
  proj.y = by;
  proj.remaining -= step;
  return proj.remaining > EPSILON;
}

/**
 * 유도 스킬 투사체(homingSkill) 이동과 적중. 대상의 판정 원에 닿으면 적중.
 * 대상이 죽거나 타겟 불가가 되면 사라진다.
 * @returns {boolean} 투사체를 계속 유지할지
 */
export function updateHomingSkill(proj, players, dt, ctx) {
  const target = players[proj.targetId];
  if (!target || target.hp <= 0 || target.targetable === false) return false;
  const dx = target.x - proj.x;
  const dy = target.y - proj.y;
  const dist = Math.hypot(dx, dy);
  const step = proj.speed * dt;
  if (dist - step <= target.gameplayRadius) {
    applyOnHit(proj, players[proj.ownerId], target, ctx);
    return false;
  }
  proj.dirX = dx / dist;
  proj.dirY = dy / dist;
  proj.x += proj.dirX * step;
  proj.y += proj.dirY * step;
  return true;
}

/** [화면용] 스킬의 첫 투사체 효과 (범위 표시에 사용). 없으면 null */
export function getProjectileEffect(data) {
  return data.effects.find((e) => e.type === 'projectile') ?? null;
}
