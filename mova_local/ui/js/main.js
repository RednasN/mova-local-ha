// main.js — bootstrap. View-only first cut: load the map, render it, handle #12 and errors.
// Tools, staging and panels are wired in later tasks.
import { createApi } from './api.js';
import { makeTransform } from './coords.js';
import { renderMap } from './render.js';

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
  const t = makeTransform(map);
  renderMap(overlay, map, t); // render draws the map image into the SVG and crops to content
  if (title) title.textContent = 'Kaart — ' + (map.name || ('Map ' + map.map_id));
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

boot().catch((e) => showMessage('<pre>' + escapeHtml(e && e.stack ? e.stack : String(e)) + '</pre>'));
