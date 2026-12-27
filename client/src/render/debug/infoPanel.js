// [개발자 모드] 화면 고정 정보 패널: 상태 수치, 키 안내, 전투 기록.
import { attackRange, getChampion, computeWindup, computeCritChance, WINDUP_CANCEL_LEEWAY, upgradeCount } from '@lol1v1/shared';

const LINE = 17;
const PAD = 10;

function panel(ctx, x, y, lines, color = '#8f8') {
  ctx.font = '13px monospace';
  const width = Math.max(...lines.map((l) => ctx.measureText(l).width)) + PAD * 2;
  const height = lines.length * LINE + PAD * 2 - 4;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = color;
  lines.forEach((l, i) => ctx.fillText(l, x + PAD, y + PAD + 10 + i * LINE));
  return height;
}

function unitLines(label, p) {
  const atk = getChampion(p.championId).attack;
  const effects = p.effects.map((e) => `${e.kind} ${e.value} (${e.remaining.toFixed(1)}s)`).join(', ') || '-';
  return [
    `[${label}] ${p.name}  pos ${p.x.toFixed(0)}, ${p.y.toFixed(0)}  ${p.target ? 'moving' : 'still'}`,
    `  hp ${Math.ceil(p.hp)}/${p.maxHp} (+${p.hpRegen ?? 0}/5s)  mana ${Math.floor(p.mana)}/${p.maxMana} (+${p.manaRegen ?? 0}/5s)  armor ${p.armor}  MR ${p.magicResist}  crit ${(computeCritChance(p) * 100).toFixed(0)}%`,
    `  move speed ${p.moveSpeed.toFixed(1)} (base ${p.baseMoveSpeed})  |  Lv${p.level} xp ${Math.floor(p.xp)}  gold ${Math.floor(p.gold)}  cs ${p.cs}`,
    `  attack speed ${p.attackSpeed.toFixed(3)} (base ${p.baseAttackSpeed.toFixed(3)})  T ${(1 / p.attackSpeed).toFixed(3)}s  W ${computeWindup(atk, p.attackSpeed, p.baseAttackSpeed).toFixed(3)}s`,
    `  attack [${p.attackState}]${p.attackMoveTarget ? ' attack-move' : ''}  AD ${p.attackDamage}  range ${attackRange(p)} (+${WINDUP_CANCEL_LEEWAY})`,
    `  skills ${Object.entries(p.skills).map(([k, st]) => `${k} Lv${st.level} cd ${st.cooldown.toFixed(2)}`).join('  ') || '-'}${p.casting ? `  [시전 중 ${p.casting.skill} ${p.casting.remaining.toFixed(2)}s]` : ''}  ${Object.entries(p.summoners ?? {}).map(([k, st]) => `${k} cd ${st.cooldown.toFixed(1)}`).join(' ')}  AP ${p.abilityPower}  bonus AD ${p.attackDamage - p.baseAttackDamage}${p.marks.length ? `  [표식 ${p.marks.map((m) => `${m.skill} ${m.remaining.toFixed(1)}s`).join(', ')}]` : ''}`,
    `  선입력 ${formatQueued(p)}  |  패시브 ${p.passive?.stacks ?? 0}중첩${p.passive?.stacks ? ` (${p.passive.remaining.toFixed(1)}초)` : ''}`,
    `  effects ${effects}${p.invulnerable ? '  [무적]' : ''}${p.infiniteMana ? '  [무한 마나]' : ''}${p.noCooldown ? '  [쿨타임 없음]' : ''}${p.isDummy ? `  [행동: ${p.dummyMode}]` : ''}${p.dead ? `  [사망: 부활 ${p.respawnTimer.toFixed(1)}초]` : ''}${p.recall ? `  [귀환 ${p.recall.remaining.toFixed(1)}초]` : ''}`,
  ];
}

export function drawInfoPanel(ctx, state, myId, { fps, combatLog, net }) {
  let y = 10;
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const w = state.waves;
  const minionCount = Object.keys(state.minions ?? {}).length;
  const header = [
    `tick ${state.tick}  time ${state.time.toFixed(1)}s (${clock(state.time)})  fps ${fps}`,
    w ? `미니언 ${minionCount}마리  웨이브 ${w.waveCount}회  다음 ${clock(w.nextWaveTime)}  업그레이드 ${upgradeCount(state.time)}회  생성 ${w.enabled ? '켜짐' : '꺼짐'}` : '',
    net ? `온라인  상태 ${net.buffered}개 보관  그리는 지연 ${net.delayMs}ms  도착 간격 ${net.arrivalGapMs}ms  마지막 수신 ${net.sinceLastMs}ms 전` : '',
  ].filter(Boolean);
  const me = state.players[myId];
  if (me) header.push(...unitLines('나', me));
  const dummy = state.players.dummy;
  if (dummy) header.push(...unitLines('허수아비', dummy));
  y += panel(ctx, 10, y, header) + 8;

  y += panel(ctx, 10, y, [
    '[키] Shift+숫자 → 1: 내 체력-100  2: 내 마나-50  3: 모두 회복  4: 둔화 40% 3초',
    '     5: 이속 +50% 3초  6: 공속 +100% 3초  7: 치명타 100% 3초  8: 허수아비 방어력  9: 쿨타임 없음',
    '     Q: 스킬 조준(떼면 시전)  F: 점멸  B: 귀환  Alt+Q: 스킬 찍기  A+좌클릭: 어택땅  S: 정지  P: 상점  O: 일시정지  N: 한 틱  M: 속도  F2: 개발자 모드 끄기',
    '     미니맵: 좌클릭(누르는 동안) 카메라 이동  우클릭: 그 지점으로 이동  Tab(누르는 동안): 점수판  좌클릭: 대상 정보',
  ], '#cde') + 8;

  const log = combatLog.entries();
  if (log.length) {
    y += 8 + panel(
      ctx,
      10,
      y,
      [
        '[전투 기록] 시간  공격자 → 대상  [무엇으로]  원래 피해 (저항) = 최종',
        ...log.map(
          (e) =>
            `${e.time.toFixed(2).padStart(7)}s  ${e.source} → ${e.target}  [${e.label}]  ${e.raw.toFixed(1)} (${e.resist}) = ${e.amount.toFixed(1)}${e.crit ? '  치명타!' : ''}${e.blocked ? '  (무적)' : ''}`,
        ),
      ],
      '#fd8',
    );
  }
  return y; // 정보 패널 아래 끝 (대상 정보창을 그 아래에 둔다)
}

/** 오른쪽 위 모드 표시 */
export function drawModeBadge(ctx, width, devMode) {
  ctx.font = devMode ? 'bold 14px monospace' : '12px sans-serif';
  const text = devMode ? 'DEV' : 'F2: 개발자 모드';
  const w = ctx.measureText(text).width + 16;
  ctx.fillStyle = devMode ? 'rgba(255, 80, 80, 0.85)' : 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(width - w - 10, 10, w, 24);
  ctx.fillStyle = devMode ? '#fff' : 'rgba(255, 255, 255, 0.6)';
  ctx.fillText(text, width - w - 2, 27);
}

/** 일시정지·느리게 표시 (화면 위 가운데) */
export function drawTimeBanner(ctx, width, state, { paused, scale }) {
  if (!paused && scale === 1) return;
  const text = paused ? `⏸ 일시정지  tick ${state.tick}  (N: 한 틱, O: 재생)` : `속도 ×${scale}  (M: 속도 변경)`;
  ctx.font = 'bold 18px sans-serif';
  const w = ctx.measureText(text).width + 30;
  ctx.fillStyle = paused ? 'rgba(200, 60, 60, 0.85)' : 'rgba(60, 100, 200, 0.85)';
  ctx.fillRect(width / 2 - w / 2, 82, w, 34); // 위쪽 경기 정보(5-2) 아래
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.fillText(text, width / 2, 105);
  ctx.textAlign = 'start';
}

/** 선입력 표시: 행동 불가 중 선입력(슬롯 하나) / 쿨타임 선입력(스킬별) */
function formatQueued(p) {
  const parts = [];
  const c = p.queuedCommand;
  if (c) {
    const why = p.casting ? `시전 중 ${p.casting.skill}` : p.commandLockTicks > 0 ? '발사 직후' : '';
    parts.push(`행동불가: ${c.type}${c.skill ? ` ${c.skill}` : ''}${why ? ` (${why})` : ''}`);
  }
  const casts = Object.keys(p.queuedCasts ?? {});
  if (casts.length) parts.push(`쿨타임: ${casts.map((k) => `${k} (${(p.skills[k]?.cooldown ?? 0).toFixed(2)}초)`).join(', ')}`);
  return parts.join('  |  ') || '-';
}
