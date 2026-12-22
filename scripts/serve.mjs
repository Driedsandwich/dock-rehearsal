import http from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sites } from "./project.mjs";
import { headersFor, stageSites } from "./stage_sites.mjs";

const [folder, ...extra] = process.argv.slice(2);
if (extra.length) throw new Error("Usage: node scripts/serve.mjs [staged local bundle]");
const temporary = folder ? null : await mkdtemp(path.join(tmpdir(), "dock-rehearsal-"));
const output = folder ? path.resolve(folder) : path.join(temporary, "bundle");
const types = {
  ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".txt": "text/plain",
};
const servers = [];
async function close() {
  for (const server of servers) server.close();
  if (temporary) await rm(temporary, { recursive: true, force: true });
}

try {
  if (temporary) await stageSites(output);
  const preset = await readFile(path.join(output, "site/settings.mjs"), "utf8");
  if (!preset.includes('export const mode = "local";')) throw new Error("Use set_addresses --local before staging a local bundle.");
  for (const [, record] of sites) {
    const base = new URL(record.local);
    const dir = path.join(output, record.folder);
    const headers = headersFor(record);
    const server = http.createServer(async (req, res) => {
      const pathname = new URL(req.url, base).pathname;
      if (!["GET", "HEAD"].includes(req.method) || !pathname.startsWith(base.pathname)) {
        res.writeHead(404).end();
        return;
      }
      const relative = pathname.slice(base.pathname.length) || "index.html";
      if (relative.split("/").some(piece => !/^[\w.-]+$/.test(piece) || piece === "." || piece === "..")) {
        res.writeHead(404).end();
        return;
      }
      try {
        const content = await readFile(path.join(dir, relative));
        res.writeHead(200, {
          ...headers["/" + relative], "Cache-Control": "no-store",
          "Content-Type": (types[path.extname(relative)] || "application/octet-stream") + "; charset=utf-8",
        }).end(req.method === "HEAD" ? undefined : content);
      } catch { res.writeHead(404).end(); }
    });
    servers.push(server);
    server.listen(Number(base.port), base.hostname.replace(/^\[|\]$/g, ""));
    await once(server, "listening");
    console.log(`${record.name} · ${base.href}`);
  }
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void close(); });
} catch (error) {
  await close();
  throw error;
}
