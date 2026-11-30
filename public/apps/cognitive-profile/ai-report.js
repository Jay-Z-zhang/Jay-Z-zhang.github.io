export const AI_ENDPOINT = "https://api.jayzzhang.online";

export const GENDERS = [
  ["male", "男"],
  ["female", "女"],
  ["other", "其他"],
  ["na", "不愿透露"],
];

export function genderLabel(id) {
  const found = GENDERS.find(([key]) => key === id);
  return found ? found[1] : "未填写";
}

const INDEX_NAMES = [
  ["vci", "言语理解"],
  ["pri", "知觉推理"],
  ["wmi", "工作记忆"],
  ["psi", "加工速度"],
];

const SUBTESTS = [
  ["similarities", "类同", "言语理解"],
  ["vocabulary", "词汇", "言语理解"],
  ["analogies", "类比", "言语理解"],
  ["matrix", "矩阵推理", "知觉推理"],
  ["series", "图形序列", "知觉推理"],
  ["weights", "天平", "知觉推理"],
  ["rotation", "心理旋转", "知觉推理"],
  ["forward", "数字顺背", "工作记忆"],
  ["backward", "数字倒背", "工作记忆"],
  ["sequence", "数字排序", "工作记忆"],
  ["search", "符号检索", "加工速度"],
  ["coding", "编码", "加工速度"],
];

function rawText(id, sub) {
  if (id === "search") return `${sub.seconds} 秒内净分 ${sub.raw}（对 ${sub.detail.correct}，错 ${sub.detail.wrong}）`;
  if (id === "coding") return `${sub.seconds} 秒内完成 ${sub.detail.correct} 个`;
  if (id === "forward" || id === "backward" || id === "sequence") return `广度 ${sub.raw}`;
  return `答对 ${sub.raw} / ${sub.n}`;
}

const MODE_DESC = {
  full: "完整题量",
  quick: "10 个分测验各约一半题量，置信区间略宽",
  lite: "每项指数仅 1 个分测验，速度任务 60 秒并按 90 秒折算，置信区间较宽",
};

const SYSTEM_PROMPT = `你是一名资深心理测量与认知能力评估顾问。请根据用户提供的一次在线 IQ 测试的汇总结果，撰写一份专业、客观、易读的中文分析报告。

要求：
1. 只依据给出的数据，不编造未提供的分数或作答细节。
2. 使用 Markdown，按以下小节组织，每节标题以「## 」开头：总体结论、指数剖面、优势与提升空间、作答质量与可信度、发展建议、解读说明。
3. 「指数剖面」比较四项指数之间的差异；差异小于 10 分时说明属于正常波动，不要过度解读。
4. 「发展建议」给出 3–5 条具体、可执行的建议，优先针对相对较弱的能力。
5. 年龄与性别仅作为背景信息，不得据此推断能力，也不要做群体比较。
6. 结论措辞须与置信区间一致，说明点估计存在测量误差。
7. 「解读说明」须写明：结果可与韦氏量尺对照，但并非依据 WAIS 手册换算的临床分数，不适用于诊断、入学或招聘决策。不要用「WAIS FSIQ」「瑞文 IQ」等名称指代本结果。
8. 若测验版本为快速版或精简版，须在「作答质量与可信度」中说明题量较少、精度低于标准版，并在「发展建议」中提示可完成标准版获得更稳定的结果；只解读实际施测的分测验。
9. 全文 600–900 字，语气专业、克制、积极，避免夸张或营销式表达。`;

export function buildAiPayload(report, meta) {
  const f = report.fsiq;
  const n = report.nonverbal;
  const lines = [
    meta.mode ? `测验版本：${meta.mode.label}（约 ${meta.mode.minutes} 分钟${MODE_DESC[meta.mode.id] ? `，${MODE_DESC[meta.mode.id]}` : ""}）` : "",
    `受测者：${meta.age} 岁，性别：${genderLabel(meta.gender)}`,
    meta.minutes ? `用时：约 ${meta.minutes} 分钟` : "",
    `全量表 IQ：${f.score}（${f.band}，百分位 ${f.percentile}，95% 区间 ${f.lo}–${f.hi}）`,
    `非言语 IQ：${n.score}（${n.band}，95% 区间 ${n.lo}–${n.hi}）`,
    `作答信度：${report.responseReliability}`,
    `难易一致性：${report.fit.flagged ? `偏低，约 ${Math.round(report.fit.rate * 100)}% 的难易题对出现反序，区间已加宽` : "正常"}`,
    "",
    "四项指数（均值 100，标准差 15）：",
    ...INDEX_NAMES.map(([id, name]) => {
      const node = report.indices[id];
      return `- ${name}：${node.score}（${node.band}，95% 区间 ${node.lo}–${node.hi}）`;
    }),
    "",
    "分测验标准分（均值 10，标准差 3，范围 1–19）：",
    ...SUBTESTS.filter(([id]) => report.subtests[id]).map(([id, name, group]) => {
      const sub = report.subtests[id];
      return `- ${name}（${group}）：标准分 ${sub.ss}，${rawText(id, sub)}`;
    }),
  ].filter((line, i, all) => line !== "" || (i > 0 && all[i - 1] !== ""));
  return {
    model: "deepseek-chat",
    temperature: 0.4,
    max_tokens: 1800,
    x_kind: "iq",
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `以下是本次 IQ 测试的汇总结果，请生成分析报告。\n\n${lines.join("\n")}` },
    ],
  };
}

export async function requestAiReport(payload, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(AI_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const msg = data && data.error && (data.error.message || data.error);
      throw new Error(typeof msg === "string" && msg ? msg : `服务暂时不可用（${res.status}）`);
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!text) throw new Error("未获得分析内容，请稍后重试");
    return text.trim();
  } catch (err) {
    if (err.name === "AbortError") throw new Error("生成超时，请稍后重试");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function inline(s) {
  return s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
}

export function renderMarkdown(md) {
  const out = [];
  let para = [];
  let list = null;
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(""))}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((item) => `<li>${inline(item)}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  for (const raw of String(md).split(/\r?\n/)) {
    const line = escapeHtml(raw.trim().replace(/^&gt;\s*/, "").replace(/^>\s*/, ""));
    if (!line || /^(-{3,}|\*{3,})$/.test(line)) {
      flushPara();
      flushList();
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      flushPara();
      flushList();
      out.push(`<h3>${inline(heading[1])}</h3>`);
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const ordered = line.match(/^\d+[.、)]\s*(.*)$/);
    if (bullet || ordered) {
      flushPara();
      const tag = bullet ? "ul" : "ol";
      if (!list || list.tag !== tag) {
        flushList();
        list = { tag, items: [] };
      }
      list.items.push((bullet || ordered)[1]);
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return out.join("");
}
