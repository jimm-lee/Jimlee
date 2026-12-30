import { test } from "node:test";
import assert from "node:assert/strict";

import { accent, drawnTitle, escapeHtml, expandSlides, slideHtml, validateSpec } from "../lib/slides.mjs";

const fonts = { fontsUrl: "file:///fonts", artUrl: "file:///art", doodles: { up_b: "data:mark" } };

test("words between asterisks turn green", () => {
  assert.equal(accent("Every *hill* around here"), 'Every <span class="acc">hill</span> around here');
});

test("a new line in the text becomes a line break", () => {
  assert.equal(accent("30 KG.\n*EVERY* HIKE."), '30 KG.<br><span class="acc">EVERY</span> HIKE.');
});

test("text blocks can be moved, and fall back to the layout's default", () => {
  assert.match(slideHtml({ layout: "cover", image: "a", title: "x", position: "bottom" }, 0, 1, fonts), /block bottom/);
  assert.match(slideHtml({ layout: "cover", image: "a", title: "x", position: "sideways" }, 0, 1, fonts), /block centre/);
});

test("text is escaped so captions can't inject markup", () => {
  assert.equal(escapeHtml(`<b>"Mo" & co's</b>`), "&lt;b&gt;&quot;Mo&quot; &amp; co&#39;s&lt;/b&gt;");
  assert.ok(!slideHtml({ layout: "words", line: "<script>x</script>" }, 0, 1, fonts).includes("<script>x"));
});

test("a panorama spanning three slides becomes three slices", () => {
  const slides = expandSlides([{ layout: "cover", image: "a" }, { layout: "pano", image: "p", span: 3 }]);
  assert.equal(slides.length, 4);
  assert.deepEqual(slides.slice(1).map((s) => s.part), [0, 1, 2]);
  const last = slideHtml(slides[3], 3, 4, fonts);
  assert.match(last, /background-size:300% auto/);
  assert.match(last, /background-position:100%/);
});

test("validation catches the usual mistakes", () => {
  assert.deepEqual(validateSpec({ slides: [] }), ['The spec needs a non-empty "slides" list.']);
  const problems = validateSpec({
    slides: [
      { layout: "poster" },
      { layout: "pair", images: ["one"] },
      { layout: "pano", image: "p", span: 9 },
      { layout: "photo" },
    ],
  });
  assert.equal(problems.length, 4);
});

test("a valid spec has no problems", () => {
  const spec = { slides: [{ layout: "cover", image: "a", title: "HI" }, { layout: "words", line: "Hello" }] };
  assert.deepEqual(validateSpec(spec), []);
});

test("more than twenty slides after expanding panoramas is rejected", () => {
  const slides = Array.from({ length: 5 }, () => ({ layout: "pano", image: "p", span: 5 }));
  assert.match(validateSpec({ slides }).at(-1), /Instagram allows 20/);
});

test("slide counter shows position and can be turned off", () => {
  assert.match(slideHtml({ layout: "words", line: "x" }, 1, 7, fonts), /2 \/ 7/);
  assert.doesNotMatch(slideHtml({ layout: "words", line: "x" }, 1, 7, { ...fonts, showCounter: false }), /2 \/ 7/);
});

test("the double-L join is switched off in capitals, where it reads as 'dd', but kept in lower case", () => {
  assert.equal(accent("EVERY HILL."), 'EVERY <span class="caps">HILL</span>.');
  assert.equal(accent("Every hill"), "Every hill");
});

test("quote marks at the edges of a line hang outside it", () => {
  assert.equal(accent("“A second self.”"), '<span class="hang open">“</span>&NoBreak;A second self.&NoBreak;<span class="hang">”</span>');
  assert.doesNotMatch(accent("He said “go” twice"), /hang/);
});

test("titles use JimLee Hand, and phthalo green sets the ground", () => {
  const html = slideHtml({ layout: "words", line: "x" }, 0, 1, fonts);
  assert.match(html, /JimLeeHand\.woff2/);
  assert.match(html, /--phthalo:#123524/);
  assert.doesNotMatch(html, /Merienda/);
});

const word = (w) => ({ src: `file:///${w}.png`, w, h: 480 });

test("drawn titles scale to the widest line and never pass the cap height limit", () => {
  const wide = drawnTitle([[word(1000), word(2000)], [word(500)]], "A title");
  assert.match(wide, /alt="A title"/);
  const widths = [...wide.matchAll(/width:([\d.]+)px/g)].map((m) => Number(m[1]));
  assert.ok(widths[0] + widths[1] < 920 && widths[1] > 480);
  const short = drawnTitle([[word(300)]], "4");
  assert.ok(Number(short.match(/width:([\d.]+)px/)[1]) <= 300);
});

test("doodles are placed by name, and an unknown name is reported", () => {
  const slide = { layout: "words", line: "x", doodles: [{ name: "up_b", x: 100, y: 200, size: 90 }] };
  assert.match(slideHtml(slide, 0, 1, fonts), /data:mark/);
  assert.match(validateSpec({ slides: [{ ...slide, doodles: [{ name: "../x", x: 0, y: 0 }] }] })[0], /doodle/);
});

test("shading follows the words, and the cover has no counter", () => {
  const cover = slideHtml({ layout: "cover", image: "a", title: "x", position: "bottom" }, 0, 6, fonts);
  assert.match(cover, /shade low/);
  assert.doesNotMatch(cover, /1 \/ 6/);
});
