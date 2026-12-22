import { question, reads } from "./shared/contracts.mjs";

export function makeRequests(peers, model) {
  return [
    { role: "maker", peer: { ...peers.maker }, purpose: "Read warranty conditions for uncrating", args: { model } },
    { role: "building", peer: { ...peers.building }, purpose: "Read delivery locations, times and floor rules", args: { topic: question } },
  ];
}

function bounded(signal, run) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error("The site did not answer in time."));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve().then(run).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export class PeerPolicy {
  #entries = [];

  constructor({ browser, consent, now = () => new Date(), timeout = 8500 }) {
    Object.assign(this, { browser, consent, now, timeout });
  }

  ledger() { return structuredClone(this.#entries); }

  async ask(requests, { signal, onReply, onSend, onGranted = () => {} }) {
    if (!await this.consent(requests, signal) || signal.aborted) {
      return { ok: false, reason: "Permission was declined, so neither read was sent." };
    }

    onGranted();
    const results = await Promise.all(requests.map(async ({ role, peer, args }) => {
      const origin = new URL(peer.url).origin;
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(this.timeout)]);
      let attempted = false;
      try {
        const reply = await bounded(deadline, () => this.browser.read(role, peer, args, deadline, () => {
          if (attempted || deadline.aborted) return;
          attempted = true;
          this.#entries.push({
            name: peer.name, origin, at: this.now().toISOString(), action: reads[role].name,
            fields: Object.keys(args),
          });
          onSend();
        }));
        const received = { role, origin, at: this.now().toISOString(), reply };
        onReply(role, received);
        return received;
      } catch {
        const reason = deadline.aborted
          ? `${peer.name} did not answer in time.`
          : `${peer.name} could not be verified or returned an unusable reply.`;
        const received = { role, origin, reason };
        if (!signal.aborted) onReply(role, received);
        return received;
      }
    }));
    const failure = results.find(result => result.reason);
    if (failure) return { ok: false, reason: failure.reason };
    return { ok: true, ...Object.fromEntries(results.map(result => [result.role, result])) };
  }
}
