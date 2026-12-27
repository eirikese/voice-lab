import test from 'node:test'; import assert from 'node:assert/strict';
import { score } from '../js/wer.js';
test('identical apart from case and punctuation', () => assert.equal(score('Hei, på deg!', 'hei på deg').wer, 0));
test('one of each error', () => { const s = score('vi seiler ut nå', 'vi feiler ut i dag nå'); assert.equal(s.errors, 3); assert.equal(s.wer, 0.75); });
test('missing words', () => assert.deepEqual(score('one two three', 'one three').ops.map((o) => o.op), ['=', 'd', '=']));
test('empty output is all wrong', () => assert.equal(score('en to', '').wer, 1));
test('empty reference has no score', () => assert.equal(score('', 'hei').wer, null));
test('Norwegian letters and noise tags', () => assert.equal(score('Blåbærsyltetøy', '[Musikk] blåbærsyltetøy.').wer, 0));
test('decomposed letters match', () => assert.equal(score('p\u00e5', 'pa\u030a').wer, 0));
