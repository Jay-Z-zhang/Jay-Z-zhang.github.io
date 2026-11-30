function shadeAttr(shade) {
  if (shade === 2) return `fill="#1a1714" stroke="#1a1714"`;
  if (shade === 1) return `fill="url(#hatch)" stroke="#1a1714"`;
  return `fill="none" stroke="#1a1714"`;
}

function transform(cx, cy, rot) {
  return rot ? ` transform="rotate(${rot * 90} ${cx} ${cy})"` : "";
}

function shapePath(shape, cx, cy, r, shade, rot) {
  const paint = shadeAttr(shade);
  const tf = transform(cx, cy, rot || 0);
  if (shape === 0) {
    return `<circle cx="${cx}" cy="${cy}" r="${r}" ${paint} stroke-width="2"${tf}/>`;
  }
  if (shape === 1) {
    return `<rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" ${paint} stroke-width="2"${tf}/>`;
  }
  if (shape === 2) {
    const pts = [
      [cx, cy - r],
      [cx + r * 0.9, cy + r * 0.72],
      [cx - r * 0.9, cy + r * 0.72],
    ]
      .map((p) => p.join(","))
      .join(" ");
    return `<polygon points="${pts}" ${paint} stroke-width="2" stroke-linejoin="round"${tf}/>`;
  }
  const pts = [
    [0, -r],
    [r * 0.62, -r * 0.05],
    [r * 0.28, -r * 0.05],
    [r * 0.28, r * 0.95],
    [-r * 0.28, r * 0.95],
    [-r * 0.28, -r * 0.05],
    [-r * 0.62, -r * 0.05],
  ]
    .map(([x, y]) => `${cx + x},${cy + y}`)
    .join(" ");
  return `<polygon points="${pts}" ${paint} stroke-width="2" stroke-linejoin="round"${tf}/>`;
}

function slots(n, size) {
  const c = size / 2;
  if (n <= 1) return [[c, c, 18]];
  if (n === 2) return [
    [c - 16, c, 12],
    [c + 16, c, 12],
  ];
  if (n === 3) {
    return [
      [c, c - 14, 10],
      [c - 16, c + 12, 10],
      [c + 16, c + 12, 10],
    ];
  }
  return [
    [c - 14, c - 14, 9],
    [c + 14, c - 14, 9],
    [c - 14, c + 14, 9],
    [c + 14, c + 14, 9],
  ];
}

export function cellSvg(spec, size = 96) {
  const body =
    spec.kind === "bits"
      ? spec.bits
          .map((bit, i) => {
            const cx = 22 + i * 26;
            return `<circle cx="${cx}" cy="48" r="10" ${bit ? shadeAttr(2) : shadeAttr(0)} stroke-width="2"/>`;
          })
          .join("")
      : slots(spec.n, size)
          .map(([x, y, r]) => shapePath(spec.shape, x, y, r, spec.shade, spec.rot))
          .join("");
  return `<svg viewBox="0 0 ${size} ${size}" width="100%" height="100%" aria-hidden="true">${body}</svg>`;
}

const MARK = {
  c: `<circle cx="12" cy="12" r="8" fill="none" stroke="#1a1714" stroke-width="2"/>`,
  s: `<rect x="4" y="4" width="16" height="16" fill="none" stroke="#1a1714" stroke-width="2"/>`,
  t: `<polygon points="12,3 21,20 3,20" fill="none" stroke="#1a1714" stroke-width="2" stroke-linejoin="round"/>`,
  d: `<polygon points="12,2 20,12 12,22 4,12" fill="none" stroke="#1a1714" stroke-width="2" stroke-linejoin="round"/>`,
};

export function shapeRow(ids) {
  if (!ids || !ids.length) return `<span class="qmark">?</span>`;
  return `<span class="shape-row">${ids
    .map((id) => `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">${MARK[id]}</svg>`)
    .join("")}</span>`;
}

export function balanceSvg(left, right) {
  return `<div class="balance" aria-hidden="true">
    <div class="pan">${shapeRow(left)}</div>
    <div class="beam"><span></span><i></i><span></span></div>
    <div class="pan">${shapeRow(right)}</div>
  </div>`;
}

export function polySvg(points, size = 120) {
  const pad = 16;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = maxX - minX || 1;
  const h = maxY - minY || 1;
  const scale = (size - pad * 2) / Math.max(w, h);
  const ox = (size - w * scale) / 2;
  const oy = (size - h * scale) / 2;
  const mapped = points.map(([x, y]) => [ox + (x - minX) * scale, oy + (y - minY) * scale]);
  const d = mapped.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ") + " Z";
  return `<svg viewBox="0 0 ${size} ${size}" width="100%" height="100%" aria-hidden="true"><path d="${d}" fill="#f3e4dc" stroke="#1a1714" stroke-width="2.5" stroke-linejoin="round"/></svg>`;
}

export const SYMBOLS = [
  `<circle cx="16" cy="16" r="8" fill="none" stroke="#1a1714" stroke-width="2"/>`,
  `<rect x="7" y="7" width="18" height="18" fill="none" stroke="#1a1714" stroke-width="2"/>`,
  `<polygon points="16,5 27,26 5,26" fill="none" stroke="#1a1714" stroke-width="2"/>`,
  `<path d="M16 6 v20 M6 16 h20" fill="none" stroke="#1a1714" stroke-width="2"/>`,
  `<circle cx="16" cy="16" r="8" fill="none" stroke="#1a1714" stroke-width="2"/><circle cx="16" cy="16" r="3" fill="#1a1714"/>`,
  `<path d="M8 22 L16 8 L24 22" fill="none" stroke="#1a1714" stroke-width="2"/>`,
  `<rect x="6" y="12" width="20" height="8" fill="#1a1714"/>`,
  `<path d="M8 8 h8 v6 h8 v8 h-8 v6 h-8 z" fill="none" stroke="#1a1714" stroke-width="2"/>`,
  `<path d="M6 20 L12 8 L16 16 L20 8 L26 20" fill="none" stroke="#1a1714" stroke-width="2"/>`,
];

export function symbolSvg(id, px = 36) {
  return `<svg viewBox="0 0 32 32" width="${px}" height="${px}" aria-hidden="true">${SYMBOLS[id]}</svg>`;
}
