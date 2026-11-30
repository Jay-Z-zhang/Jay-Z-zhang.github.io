import { cellSvg, balanceSvg, polySvg } from "./render.js";

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function glyph(shape, shade, n, rot = 0) {
  return { kind: "glyph", shape, shade, n, rot };
}

function bits(b0, b1, b2) {
  return { kind: "bits", bits: [b0, b1, b2] };
}

export function appearanceSig(spec) {
  if (spec.kind === "bits") return spec.bits.join("");
  let rot = spec.rot || 0;
  if (spec.shape === 0 || spec.shape === 1) rot = 0;
  return `${spec.shape}.${spec.shade}.${spec.n}.${rot}`;
}

function cloneSpec(spec) {
  return spec.kind === "bits" ? bits(...spec.bits) : { ...spec };
}

function mutate(spec, rng) {
  const d = cloneSpec(spec);
  if (d.kind === "bits") {
    const i = Math.floor(rng() * 3);
    d.bits[i] = d.bits[i] ? 0 : 1;
    return d;
  }
  const fields = ["shape", "shade", "n"];
  if (d.shape === 2 || d.shape === 3) fields.push("rot");
  const f = fields[Math.floor(rng() * fields.length)];
  if (f === "shape") d.shape = (d.shape + 1 + Math.floor(rng() * 3)) % 4;
  else if (f === "shade") d.shade = (d.shade + 1 + Math.floor(rng() * 2)) % 3;
  else if (f === "n") {
    const choices = [1, 2, 3, 4].filter((n) => n !== d.n);
    d.n = choices[Math.floor(rng() * choices.length)];
  } else d.rot = ((d.rot || 0) + 1 + Math.floor(rng() * 3)) % 4;
  return d;
}

function flipShape(spec) {
  const d = cloneSpec(spec);
  d.shape = (d.shape + 1) % 4;
  return d;
}

function flipShade(spec) {
  const d = cloneSpec(spec);
  d.shade = (d.shade + 1) % 3;
  return d;
}

function setCount(spec, n) {
  const d = cloneSpec(spec);
  d.n = n;
  return d;
}

function flipRot(spec) {
  const d = cloneSpec(spec);
  d.rot = ((d.rot || 0) + 1) % 4;
  return d;
}

function flipBit(spec, index) {
  const d = cloneSpec(spec);
  d.bits[index] ^= 1;
  return d;
}

function ruleFlips(answer) {
  if (answer.kind === "bits") return [0, 1, 2].map((i) => (spec) => flipBit(spec, i));
  const otherCount = answer.n >= 4 ? answer.n - 1 : answer.n + 1;
  const thirdCount = [1, 2, 3, 4].find((n) => n !== answer.n && n !== otherCount);
  return [
    (spec) => flipShape(spec),
    (spec) => flipShade(spec),
    (spec) => setCount(spec, otherCount),
    (spec) => setCount(spec, thirdCount),
    (spec) => flipRot(spec),
  ];
}

function withOptions(cells, rng, meta) {
  const answer = cells[8];
  const opts = [cloneSpec(answer)];
  const seen = new Set([appearanceSig(answer)]);
  for (const flip of ruleFlips(answer)) {
    if (opts.length >= 4) break;
    const d = flip(answer);
    const sig = appearanceSig(d);
    if (!seen.has(sig)) {
      seen.add(sig);
      opts.push(d);
    }
  }
  let guard = 0;
  while (opts.length < 4 && guard++ < 40) {
    const d = mutate(answer, rng);
    const sig = appearanceSig(d);
    if (!seen.has(sig)) {
      seen.add(sig);
      opts.push(d);
    }
  }
  const options = shuffle(opts, rng);
  const key = options.findIndex((o) => appearanceSig(o) === appearanceSig(answer));
  return { cells: cells.slice(0, 8), options, key, ...meta };
}

function grid(fn) {
  const cells = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) cells.push(fn(r, c));
  return cells;
}

/** Difficulty follows rule complexity: more rules, and more abstract rules, sit higher. */
const FAMILY = {
  "shade-shape": { b: -1.45, a: 1.4 },
  count: { b: -1.55, a: 1.45 },
  rotate: { b: -0.75, a: 1.35 },
  distribute: { b: -0.15, a: 1.4 },
  add: { b: 0.2, a: 1.45 },
  "shade-shape-count": { b: 0.75, a: 1.3 },
  xor: { b: 1.15, a: 1.35 },
  "add-shape": { b: 1.25, a: 1.3 },
  "distribute-rot": { b: 1.45, a: 1.25 },
  three: { b: 2.15, a: 1.5 },
};

const MATRIX_SPECS = [
  { seed: 11, family: "shade-shape" },
  { seed: 19, family: "count" },
  { seed: 23, family: "rotate" },
  { seed: 29, family: "distribute" },
  { seed: 31, family: "add" },
  { seed: 37, family: "shade-shape-count" },
  { seed: 41, family: "xor", level: 0 },
  { seed: 43, family: "add-shape", level: 0 },
  { seed: 47, family: "distribute-rot" },
  { seed: 53, family: "xor", level: 1 },
  { seed: 59, family: "add-shape", level: 1 },
  { seed: 61, family: "xor", level: 2 },
  { seed: 67, family: "three", level: 0 },
  { seed: 71, family: "three", level: 1 },
  { seed: 73, family: "xor", level: 3 },
  { seed: 79, family: "three", level: 2 },
];

function matrixCells(family, rng) {
  if (family === "shade-shape") {
    const shapes = shuffle([0, 1, 2], rng);
    const shades = shuffle([0, 1, 2], rng);
    return grid((r, c) => glyph(shapes[c], shades[r], 1, 0));
  }
  if (family === "count") {
    const shape = Math.floor(rng() * 4);
    return grid((r) => glyph(shape, 2, r + 1, 0));
  }
  if (family === "rotate") {
    return grid((r, c) => glyph(3, r === 0 ? 0 : r === 1 ? 1 : 2, 1, c));
  }
  if (family === "shade-shape-count") {
    const shapes = shuffle([0, 1, 2, 3], rng).slice(0, 3);
    return grid((r, c) => glyph(shapes[c], r, ((r + c) % 3) + 1, 0));
  }
  if (family === "distribute") {
    return gridRowPerm(rng, false);
  }
  if (family === "distribute-rot") {
    return gridRowPerm(rng, true);
  }
  if (family === "add") {
    return addGrid(rng, false);
  }
  if (family === "add-shape") {
    return addGrid(rng, true);
  }
  if (family === "xor") {
    return xorGrid(rng);
  }
  const shape0 = Math.floor(rng() * 3);
  return grid((r, c) => glyph((shape0 + c) % 4 === 3 ? 3 : (shape0 + c) % 3, r, ((r + c) % 3) + 1, c % 2));
}

function gridRowPerm(rng, rotate) {
  const cells = [];
  for (let r = 0; r < 3; r++) {
    const perm = shuffle([0, 2, 3], rng);
    for (let c = 0; c < 3; c++) cells.push(glyph(perm[c], r, 1, rotate ? (r + c) % 4 : 0));
  }
  return cells;
}

function addGrid(rng, withShape) {
  const cells = [];
  for (let r = 0; r < 3; r++) {
    const a = 1 + Math.floor(rng() * 2);
    const b = 1 + Math.floor(rng() * 2);
    const ns = [a, b, a + b];
    const base = Math.floor(rng() * 4);
    ns.forEach((n, c) => cells.push(glyph(withShape ? (base + c) % 4 : base, 2, n, 0)));
  }
  return cells;
}

function xorGrid(rng) {
  const cells = [];
  for (let r = 0; r < 3; r++) {
    const a = [0, 0, 0].map(() => (rng() > 0.5 ? 1 : 0));
    const b = [0, 0, 0].map(() => (rng() > 0.5 ? 1 : 0));
    if (a.every((v, i) => v === b[i])) b[Math.floor(rng() * 3)] ^= 1;
    const c = a.map((v, i) => v ^ b[i]);
    cells.push(bits(...a), bits(...b), bits(...c));
  }
  return cells;
}

function buildMatrix(short) {
  const specs = short ? MATRIX_SPECS.filter((_, i) => i % 5 === 0).slice(0, 2) : MATRIX_SPECS;
  return specs.map((spec, i) => {
    const rng = mulberry32(spec.seed);
    const cells = matrixCells(spec.family, rng);
    const base = FAMILY[spec.family];
    const level = spec.level || 0;
    return {
      id: `mx-${i + 1}`,
      family: spec.family,
      origin: "rule",
      ...withOptions(cells, rng, {
        b: Math.round((base.b + level * 0.22) * 100) / 100,
        a: Math.round((base.a + level * 0.04) * 100) / 100,
        c: 0.25,
      }),
    };
  });
}

const SERIES_KIND = {
  rot: { b: -1.25, a: 1.4 },
  count: { b: -0.65, a: 1.35 },
  shade: { b: 0.05, a: 1.3 },
  shape: { b: 0.85, a: 1.35 },
  both: { b: 1.55, a: 1.25 },
};

const SERIES_SPECS = [
  { seed: 101, kind: "rot" },
  { seed: 103, kind: "count" },
  { seed: 107, kind: "both", level: 0 },
  { seed: 109, kind: "shade" },
  { seed: 113, kind: "both", level: 1 },
  { seed: 127, kind: "shape", level: 0 },
  { seed: 131, kind: "both", level: 2 },
  { seed: 137, kind: "shape", level: 1 },
];

function seriesPanel(i, kind, rngShape) {
  if (kind === "rot") return glyph(3, 2, 1, i % 4);
  if (kind === "count") return glyph(2, 0, (i % 4) + 1, 0);
  if (kind === "shade") return glyph(1, i % 3, 1, 0);
  if (kind === "shape") return glyph([0, 2, 3, 1][i % 4], 2, 1, i % 2);
  return glyph(rngShape, i % 3, (i % 3) + 1, i % 4);
}

function buildSeries(short) {
  const specs = short ? SERIES_SPECS.slice(0, 2) : SERIES_SPECS;
  return specs.map((spec, i) => {
    const rng = mulberry32(spec.seed);
    const shape = 2 + Math.floor(rng() * 2);
    const panels = Array.from({ length: 6 }, (_, k) => seriesPanel(k, spec.kind, shape));
    const answer = panels[5];
    const opts = [cloneSpec(answer)];
    const seen = new Set([appearanceSig(answer)]);
    let guard = 0;
    while (opts.length < 4 && guard++ < 40) {
      const d = mutate(answer, rng);
      const sig = appearanceSig(d);
      if (!seen.has(sig)) {
        seen.add(sig);
        opts.push(d);
      }
    }
    const options = shuffle(opts, rng);
    const base = SERIES_KIND[spec.kind];
    const level = spec.level || 0;
    return {
      id: `se-${i + 1}`,
      kind: spec.kind,
      origin: "rule",
      panels: panels.slice(0, 5),
      options,
      key: options.findIndex((o) => appearanceSig(o) === appearanceSig(answer)),
      b: Math.round((base.b + level * 0.2) * 100) / 100,
      a: base.a,
      c: 0.25,
    };
  });
}

const VAL = { c: 1, s: 2, t: 3, d: 4 };
export function groupSum(ids) {
  return ids.reduce((s, id) => s + VAL[id], 0);
}

const WEIGHTS = [
  { eqs: [[["c", "c"], ["s"]]], left: ["s", "c"], options: [["c", "c", "c"], ["s"], ["c", "c"], ["s", "s"]], b: -1.1 },
  { eqs: [[["s"], ["c", "c"]]], left: ["s", "s"], options: [["c", "c", "c", "c"], ["s", "c"], ["c", "c", "c"], ["s"]], b: -0.5 },
  { eqs: [[["t"], ["s", "c"]]], left: ["t", "c"], options: [["s", "s"], ["t"], ["s", "c"], ["c", "c"]], b: 0.05 },
  { eqs: [[["t"], ["s", "c"]], [["s"], ["c", "c"]]], left: ["s", "s", "c"], options: [["t", "s"], ["t", "c"], ["s", "s"], ["t"]], b: 0.5 },
  { eqs: [[["s", "s"], ["t", "c"]]], left: ["t", "t"], options: [["s", "s", "s"], ["t", "s"], ["s", "s", "c"], ["t", "c"]], b: 0.9 },
  { eqs: [[["c", "c", "c", "c"], ["d"]], [["s"], ["c", "c"]]], left: ["d", "c"], options: [["s", "s", "c"], ["d"], ["s", "s"], ["t", "c"]], b: 1.25 },
  { eqs: [[["t"], ["s", "c"]], [["s"], ["c", "c"]]], left: ["t", "s"], options: [["s", "s", "c"], ["t", "c"], ["t"], ["s", "s"]], b: 1.6 },
  { eqs: [[["d"], ["s", "s"]], [["t"], ["s", "c"]]], left: ["d", "t"], options: [["s", "s", "t"], ["d", "s"], ["t", "t"], ["d", "c"]], b: 2.05 },
];

function buildWeights(short) {
  const rows = short ? WEIGHTS.slice(0, 2) : WEIGHTS;
  return rows.map((row, i) => {
    const rng = mulberry32(300 + i * 13);
    const tagged = row.options.map((opt) => ({ opt, correct: groupSum(opt) === groupSum(row.left) }));
    const options = shuffle(tagged, rng);
    return {
      id: `fw-${i + 1}`,
      eqs: row.eqs.map(([l, r]) => ({ l, r })),
      left: row.left,
      options: options.map((o) => o.opt),
      key: options.findIndex((o) => o.correct),
      b: row.b,
      a: row.eqs.length >= 2 ? 1.4 : 1.35,
      c: 0.25,
      origin: "rule",
    };
  });
}

function spreadKeys(items, seed) {
  return items.map((item, i) => {
    const rng = mulberry32(seed + i * 19);
    const order = shuffle([0, 1, 2, 3], rng);
    return { ...item, options: order.map((k) => item.options[k]), key: order.indexOf(item.key), origin: "rated" };
  });
}

function rotPoints(points, deg) {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return points.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]);
}

function mirrorPoints(points) {
  return points.map(([x, y]) => [-x, y]);
}

function rms(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const dx = a[i][0] - b[i][0];
    const dy = a[i][1] - b[i][1];
    sum += dx * dx + dy * dy;
  }
  return Math.sqrt(sum / a.length);
}

export function rotationClass(target, option) {
  let bestRot = Infinity;
  let bestMirror = Infinity;
  for (const deg of [0, 90, 180, 270]) {
    bestRot = Math.min(bestRot, rms(rotPoints(target, deg), option));
    bestMirror = Math.min(bestMirror, rms(rotPoints(mirrorPoints(target), deg), option));
  }
  if (bestRot < 0.8) return "rotation";
  if (bestMirror < 0.8) return "mirror";
  return "other";
}

function nudge(points, dx, dy) {
  const copy = points.map((p) => p.slice());
  copy[2][0] += dx;
  copy[2][1] += dy;
  return copy;
}

const ROTATION_SEEDS = [201, 207, 211, 223, 227, 233, 239, 241];

function polygon(rng) {
  const n = 6;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
    const rad = 28 + Math.floor(rng() * 22);
    pts.push([Math.cos(ang) * rad, Math.sin(ang) * rad]);
  }
  pts[1][0] += 10;
  return pts;
}

function buildRotation(short) {
  const seeds = short ? ROTATION_SEEDS.slice(0, 2) : ROTATION_SEEDS;
  return seeds.map((seed, i) => {
    const rng = mulberry32(seed);
    const target = polygon(rng);
    const correct = rotPoints(target, 90 + (i % 3) * 90);
    const wrongs = [mirrorPoints(target), rotPoints(mirrorPoints(target), 90), nudge(rotPoints(target, 180), 14, -8)];
    const options = shuffle([correct, ...wrongs], rng);
    const key = options.findIndex((pts) => pts === correct);
    return { id: `rt-${i + 1}`, target, options, key, b: -0.7 + i * 0.38, a: 1.2, c: 0.25, origin: "rule" };
  });
}

function mc(id, stem, options, key, b, a = 1.25) {
  return { id, stem, options, key, b, a, c: 0.25 };
}

const SIMILARITIES = [
  mc("sm-1", "温度计和钟表，最准确的共同点是？", ["都有指针", "都把一种连续变化标成可读的刻度", "都用电", "都是金属做的"], 1, -1.6),
  mc("sm-2", "种子和卵，最准确的共同点是？", ["都很小", "都能长成一个新的个体", "都是圆的", "都需要阳光"], 1, -1.25),
  mc("sm-3", "字典和目录，最准确的共同点是？", ["都是书", "都按字母排列", "都用来查找信息在哪里", "都很厚"], 2, -0.9),
  mc("sm-4", "桥和梯子，最准确的共同点是？", ["都用木头或金属", "都让人跨过一段原本过不去的距离", "都有横档", "都在户外"], 1, -0.55),
  mc("sm-5", "刹车和锚，最准确的共同点是？", ["都是铁做的", "都装在交通工具上", "都用来让运动停下来", "都要用人操作"], 2, -0.2),
  mc("sm-6", "地图和乐谱，最准确的共同点是？", ["都印在纸上", "都用一套符号去表示另一种东西", "都和艺术有关", "都要受过训练才能看"], 1, 0.15),
  mc("sm-7", "影子和回声，最准确的共同点是？", ["都在晚上更明显", "都是原物在另一种媒介上的对应", "都会消失", "都和光有关"], 1, 0.45),
  mc("sm-8", "疫苗和防火墙，最准确的共同点是？", ["都是现代发明", "都在损害发生前先设置一道屏障", "都很贵", "都需要更新"], 1, 0.75),
  mc("sm-9", "利息和租金，最准确的共同点是？", ["都是钱", "都按月支付", "都是因为让出一段时间的使用权而得到的回报", "都由银行收取"], 2, 1.05),
  mc("sm-10", "隐喻和模型，最准确的共同点是？", ["都出现在科学里", "都用一件事物来代表另一件事物", "都是假的", "都很难懂"], 1, 1.35),
  mc("sm-11", "潮汐和钟摆，最准确的共同点是？", ["都和水有关", "都靠重力", "都按大致固定的周期重复", "速度都一样"], 2, 1.55, 1.35),
  mc("sm-12", "瓶颈和限速阀，最准确的共同点是？", ["都在管道里", "都是整条通路里决定最大流量的那一环", "都会坏", "都用来加快速度"], 1, 2.0, 1.45),
  mc("sm-13", "草稿和脚手架，最准确的共同点是？", ["都在开工前出现", "都是为了做成最终的东西而先搭起来、用完可以撤掉的结构", "都很粗糙", "都不能单独使用"], 1, 2.25, 1.5),
  mc("sm-14", "索引和指针，最准确的共同点是？", ["都是计算机术语", "都用一个较短的标记去定位另一处的内容", "都按顺序排列", "都会失效"], 1, 2.5, 1.5),
  mc("sm-15", "样本和探针，最准确的共同点是？", ["都很小", "都用一小部分去探查一个更大的整体", "都在实验室里", "都要冷藏"], 1, 2.75, 1.55),
];

const VOCABULARY = [
  mc("vc-1", "「黎明」最接近的意思是？", ["中午最亮的时候", "天将亮、太阳还没完全出来的时候", "黄昏", "阴天"], 1, -1.55),
  mc("vc-2", "「干旱」最接近的意思是？", ["下暴雨", "长时间缺少雨水", "刮风", "结冰"], 1, -1.2),
  mc("vc-3", "「谦逊」最接近的意思是？", ["说话很快", "不把自己说得比实际更大", "喜欢热闹", "记忆力好"], 1, -0.85),
  mc("vc-4", "「迁徙」最接近的意思是？", ["原地休息", "按季节或需要成群搬到别处", "迷路", "筑巢"], 1, -0.5),
  mc("vc-5", "「瑕疵」最接近的意思是？", ["完美无缺", "一小处缺陷", "价格", "签名"], 1, -0.15),
  mc("vc-6", "「斟酌」最接近的意思是？", ["一口喝完", "反复考虑措辞或取舍", "大声朗读", "随便猜"], 1, 0.15),
  mc("vc-7", "「缄默」最接近的意思是？", ["大声争辩", "故意保持不说话", "写信", "点头"], 1, 0.45),
  mc("vc-8", "「权宜」最接近的意思是？", ["永久的最优方案", "为应付眼前而采取的变通办法", "法律规定", "偶然的好运"], 1, 0.75),
  mc("vc-9", "「佐证」最接近的意思是？", ["反驳", "从旁支持某个判断的证据", "谣言", "结论本身"], 1, 1.0),
  mc("vc-10", "「悖论」最接近的意思是？", ["明显的算术错误", "看起来矛盾、细想却成立或反过来的说法", "一句谚语", "一个实验"], 1, 1.25),
  mc("vc-11", "「冗余」最接近的意思是？", ["刚好够用", "超出必要的重复", "非常稀少", "排列整齐"], 1, 1.5),
  mc("vc-12", "「阈限」最接近的意思是？", ["最高纪录", "刚好能被察觉或触发的那条界线", "平均水平", "终点"], 1, 1.75),
  mc("vc-13", "「范式」最接近的意思是？", ["一次例外", "一个领域里被当成默认的框架", "一个零件", "一份名单"], 1, 2.0),
  mc("vc-14", "「瓶颈」用在工作流程里，最接近的意思是？", ["最轻松的环节", "限制整体速度的那一环", "最后签字的人", "备用方案"], 1, 1.15),
  mc("vc-15", "「掣肘」最接近的意思是？", ["全力协助", "被人牵制，事情难以推进", "手臂受伤", "反复检查"], 1, 2.2, 1.45),
  mc("vc-16", "「圭臬」最接近的意思是？", ["一种古代货币", "被当作准则的标准", "地图上的边界", "尚未证实的猜测"], 1, 2.45, 1.5),
  mc("vc-17", "「肯綮」最接近的意思是？", ["表面的礼节", "问题真正关键的那一处", "长篇的引文", "次要的例子"], 1, 2.7, 1.55),
];

const ANALOGIES = [
  mc("an-1", "鸟之于巢，相当于蜂之于？", ["翅膀", "蜂巢", "蜂蜜", "花"], 1, -1.4),
  mc("an-2", "饥饿之于进食，相当于疲劳之于？", ["运动", "休息", "饥饿", "失眠"], 1, -1.0),
  mc("an-3", "医生之于诊断，相当于法官之于？", ["法庭", "判决", "法律", "律师"], 1, -0.55),
  mc("an-4", "种子之于树，相当于蓝图之于？", ["铅笔", "建筑师", "建筑", "纸"], 2, -0.15),
  mc("an-5", "键盘之于输入，相当于屏幕之于？", ["输出", "电源", "鼠标", "桌子"], 0, 0.2),
  mc("an-6", "因之于果，相当于前提之于？", ["例子", "结论", "反驳", "语气"], 1, 0.55),
  mc("an-7", "刹车之于车，相当于句号之于？", ["词语", "句子", "问号", "段落标题"], 1, 0.85),
  mc("an-8", "滤网之于杂质，相当于编辑之于？", ["冗余", "作者", "印刷", "封面"], 0, 1.15),
  mc("an-9", "罗盘之于方向，相当于标准之于？", ["尺度", "例外", "意见", "速度"], 0, 1.5),
  mc("an-10", "放大镜之于细节，相当于摘要之于？", ["脚注", "整体的骨架", "原文的每一个字", "目录页码"], 1, 1.85, 1.4),
  mc("an-11", "根之于树，相当于公理之于？", ["例外", "理论", "实验", "反例"], 1, 2.2, 1.45),
  mc("an-12", "润滑剂之于摩擦，相当于催化剂之于？", ["容器", "反应要越过的那道障碍", "温度计", "最终产物"], 1, 2.55, 1.5),
];

const PRACTICE = {
  similarities: {
    stem: "练习：雨衣和伞，最准确的共同点是？",
    options: ["都有颜色", "都用来挡住落到身上的水", "都是圆的", "都要买"],
    key: 1,
    explain: "颜色、形状都不是两者共有的要点。它们共同的用途是挡水。",
  },
  vocabulary: {
    stem: "练习：「正午」最接近的意思是？",
    options: ["半夜", "一天里太阳最高的时候", "清晨", "月底"],
    key: 1,
    explain: "正午是中午，太阳升到最高的那段时间。",
  },
  analogies: {
    stem: "练习：鞋子之于脚，相当于手套之于？",
    options: ["衣服", "手", "冬天", "口袋"],
    key: 1,
    explain: "鞋子穿在脚上，手套穿在手上。",
  },
  matrix: {
    stem: "练习：右下角缺一块。每一行的填充相同，每一列的形状相同。",
    explain: "第三行是实心，第三列是箭头，所以缺的是实心箭头。",
  },
};

function practiceMatrix() {
  const cells = grid((r, c) => glyph(c === 0 ? 0 : c === 1 ? 1 : 3, r, 1, 0));
  const answer = cells[8];
  const options = [
    answer,
    glyph(3, 0, 1, 0),
    glyph(1, 2, 1, 0),
    glyph(0, 2, 1, 0),
  ];
  return { cells: cells.slice(0, 8), options, key: 0, stem: PRACTICE.matrix.stem, explain: PRACTICE.matrix.explain };
}

function take(list, short, n) {
  return short ? list.slice(0, n) : list;
}

const MC_KEYS = ["similarities", "vocabulary", "analogies", "matrix", "series", "weights", "rotation"];

export const MODES = {
  full: {
    id: "full",
    label: "标准版",
    minutes: 45,
    sections: ["similarities", "matrix", "span", "vocabulary", "series", "search", "analogies", "weights", "coding", "rotation"],
    span: ["forward", "backward", "sequence"],
    share: 1,
    speedSec: 90,
  },
  quick: {
    id: "quick",
    label: "快速版",
    minutes: 20,
    sections: ["similarities", "matrix", "span", "vocabulary", "series", "search", "analogies", "weights", "coding", "rotation"],
    span: ["forward", "backward", "sequence"],
    share: 0.5,
    speedSec: 90,
  },
  lite: {
    id: "lite",
    label: "精简版",
    minutes: 10,
    sections: ["vocabulary", "matrix", "span", "search"],
    span: ["backward"],
    share: 0.5,
    speedSec: 60,
  },
};

export function modeOf(id) {
  return MODES[id] || MODES.full;
}

/** Evenly spaced picks over the difficulty order, always keeping the easiest and hardest item. */
export function spreadByDifficulty(items, share) {
  const sorted = items.slice().sort((p, q) => p.b - q.b);
  if (share >= 1) return items;
  const k = Math.max(2, Math.ceil(sorted.length * share));
  const picks = new Set();
  for (let i = 0; i < k; i++) picks.add(Math.round((i * (sorted.length - 1)) / (k - 1)));
  return [...picks].sort((p, q) => p - q).map((i) => sorted[i]);
}

export function buildForm(modeId = "full", short = false) {
  if (typeof modeId === "boolean") {
    short = modeId;
    modeId = "full";
  }
  const mode = modeOf(modeId);
  const full = {
    similarities: spreadKeys(take(SIMILARITIES, short, 2), 810),
    vocabulary: spreadKeys(take(VOCABULARY, short, 2), 820),
    analogies: spreadKeys(take(ANALOGIES, short, 2), 830),
    matrix: buildMatrix(short),
    series: buildSeries(short),
    weights: buildWeights(short),
    rotation: buildRotation(short),
  };
  const form = {
    mode: mode.id,
    sections: mode.sections.slice(),
    span: mode.span.slice(),
    speedSec: mode.speedSec,
    practice: { ...PRACTICE, matrix: practiceMatrix() },
  };
  for (const key of MC_KEYS) {
    if (!mode.sections.includes(key)) continue;
    form[key] = short ? full[key] : spreadByDifficulty(full[key], mode.share);
  }
  return form;
}

export function validateForm(form) {
  const errors = [];
  for (const item of form.matrix || []) {
    if (item.key < 0 || item.key > 3) errors.push(`${item.id} bad key`);
    const sigs = new Set(item.options.map(appearanceSig));
    if (sigs.size !== 4) errors.push(`${item.id} options ${sigs.size}`);
    if (item.cells.length !== 8) errors.push(`${item.id} cells`);
  }
  for (const item of form.series || []) {
    if (item.key < 0) errors.push(`${item.id} bad key`);
    const sigs = new Set(item.options.map(appearanceSig));
    if (sigs.size !== 4) errors.push(`${item.id} options`);
  }
  for (const item of form.weights || []) {
    for (const eq of item.eqs) {
      if (groupSum(eq.l) !== groupSum(eq.r)) errors.push(`${item.id} equation unbalanced`);
    }
    const sums = item.options.map(groupSum);
    const want = groupSum(item.left);
    const hits = sums.filter((s) => s === want).length;
    if (hits !== 1 || sums[item.key] !== want) errors.push(`${item.id} key ${item.key} sums ${sums}`);
  }
  for (const item of form.rotation || []) {
    const kinds = item.options.map((pts) => rotationClass(item.target, pts));
    if (kinds[item.key] !== "rotation") errors.push(`${item.id} key is ${kinds[item.key]}`);
    kinds.forEach((kind, i) => {
      if (i !== item.key && kind === "rotation") errors.push(`${item.id} distractor ${i} is also a rotation`);
    });
  }
  for (const item of form.matrix || []) {
    const answer = item.options[item.key];
    const cells = item.cells;
    if (item.family === "add" || item.family === "add-shape") {
      if (answer.n !== cells[6].n + cells[7].n) errors.push(`${item.id} add rule`);
    }
    if (item.family === "xor") {
      const expect = cells[6].bits.map((bit, i) => bit ^ cells[7].bits[i]).join("");
      if (answer.bits.join("") !== expect) errors.push(`${item.id} xor rule`);
    }
    if (item.family === "count" && answer.n !== 3) errors.push(`${item.id} count rule`);
    if (item.family === "shade-shape" || item.family === "shade-shape-count") {
      if (answer.shape !== cells[2].shape || answer.shade !== cells[6].shade) errors.push(`${item.id} grid rule`);
    }
    if (item.family === "distribute" || item.family === "distribute-rot") {
      const used = new Set([cells[6].shape, cells[7].shape]);
      const missing = [0, 2, 3].find((shape) => !used.has(shape));
      if (answer.shape !== missing) errors.push(`${item.id} distribution rule`);
    }
  }
  for (const [name, items] of [
    ["similarities", form.similarities || []],
    ["vocabulary", form.vocabulary || []],
    ["analogies", form.analogies || []],
  ]) {
    items.forEach((item) => {
      if (item.key < 0 || item.key > 3 || item.options.length !== 4) errors.push(`${name} ${item.id}`);
    });
  }
  return errors;
}

export { cellSvg, balanceSvg, polySvg };
