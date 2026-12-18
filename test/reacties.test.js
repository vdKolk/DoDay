import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { leegDocument, maakTaak, maakReactie, actieveReacties, verwijderReactie, samenvoegen, normaliseer, STATUSSEN } from "../model.js";

test("reacties: verwijderen laat een grafsteen achter die bij samenvoegen wint", () => {
  const d = leegDocument();
  const t = maakTaak(d, { titel: "Met reacties" });
  const r1 = maakReactie("ik", "eerste");
  const r2 = maakReactie("Claude", "tweede");
  t.reacties = [r1, r2];
  const ander = normaliseer(JSON.parse(JSON.stringify(d))); // kopie op een ander apparaat, nog met beide reacties
  const weg = verwijderReactie(t, r1.id);
  assert.equal(weg.tekst, "eerste");
  assert.deepEqual(actieveReacties(t).map((r) => r.tekst), ["tweede"]);
  assert.equal(verwijderReactie(t, r1.id), null, "twee keer verwijderen kan niet");
  const grafsteen = t.reacties.find((r) => r.id === r1.id);
  assert.equal(grafsteen.verwijderd, true);
  assert.equal(grafsteen.tekst, undefined, "tekst is echt weg");
  // Beide richtingen samenvoegen: de reactie komt niet terug, ook als de andere kant nieuwer is.
  ander.taken[0].bijgewerkt = new Date(Date.now() + 60000).toISOString();
  for (const samen of [samenvoegen(normaliseer(d), ander), samenvoegen(ander, normaliseer(d))]) {
    assert.deepEqual(actieveReacties(samen.taken[0]).map((r) => r.tekst), ["tweede"]);
  }
  // Normaliseren houdt de grafsteen vast.
  assert.equal(normaliseer(d).taken[0].reacties.find((r) => r.id === r1.id).verwijderd, true);
});

test("status 'wacht' bestaat en blijft bewaard", () => {
  assert.ok(STATUSSEN.includes("wacht"));
  const d = leegDocument();
  maakTaak(d, { titel: "Wachten op Louise", status: "wacht" });
  assert.equal(normaliseer(d).taken[0].status, "wacht");
});

test("MCP: status wacht en reactie_verwijderen", async () => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), "doday-test-"));
  const p = spawn(process.execPath, ["mcp/server.js"], { env: { ...process.env, DODAY_MAP: map, DODAY_GEEN_BRUG: "1" } });
  let buffer = "", id = 0;
  const wachtend = new Map();
  p.stdout.on("data", (d) => {
    buffer += d;
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) { const m = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1); wachtend.get(m.id)?.(m); wachtend.delete(m.id); }
  });
  const vraag = (method, params) => new Promise((ok) => { const n = ++id; wachtend.set(n, ok); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  const tool = async (name, args = {}) => { const r = await vraag("tools/call", { name, arguments: args }); return { tekst: r.result.content[0].text, fout: !!r.result.isError }; };
  try {
    await vraag("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    await tool("taak_toevoegen", { titel: "Akkoord van Craig" });
    let r = await tool("taak_bijwerken", { taak: "Akkoord van Craig", status: "wacht" });
    assert.match(r.tekst, /Status: wacht op input/);
    r = await tool("taken_lijst", { status: "wacht" });
    assert.match(r.tekst, /⏸ Akkoord van Craig/);
    assert.match((await tool("taken_lijst")).tekst, /Akkoord van Craig/, "wacht telt als openstaand");
    assert.match((await tool("taak_oppakken", {})).tekst, /geen open taken/, "wachtende taken worden niet automatisch opgepakt");

    await tool("reactie_plaatsen", { taak: "Akkoord van Craig", tekst: "Oud concept" });
    await tool("reactie_plaatsen", { taak: "Akkoord van Craig", tekst: "Nieuw concept" });
    r = await tool("taak_ophalen", { taak: "Akkoord van Craig" });
    const oudId = r.tekst.match(/\[(\w+)\] [\d-]+ [\d:]+ Claude: Oud concept/)[1];
    r = await tool("reactie_verwijderen", { taak: "Akkoord van Craig", reacties: [oudId, "bestaatniet"] });
    assert.match(r.tekst, /1 reactie verwijderd/);
    assert.match(r.tekst, /Niet gevonden: bestaatniet/);
    r = await tool("taak_ophalen", { taak: "Akkoord van Craig" });
    assert.doesNotMatch(r.tekst, /Oud concept/);
    assert.match(r.tekst, /Nieuw concept/);
    assert.ok((await tool("reactie_verwijderen", { taak: "Akkoord van Craig", reacties: oudId })).fout);
    assert.doesNotMatch(fs.readFileSync(path.join(map, "doday.json"), "utf8"), /Oud concept/, "tekst staat ook niet meer in het bestand");
  } finally {
    p.kill();
    fs.rmSync(map, { recursive: true, force: true });
  }
});
