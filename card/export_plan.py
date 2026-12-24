#!/usr/bin/env python3
"""Print the `plan` snapshot the mova-glass-card config takes, from the add-on's /api/map and /api/rooms.

    python3 card/export_plan.py api_map.json api_rooms.json > plan.json
    python3 card/export_plan.py --self-check

Output (JSON, one line): map_id, rooms [{id, name, type, material, direction, poly [[x, y, wall_type]...],
label [x, y]}], doors [[x0, y0, x1, y1]], furniture [{id, type, name, room, x, y, w, h, angle}], charger {x, y, a}.
All coordinates are robot millimetres. wall_type is the type of the wall from that vertex to the next one
(1 = outer wall, 0 = inner wall), as the robot reports it in floor_plan.
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from mova_local.plan import build as export  # noqa: E402  (the logic lives in the add-on: mova_local/plan.py)


def self_check():
    m = {"map_id": 3, "rooms": [{"id": 1, "name": "A", "type": 1, "x": 5, "y": 5}],
         "floor_plan": {"rooms": [{"id": 1, "walls": [
             {"x0": 0, "y0": 0, "x1": 10, "y1": 0, "raw": {"type": 1}}, {"x0": 10, "y0": 0, "x1": 10, "y1": 0},
             {"x0": 10, "y0": 0, "x1": 10, "y1": 10, "raw": {"type": 0}},
             {"x0": 10, "y0": 10, "x1": 0, "y1": 0, "raw": {"type": 0}}]}], "doors": []},
         "furniture": [{"id": 4, "type": 2, "name": "Bed", "room": 1, "x": 1, "y": 2, "w": 3, "h": 4, "angle": 90,
                        "hidden": False}], "charger": {"x": 1, "y": 2, "a": 3}}
    p = export(m, {"rooms": [{"id": 1, "material": 2, "direction": 0}]})
    assert p["rooms"][0]["poly"] == [[0, 0, 1], [10, 0, 0], [10, 10, 0]], p
    assert p["rooms"][0]["material"] == 2 and p["rooms"][0]["label"] == [5, 5]
    assert p["furniture"][0]["id"] == 4 and p["charger"] == {"x": 1, "y": 2, "a": 3}
    print("self-check ok")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-check"]:
        self_check()
    elif len(sys.argv) == 3:
        with open(sys.argv[1]) as a, open(sys.argv[2]) as b:
            print(json.dumps(export(json.load(a), json.load(b)), separators=(",", ":")))
    else:
        sys.exit(__doc__)
