# 그림 기준 (ART GUIDE)

게임 전체에 똑같이 쓰는 그림체 지침. **모든 그림은 이 문서를 먼저 따른다.**
영어 문장은 그림 AI에 그대로 복사해서 붙여 넣는다. 그림별 목록과 프롬프트는 6-2에서 이 문서에 이어서 적는다.

표시: **[확정 전]** = 추천으로 적어 둔 것. 사용자가 정하면 표시를 지운다.

## 1. 한 줄 요약

**단순한 3D 카툰풍**: 큼직한 덩어리 모양, 부위마다 한 가지 색, 경계가 또렷한 그림자 한 단계, 외곽선과 무늬 없음.

기준 그림 (색과 모양이 헷갈리면 이 그림에 맞춘다):

![전투 장면](art-reference/code3d-battle.jpg)
![방향·동작·미니언·포탑](art-reference/code3d-sheet.jpg)

이 그림은 그림체의 기준이다. 캐릭터 하나하나의 생김새를 정한 것은 아니다.

### 만드는 방식 (사용자가 정함)

- **모든 그림을 오픈 소스 그림 AI로 만든다.** 사용자의 데스크톱(RTX 4060 Ti)에서 ComfyUI를 실행한다.
- 위 기준 그림 2장을 **참고 이미지로 함께 넣는다.** 글만 넣는 것보다 그림체가 훨씬 잘 맞는다.
- 받은 그림의 크기 맞추기, 배경 지우기, 게임에 넣기, 움직임과 스킬 이펙트는 Claude가 코드로 한다.
- 기준 그림은 코드로 만든 3D 모형이다 (`art/code3d/`). 다른 방향이나 자세의 참고 그림이 필요하면 여기서 새로 뽑는다.

## 2. 그림체 규칙

| 항목 | 이렇게 | 이러면 안 됨 |
|---|---|---|
| 모양 | 크고 둥근 덩어리, 모서리만 살짝 깎임 | 작은 장식, 얇은 끈, 잘게 쪼갠 면 |
| 색칠 | 부위마다 한 가지 색, 무광 | 천·가죽·돌 무늬, 붓 자국, 번쩍이는 금속 |
| 그림자 | 한 단계 어두운 색 하나, 경계가 또렷하게 | 부드럽게 번지는 그림자 여러 단계 |
| 외곽선 | 없음 | 검은 테두리 |
| 빛 방향 | 항상 **왼쪽 위** | 그림마다 다른 방향 |
| 자세한 정도 | 130픽셀로 줄여도 알아볼 수 있을 만큼만 | 확대해야 보이는 무늬 |

**캐릭터 비율**: 머리가 전체 키의 약 1/3, 짧고 튼튼한 몸, 벙어리장갑 같은 뭉툭한 손, 굵은 눈썹, 반쯤 감은 단순한 눈.

## 3. 시점

- **캐릭터·미니언·포탑·장식**: 비스듬히 내려다본 모습 (약 45~55도 위에서). 발끝과 머리 위가 함께 보인다.
- **바닥**: 똑바로 위에서 본 그림. 사거리 원이 게임에서 완전한 원으로 보이기 때문이다.
- **방향**: 길이 왼쪽 아래에서 오른쪽 위로 뻗은 대각선(45도)이다. 두 장만 그리고 좌우로 뒤집어 네 방향을 만든다.
  - 앞모습(front): **왼쪽 아래**를 보고 있음 (얼굴이 보임)
  - 뒷모습(back): **오른쪽 위**를 보고 있음 (등이 보임)

## 4. 색

바닥은 어둡고 차분하게, 캐릭터와 스킬은 밝게. **파랑·빨강은 팀 표시에만 쓴다.**

| 쓰는 곳 | 색 [확정 전] |
|---|---|
| 바닥 (밤, 남색 회색) | `#232B3A`, 어두운 곳 `#1A2130` |
| 벽·돌 | `#6B7280`, 그림자 `#474E5C` |
| 풀·나무 | `#3F5B4A`, 그림자 `#2C4236` |
| 횃불 | `#FFB347` |
| 스킬 빛 | 하늘색 `#5FE3F0`, 금색 `#FFD36B` |
| 파랑 팀 | `#4A90FF` (지금 게임 색) |
| 빨강 팀 | `#FF5A5A` (지금 게임 색) |

- 캐릭터 옷은 바닥보다 확실히 밝게 한다. 큰 면에 파랑·빨강을 쓰지 않는다.
- 미니언과 포탑의 팀 색 부분은 **흰색이나 밝은 회색**으로 그린다. 팀 색은 게임에서 코드로 입힌다.

## 5. 종류별로 그림체 적용하기

무엇을 그리든 2번 규칙은 같다. 종류마다 더 지킬 것만 적는다.
(캐릭터 하나하나의 생김새는 이 문서에서 정하지 않는다. 그림을 만들 때 따로 정한다)

| 종류 | 지킬 것 |
|---|---|
| 챔피언 | 큰 색은 3가지까지. 머리 모양, 옷, 무기 중 하나는 멀리서도 눈에 띄게 크게. 화면에서 가장 밝고 선명하게 |
| 미니언 | 챔피언보다 단순하게, 큰 색은 2가지까지. 종류는 색이 아니라 **모양과 크기**로 구별 |
| 포탑 | 굵고 짧은 덩어리. 벽돌은 큰 것 몇 개만. 빛나는 부분은 하나만 |
| 벽·바위·나무 | 큰 면 몇 개로만. 캐릭터보다 어둡고 흐린 색으로 눈에 덜 띄게 |
| 바닥 | 거의 한 가지 색. 큰 돌판 몇 개 정도의 약한 무늬만 |
| 스킬 이펙트 | 색 2~3가지의 또렷한 모양 + 빛. 화면에서 가장 밝게 (그림 대신 코드로 만든다) |
| 아이콘·초상화 | 물건 하나를 크게, 배경은 어두운 한 가지 색 |
| UI | 지금의 어두운 남색 판과 금색 테두리를 유지하고, 장식은 단순하게 |

## 6. 공통 프롬프트

프롬프트는 **[무엇을 그릴지] + [시점] + [그림체] + [배경]** 순서로 이어 붙인다.

**그림체 (모든 그림에 똑같이)**
```
Style: very simple low-detail 3D cartoon game model, smooth rounded chunky forms with softly beveled edges and only a few planes, each part one single flat matte color, one hard-edged darker shadow tone, light from the upper left, no outlines, no texture, no gradients.
```

**캐릭터일 때 추가**
```
Large head about one third of the body height, short sturdy body, simple mitten hands, thick eyebrows, round eyes with half-closed lids.
```

**시점**
```
캐릭터 앞: Seen from a high three-quarter angle, facing the lower left, full body, centered.
캐릭터 뒤: Seen from a high three-quarter angle, facing away toward the upper right, back visible, full body, centered.
물건: Seen from a high three-quarter angle, single object, centered.
바닥: Seen straight down from directly above, seamless tileable, even lighting, low contrast, no shadows of objects.
```

**배경**
```
캐릭터·물건: Isolated on a transparent background, no ground, no cast shadow.
```
투명 배경이 안 되는 도구면 `Plain solid light grey background, no cast shadow.`로 바꾼다.

**넣지 말 것** (따로 적는 칸이 있는 도구에)
```
text, letters, logo, watermark, user interface, black outlines, realistic texture, fur detail, tiny ornaments, multiple characters, cropped body, existing game or movie characters
```

### 메뉴 배경 예시
```
Wide fantasy arena at night, a stone lane between low chunky block walls, simple torches, cone-shaped trees and big smooth rocks, one squat round stone tower with a glowing crystal in the distance, calm empty space in the center. Style: very simple low-detail 3D cartoon game model, smooth rounded chunky forms with softly beveled edges and only a few planes, each part one single flat matte color, one hard-edged darker shadow tone, light from the upper left, no outlines, no texture, no gradients.
```

### 완성 틀
대괄호 부분만 바꿔 쓴다. 캐릭터가 아니면 `Large head`로 시작하는 문장을 뺀다.
```
One original [무엇: 종류, 옷이나 재료, 색, 자세]. Large head about one third of the body height, short sturdy body, simple mitten hands, thick eyebrows, round eyes with half-closed lids. Seen from a high three-quarter angle, facing the lower left, full body, centered. Style: very simple low-detail 3D cartoon game model, smooth rounded chunky forms with softly beveled edges and only a few planes, each part one single flat matte color, one hard-edged darker shadow tone, light from the upper left, no outlines, no texture, no gradients. Isolated on a transparent background, no ground, no cast shadow.
```

## 7. 모습이 달라지지 않게 하는 법

1. **기준 그림 한 장을 먼저** 만든다 (아무 캐릭터 하나). 그림체가 마음에 들 때까지 이것만 고친다.
2. 다음 그림부터는 기준 그림을 **참고 이미지로 함께 넣고**, 그림체 문장은 한 글자도 바꾸지 않는다.
3. 앞모습과 뒷모습은 되도록 한 번에 같이 만들거나, 앞모습을 넣고 뒷모습을 부탁한다.
4. 캐릭터는 팔과 다리가 몸에 붙지 않은 자세로 그린다. 부위를 나눠 코드로 움직이기 때문이다. 걷기·공격 그림은 따로 만들지 않는다.
5. 그림자와 발밑 원은 그리지 않는다. 게임에서 코드로 넣는다.

## 8. 파일

| 종류 | 받을 크기 | 배경 | 게임에서 보이는 크기 (참고) |
|---|---|---|---|
| 챔피언 | 1024×1024 | 투명 또는 밝은 회색 | 판정 원 지름 130 |
| 미니언 (근접·원거리 / 대포) | 1024×1024 | 투명 또는 밝은 회색 | 지름 78 / 90 |
| 포탑 | 1024×1536 | 투명 또는 밝은 회색 | 밑동 지름 약 200 |
| 장식 (벽·바위·나무 등) | 1024×1024 | 투명 또는 밝은 회색 | 물건마다 다름 |
| 바닥 무늬 | 1024×1024 | 꽉 채움 | 이어 붙여서 씀 |
| 초상화·스킬 아이콘 | 1024×1024 | 어두운 한 가지 색 | 작게 보임 |
| 메뉴·결과 배경 | 16:9, 1920×1080 이상 | 꽉 채움 | 화면 전체 |

- 투명 배경이 안 되면 밝은 회색 한 가지 색으로 받는다. 배경은 Claude가 지운다.
- 형식은 **PNG**. JPG는 투명 배경이 없어서 쓰지 않는다.
- 여백: 그림 둘레에 가로·세로의 약 10%를 비운다. 몸이나 무기가 잘리면 안 된다.
- 이름: 영어 소문자와 `-`. 예: `ranger-front.png`, `minion-melee-front.png`, `turret.png`, `floor-lane.png`, `menu-background.png`
- 폴더 [확정 전]: 받은 원본은 `art/original/`, 줄여서 게임에 쓰는 파일은 `client/public/images/`

## 9. 써도 되는 그림

- 직접 만든 것, 이용 조건을 확인한 것만 쓴다. ComfyUI는 실행 프로그램이고, 사용 조건은 **안에서 쓰는 모델마다 다르다.** 모델을 내려받는 페이지에서 `License`가 `Apache 2.0`처럼 자유롭게 쓸 수 있는 것인지 먼저 확인한다.
- 롤을 포함해 다른 게임·영화의 캐릭터, 로고, 소품을 따라 그리지 않는다. 프롬프트에도 그 이름을 넣지 않는다.

## 10. 받은 그림 확인하기

- [ ] (캐릭터) 130픽셀로 줄여도 누구인지 알아볼 수 있다
- [ ] 어두운 남색 바닥 위에서 잘 보인다
- [ ] 외곽선, 무늬, 글자가 없다
- [ ] 빛이 왼쪽 위에서 온다
- [ ] 앞모습과 뒷모습의 옷, 색, 비율이 같다
- [ ] 잘린 곳이 없다
- [ ] 이미 있는 다른 캐릭터와 닮지 않았다
