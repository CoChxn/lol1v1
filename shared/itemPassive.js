// 아이템의 상시 효과: 다른 능력치에서 계산되는 능력치, 전투 상태, 주변 효과, 처치·사망 때의 효과. 숫자는 items.js의 effects.
//
// 파생 능력치 (deriveStats): 매 틱, 그리고 사고팔 때 다시 계산한다. player.derived에 지금 더해 둔 값을 기억해 차이만 바꾼다.
//   순서: 추가 마나 → 체력 → 추가 체력 → 공격력 → 주문력(마지막에 라바돈의 비율) → 저항 → 나머지
// 전투 상태: 이번 틱의 피해 이벤트로 판단한다 (recordItemCombat, 피해가 모두 끝난 뒤)
//   champCombat: 챔피언과 피해를 주고받은 뒤 COMBAT_TIME초 동안. elapsed = 이어진 시간
// player는 update에서 복사한 객체라 직접 바꿔도 된다.
import { getItem, changeStat, addItemStacks, MULTIPLY } from './items.js';
import { getBuff, setBuff, dropBuff, addBuffStack, isReady, startTimer, tickBuffs } from './buffs.js';
import { owned, ownedOne, byRange, byLevel, baseStat, bonusAd, enemiesNear, enemyChampionsNear, isChampion, isTurret } from './itemUtil.js';
import { heal, addShield, dropShield, totalShield } from './combat.js';
import { dealItemDamage } from './damage.js';
import { applyWounds, addBurn, steadfast, madnessStacks } from './itemDamage.js';
import { setEffect } from './effects.js';
import { cancelAttack } from './attack.js';
import { cancelRecall, inFountain } from './recall.js';
import { getChampion } from './champions/index.js';
import { addXp, ECONOMY } from './economy.js';
import { visibleSet } from './vision.js';

const EPSILON = 1e-6;
export const COMBAT_TIME = 5; // 마지막 피해 뒤 전투로 보는 시간 (초)

// ---------- 파생 능력치 ----------

/** 스킬 가속 중 궁극기·기본 스킬에만 붙는 것 (skills.js skillCooldown) */
export function skillHaste(player, isUlt) {
  return owned(player, isUlt ? 'ultHaste' : 'basicHaste').reduce((sum, e) => sum + e.data, 0);
}

export function deriveStats(player) {
  if (!player.items) return;
  const old = player.derived ?? {};
  const has = player.items.some((id) => id) || Object.keys(old).length || Object.keys(player.buffs ?? {}).length || player.sizeBonus;
  if (!has) return;
  const base = (stat) => {
    const now = player[stat] ?? 0;
    const was = old[stat] ?? 0;
    return MULTIPLY.includes(stat) ? 1 - (1 - now) / (1 - was) : now - was;
  };
  const next = {};
  const add = (stat, v) => {
    if (!v) return;
    next[stat] = MULTIPLY.includes(stat) ? 1 - (1 - (next[stat] ?? 0)) * (1 - v) : (next[stat] ?? 0) + v;
  };
  const buff = (key) => getBuff(player, key);
  const elixir = buff('elixir');
  const regrow = buff('regrow');

  // 체력
  const bonusMana = Math.max(0, player.maxMana - baseStat(player, 'maxMana'));
  for (const { data } of owned(player, 'awe')) if (data.stat === 'maxHp') add('maxHp', bonusMana * data.bonusMana);
  const warmog = ownedOne(player, 'itemHp');
  if (warmog) add('maxHp', player.items.reduce((sum, id) => sum + (getItem(id)?.stats.maxHp ?? 0), 0) * warmog);
  add('maxHp', elixir?.maxHp);
  add('maxHp', regrow?.maxHp);
  const maxHp = base('maxHp') + (next.maxHp ?? 0);
  const bonusHp = Math.max(0, maxHp - baseStat(player, 'maxHp'));

  // 공격력
  for (const { data } of owned(player, 'awe')) if (data.stat === 'attackDamage') add('attackDamage', player.maxMana * data.mana);
  const claws = ownedOne(player, 'baseAd');
  if (claws) add('attackDamage', player.baseAttackDamage * claws);
  const tyranny = ownedOne(player, 'tyranny');
  if (tyranny) {
    add('attackDamage', bonusHp * tyranny.bonusHp);
    const missing = Math.min(1, (1 - player.hp / maxHp) / (1 - tyranny.fullBelow));
    if (player.hp > 0) add('attackDamage', (base('attackDamage') + (next.attackDamage ?? 0)) * tyranny.missingHp * missing);
  }
  add('attackDamage', buff('eminence')?.value);
  add('attackDamage', elixir?.attackDamage);

  // 주문력
  for (const { data } of owned(player, 'awe')) if (data.stat === 'abilityPower') add('abilityPower', bonusMana * data.bonusMana);
  const infusion = ownedOne(player, 'voidInfusion');
  if (infusion) add('abilityPower', bonusHp * infusion);
  add('abilityPower', elixir?.abilityPower);
  const apMult = (ownedOne(player, 'apMult') ?? 0) + (buff('blackfire')?.value ?? 0);
  if (apMult) add('abilityPower', (base('abilityPower') + (next.abilityPower ?? 0)) * apMult);

  // 저항
  const steady = ownedOne(player, 'steadfast');
  if (steady && buff('steadfast')?.stacks >= steady.maxStacks) {
    add('magicResist', steady.magicResist);
    add('itemMoveSpeedPercent', steady.moveSpeed);
  }
  const jaksho = ownedOne(player, 'resilience');
  if (jaksho && (buff('champCombat')?.elapsed ?? 0) + EPSILON >= jaksho.after) {
    for (const stat of ['armor', 'magicResist']) add(stat, Math.max(0, base(stat) + (next[stat] ?? 0) - baseStat(player, stat)) * jaksho.value);
  }

  // 나머지
  const famine = ownedOne(player, 'famine');
  if (famine) add('abilityHaste', famine.base + Math.max(0, base('attackDamage') + (next.attackDamage ?? 0) - player.baseAttackDamage) * byRange(player, famine.bonusAd));
  add('omnivamp', buff('feast')?.value);
  add('omnivamp', buff('mawVamp')?.value);
  for (const { data } of owned(player, 'madness')) if (data.omnivamp && madnessStacks(player, data) >= data.maxStacks) add('omnivamp', byRange(player, data.omnivamp));
  add('lethality', buff('firmament')?.value);
  add('tenacity', elixir?.tenacity);
  add('tenacity', regrow?.tenacity);
  add('manaRegenBase', elixir?.manaRegen);
  add('itemMoveSpeedPercent', regrow?.moveSpeed);
  const glory = ownedOne(player, 'glory');
  if (glory?.moveSpeed && (player.itemStacks.glory ?? 0) >= glory.speedAt) add('itemMoveSpeedPercent', glory.moveSpeed);
  const haunt = ownedOne(player, 'haunt');
  if (haunt && isReady(player, 'anyCombat')) add('itemMoveSpeed', byRange(player, haunt));
  if (ownedOne(player, 'momentum')) add('itemMoveSpeed', Math.round((player.momentum ?? 0) * 10) / 10);

  for (const stat of new Set([...Object.keys(old), ...Object.keys(next)])) {
    const before = old[stat] ?? 0;
    const after = next[stat] ?? 0;
    if (Math.abs(after - before) < 1e-9) continue;
    changeStat(player, stat, before, after, stat);
    if (stat === 'maxHp' && player.hp > 0) player.hp = Math.min(player.maxHp, player.hp + Math.max(0, after - before));
  }
  player.derived = next;

  // 몸 크기: 강철심장, 스테락의 도전, 원형질 안전벨트, 강철의 영약
  const colossal = ownedOne(player, 'colossal');
  const size = (colossal ? Math.min(colossal.maxSize, (player.maxHp / 1000) * colossal.sizePer1000) : 0) + (buff('lifelineSize')?.size ?? 0) + (regrow?.size ?? 0) + (elixir?.size ?? 0);
  const radius = Math.round(getChampion(player.championId).gameplayRadius * (1 + size) * 10) / 10;
  if (size > 0 || player.sizeBonus) player.gameplayRadius = radius;
  player.sizeBonus = size;
}

// ---------- 매 틱 ----------

/** 매 틱 시작: 시간 감소, 회복, 주변 효과, 파생 능력치. ctx.units가 있어야 주변 효과가 동작한다 */
export function tickItemPassives(player, map, dt, ctx) {
  if (!player.items) return;
  const champCombat = getBuff(player, 'champCombat');
  tickBuffs(player, dt);
  if (getBuff(player, 'champCombat')) setBuff(player, 'champCombat', { ...player.buffs.champCombat, elapsed: champCombat.elapsed + dt });
  if (player.stasis) tickStasis(player, dt, ctx);
  if (inFountain(player, map)) refillPotions(player);
  if (!player.dead && player.hp > 0 && !player.stasis) {
    tickHealing(player, dt);
    tickAuras(player, dt, ctx);
  }
  tickTimeless(player, dt, ctx);
  if (!ownedOne(player, 'ichorShield')) dropShield(player, 'ichor');
  deriveStats(player);
}

function restoreMana(player, amount) {
  const before = player.mana;
  player.mana = Math.min(player.maxMana, player.mana + amount);
  return player.mana - before;
}

function tickHealing(p, dt) {
  const potion = getBuff(p, 'potion');
  if (potion) heal(p, potion.perSecond * dt);
  const regrow = getBuff(p, 'regrow');
  if (regrow) heal(p, regrow.perSecond * dt);
  const defy = getBuff(p, 'defy');
  if (defy) heal(p, defy.perSecond * dt);
  const focus = ownedOne(p, 'enduringFocus');
  if (focus) {
    const missing = Math.min(1, (1 - p.hp / p.maxHp) / (1 - focus.fullBelow)); // 잃은 체력이 많을수록 더 많이
    heal(p, (focus.per5 / 5 + (getBuff(p, 'enduringFocus') ? (byRange(p, focus.afterHit) * missing) / focus.duration : 0)) * dt);
  }
  const enlighten = getBuff(p, 'enlighten');
  if (enlighten) restoreMana(p, p.maxMana * enlighten.perSecond * dt);
  const drain = ownedOne(p, 'drain');
  if (drain) {
    const amount = (getBuff(p, 'drain') ? drain.combat : drain.perSecond) * dt;
    if (p.mana >= p.maxMana) heal(p, amount * drain.healRatio);
    else restoreMana(p, amount);
  }
  const heart = ownedOne(p, 'warmogHeart');
  if (heart && isReady(p, 'warmog') && p.maxHp - baseStat(p, 'maxHp') >= heart.bonusHp) heal(p, p.maxHp * heart.perSecond * dt);
}

function tickAuras(p, dt, ctx) {
  // 불사르기: 피해를 주고받은 뒤 3초 동안 주변 적에게 (0.5초마다)
  const fire = ownedOne(p, 'immolate');
  if (fire && getBuff(p, 'immolate') && isReady(p, 'immolateTick')) {
    startTimer(p, 'immolateTick', 0.5);
    const raw = (fire.base + Math.max(0, p.maxHp - baseStat(p, 'maxHp')) * (fire.bonusHp ?? 0)) * 0.5;
    for (const u of enemiesNear(ctx, p.team, p.x, p.y, fire.radius)) dealItemDamage(p, u, raw * (isChampion(u) ? 1 : 1 + fire.minion), 'magic', ctx, { area: true, dot: true });
  }
  // 끝없는 절망: 챔피언과 전투 중 4초마다
  const anguish = ownedOne(p, 'anguish');
  if (anguish && getBuff(p, 'champCombat')) {
    if (!p.anguishTime) p.anguishTime = anguish.interval;
    p.anguishTime -= dt;
    if (p.anguishTime <= EPSILON) {
      p.anguishTime = anguish.interval;
      ctx.events.push({ type: 'itemFx', shape: 'ring', sourceId: p.id, x: p.x, y: p.y, radius: anguish.radius, color: 'heal' });
      for (const u of enemyChampionsNear(ctx, p, anguish.radius)) {
        const before = u.hp + totalShield(u);
        dealItemDamage(p, u, Math.max(0, p.maxHp - baseStat(p, 'maxHp')) * anguish.bonusHp, 'magic', ctx, { area: true });
        heal(p, Math.max(0, before - u.hp - totalShield(u)) * anguish.healRatio, ctx);
      }
    }
  } else p.anguishTime = 0;
  // 얼어붙은 심장: 주변 적 챔피언 공격속도 감소
  const winter = ownedOne(p, 'wintersCaress');
  if (winter) for (const u of enemyChampionsNear(ctx, p, winter.radius)) setBuff(u, 'chilled', { remaining: winter.duration, value: winter.value });
  // 강철심장: 가까운 챔피언에게 3초 동안 충전
  const colossal = ownedOne(p, 'colossal');
  if (colossal) {
    for (const u of enemyChampionsNear(ctx, p, colossal.radius)) {
      const key = `colossal:${u.id}`;
      if (isReady(p, key)) setBuff(p, key, { remaining: 0.5, charge: Math.min(colossal.charge, (getBuff(p, key)?.charge ?? 0) + dt) });
    }
  }
  // 선체파괴자: 주변 아군 대포 미니언 강화
  const boarding = ownedOne(p, 'boardingParty');
  if (boarding) {
    for (const u of Object.values(ctx.units ?? {})) {
      if (u.minionType === 'cannon' && u.team === p.team && Math.hypot(u.x - p.x, u.y - p.y) <= boarding.radius) u.resistBonus = byLevel(p, byRange(p, boarding.resist));
    }
  }
  // 케이닉 루컨: 15초 동안 마법 피해가 없으면 마법 보호막
  const bane = ownedOne(p, 'magebane');
  if (!bane) dropShield(p, 'magebane');
  else if (isReady(p, 'magebane') && !p.shields.some((s) => s.key === 'magebane')) addShield(p, p.maxHp * bane.maxHp, 9999, { type: 'magic', key: 'magebane' });
}

/** 영겁의 지팡이: 60초마다 중첩, 다 차면 레벨 업 */
function tickTimeless(p, dt, ctx) {
  const t = ownedOne(p, 'timeless');
  if (!t) return;
  const max = getItem(6657).stacking.max;
  if ((p.itemStacks[6657] ?? 0) >= max) return;
  p.timelessTime = (p.timelessTime ?? 0) + dt;
  if (p.timelessTime + EPSILON < t.interval) return;
  p.timelessTime = 0;
  addItemStacks(p, 6657, 1);
  if (p.itemStacks[6657] < max || p.level >= ECONOMY.maxLevel) return;
  const from = p.level === 1 ? 0 : ECONOMY.xpTable[p.level - 2];
  if (addXp(p, ECONOMY.xpTable[p.level - 1] - from) > 0) ctx.events.push({ type: 'levelUp', targetId: p.id, level: p.level });
}

function refillPotions(p) {
  for (const id of new Set(p.items)) {
    const use = getItem(id)?.use;
    if (use?.refill && (p.itemCharges[id] ?? 0) < use.refill) p.itemCharges = { ...p.itemCharges, [id]: use.refill };
  }
}

/** 이동 뒤: 움직인 거리로 충전·추진력. moved: 이번 틱에 움직인 거리 */
export function trackMovement(player, moved) {
  if (!player.items || player.dead || moved > 500) return; // 부활·귀환은 세지 않는다
  if (owned(player, 'energized').length) player.energy = Math.min(100, (player.energy ?? 0) + moved / 24);
  else player.energy = 0;
  const m = ownedOne(player, 'momentum');
  if (m) player.momentum = Math.min(m.moveSpeed, (player.momentum ?? 0) + (moved / m.distance) * m.moveSpeed);
  else player.momentum = 0;
}

/** 그림자 검: 상대에게 보이지 않은 시간 (update.js, 시야가 정해진 뒤) */
export function trackUnseen(state, dt) {
  for (const p of Object.values(state.players)) {
    const n = ownedOne(p, 'nightstalker');
    if (!n) continue;
    const seen = p.dead || visibleSet(state, p.team === 'blue' ? 'red' : 'blue').has(p.id);
    p.unseen = seen ? 0 : (p.unseen ?? 0) + dt;
    if (p.unseen + EPSILON >= n.unseen) setBuff(p, 'nightstalker', { remaining: n.keep });
  }
}

/** 화면·이동에 쓰는 값 정리 (매 틱, 이동 전) */
export function updateItemFlags(player) {
  if (!player.items) return;
  const rapid = player.energy >= 100 ? owned(player, 'energized').find(({ data }) => data.range)?.data : null;
  const base = getChampion(player.championId).attack.range;
  player.bonusRange = (rapid ? Math.min(rapid.maxRange, base * rapid.range) : 0) + (getBuff(player, 'arcaneAim')?.value ?? 0);
  player.itemGhosted = !!ownedOne(player, 'ghosted') || !!getBuff(player, 'ghosted') || !!getBuff(player, 'summonerGhost');
  player.spellShield = !!ownedOne(player, 'annul') && isReady(player, 'annul') && !player.dead;
}

// ---------- 전투 기록 (이번 틱 피해 이벤트) ----------

export function recordItemCombat(players, ctx) {
  const hits = ctx.events.filter((e) => e.type === 'damage' && e.amount > 0);
  if (!hits.length) return;
  for (const p of Object.values(players)) {
    if (!p.items || p.dead) continue;
    const enemy = (id) => players[id] && players[id].team !== p.team;
    const taken = hits.filter((e) => e.targetId === p.id);
    const dealt = hits.filter((e) => e.sourceId === p.id && e.targetId !== p.id);
    if (!taken.length && !dealt.length) continue;
    const byChampion = taken.filter((e) => enemy(e.sourceId));
    const toChampion = dealt.some((e) => enemy(e.targetId));
    if (taken.length || dealt.some((e) => !e.dot)) setBuff(p, 'immolate', { remaining: 3 }); // 주변 불길·지속 피해만으로는 이어지지 않는다
    startTimer(p, 'anyCombat', COMBAT_TIME);
    if (byChampion.length || toChampion) {
      setBuff(p, 'champCombat', { elapsed: getBuff(p, 'champCombat')?.elapsed ?? 0, remaining: COMBAT_TIME });
      const maw = getBuff(p, 'mawVamp');
      if (maw) setBuff(p, 'mawVamp', { ...maw, remaining: COMBAT_TIME });
    }
    if (toChampion && ownedOne(p, 'drain')) setBuff(p, 'drain', { remaining: ownedOne(p, 'drain').duration });
    const heart = ownedOne(p, 'warmogHeart');
    if (heart && taken.length) startTimer(p, 'warmog', Math.max(p.timers.warmog ?? 0, byChampion.length ? heart.after : heart.afterOther));
    const bane = ownedOne(p, 'magebane');
    if (bane && taken.some((e) => e.damageType === 'magic')) startTimer(p, 'magebane', bane.after);
    if (!byChampion.length) continue;
    if (byChampion.some((e) => e.damageType === 'magic')) steadfast(p);
    const annul = ownedOne(p, 'annul');
    if (annul && !isReady(p, 'annul')) startTimer(p, 'annul', annul); // 챔피언에게 피해를 입으면 처음부터 다시
    const eternity = ownedOne(p, 'eternity');
    if (eternity) restoreMana(p, byChampion.reduce((sum, e) => sum + e.raw, 0) * eternity.damageToMana);
    const focus = ownedOne(p, 'enduringFocus');
    if (focus) setBuff(p, 'enduringFocus', { remaining: focus.duration });
  }
}

/** 덤불 조끼·가시 갑옷: 평타를 맞으면 때린 적에게 마법 피해와 치유 감소 */
export function reflectThorns(target, attacker, ctx) {
  const thorns = ownedOne(target, 'thorns');
  if (!thorns || !attacker || attacker.hp <= 0 || isTurret(attacker)) return;
  if (isChampion(attacker)) applyWounds(attacker);
  dealItemDamage(target, attacker, thorns.base + Math.max(0, target.armor - baseStat(target, 'armor')) * (thorns.bonusArmor ?? 0), 'magic', ctx);
}

/** 주문 보호막으로 스킬을 막는다. 막았으면 true (skills.js, itemActive.js) */
export function blockSpell(target, ctx) {
  const cooldown = ownedOne(target, 'annul');
  if (!cooldown || !isReady(target, 'annul')) return false;
  startTimer(target, 'annul', cooldown);
  target.spellShield = false;
  ctx.events.push({ type: 'spellBlocked', targetId: target.id });
  return true;
}

/** 스킬에 마나를 썼을 때 (억겁의 카탈리스트·영겁의 지팡이) */
export function onManaSpent(player, amount, ctx) {
  const e = ownedOne(player, 'eternity');
  if (e) heal(player, Math.min(e.maxHeal, amount * e.manaToHeal), ctx);
}

export function onLevelUp(player) {
  const e = ownedOne(player, 'enlighten');
  if (e) setBuff(player, 'enlighten', { remaining: e.duration, perSecond: e.maxMana / e.duration });
}

// ---------- 처치·사망 ----------

/** 상대 챔피언을 처치했을 때 (death.js). recent: 3초 안에 피해를 입혔는지 */
export function onTakedown(p, victim, recent, ctx) {
  const glory = ownedOne(p, 'glory');
  if (glory) addItemStacks(p, 'glory', glory.kill);
  const tax = ownedOne(p, 'execute');
  if (tax) {
    p.gold += tax.gold;
    ctx.events.push({ type: 'gold', targetId: p.id, amount: tax.gold, x: victim.x, y: victim.y - 40 });
  }
  if (!recent) return;
  const hubris = owned(p, 'eminence')[0];
  if (hubris) {
    addItemStacks(p, hubris.id, 1);
    setBuff(p, 'eminence', { remaining: hubris.data.duration, value: hubris.data.base + p.itemStacks[hubris.id] * hubris.data.perKill });
  }
  const aim = ownedOne(p, 'arcaneAim');
  if (aim) setBuff(p, 'arcaneAim', { remaining: aim.duration, value: aim.range });
  const flux = ownedOne(p, 'flux');
  if (flux && p.skills.R?.cooldown > 0) {
    const total = p.skills.R.total ?? p.skills.R.cooldown;
    p.skills.R.cooldown = Math.max(0, p.skills.R.cooldown - total * (flux.base + p.lethality * flux.perLethality));
  }
  const feast = ownedOne(p, 'feast');
  if (feast) setBuff(p, 'feast', { remaining: feast.duration, value: feast.omnivamp });
  const sabotage = ownedOne(p, 'sabotage');
  if (sabotage) setBuff(p, 'sabotage', { remaining: sabotage.keep });
  const defy = ownedOne(p, 'defy');
  if (defy && !p.dead) {
    if (p.burns?.pain) {
      const { pain: _gone, ...rest } = p.burns;
      p.burns = Object.keys(rest).length ? rest : null;
    }
    setBuff(p, 'defy', { remaining: defy.duration, perSecond: (bonusAd(p) * defy.bonusAd) / defy.duration });
  }
  const bloom = ownedOne(p, 'cryptbloom');
  if (bloom && !p.dead && isReady(p, 'cryptbloom')) {
    startTimer(p, 'cryptbloom', bloom.cooldown);
    ctx.events.push({ type: 'itemFx', shape: 'ring', sourceId: p.id, x: victim.x, y: victim.y, radius: bloom.radius, color: 'heal' });
    if (Math.hypot(p.x - victim.x, p.y - victim.y) <= bloom.radius) heal(p, bloom.base + p.abilityPower * bloom.apRatio, ctx);
  }
}

/** 죽은 챔피언: 질풍 폭발, 영광 중첩 감소, 상태 지우기 */
export function onItemDeath(victim, players, ctx) {
  for (const key in victim.burns ?? {}) {
    const b = victim.burns[key];
    const owner = players[b.ownerId];
    if (!b.blast || !owner) continue;
    ctx.events.push({ type: 'itemFx', shape: 'ring', sourceId: owner.id, targetId: victim.id, x: victim.x, y: victim.y, radius: b.blast, color: 'magic' });
    for (const u of enemiesNear(ctx, owner.team, victim.x, victim.y, b.blast, victim)) dealItemDamage(owner, u, b.raw, 'magic', ctx, { area: true });
  }
  const glory = ownedOne(victim, 'glory');
  if (glory) addItemStacks(victim, 'glory', -glory.loss);
}

export function clearItemBuffs(player) {
  player.buffs = {};
  player.burns = null;
  player.energy = 0;
  player.momentum = 0;
  player.anguishTime = 0;
  player.stasis = null;
}

/** 미니언을 처치했을 때: 공허한 광휘의 폭발 */
export function onUnitKill(player, unit, ctx) {
  const d = ownedOne(player, 'desolate');
  if (!d || player.dead) return;
  ctx.events.push({ type: 'itemFx', shape: 'ring', sourceId: player.id, x: unit.x, y: unit.y, radius: d.radius, color: 'magic' });
  for (const u of enemiesNear(ctx, player.team, unit.x, unit.y, d.radius, unit)) dealItemDamage(player, u, d.base + Math.max(0, player.maxHp - baseStat(player, 'maxHp')) * d.bonusHp, 'magic', ctx, { area: true });
}

// ---------- 경직 ----------

/** 경직: 무적, 대상 지정 불가, 행동 불가. revive: 수호 천사 */
export function startStasis(player, duration, revive, ctx) {
  cancelAttack(player);
  cancelRecall(player, ctx);
  player.casting = null;
  player.target = null;
  player.queuedCommand = null;
  player.queuedCasts = {};
  player.targetable = false;
  player.cc = [];
  player.stasis = { remaining: duration, total: duration, revive };
}

function tickStasis(player, dt, ctx) {
  const remaining = player.stasis.remaining - dt;
  if (remaining > EPSILON) {
    player.stasis = { ...player.stasis, remaining };
    return;
  }
  if (player.stasis.revive) {
    player.hp = Math.min(player.maxHp, Math.max(1, baseStat(player, 'maxHp') * player.stasis.revive));
    player.mana = player.maxMana;
    ctx.events.push({ type: 'itemFx', shape: 'ring', sourceId: player.id, targetId: player.id, x: player.x, y: player.y, radius: 200, color: 'gold' });
  }
  player.stasis = null;
  player.targetable = true;
}

/** 치명적인 피해를 입었을 때 수호 천사가 있으면 죽지 않고 경직에 걸린다. 살아났으면 true (death.js) */
export function tryRevive(player, ctx) {
  const ga = ownedOne(player, 'rebirth');
  if (!ga || !isReady(player, 'rebirth')) return false;
  startTimer(player, 'rebirth', ga.cooldown);
  player.effects = [];
  player.buffs = {};
  player.burns = null;
  player.marks = [];
  player.hp = 1; // 경직이 끝나면 회복한다
  startStasis(player, ga.duration, ga.baseHp, ctx);
  return true;
}
