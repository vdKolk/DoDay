import test from "node:test";
import assert from "node:assert/strict";
import { maakKluis, openKluis, versleutel, ontsleutel, isVersleuteld, FoutWachtwoord, nietExporteerbaar } from "../kluis.js";

const R = 1000; // weinig rondes: de test moet snel zijn
const doc = { taken: [{ id: "abc12345", titel: "Geheim: offerte" }], categorieen: [] };

test("kluis: versleutelen en met het juiste wachtwoord weer openen", async () => {
  const { kluis, sleutel } = await maakKluis("correct paard", null, R);
  const env = await versleutel(sleutel, kluis, doc);
  assert.ok(isVersleuteld(env));
  assert.doesNotMatch(JSON.stringify(env), /offerte|Geheim/, "geen leesbare tekst in de envelop");
  const sleutel2 = await openKluis(env.kluis, "correct paard");
  assert.deepEqual(await ontsleutel(sleutel2, env), doc);
});

test("kluis: verkeerd wachtwoord, te kort wachtwoord en geknoeide data worden geweigerd", async () => {
  const { kluis, sleutel } = await maakKluis("correct paard", null, R);
  await assert.rejects(openKluis(kluis, "fout wachtwoord"), FoutWachtwoord);
  await assert.rejects(maakKluis("kort", null, R), /minstens 8/);
  const env = await versleutel(sleutel, kluis, doc);
  const data = Buffer.from(env.data, "base64"); data[3] ^= 1;
  await assert.rejects(ontsleutel(sleutel, { ...env, data: data.toString("base64") }), FoutWachtwoord);
});

test("kluis: wachtwoord wijzigen houdt dezelfde gegevenssleutel; elke versleuteling is uniek", async () => {
  const { kluis, sleutel } = await maakKluis("oud wachtwoord", null, R);
  const env = await versleutel(sleutel, kluis, doc);
  const nieuw = await maakKluis("nieuw wachtwoord", sleutel, R);
  await assert.rejects(openKluis(nieuw.kluis, "oud wachtwoord"), FoutWachtwoord);
  const s = await openKluis(nieuw.kluis, "nieuw wachtwoord");
  assert.deepEqual(await ontsleutel(s, env), doc, "oude gegevens blijven leesbaar na wijzigen");
  const env2 = await versleutel(sleutel, kluis, doc);
  assert.notEqual(env2.iv, env.iv);
  assert.notEqual(env2.data, env.data);
  const apparaat = await nietExporteerbaar(sleutel);
  assert.equal(apparaat.extractable, false);
  assert.deepEqual(await ontsleutel(apparaat, env), doc, "apparaatsleutel ontsleutelt");
  assert.deepEqual(await ontsleutel(sleutel, await versleutel(apparaat, kluis, doc)), doc, "en versleutelt");
});
