# Task 9 report
Files: ui/js/tools.js, panels.js, main.js (extended). No CSS changes.
Screen->mm: pointer clientX/Y -> svg.createSVGPoint().matrixTransform(svg.getScreenCTM().inverse()) = image px -> coords.pxToMm. Pointer capture on svg; touch-action none; Esc cancels. Drags < 6 image px ignored. Box kinds sorted corners; line kinds keep start->end. Mm rounded to ints.
Apply: unique kinds -> {kind, body: staging.buildBody(kind)} -> runQueue (report -> renderStatus). On done: getMap, renderMap, new staging baseline. On failure: staged edits kept, error shown. Buttons disabled while busy.
Verify live: drawing position matches pointer; the zone saved lands where drawn (y flip); body keys (lines/areas) accepted; 409 wait status text; post-apply map shows new zone; tool highlight; select tool does nothing; mobile touch drawing. Not done: room click, active-map, legend, state tabs.
