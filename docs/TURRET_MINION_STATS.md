# 포탑·미니언·골드·사망·귀환·승리 조건·시야 스탯 설명서

포탑 숫자는 `shared/turret.js`의 `TURRET`, 미니언 숫자는 `shared/minions.js`의 `MINIONS`·`MINION_COMBAT`·`MINION_WAVES`,
골드·경험치 숫자는 `shared/economy.js`의 `ECONOMY`, 사망·부활 숫자는 `shared/death.js`의 `DEATH`, 귀환·진영 회복 숫자는 `shared/recall.js`의 `RECALL`, 민병대 숫자는 `shared/homeguard.js`의 `HOMEGUARD`, 승리 조건 숫자는 `shared/match.js`의 `MATCH`, 시야 숫자는 `shared/vision.js`의 `VISION`에 있다.
이 문서만 보고 숫자를 조정할 수 있도록 각 항목의 뜻·단위·계산 방식을 정리한다.

- 거리 단위: 월드 좌표 1 = LoL 1유닛. 시간 단위: 초
- 숫자를 바꾼 뒤에는 루트에서 `npm run check`를 실행해 통과를 확인한다.
  검사 중 일부는 이 숫자를 기준으로 결과를 확인하므로, 값을 바꾸면 검사도 함께 고쳐야 할 수 있다 (개발 세션에 요청).
- 개발자 모드(F2)의 "미니언 · 게임 시간" 버튼(지금 웨이브, 시간 +1분/+5분)과 시간 배속(×2~×8)으로 결과를 빨리 볼 수 있다.

## 거리를 재는 세 가지 기준

같은 "거리"라도 항목마다 재는 기준이 다르다. 각 항목 설명에 기준을 적어 둔다.

| 기준 | 뜻 | 쓰는 곳 |
|---|---|---|
| 가장자리 ~ 가장자리 | 내 판정 원 끝에서 상대 판정 원 끝까지 | 미니언 평타 사거리, 선딜레이 취소 거리 |
| 중심 ~ 가장자리 | 내 중심에서 상대 판정 원 끝까지 | 포탑 사거리, 미니언 대상 탐색 |
| 중심 ~ 중심 | 두 중심 사이 | 포탑 어그로 전환 범위 |

예: 포탑 사거리 750은 "중심 ~ 가장자리"라서, 반경 65인 챔피언은 포탑 중심에서 815 안이면 공격받는다.

---

## 포탑 (`TURRET`)

### 크기와 위치

| 항목 | 뜻 | 현재 값 |
|---|---|---|
| `maxHp` | 최대 체력 | 1700 |
| `gameplayRadius` | 판정 반경. 챔피언·미니언이 포탑을 때릴 수 있는 거리 계산과 투사체 적중에 쓰인다 | 88 |
| `selectionRadius` | 클릭 선택 반경 | 120 |
| `obstacleRadius` | 지형 반경. 캐릭터·미니언이 지나갈 수 없는 원. 포탑이 부서져도 남는다 | 100 |
| `positions` | 진영별 위치 `{ u, v }` (아래 설명) | 파랑 `{ u: 6200, v: -150 }`, 빨강 `{ u: 9800, v: 150 }` |

**위치 `positions`**: 통로 기준 좌표로 적는다.
- `u`: 파랑 끝에서 라인 방향 거리 (0 ~ 16000). 두 포탑의 `u` 차이가 포탑 사이 거리
- `v`: 라인 가운데에서 가로 방향 거리. 음수는 화면 왼쪽 위, 양수는 오른쪽 아래
- 미니언은 라인 가운데(`v = 0`)로 걷는다. 포탑이 길을 막지 않으려면
  `|v|` > `obstacleRadius` + 미니언 `pathingRadius` (지금 100 + 32.9 = 132.9, 대포 기준)
- 두 진영이 공평하려면 맵 중앙(`u = 8000`) 기준 점대칭으로 둔다: 빨강 `u` = 16000 − 파랑 `u`, 빨강 `v` = −파랑 `v`

### 공격

| 항목 | 뜻 | 단위 | 현재 값 |
|---|---|---|---|
| `range` | 공격 사거리 (중심 ~ 대상 가장자리) | | 750 |
| `attackSpeed` | 초당 공격 횟수. 공격 타이머 = 1 ÷ 공격속도 | 회/초 | 1 / 1.2 (≈ 0.833) |
| `acquireTime` | 포착 지연. 새 대상을 잡고 선딜레이를 시작하기까지 | 초 | 0.25 |
| `windupTime` | 선딜레이 | 초 | 0.2 |
| `projectileSpeed` | 투사체 속도 | 유닛/초 | 1200 |
| `projectileRadius` | 투사체 반경 (적중 판정) | | 30 |
| `armorPen` | 방어력 관통. 챔피언의 방어력을 이 비율만큼 무시한다 (음수 방어력은 그대로) | 0~1 | 0.3 |
| `visionRange` | 시야 (값만 저장, 아직 쓰지 않음) | | 1350 |

**공격 흐름**: 대기 → 포착(`acquireTime`) → 선딜레이(`windupTime`) → 발사 → 쿨다운 → 선딜레이 …
- 공격 타이머(1 ÷ `attackSpeed`)는 선딜레이를 시작할 때 함께 시작한다. 선딜레이 0.2 + 쿨다운 1.0 = 1.2초
- 틱(1/30초) 단위로 끊기므로 시간이 딱 나누어떨어지지 않으면 1틱 늘어난다.
  예: 공격속도 0.83 → 1.205초 → 37틱(1.233초). 정확히 1.2초로 하려면 `1 / 1.2`로 적는다.
- 포착을 건너뛰는 때: 어그로 전환, 공격하던 대상을 잃고 바로 전 틱에도 사거리 안에 있던 적으로 바꿀 때

### 시간에 따라 바뀌는 값

| 항목 | 뜻 | 현재 값 |
|---|---|---|
| `attackDamage` | 공격력 = `base` + `perMinute` × 지난 분(정수), `max`에서 멈춤 | `{ base: 185, perMinute: 9, max: 293 }` → 12분에 293 |
| `resist` | 방어력·마법 저항력. `changeAt`초 전에는 `early`, 이후 `late` | `{ early: 60, late: 40, changeAt: 720 }` (12분) |

### 피해 규칙

| 항목 | 뜻 | 현재 값 |
|---|---|---|
| `ramp` | 챔피언 상대 피해 증가. 챔피언을 맞힐 때마다 `perHit`씩, 최대 `maxStacks`번. 마지막으로 챔피언을 맞힌 뒤 `resetTime`초가 지나면 초기화. 대상을 바꿔도 유지 | `{ perHit: 0.4, maxStacks: 3, resetTime: 3 }` → 100% / 140% / 180% / 220% |
| `reinforcedReduction` | 강화 방어. 사거리 안(중심 ~ 미니언 가장자리 `range`)에 적 미니언이 하나도 없으면 포탑이 받는 모든 피해를 이 비율만큼 줄인다 | 0.8 (80% 감소) |
| `aggroAllyRange` | 어그로 전환 범위 (중심 ~ 중심). 포탑 사거리 안의 적 챔피언이, 포탑에서 이 거리 안의 아군 챔피언에게 피해를 주면 그 적 챔피언으로 대상을 바꾼다 | 1400 |

**챔피언 상대 피해 계산**
```
피해 = 공격력 × (1 + perHit × 쌓인 횟수) × 100 / (100 + 챔피언 방어력 × (1 − armorPen))
```

**미니언 상대 피해**는 미니언 쪽 `turretDamage`(최대 체력 비율)로 정한다. 피해 증가(`ramp`)는 붙지 않는다.

**포탑 방패** (`plates`, 롤 2026 시즌 규칙)

| 항목 | 뜻 | 현재 값 |
|---|---|---|
| `breakAt` | 잃은 체력 비율이 각 값에 닿을 때마다 한 칸씩 깨진다. 값의 개수 = 칸 수. 마지막은 1(파괴) | `[0.1, 0.25, 0.45, 0.7, 1]` → 체력 1700이면 170 / 425 / 765 / 1190 / 1700을 잃을 때 |
| `gold` | 한 칸 골드 | 120 |
| `goldDecay` | `startAt`초부터 1분마다 `perMinute`씩 줄고 `min`에서 멈춘다 | `{ startAt: 660, perMinute: 10, min: 80 }` → 11:00 110, 12:00 100, 13:00 90, 14:00부터 80 |
| `goldRange` | 골드를 받는 거리 (포탑 중심 ~ 챔피언 중심) | 1200 |
| `hitWindow` | 이 시간 안에 포탑에 피해를 줬으면 멀리 있어도 골드를 받는다 (초) | 10 |
| `resist` / `resistTime` | 한 칸이 깨질 때마다 방어력·마법 저항력 증가 / 지속시간(초). 여러 칸이면 합쳐진다 | 30 / 20 |

- 경기 내내 유지된다. 미니언이 때려서 깨져도 조건에 맞는 챔피언이 골드를 받는다. 죽어 있거나 조건에 맞는 챔피언이 없으면 골드는 없다.
- 포탑 파괴 골드(`ECONOMY.turretReward`)는 마지막 칸 골드와 따로 받는다.

**챔피언이 포탑을 때릴 때**: 총 공격력 + 주문력 × 0.6, 치명타 없음.
추가 공격력 ≥ 주문력 × 0.6이면 물리 피해, 작으면 마법 피해. (이 0.6은 로직에 있다. 바꾸려면 개발 세션에 요청)

---

## 미니언 종류별 능력치 (`MINIONS`)

`melee`(근접), `caster`(원거리), `cannon`(대포) 세 종류가 같은 항목을 가진다.

### 업그레이드로 오르는 값: `hp`, `attackDamage`

`{ base, early, late, max }` 형식이다.

```
v(n) = base + early × min(n, 5) + late × max(0, n − 5)   (max를 넘지 않음)
```

- `n`: 업그레이드 횟수. 첫 웨이브(0:10, `firstWave`) = 1회, 이후 90초마다 +1 (`MINION_WAVES.upgradeInterval`)
- `early`: 1~5회의 업그레이드당 증가량, `late`: 6회부터의 업그레이드당 증가량 (`MINION_WAVES.lateFrom` = 6)
- 미니언은 **생성될 때의 업그레이드 횟수**로 값이 정해지고, 살아 있는 동안 바뀌지 않는다.

| 미니언 | `hp` | 1회 (0:10) | `attackDamage` | 1회 (0:10) |
|---|---|---|---|---|
| 근접 | `{ base: 430, early: 35, late: 35, max: 1550 }` | 465 | `{ base: 11, early: 0, late: 3, max: 80 }` | 11 |
| 원거리 | `{ base: 275, early: 9, late: 12, max: 600 }` | 284 | `{ base: 19.5, early: 1.5, late: 4.25, max: 125 }` | 21 |
| 대포 | `{ base: 750, early: 85, late: 85, max: 5850 }` | 835 | `{ base: 36, early: 1.5, late: 4, max: 126 }` | 37.5 |

### 고정 값

| 항목 | 뜻 | 단위 | 근접 | 원거리 | 대포 |
|---|---|---|---|---|---|
| `attackSpeed` | 초당 공격 횟수 | 회/초 | 1.25 | 0.667 | 1.0 |
| `windup` | 선딜레이 | 초 | 0.2 | 0.3 | 0.3 |
| `projectileSpeed` | 투사체 속도. `null`이면 근접: 선딜레이가 끝나는 순간 즉시 적중 | 유닛/초 | null | 650 | 1200 |
| `range` | 평타 사거리 (가장자리 ~ 가장자리) | | 70 | 550 | 300 |
| `armor` / `magicResist` | 방어력 / 마법 저항력 | | 0 / 0 | 0 / 0 | 0 / 0 |
| `gameplayRadius` | 판정 반경. 화면에 보이는 미니언 원 크기 | | 39 | 39 | 45 |
| `selectionRadius` | 클릭 선택 반경 | | 39 | 39 | 45 |
| `pathingRadius` | 이동 충돌 반경. `gameplayRadius`보다 작거나 같게 | | 27.87185 | 27.87185 | 32.87185 |
| `gold` | 막타 골드 `{ base, perUpgrade }`: 첫 웨이브 `base`, 이후 업그레이드마다 `perUpgrade`씩 증가 | | 20 | 14 | 50 (+1) |
| `xp` | 죽을 때 근처 상대 챔피언이 받는 경험치 | | 62 | 31 | 75 |
| `minionBonusDamage` | 미니언끼리 싸울 때 추가 피해: 대상 **현재** 체력 × 이 비율 | 0~1 | 0.02 | 0.035 | 0.05 |
| `turretDamage` | 포탑에게 맞을 때 피해: 자기 **최대** 체력 × 이 비율 | 0~1 | 0.45 | 0.7 | 0.14 |

- 근접 미니언 평타가 닿는 중심 사이 거리 = 39 + 70 + 39 = 148 (근접끼리), 39 + 70 + 65 = 174 (챔피언)
- `turretDamage` 0.45면 근접 미니언은 포탑 3방에 죽는다 (0.45 × 3 ≥ 1). 0.5 이상이면 2방

---

## 미니언 전투 규칙 (`MINION_COMBAT`)

| 항목 | 뜻 | 현재 값 |
|---|---|---|
| `damageVsChampion` | 미니언 → 챔피언 피해 배율 (공격력 × 이 값, 방어력 적용 전) | 0.6 |
| `damageVsStructure` | 미니언 → 포탑 피해 배율 | 0.6 |
| `cannonVsTurret` | 대포 미니언 → 포탑 피해 배율 (위 `damageVsStructure` 대신) | 0.84 |
| `cannonTurretAttackSpeed` | 대포 미니언이 포탑을 맞히면 공격속도 + 이 비율. 포탑이 아닌 대상을 맞히면 사라짐 | 0.3 (+30%) |
| `searchRange` | 대상 탐색 거리 (미니언 중심 ~ 대상 가장자리) | 500 |
| `helpRange` | "아군 챔피언을 공격하는 적 챔피언"(우선순위 1)은 이 거리까지 찾는다 | 1000 |
| `leashRange` | 대상이 이보다 멀어지면 놓고 라인으로 돌아간다 | 1000 |
| `attackingMemory` | 최근 이 시간 안에 피해를 줬으면 "공격 중"으로 본다 (우선순위 1~4 판단) | 2초 |
| `windupCancelLeeway` | 선딜레이 중 대상이 사거리 + 이 값보다 멀어지면 그 공격 취소 | 100 |
| `projectileRadius` | 미니언 투사체 반경 (적중 판정) | 10 |
| `blockAggroTime` | 길 막기: 적 챔피언이 앞을 막아 거의 못 나아가는 시간이 이만큼 이어지면 그 챔피언을 노린다 (아래 설명) | 0.2초 |
| `blockProgress` | 길 막기: 한 틱에 목표 쪽으로 다가간 거리가 이동량의 이 비율 미만이면 "거의 못 나아감"으로 본다 | 0.5 |

**미니언 상대 피해 계산** (미니언끼리)
```
피해 = 공격력 + 대상 현재 체력 × minionBonusDamage
```

**대상 우선순위** (위가 높음, 로직에 있음): 1) 아군 챔피언을 공격하는 적 챔피언 2) 아군 챔피언을 공격하는 적 미니언
3) 아군 미니언을 공격하는 적 미니언 4) 아군 미니언을 공격하는 적 포탑 5) 가장 가까운 적 미니언
6) 가장 가까운 적 챔피언 7) 가장 가까운 적 포탑.
1은 `helpRange`, 나머지는 `searchRange` 안에서 찾는다.

**길 막기** (로직에 있음): 미니언이 대상에게 가거나 라인을 걷는 중에, 적 챔피언이 목표 쪽 앞에 몸이 닿아 있어
거의 못 나아가는(`blockProgress` 미만) 시간이 `blockAggroTime` 이어지면 그 챔피언을 노린다. 단,
- 미니언의 공격 사거리 안에 공격할 수 있는 다른 대상이 있으면 노리지 않는다
- 그 챔피언이 자기 팀 포탑 사거리(포탑 중심 ~ 챔피언 가장자리) 안이면 이 이유로는 노리지 않는다
- 미니언은 막은 몸 둘레로 돌아 나가므로, 잠깐 스치거나 쉽게 돌아갈 수 있으면 노리지 않는다
  (시뮬레이션: 정면·틈 막기는 0.17초 만에 돌아 나감, 벽에 몰아 막으면 약 0.37초에 노림)

---

## 웨이브 일정 (`MINION_WAVES`)

| 항목 | 뜻 | 현재 값 |
|---|---|---|
| `firstWave` | 첫 웨이브 시각 (업그레이드도 이 시각부터 센다) | 10초 (0:10) |
| `spawnInterval` | 같은 진영 미니언이 한 마리씩 나오는 간격 | 0.5초 |
| `moveSpeed` | 미니언 기본 이동속도 | 325 |
| `speedRamp` | 이동속도 상승: 경기 시간 `at`초부터 기본 + `bonus`. 필드에 있는 모든 미니언에 그 순간 바로 적용 | 10:00 +25 / 15:00 +50 / 20:00 +75 / 25:00 +100 (최대 425) |
| `upgradeInterval` | 업그레이드 간격 | 90초 |
| `lateFrom` | 이 업그레이드부터 `late` 증가량을 쓴다 | 6 |
| `interval` | 웨이브 간격 (아래 설명) | `{ early: 30, mid: 25, late: 20, midFrom: 840, lateFrom: 1800 }` |
| `cannonEvery` | 대포 웨이브 빈도 (아래 설명) | 0분부터 3, 15분부터 2, 25분부터 1 |
| `baseCount` | 웨이브당 기본 수 | 근접 3, 원거리 3 |
| `firstWaveRules.ghostTime` | 첫 웨이브가 생성 후 유체화되는 시간 | 18초 |
| `firstWaveRules.championIgnoreRange` | 첫 웨이브가 적 웨이브를 만나기 전에 노리는 챔피언 거리 (중심 ~ 가장자리) | 200 |

**웨이브 간격 `interval`**
- `midFrom`(14:00) 전 웨이브: 다음 웨이브까지 `early`(30초)
- 그 이후: `mid`(25초). 단, 다음 웨이브가 `lateFrom`(30:00)을 넘으면 `late`(20초)
- 결과 (첫 웨이브 0:10): 0:10 → 0:40 … 13:40 → 14:10 → 14:35 … 29:35 → 30:00 → 30:20 …

**대포 웨이브 `cannonEvery`**: 마지막 대포 웨이브 이후 몇 번째 웨이브에 대포가 나오는지. 웨이브 시각에 맞는 줄의 `every`를 쓴다.
첫 대포는 3번째 웨이브(1:10).

**웨이브 구성** (로직에 있음): 근접 → (대포) → 원거리 순서로 나온다.
14분 이후 대포 웨이브는 근접 하나 감소, 30분 이후는 원거리 하나 감소.

---

## 골드·경험치 (`ECONOMY`)

| 항목 | 뜻 | 현재 값 |
|---|---|---|
| `startingGold` | 시작 골드 | 500 |
| `passiveGold` | 자동 골드: `startAt`초부터 `interval`초마다 `amount` (매 틱 조금씩 나눠서 들어온다) | `{ startAt: 65, amount: 20.4, interval: 10 }` → 1:05부터 초당 2.04 |
| `xpRange` | 경험치를 받는 거리 (죽은 미니언 중심 ~ 챔피언 중심) | 1400 |
| `turretReward` | 포탑 파괴 골드. 부순 팀(포탑과 다른 팀) 챔피언 모두에게 | 250 |
| `championKill.gold` | 챔피언 처치 골드 (처치한 챔피언에게) | 300 |
| `championKill.xp` | 챔피언 처치 경험치. **죽은** 챔피언의 레벨별 (첫 칸 = 1레벨) | 42, 114, 144, 174, 204, 234, 308, 392, 486, 590, 640, 690, 740, 790, 840, 890, 940, 990 |
| `championKill.assistWindow` | 미니언·포탑이 마지막 일격을 넣었을 때, 이 시간(초) 안에 피해를 준 적 챔피언이 처치를 인정받는다 | 10 |
| `maxLevel` | 최대 레벨 | 18 |
| `xpTable` | 각 레벨이 되는 데 필요한 **누적** 경험치. 첫 칸이 2레벨, 마지막 칸이 18레벨 | 280, 660, 1140, … 18360 |

**보상 규칙** (로직에 있음, `shared/economy.js`)
- 골드·CS: 미니언을 **막타 친 챔피언**만 받는다. 미니언·포탑이 막타를 치면 아무도 받지 않는다.
- 경험치: 적 미니언이 죽을 때 `xpRange` 안에 있는 상대 팀 챔피언이 받는다. 막타와 상관없다. 체력 0인 챔피언은 받지 않는다.
- 레벨은 누적 경험치로 정해진다. 레벨에 따른 스탯 성장과 스킬 포인트는 아직 없다.
- 포탑 파괴: 부순 팀 챔피언 모두가 `turretReward`를 받는다. 위치·막타와 상관없고, 미니언이 부숴도 준다.
- 챔피언 처치: 마지막 일격이 적 챔피언이면 그 챔피언이 처치. 미니언·포탑이면 `assistWindow` 안에 피해를 준
  적 챔피언 중 가장 마지막 챔피언이 처치. 없으면 아무도 받지 않는다. 피해가 0(무적)인 공격은 치지 않는다.
- 연속 처치 현상금·셧다운 골드, 처치한 쪽 레벨이 낮을 때의 추가 경험치는 아직 없다.
- 포탑 방패(플레이팅)는 아직 없다.

---

## 사망·부활 (`DEATH`)

| 항목 | 뜻 | 현재 값 |
|---|---|---|
| `respawnTime` | 레벨별 부활 대기 시간(초). 첫 칸이 1레벨, 마지막 칸이 18레벨 | 6, 6, 8, 8, 10, 12, 16, 21, 26, 32.5, 35, 37.5, 40, 42.5, 45, 47.5, 50, 52.5 |

**사망·부활 규칙** (로직에 있음, `shared/death.js`)
- 체력이 0이 되면 사망: 이동·평타·스킬·점멸 입력을 받지 않고, 대상 지정이 안 되고, 몸 충돌이 없다.
  진행 중인 시전·평타·이동 명령과 선입력, 효과(둔화 등)·표식·패시브 중첩을 지운다.
- 죽어 있는 동안에도 쿨타임과 자동 골드는 흐른다. 미니언 경험치는 받지 않는다. 이미 날아가던 내 스킬은 계속 날아간다.
- 부활: 대기 시간이 끝나면 진영 시작 지점에서 체력·마나를 가득 채워 나온다.
  허수아비는 놓여 있던 자리(처음엔 빨강 시작 지점, Ctrl+클릭으로 옮기면 옮긴 곳)에서 부활한다.
- 롤의 "15분 이후 부활 시간 추가 증가"는 아직 없다.

## 귀환·진영 회복 (`RECALL`)

| 항목 | 뜻 | 단위 | 지금 값 |
|---|---|---|---|
| `windupTime` | 준비 동작(선딜레이). B를 누르면 먼저 이만큼 멈춰 선다. 이 동안은 귀환 시간이 줄지 않는다 | 초 | 0.5 |
| `channelTime` | 귀환 시간. 준비 동작이 끝난 뒤 이만큼 서 있으면 우리 진영 시작 지점으로 순간이동 (B부터 도착까지 `windupTime + channelTime`) | 초 | 8 (롤과 같음) |
| `fountainRadius` | 진영 회복 범위. 시작 지점 중심 ~ 챔피언 중심 거리가 이 안이면 회복 (바닥에 점선 원으로 표시) | 거리 | 600 |
| `fountainHeal` | 진영 안에서 초당 최대 체력의 몇 배를 회복 | 비율/초 | 0.084 (8.4%, 약 12초면 가득) |
| `fountainMana` | 진영 안에서 초당 최대 마나의 몇 배를 회복 | 비율/초 | 0.084 |

- 귀환 게이지(몸 아래): 준비 동작 동안 끝까지 차오르고, 그 뒤 귀환 시간을 세며 줄어든다 (롤과 같음).
- 준비 동작 중에는 이동·평타·어택땅·스킬·점멸·정지(S)를 쓸 수 없다 (무시되고 저장되지 않음, 귀환은 계속). 스킬 찍기(Alt+Q 등)는 된다. 피해를 받거나 죽으면 준비 동작 중에도 끊긴다.
- 아래 "끊기는 경우"는 준비 동작이 끝난 뒤(귀환 시간 동안)의 규칙이다.
- 귀환을 시작할 수 없는 때: 죽어 있을 때, 스킬 시전 중일 때. 귀환 중에 B를 다시 눌러도 처음부터 다시 시작하지 않는다.
- 귀환이 끊기는 경우: 이동·평타·어택땅·정지(S) 명령, 실제로 시전된 스킬, 사용된 점멸, 피해를 받음(챔피언·미니언·포탑 모두. 보호막이 전부 막으면 안 끊김), 기절·속박·밀어내기, 죽음.
  쿨타임·마나 부족으로 막힌 스킬과 스킬 찍기(Alt+Q 등)는 끊지 않는다.
- 진영 회복은 우리 팀 진영에서만, 살아 있을 때만, 전투 중이어도 된다. 자연 회복(`hpRegen`·`manaRegen`)과 따로 더해진다.
- 연습용 허수아비는 진영에서 회복하지 않는다 (빨강 시작 지점에 서 있어서 피해 시험이 어려워지므로).

## 민병대 (`HOMEGUARD`)

우리 진영에서 라인으로 나갈 때 이동속도가 크게 빨라지는 효과 (롤 26.1 패치 규칙).

| 항목 | 뜻 | 단위 | 지금 값 |
|---|---|---|---|
| `early.start` / `early.end` | 14분 전 이동속도 증가: 진영 안에서 / 다 줄어든 뒤 | 비율 | 0.8 / 0.4 |
| `late.start` / `late.end` | `lateAt`부터 이동속도 증가: 진영 안에서 / 다 줄어든 뒤 | 비율 | 1.5 / 0.65 |
| `lateAt` | `late` 값과 미니언 기준 끝 지점을 쓰기 시작하는 경기 시간 | 초 | 840 (14분) |
| `decayTime` | 진영을 나온 뒤 `start`에서 `end`까지 줄어드는 시간 | 초 | 4 |
| `turretGap` | 끝 지점: 우리 포탑보다 이만큼 뒤 | 거리 | 500 |
| `minionGap` | 끝 지점: 가장 앞선 아군 미니언보다 이만큼 뒤 (`lateAt` 이후 또는 포탑이 하나라도 부서진 뒤) | 거리 | 2000 |

- 받는 때: 우리 진영 회복 범위(`fountainRadius`) 안에 있는 동안 항상 (경기 시작·귀환·부활·걸어서 돌아온 경우).
- 줄어든 뒤에도 `end`만큼 계속 유지되고, 끝 지점 도착 / 피해를 주거나 받음(챔피언·미니언·포탑 모두) / 죽음에서 사라진다. 다시 받으려면 진영에 들어가야 한다.
- 미니언 기준 끝 지점이 우리 포탑 기준보다 뒤면(미니언이 없거나 밀렸을 때) 포탑 기준을 쓴다.
- 이동속도 상한 보정(415·490 초과분 감소)이 그대로 적용된다. 예: 325 → +80% 585 → 실제 522.5, +40% 455 → 실제 447
- 연습용 허수아비는 받지 않는다. 롤의 "정글에 들어가면 사라짐"은 정글이 없어서 뺐다.

## 승리 조건 (`MATCH`)

| 항목 | 뜻 | 단위 | 지금 값 |
|---|---|---|---|
| `csTarget` | 롤 1대1: 미니언 막타(CS)를 이만큼 먼저 하면 승리. 화면 오른쪽 위에 양쪽 CS와 이 값 표시 | 개 | 100 |

- 승리 조건 종류: 롤 1대1(`classic`) = 퍼스트 블러드 / CS `csTarget` / 상대 포탑 파괴 중 하나를 먼저. 자유 대전(`free`) = 승리 조건 없음
- 퍼스트 블러드: 상대가 처음 죽으면 승리 (포탑·미니언에게 죽어도 인정). 포탑 파괴: 미니언이 부숴도 인정
- 같은 틱에 두 팀이 함께 달성하면 무승부. 경기가 끝나면 게임이 멈춘다
- 킬/데스는 모든 조건에서 센다 (상대가 죽으면 킬 +1, 처치자가 미니언·포탑이어도)

## 시야 (`VISION`, 전장의 안개)

| 항목 | 뜻 | 단위 | 지금 값 |
|---|---|---|---|
| `champion` | 살아 있는 챔피언이 보는 거리 (중심 ~ 상대 중심) | 거리 | 1200 |
| `minion` | 미니언이 보는 거리 | 거리 | 1100 |

- 포탑의 시야는 `TURRET.visionRange` (1350). 부서지면 시야를 주지 않는다. 죽은 챔피언도 시야를 주지 않는다
- 상대 유닛은 중심이 우리 팀 시야 원 안이거나, 시야가 밝혀진 동안(레인저 E 등 `revealed`) 보인다. 포탑은 항상 보인다
- 서버는 플레이어마다 보이는 것만 보낸다. 안 보이는 상대 챔피언은 점수판용 공개 값(이름·챔피언·레벨·킬/데스·CS·죽음·부활 시간)만 보내고, 상대 골드는 보내지 않는다
- 경기가 끝나면 안개 없이 모두 보낸다 (결과 화면 통계)

## 아이템 (`shared/items.js`의 `ITEMS`, `SHOP`)

가격·능력치·조합식의 처음 값은 롤 16.24.1 데이터와 같다. 번호(예: `1036`)와 이름, `tier`는 바꾸지 않는다.

| 항목 | 뜻 | 단위 |
|---|---|---|
| `cost` | 총 가격. 조합 비용 = `cost` − 재료 `cost`의 합 (0 이상이어야 한다) | 골드 |
| `from` | 재료 아이템 번호 목록. 갖고 있으면 그 값만큼 싸진다 | |
| `sellRatio` | 판매 비율 (없으면 `SHOP.sellRatio`) | 0~1 |
| `boots` | 장화 (하나만 가질 수 있다) | |
| `groups` | 함께 가질 수 없는 묶음: `spellblade` 주문 검, `fatality` 방어구 관통, `blight` 마법 관통, `lifeline` 생명선, `annul` 주문 보호막, `immolate` 불사르기, `hydra` 히드라, `stasis` 경직, `quicksilver` 수은, `glory` 영광, `manaflow` 마나순환, `eternity` 억겁. 같은 묶음은 하나만 살 수 있다 | |
| `effects` | 고유 효과 (아래 표) | |
| `takedown` | 상대 챔피언을 처치할 때마다 오르는 능력치: `stat` 이름, `perStack` 한 번에 오르는 값, `maxStacks` 최대 횟수 | |
| `SHOP.slots` | 아이템 칸 수 | 개 |
| `SHOP.sellRatio` | 기본 판매 비율 | 0~1 |

능력치 `stats`:

| 항목 | 뜻 | 단위 |
|---|---|---|
| `attackDamage`, `abilityPower` | 추가 공격력, 주문력 | |
| `attackSpeed` | 추가 공격속도 | 비율 (0.1 = +10%) |
| `critChance`, `critDamage` | 치명타 확률, 치명타 피해 배율에 더하는 값 | 비율 |
| `maxHp`, `armor`, `magicResist` | 최대 체력, 방어력, 마법 저항력 | |
| `hpRegenBase` | 지금 레벨의 기본 체력 회복을 이만큼 더 | 비율 (1 = +100%) |
| `abilityHaste` | 스킬 가속 | |
| `lifeSteal`, `tenacity` | 흡혈, 강인함 | 비율 |
| `omnivamp` | 모든 피해 흡혈: 평타·스킬 피해의 비율만큼 회복 (포탑 제외, 광역 스킬로 미니언을 맞히면 33%) | 비율 |
| `maxMana` | 최대 마나 | |
| `manaRegenBase` | 지금 레벨의 기본 마나 회복을 이만큼 더 | 비율 (1 = +100%) |
| `lethality`, `armorPen` | 물리 관통력(고정), 방어구 관통력(비율) | , 비율 |
| `magicPenFlat`, `magicPen` | 마법 관통력 (고정), (비율) | , 비율 |
| `slowResist` | 받는 둔화 효과 감소 | 비율 |
| `summonerHaste` | 소환사 주문 가속: 쿨타임 × 100 / (100 + 값) | |
| `attackReduction` | 받는 챔피언·미니언 평타 피해 감소 (포탑 제외) | 비율 |
| `moveSpeed`, `moveSpeedPercent` | 이동속도 고정 값, 비율 | 유닛/초, 비율 |

고유 효과 `effects` (로직 `shared/itemEffects.js`). 평타와, 챔피언의 `onHitSkills` 스킬이 맞을 때 발동한다. `{ melee, ranged }`는 근접·원거리 챔피언 값, `[처음, 끝]`은 레벨에 따라 오르는 값, 시간은 초.

| 종류 | 항목 |
|---|---|
| `onHit` 적중 시 피해 | `damageType`, `base` 고정, `apRatio` 주문력 계수, `currentHp` 대상 현재 체력 비율, `minionMax` 미니언 최대 피해 |
| `spellblade` 주문 검 | `baseAd` 기본 공격력 계수, `apRatio`, `critFlat` 치명타 확률 1당 피해, `cooldown`, `duration` 준비 유지 시간, `attackSpeed` 준비 중 공격속도, `frost` 서리 영역(`radius`, `slow`, `duration`), `mana`·`heal` 회복 계수, `extraOnHit` 적중 시 효과 추가 횟수 |
| `thirdHit` N번째 적중 | `hits`, `window` 중첩 유지 시간, `melee`·`ranged` 피해, `levels` 오르기 시작하고 끝나는 레벨, `missingHp` 잃은 체력에 따른 최대 증가 비율 |
| `slowHit` 챔피언을 N번 맞히면 둔화 | `hits`, `window`, `slow`, `duration`, `cooldown` |
| `rage` 공격속도 중첩 | `attackSpeed` 중첩당, `maxStacks`, `duration`, `everyHit` 최대 중첩일 때 몇 번째마다 적중 시 효과를 한 번 더 |
| `lightDark` 저항 ↔ 관통력 | `resist` 중첩당 저항, `pen` 중첩당 관통력, `maxStacks`, `duration` |
| `hitSpeed` 적중 뒤 이동속도 | `moveSpeed`, `duration` |
| `reap` 수확의 낫 | `heal` 적중 시 회복, `gold` 미니언당 골드, `maxKills`, `bonusGold` |

포탑에는 주문 검, 고정·계수 피해, 구인수 중첩만 적용된다.

평타 강화 (4-3b). 거리는 게임 단위:

| 종류 | 항목 |
|---|---|
| `firstHit` 챔피언을 처음 맞히면 | `damage`, `cooldown`, `perAttack` 평타마다 줄어드는 대기시간 |
| `bolts` 추가 탄환 | `count`, `adRatio` 공격력 계수 |
| `energized` 충전 | `magic` 피해, `minion` 미니언 피해, `chain` 번개 대상 수, `radius` 튕기는 거리, `extraCharge` 평타당 추가 충전, `range`·`maxRange` 사거리 증가, `haste`·`hasteTime`, `currentHp`·`cap`(챔피언 외 최대), `lethality`·`lethalityTime`, `bySkill` |
| `practice`, `flurry` 윤 탈 | 평타마다 중첩 / `attackSpeed`, `duration`, `cooldown`, `perAttack`, `perCrit` |
| `transcend` | 평타마다 줄어드는 기본 스킬 쿨타임 비율 |
| `ultHaste`, `basicHaste` | 궁극기·기본 스킬에만 붙는 스킬 가속 |
| `barrage` 악마사냥꾼 | `attacks` 횟수, `attackSpeed`, `critRatio`, `trueRatio`, `duration`, `cooldown` |
| `skipper`, `boardingParty` 선체파괴자 | `hits`, `window`, 챔피언·포탑별 `baseAd`·`maxHp` 계수 / `radius`, `resist` |
| `colossal` 강철심장 | `radius`, `charge` 충전 시간, `base`, `maxHp`, `growth` 체력으로 바뀌는 비율, `cooldown`, `sizePer1000`, `maxSize` |
| `momentum` 망자의 갑옷 | `moveSpeed` 최대, `distance` 다 쌓이는 거리, `base`, `baseAd` |
| `lightshield` 갈라진 하늘 | `cooldown` 대상마다, `critRatio`, `baseAd`, `missingHp`, `shieldTime` |
| `magnify`, `arcaneAim` C44 | `max`, `atRange` / `range`, `duration` |

`stacking`: 쌓이는 능력치. `max` 최대 중첩, `per` 중첩 하나의 능력치, `key` 중첩을 함께 쓰는 이름. `rangedOnly`: 원거리 챔피언만 살 수 있다.

스킬 피해와 디버프 (4-4). 아이템 피해는 다른 아이템의 추가 피해를 일으키지 않는다. 치유 감소 비율은 `itemDamage.js`의 `WOUNDS`:

| 종류 | 항목 |
|---|---|
| `wounds` | 치유 감소를 거는 피해 종류 |
| `burn` 화상 | 초당 `base`, `apRatio`, `maxHp`(대상), `duration`, `apPerChampion` |
| `madness`, `voidInfusion` | `perSecond` 매초 피해 증가, `maxStacks`, `omnivamp` / 추가 체력 → 주문력 비율 |
| `carve`·`fervor`, `vileDecay` | `perStack` 저항 감소, `maxStacks`, `duration` / `moveSpeed`, `duration` |
| `magicAmp`, `cinderbloom`, `giantSlayer` | `radius`, `value` / `below` 체력 비율, `value` / `max`, `atBonusHp` |
| `hatefog` 악의 | `duration`, 초당 `base`, `apRatio`, `magicResist`, `minRadius`, `radiusPerDamage`, `maxRadius` |
| `echo` 루덴 | `base`, `apRatio`, `count`, `extraRatio`, `radius`, `cooldown` |
| `stormsurge` | `ratio`, `window`, `delay`, `base`, `apRatio`, `radius`, `cooldown` |
| `execute`, `focusedWill`, `skillSlow` | `below`, `gold` / `perStack`, `maxStacks`, `duration` / `slow`, `duration`, `below` |
| `hypershot`, `shapedCharge`, `sabotage` | `range`, `duration` / `base`, `lethality` 계수, `cooldown` / `base`, `lethality`, `duration`, `keep` |
| `shieldReaver`, `spelldance`, `apMult`, `enlighten`, `thorns` | `value`, `duration` / `moveSpeed`, `duration` / 비율 / `maxMana`, `duration` / `base`, `bonusArmor` |

방어 (4-5):

| 종류 | 항목 |
|---|---|
| `lifeline` 생명선 | `below` 체력 비율, `magicOnly`, `shield`·`levels`, `bonusAd`, `bonusHp`, `mana` 보호막 계수, `duration`, `decay` 서서히 줄어듦, `omnivamp`, `cooldown`, `size`·`sizeTime`, `regrow`(원형질 안전벨트) |
| `annul` 주문 보호막 | 재사용 대기시간 |
| `rebirth` 수호 천사 | `duration`, `baseHp` 기본 체력 비율, `cooldown` |
| `immolate`, `desolate` | 초당 `base`, `bonusHp`, `radius`, `minion` 미니언 추가 비율 / 폭발 `base`, `bonusHp`, `radius` |
| `rockSolid`, `critReduction` | `flat`, `maxRatio` / 비율 |
| `ignorePain`, `defy` 죽음의 무도 | `ratio`, `duration` / `bonusAd`, `duration` |
| `vitality`, `magebane`, `anguish`, `wintersCaress` | 비율 / `after`, `maxHp` / `interval`, `bonusHp`, `healRatio`, `radius` / `radius`, `value`, `duration` |
| `steadfast`, `resilience`, `eclipse` | `maxStacks`, `duration`, `magicResist`, `moveSpeed` / `after`, `value` / `window`, `maxHp`, `shield`, `bonusAd`, `duration`, `cooldown` |
| `itemHp`, `warmogHeart` | 아이템 체력 비율 / `bonusHp` 필요 추가 체력, `perSecond`, `after`, `afterOther` |
| `baseAd`, `ghosted`, `ichorShield` | 기본 공격력 비율 / 유체화 / `max`, `duration` |
| `helpingHand`, `enduringFocus` 도란 | 미니언 평타 추가 피해 / `per5`, `afterHit`, `duration`, `fullBelow` |

직접 쓰는 아이템 (4-6). `use`: `kind` 종류, `cooldown` 재사용 대기시간, `once` 한 번만, `consume` 쓰면 사라짐, `refill` 진영에서 채워지는 횟수. `stackable`: 한 칸에 두는 최대 개수, `minLevel`: 살 수 있는 레벨

| `kind` | 항목 |
|---|---|
| `potion`, `elixir` | `heal`, `duration` / `duration`, `buff` 오르는 능력치 |
| `stasis`, `cleanse` | `duration` / `haste`, `duration` |
| `wraith`, `humility` | `haste`, `duration` / `slow`, `duration`, `radius` |
| `bolt`, `supersonic` | `range`, `base`, `apRatio`, `slow`, `duration` / `dash` 돌진 거리, `base`, `apRatio`, `range`·`angle` 부채꼴 |
| `crescent`, `titanic` | `ad`, `radius`, `lifeSteal`, `slow`, `haste`, `duration` / `maxHp`, `behind`, `duration` |
| `empower` 실체화 장비 | `duration`, `value`, `perBonusMana`, `manaCost` 추가 마나 소모 비율, `cooldownRate` |

함께 쓰는 고유 효과: `cleave` 쪼개기(`ad` 또는 `maxHp`, `radius`, `behind`, `lifeSteal`), `haunt` 전투 밖 이동속도.

마나·성장·처치 (4-7). `hidden`: 상점에 없고 변신으로만 얻는다:

| 종류 | 항목 |
|---|---|
| `glory` 영광 | `kill` 처치당 중첩, `loss` 죽을 때 잃는 중첩, `speedAt`, `moveSpeed` |
| `manaflow` 마나순환 | `mana` 적중당 마나, `charges`, `recharge`, `onAttack` 평타 포함, `into` 360이 되면 변할 아이템 |
| `awe`, `skillShock`, `everlasting` | `stat`, `bonusMana`·`mana` 비율 / `mana` / `base`, `mana`, `duration`, `cooldown` |
| `eternity`, `timeless` | `damageToMana`, `manaToHeal`, `maxHeal` / `interval` |
| `flux`, `eminence`, `cryptbloom` | `base`, `perLethality` / `base`, `perKill`, `duration` / `base`, `apRatio`, `radius`, `cooldown` |
| `nightstalker`, `tyranny` | `unseen`, `keep`, `base`, `lethality` / `bonusHp`, `missingHp`, `fullBelow` |
| `famine`, `feast` | `base`, `bonusAd` / `omnivamp`, `duration` |
| `overdrive`, `command` | `attackSpeed`, `moveSpeed`, `duration`, `cooldown` / `haste`, `value`, `duration` |
| `drain` 도란의 반지 | `perSecond`, `combat` 전투 중 초당, `duration`, `healRatio` |

관통력 계산: 저항 × (1 − 비율 관통) − 고정 관통. 0 아래로는 내려가지 않는다.
`armorPen`, `magicPen`, `slowResist`, `tenacity`는 여러 개면 곱으로 쌓인다 (13%와 40% → 47.8%).

사고팔 수 있는 범위는 진영 회복 범위 `RECALL.fountainRadius`와 같다.
