export const object = (properties = {}, required = Object.keys(properties)) =>
  ({ type: "object", properties, required, additionalProperties: false });
const text = (maxLength, minLength = 1) => ({ type: "string", minLength, maxLength });
const number = (minimum, maximum) => ({ type: "number", minimum, maximum });
const bool = { type: "boolean" };
const list = (items, maxItems) => ({ type: "array", items, maxItems });

export const modelNumber = "QX-7";
export const question = "delivery_rules";
export const modelArgument = object({ model: text(48) });
export const buildingArgument = object({ topic: { type: "string", enum: [question] } });

const window = object({ start: text(5, 5), end: text(5, 5) });
const source = text(100);
export const makerReply = object({
  source, model: text(48), status: { type: "string", enum: ["ok", "unknown model", "declined"] }, message: text(480),
  terms: object({
    permitsUncrating: bool, enclosedIndoors: bool, tiltUnderDegrees: number(0, 90),
    records: list({ type: "string", enum: ["photo_shock_logger"] }, 1),
  }),
}, ["source", "model", "status", "message"]);

export const buildingReply = object({
  source, status: { type: "string", enum: ["ok", "declined"] }, message: text(480),
  places: list(object({
    name: text(64), enclosedIndoors: bool, permitsUncrating: bool, windows: list(window, 12),
  }), 30),
  floors: list(object({
    floor: { type: "integer", minimum: 0, maximum: 200 },
    protection: list(object({ material: text(64), thicknessMm: number(0.1, 1000) }), 8),
  }), 30),
}, ["source", "status", "message"]);

export const reads = {
  maker: { name: "get_uncrating_terms", description: "Read the model's public warranty conditions for uncrating before final placement.", input: modelArgument, output: makerReply },
  building: { name: "get_delivery_rules", description: "Read public uncrating locations, time windows and floor protection requirements.", input: buildingArgument, output: buildingReply },
};

export function bridgeDefinition(role, execute) {
  const { name, description, input, output } = reads[role];
  return { name, description, inputSchema: input, outputSchema: output, effect: "read", availability: "bridge", callerOrigins: ["*"], execute };
}
