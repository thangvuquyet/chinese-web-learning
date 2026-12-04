const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadApp } = require('../tools/lib.cjs');

const ROOT = path.resolve(__dirname, '..');
const app = loadApp(ROOT, f => /^js\/data\//.test(f) || /^js\/core\/(util|store|srs|data|voices)\.js$/.test(f) || f === 'js/ui/pron.js');
const Pron = app.get('Pron');
const pct = (t, h) => Math.round(Pron.check(t, h).score * 100);
const sts = (t, h) => Pron.check(t, h).items.map(x => x.st).join(' ');

test('pron zh: numbers, 两/二, homophones and 嘛/吗 do not cost points', () => {
  assert.equal(pct('我想买一本书。', '我想买1本书'), 100);
  assert.equal(pct('我有两个苹果。', '我有2个苹果'), 100);
  assert.equal(pct('他是我的朋友。', '她是我的朋友'), 100);
  assert.equal(pct('你吃饭了吗？', '你吃饭了嘛'), 100);
});

test('pron zh: clock times are normalized both ways', () => {
  assert.equal(pct('现在三点半。', '现在3:30'), 100);
  assert.equal(pct('现在三点三十分。', '现在3:30'), 100);
  assert.equal(pct('我们八点一刻见。', '我们8:15见'), 100);
});

test('pron zh: tone errors are marked, cut-offs mark the unread tail', () => {
  assert.equal(sts('我想买一本书。', '我想卖一本书'), 'ok ok tone ok ok ok');
  assert.equal(sts('今天天气很好。', '今天'), 'ok ok miss miss miss miss');
  assert.equal(sts('今天天气很好。', '今天天'), 'ok ok ok miss miss miss');
  assert.ok(pct('今天天气很好。', '今天天气很好今天天气很好') <= 50);
});

test('pron zh: enough() says when the whole sentence was heard', () => {
  const e = Pron.enough('今天天气很好。');
  assert.equal(e('今天天气'), false);
  assert.equal(e('今天天气很好'), true);
});
