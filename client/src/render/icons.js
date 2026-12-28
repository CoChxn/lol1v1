// 직접 그린 아이콘 (UI-1): 스킬, 능력치, 아이템 종류, 챔피언 초상화. 모두 64×64 칸 기준의 도형이다.
// 롤 공식 그림은 쓰지 않는다.
// 도형 하나 = [경로, { fill?: false 면 채우지 않음, line?: 선 두께, color?: 바탕색 대신 쓸 색 }]
import { getItem } from '@lol1v1/shared';
import { UI } from './theme.js';
import { ITEM_ART } from './itemArt.js';

const SHADE = 'rgba(0, 0, 0, 0.4)';
const LIGHT = 'rgba(255, 255, 255, 0.6)';
const line = (width, color) => ({ fill: false, line: width, color });
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;

const GLYPHS = {
  // 아이템·능력치
  sword: [['M46 8H56V18L28 46 18 36Z'], ['M14 36 28 50M18 46 9 55', line(6)]],
  staff: [[circle(42, 20, 11)], ['M34 28 11 53', line(6)], ['M27 12Q26 30 48 36', line(4)]],
  shield: [['M32 6 54 14V32Q52 50 32 58 12 50 10 32V14Z'], ['M32 14V50', line(4, SHADE)]],
  boot: [['M20 8H38V32L54 42Q58 46 56 54H14V44Q22 36 20 8Z'], ['M14 48H56', line(3, SHADE)]],
  bow: [['M16 8Q56 14 56 48', line(6)], ['M16 8 56 48', line(2)], ['M12 52 44 20M44 20H33M44 20V31', line(4)]],
  heart: [['M32 56 10 32Q4 14 20 11 29 11 32 21 35 11 44 11 60 14 54 32Z']],
  gem: [['M20 10H44L56 26 32 56 8 26Z'], ['M8 26H56M24 26 32 56 40 26 32 10Z', line(3, SHADE)]],
  potion: [['M26 8H38V24Q52 32 50 46 46 57 32 57 18 57 14 46 12 32 26 24Z'], ['M17 40H47', line(4, LIGHT)]],
  hourglass: [['M14 8H50M14 56H50', line(6)], ['M18 12H46Q46 26 35 32 46 38 46 52H18Q18 38 29 32 18 26 18 12Z']],
  fire: [['M34 5Q38 18 48 28 58 44 44 55 32 61 20 55 7 45 15 30 20 34 22 35 20 18 34 5Z'], ['M32 34Q42 46 33 53 22 50 32 34Z', { color: LIGHT }]],
  wing: [['M32 10 36 54H28ZM26 18Q8 14 5 30 14 30 16 36 22 36 26 44ZM38 18Q56 14 59 30 50 30 48 36 42 36 38 44Z']],
  book: [['M8 14Q22 8 32 16 42 8 56 14V50Q42 45 32 52 22 45 8 50Z'], ['M32 16V52', line(3, SHADE)]],
  mask: [['M10 12Q32 22 54 12 56 42 32 58 8 42 10 12Z'], ['M18 28 28 33M46 28 36 33', line(5, '#111')]],
  crit: [['M32 4 38 24 60 18 43 32 58 48 37 41 32 60 27 41 6 48 21 32 4 18 26 24Z']],
  drop: [['M32 6Q52 32 50 42 46 57 32 58 18 57 14 42 12 32 32 6Z'], ['M22 42Q24 50 32 51', line(4, LIGHT)]],
  minion: [['M32 6Q52 8 52 32L44 40H20L12 32Q12 8 32 6Z'], ['M14 58Q16 44 32 44 48 44 50 58Z'], ['M23 28 29 31M41 28 35 31', line(4, '#111')]],
  tower: [['M14 6H22V13H28V6H36V13H42V6H50V22L44 28V48H50V58H14V48H20V28L14 22Z'], ['M32 32V42', line(6, '#111')]],
  caster: [['M32 2 50 30H14Z'], ['M14 34H50Q48 48 40 50H24Q16 48 14 34Z'], ['M14 60Q18 52 32 52 46 52 50 60Z'], ['M24 41H28M36 41H40', line(5, '#111')]],
  cannon: [['M10 40 40 14 52 28 24 50Z'], [circle(20, 48, 11)], [circle(20, 48, 4), { color: '#111' }], ['M44 10 56 24', line(6)]],
  crown: [['M8 18 22 30 32 10 42 30 56 18 50 52H14Z']],
  // 메뉴
  swords: [['M8 6 16 8 44 36 38 42 10 14Z'], ['M56 6 48 8 20 36 26 42 54 14Z'], ['M34 46 48 32M30 46 16 32M42 42 54 56M22 42 10 56', line(5)]],
  list: [['M4 8H12V16H4ZM4 28H12V36H4ZM4 48H12V56H4Z'], ['M20 12H58M20 32H58M20 52H58', line(5)]],
  target: [[circle(32, 32, 26), line(5)], [circle(32, 32, 14), line(5)], [circle(32, 32, 5)]],
  // 스킬 (챔피언마다)
  resonance: [[circle(32, 32, 9)], [circle(32, 32, 18), line(4)], [circle(32, 32, 27), line(3)]],
  arrow: [['M8 56 44 20', line(7)], ['M58 6 52 30 34 12Z'], ['M8 40 24 32M24 56 32 40', line(3)]],
  orb: [[circle(32, 32, 15)], ['M8 38Q14 8 46 10M56 26Q50 56 18 54', line(5)]],
  bolt: [['M36 4 14 36H28L22 60 50 26H34Z']],
  wave: [['M6 12Q36 32 6 52M20 8Q54 32 20 56M36 6Q72 32 36 58', line(7)]],
  flash: [['M32 4 38 26 60 32 38 38 32 60 26 38 4 32 26 26Z']],
  // 상태 (효과 칸)
  chain: [['M12 26H30V40H12ZM34 26H52V40H34Z', line(6)], ['M24 33H40', line(6)]],
  snail: [['M32 8V56M12 20 52 44M52 20 12 44', line(6)]],
};

for (const id in ITEM_ART) GLYPHS[`item${id}`] = ITEM_ART[id][1];

// 챔피언 스킬 그림 [모양, 색]. 없는 챔피언·스킬은 기본 그림
const SKILL_ICONS = {
  ranger: { P: ['resonance', '#e2b93f'], Q: ['arrow', '#4fb0ff'], W: ['orb', '#b06cff'], E: ['bolt', '#ffe06a'], R: ['wave', '#ff7b4a'] },
};
const DEFAULT_SKILL = ['gem', '#8fb4d8'];
const SUMMONER_ICONS = { flash: ['flash', '#ffd84a'] };

export const skillIcon = (championId, key) => SKILL_ICONS[championId]?.[key] ?? DEFAULT_SKILL;
export const summonerIcon = (spell) => SUMMONER_ICONS[spell] ?? DEFAULT_SKILL;

// 아이템 그림: 전용 그림(itemArt.js)이 있으면 그것, 없으면 이름에 맞는 모양이 먼저, 없으면 가장 앞선 능력치 (색은 언제나 능력치)
const BY_NAME = [
  [/물약|영약/, 'potion'],
  [/모래시계/, 'hourglass'],
  [/군화|장화|신발|발걸음$/, 'boot'],
  [/수호 천사/, 'wing'],
  [/리안드리|횃불|불꽃|불씨|점화|재$/, 'fire'],
  [/가면|두건/, 'mask'],
  [/마법서|고서|양피지|약탈자|모렐로|교류/, 'book'],
  [/모자|투구/, 'crown'],
  [/눈물|부적/, 'drop'],
  [/활|연사포|학살자|화살|허리케인|새총|궁$/, 'bow'],
  [/방패|갑옷|조끼|심장|망토|장막|예언|건틀릿|보호대|팔 보호구/, 'shield'],
  [/보석|수정$|구슬|구$|티끌|수정홀/, 'gem'],
  [/벨트|허리띠/, 'heart'],
  [/지팡이|마법봉|메아리|추진력|쇄도|초점|저주|악의|명령/, 'staff'],
  [/도끼|검|단검|히드라|티아맷|낫|창$|곡괭이|총$/, 'sword'],
];
const BY_STAT = [
  ['critChance', 'crit'], ['attackDamage', 'sword'], ['abilityPower', 'staff'], ['attackSpeed', 'bow'], ['armor', 'shield'],
  ['magicResist', 'shield'], ['maxHp', 'heart'], ['maxMana', 'drop'], ['moveSpeed', 'boot'], ['abilityHaste', 'hourglass'],
];
const STAT_COLORS = [
  ['lifeSteal', '#c8405a'], ['critChance', '#e0643c'], ['lethality', '#c05238'], ['attackDamage', '#d98a3a'], ['abilityPower', '#8d6bf0'],
  ['attackSpeed', '#d8bf3e'], ['armor', '#c2a25a'], ['magicResist', '#5b93e0'], ['maxHp', '#50b565'], ['maxMana', '#4a96ea'], ['moveSpeed', '#7cc0c8'],
];
const GLYPH_COLORS = { potion: '#e0475a', hourglass: '#f0c750', fire: '#f07a3c' };

/** 아이템 그림 [모양, 색] */
export function itemIcon(id) {
  if (ITEM_ART[id]) return [`item${id}`, ITEM_ART[id][0]];
  const item = getItem(id);
  const stats = item?.stats ?? {};
  const glyph = BY_NAME.find(([re]) => re.test(item?.name ?? ''))?.[1] ?? BY_STAT.find(([s]) => stats[s])?.[1] ?? 'gem';
  return [glyph, GLYPH_COLORS[glyph] ?? STAT_COLORS.find(([s]) => stats[s])?.[1] ?? '#8fa6b0'];
}

export const hasGlyph = (name) => !!GLYPHS[name];

const paths = new Map(); // 경로 글자 → Path2D
function pathOf(d) {
  if (!paths.has(d)) paths.set(d, new Path2D(d));
  return paths.get(d);
}

/** 모양만 그리기: (x, y)에서 size 크기로, 한 가지 색(또는 그라데이션) */
export function drawGlyph(ctx, name, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 64, size / 64);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [d, opt = {}] of GLYPHS[name] ?? GLYPHS.gem) {
    const c = opt.color ?? color;
    if (opt.fill !== false) {
      ctx.fillStyle = c;
      ctx.fill(pathOf(d));
    }
    if (opt.line) {
      ctx.strokeStyle = c;
      ctx.lineWidth = opt.line;
      ctx.stroke(pathOf(d));
    }
  }
  ctx.restore();
}

// 한 번 그린 그림은 저장해 두고 다시 쓴다 (매 프레임 그라데이션·그림자를 새로 그리지 않게)
const cache = new Map();
const CACHE_MAX = 400;
function cached(ctx, key, x, y, size, paint) {
  const m = ctx.getTransform();
  const px = Math.max(1, Math.round(size * Math.hypot(m.a, m.b))); // 실제 화면 픽셀 크기 (고해상도 화면·HUD 배율 포함)
  const id = `${key}|${px}`;
  let c = cache.get(id);
  if (!c) {
    if (cache.size >= CACHE_MAX) cache.clear(); // 창 크기를 계속 바꿔도 쌓이지 않게
    c = document.createElement('canvas');
    c.width = c.height = px;
    const g = c.getContext('2d');
    g.scale(px / 64, px / 64);
    paint(g);
    cache.set(id, c);
  }
  ctx.drawImage(c, x, y, size, size);
}

/** 바탕이 있는 아이콘 칸 (테두리는 부르는 쪽에서) */
export function drawIcon(ctx, [glyph, color], x, y, size) {
  cached(ctx, `${glyph}|${color}`, x, y, size, (g) => {
    g.fillStyle = '#080b12';
    g.fillRect(0, 0, 64, 64);
    const bg = g.createRadialGradient(32, 22, 0, 32, 22, 56);
    bg.addColorStop(0, color);
    bg.addColorStop(1, '#080b12');
    g.globalAlpha = 0.75;
    g.fillStyle = bg;
    g.fillRect(0, 0, 64, 64);
    g.globalAlpha = 1;
    const fg = g.createLinearGradient(8, 8, 56, 56);
    fg.addColorStop(0, '#ffffff');
    fg.addColorStop(1, color);
    g.shadowColor = '#000';
    g.shadowBlur = 3;
    g.shadowOffsetY = 2;
    drawGlyph(g, glyph, 6.4, 6.4, 51.2, fg);
  });
}

const PORTRAIT = {
  blue: { bg: '#16324f', body: '#3f7fd0', hood: '#2b5c9c', eye: '#8fe0ff' },
  red: { bg: '#4a1a20', body: '#c8433f', hood: '#942c30', eye: '#ffc27a' },
  dead: { bg: '#22262c', body: '#565c64', hood: '#3e444c', eye: '#8a9098' },
};

/** 챔피언 초상화 (지금은 레인저 하나: 두건 쓴 얼굴). 네모로 그린다 */
export function drawPortrait(ctx, team, x, y, size, dead = false) {
  const kind = dead ? 'dead' : PORTRAIT[team] ? team : 'blue';
  cached(ctx, `portrait|${kind}`, x, y, size, (g) => {
    const c = PORTRAIT[kind];
    g.fillStyle = c.bg;
    g.fillRect(0, 0, 64, 64);
    const shape = (d, color) => {
      g.fillStyle = color;
      g.fill(new Path2D(d));
    };
    shape('M6 64Q8 44 32 42 56 44 58 64Z', c.body);
    shape('M14 44Q10 10 32 7 54 10 50 44 42 52 32 52 22 52 14 44Z', c.hood);
    shape('M21 40Q18 22 32 20 46 22 43 40 38 48 32 48 26 48 21 40Z', '#0b1018');
    g.lineCap = 'round';
    g.lineWidth = 3;
    g.strokeStyle = c.eye;
    g.stroke(new Path2D('M24 33 30 35M40 33 34 35'));
    g.lineWidth = 2;
    g.strokeStyle = '#e8cf8a';
    g.stroke(new Path2D('M32 9V20'));
  });
}

const UNIT_GLYPHS = { melee: 'minion', caster: 'caster', cannon: 'cannon', turret: 'tower' };
const UNIT_COLORS = { blue: '#4f93f0', red: '#ee5a55' };

/** 유닛 초상화: 챔피언은 그림, 미니언·포탑은 팀 색 칸에 종류 그림 */
export function drawUnitPortrait(ctx, kind, team, x, y, size, dead = false) {
  if (UNIT_GLYPHS[kind]) drawIcon(ctx, [UNIT_GLYPHS[kind], UNIT_COLORS[team] ?? '#8a9098'], x, y, size);
  else drawPortrait(ctx, team, x, y, size, dead);
}

/** 아이템 칸 하나 (그림만). id가 없으면 빈 칸, missing이면 아이템이 없는 유닛의 더 어두운 칸 */
export function drawItemTile(ctx, id, x, y, size, missing = false) {
  if (id) drawIcon(ctx, itemIcon(id), x, y, size);
  else {
    ctx.fillStyle = missing ? '#090e15' : UI.slot;
    ctx.fillRect(x, y, size, size);
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = id ? (getItem(id)?.tier === 'legendary' ? '#d9a441' : '#6b5630') : missing ? '#161d27' : UI.slotEdge;
  ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
}
