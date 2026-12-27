import {recognizePhoto} from '#photo-ocr';

const main = document.querySelector('#main');
const camera = document.querySelector('#camera');
const photos = document.querySelector('#photos');
const WRONG_KEY = 'wordpage:wrong:v1';
const MAX_BYTES = 15 * 1024 * 1024;
const normalized = text => text.normalize('NFKC').trim().toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const icon = name => `<i class="icon" aria-hidden="true">${name}</i>`;
const button = (action, label, symbol, style = 'secondary') =>
  `<button type="button" class="button ${style}" data-action="${action}">${icon(symbol)}<span>${label}</span></button>`;

let wrong = new Map();
let storageError = '';
try {
  const saved = localStorage.getItem(WRONG_KEY);
  const cards = saved === null
    ? (JSON.parse(localStorage.getItem('wordpage:v1')) ?? []).flatMap(deck => deck.cards ?? [])
      .filter(card => card.review?.wrong)
    : JSON.parse(saved);
  cards.forEach(card => wrong.set(normalized(card.word), card));
  if (saved === null && wrong.size) saveWrong();
} catch {
  storageError = '无法读取已保存的错词。';
}

let view = 'home';
let batch = null;
let round = null;
const capturedPhotos = [];
const offlineWorker = import.meta.env.PROD && import.meta.env.MODE !== 'android' &&
  'serviceWorker' in navigator && window.isSecureContext
  ? navigator.serviceWorker.register('./sw.js').catch(error => console.warn('离线缓存安装失败', error))
  : null;

const phaseText = {
  start: '正在启动识别引擎',
  compat: '正在用兼容模式启动识别',
  decode: '正在读取照片',
  scan: '正在识别照片中的文字',
};

function stageText(phase, download) {
  if (phase !== 'download') return phaseText[phase];
  return download === undefined ? '正在准备识别组件' : `正在下载识别组件 ${download}%`;
}

function saveWrong() {
  try {
    localStorage.setItem(WRONG_KEY, JSON.stringify([...wrong.values()]));
    storageError = '';
  } catch {
    storageError = '当前浏览器无法保存错词，关闭页面后本次修改会丢失。';
  }
}

function shuffle(items) {
  const cards = [...items];
  for (let index = cards.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [cards[index], cards[other]] = [cards[other], cards[index]];
  }
  return cards;
}

function mergeCard(cards, entry) {
  const word = entry.word.trim();
  const meaning = entry.meaning.trim();
  if (!word || !meaning) return;
  const key = normalized(word);
  const old = cards.get(key);
  const definitions = [...(old?.meaning.split('；') ?? []), ...meaning.split('；')];
  const examples = [...(old?.examples ?? []), ...(entry.examples ?? [])];
  cards.set(key, {
    word: old?.word ?? word,
    phonetic: old?.phonetic || entry.phonetic?.trim() || '',
    meaning: [...new Map(definitions.map(text => [normalized(text), text])).values()].join('；'),
    examples: [...new Map(examples.map(example => [normalized(example.text), example])).values()],
  });
}

function startRound(cards, isWrongRound, skipped = []) {
  if (!cards.length) return;
  round = {cards: shuffle(cards), index: 0, missed: [], revealed: false, isWrongRound, skipped};
  setView('practice');
}

function title(text, showBack = true) {
  return `<header class="page-title">${showBack ? button('home', '返回', 'arrow_back', 'back') : ''}<h1>${text}</h1></header>`;
}

function photoButtons() {
  return `<div class="actions photo-actions">
    ${button('camera', '拍照', 'photo_camera', 'primary')}
    ${button('select', '选择照片', 'image')}
  </div>`;
}

function home() {
  return `${title('词页', false)}
    <section class="entry">
      <span class="entry-icon">${icon('image')}</span>
      <h2>拍下书页，开始抽背</h2>
      <p>可以连续拍几页，也可以从相册一次选多张。</p>
      ${photoButtons()}
    </section>
    <button type="button" class="wrong-link" data-action="wrong">
      <span class="wrong-icon">${icon('bookmark')}</span><strong>错词库</strong>
      <span class="count">${wrong.size} 词</span>${icon('chevron_right')}
    </button>`;
}

function captureBatch() {
  return `${title('拍摄书页')}
    <section class="panel stack">
      <p role="status">已拍 ${capturedPhotos.length} 张</p>
      <div class="actions photo-actions">
        ${button('camera', '继续拍照', 'photo_camera')}
        ${button('start-captured', '开始抽背', 'shuffle', 'primary')}
      </div>
    </section>`;
}

function failedList(skipped) {
  if (!skipped.length) return '';
  return `<details class="failures"><summary>${skipped.length} 张照片未录入</summary>
    <ul>${skipped.map(({name, reason}) => `<li><strong>${h(name)}</strong><span>${h(reason)}</span></li>`).join('')}</ul>
  </details>`;
}

function importing() {
  const {total, processed, skipped, fileName, phase, download} = batch;
  return `${title('识别照片')}
    <section class="panel stack" aria-busy="true">
      <p>第 ${processed + 1} / ${total} 张</p>
      <p role="status" id="ocr-stage">${stageText(phase, download)}</p>
      <progress id="ocr-progress" ${phase === 'download' && download !== undefined ? `value="${download}"` : ''} max="100" aria-label="当前识别阶段进度"></progress>
      <p class="muted filename">${h(fileName)}</p>
    </section>${failedList(skipped)}`;
}

function noWords() {
  return `${title(batch.retryFiles ? '识别暂未启动' : '没有识别到可抽背的词')}
    <section class="panel stack">
      <p class="muted">${h(batch.skipped[0]?.reason ?? '请选择能看清英文单词和中文释义的书页，再试一次。')}</p>
      ${batch.retryFiles ? button('retry-ocr', '重试识别', 'history', 'primary') : ''}
      ${photoButtons()}
    </section>${failedList(batch.skipped)}`;
}

function wrongLibrary() {
  return `${title('错词库')}
    <section class="panel stack">
      ${wrong.size
        ? `${button('practice-wrong', '抽背错词', 'shuffle', 'primary')}
          <ul class="words">${[...wrong.values()].map(card =>
            `<li><strong>${h(card.word)}</strong><span>${h(card.meaning)}</span></li>`).join('')}</ul>`
        : '<p class="muted">还没有错词。抽背时点「没记住」，单词就会收录到这里。</p>'}
    </section>`;
}

function details(card) {
  const examples = card.examples ?? [];
  return `<div class="answer">
    <p class="meaning">${h(card.meaning)}</p>
    ${examples.map(example => `<blockquote>${h(example.text)}${example.translation
      ? `<small>${h(example.translation)}</small>` : ''}</blockquote>`).join('')}
  </div>`;
}

function practice() {
  const {cards, index, revealed, isWrongRound, skipped} = round;
  if (index === cards.length) return `${title('本轮完成')}
    <section class="panel stack">
      <p>${round.missed.length
        ? `${round.missed.length} 个没记住的词已收录到错词库。`
        : '本轮单词全部记住了。'}</p>
      ${round.missed.length
        ? button('retry-missed', '重练本轮错词', 'shuffle', 'primary')
        : button(isWrongRound ? 'wrong' : 'home', isWrongRound ? '返回错词库' : '返回首页', 'arrow_back', 'primary')}
    </section>${failedList(skipped)}`;
  const card = cards[index];
  return `${title(isWrongRound ? '错词抽背' : '单词抽背')}
    <div class="round-progress"><span>第 ${index + 1} / ${cards.length} 词</span>
      <progress value="${index + 1}" max="${cards.length}" aria-label="本轮进度"></progress>
    </div>
    <section class="panel flashcard">
      <div class="prompt">
        <p class="muted">回忆这个词的中文意思</p>
        <h2>${h(card.word)}</h2>
        ${card.phonetic ? `<p class="muted">${h(card.phonetic)}</p>` : ''}
      </div>
      ${revealed ? details(card) : ''}
      <div class="actions">${revealed
        ? button('missed', '没记住', 'close') + button('known', '记住了', 'check', 'primary')
        : button('reveal', '显示答案', 'flip_to_front', 'primary')}</div>
    </section>${failedList(skipped)}`;
}

function render() {
  const screen = {home, captureBatch, importing, noWords, wrong: wrongLibrary, practice}[view];
  main.innerHTML = screen() + (storageError ? `<p class="notice" role="status">${h(storageError)}</p>` : '');
}

function setView(next) {
  view = next;
  render();
  window.scrollTo(0, 0);
  main.focus({preventScroll: true});
}

async function importPhotos(files) {
  const job = {
    total: files.length, processed: 0, fileName: files[0].name,
    skipped: [], controller: new AbortController(), phase: 'download',
  };
  batch = job;
  setView('importing');
  if (offlineWorker && !navigator.serviceWorker.controller) {
    await Promise.race([offlineWorker.then(registration => registration && navigator.serviceWorker.ready),
      new Promise(resolve => setTimeout(resolve, 2500))]);
    if (batch !== job) return;
  }
  const cards = new Map();
  for (const [index, file] of files.entries()) {
    job.fileName = file.name;
    job.phase = 'decode';
    job.download = undefined;
    render();
    try {
      if (file.size > MAX_BYTES) throw new Error('照片超过 15 MB，请裁剪后重试。');
      const entries = await recognizePhoto(file, job.controller.signal, (phase, download) => {
        if (batch !== job) return;
        job.phase = phase;
        job.download = download;
        main.querySelector('#ocr-stage').textContent = stageText(phase, download);
        const progress = main.querySelector('#ocr-progress');
        if (phase === 'download' && download !== undefined) progress.value = download;
        else progress.removeAttribute('value');
      });
      const usable = entries.filter(entry => entry.word.trim() && entry.meaning.trim());
      if (!usable.length) throw new Error('未识别出同时含单词和中文释义的词条。');
      usable.forEach(entry => mergeCard(cards, entry));
    } catch (error) {
      if (batch !== job) return;
      job.skipped.push({name: file.name, reason: error.message});
      if (error.needsRetry) {
        job.retryFiles = files.slice(index);
        for (const remaining of files.slice(index + 1)) {
          job.skipped.push({name: remaining.name, reason: '识别引擎尚未就绪，未处理这张照片。'});
        }
        break;
      }
    }
    if (batch !== job) return;
    job.processed++;
  }
  if (cards.size) startRound([...cards.values()], false, job.skipped);
  else setView('noWords');
}

function markAnswer(remembered) {
  if (!round.revealed) return;
  const card = round.cards[round.index];
  if (remembered) wrong.delete(normalized(card.word));
  else {
    mergeCard(wrong, card);
    round.missed.push(card);
  }
  saveWrong();
  round.index++;
  round.revealed = false;
  setView('practice');
}

camera.addEventListener('change', () => {
  const file = camera.files[0];
  camera.value = '';
  if (!file) return;
  capturedPhotos.push(file);
  setView('captureBatch');
});

photos.addEventListener('change', () => {
  const files = Array.from(photos.files);
  photos.value = '';
  if (files.length) importPhotos(files);
});

main.addEventListener('click', event => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  switch (action) {
    case 'home':
      batch?.controller.abort();
      batch = null;
      round = null;
      capturedPhotos.length = 0;
      setView('home');
      break;
    case 'select':
      photos.click();
      break;
    case 'camera':
      camera.click();
      break;
    case 'start-captured':
      if (capturedPhotos.length) importPhotos(capturedPhotos.splice(0));
      break;
    case 'retry-ocr':
      if (batch?.retryFiles) importPhotos(batch.retryFiles);
      break;
    case 'wrong':
      setView('wrong');
      break;
    case 'practice-wrong':
      startRound([...wrong.values()], true);
      break;
    case 'retry-missed':
      startRound(round.missed, true, round.skipped);
      break;
    case 'reveal':
      round.revealed = true;
      render();
      main.querySelector('[data-action=missed]')?.focus();
      break;
    case 'missed':
      markAnswer(false);
      break;
    case 'known':
      markAnswer(true);
      break;
  }
});

render();
