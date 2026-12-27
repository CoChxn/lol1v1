// 상점 창: P 키나 아래쪽 골드·아이템 칸 클릭으로 화면 왼쪽에 열고 닫는다.
// - 아이템 좌클릭: 오른쪽에 능력치·조합식, 우클릭: 바로 구매. 내 아이템 칸 우클릭: 판매
// - 게임은 계속 진행되고, 창이 열려 있어도 이동·스킬 등 게임 조작은 그대로 된다
// - 어디서든 열어 볼 수 있지만, 사고팔기는 진영 안이나 죽어 있을 때만 (판정은 shared/items.js)
// - 위쪽: 이름 검색과 능력치 분류. 검색칸에 글자를 치는 동안은 게임 키가 눌리지 않고, Enter나 검색칸 밖을 누르면 끝난다
// - Esc는 설정 창만 연다. 닫기: P, ✕
// 아이템 칸(DOM)은 한 번만 만들고 매 프레임 모습만 바꾼다 (누르는 도중에 칸이 새로 만들어지지 않게)
import { ITEMS, ITEM_TIERS, SHOP, getItem, purchasePlan, combineCost, buyBlockReason, canShop, canUndoShop, sellPrice, buildsInto } from '@lol1v1/shared';
import { itemShort, itemColor, itemStatLines, itemMatches, ITEM_FILTERS } from '../render/itemIcon.js';

const CSS = `
.shop { position: fixed; left: 10px; top: 118px; z-index: 15; width: 610px; max-width: calc(100vw - 20px); height: min(560px, calc(100vh - 250px)); min-height: 300px;
  display: none; flex-direction: column; box-sizing: border-box; padding: 10px 12px; background: rgb(12, 16, 22); color: #dde;
  font: 13px sans-serif; border: 1px solid #8a7a50; border-radius: 8px; user-select: none; }
.shop.open { display: flex; }
.shop .head { display: flex; align-items: center; gap: 12px; margin-bottom: 6px; }
.shop .head h2 { margin: 0; font-size: 17px; color: #f0e6c8; }
.shop .head .gold { font-weight: bold; font-size: 15px; color: #ffd84a; }
.shop .head .where { flex: 1; font-size: 12px; color: #f0a070; }
.shop .head .where.ok { color: #7fd08a; }
.shop .close { background: none; border: none; color: #aab; font-size: 18px; cursor: pointer; padding: 2px 6px; }
.shop .body { flex: 1; display: flex; gap: 12px; min-height: 0; }
.shop .list { flex: 1; overflow-y: auto; }
.shop h3 { margin: 6px 0 4px; font-size: 12px; color: #b8a878; }
.shop .find { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
.shop .find input { width: 120px; box-sizing: border-box; padding: 4px 8px; font: 12px sans-serif; color: #fff; background: #1a1f28; border: 1px solid #3a3f4a; border-radius: 4px; }
.shop .find button { padding: 4px 7px; font: 12px sans-serif; color: #aab; background: #1a1f28; border: 1px solid #3a3f4a; border-radius: 4px; cursor: pointer; }
.shop .find button.on { color: #ffd84a; border-color: #ffd84a; }
.shop .none { display: none; color: #99a; padding: 12px 4px; }
.shop .grid { display: flex; flex-wrap: wrap; gap: 6px; }
.shop .tile { width: 52px; text-align: center; cursor: pointer; font-size: 11px; color: #889; }
.shop .icon { width: 40px; height: 40px; margin: 0 auto 2px; box-sizing: border-box; border: 2px solid #3a3f4a; border-radius: 4px; color: #fff;
  font: bold 14px/36px sans-serif; text-align: center; opacity: 0.5; }
.shop .tile.can { color: #ffd84a; }
.shop .tile.can .icon, .shop .slot .icon, .shop .tile.owned .icon { opacity: 1; }
.shop .tile.owned .icon { border-color: #7fd08a; }
.shop .tile.selected .icon { border-color: #ffd84a; }
.shop .tile:hover .icon { border-color: #fff; }
.shop .detail { width: 210px; overflow-y: auto; border-left: 1px solid #2a303c; padding-left: 12px; }
.shop .detail .name { font-size: 15px; font-weight: bold; color: #f0e6c8; margin: 2px 0 4px; }
.shop .detail .price { color: #ffd84a; margin-bottom: 6px; line-height: 1.5; }
.shop .detail .stats { line-height: 1.6; margin-bottom: 6px; }
.shop button.act { width: 100%; margin-top: 8px; padding: 8px; font: bold 13px sans-serif; color: #fff; background: #2d5a96;
  border: 1px solid #4a7cc0; border-radius: 6px; cursor: pointer; }
.shop button.act:disabled { background: #252b36; border-color: #3a404c; color: #99a; cursor: default; }
.shop .foot { display: flex; align-items: center; gap: 6px; border-top: 1px solid #2a303c; margin-top: 8px; padding-top: 8px; }
.shop .slot { width: 40px; height: 40px; border: 1px solid #3a3f4a; border-radius: 4px; background: #1a1f28; cursor: pointer; }
.shop .slot .icon { margin: 0; }
.shop .foot button.act { width: auto; margin: 0 0 0 8px; padding: 8px 12px; }
.shop .foot .hint { font-size: 11px; color: #99a; line-height: 1.5; margin-left: auto; text-align: right; }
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

/**
 * @param {{ onInput: (input: object) => void }} opts
 * @returns {{ toggle: () => void, close: () => void, isOpen: () => boolean, update: (me: object|null, map: object) => void }}
 */
export function createShop({ onInput }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  let selected = Number(Object.keys(ITEMS)[0]);
  let detailFor = null; // 지금 오른쪽에 그려 둔 아이템
  let me = null;
  let map = null;
  const tiles = []; // [{ id, node, price }] 목록과 오른쪽 조합식의 칸

  const root = el('div', 'shop');
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  const head = el('div', 'head');
  const gold = el('span', 'gold');
  const where = el('span', 'where');
  const closeBtn = el('button', 'close', '✕');
  closeBtn.title = '닫기 (P)';
  closeBtn.onclick = () => close();
  head.append(el('h2', '', '상점'), gold, where, closeBtn);

  const buy = (id) => {
    if (me && !buyBlockReason(me, id, map)) onInput({ type: 'buy', itemId: id });
  };

  function makeTile(id) {
    const node = el('div', 'tile');
    const icon = el('div', 'icon', itemShort(id));
    icon.style.background = itemColor(id);
    const price = el('div');
    node.append(icon, price);
    node.title = getItem(id).name;
    node.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        selected = id;
        refresh();
      } else if (e.button === 2) buy(id);
    });
    return { id, node, price };
  }

  // 검색과 분류
  let filter = null;
  const find = el('div', 'find');
  const search = el('input');
  search.placeholder = '아이템 검색';
  search.addEventListener('input', () => applyFilter());
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) search.blur();
  });
  window.addEventListener('mousedown', (e) => {
    if (e.target !== search) search.blur(); // 게임 화면을 누르면 다시 게임 키가 눌리게
  }, true);
  find.appendChild(search);
  const filterButtons = ITEM_FILTERS.map(([label, stats]) => {
    const b = el('button', stats === filter ? 'on' : '', label);
    b.onclick = () => {
      filter = stats;
      filterButtons.forEach((o) => o.classList.toggle('on', o === b));
      b.blur();
      applyFilter();
    };
    find.appendChild(b);
    return b;
  });

  const sections = []; // [{ title, grid, tiles }]
  const none = el('div', 'none', '맞는 아이템이 없어요');
  function applyFilter() {
    let any = false;
    for (const s of sections) {
      let count = 0;
      for (const t of s.tiles) {
        const show = itemMatches(t.id, search.value, filter);
        t.node.style.display = show ? '' : 'none';
        if (show) count++;
      }
      s.title.style.display = s.grid.style.display = count ? '' : 'none';
      any ||= count > 0;
    }
    none.style.display = any ? 'none' : 'block';
  }

  const list = el('div', 'list');
  for (const [tier, label] of ITEM_TIERS) {
    const grid = el('div', 'grid');
    const ids = Object.keys(ITEMS).map(Number).filter((id) => ITEMS[id].tier === tier && !ITEMS[id].hidden).sort((a, b) => ITEMS[a].cost - ITEMS[b].cost);
    const section = { title: el('h3', '', label), grid, tiles: ids.map(makeTile) };
    for (const t of section.tiles) {
      tiles.push(t);
      grid.appendChild(t.node);
    }
    sections.push(section);
    list.append(section.title, grid);
  }
  list.appendChild(none);
  const listTiles = tiles.length;

  const detail = el('div', 'detail');
  const stackText = el('div', 'stats');
  const priceText = el('div', 'price');
  const buyBtn = el('button', 'act');
  buyBtn.onclick = () => {
    buy(selected);
    buyBtn.blur(); // Space(카메라)가 버튼을 다시 누르지 않게
  };

  /** 오른쪽: 고른 아이템의 이름·능력치·조합식 (고른 것이 바뀔 때만 새로 만든다) */
  function buildDetail() {
    if (detailFor === selected) return;
    detailFor = selected;
    tiles.length = listTiles;
    detail.replaceChildren();
    const stats = el('div', 'stats');
    for (const line of itemStatLines(selected)) stats.appendChild(el('div', '', line));
    detail.append(el('div', 'name', getItem(selected).name), priceText, stats, stackText);
    const section = (label, ids) => {
      if (!ids.length) return;
      const grid = el('div', 'grid');
      for (const id of ids) {
        const t = makeTile(id);
        tiles.push(t);
        grid.appendChild(t.node);
      }
      detail.append(el('h3', '', label), grid);
    };
    detail.appendChild(buyBtn);
    section('재료', getItem(selected).from ?? []);
    section('상위 아이템', buildsInto(selected));
  }

  const foot = el('div', 'foot');
  const slots = [];
  for (let i = 0; i < SHOP.slots; i++) {
    const node = el('div', 'slot');
    node.addEventListener('mousedown', (e) => {
      const id = me?.items[i];
      if (!id) return;
      if (e.button === 0) {
        selected = id;
        refresh();
      } else if (e.button === 2 && canShop(me, map)) onInput({ type: 'sell', slot: i, itemId: id });
    });
    slots.push({ node, id: null });
    foot.appendChild(node);
  }
  const undoBtn = el('button', 'act', '되돌리기');
  undoBtn.onclick = () => {
    onInput({ type: 'undo' });
    undoBtn.blur();
  };
  const hint = el('div', 'hint');
  hint.innerHTML = '좌클릭: 정보 · 우클릭: 구매<br>내 아이템 우클릭: 판매';
  foot.append(undoBtn, hint);

  const body = el('div', 'body');
  body.append(list, detail);
  root.append(head, find, body, foot);
  document.body.appendChild(root);

  function refresh() {
    if (!me) return;
    buildDetail();
    const inShop = canShop(me, map);
    setText(gold, `${Math.floor(me.gold ?? 0)} 골드`);
    setText(where, inShop ? '구매할 수 있어요' : '진영으로 돌아가면 살 수 있어요');
    where.classList.toggle('ok', inShop);
    for (const t of tiles) {
      setText(t.price, String(purchasePlan(me.items, t.id).cost));
      t.node.classList.toggle('can', !buyBlockReason(me, t.id, map));
      t.node.classList.toggle('owned', me.items.includes(t.id));
      t.node.classList.toggle('selected', t.id === selected);
    }
    const item = getItem(selected);
    const { cost } = purchasePlan(me.items, selected);
    const lines = [cost < item.cost ? `${cost} 골드 (총 ${item.cost})` : `${item.cost} 골드`];
    if (item.from) lines.push(`조합 비용 ${combineCost(selected)}`);
    lines.push(`판매 ${sellPrice(selected)}`);
    setText(priceText, lines.join(' · '));
    setText(stackText, item.takedown || item.effects?.reap || item.stacking ? `지금 ${Math.round(Math.min(item.stacking?.max ?? Infinity, me.itemStacks?.[item.stacking?.key ?? selected] ?? 0))}번` : '');
    const reason = buyBlockReason(me, selected, map);
    buyBtn.disabled = !!reason;
    setText(buyBtn, reason ? REASONS[reason] : '구매');
    slots.forEach((s, i) => {
      const id = me.items[i];
      if (s.id !== id) {
        s.id = id;
        s.node.replaceChildren();
        if (id) {
          const icon = el('div', 'icon', itemShort(id));
          icon.style.background = itemColor(id);
          s.node.appendChild(icon);
        }
      }
      const title = id ? `${getItem(id).name}${getItem(id).stackable ? ` ${me.itemCharges?.[id] ?? 1}개` : ''} (판매 ${sellPrice(id)})` : '';
      if (s.node.title !== title) s.node.title = title;
    });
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
    /** 매 프레임: 내 최신 상태로 갱신. me가 없으면(게임 화면이 아니면) 닫는다 */
    update(player, gameMap) {
      me = player;
      map = gameMap;
      if (!me) close();
      else if (isOpen()) refresh();
    },
  };
}
