import { scoreSession } from "./engine.js";
import { buildForm } from "./bank.js";
import { cellSvg, balanceSvg, polySvg, symbolSvg } from "./render.js";

const ORDER = [
  { id: "similarities", kind: "mc", title: "类同", group: "言语理解", text: "选出两者最准确的共同点。有的选项也沾边，选更概括的那一个。" },
  { id: "matrix", kind: "matrix", title: "矩阵推理", group: "知觉推理", text: "右下角缺一块。规律可能沿行、沿列，或行列同时起作用。选出补上的那一块。" },
  { id: "span", kind: "span", title: "数字广度", group: "工作记忆", text: "数字会一个一个出现。顺背按原顺序，倒背按相反顺序，排序按从小到大。不要出声读。" },
  { id: "vocabulary", kind: "mc", title: "词汇", group: "言语理解", text: "选出最接近的解释。" },
  { id: "series", kind: "series", title: "图形序列", group: "知觉推理", text: "图形按一条规则变化。选出接下来的一幅。" },
  { id: "search", kind: "search", title: "符号检索", group: "加工速度", text: "左边是目标。右边五个里只要出现任意一个目标，就选「有」。又快又准。" },
  { id: "analogies", kind: "mc", title: "类比", group: "言语理解", text: "A 之于 B，相当于 C 之于哪一个。" },
  { id: "weights", kind: "weights", title: "天平", group: "知觉推理", text: "上面的天平已经平衡。选出放上后能让最后一架天平平衡的那一组。只根据给出的关系推断。" },
  { id: "coding", kind: "coding", title: "编码", group: "加工速度", text: "看到数字，尽快点对应的符号。点错不记分，只是花掉时间。" },
  { id: "rotation", kind: "rotation", title: "心理旋转", group: "知觉推理", text: "选出把左边图形旋转后能得到的那一个。镜像、缺一角都不算。" },
];

const LETTERS = ["A", "B", "C", "D"];
const SHORT = new URLSearchParams(location.search).has("short");
const KEY = SHORT ? "cognitive-profile-short-v2" : "cognitive-profile-v2";

const seriesPractice = {
  panels: [0, 1, 2, 3, 0].map((rot) => ({ kind: "glyph", shape: 3, shade: 2, n: 1, rot })),
  options: [
    { kind: "glyph", shape: 3, shade: 2, n: 1, rot: 1 },
    { kind: "glyph", shape: 3, shade: 2, n: 1, rot: 2 },
    { kind: "glyph", shape: 0, shade: 2, n: 1, rot: 0 },
    { kind: "glyph", shape: 3, shade: 0, n: 1, rot: 1 },
  ],
  key: 0,
  explain: "箭头每次顺时针转 90 度，转到头后再从头开始。下一幅是转过 90 度的箭头。",
};

const weightPractice = {
  eqs: [{ l: ["c", "c"], r: ["s"] }],
  left: ["s", "c"],
  options: [["c", "c", "c"], ["s"], ["c", "c"], ["s", "s"]],
  key: 0,
  explain: "两个圆等于一个方。方再加上一个圆，就要三个圆才平衡。",
};

const rotationPractice = {
  target: [[0, -40], [34, -8], [18, 36], [-28, 20], [-36, -16]],
  options: [
    [[-40, 0], [-8, -34], [36, -18], [20, 28], [-16, 36]],
    [[0, -40], [-34, -8], [-18, 36], [28, 20], [36, -16]],
    [[0, 40], [34, 8], [18, -36], [-28, -20], [-36, 16]],
    [[0, -20], [34, -8], [18, 36], [-28, 20], [-36, -16]],
  ],
  key: 0,
  explain: "正确选项是原图顺时针转 90 度。左右翻转不算。",
};

let timers = [];
let speedTick = null;
let lock = false;
let state = load() || fresh();

function fresh() {
  return {
    short: SHORT,
    age: null,
    si: 0,
    phase: "intro",
    ii: 0,
    answers: {},
    span: {},
    search: null,
    coding: null,
    startedAt: null,
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || saved.short !== SHORT) return null;
    return saved;
  } catch {
    return null;
  }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
}

function clearTimers() {
  timers.forEach(clearTimeout);
  timers = [];
  if (speedTick) {
    clearInterval(speedTick);
    speedTick = null;
  }
}

function later(fn, ms) {
  const id = setTimeout(fn, ms);
  timers.push(id);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function form() {
  return buildForm(state.short);
}

function current() {
  return ORDER[state.si];
}

function itemsOf(id) {
  return form()[id];
}

function app() {
  return document.getElementById("app");
}

function innerProgress() {
  const spec = current();
  if (!spec) return 0;
  if (spec.kind === "mc" || spec.kind === "matrix" || spec.kind === "series" || spec.kind === "weights" || spec.kind === "rotation") {
    const n = itemsOf(spec.id).length || 1;
    return state.phase === "run" ? state.ii / n : 0;
  }
  if ((spec.kind === "span" || spec.kind === "search" || spec.kind === "coding") && state.phase !== "instruct") return 0.5;
  return 0;
}

function progressWidth() {
  if (state.phase === "intro") return 0;
  if (state.phase === "result") return 100;
  return Math.round((state.si / ORDER.length + innerProgress() / ORDER.length) * 100);
}

function progressRail() {
  const done = state.phase === "result" ? ORDER.length : state.phase === "intro" ? -1 : state.si;
  const inner = state.phase === "intro" || state.phase === "result" ? 0 : innerProgress();
  const segs = ORDER.map((spec, i) => {
    const fill = i < done ? 100 : i === done ? Math.round(inner * 100) : 0;
    const cls = i < done ? "seg done" : i === done ? "seg current" : "seg";
    return `<span class="${cls}" title="${esc(spec.group)} · ${esc(spec.title)}"><i style="width:${fill}%"></i></span>`;
  }).join("");
  return `<div class="rail" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressWidth()}" aria-label="测验进度">${segs}</div>`;
}

function shell(body) {
  const spec = current();
  const note = state.phase === "intro"
    ? (state.short ? "缩短预览" : "约 45 分钟")
    : state.phase === "result"
      ? "结果"
      : `${spec.group} · ${state.si + 1} / ${ORDER.length}`;
  app().innerHTML = `
    <header class="top">
      <a class="mark" href="/" title="返回 Jayz Zhang 首页"><span class="back">←</span><b>认知剖面</b> · 韦氏量尺</a>
      <div class="progress-note">${esc(note)}</div>
    </header>
    ${progressRail()}
    ${body}`;
}

function draw() {
  lock = false;
  if (state.phase === "intro") return drawIntro();
  if (state.phase === "instruct") return drawInstruct();
  if (state.phase === "practice") return drawPractice();
  if (state.phase === "run") return drawRun();
  if (state.phase === "span") return drawSpanShell();
  if (state.phase === "search") return drawSearchShell();
  if (state.phase === "coding") return drawCodingShell();
  if (state.phase === "result") return drawResult();
}

function planBlock() {
  const groups = [];
  ORDER.forEach((spec) => {
    const found = groups.find((g) => g.name === spec.group);
    if (found) found.items.push(spec.title);
    else groups.push({ name: spec.group, items: [spec.title] });
  });
  return `<div class="plan">
    <p class="label">${ORDER.length} 节 · 四个指数</p>
    <ul>${groups.map((g) => `<li><b>${esc(g.name)}</b><span>${g.items.map(esc).join(" · ")}</span></li>`).join("")}</ul>
  </div>`;
}

function drawIntro() {
  const resume = state.phase === "intro" && state.startedAt && state.si > 0;
  shell(`
    <section class="card">
      <h1>认知剖面</h1>
      <p class="lede">一套原创题目，结构接近韦氏的四个指数。最后的分数用韦氏量尺：均值 100，标准差 15。140 和别人说的「韦氏 140」在同一个位置。</p>
      <div class="facts">
        <div class="fact"><b>${state.short ? "约 3 分钟" : "约 45 分钟"}</b><span>一次做完，中途可以关页，进度留在这台浏览器里</span></div>
        <div class="fact"><b>全量表 + 非言语</b><span>主分数含中文言语；旁边的非言语估计用来跨语言比较</span></div>
        <div class="fact"><b>16 岁以上</b><span>参照组成年人。推理不限时，速度分测验限时</span></div>
      </div>
      ${planBlock()}
      <p class="fine">题目不是瑞文或韦氏原题，也没有使用它们的常模表。这是同一把尺子上的估计，不是心理师用 WAIS 手册换算的临床分数。请在安静处做，不要用搜索、计算器和纸笔。</p>
      <div class="row start-row">
        <label class="age-field"><span>年龄</span><input class="age" id="age" type="number" min="10" max="90" inputmode="numeric" value="${state.age ?? ""}"></label>
        <button class="btn btn-lg" id="start">开始测验</button>
        ${resume ? `<button class="btn secondary" id="resume">继续上次</button>` : ""}
      </div>
      <p class="fine" id="age-msg"></p>
      ${state.short ? `<p class="note">缩短预览只检查流程，分数不能解释。</p>` : ""}
    </section>`);
  document.getElementById("start").onclick = () => {
    const age = Number(document.getElementById("age").value);
    const msg = document.getElementById("age-msg");
    if (!age || age < 16 || age > 90) {
      msg.textContent = age && age < 16 ? "这套参照是 16 岁以上成人，16 岁以下不做。" : "请填写 16 到 90 之间的年龄。";
      return;
    }
    state = fresh();
    state.age = age;
    state.startedAt = Date.now();
    state.phase = "instruct";
    save();
    draw();
  };
  const resumeBtn = document.getElementById("resume");
  if (resumeBtn) {
    resumeBtn.onclick = () => {
      if (!state.age) state.age = Number(document.getElementById("age").value) || state.age;
      draw();
      armPhase();
    };
  }
}

function drawInstruct() {
  const spec = current();
  shell(`
    <section class="card">
      <p class="label">${esc(spec.group)} · 第 ${state.si + 1} / ${ORDER.length} 节</p>
      <h2>${esc(spec.title)}</h2>
      <p class="lede">${esc(spec.text)}</p>
      <p class="hint">先看一道不计分的练习，再进入正式题目。${spec.kind === "search" || spec.kind === "coding" ? `正式部分限时 ${Math.round(speedMs() / 1000)} 秒。` : spec.kind === "span" ? "数字只出现一次，看完再输入。" : "这一节不限时。"}</p>
      <div class="row"><button class="btn btn-lg" id="next">看一道练习</button><button class="btn secondary" id="abandon">放弃并重来</button></div>
    </section>`);
  document.getElementById("next").onclick = () => {
    state.phase = "practice";
    save();
    draw();
  };
  document.getElementById("abandon").onclick = () => {
    if (!confirm("放弃这次进度？")) return;
    localStorage.removeItem(KEY);
    spanRun = null;
    state = fresh();
    draw();
  };
}

function practiceItem() {
  const spec = current();
  const bank = form().practice;
  if (spec.id === "similarities" || spec.id === "vocabulary" || spec.id === "analogies") return bank[spec.id];
  if (spec.id === "matrix") return bank.matrix;
  if (spec.id === "series") return seriesPractice;
  if (spec.id === "weights") return weightPractice;
  if (spec.id === "rotation") return rotationPractice;
  return null;
}

function drawPractice() {
  const spec = current();
  if (spec.kind === "span") return drawSpanPractice();
  if (spec.kind === "search") return drawSearchPractice();
  if (spec.kind === "coding") return drawCodingPractice();
  const item = practiceItem();
  shell(`
    <section class="card">
      <p class="label">练习 · 不计分</p>
      <h2>${esc(spec.title)}</h2>
      ${renderItem(spec.kind, item)}
      <div id="feedback"></div>
    </section>`);
  bindPicks((pick) => {
    const ok = pick === item.key;
    document.getElementById("feedback").innerHTML = `<div class="note">${ok ? "对。" : "这题练习的答案不是这个。"} ${esc(item.explain)} <div class="row" style="margin-top:10px"><button class="btn" id="go">开始正式题目</button></div></div>`;
    document.getElementById("go").onclick = () => startReal();
    lock = true;
  });
}

function startReal() {
  state.ii = 0;
  state.answers[current().id] = state.answers[current().id] || [];
  const kind = current().kind;
  state.phase = kind === "span" ? "span" : kind === "search" ? "search" : kind === "coding" ? "coding" : "run";
  if (kind === "search") state.search = { correct: 0, wrong: 0, deadline: Date.now() + speedMs() };
  if (kind === "coding") state.coding = { correct: 0, wrong: 0, deadline: Date.now() + speedMs() };
  save();
  draw();
  armPhase();
}

function speedMs() {
  return state.short ? 25000 : 90000;
}

function clockBar(left) {
  const pct = Math.max(0, Math.min(100, (left / speedMs()) * 100));
  return `<div class="clockbar"><i id="clockfill" style="width:${pct}%"></i></div>`;
}

function paintClock(left) {
  const clock = document.getElementById("clock");
  if (clock) clock.textContent = `${Math.max(0, Math.ceil(left / 1000))}s`;
  const fill = document.getElementById("clockfill");
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, (left / speedMs()) * 100))}%`;
  const host = document.getElementById("clockhost");
  if (host) host.classList.toggle("urgent", left <= 10000);
}

function drawRun() {
  const spec = current();
  const items = itemsOf(spec.id);
  const item = items[state.ii];
  shell(`
    <section class="card">
      <div class="card-head">
        <p class="label">${esc(spec.title)}</p>
        <p class="count">${state.ii + 1} <span>/ ${items.length}</span></p>
      </div>
      ${renderItem(spec.kind, item)}
      ${state.ii === 0 ? `<p class="hint">键盘 <kbd>A</kbd>–<kbd>D</kbd> 或 <kbd>1</kbd>–<kbd>4</kbd> 也能作答。选完直接进入下一题，不能回头改。</p>` : ""}
    </section>`);
  bindPicks((pick) => {
    if (lock) return;
    lock = true;
    const chosen = app().querySelector(`[data-pick="${pick}"]`);
    if (chosen) chosen.classList.add("picked");
    state.answers[spec.id][state.ii] = pick;
    state.ii += 1;
    save();
    later(() => {
      if (state.ii >= items.length) advanceSubtest();
      else draw();
    }, 110);
  });
}

function renderItem(kind, item) {
  if (kind === "mc") {
    return `<p class="stem">${esc(item.stem)}</p><div class="choices">${item.options
      .map((op, i) => `<button class="choice" data-pick="${i}"><span class="k">${LETTERS[i]}</span><span>${esc(op)}</span></button>`)
      .join("")}</div>`;
  }
  if (kind === "matrix") {
    const cells = item.cells.map((spec) => `<div class="cell">${cellSvg(spec)}</div>`).join("");
    const opts = item.options.map((spec, i) => `<button class="opt" data-pick="${i}">${cellSvg(spec)}</button>`).join("");
    return `${item.stem ? `<p class="stem">${esc(item.stem)}</p>` : ""}<div class="matrix"><div class="grid3">${cells}<div class="cell missing">?</div></div><div class="opt-grid">${opts}</div></div>`;
  }
  if (kind === "series") {
    const panels = item.panels.map((spec) => `<div class="cell">${cellSvg(spec)}</div>`).join("");
    const opts = item.options.map((spec, i) => `<button class="opt" data-pick="${i}">${cellSvg(spec)}</button>`).join("");
    return `<div class="series">${panels}<div class="cell missing">?</div></div><div class="opt-grid">${opts}</div>`;
  }
  if (kind === "weights") {
    const eqs = item.eqs.map((eq) => balanceSvg(eq.l, eq.r)).join("");
    const opts = item.options.map((group, i) => `<button class="choice weight-opt" data-pick="${i}"><span class="k">${LETTERS[i]}</span>${balanceSvg(item.left, group)}</button>`).join("");
    return `${eqs}<p class="stem">哪一组放在右边，天平仍然平衡？</p><div class="choices">${opts}</div>`;
  }
  const target = polySvg(item.target, 150);
  const opts = item.options.map((pts, i) => `<button class="opt" data-pick="${i}">${polySvg(pts, 92)}</button>`).join("");
  return `<div class="rot-layout"><div class="rot-target">${target}</div><div class="opt-grid">${opts}</div></div>`;
}

function bindPicks(fn) {
  app().querySelectorAll("[data-pick]").forEach((btn) => {
    btn.onclick = () => fn(Number(btn.dataset.pick));
  });
}

function advanceSubtest() {
  clearTimers();
  state.si += 1;
  state.ii = 0;
  if (state.si >= ORDER.length) {
    state.phase = "result";
    save();
    draw();
    return;
  }
  state.phase = "instruct";
  save();
  draw();
}

function armPhase() {
  if (state.phase === "span") beginSpan();
  if (state.phase === "search") beginSearch();
  if (state.phase === "coding") beginCoding();
}

const SPAN_COND = [
  { id: "forward", title: "顺背", hint: "按看到的顺序输入" },
  { id: "backward", title: "倒背", hint: "按相反顺序输入" },
  { id: "sequence", title: "排序", hint: "按从小到大输入" },
];

let spanRun = null;

function expectedSpan(cond, digits) {
  if (cond.id === "backward") return digits.slice().reverse().join("");
  if (cond.id === "sequence") return digits.slice().sort((a, b) => a - b).join("");
  return digits.join("");
}

function sampleDigits(len, condId) {
  const bag = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  const seq = bag.slice(0, len);
  if (condId === "sequence") {
    const sorted = seq.slice().sort((a, b) => a - b).join("");
    if (seq.join("") === sorted) [seq[0], seq[1]] = [seq[1], seq[0]];
  }
  return seq;
}

function drawSpanPractice() {
  shell(`
    <section class="card">
      <p class="label">练习 · 顺背两位</p>
      <h2>数字广度</h2>
      <div class="digits" id="digit-stage"></div>
      <div id="span-input" hidden>
        <p class="muted">按看到的顺序输入</p>
        <input class="digit-input" id="digits" inputmode="numeric" autocomplete="off" maxlength="2">
        <div class="row" style="margin-top:12px"><button class="btn" id="span-ok">确认</button></div>
      </div>
      <div id="feedback"></div>
    </section>`);
  later(() => playDigits([4, 7], () => {
    document.getElementById("span-input").hidden = false;
    document.getElementById("digits").focus();
  }), 400);
  document.getElementById("span-ok").onclick = () => {
    const got = document.getElementById("digits").value.replace(/\D/g, "");
    const ok = got === "47";
    document.getElementById("feedback").innerHTML = `<div class="note">${ok ? "对。" : "顺序是 4、7。"}倒背和排序的规则会在正式题目前分别写明。<div class="row" style="margin-top:10px"><button class="btn" id="go">开始正式题目</button></div></div>`;
    document.getElementById("go").onclick = () => {
      spanRun = { ci: 0, len: state.short ? 3 : 3, trial: 0, passed: false };
      startReal();
    };
  };
}

function drawSpanShell() {
  const cond = SPAN_COND[spanRun ? spanRun.ci : 0];
  shell(`
    <section class="card">
      <p class="label">数字广度 · ${esc(cond.title)}</p>
      <h2>${esc(cond.hint)}</h2>
      <div class="digits" id="digit-stage"></div>
      <div id="span-input" hidden>
        <input class="digit-input" id="digits" inputmode="numeric" autocomplete="off">
        <div class="row" style="margin-top:12px"><button class="btn" id="span-ok">确认</button></div>
      </div>
    </section>`);
}

function beginSpan() {
  if (!spanRun) {
    spanRun = state.spanRun ? { ...state.spanRun } : { ci: 0, len: 3, trial: 0, passed: false };
  }
  runSpanTrial();
}

function persistSpan() {
  state.spanRun = { ci: spanRun.ci, len: spanRun.len, trial: spanRun.trial, passed: spanRun.passed };
  save();
}

function playDigits(digits, done) {
  const el = document.getElementById("digit-stage");
  let i = 0;
  const step = () => {
    if (!el) return;
    if (i >= digits.length) {
      el.textContent = "";
      done();
      return;
    }
    el.textContent = String(digits[i]);
    const on = state.short ? 240 : 680;
    const off = state.short ? 80 : 220;
    later(() => {
      if (el) el.textContent = "";
      later(() => { i += 1; step(); }, off);
    }, on);
  };
  step();
}

function runSpanTrial() {
  clearTimers();
  const cond = SPAN_COND[spanRun.ci];
  drawSpanShell();
  const digits = sampleDigits(spanRun.len, cond.id);
  spanRun.digits = digits;
  later(() => playDigits(digits, () => openSpanInput(cond, digits)), 500);
}

function openSpanInput(cond, digits) {
  const box = document.getElementById("span-input");
  const input = document.getElementById("digits");
  if (!box || !input) return;
  box.hidden = false;
  input.maxLength = spanRun.len;
  input.value = "";
  input.focus();
  if (state.short) {
    const hint = document.createElement("p");
    hint.className = "fine";
    hint.textContent = `预览直接填 ${expectedSpan(cond, digits)}`;
    box.appendChild(hint);
  }
  const submit = () => {
    if (lock) return;
    const got = input.value.replace(/\D/g, "");
    if (got.length < spanRun.len) return;
    lock = true;
    const ok = got === expectedSpan(cond, digits);
    finishSpanTrial(ok);
  };
  document.getElementById("span-ok").onclick = submit;
  input.onkeydown = (e) => { if (e.key === "Enter") submit(); };
}

function finishSpanTrial(ok) {
  if (state.short) {
    state.span[SPAN_COND[spanRun.ci].id] = ok ? 3 : 2;
    spanRun.ci += 1;
    if (spanRun.ci >= SPAN_COND.length) {
      spanRun = null;
      state.spanRun = null;
      advanceSubtest();
      return;
    }
    lock = false;
    persistSpan();
    runSpanTrial();
    return;
  }
  if (ok) spanRun.passed = true;
  spanRun.trial += 1;
  if (spanRun.trial < 2) {
    lock = false;
    runSpanTrial();
    return;
  }
  if (spanRun.passed && spanRun.len < 9) {
    spanRun.len += 1;
    spanRun.trial = 0;
    spanRun.passed = false;
    lock = false;
    runSpanTrial();
    return;
  }
  state.span[SPAN_COND[spanRun.ci].id] = spanRun.passed ? spanRun.len : Math.max(2, spanRun.len - 1);
  spanRun.ci += 1;
  spanRun.len = 3;
  spanRun.trial = 0;
  spanRun.passed = false;
  if (spanRun.ci >= SPAN_COND.length) {
    spanRun = null;
    state.spanRun = null;
    advanceSubtest();
    return;
  }
  lock = false;
  persistSpan();
  runSpanTrial();
}

function drawSearchPractice() {
  const trial = { targets: [0, 3], probes: [1, 4, 0, 6, 8], present: true };
  shell(`
    <section class="card">
      <p class="label">练习 · 不计时</p>
      <h2>符号检索</h2>
      ${searchHtml(trial)}
      <div id="feedback"></div>
    </section>`);
  bindSearch(trial, (ok) => {
    document.getElementById("feedback").innerHTML = `<div class="note">${ok ? "对，右边出现了圆圈。" : "右边第三个是圆圈，和左边目标相同，应选「有」。"}<div class="row" style="margin-top:10px"><button class="btn" id="go">开始 90 秒</button></div></div>`;
    if (state.short) document.getElementById("go").textContent = "开始 25 秒";
    document.getElementById("go").onclick = () => startReal();
  });
}

function searchHtml(trial) {
  const targets = trial.targets.map((id) => `<div class="key-chip">${symbolSvg(id)}</div>`).join("");
  const probes = trial.probes.map((id) => `<div class="probe">${symbolSvg(id)}</div>`).join("");
  return `<div class="key-row"><span class="fine">目标</span>${targets}</div>
    <div class="probe-row" style="margin:14px 0">${probes}</div>
    <div class="row"><button class="btn" id="yes">有</button><button class="btn secondary" id="no">没有</button></div>`;
}

function makeSearchTrial() {
  const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8].sort(() => Math.random() - 0.5);
  const targets = ids.slice(0, 2);
  const present = Math.random() < 0.55;
  const probes = ids.slice(2, 7);
  if (present) probes[0] = targets[Math.random() < 0.5 ? 0 : 1];
  for (let i = probes.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [probes[i], probes[j]] = [probes[j], probes[i]];
  }
  return { targets, probes, present };
}

function bindSearch(trial, fn) {
  const answer = (present) => fn(present === trial.present);
  document.getElementById("yes").onclick = () => answer(true);
  document.getElementById("no").onclick = () => answer(false);
}

function drawSearchShell() {
  const left = Math.max(0, state.search.deadline - Date.now());
  shell(`
    <section class="card" id="clockhost">
      <div class="card-head"><p class="label">符号检索</p><div class="timer" id="clock">${Math.ceil(left / 1000)}s</div></div>
      ${clockBar(left)}
      <div id="trial"></div>
      <p class="fine">对 ${state.search.correct} · 错 ${state.search.wrong}</p>
    </section>`);
}

function beginSearch() {
  const tick = () => {
    const left = state.search.deadline - Date.now();
    paintClock(left);
    if (left <= 0) {
      clearTimers();
      advanceSubtest();
    }
  };
  speedTick = setInterval(tick, 200);
  nextSearch();
}

function nextSearch() {
  if (Date.now() >= state.search.deadline) return;
  const trial = makeSearchTrial();
  const host = document.getElementById("trial");
  if (!host) return;
  host.innerHTML = searchHtml(trial);
  bindSearch(trial, (ok) => {
    if (ok) state.search.correct += 1;
    else state.search.wrong += 1;
    save();
    const fine = app().querySelector(".fine");
    if (fine) fine.textContent = `对 ${state.search.correct} · 错 ${state.search.wrong}`;
    nextSearch();
  });
}

const CODE_SYMBOL = [0, 3, 2, 7, 5, 4];

function drawCodingPractice() {
  shell(`
    <section class="card">
      <p class="label">练习</p>
      <h2>编码</h2>
      ${codingKey()}
      <p class="prompt-digit" id="code-digit">2</p>
      <div class="key-row" id="code-pad">${CODE_SYMBOL.map((id, i) => `<button class="code-btn" data-code="${i + 1}">${symbolSvg(id)}</button>`).join("")}</div>
      <div id="feedback"></div>
    </section>`);
  app().querySelectorAll("[data-code]").forEach((btn) => {
    btn.onclick = () => {
      const ok = Number(btn.dataset.code) === 2;
      document.getElementById("feedback").innerHTML = `<div class="note">${ok ? "对。" : "数字 2 对应第二个符号。"}<div class="row" style="margin-top:10px"><button class="btn" id="go">${state.short ? "开始 25 秒" : "开始 90 秒"}</button></div></div>`;
      document.getElementById("go").onclick = () => startReal();
    };
  });
}

function codingKey() {
  return `<div class="key-row">${CODE_SYMBOL.map((id, i) => `<div class="key-chip"><div>${symbolSvg(id, 28)}</div><small>${i + 1}</small></div>`).join("")}</div>`;
}

function drawCodingShell() {
  const left = Math.max(0, state.coding.deadline - Date.now());
  shell(`
    <section class="card" id="clockhost">
      <div class="card-head"><p class="label">编码</p><div class="timer" id="clock">${Math.ceil(left / 1000)}s</div></div>
      ${clockBar(left)}
      ${codingKey()}
      <p class="prompt-digit" id="code-digit">1</p>
      <div class="key-row" id="code-pad">${CODE_SYMBOL.map((id, i) => `<button class="code-btn" data-code="${i + 1}">${symbolSvg(id)}</button>`).join("")}</div>
      <p class="fine">完成 ${state.coding.correct}</p>
    </section>`);
}

function beginCoding() {
  let digit = 1 + Math.floor(Math.random() * 6);
  const show = () => {
    const el = document.getElementById("code-digit");
    if (el) el.textContent = String(digit);
  };
  show();
  speedTick = setInterval(() => {
    const left = state.coding.deadline - Date.now();
    paintClock(left);
    if (left <= 0) {
      clearTimers();
      advanceSubtest();
    }
  }, 200);
  app().querySelectorAll("[data-code]").forEach((btn) => {
    btn.onclick = () => {
      if (Date.now() >= state.coding.deadline) return;
      if (Number(btn.dataset.code) === digit) state.coding.correct += 1;
      else state.coding.wrong += 1;
      digit = 1 + Math.floor(Math.random() * 6);
      show();
      const fine = app().querySelector(".fine");
      if (fine) fine.textContent = `完成 ${state.coding.correct}`;
      save();
    };
  });
}

function drawResult() {
  const report = scoreSession({
    form: form(),
    answers: state.answers,
    span: { forward: state.span.forward ?? 2, backward: state.span.backward ?? 2, sequence: state.span.sequence ?? 2 },
    search: state.search || { correct: 0, wrong: 0 },
    coding: state.coding || { correct: 0, wrong: 0 },
  });
  const f = report.fsiq;
  const n = report.nonverbal;
  const gap = f.score - n.score;
  const edge = state.age <= 17 || state.age >= 70;
  const rows = [
    ["类同", report.subtests.similarities],
    ["词汇", report.subtests.vocabulary],
    ["类比", report.subtests.analogies],
    ["矩阵推理", report.subtests.matrix],
    ["图形序列", report.subtests.series],
    ["天平", report.subtests.weights],
    ["心理旋转", report.subtests.rotation],
    ["顺背", report.subtests.forward],
    ["倒背", report.subtests.backward],
    ["排序", report.subtests.sequence],
    ["符号检索", report.subtests.search],
    ["编码", report.subtests.coding],
  ];
  shell(`
    <section class="card">
      ${state.short ? `<p class="note">这是缩短预览，下面的数字只说明计分能跑通，不能当成你的成绩。</p>` : ""}
      <div class="hero">
        <div>
          <p class="label">全量表估计</p>
          <p class="iq">${f.score}</p>
          <div class="meta"><span>${esc(f.band)}</span><span>百分位 ${f.percentile}</span><span>95% 区间 ${f.lo}–${f.hi}</span><span>作答信度 ${report.responseReliability.toFixed(2)}</span></div>
        </div>
        <div>
          <p class="label">非言语估计</p>
          <p class="iq small">${n.score}</p>
          <div class="meta"><span>${esc(n.band)}</span><span>${n.lo}–${n.hi}</span></div>
        </div>
      </div>
      ${bell(f)}
      <div class="bars">
        ${indexBar("言语理解", report.indices.vci)}
        ${indexBar("知觉推理", report.indices.pri)}
        ${indexBar("工作记忆", report.indices.wmi)}
        ${indexBar("加工速度", report.indices.psi)}
      </div>
      ${report.fit.flagged ? `<p class="warn" style="margin-top:16px">易题和难题的对错对不上（约 ${Math.round(report.fit.rate * 100)}% 的难易配对是反的）。这次区间因此加宽，宜再做一次，不要只看点估计。</p>` : ""}
      ${Math.abs(gap) >= 8 ? `<p class="warn" style="margin-top:16px">全量表和非言语估计差了 ${Math.abs(gap)} 分。全量表含中文言语；和非你同一语言的人比较时，看非言语估计。</p>` : ""}
      ${edge ? `<p class="fine">你的年龄在参照组边缘。韦氏还会按年龄表再调整，这里没有用那张表。</p>` : `<p class="fine">参照组是 16 岁以上成人，没有按年龄细分。</p>`}
      <p class="fine report-meta">${reportStamp()}</p>
    </section>
    <section class="card" style="margin-top:14px">
      <h2>分测验</h2>
      <p class="fine">标准分均值 10，标准差 3，和韦氏分测验同一把尺子。1 到 19。</p>
      <table>
        <thead><tr><th>分测验</th><th>原始</th><th>标准分</th></tr></thead>
        <tbody>${rows.map(([name, sub]) => `<tr><td>${name}</td><td>${rawCell(name, sub)}</td><td>${sub.ss}</td></tr>`).join("")}</tbody>
      </table>
      <details class="methods">
        <summary>这次分数怎么来的</summary>
        <p>量尺是离差智商：均值 100，标准差 15；分测验均值 10，标准差 3。这是韦氏量表用的那把尺子，不是「心理年龄 ÷ 生理年龄」。</p>
        <p>每道选择题按三参数逻辑斯蒂模型计分，四选一的猜对率记 0.25。能力用 EAP 估计，先验是标准正态，也就是这把尺子默认的人群分布。</p>
        <p>图形题的难度按规则层数标定：一层规则最容易，数量相加和异或居中，三层规则最难。干扰项各自只破坏一条规则。这是矩阵推理研究里用规则复杂度预测难度的做法，不是从韦氏或瑞文的常模表抄来的。</p>
        <p>言语题的难度按概念有多抽象来排。数字广度的中心点用成人广度的公开范围；符号检索和编码的中心点是这两项任务设计时的预期速度。后两项没有普查常模，所以区间更宽。</p>
        <p>全量表权重是言语理解 0.30、知觉推理 0.32、工作记忆 0.22、加工速度 0.16，按它们与一般智力的大致相关来配。非言语估计去掉言语后重新归一。作答信度 ${report.responseReliability.toFixed(2)} 只反映这次答得稳不稳；公布的区间更宽，因为难度还没有用大样本再校正。${report.fit.flagged ? "这次的难易顺序对不上，区间里已经加上了这一截。" : ""}</p>
        <p>它和韦氏分数可以比高低。它不是心理师用 WAIS 手册换算出的临床分数，不能用于诊断、入学或招聘。</p>
      </details>
      <div class="row" style="margin-top:14px">
        <button class="btn" id="copy">复制结果</button>
        <button class="btn secondary" id="print">打印 / 存 PDF</button>
        <button class="btn secondary" id="again">重新开始</button>
        <a class="btn secondary" href="/">返回首页</a>
      </div>
    </section>`);
  state._report = report;
  document.getElementById("print").onclick = () => window.print();
  document.getElementById("copy").onclick = async () => {
    const text = `认知剖面（韦氏量尺，均值 100，标准差 15）\n全量表估计 ${f.score}（${f.band}，百分位 ${f.percentile}，95% ${f.lo}–${f.hi}，作答信度 ${report.responseReliability.toFixed(2)}）\n非言语估计 ${n.score}（${n.lo}–${n.hi}）\n言语理解 ${report.indices.vci.score}　知觉推理 ${report.indices.pri.score}\n工作记忆 ${report.indices.wmi.score}　加工速度 ${report.indices.psi.score}\n不是 WAIS 临床分数。`;
    try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
    document.getElementById("copy").textContent = "已复制";
  };
  document.getElementById("again").onclick = () => {
    localStorage.removeItem(KEY);
    spanRun = null;
    state = fresh();
    draw();
  };
}

function reportStamp() {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const mins = state.startedAt ? Math.max(1, Math.round((Date.now() - state.startedAt) / 60000)) : null;
  return mins ? `生成于 ${date} · 用时约 ${mins} 分钟` : `生成于 ${date}`;
}

function rawCell(name, sub) {
  if (name === "符号检索") return `净 ${sub.raw}（对 ${sub.detail.correct} / 错 ${sub.detail.wrong}）`;
  if (name === "编码") return `${sub.detail.correct} 个`;
  if (["顺背", "倒背", "排序"].includes(name)) return String(sub.raw);
  return `${sub.raw} / ${sub.n}`;
}

function scalePos(score) {
  return Math.min(100, Math.max(0, ((score - 55) / 90) * 100));
}

function indexBar(name, node) {
  const x = Math.min(98, Math.max(2, scalePos(node.score)));
  const lo = scalePos(node.lo);
  const hi = scalePos(node.hi);
  return `<div class="bar">
    <div class="bar-head"><span>${name}</span><b>${node.score}</b></div>
    <div class="track"><u style="left:${lo}%;width:${Math.max(2, hi - lo)}%"></u><i style="left:${x}%"></i></div>
    <div class="fine">${node.lo}–${node.hi} · ${node.band}</div>
  </div>`;
}

function bell(node) {
  const W = 300;
  const BASE = 70;
  const curve = [];
  const area = [];
  for (let i = 0; i <= 90; i++) {
    const z = -3 + (i / 90) * 6;
    const y = Math.exp(-0.5 * z * z);
    const px = (i / 90) * W;
    const py = BASE - y * 54;
    curve.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    const score = 100 + z * 15;
    if (score >= node.lo && score <= node.hi) area.push(`${px.toFixed(1)},${py.toFixed(1)}`);
  }
  const band = area.length
    ? `<polygon fill="rgba(140,58,34,.14)" points="${area[0].split(",")[0]},${BASE} ${area.join(" ")} ${area[area.length - 1].split(",")[0]},${BASE}"/>`
    : "";
  const x = Math.min(W - 6, Math.max(6, (scalePos(node.score) / 100) * W));
  const ticks = [70, 85, 100, 115, 130]
    .map((v) => {
      const tx = (scalePos(v) / 100) * W;
      return `<line x1="${tx.toFixed(1)}" y1="${BASE}" x2="${tx.toFixed(1)}" y2="${BASE + 4}" stroke="#ddcfba" stroke-width="1"/><text x="${tx.toFixed(1)}" y="${BASE + 15}" text-anchor="middle" font-size="9" fill="#6b5e51">${v}</text>`;
    })
    .join("");
  return `<svg class="bell" viewBox="0 0 ${W} 90" role="img" aria-label="你的估计落在常态分布上的位置：${node.score}，95% 区间 ${node.lo} 到 ${node.hi}">
    ${band}
    <polyline fill="none" stroke="#c9b89e" stroke-width="1.6" points="${curve.join(" ")}"/>
    <line x1="0" y1="${BASE}" x2="${W}" y2="${BASE}" stroke="#ddcfba" stroke-width="1"/>
    ${ticks}
    <line x1="${x.toFixed(1)}" y1="8" x2="${x.toFixed(1)}" y2="${BASE}" stroke="#8c3a22" stroke-width="2"/>
    <circle cx="${x.toFixed(1)}" cy="8" r="3.5" fill="#8c3a22"/>
  </svg>
  <p class="fine bell-note">竖线是你的点估计，浅色区域是 95% 区间。曲线是均值 100、标准差 15 的常态分布。</p>`;
}

document.addEventListener("keydown", (e) => {
  if (state.phase !== "run" && state.phase !== "practice") return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const digit = Number(e.key);
  let index = digit >= 1 && digit <= 4 ? digit - 1 : LETTERS.indexOf(e.key.toUpperCase());
  if (index < 0) return;
  const btn = app().querySelector(`[data-pick="${index}"]`);
  if (btn) {
    e.preventDefault();
    btn.click();
  }
});

window.addEventListener("beforeunload", (e) => {
  if (state.phase !== "intro" && state.phase !== "result" && state.startedAt) {
    e.preventDefault();
    e.returnValue = "";
  }
});

draw();
if (state.phase === "span" || state.phase === "search" || state.phase === "coding") armPhase();
