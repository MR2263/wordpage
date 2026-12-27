import {env} from 'onnxruntime-web/wasm';
import {PaddleOcrService} from 'ppu-paddle-ocr/web';
import {extractEntries} from './recognition.js';

const runtime = 'ort-wasm-simd-threaded';
const resources = [
  [runtime + '.wasm.pack', 3_165_122],
  ['det.onnx', 1_780_590],
  ['rec.onnx', 4_462_639],
  ['dictionary.txt', 27_156],
];
let engine;
const phase = (name, progress) => self.postMessage({phase: name, progress});

async function fetchAsset(base, name, reportBytes) {
  const response = await fetch(new URL(name, base));
  if (!response.ok) throw new Error(`Cannot load ${name} (HTTP ${response.status})`);
  let stream = response.body;
  if (reportBytes && stream) {
    stream = stream.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        reportBytes(chunk.byteLength);
        controller.enqueue(chunk);
      },
    }));
  }
  if (name.endsWith('.pack')) stream = stream.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function initialize(base) {
  let expected = resources.reduce((total, [, bytes]) => total + bytes, 0);
  let downloaded = 0;
  let last = -1;
  const report = bytes => {
    downloaded += bytes;
    const percent = Math.min(99, Math.floor(downloaded * 100 / expected));
    if (percent !== last) {
      last = percent;
      phase('download', percent);
    }
  };
  phase('download', 0);
  const [wasm, detection, recognition, dictionary] = await Promise.all(
    resources.map(([name, size]) => {
      let actual = 0;
      return fetchAsset(base, name, bytes => {
        actual += bytes;
        report(bytes);
      }).then(data => {
        expected += actual - size;
        return data;
      });
    }));
  phase('start');
  env.wasm.numThreads = 1;
  env.wasm.wasmPaths = {mjs: new URL(runtime + '.mjs', base).href};
  env.wasm.wasmBinary = wasm;
  const service = new PaddleOcrService({
    model: {detection, recognition,
      charactersDictionary: new TextEncoder().encode(new TextDecoder().decode(dictionary).trimEnd() + '\n ').buffer},
    session: {executionProviders: ['wasm'], graphOptimizationLevel: 'all'},
    processing: {engine: 'canvas-native'},
    detection: {maxSideLength: 1120, paddingVertical: .22, paddingHorizontal: .28},
    recognition: {strategy: 'per-box', recBatchSize: 4},
  });
  await service.initialize();
  return service;
}

async function readPhoto(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(/heic|heif/i.test(file.type + file.name)
      ? '此浏览器无法读取 HEIC，请转换为 JPG 后重试。'
      : '无法读取图片，请尝试 JPG、PNG 或 WebP。');
  }
  try {
    const {width, height} = bitmap;
    if (Math.min(width, height) < 100) throw new Error('照片太小，请重新拍摄。');
    const scale = Math.min(Math.max(1, 1250 / width), 1900 / Math.max(width, height));
    const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return {canvas, image: ctx.getImageData(0, 0, canvas.width, canvas.height)};
  } finally {
    bitmap.close();
  }
}

function itemsFromResults(results) {
  return results.map(({text, box: {x, y, width, height}, confidence}) => ({
    text, score: confidence,
    poly: [[x, y], [x + width, y + height]],
  }));
}

async function scan(canvas, image) {
  const read = async () => {
    const {results} = await engine.recognize(canvas, {flatten: true});
    return extractEntries(itemsFromResults(results), image);
  };
  const entries = await read();
  if (entries.some(entry => entry.meaning)) return entries;

  // Retry a hard-to-read page with its uneven illumination flattened.
  const background = new OffscreenCanvas(32, Math.round(32 * image.height / image.width));
  const sample = background.getContext('2d');
  sample.drawImage(canvas, 0, 0, background.width, background.height);
  const normalized = new OffscreenCanvas(image.width, image.height);
  const smooth = normalized.getContext('2d');
  smooth.imageSmoothingQuality = 'high';
  smooth.drawImage(background, 0, 0, image.width, image.height);
  const light = smooth.getImageData(0, 0, image.width, image.height).data;
  const pixels = new Uint8ClampedArray(image.data);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const luminance = light[offset] * .299 + light[offset + 1] * .587 + light[offset + 2] * .114;
    const gain = Math.min(1.8, 236 / Math.max(80, luminance));
    for (let channel = 0; channel < 3; channel++) {
      pixels[offset + channel] = (pixels[offset + channel] * gain - 128) * 1.12 + 128;
    }
  }
  canvas.getContext('2d').putImageData(new ImageData(pixels, image.width, image.height), 0, 0);
  return read();
}

self.onmessage = async ({data: {file, base}}) => {
  let stage = 'initialize';
  try {
    engine ??= await initialize(base);
    stage = 'decode';
    phase('decode');
    const {canvas, image} = await readPhoto(file);
    stage = 'scan';
    phase('scan');
    self.postMessage({entries: await scan(canvas, image)});
  } catch (error) {
    console.error('OCR ' + stage, error);
    self.postMessage({
      error: stage === 'decode' ? error.message : stage === 'initialize'
        ? '识别组件未能加载或启动。请刷新网页，或用新版 Safari、Chrome 再试。'
        : '识别失败，请重新拍摄或换一张清晰的照片。',
      reset: stage !== 'decode',
      engineError: stage === 'initialize',
    });
  }
};
