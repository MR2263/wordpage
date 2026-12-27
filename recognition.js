const HAN = /[\u3400-\u9fff]/;
const WORD = /^([A-Za-z]+(?:[-’'][A-Za-z]+)*)(?:\s+(\[[^\]]+\]|\/[^/]+\/))?$/;
const NUMBERED = /^[①②③④⑤⑥⑦⑧⑨⑩]\s*/;
const PART = /^(?:adv|adj|adu|ado|ad|noun|verb|prep|pron|conj|det|int|vt|vi|v|n|a|u)\.?\s*(?=[①②③④⑤\u3400-\u9fff（(])/i;
const TAG = /^\s*[【\[]([^】\]]{0,5})[】\]]\s*/;
const MEANING_LABEL = /^(?:[【\[]\s*)?(?:词\s*义|释\s*义)\s*(?:[】\]]\s*)?[:：]?\s*/;
const NOTES = /助|同义|反义|派生|衍生|生$|搭配|词根|联想|短语/;
const NOTE_PREFIX = /^[【\[]?\s*(?:.{0,3}(?:词根记忆|联想记忆)|助[记忆亿]|同义|反义|派生|衍生)/;
const PAGE_LABEL = /^(?:核心词|单词表|(?:unit|chapter|lesson)\s*\d+|\d{1,3})$/i;
const SKIP_HEADINGS = new Set(['unit', 'chapter', 'lesson', 'vocabulary', 'english', 'review']);

function readLines(items, {width, height}) {
  return items.filter(item => item.score >= .5 && item.text.trim()).map(item => {
    const xs = item.poly.map(point => point[0] / width);
    const ys = item.poly.map(point => point[1] / height);
    const y = Math.min(...ys);
    return {text: item.text.trim(), score: item.score, x: Math.min(...xs),
      right: Math.max(...xs), y, centerY: (y + Math.max(...ys)) / 2};
  });
}

function columns(lines) {
  const body = lines.filter(line => line.text.length >= 6 && line.right - line.x >= .11 &&
    line.centerY > .08 && line.centerY < .94);
  let best;
  for (let step = 40; step <= 60; step++) {
    const cut = step / 100;
    const left = body.filter(line => line.right <= cut + .008);
    const right = body.filter(line => line.x >= cut - .008);
    if (Math.min(left.length, right.length) < 4) continue;
    const leftY = left.map(line => line.y);
    const rightY = right.map(line => line.y);
    const overlap = Math.min(Math.max(...leftY), Math.max(...rightY)) -
      Math.max(Math.min(...leftY), Math.min(...rightY));
    const crossing = body.length - left.length - right.length;
    if (overlap < .1 || crossing > Math.max(2, body.length * .12)) continue;
    if (!best || crossing < best.crossing ||
      (crossing === best.crossing && Math.abs(step - 50) < Math.abs(best.step - 50))) best = {cut, step, crossing};
  }
  const ordered = lines.sort((a, b) => a.y - b.y);
  if (!best) return [ordered];
  return [ordered.filter(line => (line.x + line.right) / 2 < best.cut),
    ordered.filter(line => (line.x + line.right) / 2 >= best.cut)];
}

function headings(lines, image) {
  let anchors = lines.filter(line => TAG.test(line.text));
  if (!anchors.length) anchors = lines.filter(line => HAN.test(line.text) || line.text.length >= 15);
  const found = new Map();
  if (!anchors.length) return found;
  const offsets = anchors.map(line => line.x).sort((a, b) => a - b);
  const middle = (Math.max(1, Math.floor(offsets.length / 3)) - 1) / 2;
  const margin = (offsets[Math.floor(middle)] + offsets[Math.ceil(middle)]) / 2;
  for (const [index, line] of lines.entries()) {
    const match = WORD.exec(line.text);
    if (!match || Math.abs(line.x - margin) > .069 || line.score < .64) continue;
    const [, word, writtenPhonetic] = match;
    if (SKIP_HEADINGS.has(word.toLowerCase())) continue;
    const later = lines.slice(index + 1, index + 8).filter(item => item.y - line.y < .13);
    if (!later.some(item => HAN.test(item.text))) continue;
    const x = Math.min(image.width - 1, Math.floor(Math.max(line.x, line.right - .012) * image.width));
    const y = Math.min(image.height - 1, Math.floor(line.centerY * image.height));
    const pixel = (y * image.width + x) * 4;
    const red = image.data[pixel];
    const coloredStrip = image.data[pixel + 1] > red + 3 && image.data[pixel + 2] > red + 5;
    const nearby = lines.filter(item => item.x > line.right + .08 &&
      Math.abs(item.centerY - line.centerY) < .014 && /^\[[^\]]+\]$/.test(item.text) && item.text.length < 24)
      .sort((a, b) => Math.abs(a.centerY - line.centerY) - Math.abs(b.centerY - line.centerY));
    const phonetic = writtenPhonetic || nearby[0]?.text || '';
    const nearbyTag = later.some(item => TAG.test(item.text) && Math.abs(item.x - line.x) < .045 &&
      Math.abs(item.y - line.y) < .046);
    if (phonetic || coloredStrip || nearbyTag ||
      (word.length >= 2 && later.slice(0, 2).some(item => HAN.test(item.text)))) {
      found.set(index, {word, phonetic, body: []});
    }
  }
  return found;
}

function definition(text) {
  const tag = TAG.exec(text);
  if (tag && NOTES.test(tag[1])) return '';
  const label = tag || MEANING_LABEL.exec(text);
  const content = label ? text.slice(label[0].length) : text;
  if (!label && !NUMBERED.test(content) && !PART.test(content)) return '';
  const meaning = content.replace(PART, '').replace(/^[.。:： ]+/, '').replace(NUMBERED, '')
    .replace(PART, '').replace(/^[.。:： ]+/, '').trim();
  return HAN.test(meaning) ? cleanChinese(meaning) : '';
}

function cleanChinese(text) {
  return text.replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1');
}

function parseEntry({word, phonetic, body}) {
  const definitions = new Set();
  const examples = [];
  let english = '';
  let translation = '';
  let section = '';
  let pendingDefinition = false;
  const hasTaggedMeaning = body.some(line => definition(line.text));

  function saveExample() {
    if (english) examples.push({text: english.trim(), translation: cleanChinese(translation.trim())});
    english = '';
    translation = '';
  }

  for (const [index, line] of body.entries()) {
    const original = line.text;
    const text = original.normalize('NFKC');
    const tag = TAG.exec(text);
    if (NOTE_PREFIX.test(text) || (tag && NOTES.test(tag[1]))) {
      saveExample();
      section = 'note';
      continue;
    }
    const meaning = definition(original);
    if (meaning) {
      const next = body[index + 1]?.text ?? '';
      const wraps = english && !translation && /^[a-z][a-z'’]+/.test(next) && HAN.test(next);
      if (!wraps) saveExample();
      definitions.add(meaning);
      section = wraps ? 'example' : 'definition';
      pendingDefinition = false;
      continue;
    }
    if (TAG.test(original)) {
      saveExample();
      section = 'definition';
      pendingDefinition = true;
      continue;
    }
    if (section === 'note') continue;
    const chinese = text.search(HAN);
    const en = chinese === -1 ? text : text.slice(0, chinese).trim();
    const zh = chinese === -1 ? '' : text.slice(chinese).trim();
    if (/^[“"'(]*[A-Z][A-Za-z'’]*\s+[A-Za-z'’]+/.test(en) &&
      (!english || translation || /[.!?]["’']?$/.test(english))) {
      saveExample();
      english = en;
      translation = zh;
      section = 'example';
    } else if (section === 'example' && english) {
      if (zh && !/[A-Za-z]/.test(en)) translation += text;
      else if (!translation && /[A-Za-z]/.test(en)) {
        english = english.endsWith('-') ? english.slice(0, -1) + en : english + ' ' + en;
        translation = zh;
      } else {
        saveExample();
        section = 'definition';
      }
    } else if (zh && (pendingDefinition || !hasTaggedMeaning) && !/[A-Za-z]/.test(en)) {
      definitions.add(cleanChinese(text));
      pendingDefinition = false;
    }
  }
  saveExample();
  return {word, phonetic, meaning: [...definitions].join('；'), examples};
}

export function extractEntries(items, image) {
  const entries = [];
  let active;
  for (const [columnIndex, lines] of columns(readLines(items, image)).entries()) {
    const found = headings(lines, image);
    if (columnIndex && !found.size) continue;
    for (const [index, line] of lines.entries()) {
      if (found.has(index)) {
        if (active) entries.push(parseEntry(active));
        active = found.get(index);
      } else if (active && !PAGE_LABEL.test(line.text)) {
        const phonetic = !HAN.test(line.text) && line.text.length < 24 && [...found.keys()].some(title =>
          Math.abs(lines[title].centerY - line.centerY) < .014 && line.x - lines[title].right > .08);
        if (!phonetic) active.body.push(line);
      }
    }
  }
  if (active) entries.push(parseEntry(active));
  return entries;
}
