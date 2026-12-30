// 아이템: 데이터, 관통력·장화, 적중 시 효과, 상점
// 이 파일만 실행: node shared/scripts/check/items.js
import { addPlayer } from '../../state.js';
import { summonerCooldown } from '../../summoners.js';
import { mitigate, penetrate, dealAttackDamage, dealSkillDamage } from '../../damage.js';
import { MINION_COMBAT, dealMinionDamage } from '../../minions.js';
import { RECALL } from '../../recall.js';
import { ITEMS, ITEM_TIERS, getItem, combineCost, sellPrice, purchasePlan, buyBlockReason, buyPlan, buyItem, sellItem, undoShop, addTakedownStacks } from '../../items.js';
import { applyItemOnHit, onAbilityCast, tickItemEffects, itemAttackSpeed, clearItemState, onMinionKill, updateZones } from '../../itemEffects.js';
import { computeMoveSpeed } from '../../movement.js';
import { totalHpRegen, totalManaRegen } from '../../regen.js';
import { fogView } from '../../vision.js';
import { FOUNTAIN_RADIUS, TEST_MAP, createGameState, createPlayer, fail, laneToWorldTest, step } from './common.js';

// 아이템 데이터
try {
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const created = { ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: 0, y: 0 }), level: 18 }; // 영약은 9레벨부터
  for (const key in ITEMS) {
    const item = ITEMS[key];
    const id = Number(key);
    ok(item.name && item.cost > 0, `${key}: 이름이나 가격이 없습니다`);
    ok(ITEM_TIERS.some(([t]) => t === item.tier), `${item.name}: 없는 종류 ${item.tier}`);
    for (const c of item.from ?? []) ok(getItem(c), `${item.name}: 없는 재료 ${c}`);
    ok(combineCost(id) >= 0, `${item.name}: 재료 값이 총 가격보다 비쌉니다`);
    ok(Object.values(item.stats).every((v) => Number.isFinite(v) && v > 0), `${item.name}: 능력치 값이 잘못됐습니다`);
    ok(sellPrice(id) > 0 && sellPrice(id) < item.cost, `${item.name}: 판매 금액이 잘못됐습니다`);
    // 능력치 이름이 맞는지: 사면 플레이어 값이 능력치 개수만큼 바뀐다
    const p = { ...created, gold: 99999, dead: true };
    if (item.hidden) {
      ok(!buyItem(p, id, TEST_MAP), `${item.name}: 변신으로만 얻는 아이템을 샀습니다`);
      continue;
    }
    ok(buyItem(p, id, TEST_MAP), `${item.name}: 살 수 없습니다`);
    const changed = Object.keys(p).filter((k) => typeof p[k] === 'number' && k !== 'gold' && p[k] !== created[k]);
    // 고유 효과로 더 오르는 능력치가 있을 수 있다 (예: 스테락의 도전)
    const count = Object.keys(item.stats).length;
    ok(item.effects ? changed.length >= count : changed.length === count, `${item.name}: 적용되지 않은 능력치가 있습니다 (바뀐 값: ${changed})`);
    ok(sellItem(p, 0, id, TEST_MAP) && (count > 0 || item.use), `${item.name}: 팔 수 없습니다`);
    for (const k of changed) ok(Math.abs(p[k] - created[k]) < 1e-6, `${item.name}: 판 뒤 ${k}이(가) 원래대로 돌아오지 않았습니다`);
  }
  console.log(`✓ 아이템 데이터 (${Object.keys(ITEMS).length}개, 재료·가격·능력치 적용과 제거)`);
} catch (e) {
  fail(`아이템 데이터: ${e.message}`);
}

// 관통력·모든 피해 흡혈·장화 효과·마나 아이템
try {
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const map = createGameState().map;
  const unit = (id, team, over = {}) => ({ ...createPlayer({ id, name: id, team, x: 0, y: 0 }), dead: false, gold: 99999, ...over });
  const shopper = (over) => unit('a', 'blue', { dead: true, ...over }); // 죽어 있으면 어디서든 살 수 있다
  const buyAll = (p, ...ids) => {
    for (const id of ids) if (!buyItem(p, id, map)) throw new Error(`${getItem(id).name}을(를) 살 수 없습니다`);
    return p;
  };

  // 관통력: 비율 → 고정, 0 아래로 내려가지 않음, 0 이하 저항에는 없음, 공격자가 없으면 없음
  eq(penetrate(100, 0.4, 12), 48, '비율과 고정 관통');
  eq(penetrate(10, 0, 12), 0, '저항보다 큰 고정 관통');
  eq(penetrate(-20, 0.4, 12), -20, '음수 저항');
  const wall = unit('b', 'red', { armor: 100, magicResist: 50 });
  eq(mitigate(100, 'physical', wall, { lethality: 10, armorPen: 0.18, magicPen: 0.9 }), 10000 / 172, '물리 관통 피해');
  eq(mitigate(100, 'magic', wall, { magicPenFlat: 12, armorPen: 0.9 }), 10000 / 138, '마법 관통 피해');
  eq(mitigate(100, 'true', wall, { magicPenFlat: 12, armorPen: 0.9 }), 100, '고정 피해');
  eq(mitigate(100, 'physical', wall), 50, '관통력 없는 공격자');
  // 비율 관통은 곱으로 쌓이고, 팔면 정확히 돌아온다
  const pen = buyAll(shopper({ magicPen: 0.13 }), 3135);
  eq(pen.magicPen, 1 - 0.6 * 0.87, '비율 관통의 곱 누적');
  sellItem(pen, pen.items.indexOf(3135), 3135, map);
  eq(pen.magicPen, 0.13, '공허의 지팡이를 판 뒤');

  // 모든 피해 흡혈: 평타는 흡혈과 더하고, 스킬도 회복, 광역 스킬은 미니언에게 33%, 포탑 제외
  const vamp = (over, fn) => {
    const p = unit('a', 'blue', { hp: 100, ...over });
    fn(p, { events: [] });
    return p.hp - 100;
  };
  const soft = (unitType) => ({ ...unit('b', 'red', { armor: 0, magicResist: 0, hp: 500 }), unitType });
  const hit = { raw: 100, crit: false, critDamage: 2 };
  eq(vamp({ lifeSteal: 0.1, omnivamp: 0.05 }, (p, c) => dealAttackDamage(p, soft('champion'), hit, c)), 15, '평타 회복');
  eq(vamp({ lifeSteal: 0.1, omnivamp: 0.05 }, (p, c) => dealSkillDamage(p, soft('champion'), 100, 'magic', 'Q', c)), 5, '스킬 회복');
  eq(vamp({ omnivamp: 0.1 }, (p, c) => dealSkillDamage(p, soft('minion'), 100, 'magic', 'R', c, {}, true)), 3.3, '광역 스킬로 미니언');
  eq(vamp({ omnivamp: 0.1 }, (p, c) => dealSkillDamage(p, soft('champion'), 100, 'magic', 'R', c, {}, true)), 10, '광역 스킬로 챔피언');
  eq(vamp({ omnivamp: 0.1 }, (p, c) => dealSkillDamage(p, soft('turret'), 100, 'magic', 'W', c)), 0, '포탑에 스킬');

  // 판금 장화: 챔피언·미니언 평타만 10% 감소, 스킬은 그대로
  const lost = (fn) => {
    const t = buyAll(shopper(), 3047);
    Object.assign(t, { dead: false, armor: 0, magicResist: 0, hp: 500 });
    fn(t, { events: [] });
    return 500 - t.hp;
  };
  eq(lost((t, c) => dealAttackDamage(unit('x', 'red'), t, hit, c)), 90, '판금 장화: 챔피언 평타');
  eq(lost((t, c) => dealMinionDamage({ attackDamage: 100 }, 'm', t, c)), 100 * MINION_COMBAT.damageVsChampion * 0.9, '판금 장화: 미니언');
  eq(lost((t, c) => dealSkillDamage(unit('x', 'red'), t, 100, 'physical', 'Q', c)), 100, '판금 장화: 스킬');

  // 신속의 장화 둔화 저항, 명석함의 아이오니아 장화 소환사 주문 가속
  const swift = buyAll(shopper(), 3009);
  swift.effects = [{ kind: 'slow', value: 0.4, remaining: 1 }];
  eq(computeMoveSpeed(swift), computeMoveSpeed({ ...swift, slowResist: 0, effects: [] }) * 0.7, '40% 둔화가 30%로', 0.5);
  eq(summonerCooldown(buyAll(shopper(), 3158), { cooldown: 300 }), 300 / 1.1, '점멸 쿨타임');

  // 탐욕의 군화: 처치마다 0.6%씩 최대 10번, 팔면 사라지고 다시 사면 이어진다
  const greaves = buyAll(shopper(), 3008);
  for (let i = 0; i < 3; i++) addTakedownStacks(greaves);
  eq(greaves.omnivamp, 0.058, '처치 3번 뒤 모든 피해 흡혈');
  sellItem(greaves, 0, 3008, map);
  eq(greaves.omnivamp, 0, '탐욕의 군화를 판 뒤');
  buyAll(greaves, 3008);
  for (let i = 0; i < 20; i++) addTakedownStacks(greaves);
  eq(greaves.omnivamp, 0.1, '최대 중첩');
  const plain = buyAll(shopper(), 1036);
  addTakedownStacks(plain);
  if (Object.keys(plain.itemStacks).length) throw new Error('중첩 아이템이 없는데 중첩이 쌓였습니다');
  // 실제 처치에서 쌓인다
  let q = createGameState({ minions: false });
  q = addPlayer(q, unit('a', 'blue', { x: 3000, y: 3000, items: [3008, 0, 0, 0, 0, 0], omnivamp: 0.04, attackDamage: 5000 }));
  q = addPlayer(q, unit('b', 'red', { x: 3150, y: 3000 }));
  q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'b' }]);
  for (let i = 0; i < 60 && !q.players.b.dead; i++) q = step(q);
  eq(q.players.a.itemStacks[3008] ?? 0, 1, '처치 뒤 탐욕의 군화 중첩');

  // 마나: 사면 지금 마나도 오르고, 되돌리기를 반복해 마나를 채울 수 없다. 기본 마나 회복 비율
  const mage = unit('a', 'blue', { ...map.spawns.blue, mana: 10 });
  const fountain = RECALL.fountainRadius;
  RECALL.fountainRadius = FOUNTAIN_RADIUS;
  try {
    const base = mage.maxMana;
    buyAll(mage, 1027);
    eq(mage.maxMana, base + 300, '사파이어 수정 최대 마나');
    eq(mage.mana, 310, '사파이어 수정 구매 뒤 마나');
    undoShop(mage, map);
    eq(mage.mana, 10, '구매를 되돌린 뒤 마나');
    buyAll(mage, 1004);
    eq(totalManaRegen(mage), mage.manaRegen * 1.5, '요정의 부적 마나 회복');
  } finally {
    RECALL.fountainRadius = fountain;
  }
  console.log('✓ 아이템 효과 (관통력 순서와 곱 누적, 모든 피해 흡혈, 판금 장화, 둔화 저항, 소환사 주문 가속, 처치 중첩, 마나)');
} catch (e) {
  fail(`아이템 효과: ${e.message}`);
}

// 아이템 적중 시 효과·주문 검 (itemEffects.js)
try {
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const map = createGameState().map;
  const pad = (ids) => [...ids, 0, 0, 0, 0, 0, 0].slice(0, 6);
  const hero = (ids, over = {}) => ({ ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: 0, y: 0 }), attackDamage: 60, items: pad(ids), ...over });
  const target = (over = {}) => ({ ...createPlayer({ id: 'b', name: 'B', team: 'red', x: 200, y: 0 }), maxHp: 1000, hp: 1000, armor: 0, magicResist: 0, unitType: 'champion', ...over });
  const newCtx = () => ({ events: [], zones: [] });
  /** 아이템 효과만 한 번 적용하고 들어간 피해 */
  const proc = (a, t, ctx = newCtx()) => {
    const before = t.hp;
    applyItemOnHit(a, t, ctx);
    return before - t.hp;
  };

  // 추가 피해: 고정, 주문력 계수, 현재 체력 (원거리 6%, 미니언 최대 100), 같은 아이템은 한 번만
  eq(proc(hero([1043, 1043]), target()), 15, '곡궁 둘');
  eq(proc(hero([3115], { abilityPower: 100 }), target()), 30, '내셔의 이빨');
  eq(proc(hero([3091]), target({ magicResist: 100 })), 22.5, '마법사의 최후와 마법 저항력');
  eq(proc(hero([3153]), target({ hp: 500 })), 30, '몰락한 왕의 검');
  eq(proc(hero([3153]), target({ unitType: 'minion', hp: 3000, maxHp: 3000 })), 100, '몰락한 왕의 검: 미니언 최대');
  // 포탑: 고정 피해는 적용, 체력 비례·크라켄은 제외
  eq(proc(hero([3153, 6672]), target({ unitType: 'turret', hp: 3000, maxHp: 3000 })), 0, '포탑에 체력 비례');
  eq(proc(hero([1043]), target({ unitType: 'turret' })), 15, '포탑에 고정 피해');
  // 흡혈 적용
  const leech = hero([3091], { lifeSteal: 0.1, hp: 100 });
  proc(leech, target());
  eq(leech.hp, 104.5, '적중 시 피해의 흡혈');

  // 주문 검: 스킬을 써야 준비, 한 번 쓰면 재사용 대기시간, 그동안 쓴 스킬로는 준비되지 않음
  const sheen = hero([3057]);
  eq(proc(sheen, target()), 0, '스킬을 쓰지 않은 주문 검');
  onAbilityCast(sheen);
  eq(proc(sheen, target()), 60, '광휘의 검');
  onAbilityCast(sheen);
  eq(proc(sheen, target()), 0, '재사용 대기시간 중 주문 검');
  tickItemEffects(sheen, 1.6);
  onAbilityCast(sheen);
  eq(proc(sheen, target()), 60, '재사용 대기시간 뒤 주문 검');
  const late = hero([3057]);
  onAbilityCast(late);
  tickItemEffects(late, 10.1);
  eq(proc(late, target()), 0, '10초가 지난 주문 검');
  const blade = (id, over, t = target(), ctx = newCtx()) => {
    const a = hero([id], over);
    onAbilityCast(a);
    return { a, ctx, dealt: proc(a, t, ctx) };
  };
  eq(blade(3078).dealt, 120, '삼위일체');
  eq(blade(3100, { abilityPower: 100 }).dealt, 90, '리치베인');
  eq(blade(3508, { critChance: 0.5, mana: 0 }).dealt, 100, '정수 약탈자');
  eq(blade(3508, { critChance: 0.5, mana: 0 }).a.mana, 60 * 0.63 + 12.5, '정수 약탈자 마나');
  const lich = hero([3100]);
  eq(itemAttackSpeed(lich), 0, '준비 안 된 리치베인 공격속도');
  onAbilityCast(lich);
  eq(itemAttackSpeed(lich), 0.5, '준비된 리치베인 공격속도');
  // 황혼과 새벽: 적중 시 효과를 한 번 더, 회복 (추가 체력 = 최대 체력 − 레벨 기본 체력)
  const dawn = hero([2510, 1043], { abilityPower: 100, hp: 100, maxHp: 1600 });
  onAbilityCast(dawn);
  eq(proc(dawn, target()), 45 + 10 + 30, '황혼과 새벽 피해');
  eq(dawn.hp, 100 + 10 + 0.03 * 1000, '황혼과 새벽 회복');

  // 크라켄: 3번째마다, 잃은 체력 비례, 8 ~ 18레벨에 증가, 3초가 지나면 중첩이 사라짐
  const kraken = hero([6672]);
  eq(proc(kraken, target()) + proc(kraken, target()), 0, '크라켄 1·2번째');
  eq(proc(kraken, target({ hp: 500 })), 120 * 1.375, '크라켄 3번째 (체력 절반)');
  proc(kraken, target());
  proc(kraken, target());
  tickItemEffects(kraken, 3.1);
  eq(proc(kraken, target()), 0, '중첩이 끝난 크라켄');
  const k18 = hero([6672], { level: 18, itemState: { 6672: { count: 2, remaining: 1 } } });
  eq(proc(k18, target()), 160, '18레벨 크라켄');

  // 구인수: 중첩마다 공격속도, 최대 중첩에서 3번째마다 적중 시 효과 두 번
  const rage = hero([3124]);
  const hits = [];
  for (let i = 0; i < 10; i++) hits.push(proc(rage, target()));
  ok(hits.join() === '30,30,30,30,30,30,60,30,30,60', `구인수 피해: ${hits}`);
  eq(itemAttackSpeed(rage), 0.32, '구인수 공격속도');
  tickItemEffects(rage, 4.1);
  eq(itemAttackSpeed(rage), 0, '끝난 구인수 공격속도');

  // 경계: 저항 → 관통 번갈아, 최대 3중첩, 끝나거나 팔거나 죽으면 정확히 원래대로
  const base = hero([3302]);
  const guard = hero([3302]);
  proc(guard, target());
  eq(guard.armor, base.armor + 6, '빛 1중첩');
  eq(guard.armorPen, 0, '빛에는 관통력 없음');
  for (let i = 0; i < 9; i++) proc(guard, target());
  eq(guard.magicResist, base.magicResist + 18, '빛 3중첩');
  eq(guard.magicPen, 0.3, '어둠 3중첩');
  const same = (p, msg) => ['armor', 'magicResist', 'armorPen', 'magicPen'].forEach((s) => eq(p[s], base[s], `${msg} ${s}`));
  const sold = { ...guard, items: pad([]) };
  tickItemEffects(sold, 0.01);
  same(sold, '경계를 판 뒤');
  const died = { ...guard };
  clearItemState(died);
  same(died, '죽은 뒤');
  tickItemEffects(guard, 5.1);
  same(guard, '시간이 끝난 뒤');
  const vsMinion = hero([3302]);
  proc(vsMinion, target({ unitType: 'minion' }));
  same(vsMinion, '미니언을 때린 뒤');

  // 몰락한 왕의 검 둔화, 탐식의 망치 이동속도 (겹치지 않고 갱신)
  const king = hero([3153]);
  const slowed = target();
  for (let i = 0; i < 3; i++) proc(king, slowed);
  ok(slowed.effects.length === 1 && slowed.effects[0].kind === 'slow' && slowed.effects[0].value === 0.3, '몰락한 왕의 검 둔화가 없습니다');
  slowed.effects = [];
  for (let i = 0; i < 3; i++) proc(king, slowed);
  ok(slowed.effects.length === 0, '재사용 대기시간 중에 둔화가 걸렸습니다');
  const phage = hero([3044]);
  proc(phage, target());
  proc(phage, target());
  eq(computeMoveSpeed(phage) - computeMoveSpeed(hero([])), 20, '탐식의 망치 이동속도');

  // 수확의 낫: 적중 회복, 미니언 골드와 보너스
  const cull = hero([1083], { hp: 100, gold: 0 });
  proc(cull, target());
  eq(cull.hp, 103, '수확의 낫 회복');
  for (let i = 0; i < 120; i++) onMinionKill(cull, { x: 0, y: 0 }, newCtx());
  eq(cull.gold, 450, '수확의 낫 골드');

  // 서리 영역: 안의 적만 25% 둔화 (미니언 포함), 2초 뒤 사라짐
  const { ctx } = blade(6662);
  eq(ctx.zones.length, 1, '서리 영역');
  const inZone = target();
  const ally = { ...target(), team: 'blue' };
  const minion = { team: 'red', x: 200, y: 100, hp: 100, gameplayRadius: 40 };
  const left = updateZones(ctx.zones, { inZone, ally }, { m: minion }, 0.1);
  eq(computeMoveSpeed(inZone), computeMoveSpeed(target()) * 0.75, '서리 둔화', 0.5);
  ok(ally.effects.length === 0 && minion.zoneSlow === 0.25, '서리 영역 대상이 잘못됐습니다');
  eq(updateZones(left, {}, {}, 2).length, 0, '끝난 서리 영역');

  // 함께 가질 수 없는 아이템
  const reason = (have, id) => buyBlockReason(hero(have, { dead: true, gold: 99999 }), id, map);
  ok(reason([3078], 3100) === 'group' && reason([3078], 3057) === 'group', '주문 검 아이템을 둘 살 수 있습니다');
  ok(reason([3057], 3078) === null, '광휘의 검을 삼위일체로 조합할 수 없습니다');
  ok(reason([3302], 3135) === 'group' && reason([3302], 3035) === 'group' && reason([3035], 3135) === null, '관통력 아이템 제한이 잘못됐습니다');
  ok(reason([3031], 3031) === 'unique' && reason([1036], 1036) === null, '완성 아이템 제한이 잘못됐습니다');

  // 실제 게임: 스킬 Q는 자기 주문 검을 바로 쓰고, 평타도 추가 피해를 준다. 원본 상태는 그대로
  let q = createGameState({ minions: false });
  const mid = laneToWorldTest(5000);
  q = addPlayer(q, { ...createPlayer({ id: 'a', name: 'A', team: 'blue', ...mid, skillLevel: 1 }), items: pad([3057]) });
  q = addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', x: mid.x + 250, y: mid.y }), maxHp: 5000, hp: 5000 });
  const q0 = q;
  q = step(q, [{ playerId: 'a', type: 'cast', skill: 'Q', x: mid.x + 250, y: mid.y }]);
  const seen = [];
  for (let i = 0; i < 30; i++) {
    q = step(q);
    seen.push(...q.events.filter((e) => e.type === 'damage'));
  }
  ok(seen.length === 2 && seen[0].skill === 'Q' && seen[1].item && seen[1].raw === 60, `Q의 주문 검: ${JSON.stringify(seen)}`);
  ok(Object.keys(q0.players.a.itemState).length === 0 && q.players.a.itemState.spellblade.cooldown > 0, '아이템 상태가 잘못됐습니다');
  ok(!fogView(q, 'red').players.a.itemState && fogView(q, 'blue').players.a.itemState, '상대의 아이템 상태가 보입니다');
  console.log('✓ 아이템 적중 시 효과 (추가 피해, 주문 검 6종, 크라켄, 구인수, 경계, 둔화·이동속도, 수확의 낫, 서리 영역, 포탑 제외, 함께 못 사는 아이템, Q 적용)');
} catch (e) {
  fail(`아이템 적중 시 효과: ${e.message}`);
}

// 상점: 구매·조합·판매·되돌리기
try {
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  RECALL.fountainRadius = FOUNTAIN_RADIUS; // 상점은 진영 범위 안에서만
  const spawn = createGameState().map.spawns.blue;
  const make = (over = {}, enemyAt = null) => {
    let q = createGameState({ minions: false });
    q = addPlayer(q, { ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: spawn.x, y: spawn.y }), hpRegen: 0, gold: 10000, ...over });
    const red = enemyAt ?? q.map.spawns.red;
    return addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', x: red.x, y: red.y }), hpRegen: 0 });
  };
  const send = (q, ...cmds) => step(q, cmds.map((c) => ({ playerId: 'a', ...c })));
  const buy = (itemId) => ({ type: 'buy', itemId });
  const me = (q) => q.players.a;
  const filled = (q) => me(q).items.filter(Boolean).join(',');

  // 구매: 골드·능력치·추가 공격력, 원본 상태는 그대로
  const q0 = make();
  let q = send(q0, buy(1036));
  eq(me(q).gold, 10000 - 350, '롱소드 구매 뒤 골드');
  eq(me(q).attackDamage - me(q).baseAttackDamage, 10, '추가 공격력');
  ok(me(q0).items[0] === 0 && me(q0).shopUndo.length === 0, '구매가 이전 상태를 바꿨습니다');
  // 조합: 가진 재료만큼 싸지고 재료는 사라진다 (롱소드 → 흡혈의 낫 550 → 피바라기)
  q = send(q, buy(1053));
  eq(me(q).gold, 10000 - 900, '흡혈의 낫 조합 뒤 골드');
  ok(filled(q) === '1053', `조합 뒤 아이템: ${filled(q)}`);
  eq(purchasePlan([1036, 0, 0, 0, 0, 0], 3072).cost, 3400 - 350, '하위의 하위 재료 할인');
  eq(purchasePlan([1038, 1037, 1018, 0, 0, 0], 3031).cost, 725, '무한의 대검 조합 비용');
  eq(purchasePlan([1036, 0, 0, 0, 0, 0], 3133).cost, 1050 - 350, '같은 재료 둘 중 하나만 있을 때');
  q = send(q, buy(3072));
  eq(me(q).gold, 10000 - 3400, '피바라기까지 쓴 골드');
  eq(me(q).lifeSteal, 0.15, '피바라기 흡혈');
  // 판매 70%, 시작 아이템 40%, 칸의 아이템이 다르면 팔지 않음
  const g = me(q).gold;
  ok(filled(send(q, { type: 'sell', slot: 0, itemId: 1036 })) === '3072', '다른 아이템 번호로 팔렸습니다');
  q = send(q, { type: 'sell', slot: 0, itemId: 3072 });
  eq(me(q).gold - g, 2380, '피바라기 판매 금액');
  eq(me(q).attackDamage, me(q).baseAttackDamage, '판 뒤 공격력');
  eq(sellPrice(1055), 180, '도란의 검 판매 금액');

  // 못 사는 경우
  const reason = (over, id) => buyBlockReason({ ...me(make(over)) }, id, q0.map);
  ok(reason({ gold: 349 }, 1036) === 'gold', '골드가 모자란데 살 수 있습니다');
  ok(reason({}, 9999) === 'noItem' && reason({}, 'constructor') === 'noItem', '없는 아이템을 살 수 있습니다');
  ok(reason({ items: [3006, 0, 0, 0, 0, 0] }, 1001) === 'boots', '장화를 둘 살 수 있습니다');
  ok(reason({ items: [1001, 0, 0, 0, 0, 0] }, 3006) === null, '장화를 업그레이드할 수 없습니다');
  ok(reason({ items: [1028, 1028, 1028, 1028, 1028, 1028] }, 1036) === 'slots', '칸이 없는데 살 수 있습니다');
  ok(reason({ items: [1028, 1028, 1028, 1028, 1028, 1028] }, 1011) === null, '칸이 가득해도 재료를 쓰는 조합은 되어야 합니다');
  ok(reason({ x: spawn.x + 5000, y: spawn.y - 5000 }, 1036) === 'range', '진영 밖에서 살 수 있습니다');
  ok(reason({ x: spawn.x + 5000, y: spawn.y - 5000, dead: true, hp: 0 }, 1036) === null, '죽어 있을 때 살 수 없습니다');

  // 재료 구매 (UI-5b): 골드가 모자라면 살 수 있는 재료를 비싼 것부터. 되돌리기 한 번에 모두 취소
  const part = (over, id) => {
    const start = make(over);
    const plan = buyPlan(me(start), id, q0.map);
    const after = send(start, buy(id));
    eq(me(after).gold, me(start).gold - plan.cost, `${getItem(id).name} 재료 구매 골드`);
    if (plan.items.length) {
      const undone = send(after, { type: 'undo' });
      eq(me(undone).gold, me(start).gold, '재료 구매를 한 번에 되돌린 골드');
      ok(me(undone).items.join() === me(start).items.join() && !me(undone).shopUndo.length, '재료 구매가 한 번에 되돌려지지 않습니다');
    }
    return `${plan.items.join()}|${filled(after)}|${plan.reason ?? ''}`;
  };
  const expect = (got, want) => ok(got === want, `재료 구매: ${got} (기대 ${want})`);
  expect(part({ gold: 1300, items: [2420, 0, 0, 0, 0, 0] }, 3157), '1058|2420,1058|'); // 존야: 큰 지팡이
  expect(part({ gold: 1700, items: [2420, 0, 0, 0, 0, 0] }, 3157), '3157|3157|'); // 충분하면 그대로 완성
  expect(part({ gold: 850 }, 3157), '1052,1052|1052,1052|'); // 고서 둘, 남은 50으로는 못 산다
  expect(part({ gold: 3249 }, 3157), '2420,1058|2420,1058|'); // 비싼 것부터 여러 개
  expect(part({ gold: 100 }, 3157), '||gold');
  expect(part({ gold: 500 }, 1036), '1036|1036|');
  expect(part({ gold: 100 }, 1036), '||gold'); // 재료가 없는 아이템
  expect(part({ gold: 500, items: [1036, 1036, 1036, 1036, 1036, 1036] }, 3157), '|1036,1036,1036,1036,1036,1036|slots'); // 칸이 가득
  expect(part({ gold: 900, items: [1028, 1036, 1036, 1036, 1036, 1036] }, 3083), '1011|1011,1036,1036,1036,1036,1036|'); // 가득 차도 가진 재료를 합치는 것은 된다
  expect(part({ gold: 1000, items: [3006, 0, 0, 0, 0, 0] }, 3020), '|3006|boots'); // 골드 말고 다른 이유면 재료도 안 산다
  expect(part({ gold: 1300, items: [3157, 0, 0, 0, 0, 0] }, 3157), '|3157|unique');
  ok(buyPlan({ ...me(make({ gold: 1300 })), x: spawn.x + 5000, y: spawn.y - 5000 }, 3157, q0.map).reason === 'range', '진영 밖에서 재료를 살 수 있습니다');
  for (const id of Object.keys(ITEMS).map(Number)) {
    if (ITEMS[id].hidden) continue;
    for (const gold of [0, 700, 1500, 2500]) {
      const plan = buyPlan(me(make({ gold })), id, q0.map);
      ok(plan.cost <= gold && (plan.items.length > 0) === !plan.reason, `${getItem(id).name} ${gold}골드: ${JSON.stringify(plan)}`);
    }
  }

  // 체력: 사면 지금 체력도 오르고, 팔면 넘치는 만큼만 깎인다. 되돌리기로 체력을 채울 수 없다
  const p = { ...me(make({ hp: 300 })) };
  buyItem(p, 1028, q0.map);
  eq(p.hp, 450, '루비 수정 구매 뒤 체력');
  eq(p.maxHp, 750, '루비 수정 구매 뒤 최대 체력');
  undoShop(p, q0.map);
  eq(p.hp, 300, '구매를 되돌린 뒤 체력');
  eq(p.gold, 10000, '구매를 되돌린 뒤 골드');
  buyItem(p, 1028, q0.map);
  sellItem(p, 0, 1028, q0.map);
  eq(p.hp, 450, '판 뒤 체력');
  undoShop(p, q0.map);
  eq(p.hp, 450, '판매를 되돌린 뒤 체력');
  eq(p.maxHp, 750, '판매를 되돌린 뒤 최대 체력');
  const dead = { ...me(make({ hp: 0, dead: true })) };
  buyItem(dead, 1028, q0.map);
  eq(dead.hp, 0, '죽어 있을 때 산 뒤 체력');

  // 되돌리기: 조합하면 재료가 돌아오고, 범위를 벗어나거나 피해를 받으면 지워진다
  q = send(make(), buy(1036), buy(1053));
  q = send(q, { type: 'undo' });
  ok(filled(q) === '1036', `조합을 되돌린 뒤 아이템: ${filled(q)}`);
  eq(me(q).gold, 10000 - 350, '조합을 되돌린 뒤 골드');
  let away = { ...q, players: { ...q.players, a: { ...me(q), x: spawn.x + 5000, y: spawn.y - 5000 } } };
  away = send(away);
  ok(me(away).shopUndo.length === 0, '진영을 벗어났는데 되돌리기 기록이 남았습니다');
  let hit = make({}, { x: spawn.x + 400, y: spawn.y - 100 });
  hit = send(hit, buy(1036));
  hit = step(hit, [{ playerId: 'b', type: 'attack', targetId: 'a' }]);
  for (let i = 0; i < 60 && !hit.events.some((e) => e.type === 'damage'); i++) hit = step(hit);
  ok(hit.events.some((e) => e.type === 'damage') && me(hit).shopUndo.length === 0, '피해를 받았는데 되돌리기 기록이 남았습니다');

  // 능력치 반영: 이동속도, 공격속도, 기본 체력 회복
  q = send(make(), buy(1001), buy(1042));
  q = send(q);
  const homeOff = { ...me(q), homeguard: null };
  eq(computeMoveSpeed(homeOff), 350, '장화 이동속도');
  eq(me(q).attackSpeed, 0.625 * 1.1, '단검 공격속도');
  const regen = { ...createPlayer({ id: 'r', name: 'R', team: 'blue', x: 0, y: 0 }), gold: 9999, dead: true };
  buyItem(regen, 1006, q0.map);
  eq(totalHpRegen(regen), 8, '원기 회복의 구슬 체력 회복 (5초당)');

  // 상대에게는 마지막으로 봤을 때의 아이템만 보인다
  q = send(make(), buy(1036));
  ok(fogView(q, 'red').roster.a.items[0] === 0, '안 보이는 상대의 새 아이템이 보입니다');
  ok(fogView(q, 'blue').roster.a.items[0] === 1036, '내 아이템이 점수판에 없습니다');
  const mid = laneToWorldTest(5000);
  q = { ...q, players: { ...q.players, a: { ...me(q), ...mid }, b: { ...q.players.b, x: mid.x + 200, y: mid.y - 200 } } };
  q = step(q);
  ok(fogView(q, 'red').roster.a.items[0] === 1036, '보이는 상대의 아이템이 갱신되지 않았습니다');
  console.log('✓ 상점 (구매, 하위 재료 할인, 판매 70%·40%, 골드·칸·장화·범위 제한, 죽었을 때 구매, 되돌리기와 체력, 이동·공격속도·회복 반영, 안개 속 아이템)');
} catch (e) {
  fail(`상점: ${e.message}`);
} finally {
  RECALL.fountainRadius = -1;
}
