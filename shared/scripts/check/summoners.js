// 소환사 주문 D 칸: 점화·회복·방어막·유체화 (점멸은 map.js)
// 이 파일만 실행: node shared/scripts/check/summoners.js
import { addPlayer } from '../../state.js';
import { TICK_DT } from '../../constants.js';
import { D_SUMMONERS, SUMMONER_SPELLS, setSummonerD } from '../../summoners.js';
import { addShield, totalShield } from '../../combat.js';
import { applyWounds, WOUNDS } from '../../itemDamage.js';
import { fogView, VISION } from '../../vision.js';
import { TURRET } from '../../turret.js';
import { createMinion } from '../../minions.js';
import { TEST_MAP, createGameState, createPlayer, fail, laneToWorldTest, run3, step } from './common.js';

const eq = (v, e, msg, tol = 1e-6) => {
  if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
};
const ok = (v, msg) => {
  if (!v) throw new Error(msg);
};
const ticks = (sec) => Math.round(sec / TICK_DT);
const S = SUMMONER_SPELLS;

// a(파랑)와 b(빨강). 자연 회복은 끈다. pa·pb: 덮어쓸 값
function make(spell, pa = {}, pb = {}, { ua = 5000, ub = 5400, ...opts } = {}) {
  let q = createGameState(opts);
  const base = { hpRegen: 0, manaRegen: 0, maxHp: 3000, hp: 1000 };
  const a = { ...createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(ua) }), ...base, ...pa };
  ok(setSummonerD(a, spell), `${spell}을 고를 수 없습니다`);
  q = addPlayer(q, a);
  return addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(ub) }), ...base, ...pb });
}
const press = (at) => [{ playerId: 'a', type: 'summoner', slot: 'D', ...at }];
const at = (q, id = 'b') => ({ x: q.players[id].x, y: q.players[id].y });
const cast = (q) => step(q, press(at(q)));
const used = (q) => q.players.a.summoners.D.cooldown > 0;

// 점화
try {
  for (const [level, total] of [[1, 70], [5, 150], [6, 175], [18, 475]]) {
    let q = cast(make('ignite', { level }, { armor: 500, magicResist: 500 }));
    ok(used(q), '점화가 나가지 않았습니다');
    eq(q.players.a.summoners.D.cooldown, S.ignite.cooldown, '점화 쿨타임', TICK_DT + 1e-6);
    let hits = 0;
    for (let i = 0; i < ticks(6); i++) {
      hits += q.events.filter((e) => e.summoner === 'ignite').length;
      q = step(q);
    }
    eq(hits, 5, '점화 피해 횟수');
    eq(q.players.b.hp, 1000 - total, `점화 ${level}레벨 피해`);
    eq(q.players.a.hp, 1000, '점화로 시전자 체력이 바뀜');
  }
  // 흡혈·보호막·회복 감소·시야
  let q = make('ignite', { omnivamp: 1, lifeSteal: 1 });
  addShield(q.players.b, 1000, 10);
  q = cast(q);
  eq(q.players.b.revealed, 5, '점화 시야', TICK_DT + 1e-6);
  eq(q.players.b.buffs.wounds.value, WOUNDS, '회복 감소');
  q = run3(q, ticks(4.8));
  ok(q.players.b.buffs.wounds, '점화 5초 전에 회복 감소가 사라졌습니다');
  eq(q.players.a.hp, 1000, '점화에 흡혈이 적용됨');
  eq(q.players.b.hp, 1000, '점화가 보호막을 무시함');
  eq(totalShield(q.players.b), 930, '점화 뒤 보호막');
  q = run3(q, ticks(0.4));
  ok(!q.players.b.buffs.wounds, '회복 감소가 5초보다 오래갑니다');
  // 아이템의 짧은 회복 감소가 점화의 것을 줄이지 않는다
  q = cast(make('ignite'));
  applyWounds(q.players.b);
  ok(q.players.b.buffs.wounds.remaining > 4.9, '아이템이 점화의 회복 감소 시간을 줄였습니다');
  // 안 나가는 경우: 커서가 멀다, 사거리 밖, 안 보임, 죽은 대상. 쿨타임·귀환은 그대로
  const none = (state, where, msg) => ok(!used(step(state, press(where))), `${msg} 점화가 나갔습니다`);
  q = make('ignite');
  none(q, at(q, 'a'), '커서가 대상에서 먼데');
  q = make('ignite', {}, {}, { ub: 5000 + S.ignite.range + 5 });
  none(q, at(q), '사거리 밖에');
  q = make('ignite', {}, { hp: 0, dead: true });
  none(q, at(q), '죽은 대상에게');
  const sight = VISION.champion;
  VISION.champion = 100;
  try {
    q = make('ignite');
    none(q, at(q), '안 보이는 대상에게');
  } finally {
    VISION.champion = sight;
  }
  q = run3(step(make('ignite'), [{ playerId: 'a', type: 'recall' }]), ticks(1));
  ok(q.players.a.recall, '귀환이 시작되지 않았습니다');
  ok(step(q, press(at(q, 'a'))).players.a.recall, '나가지 않은 점화가 귀환을 끊었습니다');
  ok(!cast(q).players.a.recall, '점화를 썼는데 귀환이 이어집니다');
  // 처치 인정
  q = run3(cast(make('ignite', {}, { hp: 10 })), ticks(0.5));
  ok(q.players.b.dead && q.players.a.kills === 1, '점화 처치가 인정되지 않았습니다');
  ok(!q.players.b.burns, '죽은 뒤에도 점화가 남았습니다');
  // 포탑 어그로: 빨강 포탑 사거리 안에서 점화하면 미니언 대신 나를 노린다
  const u = TURRET.positions.red.u;
  const near = make('ignite', { hp: 3000 }, {}, { turrets: true, ua: u - 500, ub: u - 300 });
  const turret = Object.values(near.turrets).find((t) => t.team === 'red');
  const minion = { ...createMinion({ id: 'm', team: 'blue', type: 'cannon', upgrade: 0, wave: 2, map: TEST_MAP }), ...laneToWorldTest(u - 400, 150), maxHp: 1e5, hp: 1e5 };
  q = run3({ ...near, minions: { m: minion } }, 3);
  ok(q.turrets[turret.id].targetId === 'm', `포탑이 미니언을 먼저 노리지 않습니다 (${q.turrets[turret.id].targetId})`);
  q = run3(cast(q), ticks(0.4));
  ok(q.turrets[turret.id].targetId === 'a', `점화가 포탑 어그로를 끌지 않습니다 (${q.turrets[turret.id].targetId})`);
  console.log('✓ 점화 (레벨별 고정 피해 5번, 보호막에 막힘, 흡혈 없음, 회복 감소 5초, 시야, 대상 조건, 처치 인정, 포탑 어그로)');
} catch (e) {
  fail(`점화: ${e.message}`);
}

// 회복·방어막·유체화
try {
  for (const [level, amount] of [[1, 80], [18, 318]]) {
    const q = cast(make('heal', { level }));
    eq(q.players.a.hp, 1000 + amount, `회복 ${level}레벨`);
    eq(q.players.b.hp, 1000, '회복이 상대에게 적용됨');
  }
  let q = make('heal');
  const speed = step(q).players.a.moveSpeed;
  q = cast(q);
  eq(q.players.a.moveSpeed, speed * 1.3, '회복 이동속도', 3); // 이동속도 상한(soft cap) 여유
  q = run3(q, ticks(1) + 1);
  eq(q.players.a.moveSpeed, speed, '회복 이동속도가 끝난 뒤');
  q = make('heal');
  applyWounds(q.players.a);
  eq(cast(q).players.a.hp, 1000 + 80 * (1 - WOUNDS), '회복 감소 중 회복');

  for (const [level, amount] of [[1, 100], [18, 460]]) {
    q = cast(make('barrier', { level }));
    eq(totalShield(q.players.a), amount, `방어막 ${level}레벨`);
    ok(totalShield(run3(q, ticks(2.4)).players.a) > 0, '방어막이 2.5초 전에 사라졌습니다');
    eq(totalShield(run3(q, ticks(2.5) + 1).players.a), 0, '2.5초 뒤 방어막');
  }

  for (const [level, value] of [[1, 0.24], [18, 0.48]]) {
    q = cast(make('ghost', { level }));
    eq(q.players.a.effects.find((e) => e.source === 'ghost').value, value, `유체화 ${level}레벨`);
    q = step(q);
    ok(q.players.a.itemGhosted && q.players.a.moveSpeed > speed, '유체화 효과가 없습니다');
    q = run3(q, ticks(10));
    ok(!q.players.a.itemGhosted && q.players.a.moveSpeed === speed, '10초 뒤에도 유체화가 남았습니다');
  }
  // 유닛 통과: 앞을 막은 상대를 지나 똑바로 간다
  const walk = (spell) => {
    let w = make(spell, {}, {}, { ub: 5200 });
    const y = w.players.a.y;
    let side = 0;
    w = step(cast(w), [{ playerId: 'a', type: 'move', ...laneToWorldTest(5600) }]);
    for (let i = 0; i < ticks(1.5); i++) {
      w = step(w);
      side = Math.max(side, Math.abs(w.players.a.y - y));
    }
    return side;
  };
  ok(walk('barrier') > 1 && walk('ghost') < 1e-6, '유체화가 유닛을 통과하지 않습니다');
  console.log('✓ 회복·방어막·유체화 (1·18레벨 값, 지속 시간, 회복 감소, 유닛 통과)');
} catch (e) {
  fail(`회복·방어막·유체화: ${e.message}`);
}

// 공통: 상태 이상 중 사용, 시전·평타 유지, 고르기, 상대에게 숨기는 값
try {
  const cc = (kind) => [{ playerId: 'b', type: 'debug', action: 'addCC', targetId: 'a', cc: { kind, duration: 1, distance: 100 } }];
  for (const spell of D_SUMMONERS) {
    for (const kind of ['stun', 'root', 'knockback']) ok(used(cast(step(make(spell), cc(kind)))), `${kind} 중에 ${spell}을 못 씁니다`);
    const q = make(spell, { stasis: { remaining: 2, total: 2, revive: null } });
    ok(!used(cast(q)), `경직 중에 ${spell}을 썼습니다`);
    // 스킬 시전 중에도 쓰고, 시전은 이어진다
    let c = make(spell);
    c = cast(step(c, [{ playerId: 'a', type: 'cast', skill: 'Q', ...at(c) }]));
    ok(used(c) && c.players.a.casting?.skill === 'Q', `${spell}이 스킬 시전을 끊었거나 나가지 않았습니다`);
    // 쿨타임 중에는 다시 못 쓴다
    const cd = c.players.a.summoners.D.cooldown;
    ok(cast(c).players.a.summoners.D.cooldown < cd, `${spell}을 쿨타임 중에 다시 썼습니다`);
  }
  const p = createPlayer({ id: 'p', name: 'P', team: 'blue', x: 0, y: 0 });
  ok(p.summoners.D.spell === 'ignite' && p.summoners.F.spell === 'flash', '기본 소환사 주문이 점화·점멸이 아닙니다');
  for (const bad of ['flash', 'smite', 'constructor', undefined, null]) ok(!setSummonerD(p, bad) && p.summoners.D.spell === 'ignite', `D 칸에 ${bad}를 넣을 수 있습니다`);
  let q = step(make('ignite'), [{ playerId: 'a', type: 'debug', action: 'setSummonerD', spell: 'ghost' }]);
  ok(q.players.a.summoners.D.spell === 'ghost', '개발자 입력으로 D 주문을 바꾸지 못했습니다');
  // 상대에게는 종류만 (쿨타임은 숨긴다)
  q = cast(q);
  ok(fogView(q, 'red').players.a.summoners.D.cooldown === 0 && fogView(q, 'red').players.a.summoners.D.spell === 'ghost', '상대에게 쿨타임이 보입니다');
  ok(fogView(q, 'blue').players.a.summoners.D.cooldown > 0 && used(q), '내 쿨타임이 보이지 않습니다');
  console.log('✓ D 주문 공통 (기절·속박·밀어내기 중 사용, 경직 중 불가, 시전 유지, 고르기, 상대 쿨타임 숨김)');
} catch (e) {
  fail(`D 주문 공통: ${e.message}`);
}
