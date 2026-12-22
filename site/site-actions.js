import { cornerRead } from "./bridge/bridge-actions.js";
import { page } from "./page.mjs";
import { sizeFields } from "./route.mjs";
import { object } from "./shared/contracts.mjs";
import { settings } from "./settings.mjs";

const deliverySites = Object.values(settings.peers).map(({ name, url }) => ({ name, url: new URL("./", url).href }));

export function registerActions(actions, currentPage = page) {
  const { desk, defaultModel } = currentPage;
  actions.register({ ...cornerRead, availability: "local-only", callerOrigins: [] });
  actions.register({
    name: "read_plan", effect: "read", inputSchema: object(),
    description: "Read the route status and any combined move-in plan. Raw sizes stay in private context.",
    slyData: { writes: ["routeDraft"] },
    execute: () => ({
      ...desk.report(),
      model: defaultModel,
      deliverySites,
      sly_data: { routeDraft: { revision: desk.revision, sizes: structuredClone(desk.sizes) } },
    }),
  });
  actions.register({
    name: "edit_size", effect: "write",
    description: "Change one value explicitly supplied by the visitor. The desk previews the change with Stop. Use the size editor for measurements the visitor wants to keep out of chat.",
    inputSchema: object({
      field: { type: "string", enum: sizeFields.map(({ group, key }) => `${group}.${key}`) },
      value: { type: "number", minimum: 0, maximum: 100_000 },
    }),
    slyData: { reads: ["routeDraft"] },
    timeoutMs: 7000,
    execute: (args, context) => desk.editSize(args, context),
  });
  actions.register({
    name: "ask_delivery_sites", effect: "read", inputSchema: object(),
    description: "Open a permission dialog and, if approved, read both delivery sites using the published model number and question tag only.",
    timeoutMs: 60_000,
    execute: (_, context) => desk.ask(defaultModel, context),
  });
}
