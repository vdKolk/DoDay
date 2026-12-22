/* DoDay datamodel: gedeeld door de webapp (browser) en de MCP-server (Node).
   Geen afhankelijkheden, geen DOM: alleen pure functies.

   Document:
     { formaat: "doday", schemaVersie: 1, categorieen: [Categorie], secties: [Sectie], personen: [Persoon], taken: [Taak] }
   Categorie (werkt als een project):
     { id, naam, kleur, volgorde, aangemaakt, bijgewerkt, verbergInMijn? }   (verbergInMijn: niet in Mijn taken)
   Sectie (groep binnen een categorie; kolom op het bord):
     { id, categorieId, naam, volgorde, aangemaakt, bijgewerkt }
   Persoon (bij wie een taak kan liggen; de taak bewaart de naam in `toegewezen`):
     { id, naam, kleur?, aangemaakt, bijgewerkt }   (zonder kleur volgt die uit de naam)
   Taak:
     { id, titel, notitie, categorieId|null, sectieId|null, status: "open"|"bezig"|"wacht"|"klaar",
       prioriteit: null|"laag"|"normaal"|"hoog", deadline: "jjjj-mm-dd"|null,
       toegewezen: null|"ik"|"Claude"|naam, subtaken: [{ id, titel, klaar, afgerond? }],   (afgerond: wanneer de subtaak is afgevinkt)
       reacties: [{ id, auteur, tekst, tijd } | { id, verwijderd: true, tijd }],
       volgorde, aangemaakt, bijgewerkt, afgerond: iso|null }
   Verwijderd (grafsteen, zodat een verwijdering ook via synchronisatie doorkomt):
     { id, verwijderd: true, bijgewerkt }

   Samenvoegen gaat per categorie/sectie/taak: de versie met de nieuwste `bijgewerkt` wint.
   Reacties worden altijd samengevoegd (nooit weggegooid), ook als de rest van de taak "verliest".

   Ids (van categorieën, secties, taken, subtaken en reacties) moeten voldoen aan ID_PATROON;
   items met een ander id worden bij het normaliseren weggelaten (subtaken en reacties krijgen
   een nieuw id). Zo kan een id veilig in HTML-attributen en selectors terechtkomen. */

export const FORMAAT = "doday";
export const SCHEMA_VERSIE = 1;
// wacht = de taak ligt stil tot iemand anders iets doet (input, akkoord, antwoord).
export const STATUSSEN = ["open", "bezig", "wacht", "klaar"];
export const PRIORITEITEN = ["laag", "normaal", "hoog"];
export const KLEUREN = ["#0E9384", "#7F37FF", "#2563EB", "#DB2777", "#EA580C", "#CA8A04", "#16A34A", "#64748B"];
const GRAFSTEEN_BEWAARTERMIJN_MS = 180 * 24 * 3600 * 1000;
export const ID_PATROON = /^[a-zA-Z0-9_-]{1,40}$/;
export const geldigId = (v) => typeof v === "string" && ID_PATROON.test(v);

export function leegDocument() {
  return { formaat: FORMAAT, schemaVersie: SCHEMA_VERSIE, categorieen: [], secties: [], personen: [], taken: [] };
}

/* Tijdstempel die binnen dit proces altijd oploopt, ook bij twee wijzigingen in dezelfde ms. */
let laatsteTijd = 0;
export function nu() {
  let t = Date.now();
  if (t <= laatsteTijd) t = laatsteTijd + 1;
  laatsteTijd = t;
  return new Date(t).toISOString();
}

export function nieuwId() {
  const alfabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  let id = "";
  for (const b of bytes) id += alfabet[b % alfabet.length];
  return id;
}

const isTekst = (v) => typeof v === "string";
const isIso = (v) => isTekst(v) && !Number.isNaN(Date.parse(v));
const isDatum = (v) => isTekst(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const graf = (x) => ({ id: x.id, verwijderd: true, bijgewerkt: isIso(x.bijgewerkt) ? x.bijgewerkt : new Date(0).toISOString() });

function normaliseerCategorie(c) {
  if (!c || !geldigId(c.id)) return null;
  if (c.verwijderd) return graf(c);
  return {
    id: c.id,
    naam: isTekst(c.naam) && c.naam.trim() ? c.naam.trim().slice(0, 120) : "Naamloos",
    kleur: isTekst(c.kleur) && /^#[0-9a-fA-F]{6}$/.test(c.kleur) ? c.kleur : KLEUREN[0],
    volgorde: Number.isFinite(c.volgorde) ? c.volgorde : 0,
    ...(c.verbergInMijn === true ? { verbergInMijn: true } : {}),
    aangemaakt: isIso(c.aangemaakt) ? c.aangemaakt : new Date(0).toISOString(),
    bijgewerkt: isIso(c.bijgewerkt) ? c.bijgewerkt : new Date(0).toISOString(),
  };
}

function normaliseerSectie(x) {
  if (!x || !geldigId(x.id)) return null;
  if (x.verwijderd) return graf(x);
  if (!geldigId(x.categorieId)) return null;
  return {
    id: x.id,
    categorieId: x.categorieId,
    naam: isTekst(x.naam) && x.naam.trim() ? x.naam.trim().slice(0, 120) : "Naamloze sectie",
    volgorde: Number.isFinite(x.volgorde) ? x.volgorde : 0,
    aangemaakt: isIso(x.aangemaakt) ? x.aangemaakt : new Date(0).toISOString(),
    bijgewerkt: isIso(x.bijgewerkt) ? x.bijgewerkt : new Date(0).toISOString(),
  };
}

function normaliseerPersoon(p) {
  if (!p || !geldigId(p.id)) return null;
  if (p.verwijderd) return graf(p);
  if (!isTekst(p.naam) || !p.naam.trim()) return null;
  return {
    id: p.id,
    naam: p.naam.trim().slice(0, 60),
    ...(isTekst(p.kleur) && /^#[0-9a-fA-F]{6}$/.test(p.kleur) ? { kleur: p.kleur } : {}),
    aangemaakt: isIso(p.aangemaakt) ? p.aangemaakt : new Date(0).toISOString(),
    bijgewerkt: isIso(p.bijgewerkt) ? p.bijgewerkt : new Date(0).toISOString(),
  };
}

/* Een verwijderde reactie blijft als grafsteen { id, verwijderd, tijd } staan (zonder tekst), zodat een
   ander apparaat of de MCP hem bij het samenvoegen niet terugzet: de grafsteen wint altijd. */
function normaliseerReacties(lijst) {
  if (!Array.isArray(lijst)) return [];
  const m = new Map();
  for (const r of lijst) {
    if (r && r.verwijderd && geldigId(r.id)) {
      m.set(r.id, { id: r.id, verwijderd: true, tijd: isIso(r.tijd) ? r.tijd : new Date(0).toISOString() });
      continue;
    }
    if (!r || !isTekst(r.tekst) || !r.tekst.trim()) continue;
    const id = geldigId(r.id) ? r.id : nieuwId();
    if (m.get(id)?.verwijderd) continue;
    m.set(id, {
      id,
      auteur: isTekst(r.auteur) && r.auteur.trim() ? r.auteur.trim().slice(0, 60) : "Ik",
      tekst: r.tekst.trim().slice(0, 20000),
      tijd: isIso(r.tijd) ? r.tijd : new Date(0).toISOString(),
    });
  }
  return [...m.values()].sort((a, b) => a.tijd.localeCompare(b.tijd) || opId(a, b));
}

function normaliseerTaak(t) {
  if (!t || !geldigId(t.id)) return null;
  if (t.verwijderd) return graf(t);
  const status = STATUSSEN.includes(t.status) ? t.status : "open";
  const categorieId = geldigId(t.categorieId) ? t.categorieId : null;
  return {
    id: t.id,
    titel: isTekst(t.titel) && t.titel.trim() ? t.titel.trim().slice(0, 500) : "Naamloze taak",
    notitie: isTekst(t.notitie) ? t.notitie.slice(0, 50000) : "",
    categorieId,
    sectieId: categorieId && geldigId(t.sectieId) ? t.sectieId : null,
    status,
    prioriteit: PRIORITEITEN.includes(t.prioriteit) ? t.prioriteit : null,
    deadline: isDatum(t.deadline) ? t.deadline : null,
    subtaken: Array.isArray(t.subtaken)
      ? t.subtaken
          .filter((s) => s && isTekst(s.titel) && s.titel.trim())
          .map((s) => ({ id: geldigId(s.id) ? s.id : nieuwId(), titel: s.titel.trim().slice(0, 500), klaar: !!s.klaar, ...(s.klaar && isIso(s.afgerond) ? { afgerond: s.afgerond } : {}) }))
      : [],
    toegewezen: isTekst(t.toegewezen) && t.toegewezen.trim() ? t.toegewezen.trim().slice(0, 60) : null,
    reacties: normaliseerReacties(t.reacties),
    volgorde: Number.isFinite(t.volgorde) ? t.volgorde : 0,
    aangemaakt: isIso(t.aangemaakt) ? t.aangemaakt : new Date(0).toISOString(),
    bijgewerkt: isIso(t.bijgewerkt) ? t.bijgewerkt : new Date(0).toISOString(),
    afgerond: status === "klaar" ? (isIso(t.afgerond) ? t.afgerond : isIso(t.bijgewerkt) ? t.bijgewerkt : new Date(0).toISOString()) : null,
  };
}

const opId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/* Maakt van willekeurige invoer (bestand, back-up, netwerk) een geldig document.
   Gooit een fout als het duidelijk geen DoDay-document is. */
export function normaliseer(invoer) {
  if (!invoer || typeof invoer !== "object") throw new Error("Geen geldig DoDay-document.");
  if (invoer.formaat !== undefined && invoer.formaat !== FORMAAT) throw new Error(`Onbekend formaat: ${invoer.formaat}`);
  if (!Array.isArray(invoer.taken) && !Array.isArray(invoer.categorieen)) throw new Error("Geen taken of categorieën gevonden.");
  const uniek = (lijst) => {
    const m = new Map();
    for (const x of lijst) if (x) m.set(x.id, kiesNieuwste(m.get(x.id), x));
    return [...m.values()].sort(opId);
  };
  const lijst = (v) => (Array.isArray(v) ? v : []);
  return herstelVerwijzingen({
    formaat: FORMAAT,
    schemaVersie: SCHEMA_VERSIE,
    categorieen: uniek(lijst(invoer.categorieen).map(normaliseerCategorie)),
    secties: uniek(lijst(invoer.secties).map(normaliseerSectie)),
    personen: uniek(lijst(invoer.personen).map(normaliseerPersoon)),
    taken: uniek(lijst(invoer.taken).map(normaliseerTaak)),
  });
}

/* Verwijzingen van taken naar verwijderde categorieën/secties opruimen:
   - categorie is een grafsteen          → categorieId en sectieId worden null;
   - sectie is een grafsteen, ontbreekt,
     of hoort bij een andere categorie   → sectieId wordt null.
   Een categorie-id die helemaal onbekend is blijft staan: die categorie kan nog via synchronisatie
   binnenkomen. `bijgewerkt` verandert niet; dat mag omdat de uitkomst alleen van het document zelf
   afhangt, dus beide kanten na samenvoegen hetzelfde uitkomen. Geeft een nieuw document terug
   (taken die veranderen worden gekopieerd; de invoer blijft ongemoeid). */
export function herstelVerwijzingen(doc) {
  const cats = new Map(doc.categorieen.map((c) => [c.id, c]));
  const secties = new Map((doc.secties || []).map((x) => [x.id, x]));
  const taken = doc.taken.map((t) => {
    if (t.verwijderd) return t;
    if (t.categorieId && cats.get(t.categorieId)?.verwijderd) {
      return { ...t, categorieId: null, sectieId: null };
    }
    if (t.sectieId) {
      const x = secties.get(t.sectieId);
      if (!x || x.verwijderd || x.categorieId !== t.categorieId) return { ...t, sectieId: null };
    }
    return t;
  });
  return { ...doc, taken };
}

function kiesNieuwste(x, y) {
  if (!x) return y;
  if (!y) return x;
  let winnaar;
  if (x.bijgewerkt !== y.bijgewerkt) winnaar = x.bijgewerkt > y.bijgewerkt ? x : y;
  // Gelijke tijd: deterministisch kiezen, zodat beide kanten hetzelfde uitkomen.
  else winnaar = JSON.stringify(x) >= JSON.stringify(y) ? x : y;
  // Reacties gaan nooit verloren: altijd de vereniging van beide kanten.
  if (!winnaar.verwijderd && (x.reacties?.length || y.reacties?.length)) {
    const samen = normaliseerReacties([...(x.reacties || []), ...(y.reacties || [])]);
    if (JSON.stringify(samen) !== JSON.stringify(winnaar.reacties || [])) winnaar = { ...winnaar, reacties: samen };
  }
  return winnaar;
}

function voegLijstSamen(a, b) {
  const m = new Map();
  for (const x of a) m.set(x.id, x);
  for (const y of b) m.set(y.id, kiesNieuwste(m.get(y.id), y));
  return [...m.values()].sort(opId);
}

/* Oude grafstenen opruimen; die hebben hun werk (verwijdering doorgeven) gedaan. */
function ruimOp(doc, nuMs = Date.now()) {
  const houd = (x) => !x.verwijderd || nuMs - Date.parse(x.bijgewerkt) < GRAFSTEEN_BEWAARTERMIJN_MS;
  doc.categorieen = doc.categorieen.filter(houd);
  doc.secties = doc.secties.filter(houd);
  doc.personen = doc.personen.filter(houd);
  doc.taken = doc.taken.filter(houd);
  return doc;
}

export function samenvoegen(a, b) {
  // Eerst oude grafstenen opruimen, dan verwijzingen herstellen: zo geeft normaliseer() op het
  // resultaat precies hetzelfde terug (herstelVerwijzingen ziet dezelfde lijsten).
  return herstelVerwijzingen(ruimOp({
    formaat: FORMAAT,
    schemaVersie: SCHEMA_VERSIE,
    categorieen: voegLijstSamen(a.categorieen, b.categorieen),
    secties: voegLijstSamen(a.secties || [], b.secties || []),
    personen: voegLijstSamen(a.personen || [], b.personen || []),
    taken: voegLijstSamen(a.taken, b.taken),
  }));
}

export const gelijk = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------- Hulpfuncties voor het werken met een document ---------- */

export const actieveCategorieen = (doc) =>
  doc.categorieen.filter((c) => !c.verwijderd).sort((a, b) => a.volgorde - b.volgorde || a.naam.localeCompare(b.naam, "nl"));
export const actieveTaken = (doc) => doc.taken.filter((t) => !t.verwijderd);
export const actieveSecties = (doc, categorieId) =>
  doc.secties.filter((x) => !x.verwijderd && x.categorieId === categorieId).sort((a, b) => a.volgorde - b.volgorde || a.aangemaakt.localeCompare(b.aangemaakt));

export const actievePersonen = (doc) =>
  (doc.personen || []).filter((p) => !p.verwijderd).sort((a, b) => a.naam.localeCompare(b.naam, "nl", { sensitivity: "base" }));

/* Zoekt een persoon op id of naam (hoofdletters maken niet uit). */
export function zoekPersoon(doc, sleutel) {
  if (!sleutel) return null;
  const s = String(sleutel).trim().toLowerCase();
  const lijst = actievePersonen(doc);
  return lijst.find((p) => p.id === sleutel) || lijst.find((p) => p.naam.toLowerCase() === s) || null;
}

/* Maakt een persoon aan, of geeft de bestaande met dezelfde naam terug. */
export function maakPersoon(doc, naam) {
  const schoon = String(naam ?? "").trim().slice(0, 60);
  if (!schoon) throw new Error("Geef een naam op.");
  const bestaand = zoekPersoon(doc, schoon);
  if (bestaand) return bestaand;
  const tijd = nu();
  const persoon = { id: nieuwId(), naam: schoon, aangemaakt: tijd, bijgewerkt: tijd };
  doc.personen = doc.personen || [];
  doc.personen.push(persoon);
  return persoon;
}

/* Andere naam voor een persoon: taken die bij hem of haar liggen verhuizen mee. */
export function hernoemPersoon(doc, id, naam) {
  const p = (doc.personen || []).find((x) => x.id === id && !x.verwijderd);
  const schoon = String(naam ?? "").trim().slice(0, 60);
  if (!p || !schoon || p.naam === schoon) return p || null;
  for (const t of actieveTaken(doc)) if (t.toegewezen === p.naam) werkTaakBij(t, { toegewezen: schoon });
  p.naam = schoon;
  p.bijgewerkt = nu();
  return p;
}

/* Verwijdert een persoon; taken die bij hem of haar lagen, liggen daarna bij niemand. */
export function verwijderPersoon(doc, id) {
  const p = (doc.personen || []).find((x) => x.id === id && !x.verwijderd);
  if (!p) return false;
  for (const t of actieveTaken(doc)) if (t.toegewezen === p.naam) werkTaakBij(t, { toegewezen: null });
  return verwijderItem(doc.personen, id);
}

export function zoekSectie(doc, categorieId, sleutel) {
  if (!sleutel || !categorieId) return null;
  const s = String(sleutel).trim().toLowerCase();
  const lijst = actieveSecties(doc, categorieId);
  return lijst.find((x) => x.id === sleutel) || lijst.find((x) => x.naam.toLowerCase() === s) || null;
}

export function maakSectie(doc, categorieId, naam) {
  const lijst = actieveSecties(doc, categorieId);
  const tijd = nu();
  const sectie = {
    id: nieuwId(), categorieId, naam: String(naam).trim().slice(0, 120) || "Naamloze sectie",
    volgorde: lijst.length ? Math.max(...lijst.map((x) => x.volgorde)) + 1 : 1, aangemaakt: tijd, bijgewerkt: tijd,
  };
  doc.secties.push(sectie);
  return sectie;
}

export function maakReactie(auteur, tekst) {
  return { id: nieuwId(), auteur: auteur || "Ik", tekst: String(tekst).trim(), tijd: nu() };
}

/* Reacties zonder de verwijderde. */
export const actieveReacties = (t) => (t?.reacties || []).filter((r) => !r.verwijderd);

/* Verwijdert een reactie (wordt een grafsteen). Geeft de verwijderde reactie terug, of null. */
export function verwijderReactie(t, reactieId) {
  const r = actieveReacties(t).find((x) => x.id === reactieId);
  if (!r) return null;
  t.reacties = t.reacties.map((x) => (x.id === reactieId ? { id: x.id, verwijderd: true, tijd: x.tijd } : x));
  t.bijgewerkt = nu();
  return r;
}

export function zoekCategorie(doc, sleutel) {
  if (!sleutel) return null;
  const s = String(sleutel).trim().toLowerCase();
  const cats = actieveCategorieen(doc);
  return cats.find((c) => c.id === sleutel) || cats.find((c) => c.naam.toLowerCase() === s) || null;
}

export function maakCategorie(doc, naam, kleur) {
  const cats = actieveCategorieen(doc);
  const tijd = nu();
  const cat = {
    id: nieuwId(),
    naam: String(naam).trim().slice(0, 120) || "Naamloos",
    kleur: kleur && /^#[0-9a-fA-F]{6}$/.test(kleur) ? kleur : KLEUREN[cats.length % KLEUREN.length],
    volgorde: cats.length ? Math.max(...cats.map((c) => c.volgorde)) + 1 : 1,
    aangemaakt: tijd,
    bijgewerkt: tijd,
  };
  doc.categorieen.push(cat);
  return cat;
}

export function maakTaak(doc, velden = {}) {
  const tijd = nu();
  const inCat = actieveTaken(doc).filter((t) => t.categorieId === (velden.categorieId || null));
  const taak = normaliseerTaak({
    id: nieuwId(),
    titel: velden.titel,
    notitie: velden.notitie || "",
    categorieId: velden.categorieId || null,
    sectieId: velden.sectieId || null,
    status: velden.status || "open",
    prioriteit: velden.prioriteit || null,
    deadline: velden.deadline || null,
    subtaken: [].concat(velden.subtaken ?? []).map((s) => (typeof s === "string" ? { titel: s, klaar: false } : s)),
    toegewezen: velden.toegewezen || null,
    volgorde: velden.volgorde ?? (velden.bovenaan
      ? (inCat.length ? Math.min(...inCat.map((t) => t.volgorde)) - 1 : 0)
      : (inCat.length ? Math.max(...inCat.map((t) => t.volgorde)) + 1 : 0)),
    aangemaakt: tijd,
    bijgewerkt: tijd,
  });
  doc.taken.push(taak);
  return taak;
}

/* Past velden van een taak aan en zet `bijgewerkt` (en `afgerond` bij status klaar). */
export function werkTaakBij(taak, velden) {
  // Subtaken: onthoud wanneer ze zijn afgevinkt (voor "afgerond deze week"). Een subtaak die al klaar was,
  // houdt zijn oude tijdstip (ook als dat er niet is: van vóór deze functie); weer openzetten wist het.
  if (velden.subtaken !== undefined) {
    const oud = new Map((taak.subtaken || []).map((s) => [s.id, s]));
    const tijd = nu();
    velden = {
      ...velden,
      subtaken: velden.subtaken.map((s) => {
        const { afgerond, ...rest } = s;
        if (!s.klaar) return rest;
        const vorig = oud.get(s.id);
        const wanneer = vorig?.klaar ? vorig.afgerond : tijd;
        return wanneer ? { ...rest, afgerond: wanneer } : rest;
      }),
    };
  }
  // Naar een andere categorie: de oude sectie hoort daar niet meer bij.
  if (velden.categorieId !== undefined && velden.sectieId === undefined && velden.categorieId !== taak.categorieId) velden = { ...velden, sectieId: null };
  for (const [k, v] of Object.entries(velden)) {
    if (v !== undefined) taak[k] = v;
  }
  if (velden.status !== undefined) {
    if (taak.status === "klaar" && !taak.afgerond) taak.afgerond = nu();
    if (taak.status !== "klaar") taak.afgerond = null;
  }
  taak.bijgewerkt = nu();
  return taak;
}

export function verwijderItem(lijst, id) {
  const i = lijst.findIndex((x) => x.id === id && !x.verwijderd);
  if (i < 0) return false;
  lijst[i] = { id, verwijderd: true, bijgewerkt: nu() };
  return true;
}

/* Zet de huidige toestand gelijk aan een back-up, als nieuwe wijzigingen
   (zodat het ook via synchronisatie doorkomt in plaats van weggemengd te worden).
   Alles uit de back-up (categorieën, secties, taken, ook grafstenen) krijgt een nieuwe `bijgewerkt`;
   alles wat in `huidig` staat maar niet in de back-up krijgt een grafsteen.
   Let op: ids die alleen aan de andere kant van een synchronisatie bestaan (bijv. een taak die
   Claude toevoegde en die nog niet in `huidig` is binnengekomen) kent deze functie niet; die worden
   door het terugzetten dus niet verwijderd en komen bij het volgende samenvoegen gewoon terug. */
export function zetTerug(huidig, backup) {
  const b = normaliseer(backup);
  const tijd = nu();
  const markeer = (x) => ({ ...x, bijgewerkt: tijd });
  const resultaat = {
    formaat: FORMAAT,
    schemaVersie: SCHEMA_VERSIE,
    categorieen: b.categorieen.map(markeer),
    secties: b.secties.map(markeer),
    personen: b.personen.map(markeer),
    taken: b.taken.map(markeer),
  };
  const inBackup = (lijst) => new Set(lijst.map((x) => x.id));
  const catIds = inBackup(b.categorieen), sectieIds = inBackup(b.secties), persoonIds = inBackup(b.personen), taakIds = inBackup(b.taken);
  for (const c of huidig.categorieen) if (!catIds.has(c.id)) resultaat.categorieen.push({ id: c.id, verwijderd: true, bijgewerkt: tijd });
  for (const x of huidig.secties || []) if (!sectieIds.has(x.id)) resultaat.secties.push({ id: x.id, verwijderd: true, bijgewerkt: tijd });
  for (const p of huidig.personen || []) if (!persoonIds.has(p.id)) resultaat.personen.push({ id: p.id, verwijderd: true, bijgewerkt: tijd });
  for (const t of huidig.taken) if (!taakIds.has(t.id)) resultaat.taken.push({ id: t.id, verwijderd: true, bijgewerkt: tijd });
  return normaliseer(resultaat);
}

/* Datums: altijd lokale kalenderdag als jjjj-mm-dd. */
export function isoDag(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function plusDagen(iso, n) {
  const [j, m, d] = iso.split("-").map(Number);
  return isoDag(new Date(j, m - 1, d + n));
}

const WEEKDAGEN = ["zo", "ma", "di", "wo", "do", "vr", "za"];
const WEEKDAGEN_VOL = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];
const WEEKDAGEN_EN = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAGEN_EN_VOL = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/* Leest een deadline zoals iemand hem typt: "vandaag", "morgen", "vr", "+3", "14-1", "14/01/2027",
   "1401", "2027-01-14". Engels mag ook, los van de taalinstelling: "today", "tomorrow", "fri", "next week".
   Geeft "" voor leeg, null voor onleesbaar, anders jjjj-mm-dd. */
export function leesDatum(invoer, vandaag = isoDag()) {
  const s = String(invoer ?? "").trim().toLowerCase();
  if (!s || s === "geen" || s === "none") return "";
  if (s === "vandaag" || s === "v" || s === "today") return vandaag;
  if (s === "morgen" || s === "m" || s === "tomorrow") return plusDagen(vandaag, 1);
  if (s === "overmorgen" || s === "day after tomorrow") return plusDagen(vandaag, 2);
  if (s === "volgende week" || s === "next week") return plusDagen(vandaag, 7);
  let r;
  if ((r = s.match(/^\+(\d{1,3})$/))) return plusDagen(vandaag, Number(r[1]));
  const wd = [WEEKDAGEN, WEEKDAGEN_VOL, WEEKDAGEN_EN, WEEKDAGEN_EN_VOL].map((l) => l.indexOf(s)).find((i) => i >= 0) ?? -1;
  if (wd >= 0) {
    const [j, m, d] = vandaag.split("-").map(Number);
    const huidig = new Date(j, m - 1, d).getDay();
    return plusDagen(vandaag, ((wd - huidig + 7) % 7) || 7);
  }
  let dag, maand, jaar;
  if ((r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, jaar, maand, dag] = r.map(Number);
  else if ((r = s.match(/^(\d{1,2})[-/. ](\d{1,2})(?:[-/. ](\d{2}|\d{4}))?$/))) [, dag, maand, jaar] = [r[0], +r[1], +r[2], r[3] ? +r[3] : undefined];
  else if ((r = s.match(/^(\d{2})(\d{2})(\d{2}|\d{4})?$/))) [, dag, maand, jaar] = [r[0], +r[1], +r[2], r[3] ? +r[3] : undefined];
  else return null;
  const huidigJaar = Number(vandaag.slice(0, 4));
  let raden = false;
  if (jaar === undefined) { jaar = huidigJaar; raden = true; }
  else if (jaar < 100) jaar += 2000;
  const d = new Date(jaar, maand - 1, dag);
  if (d.getFullYear() !== jaar || d.getMonth() !== maand - 1 || d.getDate() !== dag) return null;
  let iso = isoDag(d);
  // Zonder jaartal en ruim in het verleden: dan wordt waarschijnlijk volgend jaar bedoeld.
  if (raden && iso < plusDagen(vandaag, -31)) iso = isoDag(new Date(jaar + 1, maand - 1, dag));
  return iso;
}

/* Werkvolgorde: wat het eerst opgepakt moet worden. Te laat/vandaag eerst, dan prioriteit, dan deadline. */
export function werkvolgorde(a, b, vandaag = isoDag()) {
  const urgent = (t) => (t.deadline && t.deadline <= vandaag ? 0 : 1);
  const prio = (t) => ({ hoog: 0, normaal: 1, laag: 3 }[t.prioriteit] ?? 2);
  return urgent(a) - urgent(b)
    || prio(a) - prio(b)
    || (a.deadline || "9999").localeCompare(b.deadline || "9999")
    || a.volgorde - b.volgorde;
}
