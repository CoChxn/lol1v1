// 아이템이 피해에 끼어드는 곳 (damage.js의 dealDamage가 부른다). 숫자는 items.js의 effects.
//
//   보내는 피해 × outgoingMult → 저항 (resistOf: 저항 감소 디버프 포함) → incomingAmount (평타 피해 감소 등)
//   → beforeHurt (생명선 보호막, 죽음의 무도) → 체력 → afterDamage (치유 감소, 저항 감소, 화상, 추가 피해, 처형)
//
// source: 'attack' 평타 / 'skill' 스킬 / 'item' 아이템 추가 피해·지속 피해
//   아이템 피해는 다른 아이템의 '추가 피해'를 일으키지 않는다 (끝없이 이어지지 않게). 디버프는 건다
import { getChampion } from './champions/index.js';
import { getBuff, setBuff, addBuffStack, dropBuff, isReady, startTimer } from './buffs.js';
import { owned, ownedOne, byRange, byLevel, bonusStat, bonusAd, enemiesNear, isChampion, isTurret, isMelee } from './itemUtil.js';
import { addShield, reduceShields, heal } from './combat.js';
import { dealItemDamage, dealSummonerDamage } from './damage.js';
import { setEffect } from './effects.js';
import { fireEnergized } from './itemEffects.js';

const EPSILON = 1e-6;
export const WOUNDS = 0.4; // 고통스러운 상처: 회복 감소
const BURN_INTERVAL = 0.5; // 지속 피해 간격 (초)

/** 보내는 피해 배율 */
export function outgoingMult(attacker, target, type, source) {
  if (!attacker?.items || isTurret(target)) return 1;
  let mult = 1;
  const champ = isChampion(target);
  // 전투 중 매초 증가 (기괴한 가면 등)
  for (const { data } of owned(attacker, 'madness')) mult *= 1 + madnessStacks(attacker, data) * data.perSecond;
  if (champ) {
    const giant = ownedOne(attacker, 'giantSlayer');
    if (giant) mult *= 1 + giant.max * Math.min(1, bonusStat(target, 'maxHp') / giant.atBonusHp);
    mult *= 1 + (getBuff(target, 'vulnerable')?.value ?? 0);
  }
  const abyss = ownedOne(attacker, 'magicAmp');
  if (abyss && champ && type === 'magic' && Math.hypot(attacker.x - target.x, attacker.y - target.y) <= abyss.radius) mult *= 1 + abyss.value;
  const shadow = ownedOne(attacker, 'cinderbloom');
  // 치명타 피해 능력치는 추가분(20%)에만 영향을 준다
  if (shadow && type !== 'physical' && target.hp < target.maxHp * shadow.below) mult *= 1 + shadow.value * (1 + attacker.critDamage - getChampion(attacker.championId).critDamage);
  if (source === 'attack') {
    const lens = ownedOne(attacker, 'magnify');
    if (lens) mult *= 1 + lens.max * Math.min(1, Math.hypot(attacker.x - target.x, attacker.y - target.y) / lens.atRange);
  }
  if (source === 'skill') {
    const will = ownedOne(attacker, 'focusedWill');
    if (will) mult *= 1 + will.perStack * (getBuff(attacker, 'focusedWill')?.stacks ?? 0);
    mult *= 1 + (getBuff(attacker, 'empowered')?.value ?? 0);
  }
  return mult;
}

export const madnessStacks = (player, data) => Math.min(data.maxStacks, Math.floor((getBuff(player, 'champCombat')?.elapsed ?? 0) + EPSILON));

/** 저항 감소 디버프를 반영한 방어력·마법 저항력: 고정 감소 → 비율 감소 */
export function resistOf(target, stat) {
  const now = target[stat] + (target.resistBonus ?? 0);
  if (!target.buffs || now <= 0) return now;
  const b = getBuff(target, stat === 'armor' ? 'carve' : 'vileDecay');
  const flat = stat === 'magicResist' ? getBuff(target, 'hatefog')?.value ?? 0 : 0;
  return Math.max(0, now - flat) * (1 - (b ? b.stacks * b.value : 0));
}

/** 받는 쪽 아이템의 피해 감소. from: 'champion' | 'turret' | 'minion' */
export function incomingAmount(target, amount, { source, crit, from = 'champion' }) {
  if (source !== 'attack') return amount;
  let left = amount;
  if (from !== 'turret') left *= 1 - (target.attackReduction ?? 0);
  if (!target.items) return left;
  if (crit) left *= 1 - (ownedOne(target, 'critReduction') ?? 0);
  const rock = from !== 'minion' && ownedOne(target, 'rockSolid');
  if (rock) left -= Math.min(rock.flat, left * rock.maxRatio);
  return left;
}

/** 체력이 깎이기 직전: 생명선, 죽음의 무도. 지금 들어갈 피해를 돌려준다 */
export function beforeHurt(target, amount, type, noDelay = false) {
  if (!target.items || target.dead || target.stasis || target.invulnerable) return amount;
  const pain = !noDelay && ownedOne(target, 'ignorePain');
  let now = amount;
  if (pain) {
    const later = amount * byRange(target, pain.ratio);
    now -= later;
    const old = target.burns?.pain;
    const ticks = Math.round(pain.duration / BURN_INTERVAL);
    const pool = (old ? old.raw * old.ticks : 0) + later;
    target.burns = { ...target.burns, pain: { ownerId: null, type: 'true', raw: pool / ticks, final: true, interval: BURN_INTERVAL, next: old?.next ?? BURN_INTERVAL, ticks } };
  }
  triggerLifeline(target, now, type);
  return now;
}

function triggerLifeline(p, amount, type) {
  const line = owned(p, 'lifeline').find(({ data }) => !data.magicOnly || type === 'magic')?.data;
  if (!line || !isReady(p, 'lifeline')) return;
  const shields = (p.shields ?? []).reduce((sum, s) => sum + (s.type && s.type !== type ? 0 : s.amount), 0);
  if (p.hp - Math.max(0, amount - shields) >= p.maxHp * line.below) return;
  startTimer(p, 'lifeline', line.cooldown);
  const shield =
    byLevel(p, byRange(p, line.shield) ?? 0, line.levels) +
    bonusAd(p) * (byRange(p, line.bonusAd) ?? 0) +
    bonusStat(p, 'maxHp') * (line.bonusHp ?? 0) +
    p.maxMana * (line.mana ?? 0);
  if (shield > 0) addShield(p, shield, line.duration, { type: line.magicOnly ? 'magic' : undefined, decay: line.decay });
  if (line.omnivamp) setBuff(p, 'mawVamp', { remaining: 5, value: line.omnivamp }); // 전투가 이어지면 갱신 (itemPassive.js)
  if (line.size) setBuff(p, 'lifelineSize', { remaining: line.sizeTime, size: line.size });
  if (line.regrow) {
    const r = line.regrow;
    const total = byLevel(p, r.heal) + (bonusStat(p, 'armor') + bonusStat(p, 'magicResist')) * r.bonusResist;
    setBuff(p, 'regrow', { remaining: r.duration, maxHp: byLevel(p, r.maxHp), perSecond: total / r.duration, moveSpeed: r.moveSpeed, tenacity: r.tenacity, size: r.size });
  }
}

/** 지속 피해를 건다. 같은 이름이면 횟수만 다시 채운다 (겹치지 않는다) */
export function addBurn(target, key, burn) {
  const old = target.burns?.[key];
  target.burns = { ...target.burns, [key]: { interval: BURN_INTERVAL, next: old?.next ?? burn.interval ?? BURN_INTERVAL, ...burn } };
}

/** 매 틱 (투사체 적중 뒤): 지속 피해. players: 시전자 찾기용 */
export function tickBurns(units, players, dt, ctx) {
  for (const id in units) {
    const u = units[id];
    if (!u.burns) continue;
    if (u.hp <= 0 || u.destroyed) {
      u.burns = null;
      continue;
    }
    for (const key of Object.keys(u.burns)) {
      const now = u.burns[key];
      const b = { ...now, next: now.next - dt };
      const hit = b.next <= EPSILON;
      if (hit) {
        b.next += b.interval;
        b.ticks -= 1;
      }
      // 피해를 주기 전에 저장한다 (이 피해로 새로 걸리는 것, 예: 죽음의 무도가 지워지지 않게)
      const { [key]: _old, ...rest } = u.burns;
      u.burns = b.ticks > 0 ? { ...rest, [key]: b } : rest;
      if (hit) {
        if (b.summoner) dealSummonerDamage(players[b.ownerId], u, b.raw, b.type, b.summoner, ctx); // 점화 (summoners.js)
        else dealItemDamage(players[b.ownerId], u, b.raw, b.type, ctx, { dot: true, final: b.final, area: true });
        if (b.blast) ctx.events.push({ type: 'itemFx', shape: 'ring', sourceId: b.ownerId, targetId: u.id, x: u.x, y: u.y, radius: 120, color: 'magic' });
      }
    }
    if (!Object.keys(u.burns).length) u.burns = null;
  }
}

/** 둔화를 건다 (챔피언·미니언) */
export function slowUnit(owner, target, source, value, duration) {
  if (isTurret(target)) return;
  if (isChampion(target)) {
    setEffect(target, source, { kind: 'slow', value, duration });
    if (owner && isMelee(owner)) onControl(owner);
  } else if (!(target.itemSlow?.value > value)) target.itemSlow = { value, remaining: duration };
}

/** 이동 불가 효과를 걸었을 때 (skills.js) */
export function onImmobilize(owner, target) {
  if (!owner?.items || !isChampion(target)) return;
  const cmd = ownedOne(owner, 'command');
  if (cmd) setBuff(target, 'vulnerable', { remaining: cmd.duration, value: cmd.value });
  steadfast(target, 2);
  onControl(owner);
}

function onControl(owner) {
  const ever = ownedOne(owner, 'everlasting');
  if (!ever || !isReady(owner, 'everlasting')) return;
  startTimer(owner, 'everlasting', ever.cooldown);
  addShield(owner, ever.base + owner.mana * ever.mana, ever.duration);
}

/** 대자연의 힘 중첩 */
export function steadfast(player, add = 1) {
  const s = ownedOne(player, 'steadfast');
  if (s) addBuffStack(player, 'steadfast', { duration: s.duration, maxStacks: s.maxStacks, add });
}

/** 피해가 들어간 뒤 (공격자 쪽 아이템) */
export function afterDamage(attacker, target, type, dealt, source, ctx, skill) {
  if (!attacker?.items || attacker === target || !(dealt.amount > 0) || isTurret(target)) return;
  const champ = isChampion(target);
  if (champ) {
    // 디버프: 모든 피해
    if (owned(attacker, 'wounds').some(({ data }) => data === type)) applyWounds(target);
    const carve = type === 'physical' && ownedOne(attacker, 'carve');
    if (carve) addBuffStack(target, 'carve', { duration: carve.duration, maxStacks: carve.maxStacks, value: carve.perStack });
    const vile = type === 'magic' && source !== 'attack' && ownedOne(attacker, 'vileDecay');
    if (vile) addBuffStack(target, 'vileDecay', { duration: vile.duration, maxStacks: vile.maxStacks, value: vile.perStack });
    const reaver = ownedOne(attacker, 'shieldReaver');
    if (reaver) {
      const value = byRange(attacker, reaver.value);
      if (!getBuff(target, 'shieldReaver')) reduceShields(target, value);
      setBuff(target, 'shieldReaver', { remaining: reaver.duration, value });
    }
    const dance = type !== 'physical' && ownedOne(attacker, 'spelldance');
    if (dance) setEffect(attacker, 'spelldance', { kind: 'flat', value: dance.moveSpeed, duration: dance.duration });
    if (type === 'physical' && getBuff(attacker, 'elixir')?.physicalVamp) heal(attacker, dealt.amount * attacker.buffs.elixir.physicalVamp, ctx);
    trackStormsurge(attacker, target, dealt.amount, ctx);
  }
  const fervor = type === 'physical' && ownedOne(attacker, 'fervor');
  if (fervor) setEffect(attacker, 'fervor', { kind: 'flat', value: fervor.moveSpeed, duration: fervor.duration });

  if (source !== 'item') {
    if (champ) championHit(attacker, target, source, ctx);
    if (source === 'skill') skillDamageHit(attacker, target, dealt.amount, skill, ctx);
  }
  // 징수의 총: 체력이 5% 아래로 떨어진 챔피언 처형
  const reap = champ && target.hp > 0 && !target.stasis && !target.invulnerable && ownedOne(attacker, 'execute');
  if (reap && target.hp < target.maxHp * reap.below) {
    const amount = target.hp;
    target.hp = 0;
    ctx.events.push({ type: 'damage', damageType: 'true', targetId: target.id, sourceId: attacker.id, raw: amount, amount, crit: false, item: true });
  }
}

/** 고통스러운 상처. 이미 있으면 더 오래 남은 쪽을 쓴다 (점화 5초가 아이템 3초로 줄지 않게) */
export function applyWounds(target, duration = 3) {
  setBuff(target, 'wounds', { remaining: Math.max(duration, getBuff(target, 'wounds')?.remaining ?? 0), value: WOUNDS });
}

/** 챔피언을 평타·스킬로 맞혔을 때의 추가 피해 */
function championHit(attacker, target, source, ctx) {
  for (const { id, data } of owned(attacker, 'firstHit')) {
    if (!isReady(attacker, `firstHit${id}`)) continue;
    startTimer(attacker, `firstHit${id}`, data.cooldown);
    dealItemDamage(attacker, target, data.damage, 'magic', ctx);
  }
  // 월식: 2초 안에 서로 다른 평타·스킬 2번
  const moon = ownedOne(attacker, 'eclipse');
  if (moon && isReady(attacker, 'eclipse')) {
    const key = `eclipse:${target.id}`;
    if (!getBuff(attacker, key)) setBuff(attacker, key, { remaining: moon.window });
    else {
      dropBuff(attacker, key);
      startTimer(attacker, 'eclipse', moon.cooldown);
      dealItemDamage(attacker, target, target.maxHp * byRange(attacker, moon.maxHp), 'physical', ctx);
      addShield(attacker, byRange(attacker, moon.shield) + bonusAd(attacker) * byRange(attacker, moon.bonusAd), moon.duration);
    }
  }
  const elixir = getBuff(attacker, 'elixir');
  if (elixir?.trueDamage && isReady(attacker, 'elixirHit')) {
    startTimer(attacker, 'elixirHit', 5);
    dealItemDamage(attacker, target, elixir.trueDamage, 'true', ctx);
  }
}

/** 스킬 피해가 들어갔을 때 (표식 피해 포함) */
function skillDamageHit(attacker, target, amount, skill, ctx) {
  const champ = isChampion(target);
  // 화상
  for (const { id, data } of owned(attacker, 'burn')) {
    const perSecond = (data.base ?? 0) + attacker.abilityPower * (data.apRatio ?? 0) + target.maxHp * (data.maxHp ?? 0);
    addBurn(target, `burn${id}:${attacker.id}`, { ownerId: attacker.id, type: 'magic', raw: perSecond * BURN_INTERVAL, ticks: Math.round(data.duration / BURN_INTERVAL) });
    if (champ && data.apPerChampion) setBuff(attacker, 'blackfire', { remaining: data.duration, value: data.apPerChampion });
  }
  const frost = ownedOne(attacker, 'skillSlow');
  if (frost && target.hp < target.maxHp * (frost.below ?? 2)) slowUnit(attacker, target, 'skillSlow', frost.slow, frost.duration);
  // 루덴의 메아리: 대상과 주변 적에게, 남은 메아리는 대상에게 20%씩
  const echo = ownedOne(attacker, 'echo');
  if (echo && isReady(attacker, 'echo')) {
    startTimer(attacker, 'echo', echo.cooldown);
    const raw = echo.base + attacker.abilityPower * echo.apRatio;
    const others = enemiesNear(ctx, attacker.team, target.x, target.y, echo.radius, target).slice(0, echo.count - 1);
    const rest = echo.count - 1 - others.length;
    dealItemDamage(attacker, target, raw * (1 + rest * echo.extraRatio), 'magic', ctx);
    for (const u of others) {
      ctx.events.push({ type: 'itemFx', shape: 'arc', sourceId: attacker.id, targetId: u.id, x: target.x, y: target.y, tx: u.x, ty: u.y, color: 'magic' });
      dealItemDamage(attacker, u, raw, 'magic', ctx, { area: true });
    }
  }
  if (champ) {
    const charge = ownedOne(attacker, 'shapedCharge');
    if (charge && isReady(attacker, 'shapedCharge')) {
      startTimer(attacker, 'shapedCharge', charge.cooldown);
      dealItemDamage(attacker, target, byRange(attacker, charge.base) + attacker.lethality * byRange(attacker, charge.lethality), 'true', ctx);
    }
    const shock = ownedOne(attacker, 'skillShock');
    if (shock) dealItemDamage(attacker, target, attacker.maxMana * byRange(attacker, shock.mana), 'physical', ctx);
    const far = ownedOne(attacker, 'hypershot');
    if (far && Math.hypot(attacker.x - target.x, attacker.y - target.y) >= far.range) target.revealed = Math.max(target.revealed ?? 0, far.duration);
    const fog = skill === 'R' && ownedOne(attacker, 'hatefog');
    if (fog) {
      const radius = Math.min(fog.maxRadius, fog.minRadius + amount * fog.radiusPerDamage);
      ctx.zones?.push({ kind: 'hatefog', ownerId: attacker.id, team: attacker.team, x: target.x, y: target.y, radius, remaining: fog.duration, total: fog.duration, perSecond: fog.base + attacker.abilityPower * fog.apRatio, magicResist: fog.magicResist });
    }
    // 벼락폭풍검: 준비된 충전이 스킬로도 발동
    if (owned(attacker, 'energized').some(({ data }) => data.bySkill)) fireEnergized(attacker, target, ctx);
  }
  const will = ownedOne(attacker, 'focusedWill');
  if (will) addBuffStack(attacker, 'focusedWill', { duration: will.duration, maxStacks: will.maxStacks });
}

/** 폭풍 쇄도: 2.5초 안에 챔피언 최대 체력의 25%를 깎으면 2초 뒤 번개 */
function trackStormsurge(attacker, target, amount, ctx) {
  const s = ownedOne(attacker, 'stormsurge');
  if (!s || !isReady(attacker, 'stormsurge')) return;
  const key = `storm:${target.id}`;
  const hits = [...(getBuff(attacker, key)?.hits ?? []).filter((h) => h.until > (ctx.time ?? 0)), { until: (ctx.time ?? 0) + s.window, amount }];
  if (hits.reduce((sum, h) => sum + h.amount, 0) < target.maxHp * s.ratio) {
    setBuff(attacker, key, { remaining: s.window, hits });
    return;
  }
  dropBuff(attacker, key);
  startTimer(attacker, 'stormsurge', s.cooldown);
  addBurn(target, `squall:${attacker.id}`, { ownerId: attacker.id, type: 'magic', raw: s.base + attacker.abilityPower * s.apRatio, interval: s.delay, ticks: 1, blast: s.radius });
}
