/* Maakt doday-mcp.tgz: de MCP-server als npm-pakket. GitHub Pages serveert het naast de app, zodat
   iedereen koppelt met
     claude mcp add doday -s user -- npx -y https://vdkolk.github.io/DoDay/doday-mcp.tgz
   Draai dit bij elke release (na het ophogen van de versie); test/pakket.test.js controleert dat het
   pakket bij de huidige code en versie hoort. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doday-pakket-"));
try {
  const uit = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", tmp], { cwd: root, encoding: "utf8" }));
  const doel = path.join(root, "doday-mcp.tgz");
  fs.copyFileSync(path.join(tmp, uit[0].filename), doel);
  console.log(`doday-mcp.tgz ${uit[0].version}: ${uit[0].files.map((f) => f.path).join(", ")} (${uit[0].size} bytes)`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
