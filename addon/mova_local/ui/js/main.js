// main.js — bootstrap. View-only first cut: load the map, render it, handle #12 and errors.
import { createApi } from './api.js?v=2';
import { makeTransform } from './coords.js?v=2';
import { renderMap, renderStaged } from './render.js?v=2';
import { createStaging } from './staging.js?v=2';
import { runQueue } from './queue.js?v=2';
import { installTools } from './tools.js?v=2';
import * as panels from './panels.js?v=2';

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
    const reason = (map && map.reason) || 'De robot heeft nog geen opgeslagen kaart gestuurd.';
    showMessage('<div class="ov-card crit"><span class="badge">geen kaart &middot; #12</span>'
      + '<h3>Nog geen kaart</h3><p>' + escapeHtml(reason)
      + '</p><p class="mini">Start eenmalig een korte clean en stuur de robot terug naar het dock, '
      + 'daarna verschijnt de kaart.</p></div>');
    return;
  }

  clearMessage();
  let t = makeTransform(map);
  renderMap(overlay, map, t); // render draws the map image into the SVG and crops to content
  if (title) title.textContent = 'Kaart \u2014 ' + (map.name || ('Map ' + map.map_id));

  const railEl = document.getElementById('tool-rail');
  const stagingEl = document.getElementById('staging');
  const headEl = document.getElementById('staging-head');
  const statusEl = document.getElementById('status');

  let staging = createStaging(map);
  let tool = 'no_go';
  let busy = false;
  // installTools reads the transform through this proxy so it follows refreshes after apply.
  const coords = { mmToPx: (p) => t.mmToPx(p), pxToMm: (p) => t.pxToMm(p) };

  function drawRail() { panels.renderToolRail(railEl, { onPick: (k) => { tool = k; drawRail(); }, active: tool }); }
  function drawStaged() { renderStaged(overlay, staging.items(), t); }
  function refresh() { drawStaging(); drawStaged(); }
  function drawStaging() {
    panels.renderStaging(stagingEl, headEl, staging.items(), {
      busy,
      onApply: apply,
      onUndo: () => { staging.undo(); refresh(); },
      onRemove: (id) => { staging.remove(id); refresh(); },
    });
  }

  // After an edit is sent, the robot re-uploads its saved map a moment later. Poll api/map
  // until the edit-relevant fields change (or a 2-minute cap), so we never reload a stale map.
  async function waitForMapChange(sig0, total) {
    const deadline = Date.now() + 120000;
    let last = null, attempt = 0;
    for (;;) {
      const m = await api.getMap().catch(() => null);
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

  async function apply() {
    const items = staging.items();
    if (!items.length || busy) return;
    busy = true; drawStaging();
    const sig0 = mapSig(map);
    try {
      const kinds = [...new Set(items.map((e) => e.kind))];
      const edits = kinds.map((kind) => ({ kind, body: staging.buildBody(kind) }));
      const res = await runQueue(edits, { api, report: (s) => panels.renderStatus(statusEl, s) });
      if (res.done) {
        const m = await waitForMapChange(sig0, edits.length);
        if (m && m.map !== false) {
          map = m; t = makeTransform(m);
          renderMap(overlay, m, t);
          staging = createStaging(m);
        } else {
          staging = createStaging(map);
        }
        panels.renderStatus(statusEl, { phase: 'done', index: edits.length, total: edits.length });
      }
      // on failure the staged edits are kept so the user can retry; the status panel shows the error
    } catch (e) {
      panels.renderStatus(statusEl, { phase: 'error', index: 0, total: 1, error: e });
    } finally {
      busy = false; refresh();
    }
  }

  installTools(overlay, {
    coords, staging: { add: (e) => staging.add(e) }, onChange: refresh, getTool: () => tool,
  });
  drawRail();
  refresh();
}

// a signature of the edit-relevant parts of a map; changes when an applied edit lands in /9.
// Excludes robot/live position, which change on their own and would be false positives.
function mapSig(m) {
  if (!m) return '';
  return JSON.stringify([m.lists, m.rooms, m.walls, m.no_go, m.no_mop, m.floor_plan, m.carpets, m.furniture]);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

boot().catch((e) => showMessage('<pre>' + escapeHtml(e && e.stack ? e.stack : String(e)) + '</pre>'));
