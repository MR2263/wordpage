import {extractEntries} from './recognition.js';

const base = new URL('./ocr/', document.baseURI);
let enginePromise;

function getEngine() {
  enginePromise ??= import('@paddleocr/paddleocr-js').then(({PaddleOCR}) => PaddleOCR.create({
    textDetectionModelName: 'PP-OCRv6_tiny_det',
    textDetectionModelAsset: {url: new URL('det.tar', base).href},
    textRecognitionModelName: 'PP-OCRv6_tiny_rec',
    textRecognitionModelAsset: {url: new URL('rec.tar', base).href},
    textRecognitionBatchSize: 4,
    worker: true,
    ortOptions: {
      backend: 'wasm',
      numThreads: 1,
      wasmPaths: {
        mjs: new URL('ort-wasm-simd-threaded.jsep.mjs', base).href,
        wasm: new URL('ort-wasm-simd-threaded.jsep.wasm', base).href,
      },
    },
  })).catch(error => {
    enginePromise = undefined;
    throw error;
  });
  return enginePromise;
}

async function readPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error(/heic|heif/i.test(file.type + file.name)
        ? '此浏览器无法读取 HEIC，请转换为 JPG 后重试。'
        : '无法读取图片，请尝试 JPG、PNG 或 WebP。');
    }
    const {naturalWidth: width, naturalHeight: height} = image;
    if (Math.min(width, height) < 100) throw new Error('照片太小，请重新拍摄。');
    const scale = Math.min(Math.max(1, 1330 / width), 2150 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function recognizePhoto(file, signal) {
  if (!globalThis.WebAssembly || !globalThis.Worker || !globalThis.createImageBitmap) {
    throw new Error('当前浏览器不支持设备端识别，请用较新的 Safari 或 Chrome 打开。');
  }
  const image = await readPhoto(file);
  signal.throwIfAborted();
  const pending = getEngine();
  let engine;
  try {
    engine = await pending;
  } catch (error) {
    console.error('OCR initialization failed', error);
    throw new Error('识别组件加载失败，请联网后再试。');
  }
  signal.throwIfAborted();
  try {
    const [result] = await engine.predict(image, {
      textDetLimitType: 'min',
      textDetLimitSideLen: 736,
      textDetMaxSideLimit: 1600,
      textDetBoxThresh: .5,
      textDetUnclipRatio: 1.6,
      textRecScoreThresh: .5,
    });
    signal.throwIfAborted();
    return extractEntries(result.items, image);
  } catch (error) {
    if (signal.aborted) throw error;
    console.error('OCR prediction failed', error);
    throw new Error('识别失败，请重新拍摄或换一张清晰的照片。');
  }
}
