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

  return { add, remove, undo, items, buildBody };
}
