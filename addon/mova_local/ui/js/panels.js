// panels.js — DOM panels: tool rail, staging list, status. Text via textContent only.
const GROUPS = [
  ['Markeren', [
    ['select', 'Selecteren', '▸'], ['no_go', 'No-go', '⊘'], ['no_mop', 'No-mop', '≈'],
    ['walls', 'Virtuele muur', '━'], ['passable', 'Drempel door', '┄'], ['impassable', 'Drempel dicht', '┃'],
    ['ramps', 'Oprit', '◢'], ['curtains', 'Gordijn', '≈'], ['low_lying', 'Laag gebied', '▽'],
  ]],
];

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function renderToolRail(el, { onPick, active }) {
  el.replaceChildren();
  for (const [grp, tools] of GROUPS) {
    el.appendChild(h('div', 'grp', grp));
    for (const [kind, label, gl] of tools) {
      const b = h('button', 'tool');
      b.type = 'button';
      b.dataset.tool = kind;
      b.setAttribute('aria-pressed', kind === active ? 'true' : 'false');
      b.appendChild(h('span', 'gl', gl));
      b.appendChild(h('span', '', label));
      b.addEventListener('click', () => onPick(kind));
      el.appendChild(b);
    }
  }
}

function coHint(e) {
  const b = e.payload && e.payload.item && e.payload.item.box;
  if (Array.isArray(b) && b.length >= 4) return '(' + b.slice(0, 4).map((v) => Math.round(v)).join(', ') + ') mm';
  if (e.payload && e.payload.room_id !== undefined) return 'ruimte ' + e.payload.room_id;
  return '';
}

export function renderStaging(el, headEl, items, { onApply, onUndo, onRemove, busy = false }) {
  if (headEl) headEl.textContent = 'Nog toe te passen' + (items.length ? ' (' + items.length + ')' : '');
  el.replaceChildren();
  if (!items.length) {
    el.appendChild(h('p', 'note', 'Geen wijzigingen. Kies een gereedschap en sleep op de kaart.'));
    return;
  }
  for (const e of items) {
    const row = h('div', 'stg-item');
    row.appendChild(h('span', 'dot'));
    const lbl = h('span', 'lbl', e.label || e.kind);
    const co = coHint(e);
    if (co) { lbl.appendChild(document.createElement('br')); lbl.appendChild(h('span', 'co', co)); }
    row.appendChild(lbl);
    const rm = h('button', 'rm', '✕');
    rm.type = 'button'; rm.title = 'Verwijderen'; rm.setAttribute('aria-label', 'Verwijderen');
    rm.disabled = busy;
    rm.addEventListener('click', () => onRemove(e.id));
    row.appendChild(rm);
    el.appendChild(row);
  }
  const apply = h('button', 'apply', 'Toepassen');
  apply.type = 'button'; apply.disabled = busy;
  apply.addEventListener('click', onApply);
  const undo = h('button', 'undo', 'Ongedaan maken');
  undo.type = 'button'; undo.disabled = busy;
  undo.addEventListener('click', onUndo);
  const row = h('div', 'ctrl');
  row.append(undo, apply);
  el.appendChild(row);
}

// state = report() payload { index, total, phase, edit, attempt, error } | null (clears)
export function renderStatus(el, state) {
  el.replaceChildren();
  if (!state) return;
  const n = (state.index || 0) + 1, total = state.total;
  const name = state.edit && state.edit.kind ? state.edit.kind : '';
  if (state.phase === 'sending') {
    el.appendChild(h('p', 'note', 'Zone ' + n + '/' + total + ' — versturen… (' + name + ')'));
  } else if (state.phase === 'waiting') {
    el.appendChild(h('p', 'note', 'Zone ' + n + '/' + total + ' — robot uploadt… (poging ' + state.attempt + ')'));
  } else if (state.phase === 'done') {
    el.appendChild(h('p', 'note', 'Klaar — alle wijzigingen toegepast.'));
  } else if (state.phase === 'error') {
    const msg = state.error && state.error.message ? state.error.message : String(state.error);
    const p = h('p', 'note', 'Fout bij zone ' + n + '/' + total + ' (' + name + '): ' + msg);
    p.style.color = 'var(--crit)';
    el.appendChild(p);
  }
}

export function renderRoomPanel(el, room, roomTypes, { onRename, onType, onToggleHidden, onOrderUp, onOrderDown, onSaveSettings, onSaveFloor, typeStaged = false, current = null, customised = null }) {
  el.replaceChildren();
  if (!room) {
    el.appendChild(h('p', 'note', 'Kies een kamer op de kaart (gereedschap: Selecteren).'));
    return;
  }
  el.appendChild(h('div', 'sub-h', 'Naam'));
  const nameRow = h('div', 'ctrl');
  const input = h('input');
  input.type = 'text';
  input.value = room.name || '';
  const ren = h('button', 'go', 'Hernoemen');
  ren.type = 'button';
  ren.addEventListener('click', () => onRename(input.value.trim()));
  nameRow.append(input, ren);
  el.appendChild(nameRow);

  el.appendChild(h('div', 'sub-h', 'Type'));
  const typeRow = h('div', 'ctrl');
  const sel = h('select');
  for (const [num, label] of Object.entries(roomTypes || {})) {
    const o = h('option', '', label);
    o.value = String(num);
    sel.appendChild(o);
  }
  if (room.type != null) sel.value = String(room.type);
  const setType = h('button', 'go', 'Type instellen');
  setType.type = 'button';
  setType.addEventListener('click', () => onType(sel.value));
  typeRow.append(sel, setType);
  el.appendChild(typeRow);
  if (typeStaged) el.appendChild(h('p', 'note', 'Let op: de robot zet het type terug na de volgende schoonmaakbeurt.'));

  el.appendChild(h('div', 'sub-h', 'Zichtbaarheid en volgorde'));
  const row = h('div', 'chips');
  const hid = h('button', 'go', room.hidden ? 'Tonen' : 'Verbergen');
  hid.type = 'button';
  hid.addEventListener('click', () => onToggleHidden(!room.hidden));
  const up = h('button', 'go', 'Omhoog');
  up.type = 'button';
  up.addEventListener('click', () => onOrderUp());
  const down = h('button', 'go', 'Omlaag');
  down.type = 'button';
  down.addEventListener('click', () => onOrderDown());
  row.append(hid, up, down);
  el.appendChild(row);
  // Cleaning settings + floor. Option lists copied from the old editor (ui/map.js) / rooms.py.
  const cur = current || {};
  const NONE = '— (ongewijzigd)';
  const nums = (n, name) => Array.from({ length: n }, (_, i) => [i, name + ' ' + i]);
  const mkSel = (label, opts, value, blank = true) => {
    const s = h('select');
    s.setAttribute('aria-label', label);
    s.title = label;
    for (const [v, t] of (blank ? [['', label + ': ' + NONE], ...opts] : opts)) {
      const o = h('option', '', t);
      o.value = String(v);
      s.appendChild(o);
    }
    s.value = value === null || value === undefined ? (blank ? '' : String(opts[0][0])) : String(value);
    if (s.value !== String(value) && value !== null && value !== undefined) s.value = blank ? '' : String(opts[0][0]);
    return s;
  };
  el.appendChild(h('div', 'sub-h', 'Poetsen'));
  if (customised !== true) {
    el.appendChild(h('p', 'note', 'Let op: vereist dat "Aangepast schoonmaken" (4.26) aan staat, anders weigert de robot (409).'));
  }
  const fields = [
    ['suction', 'Zuigkracht', [[0, 'Quiet'], [1, 'Standard'], [2, 'Turbo'], [3, 'Max']], cur.suction],
    ['water', 'Water', [[1, 'Low'], [2, 'Medium'], [3, 'High']], cur.water_level],
    ['times', 'Keer', [[1, '1 pass'], [2, '2 passes'], [3, '3 passes']], cur.times],
    ['mode', 'Modus', [[0, 'Vacuum'], [1, 'Mop'], [2, 'Vacuum and mop']], cur.mode],
    ['route', 'Route', nums(16, 'route'), cur.route],
    ['mop_water', 'Dweilwater', nums(16, 'mop water'), cur.mop_water],
    ['mop_effect', 'Dweileffect', nums(4, 'mop effect'), cur.mop_effect],
    ['mop_temp', 'Dweiltemperatuur', [[0, 'Normal'], [1, 'Warm']], cur.mop_temp],
  ];
  const sels = {};
  for (const [key, label, opts, val] of fields) {
    sels[key] = mkSel(label, opts, val);
    const r = h('div', 'ctrl');
    r.append(sels[key]);
    el.appendChild(r);
  }
  const saveRow = h('div', 'ctrl');
  const saveSet = h('button', 'go', 'Save poets-instellingen');
  saveSet.type = 'button';
  saveSet.addEventListener('click', () => {
    const obj = { room: room.id };
    let n = 0;
    for (const [key, , , val] of fields) {
      const v = sels[key].value;
      if (v === '' || (val !== null && val !== undefined && String(val) === v)) continue;
      obj[key] = Number(v); n += 1;
    }
    if (n && onSaveSettings) onSaveSettings(obj);
  });
  saveRow.appendChild(saveSet);
  el.appendChild(saveRow);

  el.appendChild(h('div', 'sub-h', 'Vloer'));
  const matSel = mkSel('Materiaal', [[0, 'None'], [1, 'Wood'], [2, 'Tile']], cur.material);
  const dirSel = mkSel('Houtrichting', [[0, 'Horizontal'], [90, 'Vertical']], cur.direction, false);
  const floorRow = h('div', 'ctrl');
  floorRow.append(matSel, dirSel);
  el.appendChild(floorRow);
  const saveFloorRow = h('div', 'ctrl');
  const saveFloor = h('button', 'go', 'Save vloer');
  saveFloor.type = 'button';
  saveFloor.addEventListener('click', () => {
    if (matSel.value === '') return;
    const obj = { room: room.id, material: Number(matSel.value) };
    if (obj.material === 1) obj.direction = Number(dirSel.value);
    if (onSaveFloor) onSaveFloor(obj);
  });
  saveFloorRow.appendChild(saveFloor);
  el.appendChild(saveFloorRow);
}

export function renderActiveMap(el, maps, { onSelect, onRename }) {
  el.replaceChildren();
  if (!maps || !maps.length) {
    el.appendChild(h('p', 'note', 'Geen kaarten bekend.'));
    return;
  }
  for (const m of maps) {
    const row = h('div', 'ctrl');
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'map-name';
    inp.value = m.name || ('Map ' + m.map_id);
    inp.setAttribute('aria-label', 'Kaartnaam');
    row.appendChild(inp);
    const rn = h('button', 'undo', 'Hernoem');
    rn.type = 'button';
    rn.addEventListener('click', () => { const v = inp.value.trim(); if (v && onRename) onRename(m.map_id, v); });
    row.appendChild(rn);
    if (m.selected) {
      row.appendChild(h('span', 'pill active', 'actief'));
    } else {
      const b = h('button', 'go', 'Kies');
      b.type = 'button';
      b.addEventListener('click', () => onSelect(m.map_id));
      row.appendChild(b);
    }
    el.appendChild(row);
  }
}
