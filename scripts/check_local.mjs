import path from "node:path";
import { addresses, networkUrl, sites } from "./project.mjs";
import { checkPartner } from "./check_partner.mjs";

const [flag, directory, ...extra] = process.argv.slice(2);
if ((flag && (!["--staged", "--public-staged"].includes(flag) || !directory)) || extra.length) {
  throw new Error("Usage: node scripts/check_local.mjs [--staged <bundle> | --public-staged <bundle>]");
}
const mode = flag === "--public-staged" ? "public" : "local";
const caller = new URL(addresses.site[mode]).origin;
let passed = 0;
for (const [role, record] of sites) {
  const args = [networkUrl(record, mode), ...(role === "site" ? [] : ["--origin", caller])];
  const status = await checkPartner(args, flag ? path.join(directory, record.folder) : undefined);
  if (status === 0) passed++;
}
console.log(`Passed ${passed}/${sites.length} ${flag ? "staged-file" : "live HTTP"} partner checks.`);
process.exitCode = passed === sites.length ? 0 : 1;
