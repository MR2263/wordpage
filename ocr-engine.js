import {env} from 'onnxruntime-web/wasm';
import {PaddleOcrService} from 'ppu-paddle-ocr/web';
import {extractEntries} from './recognition.js';

export async function createEngine({wasm, detection, recognition, charactersDictionary}) {
  env.wasm.numThreads = 1;
  // Use the factory bundled by ONNX Runtime instead of the SDK's default CDN.
  env.wasm.wasmPaths = undefined;
  env.wasm.wasmBinary = wasm;
  const engine = new PaddleOcrService({
    model: {detection, recognition, charactersDictionary},
    session: {executionProviders: ['wasm'], graphOptimizationLevel: 'all'},
    processing: {engine: 'canvas-native'},
    detection: {maxSideLength: 1120, paddingVertical: .22, paddingHorizontal: .28},
    recognition: {strategy: 'per-box', recBatchSize: 4},
  });
  await engine.initialize();
  return engine;
}

export async function scanImage(engine, image, makeCanvas) {
  const canvas = makeCanvas(image.width, image.height);
  const context = canvas.getContext('2d', {willReadFrequently: true});
  context.putImageData(image, 0, 0);
  async function read() {
    const {results} = await engine.recognize(canvas, {flatten: true});
    const items = results.map(({text, box: {x, y, width, height}, confidence}) => ({
      text, score: confidence, poly: [[x, y], [x + width, y + height]],
    }));
    return extractEntries(items, image);
  }
  const entries = await read();
  if (entries.some(entry => entry.meaning)) return entries;

  // Retry a hard-to-read page with its uneven illumination flattened.
  const background = makeCanvas(32, Math.max(1, Math.round(32 * image.height / image.width)));
  background.getContext('2d').drawImage(canvas, 0, 0, background.width, background.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(background, 0, 0, image.width, image.height);
  const light = context.getImageData(0, 0, image.width, image.height).data;
  const pixels = context.createImageData(image.width, image.height);
  pixels.data.set(image.data);
  for (let offset = 0; offset < pixels.data.length; offset += 4) {
    const luminance = light[offset] * .299 + light[offset + 1] * .587 + light[offset + 2] * .114;
    const gain = Math.min(1.8, 236 / Math.max(80, luminance));
    for (let channel = 0; channel < 3; channel++) {
      pixels.data[offset + channel] = (pixels.data[offset + channel] * gain - 128) * 1.12 + 128;
    }
  }
  context.putImageData(pixels, 0, 0);
  return read();
}
