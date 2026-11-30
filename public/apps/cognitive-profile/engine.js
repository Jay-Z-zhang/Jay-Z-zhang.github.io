/** Wechsler-metric scoring. Mean 100, SD 15. Subtests mean 10, SD 3. */

const DESIGN = {
  span: {
    forward: { mean: 6.2, sd: 1.15, se: 0.7 },
    backward: { mean: 4.8, sd: 1.1, se: 0.7 },
    sequence: { mean: 5.2, sd: 1.1, se: 0.7 },
  },
  search: { mean: 26, sd: 6, se: 0.5 },
  coding: { mean: 45, sd: 10, se: 0.5 },
};

/** Speed norms are defined per 90 seconds; shorter runs are rescaled to that length. */
export const SPEED_BASE_SEC = 90;

const MC_SUBTESTS = ["similarities", "vocabulary", "analogies", "matrix", "series", "weights", "rotation"];

export const WEIGHTS = {
  fsiq: { vci: 0.3, pri: 0.32, wmi: 0.22, psi: 0.16 },
  nv: { pri: 0.46, wmi: 0.31, psi: 0.23 },
};

export function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.319381530 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

export function band(iq) {
  if (iq >= 130) return "极优";
  if (iq >= 120) return "优秀";
  if (iq >= 110) return "中上";
  if (iq >= 90) return "中等";
  if (iq >= 80) return "中下";
  if (iq >= 70) return "边界";
  return "极低";
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

function logistic(theta, item) {
  const a = item.a ?? 1;
  const b = item.b ?? 0;
  const c = item.c ?? 0;
  const p = 1 / (1 + Math.exp(-a * (theta - b)));
  return c + (1 - c) * p;
}

/** EAP on the standard normal prior used by deviation-IQ scales. */
export function eap(items, responses) {
  const n = 81;
  const thetas = [];
  const post = [];
  for (let i = 0; i < n; i++) {
    const th = -4 + (i * 8) / (n - 1);
    thetas.push(th);
    let w = Math.exp(-0.5 * th * th);
    for (let j = 0; j < items.length; j++) {
      const p = logistic(th, items[j]);
      w *= responses[j] ? p : 1 - p;
    }
    post.push(w);
  }
  const sum = post.reduce((a, b) => a + b, 0) || 1;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += (post[i] / sum) * thetas[i];
  let v = 0;
  for (let i = 0; i < n; i++) {
    const d = thetas[i] - mean;
    v += (post[i] / sum) * d * d;
  }
  return { theta: clamp(mean, -3, 3), se: Math.sqrt(v) };
}

function scaled(theta) {
  return clamp(Math.round(10 + 3 * theta), 1, 19);
}

function iq(theta) {
  return clamp(Math.round(100 + 15 * theta), 40, 160);
}

function reportedSe(se, extra) {
  return Math.sqrt(se * se + extra * extra);
}

function interval(theta, se) {
  const half = 1.96 * 15 * se;
  const center = 100 + 15 * theta;
  return [clamp(Math.round(center - half), 40, 160), clamp(Math.round(center + half), 40, 160)];
}

function combine(parts) {
  const wsum = parts.reduce((s, p) => s + p.w, 0);
  let theta = 0;
  let v = 0;
  for (const p of parts) {
    const w = p.w / wsum;
    theta += w * p.theta;
    v += w * w * p.se * p.se;
  }
  return { theta, se: Math.sqrt(v) };
}

function mcSubtest(items, choices) {
  const responses = items.map((item, i) => (choices[i] === item.key ? 1 : 0));
  const est = eap(items, responses);
  const raw = responses.reduce((s, x) => s + x, 0);
  return {
    theta: est.theta,
    se: est.se,
    raw,
    n: items.length,
    ss: scaled(est.theta),
    responses,
    items,
  };
}

/** Share of easier-wrong / harder-right pairs. High values mean the pattern is inconsistent. */
export function guttmanRate(items, responses) {
  const pairs = items.map((item, i) => ({ b: item.b, hit: responses[i] ? 1 : 0 }));
  pairs.sort((p, q) => p.b - q.b);
  let errors = 0;
  let chances = 0;
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      if (pairs[j].b - pairs[i].b < 0.45) continue;
      chances += 1;
      if (pairs[i].hit === 0 && pairs[j].hit === 1) errors += 1;
    }
  }
  return { errors, chances, rate: chances ? errors / chances : 0 };
}

function spanTheta(span, spec) {
  const theta = clamp((span - spec.mean) / spec.sd, -3, 3);
  return { theta, se: spec.se, raw: span, n: 9, ss: scaled(theta) };
}

function speedTheta(net, spec, seconds = SPEED_BASE_SEC) {
  const factor = SPEED_BASE_SEC / seconds;
  const theta = clamp((net * factor - spec.mean) / spec.sd, -3, 3);
  const se = spec.se * Math.sqrt(Math.max(1, factor));
  return { theta, se, raw: net, ss: scaled(theta), seconds };
}

/**
 * @param {object} input
 * @param {object} input.form from buildForm()
 * @param {Record<string, number[]>} input.answers chosen option index per item
 * @param {{forward:number, backward:number, sequence:number}} input.span
 * @param {{correct:number, wrong:number}} input.search
 * @param {{correct:number, wrong:number}} input.coding
 */
export function scoreSession(input) {
  const { form, answers, span, search, coding } = input;
  const sections = form.sections || ["similarities", "vocabulary", "analogies", "matrix", "series", "weights", "rotation", "span", "search", "coding"];
  const spanConds = form.span || ["forward", "backward", "sequence"];
  const seconds = form.speedSec || SPEED_BASE_SEC;
  const sub = {};
  for (const key of MC_SUBTESTS) {
    if (sections.includes(key) && form[key]) sub[key] = mcSubtest(form[key], answers[key] || []);
  }
  if (sections.includes("span")) {
    for (const cond of spanConds) sub[cond] = spanTheta(span[cond] ?? 2, DESIGN.span[cond]);
  }
  if (sections.includes("search")) {
    sub.search = speedTheta(search.correct - search.wrong, DESIGN.search, seconds);
    sub.search.detail = search;
  }
  if (sections.includes("coding")) {
    sub.coding = speedTheta(coding.correct, DESIGN.coding, seconds);
    sub.coding.detail = coding;
  }

  const part = (key, w = 1) => (sub[key] ? [{ theta: sub[key].theta, se: sub[key].se, w }] : []);
  const vci = combine([...part("similarities"), ...part("vocabulary"), ...part("analogies")]);
  const pri = combine([...part("matrix", 1.2), ...part("series"), ...part("weights"), ...part("rotation")]);
  const wmi = combine([...part("forward"), ...part("backward"), ...part("sequence")]);
  const psi = combine([...part("search"), ...part("coding")]);

  const fitItems = [];
  const fitResponses = [];
  for (const key of MC_SUBTESTS) {
    if (!sub[key]) continue;
    fitItems.push(...sub[key].items);
    fitResponses.push(...sub[key].responses);
  }
  const fit = guttmanRate(fitItems, fitResponses);
  fit.flagged = fit.chances >= 12 && fit.rate >= 0.22;
  const fitExtra = fit.flagged ? 0.18 : 0;
  // Shared scale uncertainty: rule-based difficulties are not census-calibrated, so this does not average away.
  const scaleLink = 0.3;
  const link = { vci: 0.2, pri: 0.16, wmi: 0.24, psi: 0.3 };
  const indices = { vci, pri, wmi, psi };
  const fsiq = combine(
    Object.entries(WEIGHTS.fsiq).map(([id, w]) => ({ theta: indices[id].theta, se: indices[id].se, w })),
  );
  const nv = combine(
    Object.entries(WEIGHTS.nv).map(([id, w]) => ({ theta: indices[id].theta, se: indices[id].se, w })),
  );
  const responseReliability = clamp(1 - fsiq.se * fsiq.se, 0.4, 0.97);
  fsiq.se = Math.sqrt(fsiq.se * fsiq.se + scaleLink * scaleLink + fitExtra * fitExtra);
  nv.se = Math.sqrt(nv.se * nv.se + scaleLink * scaleLink + fitExtra * fitExtra);

  const pack = (node) => {
    const [lo, hi] = interval(node.theta, node.se);
    const score = iq(node.theta);
    const reliability = clamp(1 - node.se * node.se, 0.4, 0.97);
    return {
      score,
      se: node.se,
      lo,
      hi,
      reliability: Math.round(reliability * 100) / 100,
      percentile: clamp(Math.round(normalCdf((score - 100) / 15) * 100), 1, 99),
      band: band(score),
      theta: node.theta,
    };
  };

  return {
    mode: form.mode || "full",
    subtests: sub,
    indices: {
      vci: pack({ ...vci, se: reportedSe(vci.se, link.vci + fitExtra) }),
      pri: pack({ ...pri, se: reportedSe(pri.se, link.pri + fitExtra) }),
      wmi: pack({ ...wmi, se: reportedSe(wmi.se, link.wmi) }),
      psi: pack({ ...psi, se: reportedSe(psi.se, link.psi) }),
    },
    fsiq: pack(fsiq),
    nonverbal: pack(nv),
    fit,
    responseReliability: Math.round(responseReliability * 100) / 100,
  };
}
