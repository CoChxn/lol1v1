// 서버가 보낸 상태(줄인 값)를 화면 코드가 쓰는 모양으로 채운다 (4-2).
// - 맵은 게임 시작 때 한 번만 받으므로 매번 붙인다
// - 미니언: 서버는 종류로 정해지는 값(이름, 반경 등)을 보내지 않는다 → shared의 MINIONS 데이터로 채운다
import { MINIONS } from '@lol1v1/shared';

export function hydrateSnapshot(snap, map) {
  const minions = {};
  for (const id in snap.minions) {
    const m = snap.minions[id];
    const data = MINIONS[m.minionType];
    minions[id] = {
      ...m,
      name: data.name,
      unitType: 'minion',
      gameplayRadius: data.gameplayRadius,
      pathingRadius: data.pathingRadius,
      selectionRadius: data.selectionRadius,
      targetable: true,
    };
  }
  return { ...snap, minions, map };
}
