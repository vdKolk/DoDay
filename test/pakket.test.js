import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const lees = (f) => readFileSync(new URL(`../${f}`, import.meta.url));

/* Een npm-pakket is een gzipte tar: blokken van 512 bytes, elk bestand met een kop ervoor. */
function uitpakken(tgz) {
  const tar = gunzipSync(tgz);
  const bestanden = {};
  for (let i = 0; i + 512 <= tar.length; ) {
    const kop = tar.subarray(i, i + 512);
    const naam = kop.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
    if (!naam) break;
    const grootte = parseInt(kop.subarray(124, 136).toString("utf8").replace(/\0.*$/s, "").trim(), 8) || 0;
    bestanden[naam] = tar.subarray(i + 512, i + 512 + grootte);
    i += 512 + Math.ceil(grootte / 512) * 512;
  }
  return bestanden;
}

test("doday-mcp.tgz hoort bij de huidige code en versie (anders: npm run pakket)", () => {
  const inhoud = uitpakken(lees("doday-mcp.tgz"));
  const appVersie = lees("app.js").toString().match(/const APP_VERSIE = "([^"]+)"/)[1];
  assert.equal(JSON.parse(lees("package.json")).version, appVersie, "versie in package.json");
  assert.equal(JSON.parse(inhoud["package/package.json"]).version, appVersie, "versie in het pakket");
  for (const f of ["mcp/server.js", "mcp/brug.js", "mcp/opslag.js", "model.js"]) {
    assert.ok(inhoud[`package/${f}`], `${f} zit in het pakket`);
    assert.ok(inhoud[`package/${f}`].equals(lees(f)), `${f} in het pakket is verouderd`);
  }
  assert.deepEqual(JSON.parse(inhoud["package/package.json"]).bin, { "doday-mcp": "mcp/server.js" });
  assert.ok(!Object.keys(inhoud).some((n) => /\.json$/.test(n) && /doday|backup/i.test(n) && n !== "package/package.json"), "geen takenlijsten in het pakket");
});
