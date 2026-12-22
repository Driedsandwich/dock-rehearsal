import assert from "node:assert/strict";
import test from "node:test";
import { checkCorner, checkRoute, sample, validateSizes } from "../site/route.mjs";
import { area, drawingGeometry, drawingLayout, intersection, renderDrawing } from "../site/drawing.mjs";

const corner = (load, route = sample.route) => checkCorner({ ...load, horizontal: route.horizontal, vertical: route.vertical });
const nearly = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);

for (const [mode, rounded, margin] of [["crated", 1571, -79], ["uncrated", 2211, 831]]) {
  test(`${mode} corner limit agrees with a 0.005° independent sweep`, () => {
    const input = sample[mode];
    const { maxLength, margin: lengthMargin } = corner(input);
    let smallest = Infinity;
    for (let step = 1; step < 18000; step++) {
      const radians = step * Math.PI / 36000;
      const s = Math.sin(radians), c = Math.cos(radians);
      smallest = Math.min(smallest, (1400 * c + 1380 * s - input.width) / (s * c));
    }
    assert.equal(Math.round(maxLength), rounded);
    assert.equal(Math.round(lengthMargin), margin);
    nearly(maxLength, smallest, 0.0001);
  });
}

test("turning limit, door allowance, and load orientation boundaries", () => {
  const { maxLength } = corner(sample.crated);
  assert.equal(corner({ length: maxLength, width: 1180 }).fits, true);
  assert.equal(corner({ length: maxLength + .001, width: 1180 }).fits, false);
  assert.deepEqual(corner({ length: 1180, width: 1650 }), corner(sample.crated));
  const input = { length: 1400, width: 1000 };
  assert.equal(corner(input, { horizontal: 999, vertical: 2500 }).tooWide, true);
  assert.equal(corner(input, { horizontal: 1000, vertical: 2500 }).ok, true);
  const first = corner({ length: 2000, width: 1000 }, { horizontal: 1000, vertical: 2500 });
  const last = corner({ length: 2000, width: 1000 }, { horizontal: 2500, vertical: 1000 });
  nearly(first.maxLength, last.maxLength, 1e-8);
  const both = corner({ length: 1000, width: 1000 }, { horizontal: 1000, vertical: 1000 });
  nearly(both.maxLength, 2000 / (1 + Math.SQRT2), 1e-8);
  assert.equal(both.fits, false);
  const nominal = { ...sample.route, clearance: 70 };
  assert.equal(checkRoute(sample.crated, nominal).checks[0].fits, true);
  assert.equal(checkRoute(sample.crated, { ...nominal, clearance: 70.01 }).firstStop.key, "dock");
  assert.equal(checkRoute({ ...sample.uncrated, height: 99_999 }, nominal).fits, true);
});

test("zero, negative, excessive, and nonnumeric values fail without coercion", () => {
  for (const value of [0, -1, 0.99, 100000.01, Infinity, NaN, "1200", null, undefined]) {
    for (const field of ["length", "width", "horizontal", "vertical"]) {
      assert.equal(checkCorner({ length: 1500, width: 1000, horizontal: 1500, vertical: 1300, [field]: value }).ok, false);
    }
  }
  assert.equal(checkCorner(null).ok, false);
  assert.equal(checkRoute(sample.crated, { ...sample.route, dock: NaN }).ok, false);
  assert.equal(validateSizes(sample).ok, true);
  assert.equal(validateSizes({ ...sample, route: { ...sample.route, clearance: -1 } }).ok, false);
  assert.equal(corner({ length: 100000, width: 1 }, { horizontal: 100000, vertical: 100000 }).ok, true);
});

function overlap(poly, [left, top, right, bottom]) {
  const box = [[left, top], [right, top], [right, bottom], [left, bottom]];
  const axes = [[1, 0], [0, 1]];
  poly.forEach(([x, y], index) => {
    const [nx, ny] = poly[(index + 1) % poly.length];
    const length = Math.hypot(nx - x, ny - y);
    axes.push([(ny - y) / length, (x - nx) / length]);
  });
  return axes.every(([x, y]) => {
    const a = poly.map(([u, v]) => u * x + v * y);
    const b = box.map(([u, v]) => u * x + v * y);
    return Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)) > 1e-7;
  });
}

test("default drawing matches the collision area and three clear poses", () => {
  for (const mode of ["crated", "uncrated"]) {
    const load = sample[mode];
    const g = drawingGeometry(sample.route, corner(load), mode);
    assert.equal(g.poses.length, mode === "crated" ? 1 : 3);
    for (const pose of g.poses) {
      nearly(area(pose.polygon), load.length * load.width, .000001);
      const hits = g.walls.filter(wall => overlap(pose.polygon, wall));
      const overlapArea = hits.reduce((sum, wall) => sum + area(intersection(pose.polygon, wall)), 0);
      if (mode === "crated") {
        assert.ok(hits.every(([, top, right]) => top >= g.a && right === 0));
        nearly(overlapArea, 1546.254284, .00002);
        nearly(area(g.intrusion), overlapArea, .00002);
      } else assert.equal(overlapArea, 0);
    }
  }
});

test("switching load view keeps the measured walls and viewport fixed", () => {
  const loadExtent = Math.max(sample.crated.length, sample.uncrated.length);
  const first = drawingGeometry(sample.route, corner(sample.crated), "crated", loadExtent);
  const second = drawingGeometry(sample.route, corner(sample.uncrated), "uncrated", loadExtent);
  assert.deepEqual(first.walls, second.walls);
  assert.deepEqual(first.bounds, second.bounds);
  assert.equal(first.labY, 2940);
});

for (let index = 0; index < 26; index++) {
  test(`drawing label regions and footprints stay inside the view, input ${index + 1}/26`, () => {
    const nominal = index < 16;
    const corridor = nominal ? 600 + index * 137 : index % 2 ? 100_000 : 1;
    const route = {
      ...sample.route, dock: 1 + ((index * 15001) % 100000),
      elevator: 1 + ((index * 17011) % 100000), lab: 1 + ((index * 7001) % 100000),
      horizontal: corridor, vertical: nominal ? corridor + 80 : 100_000,
    };
    const load = nominal ? { length: 200 + index * 109, width: 80 + index * 30 }
      : { length: index % 3 ? 100_000 : 1, width: index % 2 ? 1 : 86_000 };
    const check = checkRoute(load, route);
    const g = drawingGeometry(route, check.corner, "uncrated");
    const { stations, inset, scaleBar, side, result, scale, tx, ty, viewWidth, viewHeight, showKey } = drawingLayout(route, g);
    // Stations now sit on the map. Assert disjoint annotation regions and check
    // the geometry separately instead of reserving an empty label band above it.
    const visible = stations.filter(station => station.scale >= .63);
    const boxes = [...visible, inset, scaleBar, side, result];
    function crosses(a, b) {
      return a.x + a.width > b.x && b.x + b.width > a.x && a.y + a.height > b.y && b.y + b.height > a.y;
    }
    boxes.forEach((box, i) => {
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewWidth && box.y + box.height <= viewHeight);
      boxes.slice(i + 1).forEach(other => assert.equal(crosses(box, other), false));
    });
    for (const { width, scale, lines } of visible) {
      for (const [value, , style, x = 0] of lines) {
        if (style === "measurement") assert.ok((value.length * 8.5 + x) * scale <= width + 1e-9);
      }
    }
    assert.equal(showKey, visible.length < stations.length);
    const [left, top, right, bottom] = g.bounds;
    for (const pose of g.poses) for (const [x, y] of pose.polygon) {
      assert.ok(x >= left && x <= right && y >= top && y <= bottom);
      assert.ok(x * scale + tx >= 0 && x * scale + tx <= viewWidth);
      assert.ok(y * scale + ty >= 0 && y * scale + ty <= viewHeight);
    }
    const svg = { setAttribute() {}, closest() {} };
    renderDrawing(svg, route, check, "uncrated");
    assert.doesNotMatch(svg.innerHTML, /NaN|Infinity/);
  });
}

test("nominal desktop plan uses the reference scale with room labels at their stations", () => {
  const g = drawingGeometry(sample.route, corner(sample.crated), "crated");
  const layout = drawingLayout(sample.route, g);
  assert.equal(layout.scale, .1);
  assert.equal(layout.showKey, false);
  const svg = { setAttribute() {}, closest() {} };
  renderDrawing(svg, sample.route, checkRoute(sample.crated, sample.route), "crated");
  for (const label of ["Dock 1", "Outdoors", "Bay 2", "Enclosed", "1,250 mm", "1,400 mm", "1,380 mm", "79 mm short", "C2 overlap"]) {
    assert.ok(svg.innerHTML.includes(label), label);
  }
  assert.equal(svg.innerHTML.match(/class="dimension"/g).length, 5);
  const segments = [...svg.innerHTML.matchAll(/class="route-arrow-line" d="([^"]+)"/g)].map(([, d]) => d);
  const [x, y] = [g.b / 2, g.a / 2];
  assert.equal(segments.length, 4);
  assert.ok(segments[1].startsWith(`M${g.liftLeft + 75} ${y}`));
  assert.ok(segments[2].startsWith(`M${g.elbowStart + 75} ${y}`));
  assert.ok(segments[2].endsWith(`V${g.labY}`));
  assert.ok(segments[3].startsWith(`M${x} ${g.labY}`));
});

test("confirmed comparison keeps the crated overlap and highlights all three uncrated poses", () => {
  const svg = { setAttribute() {}, closest() {} };
  renderDrawing(svg, sample.route, checkRoute(sample.uncrated, sample.route), "uncrated", {
    extent: sample.crated.length, comparison: { mode: "crated", result: checkRoute(sample.crated, sample.route) },
  });
  assert.match(svg.innerHTML, /class="previous-load"><polygon class="crate"/);
  assert.equal(svg.innerHTML.match(/class="motion"/g).length, 3);
  assert.match(svg.innerHTML, /blocked-tag[\s\S]*79 mm short[\s\S]*clear-tag[\s\S]*clears/);
});

test("unconfirmed uncrated drawing shows a neutral fit without any passing marker", () => {
  const svg = { setAttribute() {}, closest() {} };
  renderDrawing(svg, sample.route, checkRoute(sample.uncrated, sample.route), "uncrated");
  assert.match(svg.innerHTML, /pending-tag[\s\S]*fits the turn[\s\S]*Permission to uncrate not confirmed/);
  assert.equal(svg.innerHTML.match(/class="motion unconfirmed-motion"/g).length, 3);
  assert.doesNotMatch(svg.innerHTML, /clear-tag|clear-mark|>clears</);
});

test("compact drawing fills its viewport and leaves verdicts and station widths to the accessible caption", () => {
  const svg = {
    setAttribute(name, value) { this[name] = value; },
    closest() { return { toggleAttribute: (name, shown) => { this[name] = shown; } }; },
  };
  renderDrawing(svg, sample.route, checkRoute(sample.crated, sample.route), "crated", { compact: true });
  assert.equal(svg["data-station-key"], true);
  const [, , width, height] = svg.viewBox.split(" ").map(Number);
  assert.ok(width > 860 && height > 525);
  assert.match(svg.innerHTML, /<desc[^>]*>Crated: 79 mm short/);
  assert.doesNotMatch(svg.innerHTML, /class="result-tag|class="station-label/);
});
