// 아이템 고유 효과 (평타·스킬에 반응하는 것). 숫자는 items.js의 ITEMS[번호].effects에 있다.
//
// 적중 시(on-hit): 평타가 맞을 때, 그리고 챔피언 데이터의 onHitSkills에 적힌 스킬이 맞을 때 (레인저 Q)
// - onHit: 추가 피해. 고정 + 주문력 계수 + 대상의 현재 체력 비율
// - spellblade(주문 검): 스킬을 쓰면 준비되고, 다음 적중에 추가 피해. 재사용 대기시간 중에 쓴 스킬로는 준비되지 않는다
// - thirdHit(크라켄): N번째 적중마다 추가 피해, 대상이 잃은 체력에 비례해 증가
// - slowHit(몰락한 왕의 검): 챔피언을 N번 맞히면 둔화
// - rage(구인수): 적중마다 공격속도 중첩, 최대 중첩이면 N번째 적중마다 적중 시 효과를 한 번 더
// - lightDark(경계): 챔피언을 맞힐 때마다 저항 ↔ 관통력이 번갈아 쌓인다
// - hitSpeed(탐식의 망치·삼위일체): 적중하면 잠시 이동속도
// - reap(수확의 낫): 적중 시 회복, 미니언 처치 골드
// 포탑: 주문 검·고정(계수) 피해·구인수 중첩만 적용. 체력 비례, 크라켄, 이동속도, 회복은 없다
// 같은 아이템을 여러 개 가져도 효과는 하나만 적용된다
//
// 상태: player.itemState { spellblade: { ready, cooldown }, [번호]: { count, remaining, … } } (바뀔 때마다 새 객체로 교체)
// 추가 피해는 적중 시 피해라 흡혈·모든 피해 흡혈이 적용되고, 치명타는 없다.
//
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { getItem, changeStat, addItemStacks, transformItem } from './items.js';
import { getChampion } from './champions/index.js';
import { dealItemDamage } from './damage.js';
import { setEffect } from './effects.js';
import { heal, addShield } from './combat.js';
import { nextRandom, computeCritChance } from './damage.js';
import { getBuff, setBuff, dropBuff, isReady, startTimer, reduceTimer } from './buffs.js';
import { owned, ownedOne, byRange, byLevel, isMelee, bonusStat, enemiesNear } from './itemUtil.js';
import { addBurn } from './itemDamage.js';

const EPSILON = 1e-6;
const ZONE_SLOW_TIME = 0.1; // 서리 영역을 벗어난 뒤 둔화가 남는 시간 (매 틱 새로 건다)

const setState = (player, key, value) => {
  player.itemState = { ...player.itemState, [key]: value };
};

/** 스킬을 썼을 때 (시전이 끝나 발동하기 직전): 궁극기 효과, 주문 검 준비 */
export function onAbilityCast(player, skill) {
  if (skill === 'R') {
    const drive = ownedOne(player, 'overdrive');
    if (drive && isReady(player, 'overdrive')) {
      startTimer(player, 'overdrive', drive.cooldown);
      setEffect(player, 'overdriveAttack', { kind: 'attackSpeed', value: byRange(player, drive.attackSpeed), duration: drive.duration });
      setEffect(player, 'overdriveMove', { kind: 'percent', value: byRange(player, drive.moveSpeed), duration: drive.duration });
    }
    const barrage = ownedOne(player, 'barrage');
    if (barrage && isReady(player, 'barrage')) {
      startTimer(player, 'barrage', barrage.cooldown);
      setBuff(player, 'barrage', { remaining: barrage.duration, stacks: barrage.attacks });
    }
  }
  const blade = owned(player, 'spellblade')[0];
  if (!blade) return;
  const st = player.itemState.spellblade;
  if (st?.cooldown > EPSILON && !player.noCooldown) return;
  setState(player, 'spellblade', { ready: blade.data.duration, cooldown: 0 });
}

const bladeReady = (player) => player.itemState?.spellblade?.ready > EPSILON;

/** 아이템 효과로 오르는 추가 공격속도 (attack.js computeAttackSpeed) */
export function itemAttackSpeed(player) {
  if (!player.items) return 0;
  let bonus = 0;
  if (bladeReady(player)) bonus += owned(player, 'spellblade')[0]?.data.attackSpeed ?? 0;
  for (const { id, data } of owned(player, 'rage')) bonus += (player.itemState[id]?.count ?? 0) * data.attackSpeed;
  if (getBuff(player, 'barrage')) bonus += ownedOne(player, 'barrage')?.attackSpeed ?? 0;
  return bonus;
}

/**
 * 적중 시 효과 (평타·적중 시 스킬의 피해가 들어간 뒤)
 * @param {object|null} hit  평타 정보 (스킬이면 null, attack.js)
 * @param {{ events: object[], zones?: object[] }} ctx  zones: 새로 생긴 영역을 넣을 곳 (update.js)
 */
export function applyItemOnHit(attacker, target, ctx, hit = null) {
  if (!attacker?.items || attacker.dead) return;
  const bolt = !!hit?.bolt; // 루난의 탄환·튕긴 번개: 적중 시 효과만 (주문 검·충전·평타 한 번당 효과 제외)
  if (hit?.healOnHit) {
    // 넘친 회복은 잠시 보호막으로
    const healed = heal(attacker, hit.healOnHit, ctx) ?? 0;
    if (attacker.hp >= attacker.maxHp) addShield(attacker, hit.healOnHit - healed, hit.shieldTime, { key: 'lightshield' });
  }
  const isTurret = target.unitType === 'turret';
  const isChampion = target.unitType === 'champion';
  const raw = { physical: 0, magic: 0 };
  let times = 1; // 적중 시 효과를 적용하는 횟수

  // 주문 검
  const blade = !bolt && bladeReady(attacker) && owned(attacker, 'spellblade')[0];
  if (blade) {
    const d = blade.data;
    raw[d.damageType] += attacker.baseAttackDamage * d.baseAd + attacker.abilityPower * (d.apRatio ?? 0) + attacker.critChance * (d.critFlat ?? 0);
    times += d.extraOnHit ?? 0;
    if (d.mana) restoreMana(attacker, attacker.baseAttackDamage * d.mana.baseAd + attacker.critChance * d.mana.critFlat, ctx);
    if (d.heal) heal(attacker, attacker.abilityPower * d.heal.apRatio + bonusHp(attacker) * d.heal.bonusHp, ctx);
    if (d.frost) ctx.zones?.push({ x: target.x, y: target.y, team: attacker.team, radius: d.frost.radius, slow: d.frost.slow, remaining: d.frost.duration, total: d.frost.duration });
    setState(attacker, 'spellblade', { ready: 0, cooldown: d.cooldown });
  }

  // 구인수: 최대 중첩이면 N번째 적중마다 한 번 더. 그다음 중첩을 쌓는다
  for (const { id, data } of owned(attacker, 'rage')) {
    const st = attacker.itemState[id] ?? { count: 0, hits: 0 };
    let hits = st.count >= data.maxStacks ? st.hits + 1 : 0;
    if (hits >= data.everyHit) {
      times += 1;
      hits = 0;
    }
    setState(attacker, id, { count: Math.min(data.maxStacks, st.count + 1), hits, remaining: data.duration });
  }

  // 추가 피해
  for (const { data } of owned(attacker, 'onHit')) {
    if (data.championsOnly && !isChampion) continue;
    let one = (data.base ?? 0) + attacker.abilityPower * (data.apRatio ?? 0) + attacker.maxMana * (data.mana ?? 0) + attacker.maxHp * (byRange(attacker, data.maxHp) ?? 0);
    if (data.currentHp && !isTurret) {
      const part = target.hp * byRange(attacker, data.currentHp);
      one += target.unitType === 'minion' ? Math.min(part, data.minionMax) : part;
    }
    raw[data.damageType] += one * times;
  }

  // 크라켄: N번째 적중
  if (!isTurret) {
    for (const { id, data } of owned(attacker, 'thirdHit')) {
      let count = (attacker.itemState[id]?.count ?? 0) + times;
      if (count >= data.hits) {
        count -= data.hits;
        const missing = 1 - target.hp / target.maxHp;
        raw.physical += byLevel(attacker, byRangeList(attacker, data), data.levels) * (1 + data.missingHp * missing);
      }
      setState(attacker, id, { count, remaining: data.window });
    }
  }

  if (!bolt) {
    raw.physical += attackPhysical(attacker, target, ctx);
    if (target.unitType === 'minion') for (const { data } of owned(attacker, 'helpingHand')) raw.physical += data;
  }

  for (const type in raw) dealItemDamage(attacker, target, raw[type], type, ctx, { onHit: true });
  if (!bolt) attackExtras(attacker, target, ctx, hit);

  if (isTurret) return;
  for (const { id, data } of owned(attacker, 'hitSpeed')) setEffect(attacker, `item${id}`, { kind: 'flat', value: data.moveSpeed, duration: data.duration });
  for (const { data } of owned(attacker, 'reap')) heal(attacker, data.heal * times, ctx);
  if (!isChampion) return;

  // 몰락한 왕의 검: 챔피언을 N번 맞히면 둔화
  for (const { id, data } of owned(attacker, 'slowHit')) {
    const st = attacker.itemState[id];
    if (st?.cooldown > EPSILON) continue;
    const count = (st?.count ?? 0) + times;
    if (count < data.hits) setState(attacker, id, { count, remaining: data.window });
    else {
      setEffect(target, `item${id}`, { kind: 'slow', value: data.slow, duration: data.duration });
      setState(attacker, id, { count: 0, cooldown: data.cooldown });
    }
  }
  // 경계: 빛(저항) → 어둠(관통력) → 빛 …
  for (const { id, data } of owned(attacker, 'lightDark')) {
    const st = attacker.itemState[id] ?? { light: 0, lightTime: 0, dark: 0, darkTime: 0, next: 'light' };
    const next = st.next === 'light'
      ? { ...st, light: Math.min(data.maxStacks, st.light + 1), lightTime: data.duration, next: 'dark' }
      : { ...st, dark: Math.min(data.maxStacks, st.dark + 1), darkTime: data.duration, next: 'light' };
    setLightDark(attacker, id, next, data);
  }
}

const byRangeList = (player, data) => (isMelee(player) ? data.melee : data.ranged);

/** 평타 한 번에 더해지는 물리 피해: 선체파괴자, 강철심장, 망자의 갑옷 */
function attackPhysical(p, target, ctx) {
  const isTurret = target.unitType === 'turret';
  const isChampion = target.unitType === 'champion';
  let raw = 0;
  for (const { id, data } of owned(p, 'skipper')) {
    if (!isTurret && !isChampion) continue;
    const count = (p.itemState[id]?.count ?? 0) + 1;
    if (count >= data.hits) {
      const part = byRange(p, isTurret ? data.structure : data.champion);
      raw += p.baseAttackDamage * part.baseAd + p.maxHp * part.maxHp;
      dropState(p, id);
    } else setState(p, id, { count, remaining: data.window });
  }
  const wreck = ownedOne(p, 'momentum');
  if (wreck && p.momentum > 0) {
    raw += (wreck.base + p.baseAttackDamage * wreck.baseAd) * (p.momentum / wreck.moveSpeed);
    p.momentum = 0;
  }
  const colossal = isChampion && owned(p, 'colossal')[0];
  const key = `colossal:${target.id}`;
  if (colossal && getBuff(p, key)?.charge >= colossal.data.charge - EPSILON) {
    const amount = colossal.data.base + p.maxHp * colossal.data.maxHp;
    raw += amount;
    dropBuff(p, key);
    startTimer(p, key, colossal.data.cooldown);
    addItemStacks(p, colossal.id, Math.round(amount * colossal.data.growth));
    ctx.events.push({ type: 'itemFx', shape: 'ring', sourceId: p.id, targetId: target.id, x: target.x, y: target.y, radius: 130, color: 'gold' });
  }
  return raw;
}

/** 평타 한 번에 따라오는 나머지: 충전, 쪼개기, 고정 피해, 재사용 대기시간 감소, 마나순환 */
function attackExtras(p, target, ctx, hit) {
  const isTurret = target.unitType === 'turret';
  if (!isTurret) {
    const hunter = target.unitType === 'champion' && ownedOne(p, 'nightstalker');
    if (hunter && getBuff(p, 'nightstalker')) {
      dropBuff(p, 'nightstalker');
      dealItemDamage(p, target, hunter.base + p.lethality * hunter.lethality, 'true', ctx, { onHit: true });
    }
    cleave(p, target, ctx);
  } else {
    // 요새파괴자: 처치 뒤 첫 포탑 평타
    const sabotage = ownedOne(p, 'sabotage');
    if (sabotage && getBuff(p, 'sabotage')) {
      dropBuff(p, 'sabotage');
      addBurn(target, `sabotage:${p.id}`, { ownerId: p.id, type: 'true', raw: (byRange(p, sabotage.base) + p.lethality * byRange(p, sabotage.lethality)) / (sabotage.duration * 2), ticks: sabotage.duration * 2 });
    }
    const elixir = getBuff(p, 'elixir');
    if (elixir?.trueDamage) dealItemDamage(p, target, elixir.trueDamage, 'true', ctx);
  }
  fireEnergized(p, target, ctx);
  const charged = owned(p, 'energized');
  if (charged.length) p.energy = Math.min(100, (p.energy ?? 0) + ENERGY_PER_ATTACK + charged.reduce((sum, { data }) => sum + (data.extraCharge ?? 0), 0));
  const transcend = ownedOne(p, 'transcend');
  if (transcend) for (const k of ['Q', 'W', 'E']) if (p.skills[k]) p.skills[k].cooldown *= 1 - transcend;
  for (const { id, data } of owned(p, 'firstHit')) if (data.perAttack) reduceTimer(p, `firstHit${id}`, data.perAttack);
  const flurry = ownedOne(p, 'flurry');
  if (flurry) reduceTimer(p, 'flurry', hit?.crit ? flurry.perCrit : flurry.perAttack);
  if (hit) manaflow(p, target, 'attack');
}

const ENERGY_PER_ATTACK = 6;

/** 히드라 계열: 대상 주변 적에게 물리 피해 */
function cleave(p, target, ctx) {
  const c = ownedOne(p, 'cleave');
  if (!c) return;
  const empowered = getBuff(p, 'titanic');
  dropBuff(p, 'titanic');
  if (empowered) dealItemDamage(p, target, p.maxHp * byRange(p, empowered.maxHp), 'physical', ctx, { onHit: true });
  const raw = p.attackDamage * (byRange(p, c.ad) ?? 0) + p.maxHp * ((byRange(p, c.maxHp) ?? 0) + (empowered ? byRange(p, empowered.behind) : 0));
  for (const u of enemiesNear(ctx, p.team, target.x, target.y, c.radius, target)) {
    // 거대한 히드라는 대상 뒤쪽만
    if (c.behind && (u.x - target.x) * (target.x - p.x) + (u.y - target.y) * (target.y - p.y) <= 0) continue;
    dealItemDamage(p, u, raw, 'physical', ctx, { onHit: c.lifeSteal, area: true });
  }
}

/** 충전이 가득 찼으면 모든 충전 효과를 한꺼번에 발동한다 */
export function fireEnergized(p, target, ctx) {
  if (!(p.energy >= 100 - EPSILON)) return false;
  p.energy = 0;
  const minion = target.unitType === 'minion';
  for (const { data } of owned(p, 'energized')) {
    if (data.magic) dealItemDamage(p, target, minion ? data.minion ?? data.magic : data.magic, 'magic', ctx, { onHit: true });
    if (target.unitType !== 'turret' && data.currentHp) {
      const part = target.hp * byRange(p, data.currentHp);
      dealItemDamage(p, target, target.unitType === 'champion' ? part : Math.min(part, data.cap), 'physical', ctx, { onHit: true });
    }
    if (data.lethality) setBuff(p, 'firmament', { remaining: data.lethalityTime, value: byRange(p, data.lethality) });
    if (data.haste) setEffect(p, 'bolt', { kind: 'percent', value: data.haste, duration: data.hasteTime });
    if (data.chain) {
      let from = target;
      const hitIds = new Set([target.id]);
      const count = Math.floor(byLevel(p, data.chain));
      for (let i = 1; i < count; i++) {
        const next = enemiesNear(ctx, p.team, from.x, from.y, data.radius).find((u) => !hitIds.has(u.id));
        if (!next) break;
        hitIds.add(next.id);
        ctx.events.push({ type: 'itemFx', shape: 'arc', sourceId: p.id, targetId: next.id, x: from.x, y: from.y, tx: next.x, ty: next.y, color: 'magic' });
        dealItemDamage(p, next, next.unitType === 'minion' ? data.minion : data.magic, 'magic', ctx, { area: true });
        if (i === 1 && next.hp > 0) applyItemOnHit(p, next, ctx, { bolt: true });
        from = next;
      }
    }
  }
  return true;
}

/** 평타를 발사하는 순간 (attack.js): 피해 정보 hit를 바꾸고, 루난의 탄환을 ctx.shots에 넣는다 */
export function onAttackLaunch(p, target, hit, ctx) {
  if (!p.items) return;
  const isChampion = target.unitType === 'champion';
  const practice = owned(p, 'practice')[0];
  if (practice) addItemStacks(p, practice.id, byRange(p, practice.data));
  const flurry = isChampion && ownedOne(p, 'flurry');
  if (flurry && isReady(p, 'flurry')) {
    startTimer(p, 'flurry', flurry.cooldown);
    setEffect(p, 'flurry', { kind: 'attackSpeed', value: flurry.attackSpeed, duration: flurry.duration });
  }
  if (target.unitType === 'turret') return;
  const barrage = ownedOne(p, 'barrage');
  const shots = getBuff(p, 'barrage');
  if (barrage && shots) {
    if (shots.stacks > 1) setBuff(p, 'barrage', { ...shots, stacks: shots.stacks - 1 });
    else dropBuff(p, 'barrage');
    if (hit.crit) hit.trueRatio = barrage.trueRatio;
    else {
      hit.crit = true;
      hit.critDamage *= barrage.critRatio;
    }
  }
  const strike = isChampion && ownedOne(p, 'lightshield');
  const key = `lightshield:${target.id}`;
  if (strike && isReady(p, key)) {
    startTimer(p, key, strike.cooldown);
    if (!hit.crit) hit.critDamage *= strike.critRatio;
    hit.crit = true;
    hit.shieldTime = strike.shieldTime;
    hit.healOnHit = p.baseAttackDamage * byRange(p, strike.baseAd) + (p.maxHp - p.hp) * strike.missingHp;
  }
  const bolts = !isMelee(p) && ownedOne(p, 'bolts');
  if (bolts) {
    const atk = getChampion(p.championId).attack;
    const others = enemiesNear(ctx, p.team, p.x, p.y, atk.range + p.gameplayRadius + (p.bonusRange ?? 0), target).slice(0, bolts.count);
    for (const u of others) {
      const crit = computeCritChance(p) > 0 && nextRandom(ctx.rng) < computeCritChance(p);
      ctx.shots?.push({ kind: 'attack', ownerId: p.id, targetId: u.id, x: p.x, y: p.y, speed: atk.projectileSpeed, radius: Math.round(atk.projectileRadius * 0.7), hit: { raw: p.attackDamage * bolts.adRatio, crit, critDamage: p.critDamage, bolt: true } });
    }
  }
}

/** 스킬이 적에게 맞았을 때 (skills.js, 시전 한 번에 한 번) */
export function onSkillLanded(p, target) {
  manaflow(p, target, 'skill');
}

/** 마나순환: 8초마다 충전 하나. 적중하면 최대 마나 증가 (챔피언은 두 배). 360이 되면 상위 아이템으로 변한다 */
function manaflow(p, target, by) {
  const flow = ownedOne(p, 'manaflow');
  if (!flow || target.unitType === 'turret' || (by === 'attack' && !flow.onAttack)) return;
  if ((p.timers.manaflow ?? 0) > (flow.charges - 1) * flow.recharge + EPSILON) return; // 충전 없음
  if ((p.itemStacks.manaflow ?? 0) < MANAFLOW_MAX) {
    startTimer(p, 'manaflow', (p.timers.manaflow ?? 0) + flow.recharge);
    addItemStacks(p, 'manaflow', flow.mana * (target.unitType === 'champion' ? 2 : 1));
  }
  if (flow.into && p.itemStacks.manaflow >= MANAFLOW_MAX) transformItem(p, owned(p, 'manaflow')[0].id, flow.into);
}
export const MANAFLOW_MAX = 360;

/** 경계 중첩을 바꾸고 저항·관통력 차이를 적용한다. next가 null이면 모두 없앤다 */
function setLightDark(player, id, next, data) {
  const before = player.itemState[id] ?? {};
  const resist = next?.light ? next.light * byLevel(player, data.resist) : 0;
  const pen = next?.dark ? next.dark * data.pen : 0;
  for (const stat of ['armor', 'magicResist']) changeStat(player, stat, before.resist ?? 0, resist);
  for (const stat of ['armorPen', 'magicPen']) changeStat(player, stat, before.pen ?? 0, pen);
  setState(player, id, next && { ...next, resist, pen });
}

const bonusHp = (player) => bonusStat(player, 'maxHp');

function restoreMana(player, amount, ctx) {
  const before = player.mana;
  player.mana = Math.min(player.maxMana, player.mana + amount);
  ctx.events.push({ type: 'manaRestore', targetId: player.id, amount: player.mana - before });
}

/** 아이템 상태 하나를 지운다 (능력치를 바꿔 둔 것은 되돌린다) */
function dropState(player, key) {
  if (player.itemState[key]?.next) setLightDark(player, key, null, { resist: [0, 0], pen: 0 });
  const { [key]: _gone, ...rest } = player.itemState;
  player.itemState = rest;
}

/** 매 틱: 남은 시간 감소, 끝난 중첩과 팔아 버린 아이템의 상태 지우기 */
export function tickItemEffects(player, dt) {
  for (const key in player.itemState) {
    const st = player.itemState[key];
    if (key === 'spellblade') {
      const next = { ready: Math.max(0, st.ready - dt), cooldown: Math.max(0, st.cooldown - dt) };
      if (!owned(player, 'spellblade').length || (next.ready <= EPSILON && next.cooldown <= EPSILON)) dropState(player, key);
      else setState(player, key, next);
      continue;
    }
    if (!player.items.includes(Number(key))) {
      dropState(player, key);
      continue;
    }
    if (st.next) {
      const lightTime = Math.max(0, st.lightTime - dt);
      const darkTime = Math.max(0, st.darkTime - dt);
      const next = { ...st, lightTime, darkTime, light: lightTime > EPSILON ? st.light : 0, dark: darkTime > EPSILON ? st.dark : 0 };
      if (!next.light && !next.dark) dropState(player, key);
      else setLightDark(player, key, next, getItem(key).effects.lightDark);
      continue;
    }
    const remaining = Math.max(0, (st.remaining ?? 0) - dt);
    const cooldown = Math.max(0, (st.cooldown ?? 0) - dt);
    if (remaining <= EPSILON && cooldown <= EPSILON) dropState(player, key);
    else setState(player, key, { ...st, remaining, cooldown });
  }
}

/** 죽었을 때: 모든 아이템 상태를 지운다 */
export function clearItemState(player) {
  for (const key in player.itemState) dropState(player, key);
}

/** 미니언 막타: 수확의 낫 골드. 중첩은 player.itemStacks에 남아 다시 사도 이어진다 */
export function onMinionKill(player, minion, ctx) {
  for (const { id, data } of owned(player, 'reap')) {
    const count = player.itemStacks[id] ?? 0;
    if (count >= data.maxKills) continue;
    player.itemStacks = { ...player.itemStacks, [id]: count + 1 };
    const amount = data.gold + (count + 1 === data.maxKills ? data.bonusGold : 0);
    player.gold += amount;
    ctx.events.push({ type: 'gold', targetId: player.id, amount, x: minion.x, y: minion.y - 40 });
  }
}

/** 영역(얼어붙은 건틀릿의 서리): 시간 감소, 안에 있는 적 둔화. 남은 영역 목록을 돌려준다 */
export function updateZones(zones, players, minions, dt, ctx = { events: [] }) {
  const left = zones.map((z) => ({ ...z, remaining: z.remaining - dt })).filter((z) => z.remaining > EPSILON);
  for (const m of Object.values(minions)) {
    m.zoneSlow = 0;
    if (!m.itemSlow) continue;
    m.itemSlow = m.itemSlow.remaining - dt > EPSILON ? { ...m.itemSlow, remaining: m.itemSlow.remaining - dt } : null;
    m.zoneSlow = m.itemSlow?.value ?? 0;
  }
  for (const z of left) {
    const inside = (u) => u.team !== z.team && u.hp > 0 && Math.hypot(u.x - z.x, u.y - z.y) <= z.radius + u.gameplayRadius;
    if (z.kind === 'hatefog') {
      // 악의: 0.5초마다 마법 피해, 안에 있는 동안 마법 저항력 감소
      z.next = (z.next ?? 0) - dt; // 깔리자마자 첫 피해
      const burns = z.next <= EPSILON;
      if (burns) z.next += 0.5;
      for (const u of [...Object.values(players), ...Object.values(minions)]) {
        if (!inside(u) || u.targetable === false) continue;
        setBuff(u, 'hatefog', { remaining: ZONE_SLOW_TIME, value: z.magicResist });
        if (burns) dealItemDamage(players[z.ownerId], u, z.perSecond / 2, 'magic', ctx, { dot: true, area: true });
      }
      continue;
    }
    for (const p of Object.values(players)) if (inside(p)) setEffect(p, 'frost', { kind: 'slow', value: z.slow, duration: ZONE_SLOW_TIME });
    for (const m of Object.values(minions)) if (inside(m)) m.zoneSlow = Math.max(m.zoneSlow, z.slow);
  }
  return left;
}

/** 아이템 칸 표시: { ready: 다음 적중에 발동, cooldown: 남은 초, count: 중첩 } 없으면 null */
export function itemBadge(player, id) {
  if (player.itemBadges) return player.itemBadges[id] ?? null; // 온라인: 서버가 계산해서 보낸 값
  const item = getItem(id);
  if (!item) return null;
  const fx = item.effects ?? {};
  const extra = otherBadge(player, id, fx);
  if (extra) return extra;
  if (fx.reap) return { count: player.itemStacks?.[id] ?? 0 };
  const st = fx.spellblade ? player.itemState?.spellblade : player.itemState?.[id];
  if (!st) return null;
  if (st.next) return { count: st.light + st.dark };
  if (st.cooldown > EPSILON) return { cooldown: st.cooldown };
  if (fx.spellblade) return st.ready > EPSILON ? { ready: true } : null;
  if (fx.thirdHit && st.count >= fx.thirdHit.hits - 1) return { count: st.count, ready: true };
  return st.count ? { count: st.count } : null;
}

// 재사용 대기시간을 보여 줄 효과: [효과 이름, timers 이름]
const TIMED = ['lifeline', 'annul', 'rebirth', 'echo', 'eclipse', 'stormsurge', 'shapedCharge', 'barrage', 'overdrive', 'everlasting', 'cryptbloom', 'flurry'];

function otherBadge(p, id, fx) {
  const item = getItem(id);
  if (item.use) {
    const cooldown = p.timers?.[`use${id}`] ?? 0;
    if (cooldown > 9000) return { count: 0, used: true };
    if (cooldown > EPSILON) return { cooldown };
    return item.stackable || item.use.refill ? { count: p.itemCharges?.[id] ?? 0 } : null;
  }
  if (fx.energized) return p.energy >= 100 - EPSILON ? { ready: true } : { count: Math.floor(p.energy ?? 0) };
  if (fx.firstHit) return p.timers?.[`firstHit${id}`] > EPSILON ? { cooldown: p.timers[`firstHit${id}`] } : null;
  if (fx.nightstalker) return getBuff(p, 'nightstalker') ? { ready: true } : null;
  if (fx.momentum) return p.momentum > 0 ? { count: Math.floor(p.momentum), ready: p.momentum >= fx.momentum.moveSpeed } : null;
  if (fx.colossal) return { count: p.itemStacks?.[id] ?? 0, ready: Object.entries(p.buffs ?? {}).some(([k, b]) => k.startsWith('colossal:') && b.charge >= fx.colossal.charge - EPSILON) };
  if (item.stacking) {
    const n = p.itemStacks?.[item.stacking.key ?? id] ?? 0;
    return { count: fx.practice ? Math.floor(n / 10) : n };
  }
  if (fx.eminence) return { count: p.itemStacks?.[id] ?? 0, ready: !!getBuff(p, 'eminence') };
  for (const kind of TIMED) if (fx[kind] && p.timers?.[kind] > EPSILON) return { cooldown: p.timers[kind] };
  if (fx.madness) {
    const n = Math.min(fx.madness.maxStacks, Math.floor((getBuff(p, 'champCombat')?.elapsed ?? 0) + EPSILON));
    return n ? { count: n } : null;
  }
  if (fx.steadfast || fx.focusedWill) {
    const b = getBuff(p, fx.steadfast ? 'steadfast' : 'focusedWill');
    return b ? { count: b.stacks } : null;
  }
  return null;
}

/** 표시할 것이 있는 아이템의 칸 표시 { [번호]: badge }. 하나도 없으면 null */
export function itemBadges(player) {
  const out = {};
  for (const id of new Set(player.items)) {
    const badge = itemBadge(player, id);
    if (badge) out[id] = badge;
  }
  return Object.keys(out).length ? out : null;
}
