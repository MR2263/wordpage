import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

const runtimePack = 'ort-wasm-simd-threaded.wasm.pack';
const runtimeBinary = new URL('./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url);
const packedRuntime = () => gzipSync(readFileSync(runtimeBinary));

export default defineConfig(({mode}) => {
  const android = mode === 'android';
  return {
  base: './',
  publicDir: 'public',
  resolve: {
    alias: [
      {find: /^#photo-ocr$/, replacement: fileURLToPath(new URL(android ? './native-photo-ocr.js' : './photo-ocr.js', import.meta.url))},
      {find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm'},
    ],
  },
  optimizeDeps: {include: ['onnxruntime-web/wasm', 'ppu-paddle-ocr/web']},
  plugins: [{
    name: 'wordpage-static-resources',
    configureServer(server) {
      server.middlewares.use('/ocr', (request, response, next) => {
        const name = request.url?.split('?')[0].slice(1);
        if (name !== runtimePack) return next();
        response.setHeader('Content-Type', 'application/octet-stream');
        response.end(packedRuntime());
      });
    },
    generateBundle(_, bundle) {
      if (android) return;
      this.emitFile({type: 'asset', fileName: 'ocr/' + runtimePack, source: packedRuntime()});
      const chunks = Object.keys(bundle);
      const files = ['index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
        'dm-sans.woff2', 'instrument-serif.woff2', 'icons.ttf',
        ...chunks.filter(name => /^assets\/index-.+\.(js|css)$/.test(name))];
      const version = createHash('sha256').update(chunks.join('\n'));
      for (const file of files) {
        if (!file.startsWith('assets/')) version.update(readFileSync(new URL('./' +
          (file === 'index.html' ? file : 'public/' + file), import.meta.url)));
      }
      const workerSource = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8');
      version.update(workerSource);
      const worker = workerSource
        .replace('/* APP_VERSION */ null', JSON.stringify(version.digest('hex').slice(0, 16)))
        .replace('/* APP_FILES */ []', JSON.stringify([...new Set(files)]));
      this.emitFile({type: 'asset', fileName: 'sw.js', source: worker});
    },
  }],
  build: {
    target: ['safari16.4', 'chrome100'],
  },
  worker: {format: 'es'},
  };
});
