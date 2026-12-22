import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const addresses = JSON.parse(await readFile(new URL("../config/addresses.json", import.meta.url)));
export const sites = Object.entries(addresses);
export const json = data => JSON.stringify(data, null, 2) + "\n";
export const networkUrl = (record, mode) => new URL(record.network, record[mode]).href;
export const builder = "vendor/agentify-website/scripts/build_network.mjs";

let buildNumber = 0;
export async function runBuilder(record, check) {
  const args = [builder, `${record.folder}/${record.network}.hocon`, "--manifest",
    `${record.folder}/agent-manifest.json`, "--runtime", "runtime", ...(check ? ["--check"] : [])];
  const argv = process.argv;
  const cwd = process.cwd();
  const previousCode = process.exitCode;
  const print = console.log;
  let warnings = 0;
  try {
    process.chdir(root);
    process.argv = [argv[0], ...args];
    process.exitCode = 0;
    console.log = (...items) => {
      if (String(items[0]).startsWith("WARNING:")) warnings++;
      print(...items);
    };
    await import(new URL(builder + "?build=" + ++buildNumber, pathToFileURL(root)));
    if (process.exitCode !== 0 || warnings) throw new Error(`Network build failed or warned for ${record.network}.`);
  } finally {
    console.log = print;
    process.argv = argv;
    process.chdir(cwd);
    process.exitCode = previousCode;
  }
}
