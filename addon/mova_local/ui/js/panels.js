// panels.js — DOM panels: tool rail, staging list, status. Text via textContent only.
import { CARPET_SHAPES, CARPET_TYPES, TASSEL_LENGTHS, FURNITURE } from './catalog.js?v=2';
const GROUPS = [
  ['Markeren', [
    ['select', 'Selecteren'], ['no_go', 'No-go'], ['no_mop', 'No-mop'],
    ['walls', 'Virtuele muur'], ['passable', 'Drempel door'], ['impassable', 'Drempel dicht'],
    ['ramps', 'Oprit'], ['curtains', 'Gordijn'], ['low_lying', 'Laag gebied'],
  ]],
  ['Inrichting', [['carpet', 'Tapijt'], ['furniture', 'Meubel']]],
  ['Verwijderen', [['erase', 'Gum']]],
];

// 16x16 inline icons: [tag, attrs] elements, stroke/fill follow currentColor.
const ICONS = {
  select: [['path', { d: 'M3 2l9 5-4 1.2L6.5 13z', fill: 'currentColor' }]],
  no_go: [['rect', { x: 2.5, y: 2.5, width: 11, height: 11, rx: 1 }], ['path', { d: 'M2.5 13.5l11-11' }]],
  no_mop: [['path', { d: 'M8 2s4 4.5 4 7.5a4 4 0 0 1-8 0C4 6.5 8 2 8 2z' }], ['path', { d: 'M2 14L14 2' }]],
  walls: [['path', { d: 'M3 13L13 3', 'stroke-width': 2.2 }]],
  passable: [['path', { d: 'M2 8h2.5M6.8 8h2.5M11.5 8H14', 'stroke-width': 2 }], ['path', { d: 'M2 4v8M14 4v8' }]],
  impassable: [['path', { d: 'M2 8h12', 'stroke-width': 3.5 }], ['path', { d: 'M2 4v8M14 4v8' }]],
  ramps: [['path', { d: 'M2 13h12V4z' }]],
  curtains: [['path', { d: 'M1.5 8q1.6-3 3.2 0t3.2 0 3.2 0 3.2 0' }]],
  low_lying: [['rect', { x: 2.5, y: 2.5, width: 11, height: 11, rx: 1 }], ['path', { d: 'M5.5 6.5L8 9.5l2.5-3' }]],
  carpet: [['rect', { x: 2.5, y: 4, width: 11, height: 8, rx: 1 }], ['path', { d: 'M2.5 12v2M6 12v2M10 12v2M13.5 12v2' }]],
  furniture: [['rect', { x: 2.5, y: 6.5, width: 11, height: 5, rx: 1 }], ['path', { d: 'M4 11.5v2.5M12 11.5v2.5M4 6.5V4h8v2.5' }]],
  erase: [['path', { d: 'M9.5 2.5l4 4-6 6h-3.2L2.5 10.7a1 1 0 0 1 0-1.4z' }], ['path', { d: 'M5 6l5 5M7 13.5h7' }]],
};

function icon(kind) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of ICONS[kind] || []) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    svg.appendChild(n);
  }
  return svg;
}

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// Options of the carpet / furniture tools; o = { carpet: {shape, type, tassels[4], tassel_length}, furnType }.
export function renderItemOpts(el, tool, o, onChange) {
  el.replaceChildren();
  const pick = (label, list, value, set) => {
    const row = h('label', 'ctrl'); row.appendChild(h('span', 'note', label));
    const sel = h('select'); sel.setAttribute('aria-label', label);
    for (const [v, name] of list) { const op = h('option', '', name); op.value = String(v); sel.appendChild(op); }
    sel.value = String(value);
    sel.addEventListener('change', () => { set(sel.value); onChange(); });
    row.appendChild(sel); el.appendChild(row);
  };
  if (tool === 'carpet') {
    const c = o.carpet;
    pick('Vorm', CARPET_SHAPES, c.shape, (v) => { c.shape = v; });
    pick('Type', CARPET_TYPES, c.type, (v) => { c.type = Number(v); });
    pick('Kwastjes: lengte', TASSEL_LENGTHS, c.tassel_length, (v) => { c.tassel_length = Number(v); });
    const row = h('div', 'ctrl'); row.appendChild(h('span', 'note', 'Kwastjes aan zijde'));
    ['1', '2', '3', '4'].forEach((n, i) => {
      const l = h('label', 'note'); const cb = h('input'); cb.type = 'checkbox'; cb.checked = !!c.tassels[i];
      cb.addEventListener('change', () => { c.tassels[i] = cb.checked ? 1 : 0; });
      l.append(cb, ' ' + n); row.appendChild(l);
    });
    el.appendChild(row);
    el.appendChild(h('p', 'note', 'Sleep een vak op de kaart. Verwijderen: gebruik de gum op een tapijt.'));
  } else if (tool === 'furniture') {
    pick('Meubel', FURNITURE.map(([t, n, w, d]) => [t, n + ' (' + w + ' x ' + d + ' mm)']), o.furnType, (v) => { o.furnType = Number(v); });
    el.appendChild(h('p', 'note', 'Klik op de kaart om te plaatsen; sleep een bestaand meubel om het te verplaatsen. Verwijderen: gum.'));
  } else {
    el.appendChild(h('p', 'note', 'Kies Tapijt of Meubel om opties te zien.'));
  }
}

export function renderToolRail(el, { onPick, active }) {
  el.replaceChildren();
  for (const [grp, tools] of GROUPS) {
    el.appendChild(h('div', 'grp', grp));
    for (const [kind, label] of tools) {
      const b = h('button', 'tool');
      b.type = 'button';
      b.dataset.tool = kind;
      b.setAttribute('aria-pressed', kind === active ? 'true' : 'false');
      const gl = h('span', 'gl');
      gl.appendChild(icon(kind));
      b.appendChild(gl);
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
  const ZONE = ['no_go', 'no_mop', 'walls', 'passable', 'impassable', 'ramps', 'curtains', 'low_lying'];
  const unit = ZONE.includes(name) ? 'Zone' : 'Wijziging';
  if (state.phase === 'sending') {
    el.appendChild(h('p', 'note', unit + ' ' + n + '/' + total + ' — versturen… (' + name + ')'));
  } else if (state.phase === 'waiting') {
    const lead = state.edit ? unit + ' ' + n + '/' + total : 'Bezig…';
    el.appendChild(h('p', 'note', lead + ' — robot uploadt… (poging ' + state.attempt + ')'));
  } else if (state.phase === 'done') {
    el.appendChild(h('p', 'note', 'Klaar — alle wijzigingen toegepast.'));
  } else if (state.phase === 'error') {
    const msg = state.error && state.error.message ? state.error.message : String(state.error);
    const p = h('p', 'note', 'Fout bij ' + unit.toLowerCase() + ' ' + n + '/' + total + ' (' + name + '): ' + msg);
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

// --- map-level: backup + vault list, multi-floor, walls ---
export function renderBackup(el, { entries, error, busy = false, onBackup }) {
  el.replaceChildren();
  el.appendChild(h('div', 'sub-h', 'Backup'));
  const row = h('div', 'ctrl');
  const b = h('button', 'go', 'Backup maken');
  b.type = 'button'; b.disabled = busy;
  b.addEventListener('click', () => onBackup());
  row.appendChild(b);
  el.appendChild(row);
  if (error) { el.appendChild(h('p', 'note', 'Backuplijst niet beschikbaar: ' + error)); return; }
  if (!entries || !entries.length) { el.appendChild(h('p', 'note', 'Nog geen backups.')); return; }
  for (const e of entries.slice(0, 10)) {
    const r = h('div', 'ctrl');
    r.appendChild(h('span', 'k', (e.time || e.name || '?') + ' \u00b7 kaart ' + e.map_id + ' \u00b7 ' + (e.kind || '')));
    if (e.kept) r.appendChild(h('span', 'pill active', 'bewaard'));
    el.appendChild(r);
  }
  if (entries.length > 10) el.appendChild(h('p', 'note', '+ ' + (entries.length - 10) + ' oudere'));
}

export function renderMultiFloor(el, { state, error, busy = false, onToggle }) {
  el.replaceChildren();
  el.appendChild(h('div', 'sub-h', 'Meerdere verdiepingen'));
  if (error) { el.appendChild(h('p', 'note', 'Status onbekend: ' + error)); return; }
  const on = state ? state.on : null;
  const row = h('div', 'ctrl');
  row.appendChild(h('span', 'pill ' + (on ? 'active' : 'inactive'),
    on === null || on === undefined ? 'onbekend' : (on ? 'aan' : 'uit')));
  const b = h('button', 'undo', on ? 'Uitzetten' : 'Aanzetten');
  b.type = 'button'; b.disabled = busy || on === null || on === undefined;
  b.addEventListener('click', () => onToggle(!on));
  row.appendChild(b);
  el.appendChild(row);
  const n = state ? state.maps : null;
  el.appendChild(h('p', 'note', (n != null ? n + ' opgeslagen kaart(en). ' : '')
    + 'Uitzetten kan alleen als er precies een kaart is opgeslagen.'));
}

// walls: [{ key, label, vertical, position, ok }]; selKey = selected wall key; pending = staged position or null
export function renderWalls(el, { walls, selKey, onSelect, onMove, onReset }) {
  el.replaceChildren();
  el.appendChild(h('div', 'sub-h', 'Muren'));
  if (!walls || !walls.length) { el.appendChild(h('p', 'note', 'Geen plattegrond met muren beschikbaar.')); return; }
  const sel = h('select');
  sel.setAttribute('aria-label', 'Muur');
  const none = h('option', '', '\u2014 kies een muur \u2014'); none.value = '';
  sel.appendChild(none);
  for (const w of walls) { const o = h('option', '', w.label); o.value = w.key; sel.appendChild(o); }
  sel.value = selKey || '';
  sel.addEventListener('change', () => onSelect(sel.value || null));
  const r0 = h('div', 'ctrl'); r0.appendChild(sel); el.appendChild(r0);
  const w = walls.find((x) => x.key === selKey);
  if (w) {
    el.appendChild(h('p', 'note', (w.vertical ? 'Verticale muur, x' : 'Horizontale muur, y') + ' = ' + w.position
      + ' mm' + (w.staged ? ' (gepland)' : '')));
    if (!w.ok) {
      el.appendChild(h('p', 'note', 'Alleen rechte horizontale of verticale muren kunnen verschuiven.'));
    } else {
      const r1 = h('div', 'ctrl');
      const minus = h('button', 'undo', '\u221210 cm'); minus.type = 'button';
      minus.addEventListener('click', () => onMove({ delta: -100 }));
      const plus = h('button', 'undo', '+10 cm'); plus.type = 'button';
      plus.addEventListener('click', () => onMove({ delta: 100 }));
      r1.append(minus, plus);
      el.appendChild(r1);
      const r2 = h('div', 'ctrl');
      const inp = h('input'); inp.type = 'number'; inp.step = '100'; inp.value = String(w.position);
      inp.setAttribute('aria-label', 'Positie in mm');
      const set = h('button', 'go', 'Zet positie'); set.type = 'button';
      set.addEventListener('click', () => { const v = Number(inp.value); if (Number.isFinite(v)) onMove({ position: v }); });
      r2.append(inp, set);
      el.appendChild(r2);
    }
  }
  const r3 = h('div', 'ctrl');
  const reset = h('button', 'undo', 'Muren resetten'); reset.type = 'button';
  reset.addEventListener('click', () => onReset());
  r3.appendChild(reset);
  el.appendChild(r3);
}

// --- destructive operations (immediate, never staged) ---
// s: { enabled, busy, rooms, mapName, form, archives, splitMode, expect }. `form` is owned by main.js and mutated here
// by the inputs (so typed text survives re-renders). cb: onMode(on) for the split line, run(op).
export function renderDestructive(el, s, cb) {
  el.replaceChildren();
  const { form, busy } = s;
  if (!s.enabled) {
    el.appendChild(h('p', 'note', 'Destructief bewerken staat uit. Zet de add-on optie map_destructive aan om '
      + 'samenvoegen, splitsen, verwijderen, herstellen en opnieuw mappen te gebruiken.'));
    return;
  }
  el.appendChild(h('p', 'dx-warn', 'Deze acties wijzigen of wissen de kaart van de robot en worden direct uitgevoerd. '
    + 'Elke actie maakt eerst een backup (tenzij je dat uitzet) en vraagt om de naam als bevestiging. '
    + 'De robot moet op het dock staan.'));

  const confirmInput = (key, expected) => {
    const i = h('input', 'dx-confirm');
    i.type = 'text'; i.autocomplete = 'off'; i.spellcheck = false; i.disabled = busy;
    i.placeholder = 'Typ: ' + expected;
    i.value = form.confirm[key] || '';
    i.addEventListener('input', () => { form.confirm[key] = i.value; });
    return i;
  };
  const check = (label, checked, onSet) => {
    const l = h('label', 'dx-check');
    const c = document.createElement('input');
    c.type = 'checkbox'; c.checked = checked; c.disabled = busy;
    c.addEventListener('change', () => onSet(c.checked));
    l.appendChild(c); l.appendChild(document.createTextNode(' ' + label));
    return l;
  };
  const select = (opts, value, onSet) => {
    const sel = h('select', 'map-name');
    sel.disabled = busy;
    for (const [v, t] of opts) {
      const o = h('option', '', t); o.value = String(v);
      if (String(v) === String(value)) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener('change', () => onSet(sel.value));
    return sel;
  };
  const run = (label, op, crit = true) => {
    const b = h('button', 'go' + (crit ? ' crit' : ''), label);
    b.type = 'button'; b.disabled = busy;
    b.addEventListener('click', () => cb.run(op));
    return b;
  };
  const section = (title, warn) => {
    const d = h('div', 'dx-sec');
    d.appendChild(h('div', 'sub-h', title));
    if (warn) d.appendChild(h('p', 'dx-warn', warn));
    el.appendChild(d);
    return d;
  };
  const roomOpts = (s.rooms || []).map((r) => [r.id, (r.name || 'Kamer') + ' (#' + r.id + ')']);
  const roomName = (id) => { const r = (s.rooms || []).find((x) => String(x.id) === String(id)); return r ? r.name || '' : ''; };

  // merge
  const m = section('Samenvoegen', 'Voegt 2 tot 20 aangrenzende kamers samen tot een kamer.');
  m.appendChild(h('div', 'ctrl')).appendChild(h('span', 'k', 'Eerste kamer (behoudt naam)'));
  m.appendChild(select(roomOpts, form.mergeFirst, (v) => { form.mergeFirst = Number(v); form.confirm.merge = ''; cb.redraw(); }));
  const chips = h('div', 'chips');
  for (const [id, name] of roomOpts) {
    if (String(id) === String(form.mergeFirst)) continue;
    chips.appendChild(check(name, form.mergeSel.includes(id), (on) => {
      form.mergeSel = form.mergeSel.filter((x) => x !== id);
      if (on) form.mergeSel.push(id);
    }));
  }
  m.appendChild(chips);
  m.appendChild(check('Geen backup maken (alleen als de backup mislukt)', form.mergeNoBackup, (v) => { form.mergeNoBackup = v; }));
  m.appendChild(confirmInput('merge', roomName(form.mergeFirst) || '(naam eerste kamer)'));
  m.appendChild(run('Samenvoegen', 'merge'));

  // split
  const sp = section('Splitsen', 'Splitst een kamer langs een rechte lijn die je op de kaart tekent.');
  sp.appendChild(select(roomOpts, form.splitRoom, (v) => { form.splitRoom = Number(v); form.confirm.split = ''; cb.redraw(); }));
  const lr = h('div', 'ctrl');
  const lb = h('button', 'undo', s.splitMode ? 'Tekenen… (klik om te stoppen)' : 'Splitslijn tekenen');
  lb.type = 'button'; lb.disabled = busy;
  lb.addEventListener('click', () => cb.onMode(!s.splitMode));
  lr.appendChild(lb);
  lr.appendChild(h('span', 'k', form.splitLine ? 'lijn: ' + form.splitLine.join(', ') + ' mm' : 'nog geen lijn'));
  sp.appendChild(lr);
  sp.appendChild(check('Geen backup maken', form.splitNoBackup, (v) => { form.splitNoBackup = v; }));
  sp.appendChild(confirmInput('split', roomName(form.splitRoom) || '(naam kamer)'));
  sp.appendChild(run('Splitsen', 'split'));

  // delete
  const d = section('Kaart verwijderen', 'Verwijdert de hele geselecteerde kaart van de robot. Werkt alleen als meerdere '
    + 'verdiepingen aan staat. Dit kan niet ongedaan gemaakt worden, behalve via een backup.');
  d.appendChild(confirmInput('delete', s.mapName));
  d.appendChild(run('Kaart verwijderen', 'delete'));

  // restore
  const r = section('Backup herstellen', 'Vervangt de kaart door een backup uit de kluis.');
  if (!s.archives.length) r.appendChild(h('p', 'note', 'Geen herstelbare backups voor deze kaart.'));
  else {
    r.appendChild(select(s.archives.map((e) => [e.name, e.time + (e.kept ? ' (bewaard)' : '')]), form.restoreName,
      (v) => { form.restoreName = v; }));
    r.appendChild(confirmInput('restore', s.mapName));
    r.appendChild(run('Herstellen', 'restore'));
  }

  // temp + mapping
  const warn = 'NIET LIVE GETEST: upstream is dit als "not tested live" gemarkeerd. Gebruik alleen als je een '
    + 'backup hebt en bereid bent de kaart kwijt te raken.';
  const t = section('Tijdelijke kaart', warn);
  t.appendChild(select([['save', 'Opslaan'], ['discard', 'Weggooien'], ['replace', 'Vervang huidige kaart']],
    form.tempAction, (v) => { form.tempAction = v; form.confirm.temp = ''; cb.redraw(); }));
  t.appendChild(confirmInput('temp', form.tempAction === 'replace' ? s.mapName : 'temporary map'));
  t.appendChild(run('Uitvoeren', 'temp'));
  const mp = section('Opnieuw mappen', warn + ' Start een nieuwe mapping-run die de kaart kan vervangen.');
  mp.appendChild(select([['fast', 'Snel'], ['clean', 'Schoon']], form.mappingMode, (v) => { form.mappingMode = v; }));
  mp.appendChild(confirmInput('mapping', s.mapName || 'new map'));
  mp.appendChild(run('Opnieuw mappen', 'mapping'));
}
