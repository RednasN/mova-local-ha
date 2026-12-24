# Mova Glass Card — Multi-floor Auto-plan + Cleaning Path — Design Spec

Date: 2026-12-24
Status: design approved, pending user review of this spec
Subject: make `custom:mova-glass-card` auto-load the plan of the active map (multi-floor), and show the robot's cleaning path + what has been cleaned (live and past runs). Inspired by upstream PR #60.

## 1. Problem

- The card's `plan:` property is static. The user regenerates it by hand each time:
  ```
  curl -s http://127.0.0.1:8099/api/map  > api_map.json
  curl -s http://127.0.0.1:8099/api/rooms > api_rooms.json
  python3 ./export_plan.py api_map.json api_rooms.json > plan.json
  ```
  then pastes `plan.json` into the card. It does not follow the active map and does not handle multiple floors.
- The card shows no cleaning path and no "what has been cleaned" — the user wants to see where the robot is during a run and what is already done (like the PR #60 screenshot: white serpentine sweep lines, a robot marker, obstacle pins, on the realistic floor plan).

## 2. Goal and constraints

Extend the existing `mova-glass-card` so it:
1. Loads the plan of the **active** map automatically (no manual export), caches it per `map_id`, and supports switching floors.
2. Draws the **cleaning path** (sweep line + robot + obstacles) live during a run and for past runs, in the card's own native style (white serpentine on the realistic plan — see the PR #60 render).

Decisions (made during brainstorming):
- **Build on PR #60**, which already implements the `tr` path decoder, `/api/map/path`, a `live_path` camera attribute, and card 0.1.31. Do **not** re-implement the path decoder. (spec §3, research proposal.)
- **Verify `tr` on the user's Dreame L40s first** (a spike). PR #60 was tested on a MOVA S70 (`mova.vacuum.r5769a`); the `tr` units and step letters may differ. This is risk R1 and the first task.
- **The card cannot fetch `api/map` directly** — the add-on only answers peer classes loopback, `ha`, and ingress. Data reaches the card through a HA **`rest_command`** (as PR #60 does), which works remotely and needs no port exposure.
- **Extend the existing card**, not a new one, so the user keeps their dashboard config.
- **Server-builds the plan**: move `export_plan.py`'s logic into the add-on (`plan.py`) and serve a plan per `map_id`, so the plan is a single source of truth and available for every saved map.

Out of scope: a new card; changing the card's photorealistic rendering (that already exists and is the card's job — we only feed it data + add the path layer).

## 3. Architecture

```
Add-on (fork)                         Home Assistant             Card (mova-glass-card, extended)
  plan.py  ── build plan per map_id     rest_command:             _loadPlan(active map_id), cache per map
  GET /api/map/plan?map_id=N              mova_map_plan  ───────►  floor chip follows the active/selected map
  GET /api/map/plans (all maps)                                   per-room config keyed per map_id
  GET /api/map/path (cursor)  ─────►      mova_map_path  ───────►  path layer (SVG): live + history
  live_path attribute (≈40 pts)  ───────────────────────────────► zero-setup live trail
  tr decoder (from PR #60, verified)                              cleaned rooms from completed_segments
```

- The card watches `camera.<P>_map` attributes `map_id` and `updated_at`. On a `map_id` change it loads that map's plan (via the rest_command) and rebuilds; on `updated_at` change (same map) it re-fetches so geometry edits show. The static `plan:` stays as a manual override/fallback.
- During a run the card uses the `live_path` attribute for an immediate trail (no rest_command needed) and polls `/api/map/path` (with a cursor) for the full path.

## 4. Components

**Add-on (Python):**
- `mova_local/plan.py` — the `export()` logic from `card/export_plan.py`, reusing `mapdata.from_frame` + `mapimg.build` for any saved-map entry. `card/export_plan.py` becomes a thin CLI wrapper.
- `GET /api/map/plan?map_id=N` (peer `ha`) — the plan for one saved map (default: the selected map); `GET /api/map/plans` — `{selected, plans:{id:plan}}`. Cached on the `/9` stat key like `_map`.
- `GET /api/map/active` (peer `ha`) — a **lightweight** endpoint the card polls to know the active map and the floor list without pulling a whole plan: `{selected: <map_id>, name, updated_at, maps:[{map_id, name, selected}]}`. The card reads this (or the `camera.<P>_map` `map_id`/`updated_at` attributes, which HA pushes for free) to build the floor chip and to decide when to re-fetch `/api/map/plan?map_id`.
- Path, from PR #60 (after R1): `GET /api/map/path` (cursor + `?track=<n>` for a past clean) and the `live_path` camera attribute, plus the `tr` decoder in `forward.py`/`mapdata`. Also `blocked`/`carpet` fields PR #60 adds to `/api/map`.

**Home Assistant:**
- `rest_command.mova_map_plan` and `rest_command.mova_map_path` in `docs/ha/` (the user installs them once). The card calls them with `callService(..., returnResponse)` — the pattern the card already uses for audio.

**Card (`card/mova-glass-card.js`):**
- `_loadPlan(map_id)` — fetch + cache the plan per map; trigger on `map_id`/`updated_at` change; turn the "Plan out of date" banner into a transient loading state.
- A floor-selector chip listing the maps; selecting a non-active floor shows that map's plan (robot marker hidden on a non-active floor, since live position is only valid on the active map).
- A path SVG layer in the plan's millimetre coordinates (no transform needed): white sweep line, robot marker, obstacle pins; reset when `map_id` changes or a new task opens.
- Per-room config (`room_names`, `label_points`, `fixtures`, `hide_furniture`) keyed per `map_id`, since room ids repeat across maps.

## 5. Render target

Match the card's **native** look (the PR #60 screenshot): the realistic floor plan is the card's existing rendering; we add the **white serpentine sweep path**, the **robot marker**, **obstacle pins**, and shade **cleaned rooms** from `completed_segments`. "Live-combi" (path + robot + obstacles over the plan) is the default. The schematic multi-style mockup (artifact) was only to choose the data layers; the card renders them in its own style.

## 6. Data flow

1. Load / floor switch: card reads `camera.<P>_map` `map_id` → if changed, `rest_command` `mova_map_plan` → rebuild model → render plan.
2. During a run (`vacuum` state cleaning): draw `live_path` (attribute) each update; poll `mova_map_path` with the cursor for the full path; shade rooms from `completed_segments`/`pending_segments`.
3. New task / map change: clear the path layer.

## 7. Risks and open questions

- **R1 — `tr` on the Dreame L40s (highest).** Units and step letters are unverified on this model. First task is a spike: read the live `tr` tail key from the user's robot during a short clean, confirm the decoded path matches the real route, before trusting PR #60's decoder. If it differs, adapt the decoder; zones/plan work regardless.
- **R2 — PR #60 vs the `phase1-editor` branch.** PR #60 edits `ui/map.py`, `export_plan.py`, `mapdata.py`, `discovery.py`, `card/*` — files the Phase-1 editor branch also changed. Cherry-pick the path pieces onto our branch and resolve conflicts, rather than merging the whole PR blind.
- **R3 — recorder cost of `live_path`.** The camera attribute changes every ~2 s during a run. PR #60 weighed this; if it bloats the recorder, exclude the attribute from the recorder or keep the path to the rest_command only.
- **R4 — per-map config.** Room ids repeat across maps; the card's config keys must become per-`map_id` or edits mis-apply after a floor switch.
- **R5 — card fetch path.** Confirm the `rest_command` + `callService(returnResponse)` round-trip works for a plan payload the size of a floor (it already works for audio commands).

## 8. Testing approach

- R1 spike: capture `tr` on the L40s, decode, overlay on the plan, eyeball against the real run.
- Add-on: `plan.py` parity with `export_plan.py` (reuse `export_plan --self-check` / `tests/test_ui_map.py`); `/api/map/plan?map_id` returns each saved map's plan.
- Card: plan auto-loads on `map_id` change; floor chip switches; path layer draws from `live_path` + `/api/map/path`; cleaned-room shading from `completed_segments`.
- Manual on the robot: run a clean, watch the live path + cleaned rooms; switch floors (if a second map exists); open a past run.

## 9. First concrete steps (for the plan)

1. **R1 spike:** read the live `tr` tail key from the L40s during a short clean, decode it, and overlay it on the plan to verify units + step letters. Record the finding — a raw `tr` sample, the decoded path, and the decision (adopt PR #60's decoder as-is, or adapt it, and how) — in `docs/superpowers/reference/mova-tr-path-r1.md`, mirroring the editor's `mova-layout-r1.md`. Nothing downstream is built on the path until this doc says the decoder is correct for this robot.
2. Cherry-pick PR #60's path pieces onto `phase1-editor` (or a new branch off it); resolve conflicts with the editor changes.
3. Add `plan.py` + `/api/map/plan` (+ `/plans`); make `export_plan.py` a wrapper.
4. Add the `rest_command`s in `docs/ha/`.
5. Extend the card: `_loadPlan` by active `map_id`, cache per map, floor chip, per-map config, path layer (live + history), reset on map/task change.
6. Update README + `docs/ha/`; fix the stale `tools/export_plan.py` hint.
