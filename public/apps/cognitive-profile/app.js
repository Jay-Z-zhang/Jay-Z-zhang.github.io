import { scoreSession } from "./engine.js";
import { buildForm, MODES, modeOf } from "./bank.js";
import { cellSvg, balanceSvg, polySvg, symbolSvg } from "./render.js";
import { GENDERS, genderLabel, buildAiPayload, requestAiReport, renderMarkdown } from "./ai-report.js";

const SECTION_LIST = [
  { id: "similarities", kind: "mc", title: "类同", group: "言语理解", text: "选出两个词语最本质的共同点。若多个选项均有关联，请选择概括程度最高的一项。" },
  { id: "matrix", kind: "matrix", title: "矩阵推理", group: "知觉推理", text: "矩阵右下角缺少一格。规律可能沿行、沿列或同时在行列间起作用，请选出能完整补全矩阵的选项。" },
  { id: "span", kind: "span", title: "数字广度", group: "工作记忆", text: "数字将逐个呈现。顺背按原顺序输入，倒背按相反顺序输入，排序按从小到大输入。作答时请勿出声复述。" },
  { id: "vocabulary", kind: "mc", title: "词汇", group: "言语理解", text: "选出与目标词语含义最接近的解释。" },
  { id: "series", kind: "series", title: "图形序列", group: "知觉推理", text: "图形按照特定规则依次变化，请选出序列中的下一项。" },
  { id: "search", kind: "search", title: "符号检索", group: "加工速度", text: "判断右侧五个符号中是否出现左侧任一目标符号。请在保证准确的前提下尽快作答。" },
  { id: "analogies", kind: "mc", title: "类比", group: "言语理解", text: "根据前两个词语之间的关系，选出与第三个词语构成相同关系的选项。" },
  { id: "weights", kind: "weights", title: "天平", group: "知觉推理", text: "上方天平均已平衡。请仅依据已给出的等量关系，选出能使最后一架天平平衡的组合。" },
  { id: "coding", kind: "coding", title: "编码", group: "加工速度", text: "根据对照表，尽快选择当前数字对应的符号。下方按钮的排列每题都会变化，请对照符号作答。错误不扣分，但会占用作答时间。" },
  { id: "rotation", kind: "rotation", title: "心理旋转", group: "知觉推理", text: "选出由左侧图形旋转后可得到的选项。镜像或形状发生改变的选项均不符合要求。" },
];
const SECTIONS = Object.fromEntries(SECTION_LIST.map((spec) => [spec.id, spec]));

const MODE_NOTE = {
  full: "完整题量，四项指数各由 2–4 个分测验合成，精度最高。",
  quick: "保留全部 10 个分测验，每个分测验按难度均匀抽取约一半题目；置信区间略宽。",
  lite: "每项指数保留 1 个分测验：词汇、矩阵推理、倒背、符号检索；速度任务限时 60 秒并换算到 90 秒标准。置信区间较宽，适合快速了解大致水平。",
};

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
  explain: "正确选项是原图逆时针转 90 度。左右翻转不算。",
};

let timers = [];
let speedTick = null;
let lock = false;
let aiBusy = false;
let state = load() || fresh();

function fresh() {
  return {
    short: SHORT,
    mode: "full",
    age: null,
    gender: null,
    si: 0,
    phase: "intro",
    ii: 0,
    answers: {},
    span: {},
    search: null,
    coding: null,
    startedAt: null,
    finishedAt: null,
    completeTracked: false,
    aiReport: null,
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || saved.short !== SHORT) return null;
    if (!MODES[saved.mode]) saved.mode = "full";
    return saved;
  } catch {
    return null;
  }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
}

function track(name, value) {
  if (state.short) return;
  try { if (typeof window.jzTrack === "function") window.jzTrack(name, value); } catch { /* ignore */ }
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

const formCache = new Map();

function form() {
  const key = `${state.mode}|${state.short}`;
  if (!formCache.has(key)) formCache.set(key, buildForm(state.mode, state.short));
  return formCache.get(key);
}

function mode() {
  return modeOf(state.mode);
}

function sections() {
  return form().sections.map((id) => SECTIONS[id]);
}

function spanConds() {
  return SPAN_COND.filter((cond) => form().span.includes(cond.id));
}

function current() {
  return sections()[state.si];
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
  const total = sections().length;
  return Math.round((state.si / total + innerProgress() / total) * 100);
}

function progressRail() {
  const list = sections();
  const done = state.phase === "result" ? list.length : state.phase === "intro" ? -1 : state.si;
  const inner = state.phase === "intro" || state.phase === "result" ? 0 : innerProgress();
  const segs = list.map((spec, i) => {
    const fill = i < done ? 100 : i === done ? Math.round(inner * 100) : 0;
    const cls = i < done ? "seg done" : i === done ? "seg current" : "seg";
    return `<span class="${cls}" title="${esc(spec.group)} · ${esc(spec.title)}"><i style="width:${fill}%"></i></span>`;
  }).join("");
  return `<div class="rail" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressWidth()}" aria-label="测验进度">${segs}</div>`;
}

function shell(body) {
  const spec = current();
  const note = state.phase === "intro"
    ? (state.short ? "缩短预览" : `${mode().label} · 约 ${mode().minutes} 分钟`)
    : state.phase === "result"
      ? "结果"
      : `${spec.group} · ${state.si + 1} / ${sections().length}`;
  app().innerHTML = `
    <header class="top">
      <a class="mark" href="/" title="返回 Jayz Zhang 首页"><span class="back">←</span><b>IQ 测试</b> · 韦氏量尺</a>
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

const MC_IDS = ["similarities", "vocabulary", "analogies", "matrix", "series", "weights", "rotation"];

function modeStats(id) {
  const f = buildForm(id, state.short);
  const items = MC_IDS.reduce((sum, key) => sum + (f[key] ? f[key].length : 0), 0);
  return { form: f, items, sections: f.sections.length };
}

function planBlock(id) {
  const stats = modeStats(id);
  const groups = [];
  stats.form.sections.forEach((sid) => {
    const spec = SECTIONS[sid];
    const title = sid === "span" && stats.form.span.length === 1 ? "数字广度（倒背）" : spec.title;
    const found = groups.find((g) => g.name === spec.group);
    if (found) found.items.push(title);
    else groups.push({ name: spec.group, items: [title] });
  });
  return `<div class="plan">
    <p class="label">${stats.sections} 节 · 四个指数 · 选择题 ${stats.items} 道</p>
    <ul>${groups.map((g) => `<li><b>${esc(g.name)}</b><span>${g.items.map(esc).join(" · ")}</span></li>`).join("")}</ul>
  </div>`;
}

function modeDetail(id) {
  const m = modeOf(id);
  return `<div class="facts">
        <div class="fact"><b>${state.short ? "约 3 分钟" : `约 ${m.minutes} 分钟`}</b><span>建议一次完成；进度自动保存在当前浏览器</span></div>
        <div class="fact"><b>全量表 + 非言语</b><span>全量表包含中文言语任务；非言语估计便于跨语言比较</span></div>
        <div class="fact"><b>16 岁以上</b><span>以成人为参照；推理任务不限时，加工速度任务限时 ${m.speedSec} 秒</span></div>
      </div>
      <p class="fine mode-note">${esc(m.label)}：${esc(MODE_NOTE[m.id])}</p>
      ${planBlock(id)}`;
}

function modePicker(picked) {
  return `<fieldset class="modes" role="radiogroup" aria-label="作答时长">
    <legend class="label">选择作答时长</legend>
    ${Object.values(MODES).map((m) => {
      const stats = modeStats(m.id);
      return `<label class="mode-card"><input type="radio" name="mode" value="${m.id}"${picked === m.id ? " checked" : ""}><span><b>${esc(m.label)}</b><em>约 ${m.minutes} 分钟</em><small>${stats.sections} 节 · 选择题 ${stats.items} 道</small></span></label>`;
    }).join("")}
  </fieldset>`;
}

function drawIntro() {
  const resume = state.phase === "intro" && state.startedAt && state.si > 0;
  let picked = state.mode || "full";
  shell(`
    <section class="card">
      <h1>IQ 测试</h1>
      <p class="lede">综合认知能力测评，覆盖言语理解、知觉推理、工作记忆与加工速度四项指数。结果以离差智商量尺报告：均值 100，标准差 15，可与韦氏分数在同一量尺上对照。</p>
      <p class="fine"><a href="./zh-cn/">新版 10 分钟测验与语言选择</a></p>
      ${modePicker(picked)}
      <div id="mode-detail">${modeDetail(picked)}</div>
      <p class="fine">本测评采用项目反应理论计分。结果可与韦氏分数对照，但并非依据 WAIS 手册换算的临床分数，不适用于诊断、入学或招聘决策。请在安静环境中独立完成，不借助搜索、计算器或纸笔。</p>
      <div class="row start-row">
        <label class="age-field"><span>年龄</span><input class="age" id="age" type="number" min="10" max="90" inputmode="numeric" value="${state.age ?? ""}"></label>
        <div class="gender-field" role="radiogroup" aria-label="性别"><span>性别</span><div class="pills">${GENDERS.map(([id, label]) => `<label class="pill"><input type="radio" name="gender" value="${id}"${state.gender === id ? " checked" : ""}><span>${label}</span></label>`).join("")}</div></div>
        <button class="btn btn-lg" id="start">开始测验</button>
        ${resume ? `<button class="btn secondary" id="resume">继续上次（${esc(mode().label)}）</button>` : ""}
      </div>
      <p class="fine" id="age-msg"></p>
      <p class="fine">年龄与性别仅用于结果背景说明和匿名汇总统计，不参与计分。</p>
      ${state.short ? `<p class="note">缩短预览仅用于检查流程，分数不具解释意义。</p>` : ""}
    </section>`);
  app().querySelectorAll('input[name="mode"]').forEach((input) => {
    input.onchange = () => {
      picked = input.value;
      document.getElementById("mode-detail").innerHTML = modeDetail(picked);
    };
  });
  const pickedGender = () => {
    const el = app().querySelector('input[name="gender"]:checked');
    return el ? el.value : null;
  };
  document.getElementById("start").onclick = () => {
    const age = Number(document.getElementById("age").value);
    const msg = document.getElementById("age-msg");
    if (!age || age < 16 || age > 90) {
      msg.textContent = age && age < 16 ? "本测评以 16 岁以上成人为参照，暂不适用于 16 岁以下人群。" : "请输入 16 至 90 之间的年龄。";
      return;
    }
    const gender = pickedGender();
    if (!gender) {
      msg.textContent = "请选择性别；如不希望提供，可选择「不愿透露」。";
      return;
    }
    state = fresh();
    state.mode = MODES[picked] ? picked : "full";
    state.age = age;
    state.gender = gender;
    state.startedAt = Date.now();
    state.phase = "instruct";
    save();
    track("iq_start", gender);
    track("iq_mode", state.mode);
    track("iq_section", sections()[0].id);
    draw();
  };
  const resumeBtn = document.getElementById("resume");
  if (resumeBtn) {
    resumeBtn.onclick = () => {
      if (!state.age) state.age = Number(document.getElementById("age").value) || state.age;
      if (!state.gender) state.gender = pickedGender() || "na";
      save();
      track("iq_resume", current().id);
      draw();
      armPhase();
    };
  }
}

function drawInstruct() {
  const spec = current();
  shell(`
    <section class="card">
      <p class="label">${esc(spec.group)} · 第 ${state.si + 1} / ${sections().length} 节</p>
      <h2>${esc(sectionTitle(spec))}</h2>
      <p class="lede">${esc(sectionText(spec))}</p>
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
    track("iq_abandon", spec.id);
    localStorage.removeItem(KEY);
    spanRun = null;
    state = fresh();
    draw();
  };
}

function backwardOnly() {
  return spanConds().length === 1 && spanConds()[0].id === "backward";
}

function sectionTitle(spec) {
  return spec.id === "span" && backwardOnly() ? "数字广度（倒背）" : spec.title;
}

function sectionText(spec) {
  if (spec.id === "span" && backwardOnly()) return "数字将逐个呈现。请按与呈现相反的顺序输入。作答时请勿出声复述。";
  return spec.text;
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
    document.getElementById("feedback").innerHTML = `<div class="note">${ok ? "回答正确。" : "回答有误。"} ${esc(item.explain)} <div class="row" style="margin-top:10px"><button class="btn" id="go">开始正式题目</button></div></div>`;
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
  return state.short ? 25000 : form().speedSec * 1000;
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
      ${state.ii === 0 ? `<p class="hint">可使用键盘 <kbd>A</kbd>–<kbd>D</kbd> 或 <kbd>1</kbd>–<kbd>4</kbd> 作答。选择后自动进入下一题，已作答题目不可修改。</p>` : ""}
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
  if (state.si >= sections().length) {
    state.phase = "result";
    state.finishedAt = state.finishedAt || Date.now();
    save();
    draw();
    return;
  }
  state.phase = "instruct";
  save();
  track("iq_section", current().id);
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
  if (condId === "sequence") {
    const sorted = (arr) => arr.slice().sort((a, b) => a - b).join("");
    for (;;) {
      const seq = [];
      while (seq.length < len) {
        const d = 1 + Math.floor(Math.random() * 9);
        if (seq.filter((x) => x === d).length < 2 && seq[seq.length - 1] !== d) seq.push(d);
      }
      if (seq.join("") !== sorted(seq)) return seq;
    }
  }
  const bag = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag.slice(0, len);
}

function drawSpanPractice() {
  const reverse = backwardOnly();
  shell(`
    <section class="card">
      <p class="label">练习 · ${reverse ? "倒背" : "顺背"}两位</p>
      <h2>${esc(sectionTitle(current()))}</h2>
      <div class="digits" id="digit-stage"></div>
      <div id="span-input" hidden>
        <p class="muted">${reverse ? "按相反顺序输入" : "按看到的顺序输入"}</p>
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
    const ok = got === (reverse ? "74" : "47");
    const after = reverse ? "正式题目从 3 位开始，每个长度 2 试。" : "倒背与排序规则将在对应题组开始前说明。";
    document.getElementById("feedback").innerHTML = `<div class="note">${ok ? "回答正确。" : reverse ? "依次看到 4、7，倒序应输入 7、4。" : "正确顺序为 4、7。"}${after}<div class="row" style="margin-top:10px"><button class="btn" id="go">开始正式题目</button></div></div>`;
    document.getElementById("go").onclick = () => {
      spanRun = { ci: 0, len: state.short ? 3 : 3, trial: 0, passed: false };
      startReal();
    };
  };
}

function drawSpanShell() {
  const cond = spanConds()[spanRun ? spanRun.ci : 0];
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
  const cond = spanConds()[spanRun.ci];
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
    state.span[spanConds()[spanRun.ci].id] = ok ? 3 : 2;
    spanRun.ci += 1;
    if (spanRun.ci >= spanConds().length) {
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
    persistSpan();
    runSpanTrial();
    return;
  }
  if (spanRun.passed && spanRun.len < 9) {
    spanRun.len += 1;
    spanRun.trial = 0;
    spanRun.passed = false;
    lock = false;
    persistSpan();
    runSpanTrial();
    return;
  }
  state.span[spanConds()[spanRun.ci].id] = spanRun.passed ? spanRun.len : Math.max(2, spanRun.len - 1);
  spanRun.ci += 1;
  spanRun.len = 3;
  spanRun.trial = 0;
  spanRun.passed = false;
  if (spanRun.ci >= spanConds().length) {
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
    document.getElementById("feedback").innerHTML = `<div class="note">${ok ? "回答正确：右侧出现了目标圆形。" : "右侧第三个为圆形，与目标相同，应选择「有」。"}<div class="row" style="margin-top:10px"><button class="btn" id="go">开始 ${Math.round(speedMs() / 1000)} 秒</button></div></div>`;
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
      <p class="fine" id="search-count">对 ${state.search.correct} · 错 ${state.search.wrong}</p>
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
    if (Date.now() >= state.search.deadline) return;
    if (ok) state.search.correct += 1;
    else state.search.wrong += 1;
    save();
    const count = document.getElementById("search-count");
    if (count) count.textContent = `对 ${state.search.correct} · 错 ${state.search.wrong}`;
    nextSearch();
  });
}

const CODE_SYMBOL = [0, 3, 2, 7, 5, 4];

function shuffledCodes(prev) {
  for (;;) {
    const order = [1, 2, 3, 4, 5, 6];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (!prev || order.join("") !== prev.join("")) return order;
  }
}

function codePad(order) {
  return order.map((code) => `<button class="code-btn" data-code="${code}" aria-label="符号">${symbolSvg(CODE_SYMBOL[code - 1])}</button>`).join("");
}

function drawCodingPractice() {
  const order = shuffledCodes();
  shell(`
    <section class="card">
      <p class="label">练习</p>
      <h2>编码</h2>
      ${codingKey()}
      <p class="prompt-digit" id="code-digit">2</p>
      <div class="key-row" id="code-pad">${codePad(order)}</div>
      <p class="hint">下方按钮的排列每题都会变化，请根据对照表中的符号作答。</p>
      <div id="feedback"></div>
    </section>`);
  app().querySelectorAll("[data-code]").forEach((btn) => {
    btn.onclick = () => {
      const ok = Number(btn.dataset.code) === 2;
      document.getElementById("feedback").innerHTML = `<div class="note">${ok ? "回答正确。" : "数字 2 对应对照表中 2 上方的符号，请在下方按钮中找到相同的符号。"}<div class="row" style="margin-top:10px"><button class="btn" id="go">开始 ${Math.round(speedMs() / 1000)} 秒</button></div></div>`;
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
      <div class="key-row" id="code-pad"></div>
      <p class="fine" id="code-count">完成 ${state.coding.correct}</p>
    </section>`);
}

function beginCoding() {
  let digit = 1 + Math.floor(Math.random() * 6);
  let order = null;
  const show = () => {
    const el = document.getElementById("code-digit");
    if (el) el.textContent = String(digit);
    const pad = document.getElementById("code-pad");
    if (!pad) return;
    order = shuffledCodes(order);
    pad.innerHTML = codePad(order);
    pad.querySelectorAll("[data-code]").forEach((btn) => {
      btn.onclick = () => answer(Number(btn.dataset.code));
    });
  };
  const answer = (code) => {
    if (Date.now() >= state.coding.deadline) return;
    if (code === digit) state.coding.correct += 1;
    else state.coding.wrong += 1;
    const prev = digit;
    while (digit === prev) digit = 1 + Math.floor(Math.random() * 6);
    show();
    const count = document.getElementById("code-count");
    if (count) count.textContent = `完成 ${state.coding.correct}`;
    save();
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
}

function drawResult() {
  const report = scoreSession({
    form: form(),
    answers: state.answers,
    span: state.span,
    search: state.search || { correct: 0, wrong: 0 },
    coding: state.coding || { correct: 0, wrong: 0 },
  });
  const f = report.fsiq;
  const n = report.nonverbal;
  const gap = f.score - n.score;
  const edge = state.age <= 17 || state.age >= 70;
  if (!state.completeTracked) {
    state.completeTracked = true;
    save();
    track("iq_complete", `${state.mode}-${state.gender || "na"}`);
    track("iq_band", `${state.mode}-${f.band}`);
    if (state.search) track("iq_search", `${state.mode}-${state.search.correct - state.search.wrong}`);
    if (state.coding) track("iq_coding", `${state.mode}-${state.coding.correct}`);
  }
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
  ].filter(([, sub]) => sub);
  const m = mode();
  shell(`
    <section class="card">
      ${state.short ? `<p class="note">当前为缩短预览，以下分数仅用于验证计分流程，不具解释意义。</p>` : ""}
      <p class="label mode-tag">${esc(m.label)} · 约 ${m.minutes} 分钟</p>
      ${m.id !== "full" ? `<p class="note mode-warn">${m.id === "quick" ? "本次为快速版，题量约为标准版的一半，置信区间相应加宽。" : "本次为精简版，每项指数仅由 1 个分测验估计，置信区间明显更宽，宜作为大致参考；需要更稳定的结果，建议完成标准版。"}</p>` : ""}
      <div class="hero">
        <div>
          <p class="label">全量表 IQ</p>
          <p class="iq">${f.score}</p>
          <div class="meta"><span>${esc(f.band)}</span><span>百分位 ${f.percentile}</span><span>95% 区间 ${f.lo}–${f.hi}</span><span>作答信度 ${report.responseReliability.toFixed(2)}</span></div>
        </div>
        <div>
          <p class="label">非言语 IQ</p>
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
      ${report.fit.flagged ? `<p class="warn" style="margin-top:16px">本次作答中约 ${Math.round(report.fit.rate * 100)}% 的难易题对出现反序，作答一致性偏低，置信区间已相应加宽。建议择时重测，并结合区间解读结果。</p>` : ""}
      ${Math.abs(gap) >= 8 ? `<p class="warn" style="margin-top:16px">全量表与非言语估计相差 ${Math.abs(gap)} 分。全量表包含中文言语任务，进行跨语言比较时建议参考非言语估计。</p>` : ""}
      ${edge ? `<p class="fine">你的年龄位于参照组边缘。本测评未按年龄分层建立常模，解读时请予以考虑。</p>` : `<p class="fine">参照组为 16 岁以上成人，未按年龄分层。</p>`}
      <p class="fine report-meta">${state.age ? `${state.age} 岁 · ` : ""}性别：${genderLabel(state.gender)} · ${reportStamp()}</p>
    </section>
    <section class="card" style="margin-top:14px">
      <h2>分测验</h2>
      <p class="fine">标准分均值 10、标准差 3，范围 1–19，与韦氏分测验量尺一致。</p>
      <table>
        <thead><tr><th>分测验</th><th>原始</th><th>标准分</th></tr></thead>
        <tbody>${rows.map(([name, sub]) => `<tr><td>${name}</td><td>${rawCell(name, sub)}</td><td>${sub.ss}</td></tr>`).join("")}</tbody>
      </table>
      <details class="methods">
        <summary>计分方法说明</summary>
        <p>量尺采用离差智商：指数均值 100、标准差 15；分测验均值 10、标准差 3，与韦氏量表一致，而非比率智商（心理年龄 ÷ 实际年龄）。</p>
        <p>选择题采用三参数逻辑斯蒂模型（3PL）计分，四选一猜测参数为 0.25；能力参数以 EAP 估计，先验为标准正态分布。</p>
        <p>图形题难度依据规则复杂度标定：单一规则最易，数量相加与异或居中，三层规则最难；每个干扰项只违反一条规则。该方法参照矩阵推理研究中以规则复杂度预测题目难度的范式。</p>
        <p>言语题难度按概念抽象程度排序。数字广度参照成人广度的公开范围；符号检索与编码以任务设计的预期速度为中心点。由于尚未建立大样本常模，相关区间相应加宽。</p>
        <p>快速版与精简版从同一题库按难度由易到难均匀抽题，题目参数与量尺和标准版一致，可直接比较；题量减少带来的测量误差已计入置信区间。精简版的速度任务限时 60 秒，成绩按 90 秒标准折算。</p>
        <p>全量表权重为言语理解 0.30、知觉推理 0.32、工作记忆 0.22、加工速度 0.16，依据各指数与一般智力因素的相关程度配置；非言语估计去除言语理解后重新归一。作答信度 ${report.responseReliability.toFixed(2)} 反映本次作答的一致性；由于题目难度尚未经大样本校准，报告的置信区间相应更宽。${report.fit.flagged ? "本次作答一致性偏低，区间已额外加宽。" : ""}</p>
        <p>使用范围：结果可与韦氏分数在同一量尺上对照，但并非依据 WAIS 手册换算的临床分数，不适用于诊断、入学或招聘决策。</p>
      </details>
      <div class="row" style="margin-top:14px">
        <button class="btn" id="copy">复制结果</button>
        <button class="btn secondary" id="print">打印 / 存 PDF</button>
        <button class="btn secondary" id="again">重新开始</button>
        <a class="btn secondary" href="/">返回首页</a>
      </div>
    </section>
    ${aiCard()}`);
  state._report = report;
  bindAi(report);
  document.getElementById("print").onclick = () => {
    track("iq_print");
    window.print();
  };
  document.getElementById("copy").onclick = async () => {
    const text = `IQ 测试 · ${m.label}（韦氏量尺，均值 100，标准差 15）\n全量表 IQ ${f.score}（${f.band}，百分位 ${f.percentile}，95% ${f.lo}–${f.hi}，作答信度 ${report.responseReliability.toFixed(2)}）\n非言语 IQ ${n.score}（${n.lo}–${n.hi}）\n言语理解 ${report.indices.vci.score}　知觉推理 ${report.indices.pri.score}\n工作记忆 ${report.indices.wmi.score}　加工速度 ${report.indices.psi.score}\n注：可与韦氏量尺对照，非 WAIS 临床分数。`;
    try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
    track("iq_copy");
    document.getElementById("copy").textContent = "已复制";
  };
  document.getElementById("again").onclick = () => {
    track("iq_restart");
    localStorage.removeItem(KEY);
    spanRun = null;
    state = fresh();
    draw();
  };
}

function aiCard() {
  const disabled = state.short;
  return `<section class="card ai-card" style="margin-top:14px">
      <div class="card-head"><div><p class="label">AI 解读 · DeepSeek</p><h2>个人分析报告</h2></div></div>
      <p class="fine">根据本次的汇总分数生成文字解读。仅发送年龄、性别和各项分数，不包含逐题作答；内容由模型生成，请结合置信区间理解。</p>
      <div class="ai-body" id="ai-body">${state.aiReport ? renderMarkdown(state.aiReport) : ""}</div>
      <div class="row ai-row">
        <button class="btn" id="ai-run"${disabled ? " disabled" : ""}>${state.aiReport ? "重新生成" : "生成分析报告"}</button>
      </div>
      <p class="fine" id="ai-msg">${disabled ? "缩短预览的分数不具解释意义，不提供 AI 报告。" : ""}</p>
    </section>`;
}

function bindAi(report) {
  const btn = document.getElementById("ai-run");
  if (!btn || state.short) return;
  btn.onclick = async () => {
    if (aiBusy) return;
    aiBusy = true;
    const body = document.getElementById("ai-body");
    const msg = document.getElementById("ai-msg");
    btn.disabled = true;
    btn.textContent = "正在生成…";
    msg.textContent = "通常需要 15–40 秒，请保持页面打开。";
    body.classList.add("loading");
    track("iq_ai_run");
    const minutes = state.startedAt ? Math.max(1, Math.round(((state.finishedAt || Date.now()) - state.startedAt) / 60000)) : null;
    try {
      const text = await requestAiReport(buildAiPayload(report, { age: state.age, gender: state.gender, minutes, mode: mode() }));
      state.aiReport = text;
      save();
      body.innerHTML = renderMarkdown(text);
      msg.textContent = "";
      track("iq_ai_ok");
    } catch (err) {
      msg.textContent = `生成失败：${err.message}`;
      track("iq_ai_error");
    } finally {
      aiBusy = false;
      body.classList.remove("loading");
      btn.disabled = false;
      btn.textContent = state.aiReport ? "重新生成" : "生成分析报告";
    }
  };
}

function reportStamp() {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const mins = state.startedAt ? Math.max(1, Math.round(((state.finishedAt || Date.now()) - state.startedAt) / 60000)) : null;
  return mins ? `生成于 ${date} · 用时约 ${mins} 分钟` : `生成于 ${date}`;
}

function rawCell(name, sub) {
  if (name === "符号检索") return `净 ${sub.raw}（对 ${sub.detail.correct} / 错 ${sub.detail.wrong}${sub.seconds !== 90 ? ` · ${sub.seconds} 秒` : ""}）`;
  if (name === "编码") return `${sub.detail.correct} 个${sub.seconds !== 90 ? `（${sub.seconds} 秒）` : ""}`;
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
  <p class="fine bell-note">竖线为点估计，浅色区域为 95% 置信区间；曲线为均值 100、标准差 15 的常态分布。</p>`;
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
