import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { createPeerBrowser, peerAddress } from "../site/peer-browser.mjs";
import { PeerPolicy, makeRequests } from "../site/peer-policy.mjs";
import { Desk } from "../site/desk.mjs";
import { registerActions as makerActions } from "../peers/kestrel-instruments/bridge/bridge-actions.js";
import { registerActions as buildingActions } from "../peers/harborgate-tower/bridge/bridge-actions.js";
import { modelNumber, question, reads } from "../shared/contracts.mjs";
import { addresses } from "../scripts/project.mjs";

const peers = Object.fromEntries(["maker", "building"].map(role => [role, {
  name: addresses[role].name, url: new URL(addresses[role].network, addresses[role].public).href,
}]));
const signals = () => new AbortController().signal;
const dispatches = { maker: makerActions, building: buildingActions };

function fakeBrowser({ transform = (_, result) => result, editManifest = (_, result) => result, network = (_, result) => result } = {}) {
  const events = [];
  const request = async (target, options) => {
    const url = new URL(target);
    const role = Object.keys(peers).find(role => new URL(peers[role].url).origin === url.origin);
    events.push({ request: url.href, options });
    if (!role) throw new Error("Outside test origin");
    const content = await readFile(new URL(`../${addresses[role].folder}${url.pathname}`, import.meta.url), "utf8");
    if (url.pathname === "/agent-manifest.json") return Response.json(editManifest(role, JSON.parse(content)));
    if (url.pathname.endsWith(".network.json")) return Response.json(network(role, JSON.parse(content)));
    return new Response(content);
  };
  const connect = url => {
    const role = Object.keys(peers).find(role => new URL(peers[role].url).origin === new URL(url).origin);
    const scope = { base: url, network: addresses[role].network };
    const actions = new ActionRegistry();
    dispatches[role]({ register: definition => actions.register(scope, definition) });
    const [entry] = actions.entries.values();
    return {
      connect: async () => { events.push({ frame: url }); },
      async request(type, payload) {
        if (type === "catalog") return [{
          name: entry.name, effect: entry.effect, inputSchema: entry.inputSchema, availability: entry.availability,
        }];
        events.push({ role, ...payload });
        const plan = actions.prepare({ kind: "action", action: entry.ref, arguments: payload.args });
        const [receipt] = await actions.execute(plan, async () => true, payload.requestId);
        return transform(role, receipt.result);
      },
      dispose: () => {},
    };
  };
  return { browser: createPeerBrowser({ request, connect }), events };
}

function policyOptions(overrides = {}) {
  return { signal: signals(), onReply() {}, onSend() {}, ...overrides };
}

test("consent precedes even manifest discovery and declining sends nothing", async () => {
  const { browser, events } = fakeBrowser();
  let decide;
  const consent = () => new Promise(resolve => { decide = resolve; });
  const policy = new PeerPolicy({ browser, consent });
  const result = policy.ask(makeRequests(peers, modelNumber), policyOptions());
  assert.equal(events.length, 0);
  assert.deepEqual(policy.ledger(), []);
  decide(false);
  assert.equal((await result).ok, false);
  assert.deepEqual(events, []);
});

test("only the two declared values cross origins, with no route sentinels or credential headers", async () => {
  const { browser, events } = fakeBrowser();
  const shown = [];
  const policy = new PeerPolicy({ browser, consent: requests => { shown.push(...requests); return true; } });
  const desk = new Desk({ peers, policy });
  desk.sizes.route.dock = 77777;
  desk.sizes.crated.height = 68888;
  desk.sizes.uncrated.mass = 56666;
  desk.floorPlan = "PRIVATE-FLOORPLAN-SENTINEL";
  assert.equal((await desk.ask(modelNumber)).ok, true);
  assert.deepEqual(shown.map(({ args }) => args), [{ model: modelNumber }, { topic: question }]);
  const payloads = events.filter(event => event.args).sort((x, y) => x.role.localeCompare(y.role));
  assert.deepEqual(payloads.map(event => event.args), [{ topic: question }, { model: modelNumber }]);
  assert.ok(payloads.every(payload => Object.keys(payload).sort().join() === "args,name,requestId,role"));
  assert.doesNotMatch(JSON.stringify(events), /77777|68888|56666|PRIVATE-FLOORPLAN|Authorization/);
  assert.ok(events.filter(event => event.request).every(({ options }) =>
    options.credentials === "omit" && options.redirect === "error" && options.referrerPolicy === "no-referrer"));
  assert.deepEqual(policy.ledger().map(entry => entry.fields).flat().sort(), ["model", "topic"]);
  assert.equal(policy.ledger().length, 2);
});

test("unknown model returns a refusal without invented terms", async () => {
  const { browser } = fakeBrowser();
  for (const model of ["?", "X".repeat(48)]) {
    const result = await browser.read("maker", peers.maker, { model }, signals(), () => {});
    assert.equal(result.status, "unknown model");
    assert.equal(result.terms, undefined);
  }
});

test("each bridge rejects extra, missing and badly sized arguments", () => {
  for (const [role, invalid] of [
    ["maker", [{}, { model: "" }, { model: "X".repeat(49) }, { model: modelNumber, width: 3 }]],
    ["building", [{}, { topic: "other" }, { topic: question, site: "private" }]],
  ]) {
    const registry = new ActionRegistry();
    dispatches[role]({ register: definition => registry.register({ base: peers[role].url, network: role }, definition) });
    const [entry] = registry.entries.values();
    assert.deepEqual(entry.callerOrigins, ["*"]);
    assert.equal(entry.effect, "read");
    for (const args of invalid) assert.throws(() => registry.prepare({ kind: "action", action: entry.ref, arguments: args }));
  }
});

for (const [title, variant] of [
  ["bad reply shape", { transform: (role, result) => role === "maker" ? { ...result, extra: true } : result }],
  ["wrong reply name", { transform: (role, result) => role === "maker" ? { ...result, source: "Other" } : result }],
  ["wrong manifest brand", { editManifest: (_, manifest) => ({ ...manifest, brand: "Other" }) }],
  ["missing exact network", { editManifest: (_, manifest) => ({ ...manifest, networks: [] }) }],
  ["different asset origin", { editManifest: (_, manifest) => {
    manifest.networks[0].hocon = "https://unapproved.example/network.json"; return manifest;
  } }],
  ["malformed network", { network: (_, source) => { source.tools[0].tools = ["missing"]; return source; } }],
  ["slow reply", { transform: (role, result) => role === "maker" ? new Promise(() => {}) : result }],
]) {
  test(`fails closed for ${title}`, async () => {
    const { browser, events } = fakeBrowser(variant);
    const policy = new PeerPolicy({ browser, consent: async () => true, timeout: title === "slow reply" ? 75 : 1000 });
    const desk = new Desk({ peers, policy });
    // AbortSignal.timeout is intentionally unref'ed by Node.
    const keepAlive = setInterval(() => {}, 20);
    try {
      const result = await desk.ask(modelNumber);
      assert.equal(result.ok, false);
      assert.equal(desk.plan, null);
      assert.equal(desk.mode, "crated");
      assert.match(result.reason, title === "slow reply" ? /in time/ : /unusable/);
      if (title === "different asset origin") assert.ok(events.every(event => !event.request?.includes("unapproved")));
    } finally { clearInterval(keepAlive); }
  });
}

test("reverse arrivals produce an identical plan only when both are ready, and undo keeps the ledger", async () => {
  const exercise = async order => {
    const fixture = fakeBrowser();
    const waits = {};
    const browser = {
      read: async (...args) => {
        const result = await fixture.browser.read(...args);
        await new Promise(resolve => { waits[args[0]] = resolve; });
        return result;
      },
    };
    const policy = new PeerPolicy({ browser, consent: async () => true, now: () => new Date("2026-01-18T00:00Z") });
    const snapshots = [];
    const desk = new Desk({ peers, policy, change: () => snapshots.push({ replies: Object.keys(desk.replies), plan: desk.plan }) });
    const pending = desk.ask(modelNumber);
    while (!waits.maker || !waits.building) await new Promise(resolve => setTimeout(resolve, 1));
    waits[order[0]]();
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.deepEqual(Object.keys(desk.replies), [order[0]]);
    assert.equal(desk.plan, null);
    waits[order[1]]();
    assert.equal((await pending).ok, true);
    assert.equal(desk.mode, "uncrated");
    assert.equal(snapshots.find(snapshot => snapshot.plan).replies.length, 2);
    const combined = desk.plan;
    assert.equal(desk.undo().ok, true);
    assert.equal(desk.plan, null);
    assert.equal(desk.mode, "crated");
    assert.equal(policy.ledger().length, 2);
    return combined;
  };
  assert.deepEqual(await exercise(["maker", "building"]), await exercise(["building", "maker"]));
});

function assertPreview(desk, reason) {
  assert.equal(desk.plan, null);
  assert.deepEqual(desk.verdict, {
    label: "Uncrated", tone: "pending", title: "fits the turn", detail: "Permission to uncrate not confirmed",
  });
  assert.match(desk.describeRoute(), reason);
  assert.match(desk.report().text, /^Uncrated: fits the turn\. Permission to uncrate not confirmed\./);
  assert.match(desk.report().text, reason);
}

test("uncrated fit without replies stays neutral and names the missing replies", () => {
  const desk = new Desk({ peers });
  assert.equal(desk.select("uncrated").ok, true);
  assertPreview(desk, /Both sites must reply/);
});

test("either single reply keeps the fit neutral while its counterpart is pending", async () => {
  for (const [first, reason] of [["maker", /building’s delivery rules are missing/], ["building", /manufacturer’s terms are missing/]]) {
    const { browser } = fakeBrowser();
    let release;
    let visible;
    const remaining = new Promise(resolve => { release = resolve; });
    const firstVisible = new Promise(resolve => { visible = resolve; });
    const policy = new PeerPolicy({ consent: async () => true, browser: { async read(...args) {
      if (args[0] !== first) await remaining;
      return browser.read(...args);
    } } });
    const desk = new Desk({ peers, policy, pace: async () => { visible(); } });
    desk.select("uncrated");
    const asked = desk.ask(modelNumber);
    await firstVisible;
    try { assertPreview(desk, reason); } finally { release(); }
    assert.equal((await asked).ok, true);
  }
});

test("visitor decline leaves the uncrated fit neutral and sends no read", async () => {
  const { browser, events } = fakeBrowser();
  const desk = new Desk({ peers, policy: new PeerPolicy({ browser, consent: async () => false }) });
  desk.select("uncrated");
  assert.equal((await desk.ask(modelNumber)).ok, false);
  assertPreview(desk, /Permission was declined, so neither read was sent/);
  assert.deepEqual(events, []);
});

for (const [title, transform, reason] of [
  ["manufacturer refusal", (role, reply) => role === "maker" ? { ...reply, terms: { ...reply.terms, permitsUncrating: false } } : reply,
    /manufacturer did not authorize/],
  ["incompatible locations", (role, reply) => role === "building" ? { ...reply, places: reply.places.filter(place => !place.enclosedIndoors) } : reply,
    /No building location and time window/],
]) {
  test(`two replies with ${title} keep the uncrated fit neutral`, async () => {
    const { browser } = fakeBrowser({ transform });
    const desk = new Desk({ peers, policy: new PeerPolicy({ browser, consent: async () => true }) });
    desk.select("uncrated");
    assert.equal((await desk.ask(modelNumber)).ok, false);
    assertPreview(desk, reason);
  });
}

test("compatible replies confirm the route, and Undo restores the neutral preview", async () => {
  const { browser } = fakeBrowser();
  const desk = new Desk({ peers, policy: new PeerPolicy({ browser, consent: async () => true }) });
  desk.select("uncrated");
  assert.equal((await desk.ask(modelNumber)).ok, true);
  assert.deepEqual(desk.verdict, { label: "Uncrated", tone: "clear", title: "clears", detail: "" });
  assert.match(desk.report().text, /^Uncrated: clears\./);
  assert.equal(desk.report().checklist.length, 4);
  desk.undo();
  assertPreview(desk, /Both sites must reply/);
});

for (const [role, label, expected] of [
  ["maker", "Try the QX-7 warranty read", /shock logger is photographed/],
  ["building", "Try the delivery rules read", /6 mm steel plate/],
]) {
  test(`the ${role} page uses the local public read under all four palettes`, async () => {
    const pageUrl = new URL(`../${addresses[role].folder}/index.html`, import.meta.url);
    const html = await readFile(pageUrl, "utf8");
    assert.match(html, /rel="icon" href="data:image\/svg\+xml,/);
    assert.equal(html.match(/<button\b/g).length, 1);
    assert.ok(html.includes(label));
    assert.match(html, /Example site run by the Dock Rehearsal project\./);
    assert.match(html, /href="\.\/shared\/palette\.css"/);
    assert.match(await readFile(new URL("./shared/palette.css", pageUrl), "utf8"), /--plan-ground:/);
    {
      const elements = { "try-read": { disabled: true }, "read-result": {} };
      elements["try-read"].addEventListener = (event, handler) => {
        assert.equal(event, "click");
        elements["try-read"].click = handler;
      };
      const original = { document: globalThis.document, location: globalThis.location };
      try {
        globalThis.location = pageUrl;
        globalThis.document = { baseURI: pageUrl.href, body: { dataset: { site: role } }, getElementById: id => elements[id] };
        await import(`../shared/peer.mjs?test=${role}`);
        assert.equal(elements["try-read"].disabled, false);
        elements["try-read"].click();
        assert.match(elements["read-result"].textContent, /^Public read returned\./);
        assert.match(elements["read-result"].textContent, expected);
      } finally {
        Object.assign(globalThis, original);
      }
    }
  });
}

test("peer URLs are exact HTTPS networks except in a loopback desk", () => {
  const publicOrigin = "https://desk.example";
  assert.equal(peerAddress("https://peer.example/subpath/agent", publicOrigin).origin, "https://peer.example");
  assert.equal(peerAddress("http://[::1]:8082/agent", "http://localhost:8080").hostname, "[::1]");
  for (const url of [
    "http://other.example/agent", "https://desk.example/agent", "http://localhost:8081/agent",
    "https://localhost/agent", "https://peer.example/", `https://a:b${"@"}peer.example/agent`, "https://peer.example/agent?key=1",
  ]) assert.throws(() => peerAddress(url, publicOrigin));
});

test("the desk report names the crated stop, the uncrated fit and the next step without sizes", () => {
  const desk = new Desk({ peers: {}, policy: {} });
  const text = desk.report().text;
  assert.match(text, /too big for Corner C2\. Uncrated, it fits the route, but permission to uncrate is not confirmed\. Next step: ask both sites\./);
  assert.doesNotMatch(text, /\d{2,}/);
  const sizes = structuredClone(desk.sizes);
  sizes.uncrated.length = 9000;
  assert.equal(desk.save(sizes).ok ?? true, true);
  assert.match(desk.report().text, /Uncrated, it still does not fit the route/);
});
