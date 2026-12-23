const minutes = (time) => {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
};

export function validReply(role, reply) {
  if (role === "maker") {
    if (reply.status !== "ok") return !reply.terms;
    return Boolean(reply.terms && (!reply.terms.permitsUncrating || reply.terms.tiltUnderDegrees > 0));
  }
  if (reply.status !== "ok") return !reply.places && !reply.floors;
  return Boolean(reply.places && reply.floors &&
    new Set(reply.floors.map(({ floor }) => floor)).size === reply.floors.length &&
    reply.places.every(place => place.windows.every(({ start, end }) => minutes(start) < minutes(end))));
}

export function combinePlan({ maker, building, model, uncratedFits }) {
  const no = reason => ({ ok: false, reason });
  if (!maker?.reply || !building?.reply) {
    return no(!maker?.reply && !building?.reply
      ? "Both sites must reply before a plan can be made."
      : !maker?.reply ? "The manufacturer’s terms are missing." : "The building’s delivery rules are missing.");
  }
  const m = maker.reply;
  const b = building.reply;
  if (m.model !== model || m.status === "unknown model") return no("The manufacturer did not confirm terms for this model.");
  if (m.status !== "ok" || !m.terms?.permitsUncrating) return no("The manufacturer did not authorize uncrating for this model.");
  if (b.status !== "ok") return no("The building did not provide delivery rules.");
  if (!uncratedFits) return no("The load still stops on the measured route after uncrating.");
  const floor = b.floors.find(item => item.floor === 3);
  if (!floor) return no("The building’s floor protection requirements for 3F are missing.");

  const source = (response, role, condition) => ({
    role, name: response.reply.source, origin: response.origin, at: response.at, condition,
  });
  const ms = condition => source(maker, "maker", condition);
  const bs = condition => source(building, "building", condition);

  const options = b.places
    .filter(place => place.permitsUncrating && (!m.terms.enclosedIndoors || place.enclosedIndoors))
    .flatMap(place => place.windows.map(({ start, end }) => ({ place: place.name, start, end })))
    .sort((a, b) => a.start.localeCompare(b.start) || a.place.localeCompare(b.place) || a.end.localeCompare(b.end));
  if (!options.length) return no("No building location and time window meet the manufacturer’s uncrating conditions.");

  const optionsRows = options.map(option => ({
    text: `Uncrate in ${option.place} between ${option.start} and ${option.end} (building local time)`,
    sources: [
      ms(m.terms.enclosedIndoors ? "Warranty requires an enclosed indoor area" : "Warranty permits pre-placement uncrating"),
      bs(`Uncrating allowed at ${option.place}, ${option.start}–${option.end}`),
    ],
  }));
  const recordRows = m.terms.records.map(() => ({
    text: "Photograph the shock logger", sources: [ms("Warranty requires a photograph of the shock logger")],
  }));
  const floorRows = floor.protection.map(({ material, thicknessMm }) => ({
    text: `Lay ${thicknessMm} mm ${material} on the 3F floor before rolling to Lab 3F`,
    sources: [bs(`3F requires ${thicknessMm} mm ${material}`)],
  }));
  if (!floorRows.length) floorRows.push({
    text: "Proceed to Lab 3F", sources: [bs("Building specifies no added protection for 3F")],
  });
  const tilt = { text: `Keep tilt under ${m.terms.tiltUnderDegrees}°`, sources: [ms("Warranty sets a strict tilt limit")] };
  return { ok: true, options, rows: [...optionsRows, ...recordRows, ...floorRows, tilt] };
}

export function sheetRows(plan, selected = 0) {
  return [plan.rows[selected], ...plan.rows.slice(plan.options.length)];
}

const receiptTime = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  hourCycle: "h23", timeZone: "UTC",
});

export const formatReceiptTime = at => `${receiptTime.format(new Date(at))} UTC`;

export const sheetScope = "Rehearsal only. It checks opening widths and a right-angle corner. Verify height, carts, floor loads and the full path on site before a move.";

export function sheetText(plan, model, selected) {
  const rows = sheetRows(plan, selected).map(row => {
    const citations = row.sources.map(({ name, at, condition }) => `    ${name} · ${formatReceiptTime(at)} · ${condition}`);
    return [`• ${row.text}`, ...citations].join("\n");
  });
  return [`Move-in sheet · ${model}`, "Uncrated route to Lab 3F", "", ...rows, "", sheetScope].join("\n");
}
