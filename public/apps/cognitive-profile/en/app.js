import { scoreSession } from "../engine.js";
import { buildForm } from "../bank.js";
import { cellSvg, symbolSvg } from "../render.js";
import { requestAiReport, renderMarkdown } from "../ai-report.js";

const CHECKOUT_URL = "";
const locale = document.documentElement.lang.toLowerCase();
const { default: copy } = await import(`./locales/${locale}.js`);
const KEY = locale === "en" ? "cognitive-profile-en-v1" : `cognitive-profile-short-${locale}`;
const t = (key, values = {}) => copy[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
const query = new URLSearchParams(location.search);
const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const reportPreview = isLocal && query.get("paid") === "1";
const landingTitle = document.title;
const LITE_VOCAB = new Set(["vc-1", "vc-3", "vc-5", "vc-7", "vc-9", "vc-10", "vc-12", "vc-15", "vc-17"]);
const EN_VOCAB = {
  "vc-1": ["Which meaning is closest to “dawn”?", ["The brightest part of the day", "The first light of day", "The last light of day", "A cloudy day"], 1],
  "vc-2": ["Which meaning is closest to “drought”?", ["A heavy downpour", "A long period with too little rain", "A windy spell", "A freeze"], 1],
  "vc-3": ["Which meaning is closest to “humility”?", ["Speaking quickly", "Not presenting yourself as more than you are", "Enjoying crowds", "Having a strong memory"], 1],
  "vc-4": ["Which meaning is closest to “migration”?", ["Resting in one place", "Moving as a group to another place with the season or the need", "Getting lost", "Building a nest"], 1],
  "vc-5": ["Which meaning is closest to “flaw”?", ["Complete perfection", "A small defect", "A price", "A signature"], 1],
  "vc-6": ["Which meaning is closest to “weigh one's words”?", ["Drink something in one swallow", "Consider the wording or the choice with care", "Read aloud", "Guess at random"], 1],
  "vc-7": ["Which meaning is closest to “silence” as a deliberate act?", ["Argue loudly", "Intentionally say nothing", "Write a letter", "Nod"], 1],
  "vc-8": ["Which meaning is closest to “expedient”?", ["The permanent best solution", "A workable step taken for the situation at hand", "A legal requirement", "Accidental good luck"], 1],
  "vc-9": ["Which meaning is closest to “corroboration”?", ["An argument against a claim", "Evidence that supports a claim", "An unverified rumor", "A final conclusion"], 1],
  "vc-10": ["Which meaning is closest to “paradox”?", ["An obvious mistake in a calculation", "A statement that seems self-contradictory but may be true", "A short saying that offers advice", "An experiment with an unexpected result"], 1],
  "vc-11": ["Which meaning is closest to “redundancy”?", ["Just enough", "Repetition beyond what is needed", "Extreme scarcity", "Neat arrangement"], 1],
  "vc-12": ["Which meaning is closest to “threshold”?", ["A record high", "The line at which something is just noticed or triggered", "An average", "The finish"], 1],
  "vc-13": ["Which meaning is closest to “paradigm”?", ["A single exception", "The framework a field treats as its default", "A component", "A list"], 1],
  "vc-14": ["In a workflow, which meaning is closest to “bottleneck”?", ["The easiest step", "The step that limits the speed of the whole process", "The person who signs last", "A backup plan"], 1],
  "vc-15": ["Which meaning is closest to “hamper”?", ["Give someone a hand", "Make progress more difficult", "Injure an arm", "Check repeatedly"], 1],
  "vc-16": ["Which meaning is closest to “criterion”?", ["An old coin", "A standard treated as the rule", "A border on a map", "A guess not yet tested"], 1],
  "vc-17": ["Which meaning is closest to “crux”?", ["A polite gesture", "The most important part of a problem", "A long quotation", "A minor example"], 1],
};
const INDEXES = ["vci", "pri", "wmi", "psi"].map((id, index) => [id, copy.areas[index]]);
const list = new Intl.ListFormat(locale);
const STEPS = [
  { id: "vocabulary", kind: "mc" },
  { id: "matrix", kind: "matrix" },
  { id: "span", kind: "span" },
  { id: "search", kind: "search" },
];

let timers = [];
let speedTick = null;
let lock = false;
let aiBusy = false;
let state = load() || fresh();
let spanRun = state.spanRun || null;
let bank = buildLocalizedForm();
const landing = app().innerHTML;

function fresh() {
  return { phase: "intro", si: 0, ii: 0, answers: {}, span: {}, spanRun: null, search: null, startedAt: null, finishedAt: null, age: null, gender: null, completeTracked: false, aiReport: null, balancedVocabulary: true, preview: isLocal && query.get("short") === "1" };
}
function load() {
  try { const saved = JSON.parse(localStorage.getItem(KEY) || "null"); return saved && saved.phase ? saved : null; } catch { return null; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ } }
function track(name, value) {
  if (state.preview || reportPreview) return;
  try { if (typeof window.jzTrack === "function") window.jzTrack(name, value); } catch { /* ignore */ }
}
function clearTimers() {
  timers.forEach(clearTimeout);
  timers = [];
  if (speedTick) clearInterval(speedTick);
  speedTick = null;
}
function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
function esc(value) { return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])); }
function current() { return STEPS[state.si]; }
function itemsOf(id) { return bank[id]; }
function app() { return document.getElementById("app"); }

function buildLocalizedForm() {
  const form = buildForm("lite", false);
  const vocabulary = locale === "en" ? EN_VOCAB : copy.vocabulary;
  if (vocabulary) {
    if (form.vocabulary.length !== LITE_VOCAB.size || form.vocabulary.some(({ id }) => !LITE_VOCAB.has(id) || !vocabulary[id])) {
      throw new Error(`Vocabulary for ${locale} is out of sync with the lite form.`);
    }
    form.vocabulary = form.vocabulary.map((item) => {
      const [stem, choices, translatedKey] = vocabulary[item.id];
      if (locale === "en" && !state.balancedVocabulary) return { ...item, stem, options: choices, key: translatedKey };
      const options = choices.slice();
      [options[item.key], options[translatedKey]] = [options[translatedKey], options[item.key]];
      return { ...item, stem, options };
    });
  }
  if (locale === "en") form.practice.vocabulary = {
    stem: "Which meaning is closest to “noon”?",
    options: ["The middle of the night", "The time of day when the sun is highest", "Early morning", "The end of the month"],
    key: 1,
    explain: "Noon is the middle of the day, when the sun is at its highest.",
  };
  if (copy.vocabularyPractice) form.practice.vocabulary = copy.vocabularyPractice;
  form.practice.matrix.stem = copy.matrix;
  form.practice.matrix.explain = copy.matrixExplain;
  return form;
}

function shell(body) {
  const completed = state.si === STEPS.length;
  const title = completed ? copy.results : copy.steps[state.si];
  const position = completed ? copy.complete : t("section", { number: state.si + 1, total: STEPS.length });
  document.title = `${title} | ${copy.name}`;
  document.body.classList.add("session");
  app().innerHTML = `<div class="assessment">
    <div class="progress">
      <div class="progress-meta fine"><span>${position}</span><span>${title}</span></div>
      <div class="rail" role="progressbar" aria-label="${copy.progress}" aria-valuemin="0" aria-valuemax="${STEPS.length}" aria-valuenow="${state.si}">${STEPS.map((_, index) => `<span class="${index < state.si ? "done" : index === state.si ? "current" : ""}"></span>`).join("")}</div>
    </div>${body}
  </div>`;
  app().querySelector("h2").focus();
}

function draw() {
  lock = false;
  clearTimers();
  if (state.phase === "intro") return bindIntro();
  if (state.phase === "instruct") return drawInstruct();
  if (state.phase === "practice") return drawPractice();
  if (state.phase === "run") return drawRun();
  if (state.phase === "span") return drawSpan();
  if (state.phase === "search") return drawSearch();
  return drawResult();
}

function begin(ageField, gender) {
  const rawAge = ageField.value.normalize("NFKC").trim();
  const msg = document.getElementById("msg");
  const age = rawAge ? Number(rawAge) : null;
  if (rawAge && (!/^\d{2}$/.test(rawAge) || age < 16 || age > 90)) {
    msg.textContent = copy.ageError;
    ageField.setAttribute("aria-invalid", "true");
    ageField.closest("details").open = true;
    ageField.focus();
    return;
  }
  state = fresh();
  bank = buildLocalizedForm();
  state.age = age;
  state.gender = gender || "na";
  state.startedAt = Date.now();
  state.phase = "instruct";
  save();
  track("iq_mode", `${locale}-lite`);
  track("iq_start", `${locale}-${state.gender}`);
  track("iq_section", STEPS[0].id);
  draw();
}
function bindIntro() {
  document.title = landingTitle;
  document.body.classList.remove("session");
  if (!document.getElementById("start-form")) app().innerHTML = landing;
  const form = document.getElementById("start-form");
  const button = document.getElementById("start");
  const reset = document.getElementById("reset-session");
  const canResume = state.phase !== "intro";
  button.disabled = false;
  if (canResume) {
    button.textContent = state.phase === "result" ? copy.viewResult : copy.resume;
    reset.hidden = false;
    reset.onclick = () => {
      if (window.confirm(copy.reset)) resetSession();
    };
    document.getElementById("optional-details").hidden = true;
  }
  form.elements.age.oninput = () => {
    form.elements.age.removeAttribute("aria-invalid");
    document.getElementById("msg").textContent = "";
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (canResume) {
      const url = new URL(location.href);
      url.searchParams.delete("overview");
      url.hash = "";
      history.replaceState(null, "", url);
      draw();
      return;
    }
    begin(form.elements.age, form.elements.gender.value);
  };
}

function resetSession() {
  track("iq_restart", locale);
  state = fresh();
  spanRun = null;
  save();
  app().innerHTML = landing;
  draw();
  document.getElementById("start").focus();
}

function drawInstruct() {
  shell(`<section class="task-panel">
    <h2 tabindex="-1">${copy.steps[state.si]}</h2><p class="intro">${copy.instructions[state.si]}</p>
    <div class="actions"><button class="button primary" id="next">${copy.tryPractice} <span aria-hidden="true">→</span></button></div>
  </section>`);
  document.getElementById("next").onclick = () => { state.phase = "practice"; save(); draw(); };
}

function renderChoices(item, kind) {
  const heading = `<h2 class="stem" tabindex="-1" id="question">${esc(item.stem || copy.matrix)}</h2>`;
  if (kind === "mc") return `${heading}<div class="choices" role="group" aria-labelledby="question">${item.options.map((option, index) => `<button class="choice" aria-pressed="false" data-pick="${index}"><b aria-hidden="true">${String.fromCharCode(65 + index)}</b><span>${esc(option)}</span></button>`).join("")}</div>`;
  const cells = item.cells.map((cell) => `<div class="cell">${cellSvg(cell)}</div>`).join("");
  const choices = item.options.map((option, index) => {
    const letter = String.fromCharCode(65 + index);
    return `<button class="choice fig" aria-label="${t("option", { letter })}" aria-pressed="false" data-pick="${index}"><b aria-hidden="true">${letter}</b>${cellSvg(option)}</button>`;
  }).join("");
  return `${heading}<div class="matrix"><div class="grid3" role="img" aria-label="${copy.matrixLabel}">${cells}<div class="cell missing" aria-hidden="true">?</div></div><div class="figure-choices" role="group" aria-label="${copy.options}">${choices}</div></div>`;
}

function bindPicks(onSubmit) {
  const submit = document.getElementById("submit-answer");
  const options = [...app().querySelectorAll("[data-pick]")];
  let selected = null;
  options.forEach((button) => {
    button.onclick = () => {
      selected = Number(button.dataset.pick);
      options.forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
      submit.disabled = false;
    };
  });
  submit.onclick = () => { if (selected !== null) onSubmit(selected); };
}

function showPracticeFeedback(text, label = copy.startSection) {
  const feedback = document.getElementById("feedback");
  feedback.textContent = text;
  feedback.hidden = false;
  const submit = document.getElementById("submit-answer");
  if (submit) submit.hidden = true;
  app().querySelectorAll("[data-pick]").forEach((option) => { option.disabled = true; });
  const start = document.getElementById("go");
  start.textContent = label;
  start.hidden = false;
  start.onclick = startReal;
  feedback.focus();
}

function drawPractice() {
  const step = current();
  if (step.kind === "span") return drawSpanPractice();
  if (step.kind === "search") return drawSearchPractice();
  const item = bank.practice[step.id];
  shell(`<section class="task-panel">
    <p class="eyebrow">${copy.practice}</p>${renderChoices(item, step.kind)}
    <p class="note" id="feedback" tabindex="-1" hidden></p>
    <div class="actions"><button class="button primary" id="submit-answer" disabled>${copy.check}</button><button class="button primary" id="go" hidden>${copy.startSection}</button></div>
  </section>`);
  bindPicks((pick) => showPracticeFeedback(pick === item.key ? `${copy.correct} ${item.explain}` : item.explain));
}
function startReal() {
  state.ii = 0;
  state.answers[current().id] = [];
  state.phase = current().kind === "span" ? "span" : current().kind === "search" ? "search" : "run";
  if (current().kind === "search") state.search = { correct: 0, wrong: 0, deadline: Date.now() + (state.preview ? 1500 : bank.speedSec * 1000) };
  save(); draw();
}
function drawRun() {
  const step = current();
  const items = itemsOf(step.id);
  const item = items[state.ii];
  if (!item) return advance();
  shell(`<section class="task-panel">
    <p class="eyebrow">${t("question", { number: state.ii + 1, total: items.length })}</p>${renderChoices(item, step.kind)}
    <div class="actions"><button class="button primary" id="submit-answer" disabled>${copy.next} <span aria-hidden="true">→</span></button></div>
  </section>`);
  bindPicks((pick) => {
    if (lock) return;
    lock = true;
    state.answers[step.id][state.ii] = pick;
    state.ii += 1;
    if (state.ii >= items.length) return advance();
    save();
    draw();
  });
}

function renderSpan(title, label, digits, onSubmit, practice = false) {
  shell(`<section class="task-panel">
    <p class="eyebrow">${label}</p><h2 tabindex="-1">${title}</h2>
    <div class="digit-workspace">
      <div class="digits" id="stage"><span class="fine">${copy.ready}</span></div>
      <form class="digit-entry" id="entry" hidden>
        <label for="digits">${copy.reverse}</label>
        <input class="digit-input" id="digits" inputmode="numeric" maxlength="${digits.length}" autocomplete="off">
        <div class="actions"><button class="button primary" id="submit-answer" type="submit" disabled>${practice ? copy.check : copy.next}</button></div>
      </form>
    </div>
    ${practice ? `<p class="note" id="feedback" tabindex="-1" hidden></p><div class="actions"><button class="button primary" id="go" hidden>${copy.startSection}</button></div>` : ""}
  </section>`);
  const stage = document.getElementById("stage");
  const entry = document.getElementById("entry");
  const input = document.getElementById("digits");
  const submit = document.getElementById("submit-answer");
  input.oninput = () => {
    input.value = input.value.normalize("NFKC").replace(/\D/g, "").slice(0, digits.length);
    submit.disabled = input.value.length !== digits.length;
  };
  entry.onsubmit = (event) => {
    event.preventDefault();
    if (lock || input.value.length !== digits.length) return;
    lock = true;
    onSubmit(input.value === digits.slice().reverse().join(""));
  };
  later(() => play(digits, () => {
    stage.hidden = true;
    entry.hidden = false;
    if (matchMedia("(pointer: fine)").matches) input.focus({ preventScroll: true });
  }), 300);
}

function drawSpanPractice() {
  renderSpan(copy.watch, copy.practice, [4, 7], (correct) => {
    document.getElementById("digits").readOnly = true;
    showPracticeFeedback(`${correct ? `${copy.correct} ` : ""}${copy.reverseExplain}`);
  }, true);
}
function play(digits, done) {
  const stage = document.getElementById("stage");
  let index = 0;
  const tick = () => {
    if (!stage || index >= digits.length) { if (stage) stage.textContent = ""; done(); return; }
    stage.textContent = String(digits[index]);
    later(() => { stage.textContent = ""; later(() => { index += 1; tick(); }, 180); }, 620);
  };
  tick();
}
function sample(length) {
  const bag = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag.slice(0, length);
}
function drawSpan() {
  if (!spanRun) spanRun = { len: 3, trial: 0, passed: false };
  state.spanRun = spanRun;
  save();
  const digits = sample(spanRun.len);
  renderSpan(copy.watch, t("sequence", { length: spanRun.len, number: spanRun.trial + 1 }), digits, (correct) => {
    if (correct) spanRun.passed = true;
    spanRun.trial += 1;
    if (spanRun.trial < 2) return draw();
    state.span.backward = spanRun.passed ? spanRun.len : Math.max(2, spanRun.len - 1);
    if (spanRun.passed && spanRun.len < 9) {
      spanRun = { len: spanRun.len + 1, trial: 0, passed: false };
      return draw();
    }
    state.spanRun = null;
    spanRun = null;
    advance();
  });
}

function searchTrial() {
  const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const targets = ids.slice(0, 2);
  const probes = ids.slice(2, 7);
  const present = Math.random() < 0.55;
  if (present) probes[0] = targets[Math.random() < 0.5 ? 0 : 1];
  for (let i = probes.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [probes[i], probes[j]] = [probes[j], probes[i]];
  }
  return { targets, probes, present };
}
function renderSymbols(trial) {
  const tiles = (list) => list.map((id) => `<div class="symbol">${symbolSvg(id)}</div>`).join("");
  document.getElementById("trial").innerHTML = `
    <div class="symbol-group"><p class="fine">${copy.targets}</p><div class="symbols">${tiles(trial.targets)}</div></div>
    <div class="symbol-group"><p class="fine">${copy.searchRow}</p><div class="symbols">${tiles(trial.probes)}</div></div>`;
}
const searchActions = `<div class="search-actions"><button class="button" id="yes">${copy.match}</button><button class="button" id="no">${copy.noMatch}</button></div>`;

function drawSearchPractice() {
  const trial = { targets: [0, 3], probes: [1, 4, 0, 6, 8], present: true };
  shell(`<section class="task-panel"><p class="eyebrow">${copy.practice}</p><h2 tabindex="-1">${copy.search}</h2>
    <div id="trial"></div>${searchActions}
    <p class="note" id="feedback" tabindex="-1" hidden></p>
    <div class="actions"><button class="button primary" id="go" hidden>${copy.startSection}</button></div>
  </section>`);
  renderSymbols(trial);
  const answer = (match) => {
    document.getElementById("yes").disabled = true;
    document.getElementById("no").disabled = true;
    showPracticeFeedback(`${match ? `${copy.correct} ` : ""}${copy.searchExplain}`, t("startTimed", { seconds: bank.speedSec }));
  };
  document.getElementById("yes").onclick = () => answer(true);
  document.getElementById("no").onclick = () => answer(false);
}
function drawSearch() {
  const left = Math.max(0, state.search.deadline - Date.now());
  if (!left) return advance();
  const duration = state.preview ? 1.5 : bank.speedSec;
  shell(`<section class="task-panel">
    <div class="symbol-header"><h2 tabindex="-1">${copy.search}</h2><span class="timer" id="clock" role="timer">${t("seconds", { number: Math.ceil(left / 1000) })}</span></div>
    <progress class="timer-bar" id="timer-bar" aria-label="${copy.remaining}" max="${duration}" value="${left / 1000}"></progress>
    <div id="trial"></div>${searchActions}
  </section>`);
  const clock = document.getElementById("clock");
  const bar = document.getElementById("timer-bar");
  let trial = searchTrial();
  renderSymbols(trial);
  const answer = (match) => {
    if (Date.now() >= state.search.deadline) return;
    if (match === trial.present) state.search.correct += 1;
    else state.search.wrong += 1;
    save();
    trial = searchTrial();
    renderSymbols(trial);
  };
  document.getElementById("yes").onclick = () => answer(true);
  document.getElementById("no").onclick = () => answer(false);
  speedTick = setInterval(() => {
    const remaining = state.search.deadline - Date.now();
    if (remaining <= 0) return advance();
    clock.textContent = t("seconds", { number: Math.ceil(remaining / 1000) });
    bar.value = remaining / 1000;
  }, 100);
}

function advance() {
  if (state.phase === "result") return;
  state.si += 1;
  state.ii = 0;
  if (state.si >= STEPS.length) {
    state.phase = "result";
    state.finishedAt = Date.now();
    state.spanRun = null;
  } else state.phase = "instruct";
  save();
  if (state.phase === "instruct") track("iq_section", current().id);
  draw();
}

function range(score) {
  if (score >= 120) return copy.above;
  if (score >= 110) return "110–119";
  if (score >= 90) return "90–109";
  if (score >= 80) return "80–89";
  return copy.below;
}
function strongest(report) {
  const top = Math.max(...INDEXES.map(([id]) => report.indices[id].score));
  return INDEXES.filter(([id]) => report.indices[id].score === top).map(([, name]) => name);
}

function interpretationPayload(report) {
  const scoreLine = (label, { score, lo, hi }) => `${label}: ${score} (${copy.interval} ${lo}–${hi})`;
  const summary = [
    `${copy.name} · ${copy.assessment}`,
    scoreLine(copy.overall, report.fsiq),
    ...INDEXES.map(([id, name]) => scoreLine(name, report.indices[id])),
  ];
  if (state.age !== null) summary.push(`${copy.age}: ${state.age}`);
  if (copy.genders[state.gender]) summary.push(`${copy.gender}: ${copy.genders[state.gender]}`);
  return {
    model: "deepseek-chat",
    temperature: 0.4,
    max_tokens: 1800,
    x_kind: "iq",
    messages: [
      { role: "system", content: `Write the entire interpretation in ${copy.language}. Use only the supplied summary. Use these Markdown headings: ${copy.reportHeadings}. Explain uncertainty in plain language. Treat differences below 10 points as too small to interpret here. Avoid population rankings, cross-language comparisons, and inferences based on demographics. Explain that this short assessment is for personal insight and cannot support diagnosis, admissions, or hiring.` },
      { role: "user", content: summary.join("\n") },
    ],
  };
}

function drawResult() {
  const report = scoreSession({ form: bank, answers: state.answers, span: { forward: 0, backward: state.span.backward ?? 2, sequence: 0 }, search: state.search || { correct: 0, wrong: 0 }, coding: { correct: 0, wrong: 0 } });
  const full = report.fsiq;
  if (!state.completeTracked) {
    state.completeTracked = true;
    save();
    track("iq_complete", `${locale}-${state.gender || "na"}`);
    track("iq_band", `${locale}-${full.band}`);
    if (state.search) track("iq_search", `${locale}-${state.search.correct - state.search.wrong}`);
  }
  const areas = strongest(report);
  const fullReport = `<section class="report-section">
    <h3>${copy.scoreAreas}</h3>
    <dl class="scores">${INDEXES.map(([id, name]) => {
      const { score, lo, hi } = report.indices[id];
      return `<div><dt>${name}</dt><dd><b>${score}</b><small>${copy.interval} ${lo}–${hi}</small></dd></div>`;
    }).join("")}</dl>
  </section><section class="report-section">
    <h3>${copy.interpretation}</h3>
    <p class="fine">${copy.dataNotice} <a href="./privacy/">${copy.privacy}</a></p>
    <div class="analysis" id="ai"></div>
    <div class="actions"><button class="button" id="ai-run" ${state.preview ? "disabled" : ""}>${state.aiReport ? copy.generateAgain : copy.generate}</button></div>
    <p class="fine" id="ai-msg" role="status"></p>
  </section>`;
  const reportDetails = `<section class="report-section">
    <h3>${copy.fullReport}</h3>
    <p>${copy.offer}</p>
    ${CHECKOUT_URL ? `<a class="button primary" id="unlock" href="${CHECKOUT_URL}">${copy.getReport}</a>` : `<p class="fine">${copy.unavailable}</p>`}
  </section>`;
  shell(`<section class="report">
    <p class="eyebrow">${copy.assessment}${state.preview || reportPreview ? ` · ${copy.preview}` : ""}</p>
    <h2 tabindex="-1">${reportPreview ? copy.yourReport : copy.yourResult}</h2>
    ${state.preview ? `<p class="note">${copy.previewNote}</p>` : ""}
    <p class="score-label fine">${reportPreview ? copy.overall : copy.range}</p>
    <p class="score">${reportPreview ? full.score : range(full.score)}</p>
    <p class="result-detail"><span class="fine">${reportPreview ? copy.interval : areas.length > 1 ? copy.jointHighest : copy.highest}</span><b>${reportPreview ? `${full.lo}–${full.hi}` : list.format(areas)}</b></p>
    <p class="fine">${copy.scoreNote}</p>
    ${reportPreview ? fullReport : reportDetails}
    <div class="actions"><a class="button" href="?overview=1">${copy.overview}</a></div>
  </section>`);
  const unlock = document.getElementById("unlock");
  if (unlock) unlock.onclick = () => track("iq_unlock_click", "checkout");
  const ai = document.getElementById("ai");
  if (ai && state.aiReport) ai.innerHTML = renderMarkdown(state.aiReport);
  const button = document.getElementById("ai-run");
  if (button) button.onclick = async () => {
    if (aiBusy) return;
    aiBusy = true; button.disabled = true; button.textContent = copy.generating;
    document.getElementById("ai-msg").textContent = copy.wait;
    track("iq_ai_run", locale);
    try {
      state.aiReport = await requestAiReport(interpretationPayload(report));
      save(); ai.innerHTML = renderMarkdown(state.aiReport); document.getElementById("ai-msg").textContent = ""; track("iq_ai_ok", locale);
    } catch {
      document.getElementById("ai-msg").textContent = copy.failed;
      track("iq_ai_error", locale);
    } finally {
      aiBusy = false;
      button.disabled = false;
      button.textContent = state.aiReport ? copy.generateAgain : copy.generate;
    }
  };
}

track("iq_view", locale);
if (state.phase === "intro" || query.get("overview") === "1") bindIntro();
else draw();
