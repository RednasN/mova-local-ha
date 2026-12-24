# Mova Map Editor Redesign — Design Spec

Date: 2026-12-24
Status: design approved, pending user review of this spec
Subject: frontend redesign of the map editor in the `JustAnotherPU/mova-local-ha` Home Assistant add-on (Mova V50 / Dreame local control)

## 1. Problem

The add-on's built-in map editor (reached via "Open the map editor", served by the add-on at `/map` through HA ingress) is hard to use. Verified pain points, confirmed against the real source:

- A mode-select must be switched for every single shape.
- Room actions and wall moves post to the robot immediately on each click; no overview before committing.
- Walls are moved via a dropdown plus millimetre entry or ±10 cm buttons, not by dragging.
- After an edit the next one is refused for up to ~2 minutes while the robot re-uploads its map, with no progress shown.
- Some clicks appear to do nothing: the backend returns HTTP 409 (too soon, or no saved map yet) and the current UI swallows it silently.

## 2. Goal and constraints

Build a durable, much better map editor that the user maintains themselves.

- **Install reality:** the add-on was installed from the store/repo URL, so its code lives inside a Docker image. In-place edits do not persist across rebuilds/updates.
- **Delivery (decided):** fork the repo, run it as a **local add-on** in `/addons/`. The user owns and maintains the fork and merges upstream backend fixes manually.
- **Ambition (decided):** full frontend ownership (Approach A). Replace the editor frontend; keep the backend's robot-protocol core.
- **Page scope (decided):** rebuild the whole `/map` page, **phased**. Phase 1 = map drawing, zones, objects, rooms (the actual pain). Phase 2 = the page's other sections (shortcuts, cruise schedules, do-not-disturb) restyled to match. The `/map` page is the add-on's full control page, not only a map editor.
- **Backend (decided):** backend changes are allowed where they make the result better, but the **robot-protocol core stays untouched** except for bugfixes (6/2 JSON edits, tickets R13/R14, vault backups, `freshFrame()` polling, `_r_edit` freshness gate). Finding: the core UX improvements need **no backend change** — the queue and status run purely in the new frontend on existing endpoints.

## 3. Architecture

```
Frontend (new, user-owned)            Backend (kept as-is)
  main.js   — orchestration             web.py / map.py  — HTTP routes
  api.js    — all fetch to endpoints →  api/map, api/mapedit/*, api/undo, api/rooms/*
  render.js — <img> + SVG overlay       api/map/request, api/mapvault/*
  tools.js  — tool state + drawing      ----------------------------------
  panels.js — rooms / walls / staging   robot-protocol core — UNCHANGED
  coords.js — mm <-> pixel              (action 6/2, tickets, vault, freshFrame,
  map.css   — styling                    _r_edit 120s freshness gate)
```

Principle: each module has one job and a clear interface, testable in isolation. `api.js` is the only module that knows endpoint URLs and bodies, so any backend change touches one file. The stable contract is the add-on's **HTTP API**, not the old frontend code. Because the user controls the pinned backend version in their fork, the endpoint contract is stable for them.

## 4. Verified behaviour the design relies on

Confirmed verbatim in `map.js`, `map.py`, `mapedit.py`, `mapdata.py`, `guard.py`.

- **Staging today is partial.** Zones, thresholds, curtains, low-lying, carpets, furniture stage locally then batch on a Send button. Every room action, wall move, map select/rename, undo, backup, and destructive op posts immediately. The redesign stages **everything** (rooms and walls included) into one list.
- **No status/progress polling exists** in the frontend. Only destructive ops run `freshFrame()`: POST `api/map/request`, then poll `api/map` up to 10× at 1 s for a `live_frame_id` change, then fire the destructive route.
- **The ~2-minute wait is backend-enforced.** `_r_edit` returns HTTP 409 ("waiting for the robot to upload the edited map") while `/9` has not refreshed and less than `STALE_AFTER = 120 s` has passed. The design's queue is driven off this 409 plus the `live_frame_id` change — no new backend state needed.
- **Full-list semantics.** Zones/thresholds/curtains/low-lying/furniture send the whole list for each named kind (full replacement). Carpets are add/remove by id. The staging list is the source of truth and is sent as a full list.
- **Undo.** POST `api/mapedit/undo {}` undoes only the newest edit via a stored inverse. A class-X (merge/split) op sets a barrier; everything before it is sealed and cannot be undone. No hard stack limit.

## 5. Feature set (complete, verified against `map.html` / `map.js` / `mapedit.py` / `rooms.py` / `shortcuts.py` / `cruise.py`)

All existing functions are kept. The redesign reorganises them; it adds no robot capability and removes none. Every control below is a shipped, user-facing control on the `/map` page. Phase marks which rebuild stage owns it.

### Phase 1 — map, zones, objects, rooms

- **Markers / zones** (staged, full-list): no-go, no-mop, virtual wall, threshold (passable / impassable), ramp, curtain line, low-lying area. Endpoints `api/mapedit/zones | thresholds | curtains | low_lying`.
- **Objects:** carpet add/remove (rect/ellipse, type, tassels, tassel length) and carpet cleanset (`api/mapedit/carpets`, `.../carpets/cleanset`); furniture add/move/rotate/nudge/remove (`api/mapedit/furniture`, shown only when the map carries furniture data).
- **Floor plan:** move wall (one per send today), reset walls (`api/mapedit/floor_plan/wall | reset`).
- **Rooms (non-destructive):** rename, type, hide/show, cleaning order, per-room settings (suction, water, passes, mode, route, mop water, mop effect, mop temp — needs customised cleaning 4.26 on, else 409), floor material + wood direction. Endpoints `api/mapedit/room/rename | type | hidden` and `api/rooms/order | settings | floor`.
- **Rooms (destructive, behind `map_destructive`, typed-name confirm + one-use ticket, vault backup first):** merge, split, delete map, temporary map (save/discard/replace), re-mapping (fast/clean), restore backup. Endpoints `api/mapedit/x/merge | split | delete | temp | mapping | restore`. Docs mark delete / temporary-map / mapping **not tested live** — treat with care; merge/split passed live 06/12.
- **Map level:** select active map, rename, rotate, backup (+ read-only backup list), undo (+ read-only edit list). Endpoints `api/mapedit/select | map/rename | map/rotate`, `api/mapvault/backup`, `api/mapedit/undo`.
- **Multi-floor on/off toggle** (`api/mapedit/multi_floor` read, `api/mapedit/x/multi_floor` write; off only when exactly one map is saved). Required because delete / mapping / editing non-active maps depend on it.

### Phase 2 — the page's other sections

- **Shortcuts** (`#h-shortcuts`, `shortcuts.py`): list, show tasks, run, create, edit ticked rooms, rename, pin/unpin, delete (ingress, typed name). Endpoints `api/shortcuts[/tasks|run|create|edit|rename|pin|delete]`.
- **Cruise schedules** (`#h-cruise`, `cruise.py`, robot property 8.5): points clicked on the map (max 20), create with time/days/enabled, enable/disable, delete. Endpoints `api/cruise[/create|enable|delete]`.
- **Do Not Disturb** (`#h-dnd`, `settings.py`): add / edit / delete DND periods. Endpoint `api/settings/dnd`.

### Not needed / not user-facing

- **Backend-only routes with no UI:** `api/mapedit/router` (router/signal position, tail key `wrp`), `api/mapedit/carpets/masks`, `api/rooms/order/clear`. Not rebuilt unless a reason appears.
- **No "draw a new room from scratch."** Rooms come from the robot's segmentation; add a room by **splitting** an existing one, remove one by **merging**. The design does not invent an add-room tool.
- The `ENTITIES.md` note that the *integration's* HA services (map edit, zones, room rename, restore) "go away" concerns HA `vacuum.*` services, **not** this page — the editor is served by the add-on at `/map` and does not depend on those services.

## 6. Interaction model

- **Tool rail** replaces the mode-select. Pick one tool; it stays active to draw many shapes in a row. Tools grouped: Markers, Floor plan, Rooms (destructive, marked).
- **Everything stages.** Shapes, room edits and wall moves all land in one yellow "to apply" list. Review, remove one, or undo (pop) before sending. Nothing reaches the robot until **Apply**.
- **Wall move by drag.** Grab a wall and drag; the editor snaps to 10 cm steps and clamps to 5 m, producing a valid `position` for `_move_wall`. (Protocol-imposed limits honoured, not exposed as raw inputs.)
- **Apply → queue → status.** The queue sends staged edits in order. On 409 it waits for the `live_frame_id` change and retries the same edit; on any other 4xx it stops, shows which edit failed, and leaves the rest staged. A status bar names the current edit and shows the robot uploading. Destructive items run `freshFrame()` and a typed-name confirm first.
- **Room panel.** One selected room shows name, type, visibility, order, cleaning settings, mop settings, floor — all staged like any other edit.
- **Error surfacing.** Every refusal is shown; nothing fails silently. This removes the "I clicked and nothing happened" class of problem.

## 7. Existing / saved maps

Existing maps are the normal case. Edits operate on the robot's saved maps directly; **no re-mapping is required.** Three real constraints the UI must handle:

1. **Only the selected map is editable.** The robot can hold several saved maps (multi-floor), each with a `map_id`, one selected. Tail edits and destructive ops on another map are refused (409, "select it first"). To edit another map the UI first POSTs `api/mapedit/select` (robot switches in seconds, page reloads). `map_id` is sent in every edit body.
2. **#12 block.** Until the robot uploads its saved-map list (`/9`), every edit is refused (409, "no saved map list yet"). The UI shows a clear state with the documented workaround (start a short clean, dock once) instead of failing silently.
3. **Layout A/B/C — the one shaky area.** Decoding the saved map's pixels decides which rooms the editor sees (so which can be renamed/typed); a wrong layout gives wrong room ids and room edits are refused ("room not on this map"). Zone and wall coordinates come from tail JSON and are **not** affected. The auto-pick lives in `mapimg.py`, which has not been read, so correctness is **unverified**.

Known robot quirks the UI accounts for:
- Room-type undo does not persist (robot restores the old type after the next clean); the real undo is restoring a map backup. UI warns on type edits.
- Per-room settings and cleaning order were observed cleared after a run that included them; UI reads them back and offers to restore.

## 8. Risks and open questions

- **R1 — Layout A/B/C auto-detection (highest).** Must be verified on the user's real map before building the room-identification parts. Mitigation: read `mapimg.py`; run the editor against the user's actual `/9` and confirm room ids match named rooms. Zones/walls can proceed regardless.
- **R2 — Upstream merge cost.** Owning the frontend means upstream frontend changes are ignored; endpoint-contract changes upstream could break `api.js`. Mitigation: pin the backend version in the fork; document the endpoint contract `api.js` depends on.
- **R3 — Destructive ops not fully tested upstream** (delete, temporary map, mapping). Mitigation: keep the typed-name confirm and mandatory vault backup; surface the backup path as the recovery route.
- **R4 — `mapimg.py`, `commands.py`, `discovery.py` not yet read.** Some entity names (e.g. a second saved-map camera) are design-doc only and unconfirmed as shipped; and whether HA exposes `start_shortcut` via `vacuum.send_command` is unverified. Mitigation: read them during planning before relying on them.

### Current bugs the rebuild inherently fixes

Found while inventorying the live code; the new frontend removes them by construction:

- **Duplicate `map-select` id** in `map.html` (the Maps `<select>` and the destructive "Select this map" button share it): changing the dropdown selects a map, and the button reads the wrong dropdown (`#map-pick`), so the wrong map can be selected. `doSelectMap` is also defined twice (the first is dead code).
- **Room edits have no undo.** `api/mapedit/undo` reads only `map_edits.jsonl`; `rooms.py` writes `room_edits.jsonl`, which nothing can undo. The redesign stages room edits like everything else, so pre-send undo (pop) works; post-send room undo needs a backend inverse or is documented as "restore a backup".
- **Silent 409** on too-soon or no-map-yet edits (the "I clicked and nothing happened" report). Surfaced explicitly by the new queue/status.

## 9. Testing approach

- Unit: `coords.js` (mm↔pixel round-trip), wall-drag snapping (10 cm / 5 m clamp), staging list reducer (add/remove/undo, full-list build).
- Contract: `api.js` request bodies against the documented `mapedit.py` route shapes.
- Manual on the real robot: open with `/9` present and absent (#12), edit the active vs an inactive map (select-first), one of each zone kind, a wall drag, a room rename/type, and one destructive op with backup, each read back.
- Verify the layout-detection assumption (R1) on the user's own saved map before trusting room identification.

## 10. First concrete steps (for the plan)

1. Fork `JustAnotherPU/mova-local-ha`; set it up to run as a local add-on in `/addons/`; confirm the unmodified fork builds and serves `/map`.
2. Read `mapimg.py`, `rooms.py`, `commands.py`, `discovery.py`; resolve R1 and R4.
3. Capture the exact endpoint contracts and the mm↔pixel formula verbatim from `map.js` into `api.js` / `coords.js`.
4. Build Phase 1 (map, zones, objects, rooms) module by module behind the existing backend; no backend change unless a specific improvement is justified. Ship and use it before starting Phase 2 (shortcuts, cruise, DND).
