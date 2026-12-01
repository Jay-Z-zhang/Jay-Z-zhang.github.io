export const BOARD_SIZE = 24;
export const TILE_SIZE = 3;
export const TILE_NAMES = [
  '奶牛', '牛铃', '草垛', '奶桶', '马蹄铁', '胡萝卜', '四叶草', '红谷仓',
  '奶瓶', '稻草人', '马鞍', '玉米', '南瓜', '苹果', '向日葵', '草帽',
  '草叉', '鸡蛋篮', '奶酪', '风车', '洒水壶', '红蘑菇', '拖拉机', '木栅栏',
];

export const MODES = [
  ['easy', '入门', '先熟悉木牌和食槽。', 8, 6, 10, 1, 4, 0],
  ['middle', '进阶', '多留一格，给下一手。', 10, 7, 12, 1, 5, 1],
  ['hard', '困难', '想好先揭哪一层。', 12, 8, 16, 1, 6, 9],
  ['lunatic', '高难', '层层叠压，别把食槽塞满。', 14, 10, 20, 2, 8, 4],
  ['sky', '极难', '先留出位置，再用道具解围。', 16, 12, 24, 2, 8, 15],
  ['ranch', '终极', '清空整个牧场。', 18, 15, 28, 3, 8, 7],
].map(([id, difficulty, note, typeNum, levelNum, levelBlockNum, borderStep, reserve, icon]) => ({
  id, difficulty, note, icon,
  config: { slotNum: 7, composeNum: 3, typeNum, levelNum, levelBlockNum, borderStep, reserves: [reserve, reserve] },
}));

export const DEFAULT_CUSTOM = {
  slotNum: 7, composeNum: 3, typeNum: 12, levelNum: 6, levelBlockNum: 24,
  borderStep: 1, reserveAreas: 2, reserveSize: 8,
};

export const CUSTOM_LIMITS = {
  slotNum: [2, 12], composeNum: [2, 8], typeNum: [1, TILE_NAMES.length], levelNum: [2, 20],
  levelBlockNum: [1, 64], borderStep: [0, 6], reserveAreas: [0, 6], reserveSize: [0, 24],
};

export function countTiles({ typeNum, composeNum, levelNum, levelBlockNum, reserves }) {
  const group = typeNum * composeNum;
  const minimum = levelNum * levelBlockNum + reserves.reduce((sum, count) => sum + count, 0);
  return Math.ceil(minimum / group) * group;
}

function* layerPlan(config) {
  let minX = 0, minY = 0, width = BOARD_SIZE - TILE_SIZE + 1, height = width;
  const minimum = config.levelNum * config.levelBlockNum + config.reserves.reduce((sum, count) => sum + count, 0);
  for (let layer = 0; layer < config.levelNum; layer++) {
    if (layer > 0) {
      if (layer % 4 === 0) minX += config.borderStep;
      if (layer % 4 === 1) height -= config.borderStep;
      if (layer % 4 === 2) minY += config.borderStep;
      if (layer % 4 === 3) width -= config.borderStep;
    }
    const extra = layer === config.levelNum - 1 ? countTiles(config) - minimum : 0;
    yield { minX, minY, width, height, count: config.levelBlockNum + extra };
  }
}

export function customConfig(values) {
  for (const [key, [min, max]] of Object.entries(CUSTOM_LIMITS)) {
    if (!Number.isInteger(values[key]) || values[key] < min || values[key] > max) {
      throw new Error('请把每项参数填写为范围内的整数。');
    }
  }
  if (values.composeNum > values.slotNum) throw new Error('合成所需牌数不能超过食槽容量。');
  const config = { ...values, reserves: Array(values.reserveAreas).fill(values.reserveSize) };
  if (countTiles(config) > 600) throw new Error('牌数超过 600 张，请减少层数、每层牌数或备牌数量。');
  for (const { minX, minY, width, height, count } of layerPlan(config)) {
    if (width < 1 || height < 1 || count > width * height || Math.max(minX + width, minY + height) > BOARD_SIZE - TILE_SIZE + 1) {
      throw new Error('边界收缩后摆不下这一层的木牌，请减少层数、每层牌数或收缩步长。');
    }
  }
  return config;
}

function shuffle(items, random) {
  for (let index = items.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [items[index], items[other]] = [items[other], items[index]];
  }
  return items;
}

export class RanchGame {
  constructor(config, random = Math.random) {
    this.config = config;
    this.random = random;
    this.total = countTiles(config);
    this.cleared = 0;
    this.status = 'playing';
    this.tray = [];
    this.history = [];
    this.sun = false;
    this.peek = false;
    const types = shuffle(Array.from({ length: this.total }, (_, index) => index % config.typeNum), random);
    this.tiles = types.map((type, id) => ({ type, id, status: 'field', level: 1, covers: [], blockers: [] }));
    let next = 0;
    this.reserves = config.reserves.map((count, group) => this.tiles.slice(next, next += count).map((tile) => {
      tile.group = group;
      return tile;
    }));
    this.field = this.tiles.slice(next);
    const topByCell = new Map();
    let offset = 0;
    for (const { minX, minY, width, height, count } of layerPlan(config)) {
      const used = new Set();
      for (let index = 0; index < count; index++) {
        const tile = this.field[offset];
        let position;
        do {
          position = Math.floor(random() * width) + Math.floor(random() * height) * width;
        } while (used.has(position));
        used.add(position);
        tile.x = minX + position % width;
        tile.y = minY + Math.floor(position / width);
        for (let row = Math.max(0, tile.y - TILE_SIZE + 1); row < Math.min(BOARD_SIZE - TILE_SIZE + 1, tile.y + TILE_SIZE); row++) {
          for (let col = Math.max(0, tile.x - TILE_SIZE + 1); col < Math.min(BOARD_SIZE - TILE_SIZE + 1, tile.x + TILE_SIZE); col++) {
            const lower = topByCell.get(row * BOARD_SIZE + col);
            if (!lower) continue;
            tile.level = Math.max(tile.level, lower.level + 1);
            tile.covers.push(lower);
            lower.blockers.push(tile);
          }
        }
        topByCell.set(tile.y * BOARD_SIZE + tile.x, tile);
        offset++;
      }
    }
  }

  blocked(tile) {
    return tile.blockers.some((other) => other.status === 'field');
  }

  pick(tile, force = false) {
    if (this.status !== 'playing' || tile.status !== 'field') return null;
    if (tile.group !== undefined) {
      const reserve = this.reserves[tile.group];
      if (reserve[0] !== tile) return null;
      reserve.shift();
    } else {
      if (!force && !this.sun && this.blocked(tile)) return null;
      this.history.push(tile);
    }
    this.sun = false;
    tile.status = 'tray';
    this.tray.push(tile);
    const insertion = this.tray.length - 1;
    const matching = this.tray.filter((item) => item.type === tile.type);
    const match = matching.length >= this.config.composeNum
      ? matching.map((item) => ({ tile: item, index: this.tray.indexOf(item) })) : [];
    if (match.length) {
      for (const item of matching) item.status = 'cleared';
      this.tray = this.tray.filter((item) => item.type !== tile.type);
      this.cleared += match.length;
      this.history = [];
    }
    if (this.cleared === this.total) this.status = 'won';
    else if (this.tray.length >= this.config.slotNum) this.status = 'lost';
    return { tile, insertion, match };
  }

  undo() {
    const tile = this.history.pop();
    if (!tile) return null;
    const index = this.tray.indexOf(tile);
    this.tray.splice(index, 1);
    tile.status = 'field';
    return { tile, index };
  }

  move() {
    const tile = this.tray.shift();
    if (!tile) return null;
    this.history = this.history.filter((item) => item !== tile);
    for (const lower of tile.covers) lower.blockers = lower.blockers.filter((item) => item !== tile);
    for (const upper of tile.blockers) upper.covers = upper.covers.filter((item) => item !== tile);
    tile.covers = [];
    tile.blockers = [];
    if (tile.group !== undefined) {
      delete tile.group;
      this.field.push(tile);
    }
    tile.x = Math.floor(this.random() * (BOARD_SIZE - TILE_SIZE + 1));
    tile.y = BOARD_SIZE - 2;
    tile.level = this.total + 1;
    tile.status = 'field';
    return { tile, index: 0 };
  }

  shuffleField() {
    const remaining = this.tiles.filter((tile) => tile.status === 'field');
    if (remaining.length < 2) return false;
    const types = shuffle(remaining.map((tile) => tile.type), this.random);
    remaining.forEach((tile, index) => { tile.type = types[index]; });
    return true;
  }

  breakGroup() {
    const groups = new Map();
    for (const tile of this.field) {
      if (tile.status !== 'field') continue;
      if (!groups.has(tile.type)) groups.set(tile.type, []);
      const same = groups.get(tile.type);
      same.push(tile);
      if (same.length === this.config.composeNum) return same;
    }
    return [];
  }
}
