// snap.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapWall } from './snap.js';

test('rounds to nearest 10 cm', () => {
  assert.equal(snapWall(1000, 143), 1100);   // 1143 -> 1100
  assert.equal(snapWall(1000, 160), 1200);   // 1160 -> 1200
});
test('clamps to +/- 5 m from origin', () => {
  assert.equal(snapWall(1000, 9000), 6000);  // +9m clamped to +5m
  assert.equal(snapWall(1000, -9000), -4000);// -9m clamped to -5m
});
