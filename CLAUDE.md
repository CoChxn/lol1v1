# LoL 1v1 팬게임

리그오브레전드 스타일의 탑뷰 온라인 1대1 대전 웹게임. 친구와 인터넷으로 대전하는 것이 목표.
진행 계획과 현재 진행 상황은 `docs/ROADMAP.md`를 참고할 것.

## 기술 스택
- 클라이언트: Vite + 바닐라 JavaScript + HTML5 Canvas (Phase 6에서 렌더러 교체 검토)
- 서버: Node.js + Express + Socket.io
- 패키지 관리: npm workspaces (client / server / shared)
- 언어: JavaScript (ES Modules)

## 폴더 구조
```
lol-1v1/
├── client/        # 화면 렌더링, 입력 수집, 서버 통신 (src/main.js는 부품 연결만, 동작은 src/app/)
├── server/        # 매치룸 관리, 게임 루프 실행, 상태 브로드캐스트
├── shared/        # 게임 로직(순수 함수), 상수, 챔피언 데이터
├── docs/ROADMAP.md
├── docs/CHAMPION_STATS.md   # 챔피언 스탯 항목 설명
├── docs/TURRET_MINION_STATS.md  # 포탑·미니언·골드·사망·귀환·승리 조건·시야 스탯 항목 설명
├── docs/SKILL_DESIGN.md     # 스킬 설계 기준 (조준·발동·효과 세 축)
└── CLAUDE.md
```

## 핵심 설계 원칙 (반드시 지킬 것)
1. **로직과 렌더링 분리**
   - 이동, 충돌, 투사체, 스킬, 쿨타임, 데미지, 사망/리스폰은 모두 `shared/`에 작성한다.
   - 형태는 렌더링과 무관한 순수 함수: `update(state, inputs, dt) → state`
   - `shared/` 코드는 DOM, Canvas, window, Socket.io를 절대 참조하지 않는다.
2. **서버 권위(server-authoritative) 방식**
   - 클라이언트는 좌표나 체력을 보내지 않고 **입력만** 보낸다.
     예: `{ type: 'move', x, y }`, `{ type: 'cast', skill: 'Q', x, y }`
   - 판정은 서버가 `shared/`의 로직으로 계산한다.
   - 서버 틱레이트 30Hz. 상태 전송은 20~30Hz.
   - 클라이언트는 받은 상태를 보간(interpolation)해서 부드럽게 그린다.
3. **챔피언은 데이터로 정의**
   - 체력, 마나, 이동속도, 사거리, 스킬(형태·범위·데미지·마나·쿨타임)은 `shared/champions/<챔피언>.js`의 데이터로 둔다. (챔피언 하나당 파일 하나)
   - 스킬은 **조준 방식 / 발동 방식 / 효과 종류** 세 축의 조합으로 정의하고, 공통 처리로 구현한다. 기준과 구현 현황은 `docs/SKILL_DESIGN.md` 참고.
   - 새 스킬에서 세 축 중 애매한 부분(사거리 밖 클릭 동작, 관통 여부, 시전 시간, 피해 종류 등)은 **구현 전에 사용자에게 물어본다.**
4. **충돌은 단순한 수학으로**
   - 원-원 충돌(두 중심 거리 < 반지름 합), 원-선분 충돌 정도로 처리한다.
   - 물리 엔진은 사용하지 않는다.
5. **단위 통일**
   - 거리는 게임 월드 단위(픽셀 기준), 시간은 초(dt), 쿨타임도 초 단위로 저장한다.

## 렌더러 관련 규칙
- Phase 5까지는 Canvas 2D로 그린다. 렌더링 코드는 `client/src/render/`에 모은다.
- Phase 6에서 Phaser 또는 PixiJS로 교체할 경우:
  - 버전을 `package.json`에 고정하고 그 버전 문법만 사용한다.
  - 라이브러리는 그리기·입력·사운드·이펙트 용도로만 쓰고, 물리 엔진(Arcade/Matter)은 끈다.
  - 게임 판정을 렌더러 쪽으로 옮기지 않는다.

## 작업 방식
- ROADMAP의 **하위 단계 하나씩만** 구현한다. 요청받지 않은 다음 단계까지 진행하지 않는다.
- **Phase 4(온라인 멀티플레이)는 사용자가 "Phase 4 진행해"라고 할 때까지 시작하지 않는다.** 그전에는 사용자가 요청한 작업(Phase 4 전에 할 일)만 한다.
- 구현 전에 변경할 파일과 방법을 짧게 설명한다.
- 요청한 기능이 이미 있으면 새로 만들지 않고, 어디에 있고 어떻게 쓰는지만 알려 준다.
- 하위 단계가 끝나면 확인 방법(실행 명령, 브라우저에서 볼 것)을 알려 준다.
- 브랜치는 **세션 단위**로 쓴다. 세션마다 브랜치 하나를 최신 `main`에서 시작하고, 그 세션의 모든 작업은 그 브랜치에서 한다.
  (하위 단계마다 새 브랜치를 만들지 않는다. 세션에 지정된 브랜치가 있으면 그 이름을 쓴다.)
- 하위 단계 구현이 끝나면 세션 브랜치에 바로 커밋·푸시한다. 커밋 메시지는 `[Phase 2-2] 우클릭 이동 구현` 형식.
- 사용자가 확인하면 ROADMAP 체크박스를 `[x]`로 바꿔 커밋하고, 세션 브랜치를 `main`에 합치고(merge) 푸시한다.
- `main`에는 사용자가 확인한 단계만 들어간다.
- 새 패키지를 추가할 때는 이유를 말하고 버전을 고정한다.

## 사용자와 일하는 방식 (모든 세션)
- 한국어로, 쉬운 말로 설명한다. 코드 용어는 꼭 필요할 때만 쓰고 뜻을 함께 적는다.
- **계획 먼저**: 새 기능은 코드를 고치기 전에 계획을 보고하고, 사용자가 진행하라고 하면 시작한다. "계획 세워봐", "보고해"는 아직 고치지 말라는 뜻이다.
- **예시 그림 먼저**: 화면 모양이 바뀌는 작업은 예시 그림을 보여 주고 고르게 한 뒤 만든다.
- 고를 것이 있으면 추천 하나와 이유를 함께 말한다. 묻는 것은 답변 맨 끝에 한 문장으로 적는다.
- 롤에 있는 기능은 실제 롤 규칙을 먼저 찾아본다. 확인한 롤 규칙과 직접 정한 것을 구분해서 말한다.
- 테스트는 Claude가 먼저 직접 한다 (`npm run check`, 브라우저 테스트). 확인하지 못한 것(예: Safari, 실제 인터넷)은 못 했다고 말한다.
- 사용자는 Mac Safari로 Render 주소(`test` 브랜치)에서 확인한다. 끝나면 무엇을 눌러 보고 무엇을 볼지 짧게 알려 준다.
- 기존 스탯 숫자는 허락 없이 바꾸지 않는다.
- `main`에는 사용자가 확인했다고 하거나 합치라고 한 뒤에만 합친다.

## 세션 역할 분리 (동시에 여러 세션으로 작업할 때)
세션은 다섯 종류로 나눈다. 세션을 시작할 때 사용자가 어느 쪽인지 알려 준다. (말이 없으면 개발 세션)
코드를 고치는 세션은 동시에 **2개까지** 쓴다. 개발 세션은 혼자 일할 때, 그래픽 세션과 기능 세션은 둘을 동시에 돌릴 때 쓴다.

| 세션 | 고치는 파일 | 고치지 않는 파일 |
|---|---|---|
| **스탯 세션** | `shared/champions/<챔피언>.js`, `shared/turret.js`의 `TURRET`, `shared/minions.js`의 `MINIONS`·`MINION_COMBAT`·`MINION_WAVES`, `shared/economy.js`의 `ECONOMY`, `shared/death.js`의 `DEATH`, `shared/recall.js`의 `RECALL`, `shared/homeguard.js`의 `HOMEGUARD`, `shared/match.js`의 `MATCH`, `shared/vision.js`의 `VISION`, `shared/items.js`의 `ITEMS`·`SHOP`의 **숫자만** | 그 외 전부 |
| **개발 세션** | 로직, 화면, 서버, 문서 등 나머지 전부 | 위 데이터의 기존 숫자 |
| **그래픽 세션** | `client/src/render/`, `client/public/`의 그림, `docs/ART_GUIDE.md`, UI 모양(`client/src/ui/`의 스타일) | `shared/`, `server/`, `client/src/app/`, `client/src/net/` |
| **기능 세션** | `shared/`, `server/`, `client/src/app/`, `client/src/net/`, `client/src/input.js`, UI 동작 | `client/src/render/` (꼭 필요하면 새 파일로 만들고 `renderer.js`에는 한 줄만), 위 데이터의 기존 숫자 |
| **지휘 세션** (오케스트레이터) | `docs/ROADMAP.md`, `CLAUDE.md` 등 계획과 규칙 문서만 | 코드 전부 |

- 스탯 세션은 `docs/CHAMPION_STATS.md`(챔피언), `docs/TURRET_MINION_STATS.md`(포탑·미니언·골드·사망·귀환·승리 조건·시야·아이템)를 보고 숫자를 조정한다. 코드 구조, 항목 이름, 줄 순서는 바꾸지 않는다.
- 개발 세션이 챔피언 파일에 새 항목(예: 스킬)을 추가해야 하면 **파일 맨 끝에만 추가**하고 기존 줄은 건드리지 않는다.
  새 항목을 추가하면 `shared/champions/validate.js`의 검사 규칙과 `docs/CHAMPION_STATS.md`도 함께 고친다.
- **지휘 세션**이 하는 일: 사용자의 질문에 답하기, 다음 할 일과 순서 정하기, 다른 세션의 진행 확인·요약, 사용자가 시킨 일 전달, 세션 만들기·멈추기·정리.
  - 일을 나눌 때 두 세션이 고칠 파일이 겹치지 않는지 먼저 확인하고, 겹치면 순서를 정한다
  - 사용자가 말하지 않은 결정을 대신 전하지 않는다. 그림 고르기와 `main`에 합치기 허락은 사용자가 그 세션에서 직접 한다
  - 세션 멈추기·정리는 사용자가 시켰을 때만 한다
- 다른 세션은 지휘 세션이 보낸 메시지를 참고해 일하되, `main`에 합치기처럼 되돌리기 어려운 일은 사용자에게 직접 확인받는다.
- 모든 세션은 커밋 전에 `npm run check`가 통과해야 한다. 푸시하면 GitHub이 검사와 빌드를 한 번 더 한다 (`.github/workflows/check.yml`).
- 맡지 않은 파일을 고쳐야 하면 먼저 사용자에게 알린다 (다른 세션이 고치는 중일 수 있다).
- 여러 세션이 함께 고치기 쉬운 파일을 피한다:
  - `docs/ROADMAP.md`: 작업 중에는 고치지 않고, `main`에 합칠 때 자기 항목만 고친다 (사용자가 계획 수정을 부탁한 경우는 예외)
  - `client/src/main.js`: 부품을 이어 주는 줄만 넣고, 동작은 `client/src/app/`의 맞는 파일에 쓴다
  - 게임 로직 검사: `shared/scripts/check/`의 맞는 파일에 넣는다. 큰 기능은 새 파일로 만들고 `shared/scripts/check.js`에 한 줄 더한다
- 화면 전체를 바꾸는 작업(6-5 도구 교체 등)을 하는 동안에는 화면을 고치는 다른 세션을 멈춘다.
- **`test` 브랜치 (여러 세션의 작업을 모아 Render에서 확인)**: 확인받기 전의 작업이 섞여 있으므로 `main`이나 세션 브랜치에 합치지 않는다.
  1. 세션 브랜치에 커밋·푸시한 뒤: `git fetch origin test` → `git checkout --detach origin/test` → `git merge <세션 브랜치>` → `npm run check` → `git push origin HEAD:test` → `git checkout <세션 브랜치>`
  2. 사용자가 확인하면 **세션 브랜치를** `main`에 합친다 (아래 순서). 고칠 것이 있으면 세션 브랜치에서 고치고 1번을 다시 한다
  3. 버리기로 한 작업이 섞여 있으면 사용자에게 알리고 허락을 받아 `test`를 `main`에서 다시 만든다
- `main`에 합치는 순서 (다른 세션이 `main`을 먼저 바꿨을 수 있으므로):
  1. 작업 시작 전: `git fetch origin main` → `git merge origin/main` (세션 브랜치에 최신 `main` 반영)
  2. 합치기 직전: 다시 `git fetch origin main` → `git merge origin/main` → `npm run check` → 실행 확인
  3. `git push origin HEAD:main`
  - 충돌이 나면 임의로 해결하지 말고 사용자에게 어떤 줄이 겹쳤는지 알리고 확인받는다.
- 커밋은 작게, `main` 합치기는 자주 한다.

## 실행 명령
- `npm install` : 전체 의존성 설치 (루트에서)
- `npm run dev` : 클라이언트(Vite)와 서버를 동시에 실행
- `npm run check` : 챔피언 데이터 검사 + 짧은 게임 시뮬레이션 + 서버(로비·방 게임) 검사 + 클라이언트(보간) 검사 (커밋 전 필수)
- `npm run build` → `npm start` : 배포용으로 실행 (http://localhost:3000, 서버가 빌드된 화면까지 보냄). 배포 방법은 `docs/DEPLOY.md`
- 로컬 테스트: 브라우저 창 두 개로 접속해서 1대1 확인
