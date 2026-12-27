import {simd} from 'wasm-feature-detect';

const base = new URL('./ocr/', document.baseURI);
const limits = {
  download: {ms: 45_000, message: '识别组件下载超时。请换一个网络，再试一次。'},
  start: {ms: 25_000, message: '识别引擎启动超时。请关闭其他页面后再试。'},
  decode: {ms: 15_000, message: '照片读取超时。请换一张 JPG 或 PNG 照片。'},
  scan: {ms: 40_000, message: '这张照片识别超时。请裁成单页，或用更清晰的照片重试。'},
};

let worker;
let engine;
let reloadAssets = false;
const makeCanvas = (width, height) => Object.assign(document.createElement('canvas'), {width, height});

function engineError(message) {
  return Object.assign(new Error(message), {needsRetry: true});
}

async function withLimit(phase, parent, task) {
  const controller = new AbortController();
  const {ms, message} = limits[phase];
  const timeout = setTimeout(() => controller.abort(new Error(message)), ms);
  const cancel = () => controller.abort(parent.reason);
  const stopped = new Promise((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {once: true});
  });
  parent.addEventListener('abort', cancel, {once: true});
  if (parent.aborted) cancel();
  try {
    return await Promise.race([stopped, Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return task(controller.signal);
    })]);
  } finally {
    clearTimeout(timeout);
    parent.removeEventListener('abort', cancel);
  }
}

function stopWorker() {
  worker?.terminate();
  worker = undefined;
}

function workerRequest(payload, signal) {
  const active = worker;
  return new Promise((resolve, reject) => {
    const abort = () => finish(signal.reason);
    function finish(error, result) {
      signal.removeEventListener('abort', abort);
      active.onmessage = active.onerror = active.onmessageerror = null;
      if (error) reject(error);
      else resolve(result);
    }
    active.onmessage = ({data}) => finish(data.error ? new Error(data.error) : null, data);
    active.onerror = event => {
      event.preventDefault();
      finish(new Error(event.message || '浏览器无法启动后台识别'));
    };
    active.onmessageerror = () => finish(new Error('浏览器无法传递识别数据'));
    signal.addEventListener('abort', abort, {once: true});
    if (signal.aborted) return abort();
    try {
      active.postMessage(payload);
    } catch (error) {
      finish(error);
    }
  });
}

async function prepare(signal, report) {
  if (!globalThis.WebAssembly?.validate || !await simd().catch(() => false)) {
    throw engineError('此浏览器内核缺少本地识别所需的 WebAssembly SIMD。请在系统的 Chrome 或 Edge 中打开此网页。');
  }
  signal.throwIfAborted();
  report('download');
  let assets;
  try {
    assets = await withLimit('download', signal, async active => {
      const {loadAssets} = await import('./ocr-assets.js');
      const current = await loadAssets(base, report, active, reloadAssets);
      reloadAssets = false;
      return current;
    });
  } catch (error) {
    if (signal.aborted) throw error;
    reloadAssets = true;
    throw engineError(error.message);
  }

  report('start');
  if (globalThis.Worker && globalThis.OffscreenCanvas) {
    try {
      worker = new Worker(new URL('./ocr-worker.js', import.meta.url), {type: 'module'});
      await withLimit('start', signal, active => workerRequest({assets}, active));
      return;
    } catch (error) {
      stopWorker();
      if (signal.aborted) throw error;
      console.warn('后台 OCR 无法启动，切换兼容模式', error);
    }
  }

  report('compat');
  try {
    engine = await withLimit('start', signal, async () => {
      const {createEngine} = await import('./ocr-engine.js');
      return createEngine(assets);
    });
  } catch (error) {
    if (signal.aborted) throw error;
    console.error('兼容 OCR 无法启动', error);
    reloadAssets = true;
    throw engineError(`识别引擎启动失败（${error.message}）。请在系统的 Safari、Chrome 或 Edge 中打开此网页。`);
  }
}

async function readPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = url;
    try {
      await photo.decode();
    } catch {
      throw new Error(/heic|heif/i.test(file.type + file.name)
        ? '此浏览器无法读取 HEIC，请转换为 JPG 后重试。'
        : '无法读取图片，请尝试 JPG、PNG 或 WebP。');
    }
    const {naturalWidth: width, naturalHeight: height} = photo;
    if (Math.min(width, height) < 100) throw new Error('照片太小，请重新拍摄。');
    const scale = Math.min(Math.max(1, 1250 / width), 1900 / Math.max(width, height));
    const canvas = makeCanvas(Math.round(width * scale), Math.round(height * scale));
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function recognizePhoto(file, signal, report) {
  signal.throwIfAborted();
  report('decode');
  const image = await withLimit('decode', signal, () => readPhoto(file));
  if (!worker && !engine) await prepare(signal, report);
  report('scan');
  try {
    if (worker) {
      const {entries} = await withLimit('scan', signal, active => workerRequest({image}, active));
      return entries;
    }
    return await withLimit('scan', signal, async () => {
      const {scanImage} = await import('./ocr-engine.js');
      return scanImage(engine, image, makeCanvas);
    });
  } catch (error) {
    stopWorker();
    throw error;
  }
}
