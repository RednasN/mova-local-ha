import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, ApiError, ROUTE } from './api.js';

function fakeFetch(routes) {
  return async (url, opts) => {
    const key = (opts?.method || 'GET') + ' ' + url;
    const r = routes[key];
    if (!r) throw new Error('unexpected ' + key);
    return { ok: r.status < 400, status: r.status, async json(){ return r.body; } };
  };
}

test('getMap returns parsed body', async () => {
  const api = createApi(fakeFetch({ 'GET api/map': { status: 200, body: { map_id: 7, live_frame_id: 3 } } }));
  const m = await api.getMap();
  assert.equal(m.map_id, 7);
});

test('getMap returns no-map body (#12) unchanged', async () => {
  const api = createApi(fakeFetch({ 'GET api/map': { status: 200, body: { map: false, reason: 'x' } } }));
  assert.equal((await api.getMap()).map, false);
});

test('send throws ApiError on 409', async () => {
  const api = createApi(fakeFetch({ 'POST api/mapedit/zones': { status: 409, body: { error: 'waiting' } } }));
  await assert.rejects(
    () => api.send({ kind: 'no_go', body: { map_id: 7, no_go: [] } }),
    (e) => e instanceof ApiError && e.status === 409 && e.message === 'waiting'
  );
});

test('send posts body to routed path', async () => {
  let seen;
  const api = createApi(async (url, opts) => { seen = { url, opts }; return { ok: true, status: 200, async json(){ return { ok: true }; } }; }, 'b/');
  await api.send({ kind: 'x_delete', body: { a: 1 } });
  assert.equal(seen.url, 'b/api/mapedit/x/delete');
  assert.equal(seen.opts.method, 'POST');
  assert.equal(seen.opts.body, '{"a":1}');
});

test('unknown kind throws ApiError(0)', async () => {
  const api = createApi(fakeFetch({}));
  await assert.rejects(async () => api.send({ kind: 'nope', body: {} }), (e) => e instanceof ApiError && e.status === 0);
});

test('requestMap and undo post to their routes', async () => {
  const api = createApi(fakeFetch({
    'POST api/map/request': { status: 200, body: { ok: true } },
    'POST api/mapedit/undo': { status: 200, body: { ok: true } },
  }));
  assert.equal((await api.requestMap()).ok, true);
  assert.equal((await api.undo()).ok, true);
});

test('ROUTE covers every Phase-1 kind', () => {
  const expected = {
    no_go: 'api/mapedit/zones', no_mop: 'api/mapedit/zones', walls: 'api/mapedit/zones',
    passable: 'api/mapedit/thresholds', impassable: 'api/mapedit/thresholds', ramps: 'api/mapedit/thresholds',
    curtains: 'api/mapedit/curtains', low_lying: 'api/mapedit/low_lying',
    carpet: 'api/mapedit/carpets', carpet_cleanset: 'api/mapedit/carpets/cleanset',
    furniture: 'api/mapedit/furniture',
    wall_move: 'api/mapedit/floor_plan/wall', wall_reset: 'api/mapedit/floor_plan/reset',
    room_rename: 'api/mapedit/room/rename', room_type: 'api/mapedit/room/type', room_hidden: 'api/mapedit/room/hidden',
    room_order: 'api/rooms/order', room_settings: 'api/rooms/settings', room_floor: 'api/rooms/floor',
    x_merge: 'api/mapedit/x/merge', x_split: 'api/mapedit/x/split', x_delete: 'api/mapedit/x/delete',
    x_temp: 'api/mapedit/x/temp', x_mapping: 'api/mapedit/x/mapping', x_restore: 'api/mapedit/x/restore',
    select: 'api/mapedit/select', map_rename: 'api/mapedit/map/rename', map_rotate: 'api/mapedit/map/rotate',
    backup: 'api/mapvault/backup', multi_floor: 'api/mapedit/x/multi_floor',
  };
  assert.deepEqual({ ...ROUTE }, expected);
});

test('getRooms GETs api/rooms', async () => {
  const api = createApi(fakeFetch({ 'GET api/rooms': { status: 200, body: { map: true, rooms: [{ id: 1, suction: 2 }] } } }));
  assert.equal((await api.getRooms()).rooms[0].suction, 2);
});

test('getVault and getMultiFloor GET their routes', async () => {
  const api = createApi(fakeFetch({
    'GET api/mapvault': { status: 200, body: { entries: [{ map_id: 1, name: 'x', kind: 'list' }] } },
    'GET api/mapedit/multi_floor': { status: 200, body: { on: true, maps: 2 } },
  }));
  assert.equal((await api.getVault()).entries[0].map_id, 1);
  assert.deepEqual(await api.getMultiFloor(), { on: true, maps: 2 });
});
