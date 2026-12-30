// 검사 공통 준비: 가로 통로 맵, 챔피언 두 명 놓기, 실패 표시. 각 검사 파일이 가져다 쓴다
import { createGameState as createRealGameState, addPlayer } from '../../state.js';
import { createLaneMap } from '../../map.js';
import { createPlayer as createPlayerReal } from '../../player.js';
import { update } from '../../update.js';
import { TICK_DT } from '../../constants.js';
import { RECALL } from '../../recall.js';

// 기존 검사는 스킬을 바로 쓰므로 스킬 1레벨로 시작한다 (스킬 포인트 검사는 skillLevel: 0으로)
export const createPlayer = (opts) => createPlayerReal({ skillLevel: 1, ...opts });

// 기존 검사는 시작 지점 근처에서 하므로 진영 회복을 끈다 (귀환 검사에서 다시 켠다)
export const FOUNTAIN_RADIUS = RECALL.fountainRadius;
RECALL.fountainRadius = -1;

// 대부분의 검사는 같은 맵 코드를 '가로 통로'(각도 0)에서 돌린다: 좌표를 x 방향 거리로 쓰기 쉽게.
// 실제 게임의 대각선 통로는 아래 '대각선 맵' 검사에서 따로 확인한다.
export const TEST_MAP = createLaneMap({ angle: 0, margin: 0 });
// 기존 테스트는 포탑·미니언 없이 (포탑 테스트는 turrets: true, 미니언 테스트는 minions: true)
export const createGameState = (opts = {}) => createRealGameState({ map: TEST_MAP, turrets: false, minions: false, ...opts });

export const fail = (msg) => {
  process.exitCode = 1;
  console.log(`✗ ${msg}`);
};

// 두 캐릭터를 놓은 상태 (b는 a의 사거리 안)
export function duel(championId, gap = 300) {
  let s = createGameState();
  const { blue } = s.map.spawns;
  s = addPlayer(s, createPlayer({ id: 'a', name: 'A', team: 'blue', x: blue.x, y: blue.y, championId }));
  s = addPlayer(s, createPlayer({ id: 'b', name: 'B', team: 'red', x: blue.x + gap, y: blue.y, championId, isDummy: true }));
  return s;
}
export const step = (s, inputs = []) => update(s, inputs, TICK_DT);
export const attackB = { playerId: 'a', type: 'attack', targetId: 'b' };
export const run3 = (s, n) => {
  for (let i = 0; i < n; i++) s = step(s);
  return s;
};
export const laneToWorldTest = (u, v = 0) => ({ x: TEST_MAP.lane.x0 + u * TEST_MAP.lane.dirX - v * TEST_MAP.lane.dirY, y: TEST_MAP.lane.y0 + u * TEST_MAP.lane.dirY + v * TEST_MAP.lane.dirX });

/** 지금까지 실패한 것이 있는지 */
export const hasFailed = () => !!process.exitCode;
