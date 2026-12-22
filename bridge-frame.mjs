import { ActionBridgeClient } from "./runtime/action-transport.js";

window.dockBridgeClient = (url, name) => new ActionBridgeClient(url, name);
