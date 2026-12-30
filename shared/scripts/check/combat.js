// 전투: 스킬 가속, 군중 제어, 보호막·회복·흡혈
// 이 파일만 실행: node shared/scripts/check/combat.js
import { CHAMPIONS } from '../../champions/index.js';
import { validateChampion } from '../../champions/validate.js';
import { addPlayer } from '../../state.js';
import { worldToLane } from '../../map.js';
import { TICK_DT } from '../../constants.js';
import { armorMultiplier } from '../../damage.js';
import { TURRET } from '../../turret.js';
import { createMinion } from '../../minions.js';
import { CC, applyCC, ccDuration } from '../../cc.js';
import { applyDamage, addShield, heal, totalShield } from '../../combat.js';
import { TEST_MAP, attackB, createGameState, createPlayer, fail, laneToWorldTest, run3, step } from './common.js';

// 스킬 가속: 쿨타임 × 100 / (100 + 스킬 가속), 소환사 주문은 그대로
try {
  const id = Object.keys(CHAMPIONS)[0];
  const data = CHAMPIONS[id].skills.Q;
  const cast = (haste) => {
    let q = createGameState();
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: id, ...laneToWorldTest(3000) }));
    q = { ...q, players: { ...q.players, a: { ...q.players.a, abilityHaste: haste } } };
    q = step(q, [{ playerId: 'a', type: 'cast', skill: 'Q', ...laneToWorldTest(3500) }, { playerId: 'a', type: 'summoner', slot: 'F', ...laneToWorldTest(3100) }]);
    return q.players.a;
  };
  const base = data.cooldown[0];
  const a0 = cast(0);
  const a100 = cast(100);
  const a25 = cast(25);
  // 시전한 틱에 쿨타임이 한 번 줄어들 수 있어 한 틱 오차 허용
  const near2 = (x, y) => Math.abs(x - y) <= TICK_DT + 1e-6;
  if (!near2(a0.skills.Q.cooldown, base) || !near2(a100.skills.Q.cooldown, base / 2) || !near2(a25.skills.Q.cooldown, base * 0.8)) throw new Error(`스킬 가속 쿨타임 (0: ${a0.skills.Q.cooldown}, 25: ${a25.skills.Q.cooldown}, 100: ${a100.skills.Q.cooldown}, 기본 ${base})`);
  if (Math.abs(a0.summoners.F.cooldown - a100.summoners.F.cooldown) > 1e-9) throw new Error('스킬 가속이 소환사 주문 쿨타임에 적용되었습니다');
  console.log(`✓ 스킬 가속 (Q ${base}초 → 가속 25: ${(base * 0.8).toFixed(2)}초, 100: ${(base / 2).toFixed(2)}초, 소환사 주문은 그대로)`);
} catch (e) {
  fail(`스킬 가속: ${e.message}`);
}

// 군중 제어: 기절·속박·밀어내기
try {
  const id = 'ranger';
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const T1 = (sec) => Math.round(sec / TICK_DT);
  // a(파랑)와 멀리 있는 b(빨강). u: 라인 위치
  const make = (ua = 5000, ub = 5400, opts = {}) => {
    let q = createGameState(opts);
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(ua), championId: id }));
    return addPlayer(q, createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(ub), championId: id }));
  };
  const cmd = (type, extra = {}) => [{ playerId: 'a', type, ...extra }];
  const cc = (c) => [{ playerId: 'b', type: 'debug', action: 'addCC', targetId: 'a', cc: c }]; // b가 a에게
  const uOf = (p) => worldToLane(TEST_MAP, p.x, p.y).u;
  const far = laneToWorldTest(3000);

  // 시간과 강인함
  eq(ccDuration(2, 0), 2, '강인함 0');
  eq(ccDuration(2, 0.3), 1.4, '강인함 30%');
  eq(ccDuration(2, 1), CC.minDuration, '최소 시간');
  eq(ccDuration(0.2, 0.5), 0.2, '원래 짧은 CC는 늘지 않음');

  // 기절: 이동 멈춤 → 정확히 그 시간 뒤 이어서 이동
  let q = step(make(), cmd('move', far));
  let x0 = uOf(q.players.a);
  q = step(q, cc({ kind: 'stun', duration: 1 }));
  for (let i = 1; i < T1(1); i++) q = step(q);
  eq(uOf(q.players.a), x0, '기절 중 위치');
  q = step(q);
  ok(uOf(q.players.a) < x0 - 1, '기절이 끝났는데 하던 이동을 이어 가지 않습니다');
  // 기절 중 새 명령: 마지막 것만 저장했다가 풀리면 실행. 점멸·귀환은 버린다
  q = step(make(), cc({ kind: 'stun', duration: 1 }));
  q = step(q, cmd('cast', { skill: 'Q', ...laneToWorldTest(6000) }));
  ok(!q.players.a.casting && q.players.a.skills.Q.cooldown === 0, '기절 중 스킬이 나갔습니다');
  q = step(q, cmd('summoner', { slot: 'F', ...far }));
  ok(q.players.a.summoners.F.cooldown === 0, '기절 중 점멸이 나갔습니다');
  q = step(q, cmd('recall'));
  ok(!q.players.a.recall, '기절 중 귀환이 시작되었습니다');
  q = run3(q, T1(1) - 4);
  ok(!q.players.a.casting, '기절이 일찍 풀렸습니다');
  q = step(q);
  ok(q.players.a.casting?.skill === 'Q', '저장한 스킬이 풀린 뒤 나가지 않습니다');
  // 기절: 평타 선딜레이 취소, 공격 타이머 0, 풀리면 다시 공격
  q = step(make(5000, 5300), cmd('attack', { targetId: 'b' }));
  ok(q.players.a.attackWindup !== null, '준비: 평타 선딜레이가 아닙니다');
  q = step(q, cc({ kind: 'stun', duration: 0.5 }));
  ok(q.players.a.attackWindup === null && q.players.a.attackTimer === 0, '기절했는데 평타 선딜레이가 남아 있습니다');
  q = run3(q, T1(0.5) + 1);
  ok(q.players.a.attackWindup !== null, '기절이 풀린 뒤 평타를 이어 가지 않습니다');
  // 기절: 시전 중인 스킬은 끝까지 나간다
  q = step(make(5000, 9000), cmd('cast', { skill: 'Q', ...laneToWorldTest(6000) }));
  q = step(q, cc({ kind: 'stun', duration: 1 }));
  q = run3(q, 10);
  ok(q.projectiles.some((p) => p.skill === 'Q'), '시전 중 기절에 스킬이 끊겼습니다');

  // 속박: 이동·점멸·순간이동 스킬(E) 안 됨, 평타·Q는 됨. E는 저장했다가 풀리면 나간다
  q = step(make(5000, 5300), cc({ kind: 'root', duration: 1 }));
  x0 = uOf(q.players.a);
  q = step(q, cmd('attack', { targetId: 'b' }));
  ok(q.players.a.attackWindup !== null, '속박 중 평타를 못 합니다');
  q = step(q, cmd('cast', { skill: 'Q', ...laneToWorldTest(6000) }));
  ok(q.players.a.casting?.skill === 'Q', '속박 중 Q를 못 씁니다');
  q = step(q, cmd('summoner', { slot: 'F', ...far }));
  ok(q.players.a.summoners.F.cooldown === 0, '속박 중 점멸이 나갔습니다');
  q = run3(q, 10);
  q = step(q, cmd('cast', { skill: 'E', ...far }));
  ok(!q.players.a.casting && q.players.a.queuedCommand?.skill === 'E', '속박 중 E가 나갔거나 저장되지 않았습니다');
  q = run3(q, T1(1) - 15);
  eq(uOf(q.players.a), x0, '속박 중 위치');
  ok(!q.players.a.casting, '속박 중 E가 나갔습니다');
  q = run3(q, 2);
  ok(q.players.a.casting?.skill === 'E', '속박이 풀린 뒤 E가 나가지 않습니다');

  // 밀어내기: b에게서 멀어지는 쪽으로 정한 거리. 강인함 무시, 끝날 때까지 행동 불가
  q = make(5000, 5400);
  q.players.a = { ...q.players.a, tenacity: 1 };
  q = step(q, cc({ kind: 'knockback', distance: 300 }));
  q = run3(q, T1(CC.knockbackTime) - 2);
  ok(q.players.a.cc.length === 1, '밀어내기가 일찍 끝났습니다');
  q = step(q);
  ok(q.players.a.cc.length === 0, '밀어내기가 끝나지 않습니다');
  eq(uOf(q.players.a), 4700, '밀려난 위치', 0.01);
  // 벽에서 멈춤 (라인 끝)
  q = step(make(100, 500), cc({ kind: 'knockback', distance: 400 }));
  q = run3(q, T1(CC.knockbackTime));
  eq(uOf(q.players.a), q.players.a.pathingRadius, '벽에서 멈춘 위치', 0.01);
  // 포탑에서 멈춤
  q = make(0, 0, { turrets: true });
  const tur = q.turrets['turret-blue'];
  const tl = worldToLane(TEST_MAP, tur.x, tur.y);
  q.players.a = { ...q.players.a, ...laneToWorldTest(tl.u + 300, tl.v) };
  q.players.b = { ...q.players.b, ...laneToWorldTest(tl.u + 700, tl.v) };
  q = step(q, cc({ kind: 'knockback', distance: 600 }));
  q = run3(q, T1(CC.knockbackTime));
  eq(Math.hypot(q.players.a.x - tur.x, q.players.a.y - tur.y), TURRET.obstacleRadius + q.players.a.pathingRadius, '포탑에서 멈춘 거리', 0.5);
  // 다른 유닛은 통과하고, 겹친 채 끝나면 밀어낸다
  const mk = (u, team = 'red') => ({ ...createMinion({ id: 'm', team, type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...laneToWorldTest(u), laneEnd: null, target: null });
  q = { ...make(5000, 5400), minions: { m: mk(4850, 'blue') } };
  q = run3(step(q, cc({ kind: 'knockback', distance: 300 })), T1(CC.knockbackTime));
  eq(uOf(q.players.a), 4700, '유닛을 통과해 밀려난 위치', 0.5);
  q = { ...make(5000, 5400), minions: { m: mk(4700, 'blue') } };
  q = run3(step(q, cc({ kind: 'knockback', distance: 300 })), T1(CC.knockbackTime));
  ok(Math.hypot(q.players.a.x - q.minions.m.x, q.players.a.y - q.minions.m.y) >= q.players.a.pathingRadius + q.minions.m.pathingRadius - 0.01, '밀려난 뒤 유닛과 겹쳐 있습니다');

  // 겹치기: 같은 종류는 더 오래 남은 쪽, 밀어내기는 새것
  const unit = () => ({ ...createPlayer({ id: 'a', name: 'A', team: 'blue', x: 0, y: 0, championId: id }) });
  let u = unit();
  applyCC(u, { kind: 'stun', duration: 2 }, null);
  applyCC(u, { kind: 'stun', duration: 1 }, null);
  eq(u.cc.length, 1, '기절 개수');
  eq(u.cc[0].remaining, 2, '더 긴 기절 유지');
  applyCC(u, { kind: 'root', duration: 1 }, null);
  applyCC(u, { kind: 'knockback', distance: 100, dirX: 1, dirY: 0 }, null);
  applyCC(u, { kind: 'knockback', distance: 100, dirX: 0, dirY: 1 }, null);
  eq(u.cc.length, 3, '종류마다 하나');
  eq(u.cc.find((c) => c.kind === 'knockback').dirY, 1, '새 밀어내기로 덮어쓰기');
  // 포탑은 안 걸린다
  ok(!applyCC(createGameState({ turrets: true }).turrets['turret-red'], { kind: 'stun', duration: 1 }, null), '포탑이 기절했습니다');

  // 귀환: 세 종류 모두 끊는다
  for (const c of [{ kind: 'stun', duration: 1 }, { kind: 'root', duration: 1 }, { kind: 'knockback', distance: 100 }]) {
    q = run3(step(make(), cmd('recall')), 20);
    ok(q.players.a.recall, '준비: 귀환 중이 아닙니다');
    q = step(q, cc(c));
    ok(!q.players.a.recall, `${c.kind}이 귀환을 끊지 않습니다`);
  }

  // 스킬 적중 효과로 걸기: 챔피언과 미니언, 밀리는 방향은 투사체 방향
  const shot = (kind, extra) => ({
    id: 900, kind: 'skillshot', skill: 'Q', ownerId: 'b', team: 'red', x: laneToWorldTest(5200).x, y: laneToWorldTest(5200).y, dirX: -1, dirY: 0,
    speed: 3000, radius: 60, collision: 'first', targets: 'all', manaCost: 0, remaining: 2000, hitIds: [], onHit: [{ type: kind, ...extra }],
  });
  q = { ...make(5000, 9000), projectiles: [shot('stun', { duration: 1 })] };
  for (let i = 0; i < 10 && !q.players.a.cc.length; i++) q = step(q);
  ok(q.players.a.cc.length, '스킬로 기절이 걸리지 않습니다');
  q = step(q, cmd('move', far));
  x0 = uOf(q.players.a);
  q = run3(q, T1(1) - 1);
  eq(uOf(q.players.a), x0, '스킬 기절 30틱 동안 위치');
  ok(uOf(step(q).players.a) < x0 - 1, '스킬 기절이 1초보다 깁니다');
  q = { ...make(3000, 9000), minions: { m: mk(5000, 'blue') }, projectiles: [shot('knockback', { distance: 200 })] };
  q = run3(q, 20);
  eq(uOf(q.minions.m), 4800, '밀려난 미니언 위치', 0.01);
  // 기절한 미니언은 공격하지 않는다
  q = { ...make(5000, 9000), minions: { m: mk(5150) } };
  q.players.a = { ...q.players.a, hp: 500 };
  applyCC(q.minions.m, { kind: 'stun', duration: 1 }, null);
  q = run3(q, T1(1) - 1);
  ok(q.players.a.hp >= 500, '기절한 미니언이 공격했습니다');
  q = run3(q, 60);
  ok(q.players.a.hp < 500, '기절이 풀린 미니언이 공격하지 않습니다');

  // 죽으면 사라진다. 데이터 검사
  q = step(make(), cc({ kind: 'stun', duration: 5 }));
  q.players.a = { ...q.players.a, hp: 0 };
  ok(step(q).players.a.cc.length === 0, '죽었는데 군중 제어가 남아 있습니다');
  const champ = structuredClone(CHAMPIONS[id]);
  const onHit = champ.skills.Q.effects[0].onHit;
  onHit.push({ type: 'stun', duration: 1 }, { type: 'root', duration: 1 }, { type: 'knockback', distance: 300 });
  ok(validateChampion(champ).length === 0, `올바른 군중 제어 데이터가 거부됨: ${validateChampion(champ)[0]}`);
  onHit.push({ type: 'stun', duration: 0 });
  ok(validateChampion(champ).length > 0, '시간이 0인 기절 데이터를 통과시켰습니다');
  console.log(`✓ 군중 제어 (기절·속박·밀어내기: 이동·평타·스킬·점멸·귀환 막기, 시전 중 스킬 유지, 마지막 명령 저장, 강인함 최소 ${CC.minDuration}초, 벽·포탑에서 멈춤, 유닛 통과, 미니언, 스킬 데이터)`);
} catch (e) {
  fail(`군중 제어: ${e.message}`);
}

// 보호막·회복·흡혈
try {
  const id = 'ranger';
  const eq = (v, e, msg, tol = 1e-6) => {
    if (!(Math.abs(v - e) <= tol)) throw new Error(`${msg}: ${v} (예상 ${e})`);
  };
  const ok = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const unit = (over = {}) => ({ ...createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(5000), championId: id }), hpRegen: 0, manaRegen: 0, ...over });

  // 보호막: 먼저 끝나는 것부터, 남은 피해는 체력으로
  let u = unit();
  addShield(u, 100, 5);
  addShield(u, 50, 2);
  let r = applyDamage(u, 80);
  eq(r.amount, 80, '들어간 피해');
  eq(r.shielded, 80, '보호막이 막은 피해');
  eq(u.hp, u.maxHp, '보호막이 막은 뒤 체력');
  ok(u.shields.length === 1 && u.shields[0].total === 5, '먼저 끝나는 보호막부터 깎이지 않습니다');
  eq(totalShield(u), 70, '남은 보호막');
  r = applyDamage(u, 100);
  eq(u.hp, u.maxHp - 30, '넘친 피해');
  eq(r.amount, 100, '보호막 + 체력 피해');
  ok(u.shields.length === 0, '다 깎인 보호막이 남아 있습니다');
  u = unit({ invulnerable: true });
  addShield(u, 50, 2);
  eq(applyDamage(u, 30).amount + 50 - totalShield(u), 0, '무적이면 보호막도 안 깎임');
  // 회복: 최대 체력까지, 죽었으면 안 됨
  u = unit();
  u.hp = u.maxHp - 30;
  const ctx = { events: [] };
  eq(heal(u, 100, ctx), 30, '최대 체력까지 회복');
  eq(ctx.events[0].amount, 30, '회복 이벤트');
  u.hp = 0;
  eq(heal(u, 100, ctx), 0, '죽은 뒤 회복');

  // 게임 안: 시간이 끝나면 사라짐, 방어력 적용 뒤 피해를 막음, 귀환은 전부 막으면 안 끊김
  const make = (over = {}, gap = 300) => {
    let q = createGameState();
    q = addPlayer(q, unit(over));
    return addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(5000 + gap), championId: id }), hpRegen: 0, critChance: 0 });
  };
  const dbg = (extra) => [{ playerId: 'a', type: 'debug', ...extra }];
  let q = step(make(), dbg({ action: 'addShield', value: 200, duration: 1 }));
  q = run3(q, 28);
  eq(totalShield(q.players.a), 200, '끝나기 직전 보호막');
  eq(totalShield(run3(q, 2).players.a), 0, '시간이 끝난 보호막');
  const hitA = (q) => {
    q = step(q, [{ playerId: 'b', type: 'attack', targetId: 'a' }]);
    for (let i = 0; i < 90 && !q.events.some((e) => e.type === 'damage'); i++) q = step(q);
    return { q, ev: q.events.find((e) => e.type === 'damage') };
  };
  q = step(make(), [{ playerId: 'a', type: 'recall' }]);
  q = step(q, dbg({ action: 'addShield', value: 500, duration: 20 }));
  let h = hitA(q);
  const dmg = 60 * armorMultiplier(q.players.a.armor);
  eq(h.ev.amount, dmg, '방어력 적용 뒤 피해');
  eq(totalShield(h.q.players.a), 500 - dmg, '보호막에서 깎인 양');
  ok(h.q.players.a.recall, '보호막이 전부 막았는데 귀환이 끊겼습니다');
  q = step(make(), [{ playerId: 'a', type: 'recall' }]);
  q = step(q, dbg({ action: 'addShield', value: 10, duration: 20 }));
  ok(!hitA(q).q.players.a.recall, '체력이 깎였는데 귀환이 끊기지 않았습니다');

  // 흡혈: 평타로 실제로 준 피해의 비율 (보호막이 막은 것 포함), 스킬·포탑은 없음
  const attackB = (q, targetId = 'b') => {
    q = step(q, [{ playerId: 'a', type: 'attack', targetId }]);
    for (let i = 0; i < 90 && !q.events.some((e) => e.type === 'damage' && e.sourceId === 'a'); i++) q = step(q);
    return q;
  };
  for (const shield of [0, 1000]) {
    q = make({ hp: 100, lifeSteal: 0.2 });
    addShield(q.players.b, shield, 30);
    q = attackB(q);
    eq(q.players.a.hp, 100 + 60 * armorMultiplier(q.players.b.armor) * 0.2, `흡혈 (상대 보호막 ${shield})`);
    ok(q.events.some((e) => e.type === 'heal' && e.targetId === 'a'), '흡혈 회복 이벤트가 없습니다');
  }
  q = step(make({ hp: 100, lifeSteal: 0.5 }), [{ playerId: 'a', type: 'cast', skill: 'Q', ...laneToWorldTest(6000) }]);
  for (let i = 0; i < 40 && !q.events.some((e) => e.type === 'damage'); i++) q = step(q);
  ok(q.events.some((e) => e.skill === 'Q'), '준비: Q가 맞지 않았습니다');
  eq(q.players.a.hp, 100, '스킬 피해 흡혈');
  q = createGameState({ turrets: true });
  const tr = q.turrets['turret-red'];
  const tl = worldToLane(TEST_MAP, tr.x, tr.y);
  q = addPlayer(q, unit({ ...laneToWorldTest(tl.u - 500, tl.v), hp: 100, lifeSteal: 0.5, targetable: false }));
  q = attackB(q, 'turret-red');
  ok(q.events.some((e) => e.type === 'damage' && e.targetId === 'turret-red'), '준비: 포탑을 때리지 못했습니다');
  eq(q.players.a.hp, 100, '포탑 흡혈');

  // 죽으면 보호막이 사라진다
  q = make();
  q.players.a.hp = 0;
  addShield(q.players.b, 100, 9);
  q.players.b.hp = 0;
  eq(totalShield(step(q).players.b), 0, '죽은 뒤 보호막');

  // 스킬 데이터: 시전자 회복·보호막
  const champ = CHAMPIONS[id];
  const saved = champ.skills.Q.effects;
  try {
    champ.skills.Q.effects = [{ type: 'heal', base: [50, 60, 70, 80, 90], apRatio: 0.5 }, { type: 'shield', base: [80, 90, 100, 110, 120], adRatio: 1, duration: 3 }];
    ok(validateChampion(champ).length === 0, `올바른 회복·보호막 데이터가 거부됨: ${validateChampion(champ)[0]}`);
    q = step(make({ hp: 100, abilityPower: 100 }), [{ playerId: 'a', type: 'cast', skill: 'Q', ...laneToWorldTest(6000) }]);
    for (let i = 0; i < 20 && !q.players.a.shields.length; i++) q = step(q);
    eq(q.players.a.hp, 200, '스킬 회복');
    eq(totalShield(q.players.a), 140, '스킬 보호막');
    champ.skills.Q.effects = [{ type: 'shield', base: [80, 90, 100, 110, 120] }];
    ok(validateChampion(champ).length > 0, '시간이 없는 보호막 데이터를 통과시켰습니다');
  } finally {
    champ.skills.Q.effects = saved;
  }
  console.log('✓ 보호막·회복·흡혈 (먼저 끝나는 보호막부터, 방어력 적용 뒤 피해, 전부 막으면 귀환 유지, 최대 체력까지 회복, 평타 흡혈·스킬과 포탑 제외, 스킬 데이터)');
} catch (e) {
  fail(`보호막·회복·흡혈: ${e.message}`);
}
