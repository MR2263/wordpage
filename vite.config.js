import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {defineConfig} from 'vite';

const runtimeFiles = ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'];
const runtimeFile = name => new URL(`./node_modules/onnxruntime-web/dist/${name}`, import.meta.url);

export default defineConfig({
  base: './',
  resolve: {
    conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'],
  },
  plugins: [{
    name: 'wordpage-static-resources',
    configureServer(server) {
      server.middlewares.use('/ocr', (request, response, next) => {
        const name = request.url?.split('?')[0].slice(1);
        if (!runtimeFiles.includes(name)) return next();
        response.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        response.end(readFileSync(runtimeFile(name)));
      });
    },
    generateBundle(_, bundle) {
      for (const name of runtimeFiles) {
        this.emitFile({type: 'asset', fileName: 'ocr/' + name, source: readFileSync(runtimeFile(name))});
      }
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
});
