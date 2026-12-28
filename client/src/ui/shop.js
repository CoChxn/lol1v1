// 상점 창 (UI-5): P 키나 아래쪽 골드·아이템 칸 클릭으로 화면 왼쪽에 열고 닫는다.
// - 왼쪽 띠: 물약·장화 (분류와 상관없이 늘 보인다). 가운데: 분류 버튼과 등급별 목록. 오른쪽: 상위 아이템, 조합 트리, 능력치. 아래: 내 아이템, 판매, 되돌리기, 골드, 구매
// - 골드가 모자라면 살 수 있는 재료를 산다 (shared/items.js의 buyPlan). 목표 아이템은 하단 골드 옆에 보인다 (이 화면에만 있는 값)
// - 아이템 좌클릭: 오른쪽에 정보, 우클릭·더블클릭: 바로 구매. 내 아이템 칸 우클릭: 판매
// - 게임은 계속 진행되고, 창이 열려 있어도 이동·스킬 등 게임 조작은 그대로 된다
// - 어디서든 열어 볼 수 있지만, 사고팔기는 진영 안이나 죽어 있을 때만 (판정은 shared/items.js)
// - 검색: 이름·초성·줄임말. 검색칸에 글자를 치는 동안은 게임 키가 눌리지 않고, Enter나 검색칸 밖을 누르면 끝난다
// - 닫기: Esc, P, ✕ (Esc는 상점이 닫혀 있을 때만 설정 창을 연다, ui/settingsPanel.js)
// 아이템 칸(DOM)은 한 번만 만들고 매 프레임 모습만 바꾼다 (누르는 도중에 칸이 새로 만들어지지 않게)
import { ITEMS, ITEM_TIERS, SHOP, getItem, itemBadge, purchasePlan, buyPlan, combineCost, buyBlockReason, canShop, canUndoShop, sellPrice, buildsInto } from '@lol1v1/shared';
import { itemStatLines, itemMatches, ITEM_FILTERS } from '../render/itemIcon.js';
import { itemIcon, drawIcon, drawGlyph } from '../render/icons.js';
import { hudLayout, HUD_TOP } from '../render/hud.js';
import { UI, uiFont } from '../render/theme.js';

const SIDE_W = 56; // 물약·장화 띠
const WIN_W = 900;
const GAP = 6;
const MAX_H = 652;
const MIN_H = 540; // 창이 낮으면 여기까지 줄이고, 더 낮으면 전체를 작게 그린다
const EDGE = 12; // 화면 끝과의 간격
const SIDE_TIERS = ['consumable', 'boots']; // 띠에 늘 보이는 종류 (목록에는 검색할 때만 나온다)
const DOUBLE_CLICK = 350; // ms

const CSS = `
.shop { position: fixed; left: ${EDGE}px; top: ${EDGE}px; z-index: 15; display: none; gap: ${GAP}px; transform-origin: 0 0; color: ${UI.text}; font: ${uiFont(13)}; user-select: none; -webkit-user-select: none; }
.shop.open { display: flex; }
.shop, .shop * { box-sizing: border-box; }
.shop canvas { display: block; }
.shop .panel { background: linear-gradient(${UI.bgTop}, ${UI.bgBottom}); border: 2px solid ${UI.gold}; outline: 1px solid ${UI.edge}; border-radius: 3px; }
.shop h3 { margin: 8px 0 6px; padding-bottom: 3px; font: ${uiFont(12, 700)}; color: ${UI.goldBright}; border-bottom: 1px solid #2f2a1e; }
.shop .side { width: ${SIDE_W}px; padding: 3px 0; overflow-y: auto; scrollbar-width: none; text-align: center; }
.shop .side h3 { margin: 3px 0 2px; padding: 0; border: none; font-size: 11px; }
.shop .side h3:not(:first-child) { margin: 3px 7px 2px; padding-top: 3px; border-top: 1px solid ${UI.gold}; }
.shop .side .tile { padding: 0; gap: 0; font-size: 10.5px; line-height: 13px; }
.shop .win { width: ${WIN_W}px; display: flex; flex-direction: column; }
.shop .head { height: 48px; flex: none; display: flex; align-items: center; gap: 14px; padding: 0 16px; border-bottom: 1px solid ${UI.gold}; }
.shop .head h2 { margin: 0; font: ${uiFont(17, 700)}; color: #f0e6d2; }
.shop .head .where { flex: 1; font-size: 12px; color: #f0a070; }
.shop .head .where.ok { color: #7fd08a; }
.shop .head input { width: 230px; padding: 7px 11px; font: ${uiFont(12)}; color: #fff; background: #05080d; border: 1px solid ${UI.gold}; border-radius: 0; outline: none; user-select: text; -webkit-user-select: text; }
.shop .head input:focus { border-color: #5cc4d8; }
.shop .head input::placeholder { color: #8a8068; }
.shop .close { padding: 4px 6px; font-size: 17px; color: ${UI.goldBright}; background: none; border: none; cursor: pointer; }
.shop .body { flex: 1; display: flex; min-height: 0; }
.shop .filters { width: 78px; flex: none; display: flex; flex-direction: column; gap: 4px; padding: 7px; overflow-y: auto; scrollbar-width: none; border-right: 1px solid #3a3222; }
.shop .filters button { flex: 1 0 33px; min-height: 0; max-height: 42px; display: grid; justify-items: center; align-content: center; gap: 0; padding: 0; font: ${uiFont(10.5)}; line-height: 12px; white-space: nowrap; color: ${UI.textDim}; background: none; border: 1px solid ${UI.slotEdge}; cursor: pointer; }
.shop .filters button:hover { border-color: ${UI.gold}; }
.shop .filters button.on { color: #f0e6d2; background: #3a2f18; border-color: ${UI.goldBright}; }
.shop .side::-webkit-scrollbar, .shop .filters::-webkit-scrollbar { display: none; }
.shop .list { width: 492px; flex: none; padding: 0 12px 8px; overflow-y: auto; border-right: 1px solid #3a3222; scrollbar-width: thin; scrollbar-color: ${UI.gold} transparent; }
.shop .none { padding: 16px 4px; color: ${UI.textDim}; }
.shop .grid { display: grid; grid-template-columns: repeat(9, 1fr); gap: 4px 0; }
.shop .tile { display: grid; justify-items: center; align-content: start; gap: 1px; padding: 3px 0; font-size: 11.5px; color: #7d745c; cursor: pointer; }
.shop .tile .nm { display: none; }
.shop .icon { position: relative; border: 1px solid #6b5630; }
.shop .icon.leg { border-color: #d9a441; }
.shop .list .tile .icon, .shop .side .tile .icon { opacity: 0.62; }
.shop .tile.can { color: ${UI.coin}; }
.shop .list .tile.can .icon, .shop .tile.owned .icon, .shop .tile.selected .icon, .shop .tile:hover .icon { opacity: 1; }
.shop .side .tile.can .icon, .shop .side .tile.owned .icon, .shop .side .tile.selected .icon, .shop .side .tile:hover .icon { opacity: 1; }
.shop .tile.selected { background: rgba(58, 47, 24, 0.56); outline: 1px solid ${UI.coin}; outline-offset: -1px; }
.shop .tile:hover .icon { border-color: #fff; }
.shop .owned > .icon { border-color: #7fd08a; }
.shop .owned > .icon::after { content: '✓'; position: absolute; right: -4px; top: -4px; width: 13px; height: 13px; border-radius: 7px; background: #1f6a35; color: #fff; font: 700 9px/13px sans-serif; text-align: center; }
.shop .list.search .grid { grid-template-columns: 1fr; gap: 2px; }
.shop .list.search .tile { grid-template-columns: 40px 1fr auto; align-items: center; gap: 10px; padding: 3px 8px; font-size: 13px; }
.shop .list.search .tile .nm { display: block; justify-self: start; color: ${UI.text}; }
.shop .detail { flex: 1; min-width: 0; padding: 8px 14px 12px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: ${UI.gold} transparent; }
.shop .into { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 12px; color: ${UI.textDim}; }
.shop .into b { width: 100%; font-weight: 400; }
.shop .into .tile { padding: 0; }
.shop .tree { margin-top: 8px; padding-bottom: 10px; border-bottom: 1px solid ${UI.gold}; }
.shop .node { display: flex; flex-direction: column; align-items: center; position: relative; }
.shop .node > .tile { padding: 0 1px; color: ${UI.coin}; }
.shop .node > .tile.owned, .shop .node > .tile.used { color: #7fd08a; }
.shop .node > .tile.used .icon { opacity: 0.45; }
.shop .kids { display: flex; position: relative; margin-top: 7px; padding-top: 9px; }
.shop .kids::before { content: ''; position: absolute; left: calc(50% - 1px); top: -6px; height: 7px; border-left: 2px solid ${UI.gold}; }
.shop .kids > .node { padding: 0 3px; }
.shop .kids.top > .node { min-width: 72px; }
.shop .kids > .node::before { content: ''; position: absolute; top: -9px; left: 0; right: 0; border-top: 2px solid ${UI.gold}; }
.shop .kids > .node:first-child::before { left: calc(50% - 1px); }
.shop .kids > .node:last-child::before { right: calc(50% - 1px); }
.shop .kids > .node::after { content: ''; position: absolute; top: -9px; height: 9px; left: calc(50% - 1px); border-left: 2px solid ${UI.gold}; }
.shop .title { display: flex; align-items: center; gap: 12px; margin: 12px 0 8px; }
.shop .title b { display: block; font: ${uiFont(17, 700)}; color: #f0e6d2; }
.shop .title .cost { color: ${UI.coin}; }
.shop .title s { margin-left: 6px; color: #7d745c; }
.shop .title .more { font-size: 12px; color: ${UI.textDim}; }
.shop button.aim { margin-bottom: 8px; padding: 5px 9px; font: ${uiFont(12, 600)}; color: ${UI.textDim}; background: none; border: 1px solid ${UI.gold}; border-radius: 0; cursor: pointer; }
.shop button.aim:hover { color: #f0e6d2; border-color: ${UI.goldBright}; }
.shop button.aim.on { color: #f0e6d2; background: #3a2f18; border-color: ${UI.goldBright}; }
.shop .node > .tile.next .icon { border-color: #5cc4d8; box-shadow: 0 0 0 2px #5cc4d8; }
.shop button.buy small { display: block; font: ${uiFont(11)}; color: #bfe8f0; }
.shop button.buy small:empty { display: none; }
.shop .stats { line-height: 1.65; color: #cfe0c8; }
.shop .effects { margin-top: 6px; line-height: 1.55; }
.shop .effects div { margin-bottom: 4px; }
.shop .effects b { color: ${UI.coin}; }
.shop .foot { height: 62px; flex: none; display: flex; align-items: center; gap: 5px; padding: 0 16px; border-top: 1px solid ${UI.gold}; }
.shop .slot { position: relative; width: 40px; height: 40px; background: ${UI.slot}; border: 1px solid ${UI.slotEdge}; cursor: pointer; }
.shop .slot .icon { margin: -1px; }
.shop .slot.selected { outline: 2px solid ${UI.coin}; }
.shop .slot .badge { position: absolute; right: 2px; bottom: 0; font: ${uiFont(12, 700)}; color: #fff; text-shadow: 0 0 3px #000, 0 0 3px #000, 0 1px 2px #000; }
.shop button.act { margin-left: 7px; padding: 9px 14px; font: ${uiFont(13, 600)}; color: #d8c9a0; background: #121e2b; border: 1px solid ${UI.gold}; border-radius: 0; cursor: pointer; }
.shop button.act:hover:enabled { border-color: ${UI.goldBright}; color: #fff; }
.shop button.act:disabled { opacity: 0.45; cursor: default; }
.shop .hint { margin-left: 10px; font-size: 10.5px; line-height: 1.5; color: #8a8068; }
.shop .gold { margin-left: auto; display: flex; align-items: center; gap: 7px; font: ${uiFont(18, 700)}; color: ${UI.coin}; }
.shop .gold::before { content: ''; width: 13px; height: 13px; border-radius: 7px; background: radial-gradient(circle at 35% 30%, #fff3b0, #d19a28); }
.shop button.buy { min-width: 150px; height: 44px; margin-left: 14px; padding: 0 16px; font: ${uiFont(15, 700)}; color: #e8fbff; background: linear-gradient(#1f6f86, #0d3a4c); border: 2px solid #5cc4d8; border-radius: 0; cursor: pointer; }
.shop button.buy:hover:enabled { background: linear-gradient(#2a8aa5, #114a60); }
.shop button.buy:disabled { font-size: 12.5px; font-weight: 500; color: ${UI.textDim}; background: #161e28; border-color: ${UI.slotEdge}; cursor: default; }
`;

const REASONS = { range: '진영에서만 살 수 있어요', gold: '골드가 부족해요', slots: '아이템 칸이 가득 찼어요', boots: '장화는 하나만 살 수 있어요', unique: '이미 갖고 있어요', group: '겹치는 효과가 있어요', noItem: '살 수 없어요', level: '9레벨부터 살 수 있어요', melee: '원거리 챔피언만 살 수 있어요', full: '더 가질 수 없어요' };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** 값이 바뀔 때만 글자를 바꾼다 */
function setText(e, text) {
  if (e.textContent !== text) e.textContent = text;
}

/** size 크기의 그림판. 고해상도 화면에서도 또렷하게 두 배로 그린다 */
function canvasOf(size, paint) {
  const c = el('canvas');
  c.width = c.height = size * 2;
  c.style.width = c.style.height = `${size}px`;
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);
  paint(ctx);
  return c;
}

/** 아이템 그림 칸 (테두리 포함 size + 2) */
function iconOf(id, size) {
  const icon = el('div', getItem(id).tier === 'legendary' ? 'icon leg' : 'icon');
  icon.appendChild(canvasOf(size, (ctx) => drawIcon(ctx, itemIcon(id), 0, 0, size)));
  return icon;
}

/**
 * @param {{ onInput: (input: object) => void }} opts
 * @returns {{ toggle: () => void, close: () => void, isOpen: () => boolean, update: (me: object|null, map: object) => void }}
 */
export function createShop({ onInput }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  let selected = Number(Object.keys(ITEMS)[0]);
  let selectedSlot = null; // 내 아이템 칸에서 골랐으면 그 칸 번호
  let detailFor = null; // 지금 오른쪽에 그려 둔 아이템
  let me = null;
  let map = null;
  const tiles = []; // 목록과 띠의 칸 [{ id, node, price }]
  let intoTiles = []; // 오른쪽 상위 아이템
  let tree = null; // 오른쪽 조합 트리 { id, node, price, kids }

  const root = el('div', 'shop');
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  const buy = (id) => {
    if (me && buyPlan(me, id, map).items.length) onInput({ type: 'buy', itemId: id });
  };
  const select = (id, slot = null) => {
    selected = id;
    selectedSlot = slot;
    refresh();
  };

  // 목표 아이템: 사거나, 새 게임이 시작되면 풀린다
  let goal = null; // 아이템 번호
  let goalOwned = 0; // 정할 때 갖고 있던 개수
  let lastTime = 0;
  const countOf = (id) => me.items.filter((i) => i === id).length;
  const canAim = (id) => getItem(id).tier !== 'consumable' && !(getItem(id).tier === 'legendary' && me.items.includes(id));
  const setGoal = (id) => {
    goal = id;
    goalOwned = id ? countOf(id) : 0;
  };

  // 더블클릭 구매: 첫 클릭으로 오른쪽 트리가 바뀌어 다른 칸이 그 자리에 와도, 처음 누른 아이템을 산다
  let lastClick = null; // { id, x, y, time }
  root.addEventListener('mousedown', (e) => {
    const c = lastClick;
    lastClick = null;
    if (!c || e.button !== 0 || performance.now() - c.time > DOUBLE_CLICK || Math.hypot(e.clientX - c.x, e.clientY - c.y) > 6) return;
    e.stopPropagation();
    buy(c.id);
  }, true);

  function makeTile(id, size, { named = false } = {}) {
    const node = el('div', 'tile');
    const price = el('div');
    node.append(iconOf(id, size));
    if (named) node.append(el('div', 'nm', getItem(id).name));
    node.append(price);
    node.title = getItem(id).name;
    node.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        lastClick = { id, x: e.clientX, y: e.clientY, time: performance.now() };
        select(id);
      } else if (e.button === 2) buy(id);
    });
    return { id, node, price };
  }
  const idsOf = (tier) => Object.keys(ITEMS).map(Number).filter((id) => ITEMS[id].tier === tier && !ITEMS[id].hidden).sort((a, b) => ITEMS[a].cost - ITEMS[b].cost);
  const tierLabel = Object.fromEntries(ITEM_TIERS);

  // 왼쪽 띠: 물약·장화
  const side = el('div', 'side panel');
  for (const tier of SIDE_TIERS) {
    side.appendChild(el('h3', '', tierLabel[tier]));
    for (const id of idsOf(tier)) {
      const t = makeTile(id, 28);
      tiles.push(t);
      side.appendChild(t.node);
    }
  }

  // 위쪽: 이름, 살 수 있는지, 검색, 닫기
  const head = el('div', 'head');
  const where = el('span', 'where');
  const search = el('input');
  search.placeholder = '이름·초성·줄임말 검색 (ㅈㅇ, ap)';
  search.spellcheck = false;
  search.addEventListener('input', () => applyFilter());
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) search.blur();
  });
  window.addEventListener('mousedown', (e) => {
    if (e.target !== search) search.blur(); // 게임 화면을 누르면 다시 게임 키가 눌리게
  }, true);
  const closeBtn = el('button', 'close', '✕');
  closeBtn.title = '닫기 (Esc)';
  closeBtn.onclick = () => close();
  head.append(el('h2', '', '상점'), where, search, closeBtn);

  // 분류
  let filter = null;
  const filters = el('div', 'filters');
  const filterButtons = ITEM_FILTERS.map(([label, stats, glyph]) => {
    const b = el('button', stats === filter ? 'on' : '');
    if (glyph) b.appendChild(canvasOf(18, (ctx) => drawGlyph(ctx, glyph, 0, 0, 18, UI.goldBright)));
    b.appendChild(el('span', '', label));
    b.onclick = () => {
      filter = stats;
      filterButtons.forEach((o) => o.classList.toggle('on', o === b));
      b.blur();
      applyFilter();
    };
    filters.appendChild(b);
    return b;
  });

  // 등급별 목록. 검색하는 동안은 한 줄에 하나씩 이름과 함께
  const sections = []; // [{ tier, title, grid, tiles }]
  const none = el('div', 'none', '맞는 아이템이 없어요');
  const list = el('div', 'list');
  function applyFilter() {
    const query = search.value.trim();
    let any = false;
    for (const s of sections) {
      let count = 0;
      for (const t of s.tiles) {
        const show = (query || !SIDE_TIERS.includes(s.tier)) && itemMatches(t.id, query, filter);
        t.node.style.display = show ? '' : 'none';
        if (show) count++;
      }
      s.title.style.display = s.grid.style.display = count ? '' : 'none';
      any ||= count > 0;
    }
    list.classList.toggle('search', !!query);
    none.style.display = any ? 'none' : '';
    list.scrollTop = 0;
  }
  for (const [tier, label] of ITEM_TIERS) {
    const section = { tier, title: el('h3', '', label), grid: el('div', 'grid'), tiles: idsOf(tier).map((id) => makeTile(id, 38, { named: true })) };
    tiles.push(...section.tiles);
    section.grid.append(...section.tiles.map((t) => t.node));
    sections.push(section);
    list.append(section.title, section.grid);
  }
  list.appendChild(none);
  applyFilter();

  // 오른쪽: 고른 아이템
  const detail = el('div', 'detail');
  const cost = el('span', 'cost');
  const fullCost = el('s');
  const more = el('span', 'more');
  const stackText = el('div', 'stats');
  const aimBtn = el('button', 'aim');
  aimBtn.onclick = () => {
    setGoal(goal === selected ? null : selected);
    aimBtn.blur();
    refresh();
  };

  function makeNode(id, depth) {
    const { node: tile, price } = makeTile(id, [48, 42][depth] ?? 30);
    const node = el('div', 'node');
    node.appendChild(tile);
    const kids = (getItem(id).from ?? []).map((c) => makeNode(c, depth + 1));
    if (kids.length) {
      const box = el('div', depth === 0 ? 'kids top' : 'kids');
      box.append(...kids.map((k) => k.node));
      node.appendChild(box);
    }
    return { id, node, tile, price, kids };
  }

  /** 고른 것이 바뀔 때만 새로 만든다 */
  function buildDetail() {
    if (detailFor === selected) return;
    detailFor = selected;
    const item = getItem(selected);
    detail.replaceChildren();
    detail.scrollTop = 0;

    const upper = buildsInto(selected);
    const into = el('div', 'into');
    into.appendChild(el('b', '', upper.length ? '상위 아이템' : '상위 아이템 · 없음'));
    intoTiles = upper.map((id) => makeTile(id, 26));
    for (const t of intoTiles) {
      t.price.remove();
      into.appendChild(t.node);
    }

    tree = makeNode(selected, 0);
    const treeBox = el('div', 'tree');
    treeBox.appendChild(tree.node);

    const title = el('div', 'title');
    const text = el('div');
    text.append(el('b', '', item.name), cost, fullCost, more);
    title.append(iconOf(selected, 46), text);

    const lines = itemStatLines(selected);
    const count = Object.keys(item.stats ?? {}).length; // 앞쪽은 능력치, 나머지는 효과 설명
    const stats = el('div', 'stats');
    stats.append(...lines.slice(0, count).map((line) => el('div', '', line)));
    const effects = el('div', 'effects');
    for (const line of lines.slice(count)) {
      const [, label, rest] = line.match(/^(\[[^\]]+\]|[^:.(]{1,12}:)(.*)$/s) ?? [null, '', line]; // "주문 검:" 같은 앞머리는 금색
      const row = el('div');
      if (label) row.appendChild(el('b', '', label));
      row.append(rest);
      effects.appendChild(row);
    }
    detail.append(into, treeBox, title, aimBtn, stats, stackText, effects);
  }

  /** 트리의 가격과 가진 재료 표시. 재료를 쓰는 순서는 purchasePlan과 같다 */
  function refreshTree(buying) {
    const next = [...buying]; // 구매를 누르면 살 재료
    const left = [...me.items];
    const walk = (n, state) => {
      if (state === 'need') {
        const slot = left.indexOf(n.id);
        if (slot >= 0) {
          left[slot] = 0;
          state = 'owned';
        }
      }
      const below = n.kids.reduce((sum, k) => sum + walk(k, state === 'need' || state === 'root' ? 'need' : 'used'), 0);
      const price = combineCost(n.id) + below;
      n.tile.classList.toggle('owned', state === 'owned');
      n.tile.classList.toggle('used', state === 'used');
      const at = state === 'need' ? next.indexOf(n.id) : -1;
      if (at >= 0) next.splice(at, 1);
      n.tile.classList.toggle('next', at >= 0);
      setText(n.price, state === 'owned' ? '보유' : state === 'used' ? '' : String(price));
      return state === 'owned' || state === 'used' ? 0 : price;
    };
    walk(tree, 'root');
  }

  // 아래쪽: 내 아이템, 판매, 되돌리기, 골드, 구매
  const foot = el('div', 'foot');
  const slots = [];
  const sell = (slot) => {
    const id = me?.items[slot];
    if (id && canShop(me, map)) onInput({ type: 'sell', slot, itemId: id });
  };
  for (let i = 0; i < SHOP.slots; i++) {
    const node = el('div', 'slot');
    node.addEventListener('mousedown', (e) => {
      if (!me?.items[i]) return;
      if (e.button === 0) select(me.items[i], i);
      else if (e.button === 2) sell(i);
    });
    slots.push({ node, id: null, badge: el('span', 'badge') });
    foot.appendChild(node);
  }
  /** 판매 버튼이 팔 칸: 고른 칸, 목록에서 골랐으면 그 아이템이 있는 첫 칸. 없으면 -1 */
  const sellSlot = () => (selectedSlot !== null && me.items[selectedSlot] === selected ? selectedSlot : me.items.indexOf(selected));
  const button = (cls, text, onClick) => {
    const b = el('button', cls, text);
    b.onclick = () => {
      onClick();
      b.blur(); // Space(카메라)가 버튼을 다시 누르지 않게
    };
    return b;
  };
  const sellBtn = button('act', '판매', () => me && sell(sellSlot()));
  const undoBtn = button('act', '되돌리기', () => onInput({ type: 'undo' }));
  const buyBtn = button('buy', '', () => buy(selected));
  const buyLabel = el('span');
  const buyParts = el('small');
  buyBtn.append(buyLabel, buyParts);
  const gold = el('span', 'gold');
  const hint = el('div', 'hint');
  hint.innerHTML = '우클릭·더블클릭: 구매<br>내 아이템 우클릭: 판매';
  foot.append(sellBtn, undoBtn, hint, gold, buyBtn);

  const body = el('div', 'body');
  body.append(filters, list, detail);
  const win = el('div', 'win panel');
  win.append(head, body, foot);
  root.append(side, win);
  document.body.appendChild(root);

  /** 하단 HUD와 스킬 "+" 버튼을 가리지 않는 크기로. 낮은 창에서는 목록이 짧아지고, 더 작으면 전체를 줄인다 */
  let sizeKey = '';
  function fit() {
    const key = `${window.innerWidth}x${window.innerHeight}`;
    if (key === sizeKey) return;
    sizeKey = key;
    const room = window.innerHeight - HUD_TOP * hudLayout(window.innerWidth, window.innerHeight).scale - EDGE - 6;
    const h = Math.min(MAX_H, Math.max(MIN_H, room));
    const scale = Math.min(1, room / h, (window.innerWidth - EDGE * 2) / (SIDE_W + GAP + WIN_W));
    side.style.height = win.style.height = `${h}px`;
    root.style.transform = scale < 1 ? `scale(${scale})` : '';
  }

  function refreshTile(t) {
    const owned = me.items.includes(t.id);
    setText(t.price, String(purchasePlan(me.items, t.id).cost));
    t.node.classList.toggle('can', !buyBlockReason(me, t.id, map));
    t.node.classList.toggle('owned', owned);
    t.node.classList.toggle('selected', t.id === selected);
  }

  function refresh() {
    if (!me) return;
    fit();
    buildDetail();
    const plan = buyPlan(me, selected, map);
    const parts = plan.items[0] !== selected ? plan.items : []; // 재료만 살 때
    refreshTree(parts);
    const inShop = canShop(me, map);
    setText(gold, Math.floor(me.gold ?? 0).toLocaleString('en-US'));
    setText(where, inShop ? '구매할 수 있어요' : '진영으로 돌아가면 살 수 있어요');
    where.classList.toggle('ok', inShop);
    tiles.forEach(refreshTile);
    intoTiles.forEach(refreshTile);

    const item = getItem(selected);
    const price = purchasePlan(me.items, selected).cost;
    setText(cost, `${price} 골드`);
    setText(fullCost, price < item.cost ? String(item.cost) : '');
    setText(more, `${item.from ? ` · 조합 ${combineCost(selected)}` : ''} · 판매 ${sellPrice(selected)}`);
    setText(stackText, item.takedown || item.effects?.reap || item.stacking ? `지금 ${Math.round(Math.min(item.stacking?.max ?? Infinity, me.itemStacks?.[item.stacking?.key ?? selected] ?? 0))}번` : '');
    buyBtn.disabled = !!plan.reason;
    setText(buyLabel, plan.reason ? REASONS[plan.reason] : parts.length ? '재료 구매' : '구매');
    setText(buyParts, parts.length ? `${getItem(parts[0]).name}${parts.length > 1 ? ` 외 ${parts.length - 1}개` : ''} · ${plan.cost}` : '');
    aimBtn.style.display = canAim(selected) ? '' : 'none';
    aimBtn.classList.toggle('on', goal === selected);
    setText(aimBtn, goal === selected ? '★ 목표 아이템 (해제)' : '☆ 목표로 정하기');

    const selling = sellSlot();
    slots.forEach((s, i) => {
      const id = me.items[i];
      if (s.id !== id) {
        s.id = id;
        s.node.replaceChildren();
        if (id) s.node.append(iconOf(id, 38), s.badge);
      }
      setText(s.badge, id ? String(itemBadge(me, id)?.count ?? '') : '');
      s.node.classList.toggle('selected', i === selling);
      const title = id ? `${getItem(id).name} (판매 ${sellPrice(id)})` : '';
      if (s.node.title !== title) s.node.title = title;
    });
    sellBtn.disabled = selling < 0 || !inShop;
    undoBtn.disabled = !canUndoShop(me, map);
  }

  const isOpen = () => root.classList.contains('open');
  function close() {
    search.blur();
    root.classList.remove('open');
  }
  return {
    isOpen,
    close,
    toggle() {
      root.classList.toggle('open');
      refresh();
    },
    /** 목표 아이템과 모은 정도 (하단 HUD가 그린다). 없으면 null */
    goal() {
      if (!me || !goal) return null;
      const lack = Math.max(0, purchasePlan(me.items, goal).cost - (me.gold ?? 0));
      return { id: goal, progress: 1 - lack / getItem(goal).cost };
    },
    clearGoal() {
      goal = null;
    },
    /** 상점을 열고 목표 아이템을 보여 준다 */
    showGoal() {
      if (!me || !goal) return;
      root.classList.add('open');
      select(goal);
    },
    /** 매 프레임: 내 최신 상태로 갱신. me가 없으면(게임 화면이 아니면) 닫는다 */
    update(player, gameMap, time = 0) {
      me = player;
      map = gameMap;
      if (!me || time < lastTime - 1 || (goal && countOf(goal) > goalOwned)) goal = null;
      lastTime = time;
      if (!me) close();
      else if (isOpen()) refresh();
    },
  };
}
