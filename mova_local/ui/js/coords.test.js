// coords.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTransform } from './coords.js';

// backend formula: px.x = (vx-left)/grid*scale ; px.y = (top + height*grid - vy)/grid*scale
const map = { left: -2000, top: -2000, grid: 50, height: 80, scale: 4 };
const topEdge = -2000 + 80 * 50; // top + height*grid

test('mmToPx matches the backend calibration formula', () => {
  const t = makeTransform(map);
  // vx=left, vy=topEdge -> (0,0)
  assert.deepEqual(t.mmToPx({ x: -2000, y: topEdge }), { x: 0, y: 0 });
  // +grid mm in x -> +scale px
  assert.deepEqual(t.mmToPx({ x: -2000 + 50, y: topEdge }), { x: 4, y: 0 });
  // -grid mm in y -> +scale px (image flipped vertically)
  assert.deepEqual(t.mmToPx({ x: -2000, y: topEdge - 50 }), { x: 0, y: 4 });
});

test('pxToMm is the inverse of mmToPx', () => {
  const t = makeTransform(map);
  const mm = { x: 123, y: 456 };
  const back = t.pxToMm(t.mmToPx(mm));
  assert.ok(Math.abs(back.x - mm.x) < 1e-9 && Math.abs(back.y - mm.y) < 1e-9);
});

test('throws on a missing field', () => {
  assert.throws(() => makeTransform({ left: 0, top: 0, grid: 50, height: 80 })); // no scale
});
