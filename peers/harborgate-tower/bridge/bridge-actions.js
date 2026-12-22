import { bridgeDefinition } from "../shared/contracts.mjs";
import { settings } from "../settings.mjs";

export function getDeliveryRules() {
  return {
    source: settings.name, status: "ok",
    places: [
      { name: "Bay 2", enclosedIndoors: true, permitsUncrating: true, windows: [{ start: "07:00", end: "10:00" }] },
      { name: "Dock 1", enclosedIndoors: false, permitsUncrating: false, windows: [] },
    ],
    floors: [{ floor: 3, protection: [{ material: "steel plate", thicknessMm: 6 }] }],
    message: "Uncrating is allowed only in enclosed Bay 2, 07:00–10:00. Lay 6 mm steel plate on the 3F floor. No uncrating at open Dock 1.",
  };
}

export function registerActions(actions) {
  actions.register(bridgeDefinition("building", getDeliveryRules));
}
