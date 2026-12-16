// 서버가 보낸 상태(줄인 값)를 화면 코드가 쓰는 모양으로 채운다 (4-2).
// - 맵은 게임 시작 때 한 번만 받으므로 매번 붙인다
// - 미니언: 서버는 종류로 정해지는 값(이름, 반경, 능력치 등)을 보내지 않는다 → shared의 MINIONS 데이터와 업그레이드 횟수로 채운다
import { MINIONS, minionStat, minionMoveSpeed } from '@lol1v1/shared';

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
      // 능력치 (대상 정보창): 종류와 업그레이드 횟수로 계산
      attackDamage: minionStat(data.attackDamage, m.upgrade ?? 1),
      attackSpeed: data.attackSpeed,
      range: data.range,
      armor: data.armor,
      magicResist: data.magicResist,
      moveSpeed: minionMoveSpeed(Math.max(snap.time ?? 0, 0)), // 경기 시간에 따른 이동속도 상승
    };
  }
  return { ...snap, minions, map };
}
