import test from "node:test";
import assert from "node:assert/strict";
import { leegDocument, maakTaak, maakCategorie, samenvoegen, normaliseer, werkTaakBij, verwijderItem, leesDatum, zetTerug, actieveTaken } from "../model.js";

test("samenvoegen: nieuwste wijziging per taak wint, beide kanten komen samen", () => {
  const a = leegDocument();
  const t = maakTaak(a, { titel: "Origineel" });
  const b = structuredClone(a);
  werkTaakBij(b.taken[0], { titel: "Aangepast in b" });
  maakTaak(a, { titel: "Alleen in a" });
  const s1 = samenvoegen(a, b), s2 = samenvoegen(b, a);
  assert.deepEqual(s1, s2);
  assert.equal(s1.taken.length, 2);
  assert.equal(s1.taken.find((x) => x.id === t.id).titel, "Aangepast in b");
});

test("verwijderen komt via een grafsteen door bij samenvoegen", () => {
  const a = leegDocument();
  const t = maakTaak(a, { titel: "Weg ermee" });
  const b = structuredClone(a);
  verwijderItem(b.taken, t.id);
  assert.equal(actieveTaken(samenvoegen(a, b)).length, 0);
});

test("normaliseer weigert onzin en herstelt velden", () => {
  assert.throws(() => normaliseer({ formaat: "iets-anders", taken: [] }));
  assert.throws(() => normaliseer("tekst"));
  const d = normaliseer({ taken: [{ id: "x", titel: "  T ", status: "raar", prioriteit: "super", deadline: "morgen" }] });
  assert.equal(d.taken[0].titel, "T");
  assert.equal(d.taken[0].status, "open");
  assert.equal(d.taken[0].prioriteit, null);
  assert.equal(d.taken[0].deadline, null);
});

test("leesDatum begrijpt Nederlandse invoer", () => {
  const v = "2026-12-16"; // woensdag
  assert.equal(leesDatum("vandaag", v), v);
  assert.equal(leesDatum("morgen", v), "2026-12-17");
  assert.equal(leesDatum("vr", v), "2026-12-18");
  assert.equal(leesDatum("wo", v), "2026-12-23");
  assert.equal(leesDatum("+3", v), "2026-12-19");
  assert.equal(leesDatum("14-1", v), "2027-01-14");
  assert.equal(leesDatum("20-12", v), "2026-12-20");
  assert.equal(leesDatum("14/01/2027", v), "2027-01-14");
  assert.equal(leesDatum("1401", v), "2027-01-14");
  assert.equal(leesDatum("2027-02-03", v), "2027-02-03");
  assert.equal(leesDatum("31-2", v), null);
  assert.equal(leesDatum("blabla", v), null);
  assert.equal(leesDatum("", v), "");
});

test("leesDatum begrijpt ook Engelse invoer", () => {
  const v = "2026-12-16"; // woensdag
  assert.equal(leesDatum("today", v), v);
  assert.equal(leesDatum("Tomorrow", v), "2026-12-17");
  assert.equal(leesDatum("day after tomorrow", v), "2026-12-18");
  assert.equal(leesDatum("next week", v), "2026-12-23");
  assert.equal(leesDatum("fri", v), "2026-12-18");
  assert.equal(leesDatum("mon", v), "2026-12-21");
  assert.equal(leesDatum("wed", v), "2026-12-23");
  assert.equal(leesDatum("sunday", v), "2026-12-20");
  assert.equal(leesDatum("Thursday", v), "2026-12-17");
  assert.equal(leesDatum("none", v), "");
  assert.equal(leesDatum("t", v), null); // geen dubbelzinnige losse letters in het Engels
});

test("zetTerug maakt de stand gelijk aan de back-up, ook na samenvoegen met oude kopie", () => {
  const oud = leegDocument();
  const cat = maakCategorie(oud, "Werk");
  maakTaak(oud, { titel: "In back-up", categorieId: cat.id });
  const backup = structuredClone(oud);
  const nu = structuredClone(oud);
  maakTaak(nu, { titel: "Na back-up toegevoegd" });
  const terug = zetTerug(nu, backup);
  const naSync = samenvoegen(nu, terug);
  assert.deepEqual(actieveTaken(naSync).map((t) => t.titel), ["In back-up"]);
});

test("reacties gaan nooit verloren, ook niet als de andere kant de taak later wijzigt", async () => {
  const { maakReactie } = await import("../model.js");
  const a = leegDocument();
  const t = maakTaak(a, { titel: "Samen" });
  const b = structuredClone(a);
  werkTaakBij(a.taken[0], { reacties: [maakReactie("Claude", "Update van Claude")] });
  werkTaakBij(b.taken[0], { titel: "Later hernoemd" });
  const s = samenvoegen(a, b);
  const x = s.taken.find((y) => y.id === t.id);
  assert.equal(x.titel, "Later hernoemd");
  assert.equal(x.reacties.length, 1);
  assert.deepEqual(samenvoegen(b, a), s);
});

test("andere categorie: sectie vervalt", async () => {
  const { maakSectie } = await import("../model.js");
  const d = leegDocument();
  const c1 = maakCategorie(d, "A"), c2 = maakCategorie(d, "B");
  const s1 = maakSectie(d, c1.id, "Week 1");
  const t = maakTaak(d, { titel: "x", categorieId: c1.id, sectieId: s1.id });
  werkTaakBij(t, { categorieId: c2.id });
  assert.equal(t.sectieId, null);
});

test("normaliseer: ongeldige ids worden geweigerd (categorie, sectie, taak) of vervangen (subtaak, reactie)", async () => {
  const { geldigId } = await import("../model.js");
  const t0 = "2026-01-01T00:00:00.000Z";
  const d = normaliseer({
    categorieen: [
      { id: "goed_cat-1", naam: "Goed", kleur: "#123456" },
      { id: '"><img src=x onerror=alert(1)>', naam: "Kwaad" },
      { id: "x".repeat(41), naam: "Te lang" },
      { id: "", naam: "Leeg" },
      { id: 42, naam: "Getal" },
    ],
    secties: [
      { id: "s1", categorieId: "goed_cat-1", naam: "S" },
      { id: "s 2", categorieId: "goed_cat-1", naam: "Spatie" },
      { id: "s3", categorieId: "<b>", naam: "Foute categorie" },
    ],
    taken: [
      { id: "x".repeat(40), titel: "Maximale lengte" },
      { id: "t<1>", titel: "Kwaad" },
      {
        id: "t2", titel: "Met onderdelen", categorieId: "c'1", sectieId: "s1",
        subtaken: [{ id: "<sub>", titel: "Sub" }, { id: "ok1", titel: "Sub 2" }],
        reacties: [{ id: "<r>", tekst: "Hoi", tijd: t0 }, { id: "r2", tekst: "Doei", tijd: t0 }],
      },
    ],
  });
  assert.deepEqual(d.categorieen.map((c) => c.id), ["goed_cat-1"]);
  assert.deepEqual(d.secties.map((x) => x.id), ["s1"]);
  assert.deepEqual(d.taken.map((t) => t.id).sort(), ["t2", "x".repeat(40)]);
  const t2 = d.taken.find((t) => t.id === "t2");
  assert.equal(t2.categorieId, null, "ongeldige categorie-verwijzing wordt null");
  assert.equal(t2.sectieId, null);
  assert.equal(t2.subtaken.length, 2);
  assert.ok(t2.subtaken.every((s) => geldigId(s.id)));
  assert.equal(t2.subtaken[1].id, "ok1");
  assert.equal(t2.reacties.length, 2);
  assert.ok(t2.reacties.every((r) => geldigId(r.id)));
  assert.ok(t2.reacties.some((r) => r.id === "r2"));
  // Grafstenen met een ongeldig id verdwijnen ook.
  assert.equal(normaliseer({ taken: [{ id: "<x>", verwijderd: true, bijgewerkt: t0 }] }).taken.length, 0);
});

test("verwijzingen naar verwijderde categorie of sectie worden opgeruimd", async () => {
  const { maakSectie, herstelVerwijzingen } = await import("../model.js");
  const a = leegDocument();
  const c1 = maakCategorie(a, "Werk"), c2 = maakCategorie(a, "Privé");
  const s1 = maakSectie(a, c1.id, "Week 1"), s2 = maakSectie(a, c2.id, "Later");
  const tCat = maakTaak(a, { titel: "In werk", categorieId: c1.id, sectieId: s1.id });
  const tSec = maakTaak(a, { titel: "In privé", categorieId: c2.id, sectieId: s2.id });
  const tVreemd = maakTaak(a, { titel: "Verkeerde sectie", categorieId: c2.id, sectieId: s1.id });
  const tOnbekend = maakTaak(a, { titel: "Onbekende categorie", categorieId: "nogniethier" });
  const tWeesSectie = maakTaak(a, { titel: "Onbekende sectie", categorieId: c2.id, sectieId: "bestaatniet" });
  const bijgewerktVoor = tCat.bijgewerkt;

  const b = structuredClone(a);
  verwijderItem(b.categorieen, c1.id); // categorie elders verwijderd (taken niet aangepast)
  verwijderItem(b.secties, s2.id);

  const s = samenvoegen(a, b);
  assert.deepEqual(s, samenvoegen(b, a), "deterministisch aan beide kanten");
  assert.deepEqual(normaliseer(s), s, "normaliseer verandert het samengevoegde document niet meer");
  const vind = (id) => s.taken.find((t) => t.id === id);
  assert.equal(vind(tCat.id).categorieId, null);
  assert.equal(vind(tCat.id).sectieId, null);
  assert.equal(vind(tCat.id).bijgewerkt, bijgewerktVoor, "bijgewerkt blijft gelijk");
  assert.equal(vind(tSec.id).categorieId, c2.id);
  assert.equal(vind(tSec.id).sectieId, null, "sectie is een grafsteen");
  assert.equal(vind(tVreemd.id).sectieId, null, "sectie van een andere categorie");
  assert.equal(vind(tOnbekend.id).categorieId, "nogniethier", "onbekende categorie blijft staan");
  assert.equal(vind(tWeesSectie.id).sectieId, null, "ontbrekende sectie");
  // Invoer niet aangepast.
  assert.equal(a.taken.find((t) => t.id === tCat.id).categorieId, c1.id);
  // Ook bij normaliseren van één document.
  assert.equal(normaliseer(b).taken.find((t) => t.id === tCat.id).categorieId, null);
  assert.equal(herstelVerwijzingen(b).taken.find((t) => t.id === tCat.id).sectieId, null);
});

test("grafstenen blijven 180 dagen bewaard", () => {
  const dag = 24 * 3600 * 1000;
  const oud = (dagen) => new Date(Date.now() - dagen * dag).toISOString();
  const a = normaliseer({ taken: [{ id: "a", verwijderd: true, bijgewerkt: oud(100) }, { id: "b", verwijderd: true, bijgewerkt: oud(200) }] });
  const s = samenvoegen(a, leegDocument());
  assert.deepEqual(s.taken.map((t) => t.id), ["a"]);
});

test("zetTerug werkt ook met secties", async () => {
  const { maakSectie, actieveSecties } = await import("../model.js");
  const oud = leegDocument();
  const cat = maakCategorie(oud, "Werk");
  const s1 = maakSectie(oud, cat.id, "Bewaard");
  const t = maakTaak(oud, { titel: "In sectie", categorieId: cat.id, sectieId: s1.id });
  const backup = structuredClone(oud);
  const nu = structuredClone(oud);
  maakSectie(nu, cat.id, "Na back-up");
  const terug = zetTerug(nu, backup);
  const naSync = samenvoegen(nu, terug);
  assert.deepEqual(actieveSecties(naSync, cat.id).map((x) => x.naam), ["Bewaard"]);
  assert.equal(naSync.taken.find((x) => x.id === t.id).sectieId, s1.id);
});

test("subtaken: afvinken onthoudt wanneer, al klaar houdt zijn tijdstip, openzetten wist het", async () => {
  const d = leegDocument();
  const t = maakTaak(d, { titel: "Met subtaken", subtaken: ["een", "twee", "drie"] });
  t.subtaken[2] = { ...t.subtaken[2], klaar: true }; // van vóór deze versie: klaar zonder tijdstip
  const [a, b, c] = t.subtaken;
  werkTaakBij(t, { subtaken: t.subtaken.map((s) => (s.id === a.id ? { ...s, klaar: true } : s)) });
  const eerste = t.subtaken[0].afgerond;
  assert.ok(eerste && !Number.isNaN(Date.parse(eerste)), "afvinken zet een tijdstip");
  assert.equal("afgerond" in t.subtaken[1], false, "open subtaak heeft geen tijdstip");
  assert.equal("afgerond" in t.subtaken[2], false, "oude afgevinkte subtaak krijgt geen verzonnen tijdstip");
  await new Promise((r) => setTimeout(r, 5));
  werkTaakBij(t, { subtaken: t.subtaken.map((s) => (s.id === b.id ? { ...s, klaar: true } : s)) });
  assert.equal(t.subtaken[0].afgerond, eerste, "al klaar: tijdstip blijft");
  assert.ok(t.subtaken[1].afgerond > eerste);
  werkTaakBij(t, { subtaken: t.subtaken.map((s) => (s.id === a.id ? { ...s, klaar: false } : s)) });
  assert.equal("afgerond" in t.subtaken[0], false, "openzetten wist het tijdstip");
  const n = normaliseer(JSON.parse(JSON.stringify(d)));
  assert.equal(n.taken[0].subtaken[1].afgerond, t.subtaken[1].afgerond, "blijft bewaard bij normaliseren");
  const fout = normaliseer({ taken: [{ ...t, subtaken: [{ id: b.id, titel: "x", klaar: false, afgerond: eerste }, { id: c.id, titel: "y", klaar: true, afgerond: "gisteren" }] }] });
  assert.deepEqual(fout.taken[0].subtaken.map((s) => "afgerond" in s), [false, false], "alleen bij klaar en een geldige tijd");
});
