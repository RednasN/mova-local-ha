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
