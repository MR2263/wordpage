const limits = {
  download: {ms: 45_000, message: '识别组件下载超时。请换一个网络，再试一次。'},
  start: {ms: 25_000, message: '识别引擎启动超时。请关闭其他页面后再试。'},
  decode: {ms: 15_000, message: '照片读取超时。请换一张 JPG 或 PNG 照片。'},
  scan: {ms: 40_000, message: '这张照片识别超时。请裁成单页，或用更清晰的照片重试。'},
};

let worker;
let ready = false;
let pending;

function engineError(message) {
  const error = new Error(message);
  error.needsRetry = true;
  return error;
}

function clearRequest() {
  const request = pending;
  pending = undefined;
  clearTimeout(request.timer);
  request.signal.removeEventListener('abort', request.abort);
  return request;
}

function stop(error) {
  worker?.terminate();
  worker = undefined;
  ready = false;
  if (pending) clearRequest().reject(error);
}

function updatePhase(phase, progress) {
  if (pending.phase !== phase) {
    const {ms, message} = limits[phase];
    clearTimeout(pending.timer);
    pending.phase = phase;
    pending.timer = setTimeout(() => stop(phase === 'download' || phase === 'start'
      ? engineError(message) : new Error(message)), ms);
  }
  pending.onPhase(phase, progress);
}

function getWorker() {
  if (worker) return worker;
  const active = new Worker(new URL('./ocr-worker.js', import.meta.url), {type: 'module'});
  worker = active;
  active.onmessage = ({data}) => {
    if (!pending || worker !== active) return;
    if (data.phase) {
      if (data.phase === 'decode') ready = true;
      updatePhase(data.phase, data.progress);
    } else if (data.error) {
      if (data.reset) stop(data.engineError ? engineError(data.error) : new Error(data.error));
      else clearRequest().reject(new Error(data.error));
    } else {
      clearRequest().resolve(data.entries);
    }
  };
  active.onerror = event => {
    console.error('OCR worker error', event.message);
    if (worker === active) stop(engineError('识别引擎无法启动。请刷新页面，或用新版 Safari 或 Chrome 打开。'));
  };
  active.onmessageerror = () => {
    if (worker === active) stop(new Error('照片无法传给识别引擎，请重试。'));
  };
  return active;
}

export async function recognizePhoto(file, signal, onPhase) {
  signal.throwIfAborted();
  if (!globalThis.WebAssembly || !globalThis.Worker || !globalThis.createImageBitmap ||
      !globalThis.OffscreenCanvas || !globalThis.DecompressionStream) {
    throw engineError('当前浏览器不支持本地识别。请用新版 Safari 或 Chrome 打开。');
  }
  if (pending) throw new Error('已有识别任务正在运行。');
  return new Promise((resolve, reject) => {
    const abort = () => stop(signal.reason);
    pending = {resolve, reject, signal, abort, onPhase};
    signal.addEventListener('abort', abort, {once: true});
    updatePhase(ready ? 'decode' : 'download');
    try {
      getWorker().postMessage({file, base: new URL('./ocr/', document.baseURI).href});
    } catch (error) {
      console.error('Cannot start OCR worker', error);
      stop(engineError('识别引擎无法启动。请刷新页面，或用新版 Safari 或 Chrome 打开。'));
    }
  });
}
