// Routes copied from docs/superpowers/reference/mova-endpoints.md
export class ApiError extends Error {
  constructor(status, message) { super(message); this.name = 'ApiError'; this.status = status; }
}

export const ROUTE = {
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

export function createApi(fetchImpl, base = '') {
  async function call(method, path, body) {
    const res = await fetchImpl(base + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) throw new ApiError(res.status, (data && (data.error || data.message)) || res.statusText);
    return data;
  }
  const getMap = () => call('GET', 'api/map');
  const getRooms = () => call('GET', 'api/rooms');
  const getVault = () => call('GET', 'api/mapvault');
  const getMultiFloor = () => call('GET', 'api/mapedit/multi_floor');
  const requestMap = () => call('POST', 'api/map/request', {});
  const undo = () => call('POST', 'api/mapedit/undo', {});
  async function send(edit) {
    const path = ROUTE[edit.kind];
    if (!path) throw new ApiError(0, 'unknown edit kind ' + edit.kind);
    return call('POST', path, edit.body);
  }
  return { getMap, getRooms, getVault, getMultiFloor, requestMap, undo, send };
}
