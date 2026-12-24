import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CG_LABEL, CGM_LABEL, cleangeniusView, planLoadDecision, choosePlan, resolveMapConfig, viewedMapId, isViewingActive, followSel, floorChips, resolveActive, mapsRetryDecision, segmentPath, mergePath, decimate } from './mova-glass-card.js';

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

// ---------- segmentPath: points -> pen-up-separated polylines ----------

test('uppercase kind starts a new polyline (pen up); plain points continue (pen down)', () => {
  const segs = segmentPath([[0, 0, 'S'], [1, 1], [2, 2], [10, 10, 'S'], [11, 11]]);
  assert.equal(segs.length, 2);
  assert.deepEqual(segs[0].pts, [[0, 0], [1, 1], [2, 2]]);
  assert.deepEqual(segs[1].pts, [[10, 10], [11, 11]]);
});

test('lowercase kind on a chunk start continues the current stroke (pen down)', () => {
  const segs = segmentPath([[0, 0, 'S'], [1, 1], [2, 2, 's'], [3, 3]]);
  assert.equal(segs.length, 1);
  assert.deepEqual(segs[0].pts, [[0, 0], [1, 1], [2, 2], [3, 3]]);
});

test('kind tags the piece: S/W = sweep, M = mop; a 4th pass element is ignored', () => {
  const segs = segmentPath([[0, 0, 'S', 1], [1, 1], [2, 2, 'M', 2], [3, 3], [4, 4, 'W']]);
  assert.deepEqual(segs.map((s) => s.kind), ['S', 'M', 'W']);
  assert.deepEqual(segs[1].pts, [[2, 2], [3, 3]]);
});

test('k scales coordinates to mm', () => {
  const segs = segmentPath([[1, 2, 'S'], [3, 4]], 10);
  assert.deepEqual(segs[0].pts, [[10, 20], [30, 40]]);
});

test('a first point with no kind still opens a (sweep) stroke', () => {
  const segs = segmentPath([[0, 0], [1, 1]]);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].kind, 'S');
  assert.deepEqual(segs[0].pts, [[0, 0], [1, 1]]);
});

test('segmentPath tolerates junk: non-array / short / non-finite points dropped', () => {
  assert.deepEqual(segmentPath(null), []);
  assert.deepEqual(segmentPath(undefined), []);
  assert.deepEqual(segmentPath('nope'), []);
  const segs = segmentPath([[0, 0, 'S'], null, [1], [NaN, 2], ['x', 'y'], [2, 2]]);
  assert.deepEqual(segs[0].pts, [[0, 0], [2, 2]]);
});

// ---------- mergePath: cursor + append + reset ----------

test('first chunk: points taken, cursor since = from + n', () => {
  const s = mergePath({ id: null, points: [], since: 0 }, { id: 'a', from: 0, n: 2, k: 1, points: [[0, 0], [1, 1]] });
  assert.equal(s.id, 'a');
  assert.deepEqual(s.points, [[0, 0], [1, 1]]);
  assert.equal(s.since, 2);
});

test('same id: next chunk appends, since = absolute n', () => {
  const s0 = mergePath({ id: null, points: [], since: 0 }, { id: 'a', from: 0, n: 2, points: [[0, 0], [1, 1]] });
  const s1 = mergePath(s0, { id: 'a', from: 2, n: 4, points: [[2, 2], [3, 3]] });
  assert.deepEqual(s1.points, [[0, 0], [1, 1], [2, 2], [3, 3]]);
  assert.equal(s1.since, 4);
});

test('same id but from != cursor (server fell back to base): replace, do not append', () => {
  const s = mergePath({ id: 'a', points: [[0, 0], [1, 1], [2, 2]], since: 3 }, { id: 'a', from: 0, n: 4, points: [[0, 0], [1, 1], [2, 2], [3, 3]] });
  assert.deepEqual(s.points, [[0, 0], [1, 1], [2, 2], [3, 3]]);
  assert.equal(s.since, 4);
});

test('id change means a new clean: replace, do not append', () => {
  const s0 = mergePath({ id: 'a', points: [[0, 0]], since: 1 }, { id: 'a', from: 1, n: 1, points: [[1, 1]] });
  const s1 = mergePath(s0, { id: 'b', from: 0, n: 1, points: [[9, 9]] });
  assert.equal(s1.id, 'b');
  assert.deepEqual(s1.points, [[9, 9]]);
  assert.equal(s1.since, 1);
});

test('obstacles are the latest full list, not accumulated', () => {
  const s0 = mergePath({ id: 'a', points: [], since: 0 }, { id: 'a', from: 0, n: 1, points: [[0, 0]], obstacles: [[1, 1, 0]] });
  const s1 = mergePath(s0, { id: 'a', from: 1, n: 2, points: [[1, 1]], obstacles: [[1, 1, 0], [2, 2, 1]] });
  assert.deepEqual(s1.obstacles, [[1, 1, 0], [2, 2, 1]]);
  // a chunk without obstacles keeps the last known list
  const s2 = mergePath(s1, { id: 'a', from: 2, n: 3, points: [[2, 2]] });
  assert.deepEqual(s2.obstacles, [[1, 1, 0], [2, 2, 1]]);
});

test('k carried from the first chunk and kept when a later chunk omits it', () => {
  const s0 = mergePath({ id: null, points: [], since: 0 }, { id: 'a', from: 0, n: 1, k: 10, points: [[0, 0]] });
  assert.equal(s0.k, 10);
  const s1 = mergePath(s0, { id: 'a', from: 1, n: 2, points: [[1, 1]] });
  assert.equal(s1.k, 10);
});

test('stored points capped at cap, keeping the newest', () => {
  const s = mergePath({ id: 'a', points: [[0, 0], [1, 1], [2, 2]], since: 3 }, { id: 'a', from: 3, n: 5, points: [[3, 3], [4, 4]] }, 3);
  assert.deepEqual(s.points, [[2, 2], [3, 3], [4, 4]]);
  assert.equal(s.since, 5); // cursor is the server index, independent of local trimming
});

test('mergePath tolerates missing/garbage input', () => {
  const s = mergePath(null, null);
  assert.deepEqual(s.points, []);
  assert.deepEqual(s.obstacles, []);
  assert.equal(s.since, 0);
});

// ---------- decimate ----------

test('decimate: under the budget returns as-is', () => {
  const p = [[0, 0], [1, 1], [2, 2]];
  assert.equal(decimate(p, 5), p);
});

test('decimate: over the budget strides, keeping first and last', () => {
  const p = [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]];
  const d = decimate(p, 3);
  assert.equal(d.length, 3);
  assert.deepEqual(d[0], [0, 0]);
  assert.deepEqual(d[d.length - 1], [4, 4]);
});

test('decimate: junk input -> empty / unchanged', () => {
  assert.deepEqual(decimate(null, 3), []);
  const p = [[0, 0], [1, 1]];
  assert.equal(decimate(p, 1), p); // max < 2 is a no-op
});

// ---------- CleanGenius view-model ----------
const ES = (state, options) => ({ state, attributes: options ? { options } : {} });
const CGO = ['off', 'routine_cleaning', 'deep_cleaning'], CGMO = ['vacuum_and_mop', 'mop_after_vacuum'];

test('cleangenius labels', () => {
  assert.deepEqual(CGO.map((o) => CG_LABEL[o]), ['Off', 'Routine', 'Deep']);
  assert.deepEqual(CGMO.map((o) => CGM_LABEL[o]), ['Vac & Mop', 'Mop after Vac']);
});

test('cleangenius off -> sub-mode hidden', () => {
  const v = cleangeniusView(ES('off', CGO), ES('vacuum_and_mop', CGMO));
  assert.equal(v.show, true); assert.equal(v.cur, 'off'); assert.equal(v.showMode, false); assert.deepEqual(v.modeOpts, []);
});

test('cleangenius routine/deep -> sub-mode shown with current option', () => {
  for (const st of ['routine_cleaning', 'deep_cleaning']) {
    const v = cleangeniusView(ES(st, CGO), ES('mop_after_vacuum', CGMO));
    assert.equal(v.showMode, true); assert.equal(v.cur, st); assert.equal(v.modeCur, 'mop_after_vacuum'); assert.deepEqual(v.modeOpts, CGMO);
  }
});

test('cleangenius entity absent/unavailable -> whole control hidden, no throw', () => {
  for (const cg of [null, undefined, ES('unavailable'), ES('unknown')]) {
    const v = cleangeniusView(cg, ES('vacuum_and_mop', CGMO));
    assert.equal(v.show, false); assert.equal(v.showMode, false); assert.deepEqual(v.opts, []);
  }
});

test('cleangenius_mode absent -> only sub-mode hidden', () => {
  for (const m of [null, undefined, ES('unavailable')]) {
    const v = cleangeniusView(ES('deep_cleaning', CGO), m);
    assert.equal(v.show, true); assert.equal(v.showMode, false);
  }
});

test('unknown options are filtered; missing options attribute falls back to all labels', () => {
  const v = cleangeniusView(ES('off', ['off', 'bogus']), null);
  assert.deepEqual(v.opts, ['off']);
  assert.deepEqual(cleangeniusView(ES('off'), null).opts, CGO);
});
