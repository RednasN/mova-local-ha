# Task 1 report — capture + port PR #60's path pieces onto `phase1-editor`

Status: **DONE_WITH_CONCERNS** (all path work green; pre-existing editor/environment test failures remain, see
"Pre-existing failures"). Steps 1–3 complete. Step 4 (deploy/live verify) intentionally NOT done — controller's.

## Step 1 — enumeration
Written to `docs/superpowers/reference/pr60-path-pieces.md`. Key finding: **PR #60 bundles two independent
features** — (1) the cleaning path (our scope) and (2) carpet / floor-plan map rendering
(`mapimg.carpet_cells`, layout-C-reads-as-A, `blocked()`, `carpets_found`). They are cleanly separable (the path
code has no carpet dependency). Per the brief ("ui/map.py path parts only"), the carpet bundle is **deferred**
(it is neither path nor card-export). Card files (`card/*`) deferred to a later milestone.

## Step 2 — what was ported

Applied cleanly with `git apply` (no conflicts — the editor rebuild did **not** touch these files):
- `mova_local/forward.py` (full +262): `parse_path`/`encode_path`/`_kind`/`_pass_of`/`_chunk`/`path_scale`/
  `_simplify`/`thin_path`/`history_track`/`laser_obstacles`; `_collect` rewrite; `_trim`; `_watch_task`;
  `path_view`; `scale`; `on_event`; `_load`; ctor `cache` arg; `PATH_POINTS`/`TAIL_POINTS`/`OBSTACLES_MAX`/
  `TRACK_POINTS`/`PASS_GAP`/`STARTS`/`_TOKEN`. Ported **unchanged in behaviour** per the R1 "adopt as-is" decision.
- `mova_local/discovery.py` (full): `live_path = forward.path_view(tail=TAIL_POINTS)` camera attribute.
- `mova_local/__main__.py` (full): `Forward(..., robot.cache)`; `robot.on_event(forward.on_event)`;
  `MapPage(..., forward, app_gallery)` in both the `_extra_robot` and `start` wirings. Confirmed `app_gallery`
  (walrus-bound at the provider list) is in scope before `MapPage`.
- `mova_local/cloud_api.py` (full): a relayed start 2/1 no longer clears the path (`_watch_task` does); 6/1 kept.
- `mova_local/gallery.py` (full): `history_list` → 4-tuple (`{piid: value}`); new `history()` for the `track=` route.
- `docs/ha/mova_map_path.yaml` (new), `THIRD_PARTY_NOTICES.md`, `docs/PROTOCOL.md`, `docs/RULES.md` — path hunks.

Hand-merged / partial (carpet hunks dropped):
- `mova_local/ui/map.py` — **the one real merge.** The editor added a `/js/*.js` route glob in `__init__`; PR #60
  adds the `/api/map/path` route in the same dict. Kept **both**: the glob loop is preserved and the new route
  added to the literal. Ported only the path parts: `import re`, `import urllib.parse`,
  `from ..forward import history_track`; `__init__(..., forward=None, gallery=None)` + `self._forward/_gallery`;
  the `GET /api/map/path` route; `_path` + `_track`; the path docstring/Wiring line. **Dropped** (carpet, deferred):
  `import math`, `blocked()`, `cell_runs()`, the `_map` additions (`blocked=`, `carpet=`, `carpets_found=`), and
  the carpet docstring keys. Net effect: `GET /api/map` keeps its current shape — internally consistent.
- `docs/ENTITIES.md` — ported the 3 path hunks (path/`laser_obstacle` table rows, `live_path` attribute row, the
  new **§6.7** section); dropped the §6.3 "C tail with borders in bit 7 reads as A" carpet paragraph.

Ported path tests:
- `tests/test_forward.py` (full +206): all new tests are path (parse/encode round-trip, `_watch_task` reset &
  mop-pass, `_trim`, since/tail cursor, obstacles, thinning).
- `tests/test_discovery_map.py` (full): `test_live_path_attribute_carries_the_newest_points`.
- `tests/test_ui_map.py` — ported `test_provider_shape` route add, `get_path`, `test_api_map_path_query`,
  `test_past_cleans_come_from_the_robots_history_maps`. Dropped the carpet tests (`import mapimg`,
  `carpet`/`carpets_found` geometry assertion, `test_blocked_cells_...`, `test_a_c_tail_...`,
  `test_carpet_cells_of_each_layout`) with the deferred feature.

Dependencies verified present on this branch: `entities.task_open/on_dock/mode/num`; `frames.Frame` has
`left/top/grid_size/width/height/map_id/frame_id`; `gallery.Gallery(store, saved_map_file, request_photos)`;
`test_gallery.frame(map_id=, tail=)`. No behaviour adaptation was needed beyond dropping the carpet hunks.

## Conflicts resolved
Only one: `ui/map.py` `__init__` — editor's `/js/*.js` glob vs PR #60's `/api/map/path` route. Resolved by keeping
both (route literal gets the new entry; the glob loop is untouched). Every other path file matched PR #60's
upstream base verbatim, so `git apply` applied them with zero conflicts.

## Step 3 — build + tests
- `tools/release.sh` re-ran root→addon; `diff -rq mova_local/ addon/mova_local/` (excl. tests/pycache) = **IN SYNC**.
- Command: `cd /Users/sandernijhof/Downloads/Test/mova-local-ha && python3 -m pytest tests/ -q`
  (run via a venv's python because this host had no `pytest`; the package is pure-stdlib so no other deps).
- **Full suite (my changes): `24 failed, 4121 passed, 65 skipped in 222.63s`.**
  **Baseline (pristine HEAD, before my changes): `23 failed, 4106 passed, 65 skipped`.**
  So my changes add **+15 passed** (the new path tests) and the path-related targeted suites are fully green:
  - `tests/test_forward.py tests/test_discovery_map.py tests/test_addon_packaging.py tests/test_main.py
    tests/test_cloud_api.py tests/test_gallery.py tests/test_discovery_all.py` → **179 passed, 1 skipped**
    (the skip is a 3.13-only add-on build check, not parity).
  - `tests/test_addon_packaging.py` (parity) → **21 passed, 1 skipped**.
  - The two new `test_ui_map.py` path tests → **2 passed**.

## Pre-existing failures (NOT introduced by this task — proven)
The full-suite failures are all pre-existing on `phase1-editor` and unrelated to the path:
- **`tests/test_ui_map.py` — 10 failures** (`test_provider_shape`, `test_html_references_only_its_own_assets`,
  `test_buttons_...`, `test_map_is_not_colour_only`, `test_confirm_inputs_...`, `test_shortcut_delete_...`,
  `test_merge_...`, `test_every_id_...`, `test_x_panel_...`, `test_no_inline_secret[map.css]`). The editor
  rebuild changed the map HTML/CSS/JS and route set but did not update these tests. **Identical set on baseline.**
  `test_provider_shape` fails on the editor's `/js/*.js` glob routes (my `/api/map/path` addition to its expected
  dict is correct but does not fix the glob mismatch).
- **`tests/test_gateway.py` — 13 failures** and **`tests/test_robot.py::test_a_failed_poll...` — 1 failure**.
  Environment/timing (the hub's TLS-PSK self-test needs Python 3.13; this host is 3.12; plus gateway port-bind
  races). Run in **isolation** these two files give **14 failed on BOTH baseline and my tree — identical** —
  proving my changes do not touch them. The 23↔24 full-suite wobble is ordering flakiness among these
  environment tests, not the path code.

## Commits (both trees together, on `phase1-editor`)
See the return message for the short hashes.

## Open concerns / what Step 4 (controller) must verify live
1. **`GET /api/map/path` returns points during a clean** and the **`live_path`** attribute appears on
   `camera.<P>_map` on the real L40s. (Unit-tested here; not yet exercised against the robot.)
2. **Mop pass (`M`/`W`) path behaviour is unverified on the L40s** (R1 ran sweep-only). `_watch_task`'s two-task
   "mopping after sweeping" split and the `P2,0` pass mark depend on cache keys 4.7/4.23/4.2/3.2 and event 4.1
   piid 13 on this model — confirm with the mop attached (R1 caveat; M5 manual testing).
3. **`path_scale` k=1 vs k=10** — R1 confirmed k=1 on this robot; the served `k` should stay 1. Sanity-check it in
   the live `/api/map/path` response.
4. **History maps / past cleans** (`track=`) — depends on the robot uploading per-record history maps (piid 9)
   whose tail carries `tr`; observed on a MOVA S70, unverified on the L40s. Low priority for M1.
5. The **pre-existing `test_ui_map.py` editor failures** are a separate branch problem (not path); flagged so they
   are not mistaken for path regressions. Consider a follow-up to realign those tests with the rebuilt map page.
