// 승리 조건 (5-2).
// 승리 조건 종류 (state.match.rule):
//   'classic' 롤 1대1: 아래 셋 중 하나를 먼저 달성하면 승리
//     - 퍼스트 블러드: 상대 챔피언이 처음 죽으면 (포탑·미니언에게 죽어도 인정)
//     - CS: 미니언 막타 MATCH.csTarget개 먼저
//     - 포탑: 상대 포탑 파괴 (미니언이 부숴도 인정)
//   'free' 자유 대전: 승리 조건 없음 (나중에 승리 목적 추가 예정)
// 같은 틱에 두 팀이 함께 달성하면 무승부.
// 경기가 끝나면 state.match.ended에 결과를 남기고 'matchEnd' 이벤트를 낸다. 끝난 뒤에는 update가 상태를 진행하지 않는다.
// 킬/데스(player.kills, player.deaths)는 모든 승리 조건에서 센다 (상대가 죽으면 상대 팀 챔피언의 킬 +1).
// 피해 기록 (5-3, 결과 화면 통계): damageDealt = 상대 챔피언에게 실제로 준 피해, damageTaken = 실제로 받은 피해 (챔피언·포탑·미니언 모두)
// 항복·나감 (5-3): endMatch로 조건과 상관없이 끝낸다 (자유 대전에서도). 항복 입력은 update.js가 처리한다
//
// players는 update에서 복사한 객체라 직접 바꿔도 된다.

// 승리 조건 데이터 (숫자 조정은 여기서)
export const MATCH = {
  csTarget: 100, // 롤 1대1: 이만큼 CS를 먼저 하면 승리
};

export const MATCH_RULES = ['classic', 'free'];
export const DEFAULT_MATCH_RULE = 'classic'; // 빠른 대전 기본값

export const TEAMS = ['blue', 'red'];
const otherTeam = (team) => (team === 'blue' ? 'red' : 'blue');

/** 경기 상태 만들기 (rule이 잘못된 값이면 자유 대전) */
export function createMatch(rule = 'free') {
  return { rule: MATCH_RULES.includes(rule) ? rule : 'free', firstBlood: false, ended: null };
}

/**
 * 매 틱 (피해·사망·포탑 파괴가 모두 끝난 뒤): 킬/데스를 세고 승리 조건을 확인한다.
 * @returns {object} 새 match (바뀌지 않았으면 그대로)
 */
export function updateMatch(match, players, events, time, turrets = {}) {
  if (!match || match.ended) return match;
  let next = match;

  // 피해 기록 (실제로 들어간 피해 amount)
  for (const ev of events) {
    if (ev.type !== 'damage' || !(ev.amount > 0)) continue;
    const target = players[ev.targetId];
    if (target) target.damageTaken = (target.damageTaken ?? 0) + ev.amount;
    const source = players[ev.sourceId];
    if (source && target && source.team !== target.team) source.damageDealt = (source.damageDealt ?? 0) + ev.amount;
  }

  // 킬/데스: 죽은 챔피언 데스 +1, 상대 팀 챔피언 킬 +1 (처치자가 미니언·포탑이어도)
  const deathTeams = [];
  for (const ev of events) {
    if (ev.type !== 'championKill') continue;
    const victim = players[ev.victimId];
    if (!victim) continue;
    victim.deaths = (victim.deaths ?? 0) + 1;
    for (const id in players) {
      if (players[id].team !== victim.team) players[id].kills = (players[id].kills ?? 0) + 1;
    }
    deathTeams.push(victim.team);
  }
  if (next.rule !== 'classic') return next;

  // 팀별로 이번 틱에 이긴 이유 찾기
  const wins = {}; // team → reason
  const win = (team, reason) => {
    if (!wins[team]) wins[team] = reason;
  };
  if (!next.firstBlood && deathTeams.length) {
    next = { ...next, firstBlood: true };
    for (const t of deathTeams) win(otherTeam(t), 'firstBlood');
  }
  for (const ev of events) {
    if (ev.type === 'turretDestroyed') {
      const team = turrets[ev.turretId]?.team;
      if (team) win(otherTeam(team), 'turret');
    }
  }
  for (const id in players) {
    if ((players[id].cs ?? 0) >= MATCH.csTarget) win(players[id].team, 'cs');
  }

  const winners = TEAMS.filter((t) => wins[t]);
  if (!winners.length) return next;
  const draw = winners.length > 1;
  const ended = { winner: draw ? null : winners[0], reason: draw ? 'draw' : wins[winners[0]], reasons: wins, time };
  events.push({ type: 'matchEnd', ...ended });
  return { ...next, ended };
}

/**
 * 조건과 상관없이 경기를 끝낸다 (항복·나감). 이미 끝났으면 그대로
 * @param {string|null} winner  이긴 팀 (null이면 무승부)
 * @param {object[]} [events]  있으면 matchEnd 이벤트를 넣는다
 */
export function endMatch(match, winner, reason, time, events) {
  if (!match || match.ended) return match;
  const ended = { winner, reason, reasons: winner ? { [winner]: reason } : {}, time };
  events?.push({ type: 'matchEnd', ...ended });
  return { ...match, ended };
}

/** 상대 팀 */
export const opponentTeam = otherTeam;

/** 승리 이유를 사람이 읽을 말로 */
export function matchReasonText(reason) {
  return { firstBlood: '퍼스트 블러드', cs: `CS ${MATCH.csTarget}`, turret: '포탑 파괴', draw: '동시 달성', surrender: '항복', left: '상대가 나감' }[reason] ?? '';
}

/** 승리 조건 이름 */
export function matchRuleText(rule) {
  return { classic: '롤 1대1', free: '자유 대전' }[rule] ?? '';
}
