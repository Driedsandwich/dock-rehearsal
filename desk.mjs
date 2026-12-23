import { checkRoute, routeStatus, routeVerdict, sample, sizeFields, validateSizes } from "./route.mjs";
import { combinePlan } from "./plan.mjs";
import { makeRequests } from "./peer-policy.mjs";

const failure = reason => ({ ok: false, reason });

export class Desk {
  constructor({ peers, policy, change = () => {}, review = async () => false, pace = async () => {} }) {
    Object.assign(this, { peers, policy, change, review, pace });
    this.sizes = structuredClone(sample);
    this.mode = "crated";
    this.plan = null;
    this.beforePlan = null;
    this.pending = null;
    this.revision = 0;
    this.replies = {};
    this.notice = "";
    this.planIssue = "";
  }

  get route() { return checkRoute(this.sizes[this.mode], this.sizes.route); }

  get verdict() { return routeVerdict(this.route, this.mode, Boolean(this.plan)); }

  report() {
    if (this.plan) return { text: "Uncrated: clears. An uncrated move-in plan is ready.", checklist: this.plan.rows.map(item => item.text) };
    const verdict = this.verdict;
    if (verdict.tone === "pending") return { text: `${verdict.label}: ${verdict.title}. ${verdict.detail}. ${this.uncratingIssue()}` };
    if (this.pending) return { text: "The desk is waiting for permission or site replies." };
    if (this.route.fits) return { text: this.notice || "The crated load clears the checked openings and corner. No uncrating is needed." };
    const stop = this.route.firstStop;
    const place = stop.label === "Corner" ? "Corner C2" : stop.label;
    const uncrated = checkRoute(this.sizes.uncrated, this.sizes.route);
    const text = uncrated.fits
      ? `Crated, the load is too big for ${place}. Uncrated, it fits the route, but permission to uncrate is not confirmed. Next step: ask both sites.`
      : `Crated, the load is too big for ${place}. Uncrated, it still does not fit the route. The plan drawing shows where.`;
    return { text: this.notice ? `${this.notice} ${text}` : text };
  }

  select(mode) {
    if (!["crated", "uncrated"].includes(mode)) return failure("Choose Crated or Uncrated.");
    this.mode = mode;
    this.change();
    return { ok: true };
  }

  clearPlan() {
    this.pending?.abort();
    this.pending = null;
    this.plan = null;
    this.beforePlan = null;
    this.replies = {};
    this.notice = "";
    this.planIssue = "";
    this.revision++;
  }

  save(sizes) {
    const result = validateSizes(sizes);
    if (!result.ok) return result;
    this.clearPlan();
    this.sizes = structuredClone(sizes);
    this.change();
    return { ok: true };
  }

  async editSize({ field, value }, { signal, slyData } = {}) {
    const item = sizeFields.find(({ group, key }) => `${group}.${key}` === field);
    if (!item) return failure("Choose a listed size or weight field.");
    const revision = this.revision;
    if (slyData?.routeDraft && slyData.routeDraft.revision !== revision) {
      return failure("The sizes changed since the last read. Read the current plan and ask again.");
    }
    const sizes = structuredClone(this.sizes);
    sizes[item.group][item.key] = value;
    const valid = validateSizes(sizes);
    if (!valid.ok) return valid;
    if (signal?.aborted || !await this.review(`Change this desk’s ${item.label} to ${value} ${item.unit}`, signal)) {
      return failure("The size change was stopped.");
    }
    if (signal?.aborted || this.revision !== revision) return failure("The desk changed before the edit could be applied.");
    this.save(sizes);
    return { ok: true, text: "The size was changed on this desk.", status: this.report().text };
  }

  setPeers(peers) {
    this.clearPlan();
    this.peers = structuredClone(peers);
    this.change();
  }

  async ask(model, { signal } = {}) {
    if (this.pending) return failure("A request is already in progress.");
    const gate = new AbortController();
    const combined = signal ? AbortSignal.any([gate.signal, signal]) : gate.signal;
    if (combined.aborted) return failure("The reads were stopped.");
    const previous = { mode: this.mode, plan: this.plan, replies: this.replies, planIssue: this.planIssue };
    const previousUndo = this.beforePlan;
    this.pending = gate;
    this.change();
    let display = Promise.resolve();
    const current = () => this.pending === gate && !combined.aborted;
    try {
      const requested = await this.policy.ask(makeRequests(this.peers, model), {
        signal: combined,
        onGranted: () => {
          if (!current()) return;
          this.plan = null;
          this.beforePlan = null;
          this.replies = {};
          this.notice = "";
          this.planIssue = "";
          this.change();
        },
        onSend: () => { if (current()) this.change(); },
        onReply: (role, reply) => {
          display = display.then(async () => {
            if (!current()) return;
            this.replies[role] = reply;
            this.change();
            await this.pace();
          });
        },
      });
      await display;
      if (!current()) return failure("The reads were stopped.");
      if (!requested.ok) {
        this.notice = this.planIssue = requested.reason;
        return failure(requested.reason);
      }
      const plan = combinePlan({ ...requested, model, uncratedFits: checkRoute(this.sizes.uncrated, this.sizes.route).fits });
      if (!plan.ok) {
        this.notice = this.planIssue = plan.reason;
        return plan;
      }
      this.beforePlan = previous;
      this.plan = { ...plan, model };
      this.mode = "uncrated";
      this.notice = "Move-in plan updated.";
      return { ok: true, ...this.report() };
    } finally {
      if (this.pending === gate) {
        if (combined.aborted) {
          this.plan = previous.plan;
          this.beforePlan = previousUndo;
          this.replies = previous.replies;
          this.notice = "The reads were stopped.";
          this.planIssue = this.notice;
        }
        this.pending = null;
        this.change();
      }
    }
  }

  undo() {
    if (this.pending || !this.beforePlan) return failure("There is no completed merge to undo.");
    const previous = this.beforePlan;
    Object.assign(this, previous, { beforePlan: null, notice: "The previous route view was restored." });
    this.change();
    return { ok: true };
  }

  describeRoute() {
    const verdict = this.verdict;
    if (verdict.tone !== "pending") return routeStatus(this.route);
    return this.uncratingIssue();
  }

  uncratingIssue() {
    const maker = this.replies.maker?.reply;
    const building = this.replies.building?.reply;
    const missing = maker && building ? "The two replies are being checked for compatible conditions."
      : maker ? "The building’s delivery rules are missing."
      : building ? "The manufacturer’s terms are missing."
      : "Both sites must reply before a plan can be made.";
    return this.pending ? missing : this.planIssue || missing;
  }
}
