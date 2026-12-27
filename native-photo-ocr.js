import {extractEntries} from './recognition.js';

async function readPhoto(file, signal) {
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = url;
    try {
      await photo.decode();
    } catch {
      throw new Error('无法读取照片，请使用 JPG 或 PNG，或重新拍摄。');
    }
    signal.throwIfAborted();
    const {naturalWidth: width, naturalHeight: height} = photo;
    if (Math.min(width, height) < 100) throw new Error('照片太小，请重新拍摄。');
    const scale = Math.min(1, 1850 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    return {canvas, image: context.getImageData(0, 0, canvas.width, canvas.height)};
  } finally {
    URL.revokeObjectURL(url);
  }
}

let nextId = 0;
const pending = new Map();

globalThis.wordpageNativeResult = (id, result) => {
  pending.get(id)?.(result);
};

function scanPhoto(canvas, signal) {
  return new Promise((resolve, reject) => {
    const id = String(++nextId);
    function finish(result) {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      pending.delete(id);
      if (result.error) reject(new Error(result.error));
      else resolve(result.items);
    }
    const cancel = () => finish({error: '已取消识别。'});
    const timer = setTimeout(() => finish({error: '照片识别超时，请裁成单页后再试。'}), 45_000);
    pending.set(id, finish);
    signal.addEventListener('abort', cancel, {once: true});
    if (signal.aborted) return cancel();
    try {
      window.WordpageOCR.scan(id, canvas.toDataURL('image/jpeg', .88).split(',')[1]);
    } catch {
      finish({error: '本地识别引擎不可用，请重新打开词页 App。'});
    }
  });
}

export async function recognizePhoto(file, signal, report) {
  signal.throwIfAborted();
  report('decode');
  const {canvas, image} = await readPhoto(file, signal);
  report('scan');
  const items = await scanPhoto(canvas, signal);
  return extractEntries(items, image);
}
