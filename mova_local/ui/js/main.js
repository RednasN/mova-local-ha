// main.js — bootstrap. View-only first cut: load the map, render it, handle #12 and errors.
import { createApi } from './api.js?v=2';
import { makeTransform } from './coords.js?v=2';
import { renderMap, renderStaged, renderPending } from './render.js?v=2';
import { createStaging } from './staging.js?v=2';
import { runQueue } from './queue.js?v=2';
import { installTools, SPLIT_TOOL } from './tools.js?v=2';
import * as panels from './panels.js?v=2';
import { snapWall } from './snap.js?v=2';

const api = createApi(window.fetch.bind(window));

const overlay = document.getElementById('overlay');
const img = document.getElementById('map-img');
const msg = document.getElementById('map-message');
const title = document.getElementById('map-title');

// Per-viewer theme toggle (convenience only).
document.getElementById('theme')?.addEventListener('click', () => {
  const root = document.documentElement;
  const cur = root.getAttribute('data-theme')
    || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  root.setAttribute('data-theme', cur === 'dark' ? 'light' : 'dark');
});

function showMessage(html) {
  if (!msg) return;
  msg.innerHTML = html;
  msg.hidden = false;
}
function clearMessage() {
  if (msg) msg.hidden = true;
}

async function boot() {
  let map;
  try {
    map = await api.getMap();
  } catch (e) {
    showMessage('<div class="ov-card crit"><h3>Kan de kaart niet laden</h3><p>'
      + escapeHtml(e && e.message ? e.message : String(e)) + '</p></div>');
    return;
  }

  // #12: the add-on has no saved map yet (HTTP 200 with map:false).
  if (!map || map.map === false) {
    showNoMap(map);
    return;
  }

  let roomsData = null;
  try { roomsData = await api.getRooms(); } catch { /* settings fall back to unchanged */ }
  clearMessage();
  let t = makeTransform(map);
  renderMap(overlay, map, t); // render draws the map image into the SVG and crops to content
  if (title) title.textContent = 'Kaart \u2014 ' + (map.name || ('Map ' + map.map_id));

  const railEl = document.getElementById('tool-rail');
  const stagingEl = document.getElementById('staging');
  const headEl = document.getElementById('staging-head');
  const statusEl = document.getElementById('status');

  let staging = createStaging(map);
  const rmOpts = { isRemoved: (k, i) => staging.isBaselineRemoved(k, i) };
  let tool = 'select';
  let busy = false;
  let locked = false; // after a stale/deleted map: stay busy until the page is reloaded
  const getBusy = () => busy;
  const ROOMS_ONLY = new Set(['room_settings', 'room_floor', 'room_order']); // api/rooms/*: not reflected in api/map
  // installTools reads the transform through this proxy so it follows refreshes after apply.
  const coords = { mmToPx: (p) => t.mmToPx(p), pxToMm: (p) => t.pxToMm(p) };

  const itemOpts = { carpet: { shape: 'rect', type: 6, tassels: [0, 0, 0, 0], tassel_length: 0 }, furnType: 1 };
  function drawOpts() { panels.renderItemOpts(document.getElementById('item-opts'), tool, itemOpts, () => {}); }
  function drawRail() {
    panels.renderToolRail(railEl, { onPick: (k) => { tool = k; drawRail(); drawDestructive(); }, active: tool });
    drawOpts();
  }
  function drawStaged() { renderStaged(overlay, staging.items(), t); }
  function refresh() { drawStaging(); drawStaged(); }
  function drawStaging() {
    panels.renderStaging(stagingEl, headEl, staging.items(), {
      busy,
      onApply: apply,
      onUndo: () => { if (busy) return; staging.undo(); refresh(); },
      onRemove: (id) => { if (busy) return; staging.remove(id); refresh(); },
    });
  }

  // After an edit is sent, the robot re-uploads its saved map a moment later. Poll api/map
  // until the edit-relevant fields change (or a 2-minute cap), so we never reload a stale map.
  async function waitForMapChange(sig0, total, allowEmpty) {
    const deadline = Date.now() + 120000;
    let last = null, attempt = 0;
    for (;;) {
      const m = await api.getMap().catch(() => null);
      if (allowEmpty && m && m.map === false) return m;
      if (m && m.map !== false) {
        last = m;
        if (mapSig(m) !== sig0) return m;
      }
      if (Date.now() >= deadline) return last;
      attempt += 1;
      panels.renderStatus(statusEl, { phase: 'waiting', index: 0, total, attempt });
      await new Promise((r) => setTimeout(r, 2500));
    }
  }

  function staleReload(text) {
    locked = true;
    setStatus(text, true);
    setTimeout(() => location.reload(), 5000);
  }
  async function applyMap(m) {
    map = m; t = makeTransform(m);
    staging = createStaging(m);
    renderMap(overlay, m, t, rmOpts);
    if (title) title.textContent = 'Kaart \u2014 ' + (m.name || ('Map ' + m.map_id));
  }

  async function apply() {
    const items = staging.items();
    if (!items.length || busy) return;
    busy = true; drawStaging();
    const sig0 = mapSig(map);
    try {
      const edits = staging.buildEdits();
      const res = await runQueue(edits, { api, report: (s) => panels.renderStatus(statusEl, s) });
      if (res.done) {
        const roomsOnly = edits.every((e) => ROOMS_ONLY.has(e.kind));
        const m = roomsOnly ? await api.getMap().catch(() => null) : await waitForMapChange(sig0, edits.length);
        if (!m || m.map === false || (!roomsOnly && mapSig(m) === sig0)) {
          staleReload('Kon niet bevestigen dat de robot de kaart bijwerkte \u2014 ververs de pagina (wordt automatisch herladen).');
        } else {
          await applyMap(m);
          panels.renderStatus(statusEl, { phase: 'done', index: edits.length, total: edits.length });
        }
      } else {
        // Part of the queue was already sent: rebuild the baseline from the live map so nothing is re-sent.
        const m = await api.getMap().catch(() => null);
        if (m && m.map !== false) await applyMap(m); else staging = createStaging(map);
        panels.renderStatus(statusEl, { phase: 'error', index: res.failedIndex, total: edits.length,
          edit: edits[res.failedIndex], error: res.error });
        const p = document.createElement('p'); p.className = 'note';
        p.textContent = 'Niet-verstuurde wijzigingen zijn gewist; stel ze opnieuw samen.';
        statusEl.appendChild(p);
      }
    } catch (e) {
      panels.renderStatus(statusEl, { phase: 'error', index: 0, total: 1, error: e });
    } finally {
      try { roomsData = await api.getRooms(); } catch { /* keep the old values */ }
      if (!locked) busy = false;
      refresh();
      drawWalls(); drawBackup(); drawFloor();
      typeStaged = false;
      drawRoomPanel(); drawActiveMap(); drawDestructive();
      if (selectedRoom != null) {
        const p = overlay.querySelector('[data-room="' + selectedRoom + '"]');
        if (p) p.classList.add('is-selected');
      }
    }
  }

  // --- room panel + active-map selector ---
  let selectedRoom = null;
  let typeStaged = false;
  let editSeq = 0;
  const currentRoom = () => (map.rooms || []).find((r) => r.id === selectedRoom) || null;
  function stageRoom(kind, payload, label) {
    if (busy) { setStatus('Bezig\u2026 wacht tot de huidige actie klaar is.', true); return; }
    if (kind === 'room_order') staging.items().filter((e) => e.kind === 'room_order').forEach((e) => staging.remove(e.id));
    staging.add({ id: 'r' + (++editSeq), kind, payload, label });
    refresh(); drawRoomPanel();
  }
  function moveRoom(delta) {
    // Base: the latest staged order, else the cleaning order from GET api/rooms; hidden rooms cannot be ordered.
    const hidden = new Set((map.rooms || []).filter((r) => r.hidden).map((r) => r.id));
    for (const r of (roomsData && roomsData.rooms) || []) if (r.hidden) hidden.add(r.id);
    for (const e of staging.items()) {
      if (e.kind !== 'room_hidden') continue;
      if (e.payload.hidden) hidden.add(e.payload.room); else hidden.delete(e.payload.room);
    }
    const staged = staging.items().filter((e) => e.kind === 'room_order').pop();
    const base = staged ? staged.payload.order : (roomsData && Array.isArray(roomsData.order) ? roomsData.order : null);
    if (!base) { setStatus('Kamervolgorde niet beschikbaar.', true); return; }
    const ids = base.filter((id) => !hidden.has(id));
    const i = ids.indexOf(selectedRoom), j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    stageRoom('room_order', { order: ids }, 'Kamervolgorde wijzigen');
  }
  function drawRoomPanel() {
    const room = currentRoom();
    panels.renderRoomPanel(document.getElementById('room-detail'), room, map.room_types || {}, {
      typeStaged,
      current: room && roomsData && Array.isArray(roomsData.rooms)
        ? (roomsData.rooms.find((r) => r.id === room.id) || null) : null,
      customised: roomsData ? roomsData.customized_cleaning : null,
      onSaveSettings: (obj) => stageRoom('room_settings', obj, 'Poets: Kamer ' + obj.room),
      onSaveFloor: (obj) => stageRoom('room_floor', obj, 'Vloer: Kamer ' + obj.room),
      onRename: (name) => { if (name) stageRoom('room_rename', { room: selectedRoom, name }, 'Kamer hernoemen: ' + name); },
      onType: (typeNum) => {
        typeStaged = true;
        const label = (map.room_types || {})[typeNum] || typeNum;
        stageRoom('room_type', { room: selectedRoom, type: Number(typeNum) }, 'Kamertype: ' + label);
      },
      onToggleHidden: (hidden) => stageRoom('room_hidden', { room: selectedRoom, hidden },
        (hidden ? 'Kamer verbergen' : 'Kamer tonen') + (room ? ': ' + room.name : '')),
      onOrderUp: () => moveRoom(-1),
      onOrderDown: () => moveRoom(1),
    });
  }
  overlay.addEventListener('click', (ev) => {
    if (tool === 'erase') {
      if (busy) { setStatus('Bezig\u2026 wacht tot de huidige actie klaar is.', true); return; }
      // Carpets / furniture: toggle a staged removal (id 'cr-<id>' / 'fr-<id>'; a staged move of that item is dropped).
      const ci = ev.target && ev.target.closest ? ev.target.closest('[data-carpet],[data-furniture]') : null;
      if (ci) {
        const isCarpet = ci.hasAttribute('data-carpet');
        const id = Number(ci.getAttribute(isCarpet ? 'data-carpet' : 'data-furniture'));
        const row = isCarpet ? null : (map.furniture || []).find((f) => f.id === id);
        if (!isCarpet && (!row || !row.name || row.edit_type === 3)) { setStatus('Dit meubel kan hier niet bewerkt worden.', true); return; }
        const sid = (isCarpet ? 'cr-' : 'fr-') + id;
        if (staging.items().some((e) => e.id === sid)) staging.remove(sid);
        else {
          if (!isCarpet) staging.remove('fm-' + id);
          staging.add({ id: sid, kind: isCarpet ? 'carpet' : 'furniture', payload: { op: 'remove', id },
            label: isCarpet ? 'Tapijt ' + id + ' verwijderen' : 'Meubel ' + (row.name || id) + ' verwijderen' });
        }
        refresh();
        return;
      }
      // Committed list markers carry data-kind + data-index (carpets/furniture use other attrs: out of scope).
      const m = ev.target && ev.target.closest ? ev.target.closest('[data-kind][data-index]') : null;
      if (!m) return;
      const kind = m.getAttribute('data-kind');
      const index = Number(m.getAttribute('data-index'));
      if (staging.isBaselineRemoved(kind, index)) staging.restoreBaseline(kind, index);
      else staging.removeBaseline(kind, index);
      renderMap(overlay, map, t, rmOpts);
      refresh();
      return;
    }
    if (tool !== 'select') return;
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-room]') : null;
    if (!el) return;
    selectedRoom = Number(el.getAttribute('data-room'));
    overlay.querySelectorAll('.ov-room.is-selected').forEach((n) => n.classList.remove('is-selected'));
    el.classList.add('is-selected');
    typeStaged = false;
    drawRoomPanel();
  });
  function drawActiveMap() {
    panels.renderActiveMap(document.getElementById('active-map'), map.maps || [], {
      onSelect: async (id) => {
        if (busy) { setStatus('Bezig\u2026 wacht tot de huidige actie klaar is.', true); return; }
        try {
          await api.send({ kind: 'select', body: { map_id: id } });
          location.reload();
        } catch (e) {
          panels.renderStatus(statusEl, { phase: 'error', index: 0, total: 1, error: e });
        }
      },
      onRename: (id, name) => {
        if (busy) { setStatus('Bezig\u2026 wacht tot de huidige actie klaar is.', true); return; }
        staging.add({ id: 'maprename-' + id + '-' + Date.now(), kind: 'map_rename',
          payload: { map_id: id, name }, label: 'Kaart hernoemen: ' + name });
        refresh();
      },
    });
  }

  // --- map-level: backup, multi-floor, walls ---
  const errMsg = (e) => (e && e.message ? e.message : String(e));
  const setStatus = (text, bad) => {
    statusEl.replaceChildren();
    const p = document.createElement('p'); p.className = 'note'; p.textContent = text;
    if (bad) p.style.color = 'var(--crit)';
    statusEl.appendChild(p);
  };
  let vault = { entries: null, error: null };
  let floor = { state: null, error: null };
  async function drawBackup() {
    try { vault = { entries: (await api.getVault()).entries || [], error: null }; }
    catch (e) { vault = { entries: null, error: errMsg(e) }; }
    drawDestructive();
    panels.renderBackup(document.getElementById('backup-box'), {
      ...vault, busy,
      onBackup: async () => {
        if (busy) { setStatus('Bezig\u2026 wacht tot de huidige actie klaar is.', true); return; }
        setStatus('Backup maken\u2026');
        try { await api.send({ kind: 'backup', body: { map_id: map.map_id } }); setStatus('Backup gemaakt.'); }
        catch (e) { setStatus('Backup mislukt: ' + errMsg(e), true); }
        drawBackup();
      },
    });
  }
  async function drawFloor() {
    try { floor = { state: await api.getMultiFloor(), error: null }; }
    catch (e) { floor = { state: null, error: errMsg(e) }; }
    panels.renderMultiFloor(document.getElementById('floor-box'), {
      ...floor, busy,
      onToggle: async (on) => {
        if (busy) { setStatus('Bezig\u2026 wacht tot de huidige actie klaar is.', true); return; }
        try {
          await api.send({ kind: 'multi_floor', body: { on } });
          setStatus('Meerdere verdiepingen ' + (on ? 'aan.' : 'uit.'));
        } catch (e) { setStatus('Meerdere verdiepingen mislukt: ' + errMsg(e), true); }
        drawFloor();
      },
    });
  }
  // Walls: key "<roomId>:<index>"; the backend wants the wall's stored coords (Segment.orig) and the
  // new position on its axis (x for a vertical wall, y for a horizontal one), in 10 cm steps.
  let wallSel = null;
  const stagedWallPos = (key) => {
    const e = staging.items().filter((x) => x.kind === 'wall_move' && x.id === 'wall-' + key).pop();
    return e ? e.payload.position : undefined;
  };
  function wallList() {
    const out = [];
    for (const r of (map.floor_plan && map.floor_plan.rooms) || []) {
      const room = (map.rooms || []).find((x) => x.id === r.id);
      (r.walls || []).forEach((w, i) => {
        const o = w.orig || [];
        const vertical = o[0] === o[2];
        const ok = o.length === 4 && (vertical || o[1] === o[3]) && (w.x0 === w.x1) === vertical
          && !(w.x0 === w.x1 && w.y0 === w.y1);
        const key = r.id + ':' + i;
        out.push({ key, roomId: r.id, orig: o, vertical, ok,
          label: 'Kamer ' + ((room && room.name) || r.id) + ' \u2014 muur ' + (i + 1),
          position: stagedWallPos(key) !== undefined ? stagedWallPos(key) : (vertical ? w.x0 : w.y0),
          staged: stagedWallPos(key) !== undefined });
      });
    }
    return out;
  }
  function stageWall(opt) {
    if (busy) { setStatus('Bezig\u2026 wacht tot de huidige actie klaar is.', true); return; }
    const w = wallList().find((x) => x.key === wallSel);
    if (!w || !w.ok) return;
    const pos = opt.delta !== undefined ? w.position + opt.delta : snapWall(w.position, opt.position - w.position);
    if (!Number.isInteger(pos) || pos === w.position) return;
    const id = 'wall-' + w.key;
    if (staging.items().some((e) => e.id === id)) staging.remove(id);
    staging.add({ id, kind: 'wall_move', payload: { room: w.roomId, wall: w.orig, position: pos },
      label: w.label + ': ' + (w.vertical ? 'x' : 'y') + ' \u2192 ' + pos + ' mm' });
    refresh(); drawWalls();
  }
  function drawWalls() {
    panels.renderWalls(document.getElementById('wall-box'), {
      walls: wallList(), selKey: wallSel,
      onSelect: (k) => { wallSel = k; drawWalls(); },
      onMove: stageWall,
      onReset: () => {
        if (busy) { setStatus('Bezig\u2026 wacht tot de huidige actie klaar is.', true); return; }
        staging.items().filter((e) => e.kind === 'wall_move').forEach((e) => staging.remove(e.id)); // the reset supersedes them
        staging.items().filter((e) => e.kind === 'wall_reset').forEach((e) => staging.remove(e.id));
        staging.add({ id: 'wall-reset', kind: 'wall_reset', payload: {}, label: 'Muren resetten' });
        refresh();
      },
    });
  }
  drawBackup(); drawFloor(); drawWalls();

  // --- destructive ops: immediate (never staged), each preceded by a fresh live frame and a backup (backend) ---
  const form = {
    confirm: {}, mergeFirst: null, mergeSel: [], mergeNoBackup: false,
    splitRoom: null, splitLine: null, splitNoBackup: false,
    restoreName: null, tempAction: 'save', mappingMode: 'fast',
  };
  const mapName = () => map.name || ('Map ' + map.map_id);
  function drawDestructive() {
    const ids = (map.rooms || []).map((r) => r.id);
    if (!ids.includes(form.mergeFirst)) form.mergeFirst = ids.length ? ids[0] : null;
    if (!ids.includes(form.splitRoom)) form.splitRoom = ids.length ? ids[0] : null;
    form.mergeSel = form.mergeSel.filter((x) => ids.includes(x) && x !== form.mergeFirst);
    const archives = ((vault.entries || []).filter((e) => e.kind === 'archive' && e.map_id === map.map_id));
    if (!archives.some((e) => e.name === form.restoreName)) form.restoreName = archives.length ? archives[0].name : null;
    panels.renderDestructive(document.getElementById('destructive'), {
      enabled: map.destructive_enabled === true, busy, rooms: map.rooms || [], mapName: mapName(), form,
      archives, splitMode: tool === SPLIT_TOOL,
    }, {
      redraw: drawDestructive,
      onMode: (on) => { tool = on ? SPLIT_TOOL : 'select'; drawRail(); drawDestructive(); },
      run: runDestructive,
    });
  }
  // Ask the robot for a fresh map frame and wait up to ~10 s for it (class X preflight reads the newest frame).
  // Failures are not fatal here: the add-on's own checks decide and their text is shown.
  async function freshFrame() {
    let before = null;
    try { const m0 = await api.getMap(); before = m0 ? m0.live_frame_id : null; } catch { before = map.live_frame_id; }
    try { await api.requestMap(); } catch { return; }
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const m = await api.getMap().catch(() => null);
      if (m && m.live_frame_id != null && m.live_frame_id !== before) return;
    }
  }
  function buildOp(op) {
    const c = (form.confirm[op] || '');
    const need = () => { if (!c) throw new Error('Typ eerst de naam ter bevestiging.'); };
    need();
    const id = map.map_id;
    if (op === 'merge') {
      const rooms = [form.mergeFirst, ...form.mergeSel];
      if (form.mergeFirst == null || rooms.length < 2 || rooms.length > 20) throw new Error('Kies 1 tot 19 extra kamers naast de eerste.');
      const body = { map_id: id, rooms, confirm: c };
      if (form.mergeNoBackup) body.no_backup = true;
      return { kind: 'x_merge', body, label: 'Samenvoegen' };
    }
    if (op === 'split') {
      if (form.splitRoom == null) throw new Error('Kies een kamer.');
      if (!form.splitLine) throw new Error('Teken eerst een splitslijn.');
      const body = { map_id: id, room: form.splitRoom, line: form.splitLine, confirm: c };
      if (form.splitNoBackup) body.no_backup = true;
      return { kind: 'x_split', body, label: 'Splitsen' };
    }
    if (op === 'delete') return { kind: 'x_delete', body: { map_id: id, confirm: c }, label: 'Kaart verwijderen' };
    if (op === 'restore') {
      if (!form.restoreName) throw new Error('Kies een backup.');
      return { kind: 'x_restore', body: { map_id: id, name: form.restoreName, confirm: c }, label: 'Herstellen' };
    }
    if (op === 'temp') {
      const body = { action: form.tempAction, confirm: c };
      if (form.tempAction === 'replace') body.map_id = id;
      return { kind: 'x_temp', body, label: 'Tijdelijke kaart' };
    }
    if (op === 'mapping') return { kind: 'x_mapping', body: { mode: form.mappingMode, confirm: c }, label: 'Opnieuw mappen' };
    throw new Error('onbekende actie ' + op);
  }
  async function runDestructive(op) {
    if (busy) return;
    let spec;
    try { spec = buildOp(op); } catch (e) { setStatus(errMsg(e), true); return; }
    busy = true; refresh(); drawDestructive();
    const sig0 = mapSig(map);
    try {
      setStatus(spec.label + ': verse kaart opvragen\u2026');
      await freshFrame();
      setStatus(spec.label + ': bezig (backup + uitvoeren), even geduld\u2026');
      await api.send({ kind: spec.kind, body: spec.body });
      form.confirm[op] = '';
      setStatus(spec.label + ' verstuurd. Wachten op de nieuwe kaart\u2026');
      const m = await waitForMapChange(sig0, 1, op === 'delete');
      if (m && m.map === false) {
        locked = true; staging = createStaging(map);
        overlay.replaceChildren();
        showNoMap(m);
        setStatus(spec.label + ' klaar: er is geen kaart meer.');
      } else if (m && mapSig(m) !== sig0) {
        map = m; t = makeTransform(m); staging = createStaging(m);
        renderMap(overlay, m, t, rmOpts);
        if (title) title.textContent = 'Kaart \u2014 ' + (m.name || ('Map ' + m.map_id));
        setStatus(spec.label + ' klaar.');
      } else {
        staleReload(spec.label + ': kon niet bevestigen dat de robot de kaart bijwerkte \u2014 ververs de pagina (wordt automatisch herladen).');
      }
    } catch (e) {
      setStatus(spec.label + ' mislukt: ' + errMsg(e), true);
    } finally {
      if (!locked) busy = false;
      tool = 'select'; drawRail();
      form.splitLine = null; renderPending(overlay, null, coords);
      refresh();
      drawWalls(); drawBackup(); drawFloor(); drawRoomPanel(); drawActiveMap(); drawDestructive();
    }
  }

  installTools(overlay, {
    coords, getBusy, staging: { add: (e) => staging.add(e), remove: (id) => staging.remove(id), items: () => staging.items() },
    onChange: refresh, getTool: () => tool, getOpts: () => itemOpts, getFurniture: () => map.furniture,
    onSplit: (box) => {
      if (busy) return;
      form.splitLine = box; tool = 'select'; drawRail(); drawDestructive();
      renderPending(overlay, { kind: 'line', box }, coords); // stays until the next drag or a map redraw
    },
  });
  drawRail();
  refresh();
  drawRoomPanel();
  drawActiveMap();
  drawDestructive();
}

// a signature of the edit-relevant parts of a map; changes when an applied edit lands in /9.
// Excludes robot/live position, which change on their own and would be false positives.
function mapSig(m) {
  if (!m) return '';
  return JSON.stringify([m.lists, m.rooms, m.walls, m.no_go, m.no_mop, m.floor_plan, m.carpets, m.furniture, m.name, m.rotation]);
}

function showNoMap(map) {
  const reason = (map && map.reason) || 'De robot heeft nog geen opgeslagen kaart gestuurd.';
  const msg = document.getElementById('map-message');
  if (!msg) return;
  msg.innerHTML = '<div class="ov-card crit"><span class="badge">geen kaart &middot; #12</span>'
    + '<h3>Nog geen kaart</h3><p>' + escapeHtml(reason)
    + '</p><p class="mini">Start eenmalig een korte clean en stuur de robot terug naar het dock, '
    + 'daarna verschijnt de kaart.</p></div>';
  msg.hidden = false;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

boot().catch((e) => showMessage('<pre>' + escapeHtml(e && e.stack ? e.stack : String(e)) + '</pre>'));
