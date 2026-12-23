// 게임 상태 구조. 렌더링·네트워크와 무관한 순수 데이터만 담는다.
import { createLaneMap } from './map.js';
import { createTurrets, turretObstacles } from './turret.js';
import { createWaveState } from './minions.js';
import { createMatch } from './match.js';

/**
 * 새 게임 상태를 만든다.
 * - time: 게임 시작 후 흐른 시간(초)
 * - tick: 실행된 로직 횟수
 * - map: 아레나 (직사각형 크기, 통로, 진영별 시작 지점). shared/map.js
 * - players: 플레이어 목록 { [id]: player }
 * - turrets: 포탑 목록 { [id]: turret } (turret.js). 포탑 지형은 map.obstacles에 들어간다
 * - minions: 미니언 목록 { [id]: minion } (minions.js)
 * - waves: 미니언 웨이브 일정과 생성 대기열 (minions.js). minions: false면 웨이브가 나오지 않는다
 * - projectiles: 날아가는 투사체 목록
 * - zones: 땅에 깔린 영역 [{ x, y, radius, team, slow, remaining, total }] (itemEffects.js)
 * - nextId: 다음에 만들 투사체 등의 고유 번호
 * - rngSeed: 난수 시드 (치명타 등). 같은 시드면 같은 결과
 * - events: 이번 틱에 일어난 일 (데미지 등). 화면 효과용, 매 틱 새로 만든다
 * - match: 승리 조건과 결과 (match.js). rule: 'classic'(롤 1대1) | 'free'(자유 대전, 기본)
 */
export function createGameState({ seed = 1, map = createLaneMap(), turrets: withTurrets = true, minions: withMinions = true, rule = 'free' } = {}) {
  const turrets = withTurrets ? createTurrets(map) : {};
  return {
    time: 0,
    tick: 0,
    map: { ...map, obstacles: turretObstacles(turrets) },
    players: {},
    turrets,
    minions: {},
    waves: createWaveState(withMinions),
    projectiles: [],
    zones: [],
    nextId: 1,
    rngSeed: seed,
    events: [],
    match: createMatch(rule),
  };
}

/** 플레이어를 추가한 새 상태를 돌려준다. */
export function addPlayer(state, player) {
  return {
    ...state,
    players: { ...state.players, [player.id]: player },
  };
}
