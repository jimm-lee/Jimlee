// Render a carousel spec to Instagram-ready PNGs.
//   node render.mjs specs/my-carousel.json [--out out/my-carousel] [--no-counter]
// Image paths in the spec are relative to the spec file.

import { execFile } from "node:child_process";
import { access, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { HEIGHT, WIDTH, drawnTitle, expandSlides, slideHtml, validateSpec } from "./lib/slides.mjs";

// require() also finds a globally installed Playwright (NODE_PATH); ESM import doesn't.
const { chromium } = createRequire(import.meta.url)("playwright");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONTS = path.resolve(HERE, "../../brand/fonts");
const SYNCED_PLUGINS = path.join(homedir(), ".claude/plugins/synced");
const SKILL = "master-editor/skills/master-editor";
const TITLE_COLOUR = "#E6FF3C";
const run = promisify(execFile);
const RAW_EXTENSIONS = /\.(cr2|cr3|nef|arw|raf|orf|rw2|dng)$/i;
const STRIP_SCALE = 0.25;

function parseArgs(argv) {
  const [specPath, ...rest] = argv;
  if (!specPath) throw new Error("Usage: node render.mjs <spec.json> [--out dir] [--no-counter]");
  const outIndex = rest.indexOf("--out");
  const name = path.basename(specPath, ".json");
  return {
    specPath: path.resolve(specPath),
    out: path.resolve(outIndex >= 0 ? rest[outIndex + 1] : path.join(HERE, "out", name)),
    showCounter: !rest.includes("--no-counter"),
  };
}

// Point every image at an absolute file:// URL so the browser can load it.
function resolveImages(slide, base) {
  const fix = (src) => {
    if (!src) return src;
    if (RAW_EXTENSIONS.test(src)) throw new Error(`${src} is a RAW file; export it as JPEG first.`);
    return pathToFileURL(path.resolve(base, src)).href;
  };
  return { ...slide, image: fix(slide.image), images: slide.images?.map(fix) };
}

// James's handwriting, doodles and title script live in the master-editor skill, not in this public repository.
async function findSkill() {
  const accounts = await readdir(SYNCED_PLUGINS).catch(() => []);
  const places = [process.env.MASTER_EDITOR_DIR, ...accounts.map((id) => path.join(SYNCED_PLUGINS, id, SKILL))].filter(Boolean);
  for (const place of places) {
    const found = await access(path.join(place, "assets/fonts/JimLeeHand.woff2")).then(() => true, () => false);
    if (found) return place;
  }
  throw new Error("Can't find JimLee Hand. Install the updated master-editor skill, or set MASTER_EDITOR_DIR to its folder.");
}

// Doodles go in as data: Chromium won't use a file:// image as a mask.
async function loadDoodles(slides, skill) {
  const names = [...new Set(["low_r", ...slides.flatMap((slide) => (slide.doodles ?? []).map((mark) => mark.name))])];
  const entries = await Promise.all(names.map(async (name) => {
    const png = await readFile(path.join(skill, "assets/doodles", `${name}.png`));
    return [name, `data:image/png;base64,${png.toString("base64")}`];
  }));
  return Object.fromEntries(entries);
}

// Draw each word of a title in James's loose capitals. The size comes from the PNG header.
async function drawTitle(slide, index, skill, out) {
  const text = slide.title ?? slide.value;
  if (!text) return slide;
  const plain = text.replaceAll("*", "");
  const seed = slide.seed ?? index + 1;
  const drawWord = async (word, row, column) => {
    const file = path.join(out, `_title-${index}-${row}-${column}.png`);
    const script = path.join(skill, "scripts/hand_title.py");
    await run("python3", [script, word, file, "--color", TITLE_COLOUR, "--seed", String(seed * 10 + row * 3 + column)]);
    const header = await readFile(file);
    return { src: pathToFileURL(file).href, w: header.readUInt32BE(16), h: header.readUInt32BE(20) };
  };
  const lines = await Promise.all(plain.split("\n").map((line, row) =>
    Promise.all(line.trim().split(/\s+/).map((word, column) => drawWord(word, row, column)))));
  return { ...slide, drawn: drawnTitle(lines, plain) };
}

async function renderStrip(page, files, out) {
  const w = Math.round(WIDTH * STRIP_SCALE);
  const h = Math.round(HEIGHT * STRIP_SCALE);
  const imgs = files.map((f) => `<img src="${pathToFileURL(f).href}" width="${w}" height="${h}">`).join("");
  const html = `<!doctype html><body style="margin:0;background:#000;display:flex;gap:6px;padding:6px;width:max-content">${imgs}</body>`;
  const stripHtml = path.join(out, "_strip.html");
  await writeFile(stripHtml, html);
  await page.setViewportSize({ width: files.length * (w + 6) + 6, height: h + 12 });
  await page.goto(pathToFileURL(stripHtml).href, { waitUntil: "load" });
  await page.screenshot({ path: path.join(out, "preview-strip.png") });
  await rm(stripHtml);
}

async function main() {
  const { specPath, out, showCounter } = parseArgs(process.argv.slice(2));
  const spec = JSON.parse(await readFile(specPath, "utf8"));
  const problems = validateSpec(spec);
  if (problems.length) throw new Error(`Spec problems:\n- ${problems.join("\n- ")}`);

  const base = path.dirname(specPath);
  const slides = expandSlides(spec.slides).map((s) => resolveImages(s, base));
  await mkdir(out, { recursive: true });

  const skill = await findSkill();
  const doodles = await loadDoodles(slides, skill);
  const drawn = await Promise.all(slides.map((slide, i) => drawTitle(slide, i, skill, out)));

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    const files = [];
    for (const [i, slide] of drawn.entries()) {
      const html = slideHtml(slide, i, slides.length, {
        fontsUrl: pathToFileURL(FONTS).href,
        artUrl: pathToFileURL(path.join(skill, "assets")).href,
        doodles,
        showCounter: showCounter && spec.counter !== false,
      });
      const htmlPath = path.join(out, `_slide.html`);
      await writeFile(htmlPath, html);
      await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const file = path.join(out, `${String(i + 1).padStart(2, "0")}.png`);
      await page.screenshot({ path: file });
      files.push(file);
      await rm(htmlPath);
    }
    await renderStrip(page, files, out);
    console.log(`${files.length} slides -> ${out}`);
  } finally {
    await browser.close();
    const leftovers = (await readdir(out)).filter((name) => name.startsWith("_title-"));
    await Promise.all(leftovers.map((name) => rm(path.join(out, name))));
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
