import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { Engine } from "../runtime/engine.js";
import { AgentNetwork, filterSlyData, allowedDownstreamSly, validateNetwork } from "../runtime/kernel.js";
import { consumeAgentBudget, remoteIsInChain, runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { ScriptedModel } from "./scripted_model.mjs";
import { Desk } from "../site/desk.mjs";
import { registerActions } from "../site/site-actions.js";
import { registerActions as registerBridge } from "../site/bridge/bridge-actions.js";
import { settings } from "../site/settings.mjs";
import { modelNumber } from "../shared/contracts.mjs";
import { getUncratingTerms, registerActions as registerMaker } from "../peers/kestrel-instruments/bridge/bridge-actions.js";
import { getDeliveryRules, registerActions as registerBuilding } from "../peers/harborgate-tower/bridge/bridge-actions.js";
import { addresses } from "../scripts/project.mjs";

const manifest = JSON.parse(await readFile(new URL("../site/agent-manifest.json", import.meta.url)));
const config = JSON.parse(await readFile(new URL(manifest.networks[0].hocon, new URL("../site/", import.meta.url))));
const network = new AgentNetwork(config, settings.network);
const scope = { base: new URL("./", settings.url).href.replace(/\/$/, ""), network: settings.network };

function setup(steps, { review, policy } = {}) {
  const desk = new Desk({ peers: settings.peers, review, policy });
  const model = new ScriptedModel(steps);
  const actions = new ActionRegistry();
  registerActions({ register: definition => actions.register(scope, definition) }, { desk, defaultModel: modelNumber });
  const ctx = {
    network, manifest, actions, baseOrigin: scope.base, displayOrigin: new URL(scope.base).origin, frontMan: network.findFrontMan(),
    isTop: true, llm: model, history: [], trace: new TraceBus(), slyData: {},
  };
  return { desk, model, actions, ctx, turn: (text = "Please help with the rehearsal.") => runAgent(ctx, ctx.frontMan, text, null, []) };
}

test("all desk tools are local-only, with only the stateless read across the bridge", () => {
  const { actions } = setup([]);
  const catalog = actions.catalog(scope);
  assert.deepEqual(new Set(catalog.map(row => row.name)), new Set(manifest.actions.agentTools));
  assert.ok(catalog.every(action => action.availability === "local-only"));
  const bridge = new ActionRegistry();
  registerBridge({ register: definition => bridge.register(scope, definition) });
  const [entry] = bridge.entries.values();
  assert.equal(entry.name, "check_corner");
  assert.equal(entry.effect, "read");
  assert.deepEqual(entry.callerOrigins, ["*"]);
  assert.equal(bridge.entries.size, 1);
});

test("scripted plan read succeeds and private measurements are absent from prompts", async () => {
  const { desk, model, turn } = setup([{ tool: "website_read_plan" }, { text: "The crated load stops at the corner." }]);
  desk.sizes.route.dock = 77777;
  desk.sizes.crated.height = 68888;
  const before = structuredClone(desk.sizes);
  assert.match((await turn()).text, /stops at the corner/);
  const [receipt] = model.toolResults(1);
  assert.equal(receipt.status, "succeeded");
  assert.doesNotMatch(JSON.stringify(model.calls), /77777|68888|routeDraft/);
  assert.deepEqual(desk.sizes, before);
  for (const spec of network.config.tools.filter(tool => tool.instructions)) {
    assert.deepEqual(filterSlyData({ routeDraft: before }, allowedDownstreamSly(spec)), {});
  }
});

test("read_plan distinguishes the uncrated preview from a confirmed checklist", async () => {
  const at = "2026-12-22T20:45:16.112Z";
  const { desk, model, turn } = setup([
    { tool: "website_read_plan" }, { text: "The preview needs permission." },
    { tool: "website_read_plan" }, { text: "The move-in plan is ready." },
  ], { policy: { async ask(_, { onGranted }) {
    onGranted();
    return { ok: true,
      maker: { reply: getUncratingTerms({ model: modelNumber }), at, origin: new URL(settings.peers.maker.url).origin },
      building: { reply: getDeliveryRules(), at, origin: new URL(settings.peers.building.url).origin },
    };
  } } });
  desk.select("uncrated");
  await turn();
  const [preview] = model.toolResults(1);
  assert.match(preview.result.text, /^Uncrated: fits the turn\. Permission to uncrate not confirmed\./);
  assert.equal(preview.result.checklist, undefined);
  assert.equal(preview.result.model, modelNumber);
  assert.equal((await desk.ask(modelNumber)).ok, true);
  await turn();
  const [confirmed] = model.toolResults(3);
  assert.match(confirmed.result.text, /^Uncrated: clears\./);
  assert.equal(confirmed.result.checklist.length, 4);
});

test("scripted corner check succeeds with explicit arguments and does not change the desk", async () => {
  const { turn, model, desk } = setup([
    { tool: "website_check_corner", arguments: { length: 1650, width: 1180, horizontal: 1400, vertical: 1380 } },
    { text: "It stops at the corner." },
  ]);
  const snapshot = structuredClone(desk.sizes);
  await turn();
  const [receipt] = model.toolResults(1);
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.fits, false);
  assert.equal(Math.round(receipt.result.maxLength), 1571);
  assert.deepEqual(desk.sizes, snapshot);
});

test("scripted size edits review the right field and value before mutation", async () => {
  const previews = [];
  const { turn, model, desk } = setup([
    { tool: "website_edit_size", arguments: { field: "route.dock", value: 1800 } },
    { tool: "website_edit_size", arguments: { field: "uncrated.mass", value: 1 } },
    { text: "The sizes were updated." },
  ], { review: async text => { previews.push(text); assert.equal(desk.sizes.uncrated.mass, 520); return true; } });
  await turn();
  assert.match(previews[0], /Loading dock opening to 1800 mm/);
  assert.match(previews[1], /Uncrated mass to 1 kg/);
  assert.equal(desk.sizes.route.dock, 1800);
  assert.equal(desk.sizes.uncrated.mass, 1);
  assert.ok(model.toolResults(2).every(receipt => receipt.status === "succeeded" && receipt.result.ok));
});

test("stopping, invalid edits and stale edits leave sizes unchanged", async () => {
  let reviews = 0;
  const { desk } = setup([], { review: async () => { reviews++; return false; } });
  const before = structuredClone(desk.sizes);
  for (const [field, value] of [["route.dock", 3300], ["route.fake", 1], ["route.lab", 0], ["crated.mass", 100001]]) {
    assert.equal((await desk.editSize({ field, value })).ok, false);
  }
  assert.equal((await desk.editSize({ field: "route.dock", value: 3000 }, { slyData: { routeDraft: { revision: 12 } } })).ok, false);
  assert.equal(reviews, 1);
  assert.deepEqual(desk.sizes, before);
});

test("delegation uses the fixed request and invokes the consent-owned read", async () => {
  const events = [];
  const { desk, model, turn } = setup([
    { tool: "delivery_sites", arguments: { request: "Prepare the two delivery questions." } },
    { tool: "website_ask_delivery_sites" },
    { text: "The visitor declined." },
    { text: "No delivery reads were sent." },
  ], { policy: {
    async ask(requests) { events.push(requests); return { ok: false, reason: "Permission was declined." }; },
  } });
  const result = await turn();
  assert.equal(result.text, "No delivery reads were sent.");
  assert.equal(events[0].length, 2);
  assert.deepEqual(events[0].map(({ args }) => Object.keys(args)), [["model"], ["topic"]]);
  assert.equal(desk.plan, null);
  assert.doesNotMatch(JSON.stringify(model.calls[1].messages), /Please help with the rehearsal/);
  assert.equal(model.toolResults(2)[0].result.ok, false);
});

for (const [role, register, request, read, args, answer] of [
  ["maker", registerMaker, "What if the QX-7 shock logger was tripped?", "get_uncrating_terms", { model: modelNumber },
    "Kestrel requires a photograph. Its published terms do not say what happens if the logger tripped."],
  ["building", registerBuilding, "Can we uncrate at 11:00?", "get_delivery_rules", { topic: "delivery_rules" },
    "11:00 is outside the building's published 07:00–10:00 window."],
]) {
  test(`chat asks the ${role} network after consent with only the policy question`, async () => {
    const peer = settings.peers[role];
    const origin = new URL(peer.url).origin;
    const base = new URL("./", peer.url).href.replace(/\/$/, "");
    const { folder, network: name } = addresses[role];
    const peerManifest = JSON.parse(await readFile(new URL(`../${folder}/agent-manifest.json`, import.meta.url)));
    const peerConfig = JSON.parse(await readFile(new URL(`../${folder}/${name}.network.json`, import.meta.url)));
    const peerNetwork = new AgentNetwork(peerConfig, name);
    const peerModel = new ScriptedModel([{ tool: `website_${read}`, arguments: args }, { text: answer }]);
    const { desk, ctx, turn, model, actions } = setup([
      { tool: "delivery_sites", arguments: { request } },
      { tool: name, arguments: { request } }, { text: answer }, { text: answer },
    ]);
    desk.sizes.route.vertical = 77881;
    desk.sizes.crated.height = 68883;
    ctx.slyData = { routeDraft: { sizes: desk.sizes, floorPlan: "PRIVATE-SHEET-SENTINEL" } };
    assert.deepEqual(manifest.allowed_peers, Object.values(settings.peers).map(({ url }) => new URL(url).origin));
    assert.equal(manifest.peer_policy.mode, "closed");
    const engine = new Engine({ originUrl: scope.base });
    const events = [];
    engine.onConsent = async ({ peerLabel, peerOrigin, requestText }) => {
      events.push("consent");
      assert.equal(peerLabel, peer.name);
      assert.equal(peerOrigin, new URL(origin).host);
      assert.equal(requestText, request);
      return "allow";
    };
    ctx.requestConsent = info => engine.requestConsent(info);
    ctx.resolveRemote = async (url, chain, parentSpan) => {
      events.push("resolve");
      assert.equal(url, peer.url);
      engine._assertAllowedPeer(origin, manifest);
      register({ register: definition => actions.register({ base, network: name }, definition) });
      return { async invoke(payload) {
        events.push("invoke");
        assert.equal(payload.user_message.text, request);
        assert.deepEqual(payload.sly_data, {});
        assert.doesNotMatch(JSON.stringify(payload), /77881|68883|PRIVATE-SHEET-SENTINEL/);
        const remote = { ...ctx, network: peerNetwork, manifest: peerManifest, isTop: false, baseOrigin: base,
          displayOrigin: origin, frontMan: name, llm: peerModel, history: [], slyData: payload.sly_data };
        return { result: await runAgent(remote, name, payload.user_message.text, parentSpan, chain), slyData: {} };
      } };
    };
    const result = await turn(`${request} My private notes: PRIVATE-SHEET-SENTINEL, 77881 mm, 68883 mm.`);
    assert.equal(result.text, answer);
    assert.deepEqual(events, ["consent", "resolve", "invoke"]);
    assert.deepEqual([...model.toolNames(1)].filter(tool => tool.endsWith("_delivery")).sort(), ["harborgate_delivery", "kestrel_delivery"]);
    assert.doesNotMatch(JSON.stringify([model.calls[1], ...peerModel.calls]), /77881|68883|PRIVATE-SHEET-SENTINEL|routeDraft/);
    assert.match(model.calls[1].messages[0].content, /Exclude floor plans, dimensions, weights/);
    assert.match(peerModel.calls[0].messages[0].content, /Say when the published information does not answer the question/);
    assert.equal(peerModel.toolResults(1)[0].result.status, "ok");
    assert.equal(model.toolResults(2)[0].text, answer);
    assert.equal(desk.plan, null);
  });
}

test("peer follow-ups ask again after a one-time allowance and decline before discovery", async () => {
  const peer = settings.peers.building;
  const request = "Can we uncrate at 11:00?";
  const steps = () => [{ tool: "delivery_sites", arguments: { request } },
    { tool: addresses.building.network, arguments: { request } }, { text: "Follow-up response." }, { text: "Done." }];
  const { ctx, model, turn } = setup([...steps(), ...steps()]);
  const engine = new Engine({ originUrl: scope.base });
  const events = [];
  engine.onConsent = async () => {
    events.push("consent");
    return events.length === 1 ? "allow" : "decline";
  };
  ctx.requestConsent = info => engine.requestConsent(info);
  ctx.resolveRemote = async url => {
    assert.equal(url, peer.url);
    events.push("resolve");
    return { invoke: async () => ({ result: { text: "11:00 is outside the published window." } }) };
  };
  await turn(request);
  await turn(request);
  assert.deepEqual(events, ["consent", "resolve", "consent"]);
  assert.ok(model.calls[6].messages.some(message => message.role === "tool" && /The user declined to contact/.test(message.content)));
});

test("network validators and composition limits catch missing targets, an origin cycle, and budget exhaustion", async () => {
  assert.deepEqual(validateNetwork(network).errors, []);
  const broken = structuredClone(config);
  broken.tools[0].tools.push("no_agent");
  assert.match(validateNetwork(new AgentNetwork(broken, scope.network)).errors.join(), /no_agent/);
  assert.equal(remoteIsInChain(settings.url, scope.base, [scope.base + "::" + scope.network]), true);
  const { ctx, turn, model } = setup([]);
  ctx.composition = { deadline: Date.now() + 1000, agentCalls: 0, maxAgentCalls: 0 };
  assert.match(consumeAgentBudget(ctx.composition), /limit/);
  assert.match((await turn()).text, /limit/);
  assert.equal(model.calls.length, 0);
});
