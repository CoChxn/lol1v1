// 지속 효과(버프·디버프).
// 이동속도 효과 종류:
// - flat:    고정 증가량 (F)        예: { kind: 'flat', value: 25 }
// - percent: 퍼센트 증가 (P, 합산)  예: { kind: 'percent', value: 0.5 }  → +50%
// - mult:    곱연산 증가 (M, 곱셈)  예: { kind: 'mult', value: 0.1 }     → ×1.1
// - slow:    둔화 (S, 가장 강한 것 하나만) 예: { kind: 'slow', value: 0.4 } → 40% 둔화
// 공격속도 효과 종류:
// - attackSpeed: 추가 공격속도 (x, 합산) 예: { kind: 'attackSpeed', value: 0.5 } → +50%
// 기타:
// - critChance: 추가 치명타 확률 (합산) 예: { kind: 'critChance', value: 0.25 } → +25%p
// player는 update에서 복사한 객체라 직접 바꿔도 된다. (effects 배열은 새로 만들어 교체한다)

/** 효과 추가. duration은 초. */
export function addEffect(player, { kind, value, duration }) {
  player.effects = [...player.effects, { kind, value, remaining: duration }];
}

/** 효과 추가. 같은 source의 효과가 있으면 새것으로 바꾼다 (겹치지 않고 시간만 갱신) */
export function setEffect(player, source, { kind, value, duration, decay = false }) {
  player.effects = [...player.effects.filter((e) => e.source !== source), { kind, value, remaining: duration, source, ...(decay ? { decay: value / duration } : {}) }];
}

// 소수점 오차로 효과가 한 틱 더 남는 것을 막기 위한 여유값
const EPSILON = 1e-6;

/** 남은 시간을 줄이고 끝난 효과를 지운다. */
export function tickEffects(player, dt) {
  if (player.effects.length === 0) return;
  player.effects = player.effects
    .map((e) => (e.decay ? { ...e, remaining: e.remaining - dt, value: Math.max(0, e.value - e.decay * dt) } : { ...e, remaining: e.remaining - dt })) // decay: 시간에 따라 줄어드는 효과
    .filter((e) => e.remaining > EPSILON);
}
