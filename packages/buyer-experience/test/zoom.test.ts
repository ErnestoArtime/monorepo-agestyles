import assert from "node:assert/strict";
import { clampZoom, FIT, MAX_ZOOM, zoomAt } from "../src/lib/zoom.ts";

const size = { width: 300, height: 600 };
const centre = { x: 150, y: 300 };
assert.deepEqual(zoomAt(FIT, 2, centre, size), { scale: 2, x: 0, y: 0 });
// The corner under the fingers stays there: the photo moves towards the opposite side.
assert.deepEqual(zoomAt(FIT, 2, { x: 0, y: 0 }, size), { scale: 2, x: 150, y: 300 });
assert.deepEqual(zoomAt({ scale: 2, x: 150, y: 300 }, 0.5, centre, size), FIT, "back to fit");
assert.equal(zoomAt(FIT, 40, centre, size).scale, MAX_ZOOM);
assert.deepEqual(clampZoom({ scale: 2, x: 900, y: -900 }, size), { scale: 2, x: 150, y: -300 });
assert.deepEqual(clampZoom({ scale: 1, x: 80, y: 80 }, size), FIT);
console.log("zoom: ok");
