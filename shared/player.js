// 플레이어 데이터 생성. 능력치는 챔피언 데이터에서 가져온다.
import { getChampion, DEFAULT_CHAMPION } from './champions/index.js';
import { createSkillStates } from './skills.js';
import { createSummonerStates } from './summoners.js';
import { ECONOMY } from './economy.js';
import { emptyItems } from './items.js';

/**
 * @param {object} opts
 * @param {string} opts.id
 * @param {string} opts.name   닉네임
 * @param {'blue'|'red'} opts.team
 * @param {number} opts.x
 * @param {number} opts.y
 * @param {string} [opts.championId]
 * @param {boolean} [opts.isDummy]  연습용 허수아비 여부
 * @param {number} [opts.skillLevel]  시작 스킬 레벨 (기본 0: 스킬 포인트로 찍는다. 검사에서는 1로 시작하기도 한다)
 */
export function createPlayer({ id, name, team, x, y, championId = DEFAULT_CHAMPION, isDummy = false, skillLevel = 0 }) {
  const champ = getChampion(championId);
  const items = emptyItems();
  return {
    id,
    name,
    team,
    championId,
    x,
    y,
    gameplayRadius: champ.gameplayRadius,
    pathingRadius: champ.pathingRadius,
    selectionRadius: champ.selectionRadius,
    baseMoveSpeed: champ.moveSpeed, // 기본 이동속도 (B)
    moveSpeed: champ.moveSpeed, // 최종 이동속도. 매 틱 효과를 반영해 다시 계산한다
    slowResist: 0, // 둔화 저항 (R, 0~1)
    tenacity: 0, // 강인함 (0~1): 기절·속박 시간 감소 (cc.js)
    cc: [], // 걸린 군중 제어 [{ kind, remaining, total, … }] (cc.js)
    effects: [], // 지속 효과 목록 (effects.js)
    hp: champ.maxHp,
    maxHp: champ.maxHp,
    shields: [], // 보호막 [{ amount, remaining, total }] (combat.js)
    lifeSteal: 0, // 흡혈 (0~1): 평타 피해의 비율만큼 회복 (combat.js)
    omnivamp: 0, // 모든 피해 흡혈 (0~1): 평타·스킬 피해의 비율만큼 회복 (combat.js)
    lethality: 0, // 물리 관통력: 상대 방어력을 고정 값만큼 무시 (damage.js)
    armorPen: 0, // 방어구 관통력 (0~1): 상대 방어력을 비율만큼 무시
    magicPenFlat: 0, // 마법 관통력 (고정)
    magicPen: 0, // 마법 관통력 (0~1)
    attackReduction: 0, // 받는 평타 피해 감소 (0~1, 포탑 제외)
    mana: champ.maxMana,
    maxMana: champ.maxMana,
    armor: champ.armor, // 방어력
    magicResist: champ.magicResist ?? 0, // 마법 저항력
    critChance: champ.critChance, // 기본 치명타 확률 (0~1)
    critDamage: champ.critDamage, // 치명타 피해 배율
    hpRegen: champ.hpRegen ?? 0, // 체력 자연 회복 (5초당, regen.js)
    manaRegen: champ.manaRegen ?? 0, // 마나 자연 회복 (5초당)
    // 이동 목표 지점. null이면 정지.
    target: null,
    // 평타 상태
    attackState: 'idle', // 'idle' | 'chase' | 'windup' | 'cooldown'
    attackTargetId: null, // 평타 명령 대상 ID (추적·반복 공격)
    attackMoveTarget: null, // 어택땅 목적지 {x, y}. 이동하면서 사거리 안의 적을 찾는다
    attackMoveWalking: false, // 어택땅 목적지로 걸어가는 중인지 (멈추면 도착으로 본다)
    attackWindupTargetId: null, // 지금 선딜레이 중인 평타의 대상 ID
    abilityPower: 0, // 주문력 (AP)
    abilityHaste: 0, // 스킬 가속: 스킬 쿨타임 × 100 / (100 + 스킬 가속) (skills.js skillCooldown). 아이템 등으로 오를 예정
    summonerHaste: 0, // 소환사 주문 가속 (summoners.js)
    baseAttackDamage: champ.attack.damage, // 기본 공격력 (챔피언 값). 추가 공격력 = attackDamage − baseAttackDamage
    attackDamage: champ.attack.damage, // 총 공격력(AD). 챔피언 값으로 시작 (아이템 등으로 바뀔 수 있음)
    baseAttackSpeed: champ.attack.attackSpeed, // 기본 공격속도 (b). 챔피언 값으로 시작
    bonusAttackSpeed: 0, // 추가 공격속도 (효과와 별개의 고정 보너스, 예: +0.5 = +50%. 아이템용)
    attackSpeed: champ.attack.attackSpeed, // 총 공격속도. 매 틱 효과를 반영해 다시 계산한다
    attackTimer: 0, // 공격 타이머 남은 시간(초). 0이면 새 평타 가능
    attackTimerTotal: 0, // 이번 공격 타이머 전체 길이 T (표시용)
    attackWindup: null, // 선딜레이 남은 시간(초). null이면 선딜레이 중 아님
    attackWindupTotal: 0, // 이번 선딜레이 전체 길이 W (표시용)
    attackWindupKeepRange: false, // true면 이번 선딜레이는 대상이 멀어져도 취소되지 않음 (선딜레이 중 점멸)
    commandLockTicks: 0, // 남은 명령 잠금 틱 수. 0보다 크면 새 명령을 선입력으로 저장한다 (발사 직후 1틱)
    queuedCommand: null, // 행동 불가 중 선입력 슬롯 (commands.js). 명령 하나, 마지막 입력이 이긴다
    queuedCasts: {}, // 쿨타임 선입력 (commands.js). 스킬별 { Q: { x, y } }, 이동·평타로는 지워지지 않음
    targetable: true, // false면 평타·스킬의 대상이 될 수 없다
    invulnerable: false, // true면 피해를 받지 않는다 (무적)
    noCooldown: false, // [개발자 모드] true면 스킬 쿨타임이 돌지 않는다
    skills: createSkillStates(champ, skillLevel), // 스킬 상태 { Q: { level, cooldown } }
    skillPoints: 1, // 남은 스킬 포인트 (1레벨에 1개, 레벨업마다 1개, leveling.js)
    growthAttackSpeed: 0, // 레벨업으로 쌓인 추가 공격속도 (leveling.js)
    summoners: createSummonerStates(), // 소환사 주문 { D: { spell, cooldown }, F: { spell: 'flash', cooldown } } (summoners.js)
    recall: null, // 귀환 중이면 { remaining, total } (recall.js)
    homeguard: null, // 민병대 { elapsed, bonus } (homeguard.js). 진영을 나갈 때 이동속도 증가
    casting: null, // 시전 중인 스킬 { skill, dirX, dirY, remaining }
    unitType: 'champion', // 유닛 종류 (나중에 'minion', 'monster' 등)
    marks: [], // 이 캐릭터에 붙은 표식 [{ ownerId, skill, remaining }] (marks.js)
    revealed: 0, // 시야가 밝혀진 남은 시간 (초). 시야 기능이 생기면 사용
    passive: { stacks: 0, remaining: 0 }, // 패시브 중첩과 남은 시간 (passive.js)
    infiniteMana: false, // true면 마나가 줄지 않는다
    dead: false, // 사망 중이면 true (death.js). 행동·대상 지정·몸 충돌 없음
    respawnTimer: 0, // 부활까지 남은 시간 (초)
    lastChampionHit: null, // 마지막으로 나에게 피해를 준 적 챔피언 { id, time } (처치 인정용)
    gold: ECONOMY.startingGold, // 골드 (economy.js). 소수점까지 쌓이고 화면에는 정수로
    cs: 0, // 미니언 막타 수
    items, // 아이템 6칸 [번호, …], 빈 칸은 0 (items.js). 능력치는 위 값들에 더해져 있다
    itemStacks: {}, // 아이템 처치 중첩 { 번호: 중첩 } (items.js)
    itemCharges: {}, // 물약 개수·남은 횟수 (items.js)
    buffs: {}, // 아이템 버프·디버프 (buffs.js)
    timers: {}, // 아이템 재사용 대기시간 (buffs.js)
    burns: null, // 지속 피해 (itemDamage.js)
    derived: {}, // 다른 능력치에서 계산되어 더해진 능력치 (itemPassive.js)
    energy: 0, // 충전 (0~100, 스태틱의 단검 등)
    momentum: 0, // 이동으로 쌓인 이동속도 (망자의 갑옷)
    stasis: null, // 경직 { remaining, total, revive? } (itemPassive.js)
    bonusRange: 0, // 아이템으로 늘어난 평타 사거리
    itemGhosted: false, // 아이템으로 유체화
    spellShield: false, // 주문 보호막이 있는지 (화면용)
    itemState: {}, // 아이템 고유 효과 상태 (itemEffects.js)
    seenItems: items, // 상대가 마지막으로 본 내 아이템 (vision.js, 점수판)
    shopUndo: [], // 되돌릴 수 있는 구매·판매 기록 (items.js)
    itemMoveSpeed: 0, // 아이템 이동속도 (movement.js)
    itemMoveSpeedPercent: 0, // 아이템 이동속도 비율
    hpRegenBase: 0, // 아이템: 기본 체력 회복 증가 비율 (1 = +100%, regen.js)
    manaRegenBase: 0, // 아이템: 기본 마나 회복 증가 비율
    kills: 0, // 상대가 죽은 횟수 (포탑·미니언에게 죽어도 센다, match.js)
    deaths: 0, // 내가 죽은 횟수
    damageDealt: 0, // 상대 챔피언에게 실제로 준 피해 (결과 화면 통계, match.js)
    damageTaken: 0, // 실제로 받은 피해 (챔피언·포탑·미니언 모두)
    xp: 0, // 누적 경험치
    level: 1, // 레벨 (누적 경험치로 정해진다. 레벨별 스탯 성장은 아직 없음)
    dummyMode: 'idle', // [허수아비] 'idle' | 'patrol' | 'attack' (dummyAI.js)
    patrolAnchor: isDummy ? { x, y } : null, // [허수아비] 왔다 갔다 기준 위치
    // 유체화: true면 다른 캐릭터와의 이동 충돌을 무시한다
    ghosted: false,
    avoidSide: 0, // 막혔을 때 돌아가는 쪽 (+1 왼쪽, -1 오른쪽, 0 없음) (movement.js)
    avoidTicks: 0, // 막힘이 풀린 뒤 돌아가는 쪽을 유지할 남은 틱
    isDummy,
  };
}
