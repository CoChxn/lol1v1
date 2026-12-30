// 승리 조건, 경기 통계·항복, 전장의 안개
// 이 파일만 실행: node shared/scripts/check/match.js
import { CHAMPIONS } from '../../champions/index.js';
import { addPlayer } from '../../state.js';
import { TURRET } from '../../turret.js';
import { createMinion } from '../../minions.js';
import { MATCH } from '../../match.js';
import { VISION, visibleSet, fogView } from '../../vision.js';
import { TEST_MAP, createGameState, createPlayer, fail, laneToWorldTest, step } from './common.js';

// 승리 조건 (5-2): 롤 1대1 = 퍼스트 블러드(포탑에게 죽어도) / CS 100 / 포탑 파괴, 같은 틱이면 무승부, 끝나면 멈춤. 자유 대전은 끝나지 않음
try {
  const duel2 = (rule, patchA = {}, patchB = {}) => {
    let q = createGameState({ turrets: true, rule });
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', ...laneToWorldTest(3000) }));
    q = addPlayer(q, createPlayer({ id: 'b', name: 'B', team: 'red', ...laneToWorldTest(13000) }));
    return { ...q, players: { ...q.players, a: { ...q.players.a, ...patchA }, b: { ...q.players.b, ...patchB } } };
  };
  // 퍼스트 블러드: 빨강이 파랑 포탑에게 죽어도 파랑 승리
  const bt = createGameState({ turrets: true }).turrets['turret-blue'];
  let q = duel2('classic', {}, { x: bt.x + 300, y: bt.y, hp: 5 });
  let evs = [];
  for (let i = 0; i < 90 && !q.match.ended; i++) {
    q = step(q);
    evs = evs.concat(q.events);
  }
  if (!q.match.ended || q.match.ended.winner !== 'blue' || q.match.ended.reason !== 'firstBlood') throw new Error(`포탑에게 죽은 퍼스트 블러드가 승리가 아닙니다 (${JSON.stringify(q.match.ended)})`);
  if (!evs.some((e) => e.type === 'matchEnd' && e.winner === 'blue')) throw new Error('matchEnd 이벤트가 없습니다');
  if (q.players.a.kills !== 1 || q.players.b.deaths !== 1) throw new Error(`킬/데스가 다릅니다 (${q.players.a.kills}/${q.players.b.deaths})`);
  // 끝난 뒤에는 멈춘다 (시간·입력)
  const frozen = q;
  q = step(q, [{ playerId: 'a', type: 'move', x: q.players.a.x + 500, y: q.players.a.y }]);
  q = step(q);
  if (q.time !== frozen.time || q.players.a.x !== frozen.players.a.x || q.events.length) throw new Error('경기가 끝난 뒤에도 진행되었습니다');
  // CS: 99면 계속, 100이면 승리
  q = step(duel2('classic', { cs: MATCH.csTarget - 1 }));
  if (q.match.ended) throw new Error(`CS ${MATCH.csTarget - 1}에 경기가 끝났습니다`);
  q = step(duel2('classic', {}, { cs: MATCH.csTarget }));
  if (q.match.ended?.winner !== 'red' || q.match.ended.reason !== 'cs') throw new Error(`CS ${MATCH.csTarget} 승리가 아닙니다`);
  // 포탑 파괴: 빨강 포탑이 부서지면 파랑 승리 (누가 부쉈는지 상관없음)
  q = duel2('classic');
  q = { ...q, turrets: { ...q.turrets, 'turret-red': { ...q.turrets['turret-red'], hp: 0 } } };
  q = step(q);
  if (q.match.ended?.winner !== 'blue' || q.match.ended.reason !== 'turret') throw new Error(`포탑 파괴 승리가 아닙니다 (${JSON.stringify(q.match.ended)})`);
  // 같은 틱에 둘 다 죽으면 무승부
  q = step(duel2('classic', { hp: 0 }, { hp: 0 }));
  if (!q.match.ended || q.match.ended.winner !== null || q.match.ended.reason !== 'draw') throw new Error(`같은 틱 퍼스트 블러드가 무승부가 아닙니다 (${JSON.stringify(q.match.ended)})`);
  // 자유 대전: 죽어도·CS 100이어도 끝나지 않고 킬/데스는 센다
  q = step(duel2('free', { cs: 150 }, { hp: 0 }));
  if (q.match.ended) throw new Error('자유 대전인데 경기가 끝났습니다');
  if (q.players.a.kills !== 1 || q.players.b.deaths !== 1) throw new Error('자유 대전에서 킬/데스를 세지 않았습니다');
  // [개발자] 승리 조건 바꾸기 (연습 모드)
  q = step(q, [{ playerId: 'a', type: 'debug', action: 'setMatchRule', value: 'classic' }]);
  if (q.match.rule !== 'classic' || q.match.ended?.reason !== 'cs') throw new Error('개발자 승리 조건 바꾸기가 적용되지 않았습니다 (CS 150이면 바로 승리)');
  console.log(`✓ 승리 조건 (롤 1대1: 퍼스트 블러드·포탑에게 죽어도, CS ${MATCH.csTarget}, 포탑 파괴, 같은 틱 무승부, 끝나면 멈춤, 킬/데스 / 자유 대전은 끝나지 않음, 개발자 승리 조건 바꾸기)`);
} catch (e) {
  fail(`승리 조건: ${e.message}`);
}

// 경기 종료 통계·항복 (5-3): 준·받은 피해 기록, 항복(롤 1대1·자유 대전), 끝난 뒤 항복 무시
try {
  const id = Object.keys(CHAMPIONS)[0];
  const mk = (rule) => {
    let q = createGameState({ rule });
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: id, ...laneToWorldTest(5000) }));
    q = addPlayer(q, createPlayer({ id: 'b', name: 'B', team: 'red', championId: id, ...laneToWorldTest(5400) }));
    return q;
  };
  // 피해 기록: a가 b를 평타로 여러 번 → a의 준 피해 = b의 받은 피해 = 이벤트 합
  let q = mk('free');
  let sum = 0;
  q = step(q, [{ playerId: 'a', type: 'attack', targetId: 'b' }]);
  for (let i = 0; i < 90; i++) {
    q = step(q);
    for (const e of q.events) if (e.type === 'damage' && e.sourceId === 'a' && e.targetId === 'b') sum += e.amount;
  }
  if (!(sum > 0)) throw new Error('검사 준비: 평타가 맞지 않았습니다');
  if (Math.abs(q.players.a.damageDealt - sum) > 1e-6 || Math.abs(q.players.b.damageTaken - sum) > 1e-6) throw new Error(`피해 기록이 이벤트 합과 다릅니다 (준 ${q.players.a.damageDealt}, 받은 ${q.players.b.damageTaken}, 합 ${sum})`);
  if (q.players.a.damageTaken !== 0 || q.players.b.damageDealt !== 0) throw new Error('맞지 않은 쪽 피해 기록이 생겼습니다');
  // 항복: 롤 1대1·자유 대전 모두 상대 승리
  for (const rule of ['classic', 'free']) {
    q = step(mk(rule), [{ playerId: 'a', type: 'surrender' }]);
    const end = q.match.ended;
    if (end?.winner !== 'red' || end.reason !== 'surrender' || !q.events.some((e) => e.type === 'matchEnd')) throw new Error(`${rule} 항복이 상대 승리가 아닙니다 (${JSON.stringify(end)})`);
    // 끝난 뒤 항복은 무시 (결과 그대로)
    q = step(q, [{ playerId: 'b', type: 'surrender' }]);
    if (q.match.ended.winner !== 'red') throw new Error('경기가 끝난 뒤 항복으로 결과가 바뀌었습니다');
  }
  console.log('✓ 경기 종료 통계·항복 (준·받은 피해 = 이벤트 합, 항복: 롤 1대1·자유 대전 모두 상대 승리, 끝난 뒤 항복 무시)');
} catch (e) {
  fail(`경기 종료·항복: ${e.message}`);
}

// 전장의 안개: 시야 거리, 죽은 챔피언·부서진 포탑은 시야 없음, revealed면 보임, 포탑은 항상, fogView 거르기
try {
  const id = Object.keys(CHAMPIONS)[0];
  const at = (u) => laneToWorldTest(u);
  const base = () => {
    let q = createGameState({ turrets: false });
    q = addPlayer(q, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: id, ...at(3000) }));
    return q;
  };
  const withEnemy = (q, u, patch = {}) => addPlayer(q, { ...createPlayer({ id: 'b', name: 'B', team: 'red', championId: id, ...at(u) }), ...patch });
  // 챔피언 시야 1200 안/밖
  if (!visibleSet(withEnemy(base(), 3000 + VISION.champion - 1), 'blue').has('b')) throw new Error('챔피언 시야 안의 상대가 안 보입니다');
  if (visibleSet(withEnemy(base(), 3000 + VISION.champion + 1), 'blue').has('b')) throw new Error('챔피언 시야 밖의 상대가 보입니다');
  // 죽은 내 챔피언은 시야를 주지 않는다
  let q = withEnemy(base(), 3500);
  q = { ...q, players: { ...q.players, a: { ...q.players.a, dead: true, hp: 0 } } };
  if (visibleSet(q, 'blue').has('b')) throw new Error('죽은 챔피언의 시야로 상대가 보입니다');
  // 시야가 밝혀진 상대(revealed)는 멀어도 보인다
  if (!visibleSet(withEnemy(base(), 9000, { revealed: 1 }), 'blue').has('b')) throw new Error('시야가 밝혀진 상대가 안 보입니다');
  // 미니언 시야 1100
  q = withEnemy(base(), 6000);
  const m = { ...createMinion({ id: 'm', team: 'blue', type: 'melee', upgrade: 1, wave: 2, map: TEST_MAP }), ...at(6000 - VISION.minion + 10) };
  if (!visibleSet({ ...q, minions: { m } }, 'blue').has('b')) throw new Error('미니언 시야 안의 상대가 안 보입니다');
  // 포탑: 항상 보이고, 시야(1350)를 준다. 부서지면 시야 없음
  let t = createGameState({ turrets: true });
  const bt = t.turrets['turret-blue'];
  t = addPlayer(t, createPlayer({ id: 'a', name: 'A', team: 'blue', championId: id, ...at(100) }));
  t = addPlayer(t, createPlayer({ id: 'b', name: 'B', team: 'red', championId: id, x: bt.x + TURRET.visionRange - 50, y: bt.y }));
  if (!visibleSet(t, 'blue').has('b') || !visibleSet(t, 'red').has('turret-blue')) throw new Error('포탑 시야·포탑 보임이 다릅니다');
  const t2 = { ...t, turrets: { ...t.turrets, 'turret-blue': { ...bt, destroyed: true } } };
  if (visibleSet(t2, 'blue').has('b')) throw new Error('부서진 포탑의 시야로 상대가 보입니다');
  // fogView: 안 보이는 상대는 players에서 빠지고 roster에 공개 값만, 보이는 상대도 골드는 빠짐, 이벤트 거르기
  q = withEnemy(base(), 9000);
  q = { ...q, events: [{ type: 'damage', targetId: 'b', sourceId: 'x' }, { type: 'gold', targetId: 'b', amount: 20 }, { type: 'gold', targetId: 'a', amount: 20 }, { type: 'championKill', victimId: 'b' }] };
  const v = fogView(q, 'blue');
  if (v.players.b || !v.players.a || v.roster.b?.name !== 'B' || 'x' in v.roster.b || 'hp' in v.roster.b) throw new Error('안 보이는 상대 처리가 다릅니다');
  if (v.events.map((e) => e.type).join() !== 'gold,championKill' || v.events[0].targetId !== 'a') throw new Error(`이벤트 거르기가 다릅니다 (${JSON.stringify(v.events)})`);
  const v2 = fogView(withEnemy(base(), 3500), 'blue');
  if (!v2.players.b || 'gold' in v2.players.b || !('gold' in v2.players.a)) throw new Error('보이는 상대의 골드가 빠지지 않았습니다');
  // 경기가 끝나면 안개 없음
  const v3 = fogView({ ...withEnemy(base(), 9000), match: { rule: 'free', ended: { winner: 'blue' } } }, 'blue');
  if (!v3.players.b) throw new Error('경기가 끝났는데 안개가 남아 있습니다');
  console.log(`✓ 전장의 안개 (챔피언 ${VISION.champion}·미니언 ${VISION.minion}·포탑 ${TURRET.visionRange} 시야, 죽은 챔피언·부서진 포탑 시야 없음, 시야 밝힘, 포탑 항상 보임, 안 보이는 상대는 공개 값만, 상대 골드 제외, 이벤트 거르기, 경기 끝나면 안개 없음)`);
} catch (e) {
  fail(`전장의 안개: ${e.message}`);
}
