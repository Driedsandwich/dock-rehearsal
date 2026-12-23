export const MAX_SIZE = 100_000;
export const MAX_MASS = 100_000;

export const sample = Object.freeze({
  crated: Object.freeze({ length: 1650, width: 1180, height: 1720, mass: 690 }),
  uncrated: Object.freeze({ length: 1380, width: 860, height: 1550, mass: 520 }),
  route: Object.freeze({ dock: 1250, elevator: 1250, horizontal: 1400, vertical: 1380, lab: 1250, clearance: 0 }),
});

export function inRange(value, min = 1, max = MAX_SIZE) {
  return Number.isFinite(value) && value >= min && value <= max;
}

export function checkCorner(input) {
  const { length, width, horizontal, vertical } = input ?? {};
  if (![length, width, horizontal, vertical].every(value => inRange(value))) {
    return { ok: false, reason: "Use dimensions from 1 to 100,000 mm." };
  }
  const shortSide = Math.min(length, width);
  const longSide = Math.max(length, width);
  if (shortSide > Math.min(horizontal, vertical)) {
    return { ok: true, fits: false, maxLength: 0, margin: -longSide, angle: null, shortSide, longSide, tooWide: true };
  }

  // This form avoids cancellation near the endpoints. It is strictly convex
  // on the quarter turn: the first two terms are nonnegative and 1/(1+s+c)
  // is strictly convex there.
  const halfTurn = Math.PI / 2;
  const limit = (angle) => {
    if (angle === 0) return horizontal === shortSide ? vertical : Infinity;
    if (angle === halfTurn) return vertical === shortSide ? horizontal : Infinity;
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    return (horizontal - shortSide) / s + (vertical - shortSide) / c + 2 * shortSide / (1 + s + c);
  };
  let lo = 0;
  let hi = halfTurn;
  for (let step = 0; step < 80; step++) {
    const left = lo + (hi - lo) / 3;
    const right = hi - (hi - lo) / 3;
    if (limit(left) <= limit(right)) hi = right;
    else lo = left;
  }
  const angle = (lo + hi) / 2;
  const maxLength = limit(angle);
  const margin = maxLength - longSide;
  const tolerance = 8 * Number.EPSILON * Math.max(maxLength, longSide);
  return { ok: true, fits: margin >= -tolerance, maxLength, margin, angle, shortSide, longSide, tooWide: false };
}

export const gates = [
  ["dock", "D1", "Loading dock"],
  ["elevator", "E1", "Freight elevator"],
  ["corner", "C2", "Corner"],
  ["lab", "L3", "Lab 3F"],
];

export const sizeFields = [
  ...["crated", "uncrated"].flatMap(group => ["length", "width", "height", "mass"].map(key => ({
    group, key, label: `${group === "crated" ? "Crated" : "Uncrated"} ${key}`,
    unit: key === "mass" ? "kg" : "mm", min: 1, max: key === "mass" ? MAX_MASS : MAX_SIZE,
  }))),
  ...[
    ["dock", "Loading dock opening"], ["elevator", "Elevator door"],
    ["horizontal", "Approach corridor width"], ["vertical", "Exit corridor width"],
    ["lab", "Lab door"], ["clearance", "Extra door clearance"],
  ].map(([key, label]) => ({ group: "route", key, label, unit: "mm", min: key === "clearance" ? 0 : 1, max: MAX_SIZE })),
];

export function validateSizes(sizes) {
  for (const field of sizeFields) {
    if (!inRange(sizes?.[field.group]?.[field.key], field.min, field.max)) {
      return { ok: false, reason: `${field.label} must be between ${field.min} and ${field.max.toLocaleString("en-US")} ${field.unit}.` };
    }
  }
  return { ok: true };
}

export function checkRoute(load, route) {
  const corner = checkCorner({ ...load, horizontal: route.horizontal, vertical: route.vertical });
  if (!corner.ok) return { ...corner, fits: false, checks: [] };
  if (!["dock", "elevator", "lab"].every(key => inRange(route[key])) || !inRange(route.clearance, 0)) {
    return { ok: false, fits: false, checks: [], reason: "Use valid door widths and extra clearance." };
  }
  const { shortSide } = corner;
  const checks = gates.map(([key, id, label]) => {
    if (key === "corner") return { ...corner, key, id, label };
    const margin = route[key] - shortSide - route.clearance;
    return { key, id, label, fits: margin >= 0, margin, opening: route[key] };
  });
  return { ok: true, fits: checks.every(check => check.fits), checks, corner, firstStop: checks.find(check => !check.fits) };
}

export function millimeters(value) {
  return Number(value.toFixed(2)).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function shortfall(value) {
  const rounded = Math.round(Math.abs(value));
  return rounded ? rounded.toLocaleString("en-US") : "<1";
}

export function routeStatus(result) {
  if (!result.ok) return result.reason;
  const stop = result.firstStop;
  if (!stop) return "The load clears the checked openings and corner.";
  if (stop.tooWide) return "The load is wider than a corridor at Corner C2.";
  return `${stop.label} ${stop.id} is ${shortfall(stop.margin)} mm short.`;
}

export function routeVerdict(result, mode, confirmed) {
  const label = mode === "crated" ? "Crated" : "Uncrated";
  const stop = result.firstStop;
  if (stop) return {
    label, tone: "blocked", title: stop.tooWide ? "Too wide at C2" : `${shortfall(stop.margin)} mm short`,
    detail: stop.key === "corner" ? "" : `At ${stop.label}`,
  };
  if (mode === "uncrated" && !confirmed) return {
    label, tone: "pending", title: "fits the turn", detail: "Permission to uncrate not confirmed",
  };
  return { label, tone: "clear", title: "clears", detail: "" };
}
