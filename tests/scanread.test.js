// Надёжное чтение сканера (перенесено из «Посылок», parcel-scanner 9dd4b33). Только выдуманные треки.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBarcodes } from 'zxing-wasm';
import { rng, fakeTrack, makeLabel, renderFrame } from './bench/scene.mjs';
import { PASSES, STRICT_OPTIONS, runPass, straighten } from '../site/src/scan/scanpasses.js';
import { ScanFilter } from '../site/src/scan/scanfilter.js';

const band = (img) => {
  const y0 = Math.floor(img.height * 0.15);
  const y1 = Math.ceil(img.height * 0.55);
  return { data: img.data.slice(y0 * img.width * 4, y1 * img.width * 4), width: img.width, height: y1 - y0 };
};

async function readAll(frame) {
  const out = [];
  for (const pass of PASSES) out.push(...(await runPass(readBarcodes, pass, frame)).codes);
  return out;
}

test('стенд: код под наклоном 25–35° раньше не читался, теперь читается; чужих треков не появляется', async () => {
  const rand = rng(101);
  let before = 0;
  let after = 0;
  for (const angle of [25, -28, 32, -35]) {
    const track = fakeTrack(rand);
    const label = await makeLabel(track, rand);
    const full = renderFrame(label, { module: 1.8, angle, blur: 0.6, wrinkle: 0.2, fold: 0, glare: 0, contrast: 0.9, noise: 0.02 }, rand);
    const old = (await readBarcodes(full, STRICT_OPTIONS)).filter((r) => r.isValid).map((r) => r.text);
    const now = await readAll({ full, aim: band(full) });
    if (old.includes(track)) before++;
    if (now.includes(track)) after++;
    assert.deepEqual(now.filter((c) => /^YT\d{13}$/.test(c) && c !== track), []);
  }
  assert.equal(before, 0);
  assert.equal(after, 4);
});

test('стенд: складка поперёк штрихов — новые проходы читают не хуже старого', async () => {
  const rand = rng(202);
  let before = 0;
  let after = 0;
  for (let i = 0; i < 4; i++) {
    const track = fakeTrack(rand);
    const label = await makeLabel(track, rand);
    const full = renderFrame(label, { module: 1.7, angle: 3, blur: 0.7, wrinkle: 0.2, fold: 0.9, glare: 0, contrast: 0.9, noise: 0.02 }, rand);
    const old = (await readBarcodes(full, STRICT_OPTIONS)).filter((r) => r.isValid).map((r) => r.text);
    if (old.includes(track)) before++;
    if ((await readAll({ full, aim: band(full) })).includes(track)) after++;
  }
  assert.ok(after >= before, `было ${before}, стало ${after}`);
});

test('straighten: ровный код не портится, высота делится на along', () => {
  const w = 40;
  const h = 12;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.fill(x % 4 < 2 ? 0 : 255, (y * w + x) * 4, (y * w + x) * 4 + 3);
  const out = straighten({ data, width: w, height: h }, 0, 3);
  assert.equal(out.width, w);
  assert.equal(out.height, 4);
  assert.equal(out.data[0], 0);
  assert.equal(out.data[2 * 4], 255);
});

test('фильтр: слабый проход даёт только совпадения и никогда не красный', () => {
  const f = new ScanFilter({ holdMs: 1500, unknownDelayMs: 700 });
  const lookup = (c) => (c === 'YT1111111111111' ? c : null);
  // Чужой похожий на трек код только в слабых кадрах: красного нет даже через секунды.
  for (let t = 0; t <= 3000; t += 100) assert.deepEqual(f.feed(['YT9999999999999'], t, lookup, () => 0, { weak: true }), []);
  // Свой трек в слабом кадре — зелёный.
  assert.deepEqual(f.feed(['YT1111111111111'], 3100, lookup, () => 0, { weak: true }), [{ type: 'match', code: 'YT1111111111111', track: 'YT1111111111111' }]);
});

test('фильтр: номер заказа, замеченный строгим проходом, глушится, когда слабый проход прочитал трек', () => {
  const f = new ScanFilter({ holdMs: 1500, unknownDelayMs: 700 });
  const lookup = (c) => (c === 'YT1111111111111' ? c : null);
  assert.deepEqual(f.feed(['6012345678901234567'], 0, lookup), []); // строгий: только номер заказа
  const ev = f.feed(['YT1111111111111', '6012345678901234567'], 200, lookup, () => 0, { weak: true });
  assert.deepEqual(ev.map((e) => e.type), ['match']);
  assert.deepEqual(f.feed(['6012345678901234567'], 1000, lookup), []); // строгий снова: красного нет
});

