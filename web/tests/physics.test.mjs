import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxUnder, lensMap, spring } from '../src/scripts/physics.ts';

test('a stiff spring settles on its goal even at 20 frames a second', () => {
  let s = { x: 0, v: 0 };
  for (let i = 0; i < 40; i++) s = spring(s, 500, 2200, 94, 0.05);
  assert.ok(Math.abs(s.x - 500) < 0.5, `ended at ${s.x}`);
});

test('spring does not change the state it is given', () => {
  const s = Object.freeze({ x: 1, v: 2 });
  assert.notEqual(spring(s, 10, 400, 30, 0.016), s);
});

test('a wrapped link locks to the line under the pointer', () => {
  const lines = [{ left: 200, top: 0, right: 300, bottom: 20 }, { left: 0, top: 20, right: 80, bottom: 40 }];
  assert.equal(boxUnder(lines, 40, 30), lines[1]);
  assert.equal(boxUnder(lines, 900, 900), lines[0]);
  assert.equal(boxUnder([], 1, 1), undefined);
});

test('the lens map is an image the page is allowed to load, and never has a negative size', () => {
  const url = lensMap(10, 10, 999, 13);
  assert.ok(url.startsWith('data:image/svg+xml,'));
  assert.doesNotMatch(decodeURIComponent(url), /(width|height|rx)="-/);
});
