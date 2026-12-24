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
// low_lying areas are 8-int quads on the wire; a newly drawn box must be expanded (set_low_lying).
const quad = (b) => [b[0], b[1], b[2], b[1], b[2], b[3], b[0], b[3]];
const lowOut = (it) => {
  if (it && it.raw != null) return it.raw;
  if (it && it.box != null) return quad(it.box);
  throw new Error('staging: low_lying item has no raw or box');
};

export function createStaging(baseline) {
  const edits = [];
  const removed = {}; // kind -> Set of baseline list indices marked for removal (full-list kinds)
  const add = (e) => { edits.push(e); };
  const remove = (id) => {
    if (typeof id === 'string' && id.startsWith('rm:')) { // a removal pseudo-entry "rm:<kind>:<index>"
      const [, kind, idx] = id.split(':');
      removed[kind]?.delete(Number(idx));
      return;
    }
    const i = edits.findIndex((e) => e.id === id);
    if (i >= 0) edits.splice(i, 1);
  };
  const undo = () => {
    if (edits.length) { edits.pop(); return; }
    for (const k of Object.keys(removed)) { // no staged edits left: undo one removal
      if (removed[k] && removed[k].size) { removed[k].delete(removed[k].values().next().value); return; }
    }
  };

  // Mark/unmark an existing (already-on-the-robot) full-list item for deletion, by its baseline index.
  function removeBaseline(kind, index) { if (LIST_KEY[kind]) (removed[kind] ||= new Set()).add(index); }
  function restoreBaseline(kind, index) { removed[kind]?.delete(index); }
  function isBaselineRemoved(kind, index) { return !!(removed[kind] && removed[kind].has(index)); }

  // The staging list for display/count: staged additions/edits plus one entry per pending removal.
  const items = () => {
    const out = edits.slice();
    for (const kind of Object.keys(removed)) {
      for (const idx of removed[kind]) out.push({ id: 'rm:' + kind + ':' + idx, kind, removal: true, label: 'Verwijder ' + kind });
    }
    return out;
  };

  function listBase(kind) {
    const key = LIST_KEY[kind];
    const base = (baseline.lists && baseline.lists[kind]) || baseline[kind] || baseline[key] || [];
    const rm = removed[kind];
    return rm ? base.filter((_, i) => !rm.has(i)) : base.slice();
  }

  function buildBody(kind) {
    const map_id = baseline.map_id;
    if (kind === 'carpet') {
      const add_ = edits.filter((e) => e.kind === 'carpet' && e.payload?.op === 'add').map((e) => e.payload?.item);
      const remove_ = edits.filter((e) => e.kind === 'carpet' && e.payload?.op === 'remove').map((e) => e.payload?.id);
      return { map_id, add: add_, remove: remove_ };
    }
    if (kind === 'furniture') {
      const of = (op) => edits.filter((e) => e.kind === 'furniture' && e.payload?.op === op);
      const body = { map_id, add: of('add').map((e) => e.payload.item), move: of('move').map((e) => e.payload.item),
        remove: of('remove').map((e) => e.payload.id) };
      // move/remove ids index funiture_info: the backend wants the rows as read (409 when they changed since)
      if (body.move.length || body.remove.length) body.read = (baseline.furniture || []).map((f) => f.raw);
      return body;
    }
    const key = LIST_KEY[kind];
    if (key) {
      // full list = baseline minus removed, plus staged additions; each item -> its int array
      const added = edits.filter((e) => e.kind === kind).map((e) => e.payload?.item ?? e.payload);
      const out = kind === 'low_lying' ? lowOut : itemOut;
      return { map_id, [key]: listBase(kind).concat(added).map(out) };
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
    const listDone = new Set();
    const emitList = (k) => { if (!listDone.has(k)) { listDone.add(k); out.push({ kind: k, body: buildBody(k) }); } };
    // full-list kinds with pending removals must be sent even if nothing was added to them
    for (const k of Object.keys(removed)) if (removed[k] && removed[k].size && LIST_KEY[k]) emitList(k);
    for (const e of edits) {
      const k = e.kind;
      if (LIST_KEY[k] || k === 'carpet' || k === 'furniture') {
        emitList(k);
      } else if (k === 'room_order') {
        if (!listDone.has(k)) {
          listDone.add(k);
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

  return { add, remove, undo, items, buildBody, buildEdits, removeBaseline, restoreBaseline, isBaselineRemoved };
}
