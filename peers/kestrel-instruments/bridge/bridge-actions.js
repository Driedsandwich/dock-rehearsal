import { bridgeDefinition, modelNumber } from "../shared/contracts.mjs";
import { settings } from "../settings.mjs";

export function getUncratingTerms({ model }) {
  const source = settings.name;
  if (model !== modelNumber) return { source, model, status: "unknown model", message: "Unknown model." };
  return {
    source, model, status: "ok",
    terms: { permitsUncrating: true, enclosedIndoors: true, tiltUnderDegrees: 15, records: ["photo_shock_logger"] },
    message: "Uncrating before final position keeps the warranty if it is done indoors in an enclosed area, tilt stays under 15°, and the shock logger is photographed.",
  };
}

export function registerActions(actions) {
  actions.register(bridgeDefinition("maker", getUncratingTerms));
}
