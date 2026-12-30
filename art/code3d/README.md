# 기준 그림을 만드는 코드

그림 AI에 넣을 참고 그림을 만드는 코드. 단순한 도형(공, 원기둥, 둥근 상자)을 쌓아 3D 모형을 만들고 화면을 찍어 그림으로 저장한다.
**게임에는 쓰지 않는다.** 결과 그림은 `docs/art-reference/`에 있다.

- `kit.js`: 모형 (챔피언, 미니언 3종, 포탑, 나무, 바위)과 빛·카메라
- `battle.html`: 전투 장면, `sheet.html`: 8방향·동작·미니언·포탑
- `shot.cjs`: 두 화면을 찍어 PNG로 저장

실행: 이 폴더를 저장소 밖에 복사 → 그 안에서 `npm init -y && npm i three@0.170.0` → `node shot.cjs battle sheet` (Playwright 필요)
