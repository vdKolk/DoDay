import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OPSLAG = path.join(ROOT, "mcp", "opslag.js");
const MODEL = path.join(ROOT, "model.js");

// opslag.js leest DODAY_MAP bij het importeren: eerst de map zetten, dan importeren.
const MAP = fs.mkdtempSync(path.join(os.tmpdir(), "doday-opslag-"));
process.env.DODAY_MAP = MAP;
const opslag = await import(OPSLAG);
const { maakTaak, werkTaakBij } = await import(MODEL);
const SLOT = opslag.BESTAND + ".lock";

test.after(() => fs.rmSync(MAP, { recursive: true, force: true }));

const leeg = () => { for (const f of fs.readdirSync(MAP)) fs.rmSync(path.join(MAP, f), { force: true }); };

/* Start een apart proces dat `aantal` keer onder het slot een taak toevoegt. */
function schrijver(naam, aantal) {
  const code = `
    const { wijzig } = await import(${JSON.stringify(OPSLAG)});
    const { maakTaak } = await import(${JSON.stringify(MODEL)});
    for (let i = 0; i < ${aantal}; i++) wijzig((doc) => { maakTaak(doc, { titel: ${JSON.stringify(naam)} + " " + i }); });
  `;
  const p = spawn(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, DODAY_MAP: MAP }, stdio: ["ignore", "ignore", "pipe"] });
  let fout = "";
  p.stderr.on("data", (d) => (fout += d));
  return new Promise((ok, nee) => p.on("exit", (c) => (c === 0 ? ok() : nee(new Error(`schrijver ${naam} stopte met ${c}: ${fout}`)))));
}

test("stempel verandert bij andere inhoud van dezelfde grootte, en wijzigMetStempel geeft de stempel van onder het slot", () => {
  leeg();
  assert.equal(opslag.stempel(), "0");
  let r = opslag.wijzigMetStempel((doc) => { maakTaak(doc, { titel: "aaaa" }); return "ok"; });
  assert.equal(r.resultaat, "ok");
  assert.equal(r.stempel, opslag.stempel());
  assert.equal(r.document.taken[0].titel, "aaaa");
  const grootte = fs.statSync(opslag.BESTAND).size;
  const voor = r.stempel;
  const bijgewerkt = r.document.taken[0].bijgewerkt;
  r = opslag.wijzigMetStempel((doc) => { werkTaakBij(doc.taken[0], { titel: "bbbb" }); doc.taken[0].bijgewerkt = bijgewerkt; });
  assert.equal(fs.statSync(opslag.BESTAND).size, grootte, "zelfde grootte");
  assert.notEqual(r.stempel, voor);
  assert.equal(r.stempel, opslag.stempel());
  // Gelijke mtime maakt niet uit: de stempel volgt de inhoud.
  const st = fs.statSync(opslag.BESTAND);
  fs.writeFileSync(opslag.BESTAND, fs.readFileSync(opslag.BESTAND, "utf8").replace("bbbb", "cccc"));
  fs.utimesSync(opslag.BESTAND, st.atime, st.mtime);
  assert.notEqual(opslag.stempel(), r.stempel);
  const { document, stempel } = opslag.leesMetStempel();
  assert.equal(document.taken[0].titel, "cccc");
  assert.equal(stempel, opslag.stempel());
  assert.equal(opslag.wijzig(() => 7), 7, "wijzig geeft nog steeds alleen het resultaat");
});

test("slot: parallelle schrijvers in aparte processen verliezen geen wijzigingen", async () => {
  leeg();
  await Promise.all([schrijver("a", 15), schrijver("b", 15), schrijver("c", 15), schrijver("d", 15)]);
  assert.equal(opslag.lees().taken.length, 60);
  assert.ok(!fs.existsSync(SLOT), "slot is vrijgegeven");
});

test("slot: een achtergelaten slot (oud) wordt door precies één proces tegelijk overgenomen", async () => {
  leeg();
  const oud = Date.now() - 60_000;
  fs.writeFileSync(SLOT, JSON.stringify({ pid: process.pid, tijd: oud, sleutel: "achtergelaten" }));
  fs.utimesSync(SLOT, oud / 1000, oud / 1000);
  const start = Date.now();
  await Promise.all([schrijver("a", 10), schrijver("b", 10), schrijver("c", 10)]);
  assert.equal(opslag.lees().taken.length, 30);
  // Ruim onder de wachttijd van het slot (8 s), ook op een drukke machine: niemand heeft op de time-out gewacht.
  assert.ok(Date.now() - start < opslag.SLOT_WACHT_MS, "niet gewacht tot de time-out");
  assert.ok(!fs.existsSync(SLOT));
  assert.deepEqual(fs.readdirSync(MAP).filter((f) => f.includes(".oud-")), [], "geen hernoemde slotbestanden achtergebleven");
});

test("slot: vers slot van een gestopt proces wordt overgenomen, vers slot van een levend proces niet", async () => {
  leeg();
  // Een pid dat (vrijwel zeker) niet bestaat: een kindproces dat al gestopt is.
  const dood = spawn(process.execPath, ["-e", ""]);
  await new Promise((ok) => dood.on("exit", ok));
  fs.writeFileSync(SLOT, JSON.stringify({ pid: dood.pid, tijd: Date.now(), sleutel: "dood" }));
  const t0 = Date.now();
  opslag.wijzig((doc) => { maakTaak(doc, { titel: "na dood slot" }); });
  assert.ok(Date.now() - t0 < opslag.SLOT_OUD_MS / 2, "niet gewacht tot het slot oud was");

  // Levend proces (wij zelf, gezien vanuit het kindproces): kind moet wachten tot het slot vrij is.
  fs.writeFileSync(SLOT, JSON.stringify({ pid: process.pid, tijd: Date.now(), sleutel: "levend" }));
  const kind = schrijver("kind", 1);
  await new Promise((ok) => setTimeout(ok, 400));
  assert.equal(opslag.lees().taken.length, 1, "kind wacht nog");
  fs.rmSync(SLOT);
  await kind;
  assert.equal(opslag.lees().taken.length, 2);
});
