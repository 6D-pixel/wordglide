import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, segmentText, sanitizeSettings, durationFor, sweepSpan, blendedSlope, sweepEase, travelDuration, scrollDuration, scrollEase, isWebStore, nextRating, plainError, webStoreMessage } from '../src/core.ts';

test('segments whitespace, punctuation, unicode and non-breaking spaces', () => {
  const tokens = segmentText('Hello, world! Café\u00a0reader.');
  assert.deepEqual(tokens.map(t => t.text), ['Hello', 'world', 'Café', 'reader']);
  assert.equal(tokens[0].punctuation, ',');
  assert.equal(tokens[1].punctuation, '!');
  assert.equal(tokens[2].start, 14);
});
test('word offsets preserve source text and contractions', () => {
  const text = "Don't reformat version 1.5 or v2.0.";
  for (const token of segmentText(text)) assert.equal(text.slice(token.start, token.end), token.text);
  assert.equal(segmentText(text)[0].text, "Don't");
});
test('clamps settings and rejects nonfinite values', () => {
  assert.equal(sanitizeSettings({ wpm: 0 }).wpm, 60);
  assert.equal(sanitizeSettings({ wpm: 2000 }).wpm, 1000);
  assert.equal(sanitizeSettings({ wpm: NaN }).wpm, 250);
  assert.equal(sanitizeSettings({ mode: 'bogus' as any }).mode, 'cursor');
});
test('punctuation pauses use the strongest weight without stacking', () => {
  const [hello] = segmentText('Hello,');
  assert.equal(durationFor(hello, false, defaults), 300);
  assert.equal(durationFor(hello, true, defaults), 432);
  assert.equal(durationFor(hello, true, { ...defaults, natural: false }), 240);
  assert.equal(durationFor(segmentText('Dr.')[0], false, defaults), 240);
  assert.equal(durationFor(segmentText('End!')[0], false, defaults), 360);
});
test('travel always fits word budget at supported speed boundaries', () => {
  for (const wpm of [60, 250, 750, 1000]) {
    const duration = 60000 / wpm;
    for (const line of [true, false]) assert.ok(travelDuration(duration, line) < duration);
  }
});
test('older preferences acquire cursor defaults without losing pace', () => {
  const result = sanitizeSettings({ wpm: 340, mode: 'outline', natural: false });
  assert.equal(result.wpm, 340); assert.equal(result.mode, 'outline');
  assert.equal(result.cursorShape, 'hand'); assert.equal(result.cursorSize, 24); assert.equal(result.thickness, 2);
  assert.equal(sanitizeSettings({ cursorSize: 999, thickness: -5 }).cursorSize, 40);
  assert.equal(sanitizeSettings({ thickness: -5 }).thickness, 1);
  assert.equal(sanitizeSettings({ cursorSize: NaN, thickness: Infinity }).cursorSize, 24);
});
test('same-line easing has room to settle, while line returns are immediate', () => {
  assert.equal(travelDuration(500, false), 130);
  assert.equal(travelDuration(240, false), 72);
  assert.equal(travelDuration(240, true), 0);
});
test('group size and palette are bounded and migrate safely', () => {
  assert.equal(sanitizeSettings().groupSize, 1);
  assert.equal(sanitizeSettings({ groupSize: 99 }).groupSize, 4);
  assert.equal(sanitizeSettings({ groupSize: NaN }).groupSize, 1);
  assert.equal(sanitizeSettings({ groupSize: -3 }).groupSize, 1);
  assert.equal(sanitizeSettings({ color: 'blue' }).color, 'blue');
  assert.equal(sanitizeSettings({ color: 'invalid' as any }).color, 'auto');
  assert.equal(sanitizeSettings().color, 'auto');
  assert.equal(sanitizeSettings({ color: 'green' }).color, 'green');
  assert.equal(sanitizeSettings({ showControls: false }).showControls, false);
});
test('dot sizes use 1–30 pixels while hand and arrow retain 12–40', () => {
  assert.equal(sanitizeSettings({ cursorShape: 'dot', cursorSize: 0 }).cursorSize, 1);
  assert.equal(sanitizeSettings({ cursorShape: 'dot', cursorSize: 99 }).cursorSize, 30);
  assert.equal(sanitizeSettings({ cursorShape: 'hand', cursorSize: 1 }).cursorSize, 12);
  assert.equal(sanitizeSettings({ cursorShape: 'arrow', cursorSize: 99 }).cursorSize, 40);
});
test('scroll easing starts and stops gently and scales with distance', () => {
  assert.equal(scrollEase(0), 0); assert.equal(scrollEase(1), 1);
  assert.ok(scrollEase(.01) < .001); assert.ok(1 - scrollEase(.99) < .001);
  assert.ok(scrollDuration(600) > scrollDuration(100));
  assert.equal(scrollDuration(10000), 1800);
});
test('sentence pauses skip dotted abbreviations and initials but not numbers or ellipses', () => {
  const at = (text: string, word: string) => durationFor(segmentText(text).find(t => t.text === word)!, false, defaults);
  assert.equal(at('e.g. this', 'e.g'), 240);
  assert.equal(at('the U.S. Army', 'U.S'), 240);
  assert.equal(at('J. Smith', 'J'), 240);
  assert.equal(at('It was 2020. Then', '2020'), 360);
  assert.equal(at('So did I. Then', 'I'), 360);
  assert.equal(at('And then… Later', 'then'), 360);
  assert.equal(at('version 1.5 or', '1.5'), 240);
});
test('cursor time follows each word\'s span, and sweep speeds blend without overshoot', () => {
  assert.equal(sweepSpan('a'), 2); assert.equal(sweepSpan('Café'), 5);
  assert.equal(durationFor(segmentText('Hello,')[0], false, defaults, 2), 600);
  assert.equal(durationFor(segmentText('Hello')[0], false, { ...defaults, natural: false }, .5), 120);
  assert.equal(blendedSlope(100, 200, 100, 300), 100);
  assert.equal(blendedSlope(50, 200, 400, 200), 100);
  assert.equal(blendedSlope(0, 200, 400, 200), 0);
  assert.equal(sweepEase(.3, 1, 1), .3);
  const e = 1e-6;
  for (const into of [0, .5, 1, 1.5, 2]) for (const out of [0, .5, 1, 1.5, 2]) {
    assert.equal(sweepEase(0, into, out), 0); assert.equal(sweepEase(1, into, out), 1);
    for (let t = 0; t < 1; t += .01) assert.ok(sweepEase(t + .01, into, out) >= sweepEase(t, into, out));
    assert.ok(Math.abs(sweepEase(e, into, out) / e - into) < 1e-4);
    assert.ok(Math.abs((1 - sweepEase(1 - e, into, out)) / e - out) < 1e-4);
  }
});

test('the Chrome Web Store gets a plain-words message, other errors pass through', () => {
  assert.equal(isWebStore('https://chromewebstore.google.com/detail/wordglide/abc'), true);
  assert.equal(isWebStore('https://chrome.google.com/webstore/detail/abc'), true);
  assert.equal(isWebStore('https://chrome.google.com/search'), false);
  assert.equal(isWebStore('https://example.com/webstore'), false);
  assert.equal(isWebStore('not a url'), false);
  assert.equal(plainError('The extensions gallery cannot be scripted.'), webStoreMessage);
  assert.equal(plainError('Something else went wrong'), 'Something else went wrong');
  assert.doesNotMatch(webStoreMessage, /gallery|scripted/);
});

test('highlight color and dark page fall back to defaults for older or invalid preferences', () => {
  assert.deepEqual([sanitizeSettings({}).highlightColor, sanitizeSettings({}).darkPage], ['yellow', false]);
  assert.equal(sanitizeSettings({ highlightColor: 'toString' as never }).highlightColor, 'yellow');
  assert.deepEqual([sanitizeSettings({ highlightColor: 'pink', darkPage: true }).highlightColor, sanitizeSettings({ darkPage: true }).darkPage], ['pink', true]);
});

test('a rating is asked for on the third use, put off by ten, and never after it is done', () => {
  assert.deepEqual([nextRating().due, nextRating({ uses: 1 }).due, nextRating({ uses: 2 }).due], [false, false, true]);
  assert.equal(nextRating({ uses: 5, asked: 1, askAt: 13 }).due, false);
  assert.equal(nextRating({ uses: 12, asked: 1, askAt: 13 }).due, true);
  assert.equal(nextRating({ uses: 99, asked: 3, askAt: 33 }).due, false);
  assert.equal(nextRating({ uses: 99, done: true }).due, false);
});
