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
    assert.deepEqual(s.buildBody(kind)[key], [[9,9,9,9],[2,2,3,3]]);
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
