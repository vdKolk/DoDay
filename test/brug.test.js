import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { leegDocument, maakCategorie, maakSectie, maakTaak } from "../model.js";

const BRUG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "mcp", "brug.js");

function vrijePoort() {
  return new Promise((ok, nee) => {
    const s = net.createServer();
    s.on("error", nee);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); });
  });
}

let code; // koppelcode uit de tijdelijke map
function verzoek(poort, { method = "GET", pad = "/api/status", origin, body, type = "application/json", metCode = true, eigenCode } = {}) {
  return new Promise((ok, nee) => {
    const headers = {};
    if (origin) headers.Origin = origin;
    if (eigenCode !== undefined) headers["X-DoDay-Code"] = eigenCode;
    else if (metCode && code) headers["X-DoDay-Code"] = code;
    if (body !== undefined) headers["Content-Type"] = type;
    const req = http.request({ host: "127.0.0.1", port: poort, method, path: pad, headers }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => ok({ status: res.statusCode, headers: res.headers, json: data ? JSON.parse(data) : null }));
    });
    req.on("error", nee);
    if (body !== undefined) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

let poort, brug, map;
test.before(async () => {
  map = fs.mkdtempSync(path.join(os.tmpdir(), "doday-brug-"));
  poort = await vrijePoort();
  brug = spawn(process.execPath, [BRUG], {
    env: { ...process.env, DODAY_POORT: String(poort), DODAY_MAP: map, DODAY_ORIGINS: "http://mijn.test:1234, https://extra.example/" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  for (let i = 0; ; i++) {
    try { if ((await verzoek(poort)).status === 200) break; } catch {}
    if (i > 100) throw new Error("brug start niet");
    await new Promise((ok) => setTimeout(ok, 50));
  }
  code = fs.readFileSync(path.join(map, "koppelcode"), "utf8").trim();
});
test.after(() => {
  brug?.kill();
  if (map) fs.rmSync(map, { recursive: true, force: true });
});

test("brug: herkomstbeleid", async () => {
  const mag = ["https://vdkolk.github.io", "http://localhost:8000", "http://127.0.0.1:5173", "http://localhost:3000", "http://localhost:8765", "http://mijn.test:1234", "https://extra.example"];
  const magNiet = ["http://localhost:9999", "http://127.0.0.1:1234", "http://localhost", "https://evil.example", "http://vdkolk.github.io", "null", "http://localhost:8000.evil.example"];
  for (const origin of mag) {
    const r = await verzoek(poort, { origin });
    assert.equal(r.status, 200, origin);
    assert.equal(r.headers["access-control-allow-origin"], origin);
  }
  for (const origin of magNiet) {
    const r = await verzoek(poort, { origin });
    assert.equal(r.status, 403, origin);
    assert.equal(r.headers["access-control-allow-origin"], undefined);
    const s = await verzoek(poort, { origin, method: "POST", pad: "/api/sync", body: leegDocument() });
    assert.equal(s.status, 403, origin);
  }
  assert.equal((await verzoek(poort)).status, 200, "zonder Origin (geen browser) mag");
});

test("brug: sync bewaart secties en geeft de stempel die bij de inhoud hoort", async () => {
  const doc = leegDocument();
  const c = maakCategorie(doc, "Werk");
  const s = maakSectie(doc, c.id, "Week 1");
  maakTaak(doc, { titel: "In sectie", categorieId: c.id, sectieId: s.id });
  const origin = "http://localhost:8000";
  const r = await verzoek(poort, { method: "POST", pad: "/api/sync", origin, body: doc });
  assert.equal(r.status, 200);
  assert.equal(r.json.document.secties.length, 1);
  assert.equal(r.json.document.taken[0].sectieId, s.id);
  const status = await verzoek(poort, { origin });
  assert.equal(status.json.stempel, r.json.stempel);
  const data = await verzoek(poort, { pad: "/api/data", origin });
  assert.equal(data.json.stempel, r.json.stempel);
  assert.deepEqual(data.json.document, r.json.document);
  const opSchijf = JSON.parse(fs.readFileSync(path.join(map, "doday.json"), "utf8"));
  assert.equal(opSchijf.secties[0].id, s.id);
  // Ongeldige ids komen er niet in.
  const kwaad = await verzoek(poort, { method: "POST", pad: "/api/sync", origin, body: { taken: [{ id: "<img src=x>", titel: "x" }] } });
  assert.equal(kwaad.json.document.taken.length, 1);
  assert.equal(kwaad.json.stempel, r.json.stempel, "niets veranderd, zelfde stempel");
});

test("brug: zonder (juiste) koppelcode geen toegang tot de taken", async () => {
  assert.equal(fs.statSync(path.join(map, "koppelcode")).mode & 0o777, 0o600, "code alleen leesbaar voor de eigenaar");
  assert.match(code, /^[A-Za-z0-9_-]{32}$/);
  const origin = "https://vdkolk.github.io";
  const st = await verzoek(poort, { origin, metCode: false });
  assert.equal(st.status, 200);
  assert.equal(st.json.code, "nodig");
  assert.equal(st.json.map, undefined, "geen map zonder code");
  assert.equal(st.json.stempel, undefined);
  for (const eigenCode of [undefined, "", "fout", code.slice(0, -1) + (code.endsWith("A") ? "B" : "A")]) {
    const opts = eigenCode === undefined ? { metCode: false } : { eigenCode };
    assert.equal((await verzoek(poort, { pad: "/api/data", origin, ...opts })).status, 401, String(eigenCode));
    assert.equal((await verzoek(poort, { pad: "/api/data", ...opts })).status, 401, "ook zonder Origin");
    assert.equal((await verzoek(poort, { method: "POST", pad: "/api/sync", origin, body: leegDocument(), ...opts })).status, 401);
  }
  const ok = await verzoek(poort, { origin });
  assert.equal(ok.json.code, "ok");
  assert.ok(ok.json.map);
  // CORS-voorcontrole staat de code-header toe.
  const pre = await verzoek(poort, { method: "OPTIONS", origin, metCode: false });
  assert.match(pre.headers["access-control-allow-headers"], /X-DoDay-Code/);
});
