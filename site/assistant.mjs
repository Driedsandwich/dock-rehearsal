import { page } from "./page.mjs";

const status = document.getElementById("assistant-status");

async function start() {
  status.textContent = "Connecting the assistant.";
  try {
    const { boot } = await import("./runtime/index.js");
    const siteBase = new URL("./", import.meta.url);
    const { engine } = await boot("#agent-app", {
      originUrl: siteBase.href,
      sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", siteBase).href,
    });
    const runtimeConsent = engine.onConsent;
    engine.onConsent = info => info.kind === "network" ? page.reviewFollowUp(info) : runtimeConsent?.(info) ?? "decline";
    status.textContent = engine.byokKey && engine.byokKey !== "demo"
      ? "Assistant connected to this desk."
      : "Choose a router, model and key in AI model settings to use chat. Use a model that can call tools: gpt-5.5 worked here. OpenAI refuses gpt-6-luna and gpt-5.6-luna at their default settings.";
    const greeting = document.querySelector("#ns-msgs .ns-msg.bot");
    if (greeting) greeting.textContent = "I can read the current plan, preview a size edit, prepare the two public reads or ask an example site a follow-up question.";
  } catch {
    status.textContent = "Chat is unavailable. Reload the page to try again. Edit sizes and Ask both sites are available above.";
  }
}

start();
