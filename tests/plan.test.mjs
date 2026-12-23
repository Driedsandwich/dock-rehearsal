import assert from "node:assert/strict";
import test from "node:test";
import { combinePlan, formatReceiptTime, sheetText, validReply } from "../site/plan.mjs";
import { getUncratingTerms } from "../peers/kestrel-instruments/bridge/bridge-actions.js";
import { getDeliveryRules } from "../peers/harborgate-tower/bridge/bridge-actions.js";
import { modelNumber } from "../shared/contracts.mjs";

export const at = "2026-01-18T07:25:00.000Z";
export const sampleReplies = () => ({
  maker: { reply: getUncratingTerms({ model: modelNumber }), at, origin: "https://maker.example" },
  building: { reply: getDeliveryRules(), at, origin: "https://building.example" },
  model: modelNumber, uncratedFits: true,
});

test("one plan grounds each row and exports each source and receipt time", () => {
  const inputs = sampleReplies();
  const result = combinePlan(inputs);
  assert.equal(result.ok, true);
  assert.deepEqual(result.options, [{ place: "Bay 2", start: "07:00", end: "10:00" }]);
  assert.equal(result.rows.length, 4);
  assert.deepEqual(result.rows.map(row => row.sources.map(source => source.role)), [["maker", "building"], ["maker"], ["building"], ["maker"]]);
  assert.match(sheetText(result, inputs.model), /18 Jan 2026, 07:25 UTC/);
  assert.match(sheetText(result, inputs.model), /6 mm steel plate/);
  assert.match(sheetText(result, inputs.model), /Verify height, carts, floor loads and the full path on site before a move\.$/);
  assert.ok(result.rows.every(row => row.sources.every(source => source.at === at && source.condition.length > 8)));
});

test("receipt times use English UTC dates and minute precision", () => {
  assert.equal(formatReceiptTime("2026-12-22T20:45:16.112Z"), "22 Dec 2026, 20:45 UTC");
  assert.equal(formatReceiptTime("2026-12-23T09:00:59+09:00"), "23 Dec 2026, 00:00 UTC");
});

test("matches every allowed window and uses building local time", () => {
  const inputs = sampleReplies();
  inputs.building.reply.places[0].windows.push({ start: "05:00", end: "06:00" });
  assert.deepEqual(combinePlan(inputs).options.map(option => option.start), ["05:00", "07:00"]);
});

for (const [label, edit, reason] of [
  ["maker absent", data => delete data.maker, /manufacturer.*missing/],
  ["building absent", data => delete data.building, /building.*missing/],
  ["both absent", data => { delete data.maker; delete data.building; }, /Both sites/],
  ["maker refuses", data => { data.maker.reply.status = "declined"; }, /did not authorize/],
  ["manufacturer prohibits", data => { data.maker.reply.terms.permitsUncrating = false; }, /did not authorize/],
  ["building refuses", data => { data.building.reply.status = "declined"; }, /did not provide/],
  ["unknown model", data => { data.maker.reply.status = "unknown model"; }, /did not confirm/],
  ["model mismatch", data => { data.maker.reply.model = "OTHER"; }, /did not confirm/],
  ["load still fails", data => { data.uncratedFits = false; }, /still stops/],
  ["no indoor authorized place", data => { data.building.reply.places[0].enclosedIndoors = false; }, /No building location/],
  ["no valid slot", data => { data.building.reply.places[0].windows = []; }, /No building location/],
  ["no floor rule", data => { data.building.reply.floors[0].floor = 4; }, /3F are missing/],
]) {
  test(`plan refuses ${label}`, () => {
    const inputs = sampleReplies();
    edit(inputs);
    const result = combinePlan(inputs);
    assert.equal(result.ok, false);
    assert.equal(result.rows, undefined);
    assert.match(result.reason, reason);
  });
}

test("semantic rules reject backwards hours and duplicated floors", () => {
  const { building: { reply } } = sampleReplies();
  reply.places[0].windows[0].end = "06:00";
  assert.equal(validReply("building", reply), false);
  reply.places[0].windows[0].end = "09:00";
  reply.floors.push(reply.floors[0]);
  assert.equal(validReply("building", reply), false);
});
