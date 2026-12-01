import { BOARD_SIZE, CUSTOM_LIMITS, DEFAULT_CUSTOM, MODES, RanchGame, TILE_NAMES, countTiles, customConfig } from './game.js';
import { createEffects } from './effects.js';

const select = (id) => document.getElementById(id);
const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  if (tag === 'button') element.type = 'button';
  return element;
};
const play = select('play');
const board = select('board');
const lobby = select('lobby');
const reserves = select('reserves');
const slots = select('slots');
const trough = select('trough');
const result = select('result');
const custom = select('custom');
const form = select('custom-form');
const effects = createEffects(select('air'), select('spark'));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const toolInfo = [
  ['undo', '回头草', '撤回最近一张棋盘木牌'],
  ['move', '赶出圈', '把食槽第一张牌移回场地'],
  ['shuffle', '翻草垛', '打乱未选木牌的图案'],
  ['broke', '牛角顶', '强制选入一组同款棋盘木牌'],
  ['sun', '晒太阳', '下一张可以选被压住的木牌'],
  ['peek', '牛眼看', '开关备牌堆的透视预览'],
];
const labels = {
  slotNum: '食槽容量', composeNum: '合成所需牌数', typeNum: '图案种类', levelNum: '叠牌层数',
  levelBlockNum: '每层牌数', borderStep: '边界收缩步长', reserveAreas: '备牌堆数量', reserveSize: '每堆备牌数',
};

let game;
let mode;
let epoch = 0;
let busy = false;
let combo = 0;
let muted = readPref('niu-muted') === '1';
const tileNodes = new Map();
const tools = new Map();

function readPref(key) { try { return localStorage.getItem(key); } catch { return null; } }
function writePref(key, value) { try { localStorage.setItem(key, value); } catch {} }

const liveSite = ['www.jayzzhang.online', 'jayzzhang.online', 'jay-z-zhang.github.io'].includes(location.hostname)
  && new URLSearchParams(location.search).get('preview') !== '1';
if (liveSite) {
  const analytics = make('script');
  analytics.src = '/js/jz-analytics.js';
  document.head.append(analytics);
}
function track(action, value) { if (liveSite) window.jzTrack?.(`niu_${action}`, value); }

function sprite(element, index, cols = 6, rows = 4) {
  element.style.setProperty('--icon-x', `${(index % cols) * 100 / (cols - 1)}%`);
  element.style.setProperty('--icon-y', `${Math.floor(index / cols) * 100 / (rows - 1)}%`);
  return element;
}

function face(tile, interactive = false) {
  const element = make(interactive ? 'button' : 'div', interactive ? 'tile' : 'slot-tile');
  element.append(make('span', 'glyph'));
  if (!interactive) element.setAttribute('role', 'img');
  labelTile(element, tile);
  return element;
}

function labelTile(element, tile) {
  if (element.dataset.type === String(tile.type)) return;
  element.dataset.type = tile.type;
  element.setAttribute('aria-label', TILE_NAMES[tile.type]);
  sprite(element.firstElementChild, tile.type);
}

function paintField() {
  const fragment = document.createDocumentFragment();
  const activeElement = document.activeElement;
  for (const tile of game.field) {
    let element = tileNodes.get(tile.id);
    if (tile.status !== 'field') {
      if (element) element.hidden = true;
      continue;
    }
    if (!element) {
      element = face(tile, true);
      element.dataset.id = tile.id;
      tileNodes.set(tile.id, element);
      fragment.append(element);
    }
    labelTile(element, tile);
    element.style.left = `${tile.x * 100 / BOARD_SIZE}%`;
    element.style.top = `${tile.y * 4}%`;
    element.style.zIndex = tile.level * (game.total + 1) + tile.id;
    element.hidden = false;
    const blocked = !game.sun && game.blocked(tile);
    element.classList.toggle('blocked', blocked);
    if (blocked) element.setAttribute('aria-disabled', 'true');
    else element.removeAttribute('aria-disabled');
    element.tabIndex = blocked ? -1 : 0;
  }
  board.append(fragment);
  if (board.contains(activeElement) && activeElement.hidden) {
    const target = board.querySelector('.tile:not([hidden]):not([aria-disabled])') || select('round-title');
    target.focus({preventScroll: true});
  }
}

function paintReserves() {
  const groupInFocus = document.activeElement.closest('.reserve')?.dataset.group;
  const previews = make('div', 'reserve-previews');
  previews.setAttribute('role', 'region');
  previews.setAttribute('aria-label', '备牌透视');
  previews.tabIndex = 0;
  reserves.replaceChildren(...game.reserves.flatMap((pile, index) => {
    if (!pile.length) return [];
    const group = make('div', 'reserve');
    group.dataset.group = index;
    const stack = make('div', 'reserve-stack');
    if (pile.length > 1) stack.append(make('div', 'deck-back'));
    const top = face(pile[0], true);
    top.dataset.id = pile[0].id;
    stack.append(top);
    group.append(stack, make('span', 'reserve-count', `×${pile.length}`));
    top.setAttribute('aria-label', `备牌堆 ${index + 1}，剩余 ${pile.length} 张：${TILE_NAMES[pile[0].type]}`);
    if (game.peek && pile.length > 1) {
      const preview = make('div', 'reserve-preview');
      preview.append(make('span', 'preview-label', `备牌 ${index + 1}`));
      const icons = make('div', 'preview-icons');
      for (const tile of pile.slice(1)) {
        const icon = sprite(make('span', 'glyph'), tile.type);
        icon.setAttribute('role', 'img');
        icon.setAttribute('aria-label', TILE_NAMES[tile.type]);
        icons.append(icon);
      }
      preview.append(icons);
      previews.append(preview);
    }
    return [group];
  }));
  reserves.hidden = !reserves.childElementCount;
  if (previews.childElementCount) reserves.append(previews);
  if (groupInFocus !== undefined) {
    const target = reserves.querySelector(`[data-group="${groupInFocus}"] button`) || select('round-title');
    target.focus({preventScroll: true});
  }
}

function paintSlots(visible = game.tray, skipIndex = -1) {
  [...slots.children].forEach((slot, index) => {
    if (!visible[index] || index === skipIndex) slot.replaceChildren();
    else if (slot.firstElementChild?.dataset.type !== String(visible[index].type)) slot.replaceChildren(face(visible[index]));
  });
}

function paintHud() {
  const { cleared, total, tray, config, sun, peek } = game;
  select('progress-text').textContent = `已消除 ${cleared} / ${total}`;
  select('progress').max = total;
  select('progress').value = cleared;
  select('slot-count').textContent = `${tray.length} / ${config.slotNum}`;
  trough.toggleAttribute('data-danger', tray.length >= config.slotNum - 1);
  play.toggleAttribute('data-sun', sun);
  tools.get('sun').setAttribute('aria-pressed', sun);
  tools.get('peek').setAttribute('aria-pressed', peek);
}

function notice(text) { select('notice').textContent = text; }

function start(nextMode, restarting = false) {
  effects.reset();
  if (result.open) result.close();
  epoch++;
  if (!game && !history.state?.ranchRound) history.pushState({ ranchRound: true }, '');
  game = new RanchGame(nextMode.config);
  mode = nextMode;
  busy = false;
  combo = 0;
  tileNodes.clear();
  board.replaceChildren();
  slots.replaceChildren(...Array.from({length: game.config.slotNum}, () => make('div', 'slot')));
  slots.style.setProperty('--slot-num', game.config.slotNum);
  lobby.hidden = true;
  play.hidden = false;
  document.body.setAttribute('data-playing', '');
  select('round-title').textContent = nextMode.name;
  select('rule').textContent = `凑齐 ${game.config.composeNum} 张同款木牌即可消除。备牌堆只能从最上面拿。`;
  paintField();
  paintReserves();
  paintHud();
  notice('挑一张没被压住的木牌吧。');
  scrollTo(0, 0);
  select('round-title').focus({preventScroll: true});
  effects.motion(board, [{transform: 'translateY(8px) scale(.98)', opacity: .25}, {transform: 'none', opacity: 1}], {duration: 320, easing: 'ease-out'});
  [...board.querySelectorAll('.tile:not(.blocked)')].slice(-18).forEach((tile, index) => {
    effects.motion(tile, [{transform: 'translateY(-8px) rotate(-8deg)'}, {transform: 'none'}], {duration: 270, delay: index * 9, easing: 'ease-out'});
  });
  if (restarting) track('restart', mode.id);
  track('start', mode.id);
}

function goLobby() {
  if (!game) return;
  epoch++;
  game = null;
  effects.reset();
  if (result.open) result.close();
  play.hidden = true;
  lobby.hidden = false;
  document.body.removeAttribute('data-playing');
  select('modes-title').focus({preventScroll: true});
  select('modes-title').scrollIntoView({block: 'nearest'});
}

function backToLobby() {
  if (history.state?.ranchRound) history.back();
  else goLobby();
}

function endRound() {
  const won = game.status === 'won';
  track(won ? 'win' : 'lose', mode.id);
  effects.sound(game.status);
  const art = select('result-art');
  art.src = won ? './art/win.webp' : './art/lose.webp';
  select('result-stamp').textContent = won ? '挑战成功' : '挑战结束';
  select('result-title').textContent = won ? '牧场清空啦！' : '食槽装满了';
  select('result-note').textContent = won ? `你收走了全部 ${game.total} 张木牌。` : `这局消除了 ${game.cleared} / ${game.total} 张木牌。`;
  result.querySelector('.result-effects').replaceChildren();
  result.showModal();
  effects.motion(result, [{transform: 'translateY(16px) scale(.88)', opacity: .2}, {transform: 'translateY(-4px) scale(1.02)', opacity: 1}, {transform: 'none'}], {duration: 310, easing: 'ease-out'});
  if (won) {
    effects.celebrate(result.querySelector('.result-effects'));
    effects.motion(art, [{transform: 'rotate(-7deg) scale(.89)'}, {transform: 'translateY(-10px) rotate(4deg) scale(1.05)'}, {transform: 'none'}], {duration: 510, easing: 'ease-out'});
  } else {
    effects.motion(art, [{transform: 'rotate(-4deg)'}, {transform: 'rotate(4deg)'}, {transform: 'none'}], {duration: 370});
  }
}

async function pick(tile, token, force = false) {
  const node = tile.group === undefined ? tileNodes.get(tile.id) : reserves.querySelector(`[data-id="${tile.id}"]`);
  const from = node?.getBoundingClientRect();
  const before = [...game.tray];
  const action = game.pick(tile, force);
  if (!action) {
    if (node) effects.motion(node, [{transform: 'translateX(-2px)'}, {transform: 'translateX(2px)'}, {transform: 'none'}], {duration: 180, iterations: 2});
    notice('这张木牌还被压着，先拿上面的牌。');
    return false;
  }
  const canAnimate = !reduced.matches && Boolean(from?.width);
  const target = slots.children[action.insertion];
  const destination = target.getBoundingClientRect();
  paintField();
  if (tile.group !== undefined) paintReserves();
  paintHud();
  effects.sound('pick');
  if (canAnimate) {
    paintSlots([...before, tile], action.insertion);
    await effects.fly(face(tile), from, destination);
    if (token !== epoch) return false;
  }
  if (action.match.length) {
    combo++;
    effects.sound('match');
    const rect = slots.getBoundingClientRect();
    const headline = combo > 1 ? `${combo} 连消！` : `${game.config.composeNum} 张消除！`;
    notice(`${headline} 已收走 ${game.cleared} 张。`);
    effects.shout(rect, headline);
    for (const item of action.match) {
      const at = slots.children[item.index].getBoundingClientRect();
      effects.pop(face(item.tile), at);
      effects.burst(at, combo > 1 ? 1.25 : .9);
    }
    effects.motion(trough, [{transform: 'scale(.986)'}, {transform: 'scale(1.018)'}, {transform: 'none'}], {duration: 240});
  } else {
    combo = 0;
    notice(game.tray.length === game.config.slotNum - 1 ? '还剩一格！找能凑成一组的牌，或使用道具。' : `${TILE_NAMES[tile.type]}进食槽了。`);
  }
  paintSlots();
  if (game.status !== 'playing') {
    if (!reduced.matches) {
      await effects.motion(trough, game.status === 'lost'
        ? [{transform: 'translateX(-4px)'}, {transform: 'translateX(4px)'}, {transform: 'none'}]
        : [{opacity: 1}, {opacity: .92}, {opacity: 1}], {duration: 230, iterations: game.status === 'lost' ? 2 : 1});
    }
    if (token === epoch) endRound();
  }
  return true;
}

async function withRound(task) {
  if (!game || busy || game.status !== 'playing') return;
  const token = epoch;
  busy = true;
  try { await task(token); }
  finally { if (token === epoch) busy = false; }
}

async function useTool(id, token) {
  const fieldRect = board.getBoundingClientRect();
  if (id === 'undo' || id === 'move') {
    const action = id === 'undo' ? game.undo() : game.move();
    if (!action) { notice(id === 'undo' ? '还没有可以撤回的棋盘木牌。' : '食槽是空的，没有木牌可移。'); return; }
    const from = slots.children[action.index].getBoundingClientRect();
    paintHud();
    paintSlots();
    paintField();
    const tile = tileNodes.get(action.tile.id);
    tile.style.visibility = 'hidden';
    effects.sound(id);
    track('skill', id);
    notice(id === 'undo' ? '这张木牌回到原位了。' : '食槽第一张木牌移到了场地底部。');
    await effects.fly(face(action.tile), from, tile.getBoundingClientRect(), true);
    tile.style.visibility = '';
    return;
  }
  if (id === 'shuffle') {
    if (!game.shuffleField()) { notice('剩下的木牌太少，无法重洗。'); return; }
    paintField();
    paintReserves();
    effects.burst(fieldRect, 1.2);
    const openTiles = board.querySelectorAll('.tile:not([hidden]):not(.blocked)');
    [...openTiles].slice(0, 28).forEach((tile, index) => effects.motion(tile, [
      {transform: 'scaleX(.35) rotate(-12deg)', filter: 'brightness(1.25)'}, {transform: 'scaleX(1.12) rotate(4deg)'}, {transform: 'none'},
    ], {duration: 310, delay: (index % 12) * 12, easing: 'ease-out'}));
    notice('未选木牌的图案已打乱，位置不变。');
  } else if (id === 'broke') {
    const group = game.breakGroup();
    if (!group.length) { notice('棋盘上没有足够的同款木牌。'); return; }
    track('skill', id);
    effects.sound(id);
    effects.burst(fieldRect, 1.35, ['#ffbc66', '#f7845e', '#fff0a6']);
    effects.motion(board, [{transform: 'translateX(-3px)'}, {transform: 'translateX(3px)'}, {transform: 'none'}], {duration: 175, iterations: 2});
    for (const tile of group) {
      if (token !== epoch || game.status !== 'playing') return;
      await pick(tile, token, true);
    }
    return;
  } else if (id === 'sun') {
    if (game.sun) { notice('晒太阳已生效，下一张可以选被压住的木牌。'); return; }
    game.sun = true;
    paintHud();
    paintField();
    effects.burst(fieldRect, 1.55, ['#fff2a3', '#fffce2', '#ffc04f']);
    notice('阳光照进来了！下一张可以选被压住的木牌。');
  } else if (id === 'peek') {
    game.peek = !game.peek;
    paintHud();
    paintReserves();
    if (game.peek && !reserves.hidden) {
      effects.burst(reserves.getBoundingClientRect(), 1, ['#b8e8df', '#f7f4b7', '#9ed8ee']);
      effects.motion(reserves.querySelector('.reserve-previews'), [{opacity: .55, transform: 'scale(.98)'}, {opacity: 1, transform: 'none'}], {duration: 280});
    }
    notice(game.peek ? '备牌堆已展开预览，仍只能选最上面的一张。' : '备牌透视已关闭。');
  }
  effects.sound(id);
  track('skill', id);
}

const lobbyModes = MODES.map((item) => {
  const button = select('modes').querySelector(`[data-mode="${item.id}"]`);
  const mode = { ...item, name: button.querySelector('strong').textContent };
  button.append(sprite(make('span', 'glyph'), item.icon),
    make('small', 'mode-stats', `${item.difficulty} / ${item.config.levelNum} 层 / ${countTiles(item.config)} 张`), make('small', 'mode-note', item.note));
  button.addEventListener('click', () => start(mode));
  return mode;
});
for (const [index, [id, name, description]] of toolInfo.entries()) {
  const button = make('button', 'tool');
  button.dataset.tool = id;
  button.title = description;
  const text = make('span');
  text.append(make('strong', '', name), make('small', '', description));
  button.append(sprite(make('span', 'prop-art'), index, 3, 2), text);
  button.addEventListener('click', () => withRound((token) => useTool(id, token)));
  tools.set(id, button);
  select('tools').append(button);
}

for (const [key, [min, max]] of Object.entries(CUSTOM_LIMITS)) {
  const label = make('label', '', labels[key]);
  const input = make('input');
  Object.assign(input, {type: 'number', inputMode: 'numeric', name: key, required: true, min, max, step: 1, defaultValue: DEFAULT_CUSTOM[key]});
  label.append(input);
  select('custom-fields').append(label);
}

function readCustom() {
  return customConfig(Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value === '' ? NaN : Number(value)])));
}

function inspectCustom() {
  const note = select('custom-note');
  try { note.textContent = `预计 ${countTiles(readCustom())} 张木牌`; note.removeAttribute('data-error'); }
  catch (error) { note.textContent = error.message; note.setAttribute('data-error', ''); }
}

select('custom-open').addEventListener('click', () => { inspectCustom(); custom.showModal(); });
select('custom-close').addEventListener('click', () => custom.close());
form.addEventListener('input', inspectCustom);
form.addEventListener('reset', () => queueMicrotask(inspectCustom));
form.addEventListener('submit', (event) => {
  event.preventDefault();
  let config;
  try { config = readCustom(); } catch { inspectCustom(); return; }
  custom.close();
  track('custom');
  start({id: 'custom', name: '自己配草料', config});
});

function pickFromBoard(event) {
  const node = event.target.closest('button[data-id]');
  if (!node) return;
  withRound((token) => pick(game.tiles[Number(node.dataset.id)], token));
}

function soundStatus() {
  effects.setMuted(muted);
  select('sound').setAttribute('aria-pressed', !muted);
  select('sound-state').textContent = muted ? '音效关' : '音效开';
  if (muted) music.pause();
}
const music = new Audio('./audio/bgm.mp3');
music.loop = true;
music.preload = 'none';
music.volume = .28;
function startMusic() {
  if (muted) return;
  music.play().catch(() => {});
}
document.addEventListener('pointerdown', startMusic, { once: true, capture: true });
soundStatus();
select('sound').addEventListener('click', () => {
  muted = !muted;
  writePref('niu-muted', muted ? '1' : '0');
  soundStatus();
  if (muted) return;
  effects.sound('pick');
  startMusic();
});
select('quick-start').addEventListener('click', () => start(lobbyModes[0]));
select('restart').addEventListener('click', () => start(mode, true));
select('result-retry').addEventListener('click', () => start(mode, true));
select('back').addEventListener('click', backToLobby);
select('result-back').addEventListener('click', backToLobby);
result.addEventListener('cancel', (event) => { event.preventDefault(); backToLobby(); });
window.addEventListener('popstate', goLobby);
board.addEventListener('click', pickFromBoard);
reserves.addEventListener('click', pickFromBoard);
document.querySelectorAll('[data-needs-game]').forEach((button) => { button.disabled = false; });
select('boot-note').hidden = true;
