// 아이템이 쓰는 시간제 상태 (챔피언만 갖는다). player는 update에서 복사한 객체라 직접 바꿔도 된다. 안쪽 객체는 새로 만들어 교체한다.
// - buffs { [이름]: { remaining, … } }: 나에게 걸린 버프·디버프. 시간이 끝나거나 죽으면 사라진다
// - timers { [이름]: 남은 초 }: 재사용 대기시간. 죽거나 아이템을 팔아도 계속 흐른다 (팔았다 다시 사서 초기화하지 못하게)
// - burns { [이름]: { ownerId, type, raw, interval, next, ticks, … } }: 지속 피해 (미니언·포탑도 갖는다, itemDamage.js)
const EPSILON = 1e-6;

export const getBuff = (unit, key) => unit?.buffs?.[key] ?? null;

/** 버프를 건다. 같은 이름이 있으면 바꾼다. buffs가 없는 유닛(미니언·포탑)에는 아무 일도 없다 */
export function setBuff(unit, key, buff) {
  if (unit.buffs) unit.buffs = { ...unit.buffs, [key]: buff };
}

export function dropBuff(unit, key) {
  if (!unit.buffs?.[key]) return;
  const { [key]: _gone, ...rest } = unit.buffs;
  unit.buffs = rest;
}

/** 중첩 하나를 더하고 시간을 다시 시작한다. 새 중첩 수를 돌려준다 */
export function addBuffStack(unit, key, { duration, maxStacks, add = 1, ...rest }) {
  const stacks = Math.min(maxStacks, (getBuff(unit, key)?.stacks ?? 0) + add);
  setBuff(unit, key, { ...rest, stacks, remaining: duration });
  return stacks;
}

export const isReady = (player, key) => !(player.timers?.[key] > EPSILON);

export function startTimer(player, key, seconds) {
  player.timers = { ...player.timers, [key]: seconds };
}

export function reduceTimer(player, key, seconds) {
  if (!isReady(player, key)) startTimer(player, key, Math.max(0, player.timers[key] - seconds));
}

/** 매 틱 시간 감소 */
export function tickBuffs(player, dt) {
  const buffs = {};
  for (const key in player.buffs) {
    const remaining = player.buffs[key].remaining - dt;
    if (remaining > EPSILON) buffs[key] = { ...player.buffs[key], remaining };
  }
  player.buffs = buffs;
  const timers = {};
  for (const key in player.timers) if (player.timers[key] - dt > EPSILON) timers[key] = player.timers[key] - dt;
  player.timers = timers;
}
