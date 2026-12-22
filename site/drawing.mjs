import { millimeters, routeVerdict } from "./route.mjs";

export function footprint(length, width, angle, x, y) {
  const dx = length * Math.cos(angle);
  const dy = length * Math.sin(angle);
  const acrossX = -width * Math.sin(angle);
  const acrossY = width * Math.cos(angle);
  return [[x, y], [x + dx, y + dy], [x + dx + acrossX, y + dy + acrossY], [x + acrossX, y + acrossY]];
}

export function intersection(polygon, [left, top, right, bottom]) {
  for (const [axis, face, sign] of [[0, left, 1], [0, right, -1], [1, top, 1], [1, bottom, -1]]) {
    const clipped = [];
    polygon.forEach((end, index) => {
      const start = polygon[(index + polygon.length - 1) % polygon.length];
      const a = sign * (start[axis] - face);
      const b = sign * (end[axis] - face);
      if ((a >= 0) !== (b >= 0)) {
        const distance = a / (a - b);
        clipped.push(start.map((coordinate, i) => coordinate + distance * (end[i] - coordinate)));
      }
      if (b >= 0) clipped.push(end);
    });
    polygon = clipped;
  }
  return polygon;
}

export function area(polygon) {
  if (polygon.length < 3) return 0;
  const [x0, y0] = polygon[0];
  return Math.abs(polygon.reduce((sum, [x, y], index) => {
    const [u, v] = polygon[(index + 1) % polygon.length];
    return sum + (x - x0) * (v - y0) - (y - y0) * (u - x0);
  }, 0)) / 2;
}

export function drawingGeometry(route, corner, mode, extent = corner.longSide) {
  const { horizontal: a, vertical: b, dock, elevator, lab } = route;
  const { shortSide: w, longSide: l, angle, fits, tooWide } = corner;
  const wall = 110;
  const elbowStart = -Math.max(1300, 1.42 * extent - Math.min(b, 1100));
  const liftLeft = elbowStart - 1630;
  const bayRight = liftLeft - 380;
  const bayLeft = bayRight - 1490;
  const departureY = Math.max(850, a / 2);
  const labY = Math.max(a + 1540, departureY + extent + 350);
  const dockY = Math.min(-260, (a - dock) / 2 - 40);
  const dockBottom = Math.max(a + 250, (a + dock) / 2 + 40);
  const liftY = Math.min(-360, (a - elevator) / 2 - 40);
  const liftBottom = Math.max(a, (a + elevator) / 2 + 40);
  const labLeft = (b - lab) / 2;
  const labRight = labLeft + lab;
  const roomLeft = Math.min(-390, labLeft - 180);
  const roomRight = Math.max(b + 1650, labRight + 180);
  const roomBottom = labY + Math.max(970, lab / 2 + 340);
  const walls = [];
  const jamb = (x, y, bottom, opening) => {
    walls.push([x, y, x + wall, (a - opening) / 2], [x, (a + opening) / 2, x + wall, bottom]);
  };
  walls.push(
    [bayLeft - wall, dockY - wall, bayRight + wall, dockY],
    [bayLeft - wall, dockY, bayLeft, dockBottom],
    [bayLeft - wall, dockBottom, bayRight + wall, dockBottom + wall],
    [bayRight + wall, -wall, liftLeft, 0],
    [liftLeft, liftY - wall, elbowStart, liftY],
    [liftLeft, liftBottom, elbowStart, liftBottom + wall],
    [elbowStart, -wall, b + wall, 0],
    [b, 0, b + wall, labY],
    [bayRight + wall, a, liftLeft, a + wall],
    [elbowStart, a, 0, a + wall],
    [-wall, a + wall, 0, labY],
    [roomLeft - wall, labY - wall, labLeft, labY],
    [labRight, labY - wall, roomRight + wall, labY],
    [roomLeft - wall, labY, roomLeft, roomBottom],
    [roomRight, labY, roomRight + wall, roomBottom],
    [roomLeft - wall, roomBottom, roomRight + wall, roomBottom + wall],
  );
  jamb(bayRight, dockY, dockBottom, dock);
  jamb(liftLeft, liftY, liftBottom, elevator);
  jamb(elbowStart - wall, liftY, liftBottom, elevator);

  const poses = [];
  if (!tooWide) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    // A passing footprint can move back and down without touching the re-entrant corner.
    const slack = Math.max(0, corner.margin);
    const back = mode === "uncrated" ? Math.min(340, slack * c * 0.62) : 0;
    const down = mode === "uncrated" ? Math.min(110, slack * s / 3) : 0;
    if (mode === "uncrated" && fits) {
      const first = Math.min(Math.PI / 15, Math.max(0, (a - w) / l));
      const tall = l * Math.sin(first) + w * Math.cos(first);
      const entryX = Math.max(elbowStart + 100 + w * Math.sin(first), Math.min(b - l * Math.cos(first) - 950, -l / 2));
      poses.push({ angle: first, polygon: footprint(l, w, first, entryX, (a - tall) / 2) });
    }
    poses.push({ angle, polygon: footprint(l, w, angle, b - l * c - back, down) });
    if (mode === "uncrated" && fits) {
      const last = Math.min(Math.PI / 15, Math.max(0, (b - w) / l));
      const rotation = Math.PI / 2 - last;
      const wide = l * Math.cos(rotation) + w * Math.sin(rotation);
      poses.push({ angle: rotation, polygon: footprint(l, w, rotation, (b - wide) / 2 + w * Math.sin(rotation), departureY) });
    }
  }
  const pivot = poses[mode === "uncrated" && fits ? 1 : 0]?.polygon;
  const intrusion = pivot && !fits ? intersection(pivot, [elbowStart, a, 0, labY]) : [];
  const bays = [
    [bayLeft, dockY, bayRight + wall, dockBottom],
    [bayRight, 0, b, a],
    [liftLeft, liftY, elbowStart, liftBottom],
    [0, 0, b, labY],
    [roomLeft, labY, roomRight, roomBottom],
  ];
  return {
    a, b, labY, labLeft, labRight, roomRight, roomBottom, bayLeft, bayRight, dockY, dockBottom,
    liftLeft, liftY, elbowStart, walls, bays, poses, intrusion,
    approachBottom: Math.max(dockBottom + wall, liftBottom + wall, a + wall),
    bounds: [bayLeft - 210, Math.min(dockY - 910, liftY - 180), roomRight + 210, roomBottom + 180],
  };
}

const width = 866;
const height = 551;
const elbowX = 508;
const elbowY = 134;

function labelBox(x, y, availableWidth, availableHeight, naturalWidth, naturalHeight, lines) {
  const scale = Math.min(1, Math.max(0, availableWidth) / naturalWidth, Math.max(0, availableHeight) / naturalHeight);
  return { x, y, width: naturalWidth * scale, height: naturalHeight * scale, scale, lines };
}

const textWidth = value => value.length * 8.5;
const measure = value => `${millimeters(value)} mm`;

export function drawingLayout(route, g, compact = false) {
  const [left, top, right, bottom] = g.bounds;
  if (compact) {
    const scale = Math.min(width / (right - left), height / (bottom - top));
    const viewWidth = Math.max((right - left) * scale, (bottom - top) * scale);
    return { scale, tx: -left * scale + (viewWidth - (right - left) * scale) / 2, ty: -top * scale,
      viewWidth, viewHeight: (bottom - top) * scale, stations: [], showKey: true };
  }

  // Keep the elbow and its annotation space fixed. Nominal measurements fit at
  // the reference scale. Larger geometry is fitted before any labels are placed.
  const scale = Math.min(.1, (elbowX - 6) / -left, (elbowY - 10) / -top,
    (width - elbowX - 9) / right, (height - elbowY - 6) / bottom,
    215 / g.approachBottom, 167 / (g.b + 110));
  const x = value => elbowX + value * scale;
  const y = value => elbowY + value * scale;
  const routeY = g.a / 2;

  const dock = measure(route.dock);
  const elevator = measure(route.elevator);
  const approaches = `${millimeters(g.a)} / ${measure(g.b)} corridors`;
  const approach = measure(g.a);
  const exit = measure(g.b);
  const lab = measure(route.lab);
  const exitLineY = g.labY - 265;
  const labLabelX = Math.max(g.b, g.labRight) + 160;
  const stations = [
    labelBox(x(g.bayLeft + 110), y(g.dockY - 795), (g.bayRight - g.bayLeft - 220) * scale, 567 * scale, 98, 54,
      [["Dock 1", 18], ["Outdoors", 40, "measurement"]]),
    labelBox(x(g.bayLeft + 110), y(g.dockY + 104), (g.bayRight - g.bayLeft - 200) * scale,
      (routeY - g.dockY - 190) * scale, 87, 78, [["01", 0, "number"], ["Loading", 48], ["dock", 71]]),
    labelBox(x(g.bayLeft + 110), y(routeY + 125), (g.bayRight - g.bayLeft - 200) * scale,
      (g.dockBottom - routeY - 195) * scale, Math.max(79, textWidth(dock)), 60,
      [["Bay 2", 12, "measurement"], ["Enclosed", 31, "measurement"], [dock, 50, "measurement"]]),
    labelBox(x(g.liftLeft + 150), y(g.liftY + 115), (g.elbowStart - g.liftLeft - 250) * scale,
      (routeY - g.liftY - 215) * scale, 87, 78, [["02", 0, "number"], ["Freight", 48], ["elevator", 71]]),
    labelBox(x(g.liftLeft + 150), y(routeY + 160), (g.elbowStart - g.liftLeft - 250) * scale,
      (routeY - 240) * scale, textWidth(elevator), 20, [[elevator, 14, "measurement"]]),
    labelBox(elbowX + 10, elbowY - 98, 325, 66, Math.max(145, 41 + textWidth(approaches)), 57,
      [["03", 0, "number"], ["Corner C2", 21, "plan-label", 41], [approaches, 47, "measurement", 41]]),
    labelBox(x(g.elbowStart + 85), elbowY - 32, (-g.elbowStart - 145) * scale, 19,
      textWidth(approach), 19, [[approach, 14, "measurement"]]),
    labelBox(x(55), y(exitLineY) + 4, (g.b / 2 - 55) * scale - 4, 22,
      textWidth(exit), 20, [[exit, 13, "measurement"]]),
    labelBox(x(labLabelX), y(g.labY + 140), (g.roomRight - labLabelX - 75) * scale,
      (g.roomBottom - g.labY - 210) * scale, Math.max(120, textWidth(lab)), 73,
      [["04", 0, "number"], ["Lab 3F", 21, "plan-label", 41], ["Door", 44, "measurement"], [lab, 63, "measurement"]]),
  ];

  const result = { x: 38, y: Math.max(y(g.approachBottom) + 12, y(g.a) + 31), width: 360, height: 102 };
  const inset = { x: elbowX - 96, y: result.y - 4, width: 67, height: 86 };
  const side = { x: x(g.b + 110) + 16, y: y(g.a) + 8, width: 172, height: 82 };
  const scaleBar = { x: 38, y: height - 51, width: 115, height: 40 };
  return {
    scale, tx: elbowX, ty: elbowY, viewWidth: width, viewHeight: height, stations, result, side, inset, scaleBar,
    showKey: stations.some(station => station.scale < .63),
  };
}

const rect = ([x, y, right, bottom]) => `<rect x="${x}" y="${y}" width="${right - x}" height="${bottom - y}"/>`;
const polygon = (points, style) => `<polygon class="${style}" points="${points.map(point => point.join(",")).join(" ")}"/>`;
const arrow = d => `<path class="route-arrow-line" d="${d}" marker-end="url(#route-arrow)"/>`;
const escapeText = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

function dim(x, y, distance, vertical, scale) {
  const tick = 4 / scale;
  const head = Math.min(5 / scale, distance / 4);
  return `<path class="dimension" transform="translate(${x} ${y}) rotate(${vertical ? 90 : 0})"
    d="M0 -${tick}v${tick * 2}M${distance} -${tick}v${tick * 2}M0 0h${distance}M${head} -${head / 2} 0 0 ${head} ${head / 2}
    M${distance - head} -${head / 2} ${distance} 0 ${distance - head} ${head / 2}"/>`;
}

function stationLabel({ x, y, scale, lines }) {
  if (scale < .63) return "";
  return `<g class="station-label" transform="translate(${x} ${y}) scale(${scale})">
    ${lines.map(([text, y, style = "plan-label", x = 0]) => style === "number"
      ? `<rect class="gate" width="30" height="26" rx="2"/><text class="station-number" x="15" y="19">${text}</text>`
      : `<text class="${style}" x="${x}" y="${y}">${text}</text>`).join("")}</g>`;
}

function drawLoads(g, result, mode, unconfirmed, ghost) {
  const loads = g.poses.map(({ polygon: points, angle }) => {
    if (mode === "uncrated") return polygon(points, unconfirmed ? "motion unconfirmed-motion" : "motion");
    const { shortSide, longSide } = result.corner;
    const rail = shortSide * .085;
    const rails = footprint(longSide - 2 * rail, shortSide - 2 * rail, angle,
      points[0][0] + rail * (Math.cos(angle) - Math.sin(angle)),
      points[0][1] + rail * (Math.sin(angle) + Math.cos(angle)));
    return polygon(points, "crate") + polygon(rails, "crate-rails");
  }).join("");
  return ghost ? `<g class="previous-load">${loads}</g>` : loads;
}

function drawTag(box, verdict, small = false) {
  const { x, y, width, height } = box;
  const { label, title, tone, detail } = verdict;
  const blocked = tone === "blocked";
  const offset = blocked ? 73 : 16;
  const labelY = blocked ? 38 : 31;
  const titleY = detail ? (blocked ? 73 : 65) : small ? 60 : 82;
  const maxFont = small ? 30 : blocked ? 41 : 37;
  const fontSize = Math.min(maxFont, (width - offset - 17) / (title.length * .64));
  return `<g class="result-tag ${tone}-tag" transform="translate(${x} ${y})">
    <rect class="paper" width="${width}" height="${height}" rx="3"/>
    ${blocked ? '<path class="callout-rail" d="M2 2H358V7H2Z"/><path class="stop" d="M29 28h18l10 10v18l-10 10H29L19 56V38Z"/><path class="stop-mark" d="M38 37v13m0 5v3"/>' : ""}
    ${tone === "clear" ? `<path class="clear-mark" d="m18 ${titleY - 8} 8 8 15-17"/>` : ""}
    <text class="callout-label" x="${offset}" y="${labelY}">${label}:${tone === "pending" ? ` <tspan class="pending-title">${title}</tspan>` : ""}</text>
    ${tone === "pending" ? "" : `<text class="status-text" style="font-size:${fontSize}px" x="${tone === "clear" ? 51 : offset}" y="${titleY}">${escapeText(title)}</text>`}
    ${detail ? `<text class="tag-detail" x="${offset}" y="${tone === "pending" ? titleY : 91}">${detail}</text>` : ""}
    </g>`;
}

function cornerInset(g, { x, y, width }, tx, ty, scale, tag) {
  const r = width / 2;
  const cx = x + r;
  const cy = y + r;
  const contact = g.intrusion.reduce((edge, point) => point[1] - point[0] > edge[1] - edge[0] ? point : edge);
  const targetX = tx + contact[0] * scale;
  const targetY = ty + contact[1] * scale;
  const deepest = Math.max(1, ...g.intrusion.flatMap(([px, py]) => [Math.abs(px), Math.abs(py - g.a)]));
  const zoom = Math.min((r - 6) / deepest, scale * 22);
  const topRight = [cx + .72 * r, cy - .69 * r];
  return `
    <path class="collision-leader" d="M${targetX} ${targetY} L${tx - 17} ${tag.y - 12}
      H${tag.x + tag.width + 8}L${tag.x + tag.width - 5} ${tag.y}"/>
    <path class="collision-leader" d="M${targetX} ${targetY}L${topRight.join(" ")}"/>
    <circle class="collision-target" cx="${tx}" cy="${ty + g.a * scale}" r="9"/>
    <clipPath id="inset-clip"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
    <g clip-path="url(#inset-clip)">
      <circle class="zoom-ground" cx="${cx}" cy="${cy}" r="${r}"/>
      <path class="zoom-wall" d="M${cx - r} ${cy}H${cx}V${cy + r}H${cx - r}Z"/>
      ${polygon(g.intrusion.map(([px, py]) => [cx + px * zoom, cy + (py - g.a) * zoom]), "zoom-hatch")}
    </g>
    <circle class="collision-target" cx="${cx}" cy="${cy}" r="${r}"/>
    <text class="measurement inset-label" x="${cx}" y="${y + width + 16}" text-anchor="middle">C2 overlap</text>`;
}

function footprintInset({ x, y, width }, corner) {
  const cx = x + width / 2;
  const depth = 60 * corner.shortSide / corner.longSide;
  return `<rect class="crate" x="${cx - 30}" y="${y + (width - depth) / 2}" width="60" height="${depth}"/>
    <text class="measurement inset-label" x="${cx}" y="${y + width + 16}" text-anchor="middle">Footprint</text>`;
}

export function renderDrawing(svg, route, result, mode, { extent, compact = false, comparison } = {}) {
  const g = drawingGeometry(route, result.corner, mode, extent);
  const verdict = routeVerdict(result, mode, Boolean(comparison));
  const alternate = comparison && routeVerdict(comparison.result, comparison.mode, true);
  const other = comparison && drawingGeometry(route, comparison.result.corner, comparison.mode, extent);
  const crated = mode === "crated" ? verdict : alternate;
  const uncrated = mode === "uncrated" ? verdict : alternate;
  const collision = [g, other].find(drawing => drawing && area(drawing.intrusion) > 1e-7);
  const tagRoute = mode === "crated" || !comparison ? result : comparison.result;
  const { scale, tx, ty, viewWidth, viewHeight, stations, result: tag, side, inset, scaleBar, showKey } =
    drawingLayout(route, g, compact);
  svg.setAttribute("viewBox", `0 0 ${viewWidth} ${viewHeight}`);
  svg.closest("figure")?.toggleAttribute("data-station-key", showKey);
  const x = g.b / 2;
  const y = g.a / 2;
  const lift = g.liftLeft + 75;
  const elbow = g.elbowStart + 75;
  const leaf = route.lab / 2;
  const leafPath = `M${g.labLeft} ${g.labY}v${leaf}a${leaf} ${leaf} 0 0 0 ${leaf} -${leaf}M${g.labRight} ${g.labY}v${leaf}a${leaf} ${leaf} 0 0 1 -${leaf} -${leaf}`;
  const scaleSize = 10 ** Math.floor(Math.log10(112 / scale));
  const groundY = g.dockY - 180;
  const markerSize = (compact ? 23 : 15) / scale;

  svg.innerHTML = `
    <title id="plan-title">Move-in route from loading dock to Lab 3F</title>
    <desc id="plan-desc">${[crated, uncrated].filter(Boolean).map(item => `${item.label}: ${escapeText(item.title)}. ${item.detail}`).join(" ")} The route starts in enclosed Bay 2 beside outdoor Dock 1.</desc>
    <defs>
      <pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse"><path class="plan-grid" d="M25 0H0V25"/></pattern>
      <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(42)"><rect class="hatch-base" width="4" height="4"/><path class="hatch-stroke" d="M0 0V4"/></pattern>
      <pattern id="signal-stripe" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><rect class="stripe-light" width="12" height="12"/><rect class="stripe-dark" width="5" height="12"/></pattern>
      <marker id="route-arrow" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="${markerSize}" markerHeight="${markerSize}" markerUnits="userSpaceOnUse" orient="auto">
        <path class="arrow-tip" d="M0 0 12 6 0 12 3 6Z"/>
      </marker>
    </defs>
    <rect width="${viewWidth}" height="${viewHeight}" fill="url(#grid)"/>
    <g transform="translate(${tx} ${ty}) scale(${scale})">
      <g class="floor">${g.bays.map(rect).join("")}</g>
      <path class="outdoor" d="M${g.bayLeft} ${groundY}v-690H${g.bayRight}v690Z"/>
      <g class="walls">${g.walls.filter(([x, y, right, bottom]) => x < right && y < bottom).map(rect).join("")}</g>
      <path class="door" d="${leafPath}"/>
      ${arrow(`M${g.bayLeft + 220} ${y}H${lift}`)}
      ${arrow(`M${lift} ${y}H${elbow}`)}
      ${arrow(`M${elbow} ${y}H0Q${x} ${y} ${x} ${g.a}V${g.labY}`)}
      ${arrow(`M${x} ${g.labY}V${g.roomBottom - 155}`)}
      ${other ? drawLoads(other, comparison.result, comparison.mode, false, true) : ""}
      ${drawLoads(g, result, mode, verdict.tone === "pending", false)}
      ${dim(g.bayRight + 55, (g.a - route.dock) / 2, route.dock, true, scale)}
      ${dim(g.liftLeft + 55, (g.a - route.elevator) / 2, route.elevator, true, scale)}
      ${dim(g.elbowStart + 65, 0, g.a, true, scale)}
      ${dim(0, g.labY - 265, g.b, false, scale)}
      ${dim(g.labLeft, g.roomBottom - 80, route.lab, false, scale)}
    </g>
    ${collision ? polygon(collision.intrusion.map(([px, py]) => [tx + px * scale, ty + py * scale]), "zoom-hatch") : ""}
    ${compact ? "" : `
      ${stations.map(stationLabel).join("")}
      ${collision && tagRoute.firstStop?.key === "corner" ? cornerInset(collision, inset, tx, ty, scale, tag)
        : tagRoute.corner.tooWide ? footprintInset(inset, tagRoute.corner) : ""}
      ${drawTag(verdict.tone === "pending" ? { ...tag, width: 400 } : tag, crated ?? uncrated)}
      ${alternate ? drawTag(side, uncrated, true) : ""}
      <g transform="translate(${scaleBar.x} ${scaleBar.y})">
        <path class="scale" d="M0 0v12h${scaleSize * scale}V0m${-scaleSize * scale / 2} 6v6"/>
        <text class="measurement" y="34">0</text>
        <text class="measurement" x="${scaleSize * scale}" y="34" text-anchor="end">${scaleSize >= 1000 ? `${scaleSize / 1000} m` : `${scaleSize} mm`}</text>
      </g>`}`;
}
