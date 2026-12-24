import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planLoadDecision, choosePlan } from './mova-glass-card.js';

// ---------- planLoadDecision: when to (re)fetch a plan ----------

test('no active id, nothing loaded -> load the selected map once', () => {
  assert.deepEqual(planLoadDecision({ mapId: null }, null), { load: true, mapId: null });
});

test('no active id, already loaded -> no refetch', () => {
  assert.deepEqual(planLoadDecision({ mapId: undefined }, { mapId: '7' }), { load: false, mapId: null });
});

test('active id known, nothing loaded -> load it', () => {
  assert.deepEqual(planLoadDecision({ mapId: 7 }, null), { load: true, mapId: '7' });
});

test('same map, no updated_at change -> no refetch', () => {
  assert.deepEqual(planLoadDecision({ mapId: 7, updatedAt: 100 }, { mapId: '7', updatedAt: 100 }), { load: false, mapId: '7' });
});

test('active floor changed -> refetch the new map', () => {
  assert.deepEqual(planLoadDecision({ mapId: 9 }, { mapId: '7' }), { load: true, mapId: '9' });
});

test('same map, geometry edited (updated_at advanced) -> refetch', () => {
  assert.deepEqual(planLoadDecision({ mapId: 7, updatedAt: 200 }, { mapId: '7', updatedAt: 100 }), { load: true, mapId: '7' });
});

test('id compared as string (number 7 vs "7")', () => {
  assert.deepEqual(planLoadDecision({ mapId: 7 }, { mapId: 7 }), { load: false, mapId: '7' });
});

test('updated_at absent on attrs -> never triggers on its own', () => {
  assert.deepEqual(planLoadDecision({ mapId: 7 }, { mapId: '7', updatedAt: 100 }), { load: false, mapId: '7' });
});

// ---------- choosePlan: the fallback chain ----------

const A = { map_id: 1, rooms: [{ id: 1 }] };
const B = { map_id: 2, rooms: [{ id: 2 }] };
const S = { map_id: 9, rooms: [{ id: 9 }] }; // static config plan

test('cache hit for the active map wins', () => {
  assert.equal(choosePlan({ 1: A, 2: B }, 1, B, S), A);
});

test('active id as number keys into string-keyed cache', () => {
  assert.equal(choosePlan({ 2: B }, 2, null, S), B);
});

test('no cache for active map -> last good fetch', () => {
  assert.equal(choosePlan({ 1: A }, 2, B, S), B);
});

test('no cache, no last good -> static plan', () => {
  assert.equal(choosePlan({}, 5, null, S), S);
});

test('nothing anywhere -> null', () => {
  assert.equal(choosePlan({}, null, null, undefined), null);
});

test('no active id but a last good plan exists -> last good', () => {
  assert.equal(choosePlan({ 1: A }, null, A, S), A);
});

test('planLoadDecision: loaded id of different type/format than active does not refetch', () => {
  // _loaded is keyed by the active id (stringified), so a numeric 309 active vs "309" loaded must not loop
  assert.deepEqual(planLoadDecision({ mapId: '309' }, { mapId: 309 }), { load: false, mapId: '309' });
  assert.deepEqual(planLoadDecision({ mapId: 309, updatedAt: 5 }, { mapId: '309', updatedAt: '5' }), { load: false, mapId: '309' });
});
