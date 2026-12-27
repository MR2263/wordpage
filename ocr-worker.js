import {createEngine, scanImage} from './ocr-engine.js';

const makeCanvas = (width, height) => new OffscreenCanvas(width, height);
let engine;

self.onmessage = async ({data: {assets, image}}) => {
  const stage = assets ? 'start' : 'scan';
  try {
    if (assets) {
      // Some WebViews expose OffscreenCanvas but cannot create a 2D context in a Worker.
      if (!makeCanvas(1, 1).getContext('2d')) throw new Error('Worker canvas is unavailable');
      engine = await createEngine(assets);
      self.postMessage({ready: true});
    } else {
      self.postMessage({entries: await scanImage(engine, image, makeCanvas)});
    }
  } catch (error) {
    console.error('OCR ' + stage, error);
    self.postMessage({error: String(error?.message ?? error)});
  }
};
