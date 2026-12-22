import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const vendor = new URL("../vendor/agentify-website/scripts/check_partner.mjs", import.meta.url);
const runtime = new URL("../runtime/", import.meta.url);
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === vendor.href && specifier.startsWith("../runtime/")) {
      return next(new URL(specifier.slice("../runtime/".length), runtime).href, context);
    }
    return next(specifier, context);
  },
});
let PartnerCheck;
try { ({ PartnerCheck } = await import(vendor)); }
finally { hook.deregister(); }

export async function checkPartner(args, stagedFolder) {
  if (!stagedFolder) return PartnerCheck.main(args, fetch, console.log);
  const base = new URL("./", args[0]);
  const { headers } = JSON.parse(await readFile(path.join(stagedFolder, "vercel.json")));
  const request = async target => {
    const url = new URL(target);
    const relative = url.pathname.slice(base.pathname.length);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) ||
        !relative || relative.split("/").some(piece => !/^[\w.-]+$/.test(piece) || piece === "." || piece === "..")) {
      throw new Error("The staged checker only reads files inside the chosen site.");
    }
    const rule = headers.find(entry => entry.source === "/" + relative);
    const supplied = Object.fromEntries(rule?.headers.map(({ key, value }) => [key, value]) ?? []);
    supplied["Content-Type"] = /\.m?js$/.test(relative) ? "text/javascript" : "text/plain";
    try {
      return new Response(await readFile(path.join(stagedFolder, relative)), { headers: supplied });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return new Response(null, { status: 404, headers: supplied });
    }
  };
  return PartnerCheck.main(args, request, console.log);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const staged = args[0] === "--staged" ? args.splice(0, 2)[1] : undefined;
  process.exitCode = await checkPartner(args, staged);
}
