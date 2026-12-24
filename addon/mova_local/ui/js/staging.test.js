// staging.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStaging } from './staging.js';

const baseline = { map_id: 7, no_go: [{ id: 'a', box: [0,0,10,10] }] };

test('add then buildBody gives full list (existing + new)', () => {
  const s = createStaging(baseline);
  s.add({ id: '1', kind: 'no_go', payload: { box: [20,20,30,30] }, label: 'No-go' });
  const body = s.buildBody('no_go');
  assert.equal(body.map_id, 7);
  assert.equal(body.no_go.length, 2);
});
test('undo pops the newest staged edit', () => {
  const s = createStaging(baseline);
  s.add({ id: '1', kind: 'no_go', payload: {}, label: 'x' });
  s.add({ id: '2', kind: 'walls', payload: {}, label: 'y' });
  s.undo();
  assert.deepEqual(s.items().map(e => e.id), ['1']);
});
test('remove by id', () => {
  const s = createStaging(baseline);
  s.add({ id: '1', kind: 'no_go', payload: {}, label: 'x' });
  s.remove('1');
  assert.equal(s.items().length, 0);
});
test('buildBody maps list items to int arrays (raw kept, box for new)', () => {
  const baseline = { map_id: 7, no_go: [{ box: [0,0,10,10], raw: [1,2,3,4] }] };
  const s = createStaging(baseline);
  s.add({ id: '1', kind: 'no_go', payload: { item: { box: [20,20,30,30] } }, label: 'No-go' });
  assert.deepEqual(s.buildBody('no_go').no_go, [[1,2,3,4],[20,20,30,30]]);
});
for (const [kind, key] of [['no_go','no_go'],['no_mop','no_mop'],['walls','walls'],['passable','passable'],['impassable','impassable'],['ramps','ramps'],['curtains','lines'],['low_lying','areas']]) {
  test(`list kind ${kind} -> body key ${key}, int arrays`, () => {
    const s = createStaging({ map_id: 7, lists: { [kind]: [{ box: [0,0,1,1], raw: [9,9,9,9] }] } });
    s.add({ id: '1', kind, payload: { item: { box: [2,2,3,3] } }, label: 'x' });
    // low_lying expands a new box to an 8-int quad; other kinds keep the 4-int box
    const expectedNew = kind === 'low_lying' ? [2,2,3,2,3,3,2,3] : [2,2,3,3];
    assert.deepEqual(s.buildBody(kind)[key], [[9,9,9,9], expectedNew]);
  });
}
test('baseline nested under lists (ramps) is kept', () => {
  const s = createStaging({ map_id: 7, lists: { ramps: [{ box: [0,0,1,1], raw: [9,9,9,9] }] } });
  s.add({ id: '1', kind: 'ramps', payload: { item: { box: [5,5,6,6] } }, label: 'r' });
  assert.deepEqual(s.buildBody('ramps').ramps, [[9,9,9,9],[5,5,6,6]]);
});
test('null lists does not throw', () => {
  const s = createStaging({ map_id: 7, lists: null });
  assert.deepEqual(s.buildBody('ramps').ramps, []);
});
test('single-shot: last staged edit wins', () => {
  const s = createStaging({ map_id: 7 });
  s.add({ id: '1', kind: 'room_rename', payload: { room_id: 1, name: 'A' }, label: 'a' });
  s.add({ id: '2', kind: 'room_rename', payload: { room_id: 1, name: 'B' }, label: 'b' });
  assert.deepEqual(s.buildBody('room_rename'), { map_id: 7, room_id: 1, name: 'B' });
});
test('carpet add + remove', () => {
  const s = createStaging({ map_id: 7 });
  const item = { shape: 'rect', coords: [0,0,5,5], type: 5 };
  s.add({ id: '1', kind: 'carpet', payload: { op: 'add', item }, label: 'c' });
  s.add({ id: '2', kind: 'carpet', payload: { op: 'remove', id: 3 }, label: 'c' });
  assert.deepEqual(s.buildBody('carpet'), { map_id: 7, add: [item], remove: [3] });
});
test('carpet edit with undefined payload does not throw', () => {
  const s = createStaging({ map_id: 7 });
  s.add({ id: '1', kind: 'carpet', label: 'c' });
  assert.deepEqual(s.buildBody('carpet'), { map_id: 7, add: [], remove: [] });
});
test('item without raw or box throws', () => {
  const s = createStaging({ map_id: 7 });
  s.add({ id: '1', kind: 'no_go', payload: { item: { foo: 1 } }, label: 'x' });
  assert.throws(() => s.buildBody('no_go'), /no raw or box/);
});

test('buildEdits does not collapse per-room single-shot edits', () => {
  const s = createStaging({ map_id: 7 });
  s.add({ id: '1', kind: 'room_rename', payload: { room: 1, name: 'A' }, label: 'x' });
  s.add({ id: '2', kind: 'room_rename', payload: { room: 2, name: 'B' }, label: 'y' });
  const edits = s.buildEdits();
  assert.equal(edits.length, 2);
  assert.deepEqual(edits.map((e) => e.body.room), [1, 2]);
  assert.ok(edits.every((e) => e.body.map_id === 7));
});

test('buildEdits: room_order has no map_id; list kinds merge', () => {
  const s = createStaging({ map_id: 7, lists: { no_go: [] } });
  s.add({ id: '1', kind: 'room_order', payload: { order: [2, 1] }, label: 'o' });
  s.add({ id: '2', kind: 'no_go', payload: { item: { box: [0, 0, 1, 1] } }, label: 'z' });
  s.add({ id: '3', kind: 'no_go', payload: { item: { box: [2, 2, 3, 3] } }, label: 'z2' });
  const edits = s.buildEdits();
  const order = edits.find((e) => e.kind === 'room_order');
  const nogo = edits.find((e) => e.kind === 'no_go');
  assert.deepEqual(order.body, { order: [2, 1] });
  assert.equal('map_id' in order.body, false);
  assert.equal(nogo.body.no_go.length, 2);
});

test('removeBaseline excludes an existing item from the full-list body', () => {
  const s = createStaging({ map_id: 7, lists: { no_go: [
    { box: [0, 0, 1, 1], raw: [1, 1, 1, 1] },
    { box: [2, 2, 3, 3], raw: [2, 2, 2, 2] },
  ] } });
  s.removeBaseline('no_go', 0);
  assert.deepEqual(s.buildBody('no_go').no_go, [[2, 2, 2, 2]]);
});

test('buildEdits emits a list kind that only has a removal', () => {
  const s = createStaging({ map_id: 7, lists: { no_go: [{ box: [0, 0, 1, 1], raw: [1, 1, 1, 1] }] } });
  s.removeBaseline('no_go', 0);
  const edits = s.buildEdits();
  assert.equal(edits.length, 1);
  assert.equal(edits[0].kind, 'no_go');
  assert.deepEqual(edits[0].body.no_go, []);
});

test('items() lists removals and remove(rm:...) restores', () => {
  const s = createStaging({ map_id: 7, lists: { no_go: [{ box: [0, 0, 1, 1], raw: [1, 1, 1, 1] }] } });
  s.removeBaseline('no_go', 0);
  assert.equal(s.items().filter((e) => e.removal).length, 1);
  s.remove('rm:no_go:0');
  assert.equal(s.isBaselineRemoved('no_go', 0), false);
  assert.deepEqual(s.buildBody('no_go').no_go, [[1, 1, 1, 1]]);
});

test('furniture body: add/move/remove with read rows', () => {
  const s = createStaging({ map_id: 7, furniture: [{ id: 0, raw: [0, 1] }, { id: 1, raw: [1, 2] }] });
  s.add({ id: 'a', kind: 'furniture', payload: { op: 'add', item: { type: 3, x: 10, y: 20 } }, label: 'M' });
  s.add({ id: 'm', kind: 'furniture', payload: { op: 'move', item: { id: 1, x: 5, y: 6 } }, label: 'M' });
  s.add({ id: 'r', kind: 'furniture', payload: { op: 'remove', id: 0 }, label: 'M' });
  assert.deepEqual(s.buildBody('furniture'), { map_id: 7, add: [{ type: 3, x: 10, y: 20 }],
    move: [{ id: 1, x: 5, y: 6 }], remove: [0], read: [[0, 1], [1, 2]] });
  assert.equal(s.buildEdits().length, 1);
});
test('furniture add only sends no read', () => {
  const s = createStaging({ map_id: 7, furniture: [{ id: 0, raw: [0, 1] }] });
  s.add({ id: 'a', kind: 'furniture', payload: { op: 'add', item: { type: 3, x: 1, y: 2 } }, label: 'M' });
  assert.equal('read' in s.buildBody('furniture'), false);
});
test('carpet body ignores payload.box', () => {
  const s = createStaging({ map_id: 7 });
  const item = { shape: 'rect', coords: [0, 0, 5, 5], type: 6, tassels: [0, 0, 0, 0], tassel_length: 0 };
  s.add({ id: 'c', kind: 'carpet', payload: { op: 'add', item, box: [0, 0, 5, 5] }, label: 'T' });
  s.add({ id: 'd', kind: 'carpet', payload: { op: 'remove', id: 3 }, label: 'T' });
  assert.deepEqual(s.buildBody('carpet'), { map_id: 7, add: [item], remove: [3] });
});
