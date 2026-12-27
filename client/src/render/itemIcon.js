// 아이템을 화면에 나타내는 방법: 아이콘(임시: 색 + 두 글자), 능력치 글자, 아이템 칸 그리기.
// 상점 창(ui/shop.js), 스킬 바, 대상 정보창, 점수판이 같이 쓴다.
import { getItem, itemBadge, SHOP } from '@lol1v1/shared';

// 아이콘 색: 아이템 능력치 중 이 순서로 처음 있는 것
const COLORS = [
  ['lifeSteal', '#a33a4a'],
  ['omnivamp', '#a33a4a'],
  ['critChance', '#c2473a'],
  ['lethality', '#7d3b2e'],
  ['armorPen', '#7d3b2e'],
  ['magicPen', '#8a3fa0'],
  ['magicPenFlat', '#8a3fa0'],
  ['attackDamage', '#b8692c'],
  ['abilityPower', '#6a4bc0'],
  ['tenacity', '#3f7f9c'],
  ['attackSpeed', '#a08a2a'],
  ['armor', '#8a7440'],
  ['magicResist', '#3c6fb0'],
  ['slowResist', '#3f7f9c'],
  ['maxHp', '#3a8a4a'],
  ['maxMana', '#2f6fc0'],
  ['manaRegenBase', '#4a86b8'],
  ['hpRegenBase', '#4a9a6a'],
  ['abilityHaste', '#5a7f8c'],
  ['moveSpeed', '#6b6f78'],
];

// 앞 두 글자가 어색하거나 겹치는 것
const SHORT = { 1055: '도검', 1056: '도반', 1054: '도방', 1038: 'BF', 1029: '천', 1086: '도활', 3020: '마신', 1052: '증폭', 3057: '광휘', 3006: '광군', 3091: '마최', 3153: '몰왕', 6662: '얼건', 2510: '황새', 3078: '삼위',
  // 4-3b ~ 4-7
  1033: '망토', 2139: '마영', 2138: '강영', 2140: '분영', 2003: '물약', 2031: '충전', 2523: 'C44', 3145: '교류', 3146: '총검', 3152: '벨트', 3084: '강심', 2517: '갈망', 2502: '절망', 2512: '악화', 3003: '대천', 3040: '포옹',
  4646: '쇄도', 3139: '시미', 6664: '공광', 3179: '그검', 4645: '그불', 6673: '철갑', 2420: '팔목', 3077: '티아', 3074: '굶히', 6698: '불히', 3748: '거히', 6631: '발분' };

const percent = (v) => `${Math.round(v * 1000) / 10}%`;
const STAT_TEXT = {
  attackDamage: (v) => `공격력 +${v}`,
  abilityPower: (v) => `주문력 +${v}`,
  attackSpeed: (v) => `공격속도 +${percent(v)}`,
  critChance: (v) => `치명타 확률 +${percent(v)}`,
  critDamage: (v) => `치명타 피해 +${percent(v)}`,
  maxHp: (v) => `체력 +${v}`,
  hpRegenBase: (v) => `기본 체력 회복 +${percent(v)}`,
  armor: (v) => `방어력 +${v}`,
  magicResist: (v) => `마법 저항력 +${v}`,
  abilityHaste: (v) => `스킬 가속 +${v}`,
  lifeSteal: (v) => `흡혈 +${percent(v)}`,
  moveSpeed: (v) => `이동속도 +${v}`,
  moveSpeedPercent: (v) => `이동속도 +${percent(v)}`,
  tenacity: (v) => `강인함 +${percent(v)}`,
  slowResist: (v) => `받는 둔화 효과 -${percent(v)}`,
  maxMana: (v) => `마나 +${v}`,
  manaRegenBase: (v) => `기본 마나 회복 +${percent(v)}`,
  omnivamp: (v) => `모든 피해 흡혈 +${percent(v)}`,
  lethality: (v) => `물리 관통력 +${v}`,
  armorPen: (v) => `방어구 관통력 +${percent(v)}`,
  magicPenFlat: (v) => `마법 관통력 +${v}`,
  magicPen: (v) => `마법 관통력 +${percent(v)}`,
  summonerHaste: (v) => `소환사 주문 가속 +${v}`,
  attackReduction: (v) => `받는 평타 피해 -${percent(v)} (포탑 제외)`,
};

export const itemShort = (id) => SHORT[id] ?? getItem(id)?.name.slice(0, 2) ?? '?';
export const itemColor = (id) => COLORS.find(([stat]) => getItem(id)?.stats[stat])?.[1] ?? '#555';

const statLine = (stat, v) => STAT_TEXT[stat]?.(v) ?? `${stat} +${v}`;

/** 능력치 글자 목록 (예: ['공격력 +10', '체력 +80']). 처치 중첩이 있으면 마지막 줄에 설명 */
export function itemStatLines(id) {
  const item = getItem(id);
  const lines = Object.entries(item?.stats ?? {}).map(([stat, v]) => statLine(stat, v));
  if (item?.stacking && Object.keys(item.stacking.per).length) lines.push(`중첩마다 ${Object.entries(item.stacking.per).map(([stat, v]) => statLine(stat, v)).join(', ')}${item.stacking.max < Infinity ? ` (최대 ${item.stacking.max}번)` : ''}`);
  if (item?.takedown) lines.push(`상대 처치마다 ${statLine(item.takedown.stat, item.takedown.perStack)} (최대 ${item.takedown.maxStacks}번)`);
  if (item?.rangedOnly) lines.push('원거리 챔피언 전용');
  if (item?.minLevel) lines.push(`${item.minLevel}레벨부터 살 수 있음`);
  return [...lines, ...effectLines(item?.effects ?? {}), ...passiveLines(item?.effects ?? {}), ...useLines(item?.use)];
}

const ranged = (v, f) => (typeof v === 'number' ? f(v) : `${f(v.ranged)} (근접 ${f(v.melee)})`);
const TYPE = { physical: '물리', magic: '마법' };
const sum = (...parts) => parts.filter(Boolean).join(' + ');

/** 고유 효과 설명 (숫자는 아이템 데이터에서) */
function effectLines({ onHit, spellblade: b, thirdHit: k, slowHit, rage, lightDark, hitSpeed, reap }) {
  const out = [];
  if (b) {
    const dmg = sum(`기본 공격력 ${percent(b.baseAd)}`, b.apRatio && `주문력 ${percent(b.apRatio)}`, b.critFlat && `치명타 확률 × ${b.critFlat}`);
    out.push(`주문 검: 스킬을 쓰면 다음 평타에 ${dmg}의 ${TYPE[b.damageType]} 피해 (${b.cooldown}초마다)`);
    if (b.attackSpeed) out.push(`주문 검이 준비된 동안 공격속도 +${percent(b.attackSpeed)}`);
    if (b.frost) out.push(`주문 검: ${b.frost.duration}초 동안 ${percent(b.frost.slow)} 둔화시키는 서리 영역`);
    if (b.mana) out.push(`주문 검: 마나 회복 (기본 공격력 ${percent(b.mana.baseAd)} + 치명타 확률 × ${b.mana.critFlat})`);
    if (b.heal) out.push(`주문 검: 체력 회복 (주문력 ${percent(b.heal.apRatio)} + 추가 체력 ${percent(b.heal.bonusHp)})`);
    if (b.extraOnHit) out.push('주문 검: 적중 시 효과를 한 번 더 적용');
  }
  if (onHit) {
    const dmg = sum(onHit.base, onHit.apRatio && `주문력 ${percent(onHit.apRatio)}`, onHit.mana && `최대 마나 ${percent(onHit.mana)}`, onHit.maxHp && `최대 체력 ${ranged(onHit.maxHp, percent)}`, onHit.currentHp && `대상 현재 체력의 ${ranged(onHit.currentHp, percent)}`);
    out.push(`${onHit.championsOnly ? '챔피언 ' : ''}적중 시 ${dmg}의 ${TYPE[onHit.damageType]} 피해${onHit.minionMax ? `, 미니언은 최대 ${onHit.minionMax}` : ''}`);
  }
  if (k) out.push(`${k.hits}번째 평타마다 ${k.ranged.join('~')} (근접 ${k.melee.join('~')})의 물리 피해. 대상이 잃은 체력에 따라 최대 +${percent(k.missingHp)}`);
  if (slowHit) out.push(`챔피언을 ${slowHit.hits}번 맞히면 ${slowHit.duration}초 동안 ${percent(slowHit.slow)} 둔화 (${slowHit.cooldown}초마다)`);
  if (rage) out.push(`평타마다 공격속도 +${percent(rage.attackSpeed)} (${rage.duration}초, 최대 ${rage.maxStacks}번). 최대 중첩이면 ${rage.everyHit}번째 평타마다 적중 시 효과를 한 번 더 적용`);
  if (lightDark) out.push(`챔피언을 맞힐 때마다 번갈아: 방어력·마법 저항력 +${lightDark.resist.join('~')} / 방어구·마법 관통력 +${percent(lightDark.pen)} (${lightDark.duration}초, 각각 최대 ${lightDark.maxStacks}번)`);
  if (hitSpeed) out.push(`평타를 맞히면 ${hitSpeed.duration}초 동안 이동속도 +${hitSpeed.moveSpeed}`);
  if (reap) out.push(`적중 시 체력 ${reap.heal} 회복`, `미니언 처치마다 ${reap.gold}골드. ${reap.maxKills}번을 채우면 ${reap.bonusGold}골드 추가`);
  return out;
}

const num = (v) => (Array.isArray(v) ? v.join('~') : String(v));
const secs = (v) => `${v}초`;

/** 나머지 고유 효과 설명. 효과 이름마다 한 줄 이상 (숫자는 아이템 데이터에서) */
const PASSIVE_TEXT = {
  firstHit: (d) => `챔피언을 맞히면 ${d.damage}의 추가 마법 피해 (${d.cooldown}초마다${d.perAttack ? `, 평타마다 ${d.perAttack}초 줄어듦` : ''})`,
  bolts: (d) => `평타 때 사거리 안의 다른 적 ${d.count}명에게 탄환: 공격력 ${percent(d.adRatio)}의 물리 피해 (치명타·적중 시 효과 적용)`,
  energized: (d) => ['충전: 움직이거나 평타를 치면 쌓이고, 100이 되면 다음 평타에 발동', sum(d.magic && `${d.magic}의 마법 피해`, d.currentHp && `대상 현재 체력 ${ranged(d.currentHp, percent)}의 물리 피해`).replace(/^/, '발동: '), d.chain && `발동: 가까운 적 ${num(d.chain)}명까지 튕기는 번개 (미니언에게는 ${d.minion}, 두 번째 대상에게 적중 시 효과)`, d.range && `충전되면 평타 사거리 +${percent(d.range)} (최대 ${d.maxRange})`, d.haste && `발동: ${d.hasteTime}초 동안 이동속도 +${percent(d.haste)}`, d.lethality && `발동: ${d.lethalityTime}초 동안 물리 관통력 +${ranged(d.lethality, num)}`, d.bySkill && '챔피언에게 스킬 피해를 줘도 발동', d.extraCharge && `평타마다 충전 +${d.extraCharge} 추가`],
  practice: (d) => `평타마다 중첩 ${ranged(d, num)} (영구)`,
  flurry: (d) => `챔피언을 평타로 공격하면 ${d.duration}초 동안 공격속도 +${percent(d.attackSpeed)} (${d.cooldown}초마다, 평타마다 ${d.perAttack}초·치명타면 ${d.perCrit}초 줄어듦)`,
  transcend: (d) => `평타마다 Q·W·E의 남은 재사용 대기시간 ${percent(d)} 감소`,
  ultHaste: (d) => `궁극기 가속 +${d}`,
  basicHaste: (d) => `기본 스킬 가속 +${d}`,
  barrage: (d) => `궁극기를 쓰면 ${d.duration}초 안의 평타 ${d.attacks}번: 공격속도 +${percent(d.attackSpeed)}, 치명타 피해의 ${percent(d.critRatio)}로 치명타 (이미 치명타면 고정 피해 +${percent(d.trueRatio)}) (${d.cooldown}초마다)`,
  skipper: (d) => [`챔피언을 ${d.hits}번째 때릴 때마다 물리 피해: 기본 공격력 ${percent(d.champion.ranged.baseAd)} + 체력 ${percent(d.champion.ranged.maxHp)}`, `포탑이면 기본 공격력 ${percent(d.structure.ranged.baseAd)} + 체력 ${percent(d.structure.ranged.maxHp)}`],
  boardingParty: (d) => `가까운 아군 대포 미니언의 방어력·마법 저항력 +${num(d.resist.ranged)}`,
  colossal: (d) => [`${d.radius} 안의 챔피언에게 ${d.charge}초 동안 충전, 다음 평타에 ${d.base} + 최대 체력 ${percent(d.maxHp)}의 물리 피해 (대상마다 ${d.cooldown}초)`, `그 피해의 ${percent(d.growth)}만큼 최대 체력이 영구히 증가`, `최대 체력 1000마다 몸 크기 +${percent(d.sizePer1000)} (최대 ${percent(d.maxSize)})`],
  momentum: (d) => `움직이면 이동속도가 최대 +${d.moveSpeed}까지 쌓이고, 다음 평타에 최대 ${d.base} + 기본 공격력 ${percent(d.baseAd)}의 물리 피해`,
  lightshield: (d) => `챔피언을 처음 때리는 평타(대상마다 ${d.cooldown}초): 치명타 피해의 ${percent(d.critRatio)}로 치명타, 기본 공격력 ${ranged(d.baseAd, percent)} + 잃은 체력 ${percent(d.missingHp)} 회복 (넘치면 보호막)`,
  magnify: (d) => `평타 피해가 거리에 따라 최대 +${percent(d.max)} (${d.atRange}에서 최대)`,
  arcaneAim: (d) => `피해를 준 챔피언이 3초 안에 죽으면 ${d.duration}초 동안 평타 사거리 +${d.range}`,
  wounds: (d) => `챔피언에게 ${TYPE[d]} 피해를 주면 3초 동안 회복 40% 감소`,
  thorns: (d) => `평타를 맞으면 때린 적에게 ${sum(d.base, d.bonusArmor && `추가 방어력 ${percent(d.bonusArmor)}`)}의 마법 피해, 챔피언이면 3초 동안 회복 40% 감소`,
  apMult: (d) => `총 주문력 +${percent(d)}`,
  enlighten: (d) => `레벨이 오르면 ${d.duration}초에 걸쳐 최대 마나의 ${percent(d.maxMana)} 회복`,
  burn: (d) => [`스킬 피해를 주면 ${d.duration}초 동안 초당 ${sum(d.base, d.apRatio && `주문력 ${percent(d.apRatio)}`, d.maxHp && `대상 최대 체력 ${percent(d.maxHp)}`)}의 마법 피해`, d.apPerChampion && `챔피언이 불타는 동안 주문력 +${percent(d.apPerChampion)}`],
  madness: (d) => [`챔피언과 싸우는 동안 매초 피해 +${percent(d.perSecond)} (최대 ${percent(d.perSecond * d.maxStacks)})`, d.omnivamp && `최대가 되면 모든 피해 흡혈 +${ranged(d.omnivamp, percent)}`],
  voidInfusion: (d) => `추가 체력의 ${percent(d)}만큼 주문력`,
  carve: (d) => `챔피언에게 물리 피해를 줄 때마다 ${d.duration}초 동안 방어력 -${percent(d.perStack)} (최대 ${d.maxStacks}번)`,
  fervor: (d) => `물리 피해를 주면 ${d.duration}초 동안 이동속도 +${d.moveSpeed}`,
  vileDecay: (d) => `챔피언에게 스킬·효과로 마법 피해를 줄 때마다 ${d.duration}초 동안 마법 저항력 -${percent(d.perStack)} (최대 ${d.maxStacks}번)`,
  magicAmp: (d) => `${d.radius} 안의 적 챔피언이 나에게 받는 마법 피해 +${percent(d.value)}`,
  hatefog: (d) => `궁극기로 챔피언에게 피해를 주면 ${d.duration}초 동안 발밑에 안개: 초당 ${d.base} + 주문력 ${percent(d.apRatio)}의 마법 피해, 마법 저항력 -${d.magicResist}`,
  echo: (d) => `스킬 피해를 주면 메아리 ${d.count}개: 대상과 주변 적에게 ${d.base} + 주문력 ${percent(d.apRatio)}의 마법 피해, 남은 메아리는 대상에게 ${percent(d.extraRatio)}씩 (${d.cooldown}초마다)`,
  stormsurge: (d) => `${d.window}초 안에 챔피언 최대 체력의 ${percent(d.ratio)}를 깎으면 ${d.delay}초 뒤 ${d.base} + 주문력 ${percent(d.apRatio)}의 마법 피해. 먼저 죽으면 주변에 폭발 (${d.cooldown}초마다)`,
  cinderbloom: (d) => `체력 ${percent(d.below)} 아래인 적에게 마법·고정 피해 +${percent(d.value)}`,
  giantSlayer: (d) => `챔피언의 추가 체력에 따라 피해 최대 +${percent(d.max)} (${d.atBonusHp}에서 최대)`,
  execute: (d) => [`피해를 준 챔피언의 체력이 ${percent(d.below)} 아래면 처형`, `챔피언 처치마다 ${d.gold}골드 추가`],
  focusedWill: (d) => `스킬 피해를 줄 때마다 ${d.duration}초 동안 스킬 피해 +${percent(d.perStack)} (최대 ${d.maxStacks}번)`,
  skillSlow: (d) => `스킬 피해를 주면 ${d.duration}초 동안 ${percent(d.slow)} 둔화${d.below ? ` (대상 체력 ${percent(d.below)} 아래)` : ''}`,
  hypershot: (d) => `${d.range} 이상 떨어진 챔피언에게 스킬 피해를 주면 ${d.duration}초 동안 위치가 보임`,
  shapedCharge: (d) => `챔피언에게 스킬 피해를 주면 ${d.base.ranged} + 물리 관통력 ${percent(d.lethality.ranged)}의 고정 피해 (${d.cooldown}초마다)`,
  sabotage: (d) => `챔피언 처치 뒤 ${d.keep}초 안의 첫 포탑 평타: ${d.duration}초에 걸쳐 ${d.base.ranged} + 물리 관통력의 ${d.lethality.ranged}배만큼 고정 피해`,
  shieldReaver: (d) => `챔피언에게 피해를 주면 지금 보호막과 ${d.duration}초 동안 받는 보호막 -${ranged(d.value, percent)}`,
  spelldance: (d) => `챔피언에게 마법·고정 피해를 주면 ${d.duration}초 동안 이동속도 +${d.moveSpeed}`,
  helpingHand: (d) => `미니언에게 평타 피해 +${d}`,
  enduringFocus: (d) => `5초마다 체력 ${d.per5} 회복. 챔피언에게 맞으면 ${d.duration}초에 걸쳐 잃은 체력에 따라 최대 ${ranged(d.afterHit, num)} 회복`,
  drain: (d) => `초당 마나 ${d.perSecond} 회복, 챔피언에게 피해를 주면 ${d.duration}초 동안 ${d.combat}. 마나가 가득하면 ${percent(d.healRatio)}만큼 체력 회복`,
  rockSolid: (d) => `받는 평타 피해 -${d.flat} (피해의 최대 ${percent(d.maxRatio)}, 미니언 제외)`,
  immolate: (d) => `피해를 주고받으면 3초 동안 주변 적에게 초당 ${sum(d.base, d.bonusHp && `추가 체력 ${percent(d.bonusHp)}`)}의 마법 피해 (미니언 +${percent(d.minion)})`,
  desolate: (d) => `적을 처치하면 주변에 ${d.base} + 추가 체력 ${percent(d.bonusHp)}의 마법 피해`,
  baseAd: (d) => `기본 공격력의 ${percent(d)}만큼 추가 공격력`,
  lifeline: (d) => `생명선: 체력이 ${percent(d.below)} 아래로 떨어질 ${d.magicOnly ? '마법 ' : ''}피해를 받으면 ${d.regrow ? `${d.regrow.duration}초 동안 최대 체력 +${num(d.regrow.maxHp)}, 체력 ${num(d.regrow.heal)} + 추가 저항 ${percent(d.regrow.bonusResist)} 회복, 이동속도 +${percent(d.regrow.moveSpeed)}, 강인함 +${percent(d.regrow.tenacity)}` : `${d.duration}초 동안 ${sum(d.shield && num(d.shield.ranged), d.bonusAd && `추가 공격력 ${percent(d.bonusAd.ranged)}`, d.bonusHp && `추가 체력 ${percent(d.bonusHp)}`, d.mana && `최대 마나 ${percent(d.mana)}`)}의 ${d.magicOnly ? '마법 피해 ' : ''}보호막`}${d.omnivamp ? `, 전투 동안 모든 피해 흡혈 +${percent(d.omnivamp)}` : ''} (${d.cooldown}초마다)`,
  annul: (d) => `주문 보호막: 상대 스킬을 한 번 막음 (${d}초마다, 챔피언에게 피해를 받으면 처음부터 다시)`,
  rebirth: (d) => `죽을 피해를 받으면 ${d.duration}초 동안 굳은 뒤 기본 체력 ${percent(d.baseHp)}와 마나를 모두 채워 부활 (${d.cooldown}초마다)`,
  vitality: (d) => `받는 회복과 보호막 +${percent(d)}`,
  magebane: (d) => `${d.after}초 동안 마법 피해를 받지 않으면 최대 체력 ${percent(d.maxHp)}의 마법 피해 보호막`,
  anguish: (d) => `챔피언과 싸우는 동안 ${d.interval}초마다 주변 챔피언에게 추가 체력 ${percent(d.bonusHp)}의 마법 피해, 그 ${percent(d.healRatio)} 회복`,
  wintersCaress: (d) => `${d.radius} 안의 적 챔피언 공격속도 -${percent(d.value)}`,
  steadfast: (d) => `챔피언의 마법 피해를 ${d.maxStacks}번 받으면 마법 저항력 +${d.magicResist}, 이동속도 +${percent(d.moveSpeed)} (${d.duration}초)`,
  resilience: (d) => `챔피언과 ${d.after}초 싸우면 전투가 끝날 때까지 추가 방어력·마법 저항력 +${percent(d.value)}`,
  ignorePain: (d) => `받는 피해의 ${ranged(d.ratio, percent)}는 ${d.duration}초에 걸쳐 받음`,
  defy: (d) => `피해를 준 챔피언이 3초 안에 죽으면 남은 지속 피해가 사라지고 ${d.duration}초에 걸쳐 추가 공격력 ${percent(d.bonusAd)} 회복`,
  eclipse: (d) => `챔피언을 ${d.window}초 안에 2번 맞히면 최대 체력 ${ranged(d.maxHp, percent)}의 물리 피해, ${d.duration}초 동안 ${d.shield.ranged} + 추가 공격력 ${percent(d.bonusAd.ranged)}의 보호막 (${d.cooldown}초마다)`,
  itemHp: (d) => `아이템으로 얻은 체력의 ${percent(d)}만큼 추가 체력`,
  warmogHeart: (d) => `추가 체력이 ${d.bonusHp} 이상이고 ${d.after}초 동안 피해를 받지 않으면 초당 최대 체력 ${percent(d.perSecond)} 회복 (챔피언이 아닌 피해는 ${d.afterOther}초)`,
  ghosted: () => '유체화: 다른 유닛과 부딪히지 않음',
  ichorShield: (d) => `흡혈이 최대 체력을 넘으면 최대 ${num(d.max)}의 보호막으로`,
  haunt: (d) => `전투 중이 아니면 이동속도 +${ranged(d, num)}`,
  critReduction: (d) => `치명타로 받는 피해 -${percent(d)}`,
  cleave: (d) => `평타가 대상 ${d.behind ? '뒤' : '주변'} ${d.radius} 안의 적에게 ${d.ad ? `공격력 ${ranged(d.ad, percent)}` : `최대 체력 ${ranged(d.maxHp, percent)}`}의 물리 피해${d.lifeSteal ? ' (흡혈 적용)' : ''}`,
  glory: (d) => [`상대 처치마다 중첩 ${d.kill}, 죽으면 ${d.loss} 잃음`, d.moveSpeed && `${d.speedAt}중첩부터 이동속도 +${percent(d.moveSpeed)}`],
  manaflow: (d) => [`${d.onAttack ? '스킬·평타를' : '스킬을'} 맞히면 최대 마나 +${d.mana} (챔피언은 두 배, ${d.recharge}초마다 충전, 최대 ${d.charges}번)`, d.into && `다 채우면 변신: ${getItem(d.into)?.name}`],
  awe: (d) => `${d.mana ? '최대' : '추가'} 마나의 ${percent(d.mana ?? d.bonusMana)}만큼 ${{ abilityPower: '주문력', attackDamage: '공격력', maxHp: '체력' }[d.stat]}`,
  skillShock: (d) => `챔피언에게 스킬 피해를 주면 최대 마나 ${ranged(d.mana, percent)}의 추가 물리 피해`,
  everlasting: (d) => `챔피언을 이동 불가로 만들면(근접은 둔화도) ${d.duration}초 동안 ${d.base} + 현재 마나 ${percent(d.mana)}의 보호막 (${d.cooldown}초마다)`,
  eternity: (d) => `챔피언에게 받은 피해의 ${percent(d.damageToMana)}만큼 마나 회복, 스킬에 쓴 마나의 ${percent(d.manaToHeal)}만큼 체력 회복 (한 번에 최대 ${d.maxHeal})`,
  timeless: (d) => `${d.interval}초마다 중첩. 다 차면 레벨이 1 오름`,
  flux: (d) => `피해를 준 챔피언이 3초 안에 죽으면 궁극기 전체 재사용 대기시간의 ${percent(d.base)} + 물리 관통력 1당 ${d.perLethality * 100}% 감소`,
  eminence: (d) => `피해를 준 챔피언이 3초 안에 죽으면 ${d.duration}초 동안 공격력 +${d.base} + 처치마다 ${d.perKill}`,
  cryptbloom: (d) => `피해를 준 챔피언이 3초 안에 죽으면 그 자리 주변에서 ${d.base} + 주문력 ${percent(d.apRatio)} 회복 (${d.cooldown}초마다)`,
  nightstalker: (d) => `상대에게 ${d.unseen}초 동안 보이지 않으면 다음 챔피언 평타에 ${d.base} + 물리 관통력 ${percent(d.lethality)}의 고정 피해`,
  tyranny: (d) => [`추가 체력의 ${percent(d.bonusHp)}만큼 공격력`, `잃은 체력에 따라 공격력 최대 +${percent(d.missingHp)} (체력 ${percent(d.fullBelow)}에서 최대)`],
  famine: (d) => `스킬 가속 +${d.base} + 추가 공격력의 ${ranged(d.bonusAd, percent)}`,
  feast: (d) => `피해를 준 챔피언이 3초 안에 죽으면 ${d.duration}초 동안 모든 피해 흡혈 +${percent(d.omnivamp)}`,
  overdrive: (d) => `궁극기를 쓰면 ${d.duration}초 동안 공격속도 +${ranged(d.attackSpeed, percent)}, 이동속도 +${ranged(d.moveSpeed, percent)} (${d.cooldown}초마다)`,
  command: (d) => [`이동 불가 효과가 있는 스킬의 가속 +${d.haste}`, `이동 불가로 만든 챔피언이 ${d.duration}초 동안 받는 피해 +${percent(d.value)}`],
};
const passiveLines = (effects) => Object.keys(effects).flatMap((k) => PASSIVE_TEXT[k]?.(effects[k]) ?? []).filter((t) => t && t !== '발동: ');

const USE_TEXT = {
  potion: (u) => `${u.duration}초에 걸쳐 체력 ${u.heal} 회복${u.refill ? ` (${u.refill}번, 진영에서 다시 채워짐)` : ''}`,
  elixir: (u) => `${u.duration / 60}분 동안 ${[u.buff.maxHp && `체력 +${u.buff.maxHp}`, u.buff.tenacity && `강인함 +${percent(u.buff.tenacity)}`, u.buff.abilityPower && `주문력 +${u.buff.abilityPower}`, u.buff.manaRegen && `기본 마나 회복 +${percent(u.buff.manaRegen)}`, u.buff.trueDamage && `챔피언(5초마다)·포탑에 고정 피해 ${u.buff.trueDamage}`, u.buff.attackDamage && `공격력 +${u.buff.attackDamage}`, u.buff.physicalVamp && `챔피언에게 준 물리 피해의 ${percent(u.buff.physicalVamp)} 회복`].filter(Boolean).join(', ')} (죽으면 사라짐)`,
  stasis: (u) => `${secs(u.duration)} 동안 굳어서 피해를 받지 않음 (움직이거나 행동할 수 없음)${u.once ? '. 한 번만 사용' : ''}`,
  cleanse: (u) => `기절·속박·둔화를 없앰 (밀려나는 중에는 못 씀)${u.haste ? `, ${u.duration}초 동안 이동속도 +${percent(u.haste)}` : ''}`,
  wraith: (u) => `${ranged(u.duration, secs)} 동안 이동속도 +${ranged(u.haste, percent)}, 유체화`,
  humility: (u) => `주변 적을 ${u.duration}초 동안 ${percent(u.slow)} 둔화`,
  bolt: (u) => `커서에 가까운 적 챔피언에게 ${num(u.base)} + 주문력 ${percent(u.apRatio)}의 마법 피해, ${u.duration}초 동안 ${percent(u.slow)} 둔화`,
  supersonic: (u) => `커서 쪽으로 ${u.dash} 돌진하고, 앞쪽 부채꼴에 ${u.base} + 주문력 ${percent(u.apRatio)}의 마법 피해`,
  crescent: (u) => `주변 적에게 공격력 ${ranged(u.ad, percent)}의 물리 피해${u.lifeSteal ? ' (흡혈 적용)' : ''}${u.slow ? `, ${u.duration}초 동안 ${percent(u.slow)} 둔화, 맞힌 챔피언마다 이동속도 +${percent(u.haste)}` : ''}`,
  titanic: (u) => `평타를 다시 칠 수 있게 되고, 다음 평타에 최대 체력 ${ranged(u.maxHp, percent)}의 추가 피해, 대상 뒤의 적에게는 ${ranged(u.behind, percent)}`,
  empower: (u) => `${u.duration}초 동안 스킬 마나 소모 두 배, 스킬 피해·회복·보호막 +${percent(u.value)}(추가 마나에 따라 더), 기본 스킬 재사용 대기시간이 ${percent(u.cooldownRate)} 빠르게 감소`,
};
const useLines = (use) => (use ? [`[사용: 1~6 키] ${USE_TEXT[use.kind](use)}${use.cooldown ? ` (${use.cooldown}초마다)` : ''}`] : []);
/** 설명이 없는 효과 이름 (검사용, client/scripts/check.js) */
export const missingText = (item) => [...Object.keys(item.effects ?? {}).filter((k) => !PASSIVE_TEXT[k] && !OLD_EFFECTS.includes(k)), ...(item.use && !USE_TEXT[item.use.kind] ? [item.use.kind] : [])];
const OLD_EFFECTS = ['onHit', 'spellblade', 'thirdHit', 'slowHit', 'rage', 'lightDark', 'hitSpeed', 'reap'];

// 상점 분류 [이름, 이 능력치 중 하나라도 있으면 보인다]
export const ITEM_FILTERS = [
  ['전체', null],
  ['공격력', ['attackDamage']],
  ['주문력', ['abilityPower']],
  ['공격속도', ['attackSpeed']],
  ['치명타', ['critChance', 'critDamage']],
  ['관통력', ['lethality', 'armorPen', 'magicPenFlat', 'magicPen']],
  ['흡혈', ['lifeSteal', 'omnivamp']],
  ['체력', ['maxHp', 'hpRegenBase']],
  ['방어력', ['armor']],
  ['마법 저항력', ['magicResist']],
  ['마나', ['maxMana', 'manaRegenBase']],
  ['스킬 가속', ['abilityHaste']],
  ['이동속도', ['moveSpeed', 'moveSpeedPercent']],
];

/** 검색어(이름, 띄어쓰기 무시)와 분류에 모두 맞는지 */
export function itemMatches(id, query, stats) {
  const item = getItem(id);
  const norm = (s) => s.replace(/\s/g, '').toLowerCase();
  return norm(item.name).includes(norm(query)) && (!stats || stats.some((s) => item.stats[s]));
}

function drawBadge(ctx, x, y, size, { ready, cooldown, count, used }, countOnTop = false) {
  if (used) {
    // 한 번 쓰고 끝난 아이템 (추적자의 팔목 보호대)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
    return;
  }
  if (cooldown) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
    ctx.fillStyle = '#fff';
    ctx.fillText(cooldown < 1 ? cooldown.toFixed(1) : String(Math.ceil(cooldown)), x + size / 2, y + size / 2 + 1);
    return;
  }
  if (ready) {
    ctx.strokeStyle = '#fff27a';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
  }
  if (count > 0) {
    const font = ctx.font;
    ctx.font = `bold ${Math.round(size * 0.36)}px sans-serif`;
    const w = ctx.measureText(String(count)).width + 4;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
    const top = countOnTop ? y + 1 : y + size - size * 0.4 - 1;
    ctx.fillRect(x + size - w - 1, top, w, size * 0.4);
    ctx.fillStyle = '#ffd84a';
    ctx.fillText(String(count), x + size - w / 2 - 1, top + size * 0.2 + 1);
    ctx.font = font;
  }
}

/**
 * 아이템 칸 그리기 (화면 고정 좌표). items가 없으면(미니언·포탑) 더 어두운 빈 칸
 * @param {{ size: number, gap: number, cols: number }} layout
 * @param {object} [player]  있으면 중첩·재사용 대기시간·발동 준비를 칸에 표시한다 (내 스킬 바)
 */
export function drawItemSlots(ctx, x, y, items, { size, gap, cols }, player = null) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(size * 0.42)}px sans-serif`;
  for (let i = 0; i < SHOP.slots; i++) {
    const sx = x + (i % cols) * (size + gap);
    const sy = y + Math.floor(i / cols) * (size + gap);
    const id = items?.[i];
    ctx.fillStyle = id ? itemColor(id) : items ? '#1f242e' : '#151922';
    ctx.fillRect(sx, sy, size, size);
    ctx.strokeStyle = id ? '#c8aa6e' : items ? '#454a55' : '#20242c';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, size - 1, size - 1);
    if (id) {
      ctx.fillStyle = '#fff';
      const usable = !!(player && getItem(id)?.use); // 위쪽에 키·개수를 쓰므로 이름은 조금 아래에
      ctx.fillText(itemShort(id), sx + size / 2, sy + size / 2 + (usable ? size * 0.2 : 1));
      const badge = player && itemBadge(player, id);
      if (badge) drawBadge(ctx, sx, sy, size, badge, usable);
      // 쓸 수 있는 아이템: 왼쪽 위에 누를 키
      if (usable) {
        const font = ctx.font;
        ctx.font = `bold ${Math.round(size * 0.32)}px sans-serif`;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
        ctx.fillRect(sx + 1, sy + 1, size * 0.32, size * 0.36);
        ctx.fillStyle = '#9fe0ff';
        ctx.fillText(String(i + 1), sx + 1 + size * 0.16, sy + 1 + size * 0.2);
        ctx.font = font;
      }
    }
  }
  ctx.restore();
}
