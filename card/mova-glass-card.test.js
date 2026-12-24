import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planLoadDecision, choosePlan, resolveMapConfig, viewedMapId, isViewingActive, followSel, floorChips, resolveActive, mapsRetryDecision } from './mova-glass-card.js';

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

// ---------- floor chip + per-map config ----------

const maps2 = [{ map_id: 1, name: 'Ground', selected: true }, { map_id: 2, name: 'Upstairs', selected: false }];

test('single map -> no chip; missing/invalid list -> no chip', () => {
  assert.equal(floorChips([{ map_id: 1, selected: true }], 1, 1), null);
  assert.equal(floorChips([], null, null), null);
  assert.equal(floorChips(undefined, 1, 1), null);
});

test('two maps -> chips with active + viewed flags', () => {
  assert.deepEqual(floorChips(maps2, 1, '1'), [
    { id: '1', name: 'Ground', active: true, viewed: true },
    { id: '2', name: 'Upstairs', active: false, viewed: false }]);
});

test('select non-active -> that map is viewed, active highlight kept, not live', () => {
  assert.equal(viewedMapId(1, '2'), '2');
  assert.equal(isViewingActive(1, '2'), false); // robot marker + live data hidden
  assert.deepEqual(floorChips(maps2, 1, viewedMapId(1, '2')).map((c) => [c.active, c.viewed]), [[true, false], [false, true]]);
});

test('no selection / selecting the active map -> follows active, live', () => {
  assert.equal(viewedMapId(1, null), '1');
  assert.equal(isViewingActive(1, null), true);
  assert.equal(isViewingActive(1, '1'), true);
  assert.equal(viewedMapId(null, null), null);
});

test('chip name falls back to Floor n; active falls back to selected flag', () => {
  const c = floorChips([{ map_id: 5 }, { map_id: 6, selected: true }], null, null);
  assert.deepEqual(c.map((x) => [x.name, x.active, x.viewed]), [['Floor 1', false, false], ['Floor 2', true, true]]);
});

test('active map changes under a manual choice -> selection dropped (follow robot)', () => {
  assert.equal(followSel(1, 2, '1'), null);
  assert.equal(followSel(1, 1, '2'), '2');   // unchanged active keeps the choice
  assert.equal(followSel(null, 1, '2'), '2'); // first sighting of the active id is not a change
  assert.equal(followSel(1, 2, null), null);
});

const per = {
  room_names: { 1: 'Flat' }, fixtures: [{ kind: 'shower' }], hide_furniture: [9],
  maps: { 2: { room_names: { 1: 'Bedroom' }, label_points: { 1: [5, 5] }, hide_furniture: [] } },
};

test('per-map config picks that map\'s overrides', () => {
  const m2 = resolveMapConfig(per, 2);
  assert.deepEqual(m2.room_names, { 1: 'Bedroom' });
  assert.deepEqual(m2.label_points, { 1: [5, 5] });
  assert.deepEqual(m2.hide_furniture, []); // explicit empty opts out of the flat default
  assert.deepEqual(m2.fixtures, [{ kind: 'shower' }]); // unspecified key falls back to flat
});

test('map without an entry gets the flat default', () => {
  const m1 = resolveMapConfig(per, 1);
  assert.deepEqual(m1.room_names, { 1: 'Flat' });
  assert.deepEqual(m1.hide_furniture, [9]);
});

test('old flat config still works; no config -> empty defaults', () => {
  const flat = { room_names: { 7: 'Kitchen' }, label_points: { 9: [1, 2] }, hide_furniture: [3], fixtures: [] };
  assert.deepEqual(resolveMapConfig(flat, 123), { ...flat });
  assert.deepEqual(resolveMapConfig({}, null), { room_names: {}, label_points: {}, fixtures: [], hide_furniture: [] });
  assert.deepEqual(resolveMapConfig(undefined, 1).room_names, {});
});

test('resolveActive: camera id wins, else the selected flag, else null', () => {
  const maps = [{ map_id: 1 }, { map_id: 2, selected: true }];
  assert.equal(resolveActive(maps, 1), '1');
  assert.equal(resolveActive(maps, null), '2');
  assert.equal(resolveActive([{ map_id: 1 }], null), null);
  assert.equal(resolveActive(undefined, null), null);
});

test('mapsRetryDecision caps retries', () => {
  assert.equal(mapsRetryDecision(0), true);
  assert.equal(mapsRetryDecision(2), true);
  assert.equal(mapsRetryDecision(3), false);
});
