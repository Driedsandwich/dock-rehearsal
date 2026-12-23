import { settings } from "./settings.mjs";
import { Desk } from "./desk.mjs";
import { createPeerBrowser, peerAddress } from "./peer-browser.mjs";
import { PeerPolicy } from "./peer-policy.mjs";
import { modelNumber } from "./shared/contracts.mjs";
import { renderDrawing } from "./drawing.mjs";
import { checkRoute, gates, millimeters, routeVerdict, sizeFields } from "./route.mjs";
import { formatReceiptTime, sheetRows, sheetScope, sheetText } from "./plan.mjs";

const roles = { maker: "Manufacturer", building: "Building" };
const questions = {
  maker: "Can it be uncrated before final position?",
  building: "Where, when and on what floor protection?",
};
const id = key => document.getElementById(key);
const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};

export let page;
export function startPage() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const compact = matchMedia("(max-width: 1050px)");
  const browser = createPeerBrowser();
  const policy = new PeerPolicy({ browser, consent: (requests, signal) => permission(requests, false, signal) });
  const desk = new Desk({
    peers: settings.peers, policy, change: render, review: previewEdit,
    pace: () => new Promise(resolve => setTimeout(resolve, reduce.matches ? 0 : 240)),
  });
  const defaultModel = modelNumber;
  id("model-name").textContent = defaultModel;

  function permission(requests, identityOnly, signal) {
    const items = requests.map(({ peer, args, purpose }) => {
      const item = node("li");
      item.append(node("strong", peer.name), node("div", new URL(peer.url).origin));
      item.append(node("div", identityOnly ? peer.url : purpose));
      if (!identityOnly) {
        for (const [key, value] of Object.entries(args)) {
          item.append(node("div", `${key === "model" ? "Model number" : "Question tag"}: ${value}`));
        }
      }
      return item;
    });
    return reviewContact({ items,
      heading: identityOnly ? "Check these site identities?" : "Send these two questions?",
      note: identityOnly ? "This reads public site files to verify the declared names and origins."
        : "Each site receives the value below. Two compatible replies update this desk’s plan. Floor plan and size fields sent: 0.",
      approve: identityOnly ? "Check names and origins" : "Allow both reads",
    }, signal);
  }

  async function reviewFollowUp({ peerLabel, peerOrigin, requestText }) {
    const item = node("li");
    item.append(node("strong", peerLabel), node("div", peerOrigin), node("p", requestText));
    const approved = await reviewContact({ items: [item], heading: "Send this follow-up question?",
      note: "The site’s agent answers this question using your selected AI provider. The desk plan uses the two public reads.",
      approve: "Allow this question",
    });
    return approved ? "allow" : "decline";
  }

  function reviewContact({ items, heading, note, approve }, signal) {
    const dialog = id("permission");
    if (dialog.open || signal?.aborted) return Promise.resolve(false);
    id("permission-heading").textContent = heading;
    id("permission-note").textContent = note;
    id("permission-items").replaceChildren(...items);
    id("approve").textContent = approve;
    dialog.returnValue = "";
    return new Promise(resolve => {
      const stop = () => dialog.close("decline");
      signal?.addEventListener("abort", stop, { once: true });
      dialog.addEventListener("close", () => {
        signal?.removeEventListener("abort", stop);
        resolve(dialog.returnValue === "allow");
      }, { once: true });
      dialog.showModal();
    });
  }

  let activePreview;
  function previewEdit(text, signal) {
    activePreview?.(false);
    const bar = id("edit-notice");
    bar.hidden = false;
    id("edit-preview").textContent = `${text} in 4 seconds.`;
    return new Promise(resolve => {
      const stop = () => finish(false);
      const timer = setTimeout(() => finish(true), 4000);
      function finish(allowed) {
        clearTimeout(timer);
        signal?.removeEventListener("abort", stop);
        if (document.activeElement === id("stop-edit")) document.querySelector("#ns-input")?.focus();
        id("stop-edit").onclick = null;
        bar.hidden = true;
        activePreview = undefined;
        resolve(allowed);
      }
      activePreview = finish;
      id("stop-edit").onclick = stop;
      if (document.activeElement?.closest("#agent-app")) id("stop-edit").focus();
      signal?.addEventListener("abort", stop, { once: true });
    });
  }

  function sourceMark(role, title) {
    const marker = node("span", undefined, `attribution source-${role}`);
    const badge = node("span", role === "maker" ? "M" : "B", "source-shape");
    badge.setAttribute("role", "img");
    badge.setAttribute("aria-label", title);
    marker.append(badge);
    return marker;
  }

  function line(row, punctuation = ".") {
    const fragment = document.createDocumentFragment();
    const cut = row.text.lastIndexOf(" ");
    fragment.append(document.createTextNode(row.text.slice(0, cut + 1)));
    const end = node("span", row.text.slice(cut + 1), "source-end");
    end.append(...row.sources.map(source => sourceMark(source.role, `${source.name} · ${source.condition}`)), punctuation);
    fragment.append(end);
    return fragment;
  }

  let displayed = {};
  let drawingKey = "";
  function render() {
    const result = desk.route;
    const { route, crated, uncrated } = desk.sizes;
    for (const [mode, size] of Object.entries({ crated, uncrated })) {
      id(mode).setAttribute("aria-pressed", String(mode === desk.mode));
      id(`${mode}-summary`).replaceChildren(`${[size.length, size.width].map(millimeters).join(" × ")} × `,
        node("span", `${millimeters(size.height)} mm,`, "with-unit"), " ",
        node("span", `${millimeters(size.mass)} kg`, "with-unit"));
    }
    const key = JSON.stringify([desk.sizes, desk.mode, compact.matches, Boolean(desk.plan)]);
    if (drawingKey !== key) {
      drawingKey = key;
      const extent = Math.max(crated.length, crated.width, uncrated.length, uncrated.width);
      const other = desk.mode === "crated" ? "uncrated" : "crated";
      const comparison = desk.plan ? { mode: other, result: checkRoute(desk.sizes[other], route) } : null;
      renderDrawing(id("route-plan"), route, result, desk.mode, { extent, compact: compact.matches, comparison });
      const verdicts = comparison ? [desk.verdict, routeVerdict(comparison.result, other, true)] : [desk.verdict];
      id("drawing-verdicts").replaceChildren(...verdicts.map(({ label, title, tone, detail }) => {
        const card = node("div", undefined, `drawing-verdict ${tone}-verdict`);
        const heading = node("p");
        const labelPart = node("span", `${label}: `, "verdict-label");
        heading.append(labelPart, node("strong", title, "verdict-title"));
        card.append(heading);
        if (detail) card.append(node("p", detail, "verdict-detail"));
        return card;
      }));
      const values = [route.dock, route.elevator, [route.horizontal, route.vertical], route.lab];
      id("station-key").replaceChildren(...gates.map(([, gate, label], index) => {
        const item = node("li");
        const name = gate === "D1" ? "Loading dock (Bay 2)" : gate === "C2" ? "Corner C2" : label;
        item.append(`${name} · `, node("span", `${[values[index]].flat().map(millimeters).join(" / ")} mm`));
        return item;
      }));
      id("route-checks").replaceChildren(...result.checks.map(check => {
        const detail = check.key === "corner"
          ? check.tooWide ? "footprint too wide" : `${millimeters(check.maxLength)} mm maximum turning length`
          : `${millimeters(check.opening)} mm opening`;
        return node("li", `${check.label} · ${detail} · ${check.fits ? "clears" : "stops"}`);
      }));
    }
    id("route-summary").textContent = desk.describeRoute();
    const sent = policy.ledger();
    id("sent-count").textContent = `${sent.length} reads`;
    id("sent-entries").replaceChildren(...sent.map(entry => node("li",
      `${entry.name} · ${entry.origin} · ${formatReceiptTime(entry.at)} · ${entry.fields.join(", ")}`)));
    for (const role of Object.keys(roles)) {
      const card = id(`${role}-reply`);
      const reply = desk.replies[role];
      const peer = desk.peers[role];
      const displayKey = JSON.stringify([peer, reply, Boolean(desk.pending)]);
      if (displayed[role] === displayKey) continue;
      const arrived = reply?.reply && !card.classList.contains("received");
      displayed[role] = displayKey;
      const meta = node("div", undefined, "response-meta");
      const label = node("span", undefined, `source source-${role}`);
      const mark = node("span", role === "maker" ? "M" : "B", "source-shape");
      mark.setAttribute("aria-hidden", "true");
      label.append(mark, roles[role]);
      meta.append(label, node("span", reply?.reply ? "✓ Responded" : reply ? "Unavailable" : desk.pending ? "Waiting" : "Ready", "responded"));
      const port = node("span", undefined, `port port-${role}`);
      port.setAttribute("aria-hidden", "true");
      const copy = reply?.reply?.message || reply?.reason || questions[role];
      const heading = node("h2", peer.name);
      const host = new URL(peer.url).host;
      card.replaceChildren(heading, node("div", host, "response-host"), meta, node("p", copy), port);
      if (arrived || !reply?.reply) card.classList.toggle("received", Boolean(reply?.reply));
    }
    id("responses").classList.toggle("connected", Boolean(desk.plan));
    id("merge").hidden = !desk.plan;
    id("result").hidden = !desk.plan;
    id("undo").disabled = !desk.beforePlan || Boolean(desk.pending);
    id("ask-sites").disabled = Boolean(desk.pending);
    id("change-peers").disabled = Boolean(desk.pending);
    if (desk.plan) {
      const { rows, options } = desk.plan;
      const copy = [];
      if (options.length > 1) {
        copy.push(node("p", "Choose one uncrating window."));
        const list = node("ul");
        list.append(...rows.slice(0, options.length).map(row => {
          const item = node("li");
          item.append(line(row));
          return item;
        }));
        copy.push(list);
      }
      const instructions = node("p");
      const inline = rows.slice(options.length > 1 ? options.length : 0, -1);
      inline.forEach((row, index) => {
        const text = index ? row.text[0].toLowerCase() + row.text.slice(1) : row.text;
        if (index) instructions.append(index === inline.length - 1 ? ", then " : ", ");
        instructions.append(line({ ...row, text }, index === inline.length - 1 ? "." : ""));
      });
      if (instructions.childNodes.length) copy.push(instructions);
      id("plan-copy").replaceChildren(...copy);
      id("tilt").replaceChildren(line(rows.at(-1)));
    }
    const status = desk.pending
      ? Object.entries(desk.replies).map(([role, reply]) => `${desk.peers[role].name} ${reply.reply ? "replied" : "is unavailable"}.`).join(" ") || "Waiting for permission or replies."
      : desk.notice;
    id("desk-status").classList.toggle("sr-only", status === "Move-in plan updated.");
    if (id("desk-status").textContent !== status) id("desk-status").textContent = status;
  }

  function editors() {
    const groups = [["crated", "Crated load"], ["uncrated", "Uncrated load"], ["route", "Route"]];
    for (const [group, label] of groups) {
      const fields = node("fieldset", undefined, group === "route" ? "wide" : undefined);
      fields.append(node("legend", label));
      for (const item of sizeFields.filter(field => field.group === group)) {
        const field = node("label", `${item.label} (${item.unit})`);
        const input = node("input");
        Object.assign(input, {
          id: `size-${group}-${item.key}`, type: "number", required: true, min: item.min, max: item.max, step: "any",
        });
        field.append(input);
        fields.append(field);
      }
      id("size-fields").append(fields);
    }
  }

  id("edit-sizes").onclick = () => {
    for (const { group, key } of sizeFields) id(`size-${group}-${key}`).value = desk.sizes[group][key];
    id("size-error").textContent = "";
    id("size-dialog").showModal();
  };
  id("size-form").onsubmit = event => {
    event.preventDefault();
    const values = structuredClone(desk.sizes);
    for (const { group, key } of sizeFields) values[group][key] = id(`size-${group}-${key}`).valueAsNumber;
    const updated = desk.save(values);
    if (updated.ok) {
      id("size-dialog").close();
      id("desk-status").textContent = desk.describeRoute();
    } else id("size-error").textContent = updated.reason;
  };

  id("change-peers").onclick = () => {
    for (const role of Object.keys(roles)) {
      id(`${role}-name`).value = desk.peers[role].name;
      id(`${role}-url`).value = desk.peers[role].url;
    }
    id("peer-error").textContent = "";
    id("peer-dialog").showModal();
  };
  id("peer-form").onsubmit = async event => {
    event.preventDefault();
    const prospects = {};
    try {
      for (const role of Object.keys(roles)) {
        const name = id(`${role}-name`).value.trim();
        const url = peerAddress(id(`${role}-url`).value.trim(), location.origin);
        if (!name) throw new Error("Enter both published site names.");
        prospects[role] = { name, url: url.href };
      }
      if (new URL(prospects.maker.url).origin === new URL(prospects.building.url).origin) {
        throw new Error("Choose two distinct origins.");
      }
    } catch (error) { id("peer-error").textContent = error.message; return; }

    id("peer-dialog").close();
    if (!await permission(Object.values(prospects).map(peer => ({ peer })), true)) {
      id("change-peers").focus();
      return;
    }
    id("change-peers").disabled = true;
    id("ask-sites").disabled = true;
    id("desk-status").textContent = "Checking the published site identities.";
    try {
      await Promise.all(Object.entries(prospects).map(([role, peer]) => browser.inspect(role, peer, AbortSignal.timeout(8500))));
      desk.setPeers(prospects);
      id("desk-status").textContent = "Sites verified. Ask both sites to review the questions.";
    } catch {
      id("peer-error").textContent = "A declared name, origin or read did not match, or the site did not answer.";
      id("desk-status").textContent = id("peer-error").textContent;
      id("peer-dialog").showModal();
    } finally {
      id("change-peers").disabled = false;
      id("ask-sites").disabled = false;
      if (!id("peer-dialog").open) id("change-peers").focus();
    }
  };

  id("export").onclick = () => {
    const plan = desk.plan;
    if (!plan) return;
    const sheet = id("move-sheet");
    const chooser = id("sheet-option");
    chooser.replaceChildren(...plan.options.map(({ place, start, end }, i) => {
      const option = node("option", `${place} · ${start}–${end}`);
      option.value = String(i);
      return option;
    }));
    id("sheet-choose").hidden = plan.options.length === 1;
    const paper = () => {
      sheet.replaceChildren(node("p", `${plan.model} · Uncrated route to Lab 3F`), ...sheetRows(plan, chooser.selectedIndex).map(row => {
        const block = node("div", undefined, "sheet-row");
        block.append(node("strong", row.text), ...row.sources.map(source =>
          node("p", `${source.name} · ${formatReceiptTime(source.at)} · ${source.condition}`, "sheet-source")));
        return block;
      }), node("p", sheetScope, "sheet-scope"));
    };
    chooser.onchange = paper;
    paper();
    id("text-sheet").onclick = () => {
      const url = URL.createObjectURL(new Blob([sheetText(plan, plan.model, chooser.selectedIndex)], { type: "text/plain;charset=utf-8" }));
      const download = node("a");
      download.href = url;
      download.download = "move-in-sheet.txt";
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    id("sheet-dialog").showModal();
  };

  id("print-sheet").onclick = () => window.print();
  for (const button of document.querySelectorAll("[data-close]")) button.onclick = () => button.closest("dialog").close();
  id("approve").onclick = () => id("permission").close("allow");
  id("decline").onclick = () => id("permission").close("decline");
  id("ask-sites").onclick = async () => {
    await desk.ask(defaultModel);
    id(desk.plan ? "result-title" : "ask-sites").focus();
  };
  id("result-title").tabIndex = -1;
  id("undo").onclick = () => { if (desk.undo().ok) id("ask-sites").focus(); };
  id("crated").onclick = () => desk.select("crated");
  id("uncrated").onclick = () => desk.select("uncrated");
  compact.addEventListener("change", render);
  editors();
  render();
  return { desk, defaultModel, reviewFollowUp };
}

if (typeof document !== "undefined") page = startPage();
