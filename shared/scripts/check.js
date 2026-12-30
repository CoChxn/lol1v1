// `npm run check`의 게임 로직 검사. 기능별 파일을 차례로 실행한다 (파일 하나만 실행할 수도 있다: node shared/scripts/check/minions.js)
// 새 검사는 맞는 파일에 넣는다. 여러 세션이 같은 파일을 고치지 않도록 큰 기능은 새 파일로 만들고 아래에 한 줄 더한다.
import './check/champions.js';
import './check/map.js';
import './check/turret.js';
import './check/minions.js';
import './check/growth.js';
import './check/match.js';
import './check/combat.js';
import './check/items.js';
import './check/summoners.js';
import { checkItems } from './checkItems.js';
import { fail, hasFailed } from './check/common.js';

// 아이템 고유 효과 (checkItems.js)
checkItems(fail);

if (hasFailed()) {
  console.log('\n검사 실패: 위 항목을 고친 뒤 다시 실행하세요.');
  process.exit(1);
}
console.log('\n검사 통과');
