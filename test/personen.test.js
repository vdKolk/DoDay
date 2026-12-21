import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { leegDocument, maakCategorie, maakTaak, maakPersoon, hernoemPersoon, verwijderPersoon, actievePersonen, samenvoegen, normaliseer, zetTerug } from "../model.js";

test("personen: aanmaken, dubbele naam geeft dezelfde persoon terug", () => {
  const d = leegDocument();
  const a = maakPersoon(d, "  Louise ");
  assert.equal(a.naam, "Louise");
  assert.equal(maakPersoon(d, "louise").id, a.id);
  assert.equal(actievePersonen(d).length, 1);
  assert.throws(() => maakPersoon(d, "  "));
});

test("personen: hernoemen neemt taken mee, verwijderen maakt ze vrij", () => {
  const d = leegDocument();
  const p = maakPersoon(d, "Hugo");
  const t = maakTaak(d, { titel: "Vigil laten zien", toegewezen: "Hugo" });
  const ander = maakTaak(d, { titel: "Van mij", toegewezen: "ik" });
  hernoemPersoon(d, p.id, "Hugo de Vries");
  assert.equal(t.toegewezen, "Hugo de Vries");
  assert.equal(ander.toegewezen, "ik");
  verwijderPersoon(d, p.id);
  assert.equal(t.toegewezen, null);
  assert.equal(actievePersonen(d).length, 0);
  assert.ok(d.personen.some((x) => x.id === p.id && x.verwijderd));
});

test("personen: samenvoegen, normaliseren en terugzetten nemen personen mee", () => {
  const a = leegDocument();
  maakPersoon(a, "Barry");
  const b = leegDocument();
  maakPersoon(b, "Louise");
  const s = samenvoegen(a, b);
  assert.deepEqual(actievePersonen(s).map((p) => p.naam), ["Barry", "Louise"]);
  assert.deepEqual(normaliseer(s), s);
  assert.deepEqual(normaliseer({ taken: [] }).personen, []);
  const terug = zetTerug(s, a);
  assert.deepEqual(actievePersonen(terug).map((p) => p.naam), ["Barry"]);
});

test("kleur per persoon en verbergen in Mijn taken: blijven bewaard, ongeldige waarden vallen weg", () => {
  const d = leegDocument();
  const p = maakPersoon(d, "Ada");
  const c = maakCategorie(d, "Lijstje");
  p.kleur = "#DB2777";
  c.verbergInMijn = true;
  const n = normaliseer(JSON.parse(JSON.stringify(d)));
  assert.equal(n.personen[0].kleur, "#DB2777");
  assert.equal(n.categorieen[0].verbergInMijn, true);
  const fout = normaliseer({ personen: [{ ...p, kleur: "rood" }], categorieen: [{ ...c, verbergInMijn: "ja" }] });
  assert.equal("kleur" in fout.personen[0], false, "geen hex-kleur: valt weg");
  assert.equal("verbergInMijn" in fout.categorieen[0], false, "alleen true telt");
  const zonder = normaliseer({ taken: [], personen: [{ id: p.id, naam: "Ada" }] });
  assert.equal("kleur" in zonder.personen[0], false, "zonder kleur blijft het veld weg (oude documenten veranderen niet)");
});

test("MCP: personen beheren en taken aan een persoon toewijzen", async () => {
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
    let r = await tool("taak_toevoegen", { titel: "Document voorleggen", toegewezen: "Louise" });
    assert.match(r.tekst, /Nieuwe persoon "Louise" aangemaakt/);
    r = await tool("taak_toevoegen", { titel: "Nog een", toegewezen: "louise" });
    assert.doesNotMatch(r.tekst, /Nieuwe persoon/);
    r = await tool("personen_lijst");
    assert.match(r.tekst, /Louise: 2 openstaand/);
    r = await tool("taken_lijst", { toegewezen: "LOUISE" });
    assert.match(r.tekst, /2 taken/);
    r = await tool("persoon_bijwerken", { persoon: "Louise", kleur: "#DB2777" });
    assert.match(r.tekst, /Louise \(#DB2777\)/);
    r = await tool("persoon_bijwerken", { persoon: "Louise", kleur: "roze" });
    assert.equal(r.fout, true);
    r = await tool("persoon_bijwerken", { persoon: "Louise", naam: "Louise Backlund" });
    assert.match(r.tekst, /Louise Backlund \(#DB2777\)/, "kleur blijft bij hernoemen");
    r = await tool("categorie_toevoegen", { naam: "Lijstje" });
    r = await tool("categorie_bijwerken", { categorie: "Lijstje", verbergen_in_mijn_taken: true });
    assert.match(r.tekst, /verborgen in Mijn taken/);
    r = await tool("categorieen_lijst");
    assert.match(r.tekst, /Lijstje \(#[0-9A-Fa-f]{6}\) · verborgen in Mijn taken/);
    r = await tool("categorie_bijwerken", { categorie: "Lijstje", verbergen_in_mijn_taken: false });
    assert.doesNotMatch(r.tekst, /verborgen/);
    r = await tool("taken_lijst", { toegewezen: "Louise Backlund" });
    assert.match(r.tekst, /2 taken/);
    r = await tool("persoon_verwijderen", { persoon: "Louise Backlund" });
    assert.match(r.tekst, /2 taken liggen nu bij niemand/);
    r = await tool("personen_lijst");
    assert.equal(r.tekst, "Nog geen personen.");
  } finally {
    p.kill();
    fs.rmSync(map, { recursive: true, force: true });
  }
});
