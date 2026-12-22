import { modelNumber, question } from "./contracts.mjs";

const button = document.getElementById("try-read");
const output = document.getElementById("read-result");
const { getUncratingTerms, getDeliveryRules } = await import(new URL("./bridge/bridge-actions.js", document.baseURI));
button.addEventListener("click", () => {
  const result = document.body.dataset.site === "maker"
    ? getUncratingTerms({ model: modelNumber })
    : getDeliveryRules({ topic: question });
  output.textContent = `Public read returned. ${result.message}`;
});
button.disabled = false;
