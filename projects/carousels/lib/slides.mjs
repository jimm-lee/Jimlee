// Turns a carousel spec into one HTML page per slide, in the house style (brand/).
// Pure functions only: rendering to PNG happens in render.mjs.

export const WIDTH = 1080;
export const HEIGHT = 1350; // Instagram portrait, 4:5

// hand_title.py draws capitals 400 px tall with 40 px of padding all round.
const DRAWN_CAP = 400;
const DRAWN_PAD = 40;
const WORD_GAP = 190;
const TITLE_WIDTH = 900;
const MAX_CAP = 250;
const DOODLE_NAME = /^((up|low)_[a-z]|[0-9])$/;

const LAYOUTS = new Set(["cover", "photo", "stat", "pair", "pano", "words", "ask"]);

export function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// JimLee Hand joins LL into one letter; in capitals that reads as "dd", so mark those words to switch it off.
function markCapitalDoubleL(text) {
  return text.replace(/\b[A-Z]*LL[A-Z]*\b/g, '<span class="caps">$&</span>');
}

// Quote marks at the edges of a line sit outside it, so the words stay centred.
function hangQuotes(line) {
  return line
    .replace(/^“/, '<span class="hang open">“</span>&NoBreak;')
    .replace(/”$/, '&NoBreak;<span class="hang">”</span>');
}

// "Every *hill* around here" -> Every <span class="acc">hill</span> around here
export function accent(text) {
  return escapeHtml(text)
    .split("\n")
    .map((line) => hangQuotes(markCapitalDoubleL(line)).replace(/\*([^*]+)\*/g, '<span class="acc">$1</span>'))
    .join("<br>");
}

// A title drawn by the master-editor skill: lines of word images, scaled together to fill the width.
export function drawnTitle(lines, alt, maxCap = MAX_CAP) {
  const lineWidth = (words) => words.reduce((sum, word) => sum + word.w, 0) + WORD_GAP * (words.length - 1);
  const scale = Math.min(TITLE_WIDTH / Math.max(...lines.map(lineWidth)), maxCap / DRAWN_CAP);
  const px = (n) => `${(n * scale).toFixed(1)}px`;
  const rows = lines.map((words, row) => `<div class="row" style="gap:${px(WORD_GAP)};margin-top:${row ? px(-DRAWN_PAD) : 0}">${words
    .map((word, i) => `<img src="${escapeHtml(word.src)}" alt="${row || i ? "" : escapeHtml(alt)}" style="width:${px(word.w)}">`)
    .join("")}</div>`);
  return `<div class="drawn">${rows.join("")}</div>`;
}

function doodle({ name, x, y, size = 150, rotate = 0, colour = "lime" }, doodles) {
  const mask = `url('${doodles[name]}') center/contain no-repeat`;
  return `<div class="doodle ${colour === "white" ? "white" : ""}" style="left:${Number(x)}px;top:${Number(y)}px;width:${Number(size)}px;height:${Number(size)}px;
    rotate:${Number(rotate)}deg;-webkit-mask:${mask};mask:${mask}"></div>`;
}

// Check a spec and return a list of problems (empty when it's fine).
export function validateSpec(spec) {
  const problems = [];
  if (!spec || !Array.isArray(spec.slides) || spec.slides.length === 0) {
    return ["The spec needs a non-empty \"slides\" list."];
  }
  spec.slides.forEach((slide, i) => {
    const where = `Slide ${i + 1}`;
    if (!LAYOUTS.has(slide.layout)) problems.push(`${where}: unknown layout "${slide.layout}".`);
    for (const mark of slide.doodles ?? []) {
      if (!DOODLE_NAME.test(mark.name)) problems.push(`${where}: unknown doodle "${mark.name}" (use names like "up_b" or "low_r").`);
    }
    if (slide.layout === "pair" && (!Array.isArray(slide.images) || slide.images.length !== 2)) {
      problems.push(`${where}: "pair" needs exactly two images.`);
    }
    if (slide.layout === "pano" && !(Number.isInteger(slide.span) && slide.span >= 2 && slide.span <= 5)) {
      problems.push(`${where}: "pano" needs "span" between 2 and 5.`);
    }
    if (["cover", "photo", "stat", "pano"].includes(slide.layout) && !slide.image) {
      problems.push(`${where}: "${slide.layout}" needs an "image".`);
    }
  });
  const total = expandSlides(spec.slides).length;
  if (total > 20) problems.push(`That's ${total} slides; Instagram allows 20.`);
  return problems;
}

// A panorama spanning N slides becomes N slides, each showing its slice of the image.
export function expandSlides(slides) {
  return slides.flatMap((slide) => {
    if (slide.layout !== "pano") return [slide];
    return Array.from({ length: slide.span }, (_, part) => ({ ...slide, part }));
  });
}

function photo(src, focus = "50% 50%") {
  return `<div class="photo" style="background-image:url('${escapeHtml(src)}');background-position:${escapeHtml(focus)}"></div>`;
}

// Where the text block sits: "top", "centre" or "bottom" (each layout has a default).
function place(slide, fallback) {
  return ["top", "centre", "bottom"].includes(slide.position) ? slide.position : fallback;
}

// Darken only the end of the photo that carries the words, so faces stay bright.
function shade(slide) {
  const mode = { bottom: " low", centre: " heavy" }[place(slide, slide.layout === "cover" ? "centre" : "top")] ?? "";
  return `<div class="shade${mode}"></div>`;
}

function kicker(text) {
  return text ? `<div class="kick">${escapeHtml(text)}</div>` : "";
}

// The cover shows "Swipe" in the counter's place.
function counter(index, total, show) {
  return show ? `<div class="count">${index + 1} / ${total}</div>` : "";
}

const BODIES = {
  cover: (s) => `${photo(s.image, s.focus)}${shade(s)}
    <div class="block ${place(s, "centre")}">${kicker(s.kicker)}${s.drawn ?? `<div class="t l">${accent(s.title)}</div>`}
    ${s.line ? `<div class="t s line">${accent(s.line)}</div>` : ""}</div>
    <div class="swipe">Swipe <i class="arrow"></i></div>`,

  photo: (s) => `${photo(s.image, s.focus)}${shade(s)}
    <div class="block ${place(s, "top")}">${kicker(s.kicker)}
    ${s.line ? `<div class="t m">${accent(s.line)}</div>` : ""}</div>`,

  stat: (s) => `${photo(s.image, s.focus)}<div class="shade heavy"></div>
    <div class="block ${place(s, "centre")}">${kicker(s.kicker)}${s.drawn ?? `<div class="t xl">${accent(s.value)}</div>`}
    ${s.line ? `<div class="t s line">${accent(s.line)}</div>` : ""}</div>`,

  pair: (s) => `<div class="pair">${photo(s.images[0], s.focus?.[0])}${photo(s.images[1], s.focus?.[1])}</div>
    <div class="shade"></div><div class="block top">${kicker(s.kicker)}
    ${s.line ? `<div class="t m">${accent(s.line)}</div>` : ""}</div>`,

  pano: (s) => `<div class="photo" style="background-image:url('${escapeHtml(s.image)}');
    background-size:${s.span * 100}% auto;background-position:${s.span === 1 ? 0 : (s.part / (s.span - 1)) * 100}% ${escapeHtml(s.focusY ?? "50%")}"></div>
    ${s.part === 0 && (s.line || s.kicker) ? `<div class="shade"></div><div class="block top">${kicker(s.kicker)}
    ${s.line ? `<div class="t m">${accent(s.line)}</div>` : ""}</div>` : ""}`,

  words: (s) => `${s.image ? `${photo(s.image, s.focus)}<div class="blur"></div>` : ""}
    <div class="block centre words">${kicker(s.kicker)}<div class="t m">${accent(s.line)}</div>
    ${s.small ? `<div class="small">${accent(s.small)}</div>` : ""}</div>`,

  ask: (s) => `${s.image ? `${photo(s.image, s.focus)}<div class="blur"></div>` : ""}
    <div class="block centre">${kicker(s.kicker)}${s.drawn ?? `<div class="t l">${accent(s.title)}</div>`}
    ${s.line ? `<div class="t s line">${accent(s.line)}</div>` : ""}
    ${s.link ? `<div class="link">${escapeHtml(s.link)}</div>` : ""}</div>`,
};

export function slideHtml(slide, index, total, { fontsUrl, artUrl, doodles = {}, showCounter = true }) {
  const marks = (slide.doodles ?? []).map((mark) => doodle(mark, doodles)).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css(fontsUrl, artUrl, doodles)}</style></head>
<body><div class="slide">${BODIES[slide.layout](slide)}${marks}${counter(index, total, showCounter && slide.layout !== "cover")}</div></body></html>`;
}

export function css(fontsUrl, artUrl, doodles = {}) {
  return `
@font-face { font-family: "JimLee Hand"; src: url("${artUrl}/fonts/JimLeeHand.woff2") format("woff2"); font-weight: 400; }
@font-face { font-family: "Outfit"; src: url("${fontsUrl}/Outfit-var.woff2") format("woff2"); font-weight: 100 900; }
:root { --phthalo:#123524; --deep:9 27 18; --accent:#e6ff3c; --ink:#fff; --soft:#dcefe5;
  --shadow:3px 5px 0 rgb(var(--deep) / .45), 5px 8px 16px rgb(var(--deep) / .55); }
* { margin:0; padding:0; box-sizing:border-box; }
body { width:${WIDTH}px; height:${HEIGHT}px; background:var(--phthalo); overflow:hidden; }
.slide { position:relative; width:${WIDTH}px; height:${HEIGHT}px; overflow:hidden; background:var(--phthalo); }
.photo { position:absolute; inset:0; background-size:cover; background-repeat:no-repeat; }
.pair { position:absolute; inset:0; display:grid; grid-template-rows:1fr 1fr; gap:10px; background:var(--phthalo); }
.pair .photo { position:relative; inset:auto; }
.shade { position:absolute; inset:0; background:linear-gradient(180deg, rgb(var(--deep) / 0.84) 0%, rgb(var(--deep) / 0.77) 14%, rgb(var(--deep) / 0.52) 28%, rgb(var(--deep) / 0.2) 40%, rgb(var(--deep) / 0.05) 48%, rgb(var(--deep) / 0.0) 54%), linear-gradient(0deg, rgb(var(--deep) / 0.5) 0%, rgb(var(--deep) / 0.46) 14%, rgb(var(--deep) / 0.31) 28%, rgb(var(--deep) / 0.12) 40%, rgb(var(--deep) / 0.03) 48%, rgb(var(--deep) / 0.0) 54%); }
.shade.low { background:linear-gradient(0deg, rgb(var(--deep) / 0.92) 0%, rgb(var(--deep) / 0.85) 14%, rgb(var(--deep) / 0.57) 28%, rgb(var(--deep) / 0.22) 40%, rgb(var(--deep) / 0.06) 48%, rgb(var(--deep) / 0.0) 54%); }
.shade.heavy { background:rgb(var(--deep) / .55); }
.blur { position:absolute; inset:-40px; backdrop-filter:blur(28px); background:rgb(18 53 36 / .84); }
.block { position:absolute; left:90px; right:90px; display:flex; flex-direction:column; gap:26px; align-items:center; text-align:center; }
.block.top { top:110px; } .block.bottom { bottom:150px; }
.block.centre { top:50%; transform:translateY(-50%); }
.t { font-family:"JimLee Hand"; font-weight:400; line-height:1.08; color:var(--ink); text-shadow:var(--shadow);
  -webkit-text-stroke:.035em currentColor; paint-order:stroke fill; stroke-linejoin:round; text-wrap:balance; }
.caps { font-variant-ligatures:no-common-ligatures; }
.drawn { display:flex; flex-direction:column; align-items:center; }
.row { display:flex; justify-content:center; align-items:flex-end; } .row img { display:block; }
.doodle { position:absolute; background:var(--accent); } .doodle.white { background:var(--ink); }
.arrow { display:inline-block; width:92px; height:34px; margin-left:14px; vertical-align:middle; background:var(--accent);
  -webkit-mask:url("${doodles.low_r}") center/contain no-repeat; }
.hang { display:inline-block; width:0; white-space:nowrap; } .hang.open { direction:rtl; }
.xl { font-size:300px; } .l { font-size:158px; } .m { font-size:108px; } .s { font-size:74px; }
.acc { color:var(--accent); }
.kick { font-family:"Outfit"; font-weight:600; font-size:32px; letter-spacing:8px; text-transform:uppercase; color:var(--ink); text-shadow:var(--shadow); }
.small, .link { font-family:"Outfit"; font-weight:500; font-size:40px; color:var(--soft); text-shadow:var(--shadow); line-height:1.35; text-wrap:balance; }
.link { color:var(--accent); letter-spacing:1px; }
.swipe, .count { position:absolute; font-family:"Outfit"; font-weight:600; font-size:30px; letter-spacing:5px; text-transform:uppercase; color:var(--soft); text-shadow:var(--shadow);
  left:0; right:0; bottom:64px; text-align:center; }
`;
}
