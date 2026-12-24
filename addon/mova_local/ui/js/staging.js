// staging.js
// LIST_KINDS are sent as full replacements of a named key; carpet is add/remove.
const LIST_KEY = {
  no_go: 'no_go', no_mop: 'no_mop', walls: 'walls',
  passable: 'passable', impassable: 'impassable', ramps: 'ramps',
  curtains: 'lines', low_lying: 'areas',
};

const itemOut = (it) => {
  if (it && it.raw != null) return it.raw;
  if (it && it.box != null) return it.box;
  throw new Error('staging: list item has no raw or box');
};

export function createStaging(baseline) {
  const edits = [];
  const add = (e) => { edits.push(e); };
  const remove = (id) => {
    const i = edits.findIndex((e) => e.id === id);
    if (i >= 0) edits.splice(i, 1);
  };
  const undo = () => { edits.pop(); };
  const items = () => edits.slice();

  function buildBody(kind) {
    const map_id = baseline.map_id;
    if (kind === 'carpet') {
      const add_ = edits.filter((e) => e.kind === 'carpet' && e.payload?.op === 'add').map((e) => e.payload?.item);
      const remove_ = edits.filter((e) => e.kind === 'carpet' && e.payload?.op === 'remove').map((e) => e.payload?.id);
      return { map_id, add: add_, remove: remove_ };
    }
    const key = LIST_KEY[kind];
    if (key) {
      // api/map nests lists under baseline.lists[<kind>]; the body key (e.g. lines/areas) may differ from the kind.
      const base = ((baseline.lists && baseline.lists[kind]) || baseline[kind] || baseline[key] || []).slice();
      const added = edits.filter((e) => e.kind === kind).map((e) => e.payload?.item ?? e.payload);
      return { map_id, [key]: base.concat(added).map(itemOut) };
    }
    // single-shot kinds (room_*, wall_move, x_*): body is the edit payload + map_id
    const e = [...edits].reverse().find((x) => x.kind === kind);
    return e ? { map_id, ...e.payload } : { map_id };
  }

  // Build the list of {kind, body} requests to apply, with correct per-route semantics so
  // multiple per-room edits are NOT collapsed by kind:
  //  - list kinds + carpet -> one full-list body (with map_id)
  //  - room_order -> one {order} (api/rooms/order, no map_id)
  //  - room_settings / room_floor -> one per edit, no map_id (api/rooms/*)
  //  - other single-shot (room_rename/type/hidden, wall_move, x_*) -> one per edit, with map_id
  function buildEdits() {
    const out = [];
    const mergedDone = new Set();
    for (const e of edits) {
      const k = e.kind;
      if (LIST_KEY[k] || k === 'carpet') {
        if (!mergedDone.has(k)) { mergedDone.add(k); out.push({ kind: k, body: buildBody(k) }); }
      } else if (k === 'room_order') {
        if (!mergedDone.has(k)) {
          mergedDone.add(k);
          const last = [...edits].reverse().find((x) => x.kind === 'room_order');
          out.push({ kind: k, body: { ...last.payload } });
        }
      } else if (k === 'room_settings' || k === 'room_floor') {
        out.push({ kind: k, body: { ...e.payload } });
      } else {
        out.push({ kind: k, body: { map_id: baseline.map_id, ...e.payload } });
      }
    }
    return out;
  }

  return { add, remove, undo, items, buildBody, buildEdits };
}
