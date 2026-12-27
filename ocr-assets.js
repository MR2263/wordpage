import {gunzipSync} from 'fflate';

export const runtime = 'ort-wasm-simd-threaded';
const resources = [
  [runtime + '.wasm.pack', 3_165_122],
  ['det.onnx', 1_780_590],
  ['rec.onnx', 4_462_639],
  ['dictionary.txt', 27_156],
];
const totalBytes = resources.reduce((total, [, bytes]) => total + bytes, 0);

export async function loadAssets(base, report, signal, fresh) {
  const download = new AbortController();
  const cancel = () => download.abort(signal.reason);
  signal.addEventListener('abort', cancel, {once: true});
  if (signal.aborted) cancel();
  let downloaded = 0;
  let percent = -1;
  function progress(bytes) {
    downloaded += bytes;
    const next = Math.min(99, Math.floor(100 * downloaded / totalBytes));
    if (percent !== next) {
      percent = next;
      report('download', percent);
    }
  }
  try {
    progress(0);
    const assets = await Promise.all(resources.map(async ([name, size]) => {
      try {
        const response = await fetch(new URL(name, base), {
          signal: download.signal, cache: fresh ? 'reload' : 'default',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        if (!response.body || typeof response.body.getReader !== 'function') {
          const bytes = new Uint8Array(await response.arrayBuffer());
          progress(bytes.length);
          if (bytes.length !== size) throw new Error('组件大小不正确');
          return bytes;
        }
        const reader = response.body.getReader();
        const bytes = new Uint8Array(size);
        let offset = 0;
        while (true) {
          const {value, done} = await reader.read();
          if (done) break;
          if (offset + value.length > size) throw new Error('组件大小不正确');
          bytes.set(value, offset);
          offset += value.length;
          progress(value.length);
        }
        if (offset !== size) throw new Error('下载不完整');
        return bytes;
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        throw new Error(`识别组件下载失败（${name}：${error.message}）。`, {cause: error});
      }
    }));
    const [packed, detection, recognition, dictionary] = assets;
    try {
      return {
        wasm: gunzipSync(packed).buffer, detection: detection.buffer, recognition: recognition.buffer,
        charactersDictionary: new TextEncoder().encode(new TextDecoder().decode(dictionary).trimEnd() + '\n ').buffer,
      };
    } catch (error) {
      throw new Error('识别组件解压失败，请重试下载。', {cause: error});
    }
  } finally {
    download.abort();
    signal.removeEventListener('abort', cancel);
  }
}
