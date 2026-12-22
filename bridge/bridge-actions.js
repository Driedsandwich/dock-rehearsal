import { checkCorner, MAX_SIZE } from "../route.mjs";
import { object } from "../shared/contracts.mjs";

const size = { type: "number", minimum: 1, maximum: MAX_SIZE };

export const cornerRead = {
  name: "check_corner",
  description: "Check a rectangular footprint at a right-angle corner using only supplied millimetre dimensions.",
  effect: "read", availability: "bridge", callerOrigins: ["*"],
  inputSchema: object({ length: size, width: size, horizontal: size, vertical: size }),
  outputSchema: object({
    fits: { type: "boolean" }, maxLength: { type: "number" }, margin: { type: "number" },
    tooWide: { type: "boolean" },
  }),
  execute(args) {
    const { fits, maxLength, margin, tooWide } = checkCorner(args);
    return { fits, maxLength, margin, tooWide };
  },
};

export function registerActions(actions) {
  actions.register(cornerRead);
}
