# mova-glass-card

A Lovelace card for a robot run by this add-on: the station with the robot docked or away, the floor plan with tappable rooms, a Drive tab with live video and a joystick, and the care and station state. It is one JavaScript file and one picture, with no build step.

It reads the entities the add-on publishes (`<domain>.<entity_prefix>_<suffix>`), so it works with the `entity_prefix` of any robot the add-on runs, MOVA or Dreame. The station picture is the MOVA V50's whatever the model.

## Install

1. Copy this `card/` folder to `/config/www/mova-glass/`. The card loads `station.png` from the folder it is served from, so keep the two files together.
2. Settings > Dashboards > three-dot menu > Resources > Add resource: URL `/local/mova-glass/mova-glass-card.js?v=0.1.36`, type JavaScript module. Change `?v=` when you update the file, so browsers fetch the new one.
3. Add a card with the YAML from `config.example.yaml`, then replace its `plan` with your own (below).

The browser console shows `MOVA-GLASS-CARD` and its version when it loaded.

Optional parts of the Drive tab:

- Live video needs a camera entity, which the add-on does not create. Make one as in [docs/VIDEO.md §7](../docs/VIDEO.md) and set `camera_entity`.
- Robot sound and talk call `rest_command.mova_listen` and `rest_command.mova_talk`. Add them with the package [docs/ha/mova_drive_audio.yaml](../docs/ha/mova_drive_audio.yaml). Without it, those buttons say "Not set up in Home Assistant".
- The card loads the active map's plan automatically (no manual export) through `rest_command.mova_map_plan` / `mova_map_plans` / `mova_map_active`. Add them with the package [docs/ha/mova_map_plan.yaml](../docs/ha/mova_map_plan.yaml). The cleaning path (live + past runs) uses `rest_command.mova_map_path` from [docs/ha/mova_map_path.yaml](../docs/ha/mova_map_path.yaml). Without these, the card falls back to the static `plan:` below and shows no path.

## Floor plan

The card draws the robot's floor plan. **By default it loads the active map's plan automatically** through the `rest_command.mova_map_plan` package ([docs/ha/mova_map_plan.yaml](../docs/ha/mova_map_plan.yaml)) — no manual export, and it follows the active map across floors and re-draws when you edit the map. Install that package (and restart or reload Home Assistant) and the card fills in on its own.

A static `plan:` in the card config is only an **override/fallback**, for setups without the package or for pinning a specific snapshot. When both are available the auto-loaded plan wins. To build a static `plan:` by hand, run on the add-on host's network:

    curl -s http://127.0.0.1:8099/api/map > api_map.json
    curl -s http://127.0.0.1:8099/api/rooms > api_rooms.json
    python3 card/export_plan.py api_map.json api_rooms.json > plan.json

With the Docker image, run the two `curl` lines on the Docker host, or through the SSH tunnel in [docs/DOCKER.md](../docs/DOCKER.md). Paste the one line of `plan.json` as the `plan:` value. The export needs a saved map with walls (`floor_plan` in `/api/map`); if `/api/map` answers `"map": false` or has no `floor_plan`, the script stops with an error. `python3 card/export_plan.py --self-check` tests the script.

With auto-load installed, a map change is picked up on its own; the brief "Plan out of date" / "Updating map…" notice clears once the new plan arrives.

## Config

| key | default | |
|---|---|---|
| `entity_prefix` | `mova_v50` | entities are `<domain>.<prefix>_<suffix>` |
| `entities` | | override single entities: `{battery_level: sensor.x}` (key = suffix, `""` for the vacuum) |
| `camera_entity` | `camera.<prefix>_realtime` | live video on the Drive tab |
| `plan` | optional | static fallback/override; auto-loaded from the active map by default (output of `export_plan.py`) |
| `maps` | | per-map overrides, keyed by map id (below) |
| `room_names` | | `{"7": "Kitchen"}`: replaces the name of room 7 |
| `label_points` | | `{"9": [x, y]}` in map mm: where a room's label and callout sit |
| `hide_furniture` | | furniture ids to leave out of the drawing |
| `fixtures` | | extra drawn items: `{kind: shower or double_vanity, room, x, y, w, h, angle}` in map mm |
| `theme` | `auto` | `auto` follows Home Assistant's dark mode, or `day` / `evening` |
| `height` | | CSS height of the card, e.g. `800px` |

### Several maps (floors)

With more than one saved map (and `rest_command.mova_map_active` installed) a floor chip appears at the top left of the plan. Tap a floor to view its saved plan; the green dot marks the floor the robot is on. On another floor the robot marker, live position, done rooms and the Clean/Zone/Locate buttons are off, because they only apply to the active map. When the robot's active map changes, the card goes back to following it.

Room ids repeat across maps, so give each map its own overrides under `maps`, keyed by map id. `room_names`, `label_points`, `fixtures` and `hide_furniture` resolve per key: the map's entry if it has that key, else the flat key above (so an existing flat config keeps working for every map). To opt a map out of a flat default, give that specific key an explicit empty value (e.g. `room_names: {}`); a fully empty entry such as `"309": {}` does not opt out, it inherits every flat key. A newly saved map shows in the floor chip only after the next active-map change or a page reload.

    maps:
      "309":
        room_names: {"1": "Kitchen", "2": "Living room"}
        fixtures: [{kind: shower, room: 4, x: 1200, y: -800, w: 900, h: 900, angle: 0}]
      "310":
        room_names: {"1": "Bedroom"}
        hide_furniture: [4]

### Cleaning path

While the robot cleans, the plan shows where it has been: a white serpentine sweep line (a cooler tint for mop-only strokes), the robot marker at its live position, and amber pins for obstacles it found. This needs the `rest_command.mova_map_path` package from [docs/ha/mova_map_path.yaml](../docs/ha/mova_map_path.yaml); the card also uses the `live_path` attribute on `camera.<prefix>_map` for an immediate trail even before that package is installed. The path resets when a new clean starts or the active map changes. When the robot is docked, a clock button on the plan loads the last clean's path; tap it again to clear. On a non-active floor the path and robot are hidden. Without any of this the card simply shows the plan and no path.

## Layout

The layout follows the card's size: tablet, phone in portrait or landscape, and the iPhone Duo folded or open.


## Pictures

`station.png` is MOVA's product picture. It belongs to MOVA, not to this project, and the MIT licence does not cover it.

**CleanGenius control.** On the Clean dock a small panel shows a CleanGenius selector (Off / Routine / Deep) from `select.<prefix>_cleangenius`; when it is not Off, a second selector (Vac & Mop / Mop after Vac) from `select.<prefix>_cleangenius_mode` appears. Both are hidden if the entity is missing or unavailable.
