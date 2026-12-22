import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { json, root, sites } from "./project.mjs";

export function headersFor(record) {
  const cors = { "Access-Control-Allow-Origin": "*" };
  return {
    "/agent-manifest.json": cors,
    [`/${record.network}.network.json`]: cors,
    "/links.json": cors,
    "/agent-mcp.json": cors,
    "/.well-known/nsdeploy.json": cors,
    "/.well-known/nsdeploy-agent.json": cors,
    "/bridge/action-bridge.html": cors,
    "/runtime/sandbox-worker.js": {
      "Content-Security-Policy": "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
    },
  };
}

export async function stageSites(output) {
  await mkdir(output);
  for (const [, record] of sites) {
    const target = path.join(output, record.folder);
    const source = path.join(root, record.folder);
    await mkdir(target, { recursive: true });
    for (const entry of await readdir(source)) {
      if (entry.endsWith(".hocon") || ["runtime", "shared"].includes(entry)) continue;
      await cp(path.join(source, entry), path.join(target, entry), { recursive: true });
    }
    await cp(path.join(root, "shared"), path.join(target, "shared"), { recursive: true });
    await cp(path.join(root, "runtime"), path.join(target, "runtime"), {
      recursive: true,
    });
    const headers = Object.entries(headersFor(record));
    const vercel = headers.map(([source, fields]) => ({
      source, headers: Object.entries(fields).map(([key, value]) => ({ key, value })),
    }));
    const staticHeaders = headers.map(([source, fields]) => [source,
      ...Object.entries(fields).map(([key, value]) => `  ${key}: ${value}`)].join("\n")).join("\n\n");
    await writeFile(path.join(target, "vercel.json"), json({ headers: vercel }));
    await writeFile(path.join(target, "_headers"), staticHeaders + "\n");
    await writeFile(path.join(target, ".nojekyll"), "");
  }
  const settings = await readFile(path.join(output, "site/settings.mjs"), "utf8");
  console.log(`Staged ${sites.length} sites (${/export const mode = "(\w+)"/.exec(settings)?.[1]} addresses).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error("Usage: node scripts/stage_sites.mjs <new directory>");
  await stageSites(path.resolve(process.argv[2]));
}
