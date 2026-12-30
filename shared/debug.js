// 테스트용(개발자 모드) 입력 처리. 게임 규칙이 아니라 테스트 편의 기능이다.
// Phase 4에서 서버는 개발 모드로 켰을 때만 { type: 'debug' } 입력을 받는다.
// player·players는 update에서 복사한 객체라 직접 바꿔도 된다.
import { addEffect } from './effects.js';
import { applyCC } from './cc.js';
import { applyDamage, addShield, heal, spendMana, restoreFull } from './combat.js';
import { clampToMap, resolveOverlap } from './movement.js';
import { cancelAttack } from './attack.js';
import { DUMMY_MODES } from './dummyAI.js';
import { skillMaxLevel } from './champions/validate.js';
import { levelFromXp } from './economy.js';
import { setChampionLevel } from './leveling.js';
import { reviveChampion, respawnPoint } from './death.js';
import { setSummonerD } from './summoners.js';

// 바꿀 수 있는 스탯과 허용 범위
export const DEBUG_STATS = {
  hp: { min: 0, max: (p) => p.maxHp },
  maxHp: { min: 1 },
  mana: { min: 0, max: (p) => p.maxMana },
  maxMana: { min: 0 },
  attackDamage: { min: 0 },
  abilityPower: { min: 0 },
  abilityHaste: { min: 0 },
  baseAttackSpeed: { min: 0.2, max: () => 3.003 },
  bonusAttackSpeed: { min: -1 },
  armor: {},
  magicResist: {},
  critChance: { min: 0, max: () => 1 },
  critDamage: { min: 1 },
  baseMoveSpeed: { min: 0 },
  slowResist: { min: 0, max: () => 1 },
  tenacity: { min: 0, max: () => 1 },
  lifeSteal: { min: 0, max: () => 1 },
  omnivamp: { min: 0, max: () => 1 },
  lethality: { min: 0 },
  armorPen: { min: 0, max: () => 0.99 },
  magicPenFlat: { min: 0 },
  magicPen: { min: 0, max: () => 0.99 },
  hpRegen: { min: 0 },
  manaRegen: { min: 0 },
  gold: { min: 0 },
  xp: { min: 0 }, // 바꾸면 레벨도 맞춘다
};

// 켜고 끌 수 있는 표시
export const DEBUG_FLAGS = ['invulnerable', 'infiniteMana', 'noCooldown'];

// 걸 수 있는 효과 종류
const EFFECT_KINDS = ['flat', 'percent', 'mult', 'slow', 'attackSpeed', 'critChance'];

/** 스탯 하나를 value로 바꾼다. 범위를 벗어나면 범위 끝으로 맞춘다. */
export function setStat(player, stat, value) {
  const rule = DEBUG_STATS[stat];
  if (!rule || !Number.isFinite(value)) return;
  let v = value;
  if (rule.min !== undefined) v = Math.max(v, rule.min);
  if (rule.max) v = Math.min(v, rule.max(player));
  player[stat] = v;
  // 최대치를 낮추면 현재값도 맞춘다
  if (stat === 'maxHp') player.hp = Math.min(player.hp, v);
  if (stat === 'maxMana') player.mana = Math.min(player.mana, v);
  if (stat === 'xp') setChampionLevel(player, levelFromXp(v)); // 레벨도 맞추고 성장·스킬 포인트 반영
}

/**
 * @param {object} players
 * @param {object} player  입력을 보낸 플레이어
 * @param {object} input  { action, targetId?, stat?, value?, effect?, flag?, mode?, spell?, x?, y? }  targetId가 없으면 보낸 사람이 대상
 * @param {object} map
 * @param {object} [bodies]  몸 충돌 대상 (순간이동 뒤 겹침 밀어내기). 없으면 players
 */
export function applyDebugInput(players, player, input, map, bodies = players, ctx = null) {
  const { action } = input;
  const target = input.targetId ? players[input.targetId] : player;
  if (!target) return;

  if (action === 'setStat') setStat(target, input.stat, input.value);
  else if (action === 'setArmor') setStat(target, 'armor', input.value);
  else if (action === 'addEffect') {
    const e = input.effect;
    if (e && EFFECT_KINDS.includes(e.kind) && Number.isFinite(e.value) && e.duration > 0) addEffect(target, e);
  } else if (action === 'addCC') {
    // 군중 제어. 밀어내기 방향: 다른 챔피언(보낸 사람, 자신에게 걸면 상대)에게서 멀어지는 쪽
    const { kind, duration, distance } = input.cc ?? {};
    const from = target !== player ? player : Object.values(players).find((p) => p.team !== target.team);
    let dirX = target.x - (from?.x ?? target.x);
    const dirY = target.y - (from?.y ?? target.y);
    if (dirX === 0 && dirY === 0) dirX = 1;
    if (kind === 'knockback' ? distance >= 0 : duration > 0) applyCC(target, { kind, duration, distance, dirX, dirY }, ctx);
  } else if (action === 'clearEffects') {
    target.effects = [];
    target.cc = [];
    target.shields = [];
  } else if (action === 'addShield') addShield(target, input.value, input.duration);
  else if (action === 'heal') heal(target, input.value, ctx);
  else if (action === 'setFlag') {
    if (DEBUG_FLAGS.includes(input.flag)) {
      target[input.flag] = !!input.value;
      if (input.flag === 'infiniteMana' && input.value) target.mana = target.maxMana;
      if (input.flag === 'noCooldown' && input.value) resetAllCooldowns(target);
    }
  } else if (action === 'setDummyMode') {
    if (target.isDummy && DUMMY_MODES.includes(input.mode)) {
      target.dummyMode = input.mode;
      target.patrolAnchor = { x: target.x, y: target.y };
      cancelAttack(target);
      target.target = null;
    }
  } else if (action === 'setSkillLevel') {
    const st = target.skills?.[input.skill];
    if (st && Number.isFinite(input.value)) st.level = Math.min(Math.max(Math.round(input.value), 0), skillMaxLevel(input.skill));
  } else if (action === 'setSummonerD') {
    setSummonerD(target, input.spell);
  } else if (action === 'teleport') {
    if (Number.isFinite(input.x) && Number.isFinite(input.y) && map) {
      const pos = clampToMap(input.x, input.y, target.pathingRadius, map);
      target.x = pos.x;
      target.y = pos.y;
      resolveOverlap(target, bodies, map); // 다른 유닛과 겹치면 밀어낸다
      target.target = null;
      if (target.isDummy) target.patrolAnchor = { x: target.x, y: target.y };
    }
  }
  // 회복: 죽어 있으면 그 자리에서 부활
  else if (action === 'restore') {
    if (target.dead) reviveChampion(target);
    restoreFull(target);
  } else if (action === 'restoreAll') {
    for (const id in players) {
      if (players[id].dead) reviveChampion(players[id]);
      restoreFull(players[id]);
    }
  }
  // 지금 부활: 부활 지점에서 (살아 있으면 아무 일도 없음)
  else if (action === 'revive') {
    if (target.dead) {
      const pos = respawnPoint(target, map);
      reviveChampion(target, pos.x, pos.y);
    }
  }
  // 숫자 키 단축 (보낸 사람 기준)
  else if (action === 'damage') applyDamage(target, 100);
  else if (action === 'spendMana') spendMana(target, 50);
  else if (action === 'slow') addEffect(target, { kind: 'slow', value: 0.4, duration: 3 });
  else if (action === 'haste') addEffect(target, { kind: 'percent', value: 0.5, duration: 3 });
  else if (action === 'attackSpeed') addEffect(target, { kind: 'attackSpeed', value: 1, duration: 3 });
  else if (action === 'crit') addEffect(target, { kind: 'critChance', value: 1, duration: 3 });
  else if (action === 'toggleNoCooldown') {
    target.noCooldown = !target.noCooldown;
    if (target.noCooldown) resetAllCooldowns(target);
  }
}

/** 스킬·소환사 주문 쿨타임 모두 0 */
function resetAllCooldowns(player) {
  player.timers = {}; // 아이템 (buffs.js)
  for (const k in player.skills) player.skills[k].cooldown = 0;
  for (const k in player.summoners ?? {}) player.summoners[k].cooldown = 0;
}
