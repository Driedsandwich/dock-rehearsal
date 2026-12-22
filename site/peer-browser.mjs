import { AgentNetwork, validateNetwork } from "./runtime/kernel.js";
import { cloneData, validateData } from "./runtime/actions.js";
import { reads } from "./shared/contracts.mjs";
import { validReply } from "./plan.mjs";

function isLoopback(host) {
  return host === "localhost" || host.endsWith(".localhost") || host.startsWith("127.") ||
    host === "[::1]" || /^\[::ffff:7f[0-9a-f]{2}:/.test(host);
}
const networkName = /^[a-zA-Z][\w-]{0,79}$/;

export function peerAddress(value, deskOrigin) {
  const url = new URL(value);
  const local = isLoopback(new URL(deskOrigin).hostname);
  const targetIsLocal = isLoopback(url.hostname);
  const supportedProtocol = url.protocol === "https:" || (url.protocol === "http:" && local && targetIsLocal);
  if (!supportedProtocol || (!local && targetIsLocal) ||
      url.username || url.password || url.hash || url.search || url.origin === deskOrigin ||
      !networkName.test(url.pathname.split("/").at(-1))) {
    throw new Error("Enter a cross-origin HTTPS network URL ending in its network name.");
  }
  return url;
}

function asset(base, path) {
  if (typeof path !== "string" || !path) throw new Error("A required public file is missing.");
  const url = new URL(path, base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("A public file points outside the approved site.");
  }
  return url;
}

async function publicFile(url, signal, request) {
  const response = await request(url, { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal });
  if (!response.ok || response.redirected) throw new Error("A public file could not be read.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > 128_000) throw new Error("A public file exceeded its size limit.");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

function networkCallsRead(network, action) {
  const front = network.getAgentSpec(network.findFrontMan());
  return front?.tools?.includes(`website_${action}`) &&
    network.getAgentSpec(`website_${action}`)?.toolbox === `website_${action}`;
}

// Give each approved destination its own frame navigation policy, including
// redirected navigations. The wrapper itself runs this site's transport only.
async function connectFrame(url, name, signal) {
  const host = document.createElement("iframe");
  host.hidden = true;
  host.title = "Approved public read";
  host.referrerPolicy = "no-referrer";
  const origin = new URL(url).origin;
  const moduleURL = new URL("./bridge-frame.mjs", import.meta.url);
  host.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="frame-src ${origin}"><script type="module" src="${moduleURL.href}"></script>`;
  try {
    await new Promise((resolve, reject) => {
      function aborted() { reject(new Error("The site did not answer in time.")); }
      host.addEventListener("load", () => {
        signal.removeEventListener("abort", aborted);
        resolve();
      }, { once: true });
      signal.addEventListener("abort", aborted, { once: true });
      document.body.append(host);
    });
    signal.throwIfAborted();
    const client = host.contentWindow.dockBridgeClient(url, name);
    return {
      connect: () => client.connect(),
      request: (operation, payload) => client.request(operation, payload),
      dispose: () => { client.dispose(); host.remove(); },
    };
  } catch (error) {
    host.remove();
    throw error;
  }
}

export function createPeerBrowser({ request = fetch, connect = connectFrame } = {}) {
  async function inspect(role, peer, signal) {
    const definition = reads[role];
    const url = new URL(peer.url);
    const base = new URL("./", url);
    const name = url.pathname.split("/").at(-1);
    const manifest = cloneData(JSON.parse(await publicFile(asset(base, "agent-manifest.json"), signal, request)));
    const entries = manifest.networks?.filter(entry => entry.name === name);
    if (manifest.brand !== peer.name || entries?.length !== 1 ||
        manifest.actions?.version !== 1 || manifest.coded_tools ||
        !manifest.actions.agentTools?.includes(definition.name)) {
      throw new Error("The site identity or read does not match the requested network.");
    }
    const config = cloneData(JSON.parse(await publicFile(asset(base, entries[0].hocon), signal, request)));
    const network = new AgentNetwork(config, name);
    if (validateNetwork(network).errors.length) throw new Error("The site published an invalid network.");
    if (network.findFrontMan() !== entries[0].front_man || !networkCallsRead(network, definition.name)) {
      throw new Error("The exact network does not declare the expected read.");
    }
    return { brand: manifest.brand, bridge: asset(base, manifest.actions.bridge) };
  }

  async function read(role, peer, args, signal, onDispatch) {
    const definition = reads[role];
    validateData(definition.input, args);
    const { bridge, brand } = await inspect(role, peer, signal);
    // Check the frame document for redirects before loading it in its own origin.
    await publicFile(bridge, signal, request);
    signal.throwIfAborted();
    const client = await connect(bridge.href, brand, signal);
    const abort = () => client.dispose();
    signal.addEventListener("abort", abort, { once: true });
    try {
      await client.connect();
      const catalog = await client.request("catalog");
      const entries = Array.isArray(catalog) && catalog.filter(entry => entry.name === definition.name);
      if (entries?.length !== 1 || entries[0].effect !== "read" || entries[0].availability !== "bridge" ||
          entries[0].inputSchema?.additionalProperties !== false) {
        throw new Error("The site does not expose a compatible public read.");
      }
      const schema = entries[0].inputSchema;
      const expected = definition.input.required;
      if (Object.keys(schema.properties ?? {}).length !== expected.length ||
          schema.required?.length !== expected.length || !expected.every(key => schema.required.includes(key))) {
        throw new Error("The site declares different request fields.");
      }
      validateData(schema, args);
      signal.throwIfAborted();
      const requestId = crypto.randomUUID();
      const pending = client.request("execute", { name: definition.name, args, requestId });
      onDispatch();
      const reply = await pending;
      validateData(definition.output, reply, "reply");
      if (reply.source !== brand || !validReply(role, reply)) throw new Error("The site returned incompatible delivery rules.");
      return reply;
    } finally {
      signal.removeEventListener("abort", abort);
      client.dispose();
    }
  }
  return { inspect, read };
}
