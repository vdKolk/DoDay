/* DoDay: takenbeheer dat volledig in de browser leeft (IndexedDB), met back-ups als .json
   en een optionele koppeling met Claude via de lokale brug (mcp/brug.js op 127.0.0.1).

   Opbouw van dit bestand:
   - toestand en hulpjes
   - opslag (IndexedDB, met samenvoegen bij elke schrijfactie zodat tabbladen elkaar niet overschrijven)
   - koppeling met Claude (synchroniseren met de brug)
   - groepen per weergave (secties in de lijst = kolommen op het bord = dagen in de kalender)
   - tekenen: topbalk, zijbalk, kop, lijst, bord, kalender, startpagina, detailpaneel, uitklappers
   - acties en gebeurtenissen (klikken, typen, slepen) */

import {
  leegDocument, normaliseer, samenvoegen, gelijk, nu, nieuwId, isoDag, plusDagen, leesDatum,
  actieveCategorieen, actieveTaken, actieveSecties, maakCategorie, maakSectie, maakTaak, maakReactie, actieveReacties, verwijderReactie,
  werkTaakBij, verwijderItem, zetTerug, werkvolgorde, KLEUREN,
  actievePersonen, zoekPersoon, maakPersoon, hernoemPersoon, verwijderPersoon,
} from "./model.js";
// _() vertaalt een Nederlandse tekst naar de gekozen taal (gettext-stijl; t is hier al de gebruikelijke naam voor een taak).
import { t as _, tn as _n, taal, taalKeuze, zetTaal, namen, locale } from "./i18n.js";
import { maakKluis, openKluis, versleutel, ontsleutel, isVersleuteld, nietExporteerbaar, FoutWachtwoord } from "./kluis.js";

const APP_VERSIE = "1.19.0"; // bestaansjaar.maand.releasenr
const STANDAARD_POORT = 47730;
const CLAUDE = "Claude";
const LS = {
  weergave: "doday-weergave", layout: "doday-layout", filter: "doday-filter", sorteer: "doday-sorteer", groep: "doday-groep",
  kleurmodus: "doday-kleurmodus", backup: "doday-backup", poort: "doday-poort", koppeling: "doday-koppeling",
  ingeklapt: "doday-ingeklapt", naam: "doday-naam", startTab: "doday-starttab", zijbalk: "doday-zijbalk",
  achtergrond: "doday-achtergrond", intro: "doday-intro", koppelcode: "doday-koppelcode",
};
const SS_HERLADEN = "doday-herladen"; // sessionStorage: naar welke versie we al eens vers hebben herladen
/* Achtergrondfoto's (Unsplash-licentie, via Lorem Picsum) staan in achtergronden/; de lijst staat ook in vooraf.js. */
const ACHTERGRONDEN = [
  { id: "fjord", naam: "Fjord", maker: "Alexey Topolyanskiy", url: "https://unsplash.com/photos/-oWyJoSqBRM" },
  { id: "meer", naam: "Meer", maker: "Matteo Minelli", url: "https://unsplash.com/photos/hlnucYOsL-c" },
  { id: "bergen", naam: "Bergen", maker: "Go Wild", url: "https://unsplash.com/photos/V0yAek6BgGk" },
  { id: "canyon", naam: "Canyon", maker: "Philippe Wuyts", url: "https://unsplash.com/photos/_h7aBovKia4" },
  { id: "zonsondergang", naam: "Zonsondergang", maker: "Kenneth Thewissen", url: "https://unsplash.com/photos/D76DklsG-5U" },
  { id: "woestijn", naam: "Woestijn bij nacht", maker: "Tim de Groot", url: "https://unsplash.com/photos/yNGQ830uFB4" },
];
const STANDAARD_ACHTERGROND = "fjord";
const ls = {
  get(k, standaard) { try { const v = localStorage.getItem(k); return v === null ? standaard : JSON.parse(v); } catch { return standaard; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

/* ================= Toestand ================= */
let doc = leegDocument();
const ui = {
  weergave: ls.get(LS.weergave, "start"),
  layout: ls.get(LS.layout, "lijst"),       // lijst | bord | kalender
  filter: ls.get(LS.filter, "open"),        // open | alles | klaar
  sorteer: ls.get(LS.sorteer, "handmatig"), // handmatig | deadline | prioriteit | naam
  groep: ls.get(LS.groep, "categorie"),     // Mijn taken: categorie | deadline
  startTab: ls.get(LS.startTab, "binnenkort"),
  zoek: "",
  open: null,                // taak in het detailpaneel
  snel: null,                // groep waarin "taak toevoegen" openstaat
  snelTekst: {},             // getypte tekst per groep (gaat niet verloren bij wisselen)
  pop: null,                 // open uitklapper: { soort, id, x, y, b, boven, maand }
  hernoem: null,             // { soort: "cat"|"sectie"|"persoon", id, plek, tekst }
  nieuweSectie: null,        // { tekst }
  reactieTekst: "",
  zijbalkOpen: false,        // smal scherm: zijbalk als laag
  zijbalkDicht: ls.get(LS.zijbalk, false), // breed scherm: zijbalk ingeklapt
  ingeklapt: ls.get(LS.ingeklapt, {}),
  netAfgerond: new Map(),    // net afgevinkt (id → vorige status): blijft zichtbaar tot je van weergave wisselt
  kalMaand: isoDag().slice(0, 7),
  groepen: [],
  basis: {},                 // waarde van titel/beschrijving bij het begin van het typen (conflictdetectie)
  muisOmlaag: false,
  renderWacht: null,
};
const koppeling = { status: "onbekend", stempel: null, gewijzigd: false, bezig: false, nogmaals: false, map: null, timer: null };

/* ================= Hulpjes ================= */
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const veiligeKleur = (k) => (/^#[0-9a-fA-F]{6}$/.test(k) ? k : KLEUREN[0]);
// Nederlandse weergavenamen; _() vertaalt ze bij het tonen.
const PRIO = { laag: "Laag", normaal: "Normaal", hoog: "Hoog" };
const STATUS = { open: "Te doen", bezig: "Bezig", wacht: "Wacht op input", klaar: "Afgerond" };
const SORTEER = { handmatig: "Handmatig", deadline: "Deadline", prioriteit: "Prioriteit", naam: "Naam", nieuwste: "Nieuwste eerst", oudste: "Oudste eerst" };
const FILTER = { open: "Openstaande taken", alles: "Alle taken", klaar: "Afgeronde taken" };

const mijnNaam = () => (ls.get(LS.naam, "") || "").trim();
const wieNaam = (w) => (w === "ik" || w === "Ik" ? (mijnNaam() || _("Ik")) : w);
function initialen(naam) {
  const delen = String(naam).trim().split(/\s+/).filter(Boolean);
  return ((delen[0]?.[0] || "?") + (delen.length > 1 ? delen.at(-1)[0] : "")).toUpperCase();
}
function avatarKleur(naam) { let h = 0; for (const c of String(naam)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return KLEUREN[h % KLEUREN.length]; }
function avatar(wie, groot = false) {
  const k = groot ? " groot" : "";
  if (!wie) return `<span class="avatar leeg${k}" aria-hidden="true">${IC.persoon}</span>`;
  if (wie === CLAUDE) return `<span class="avatar claude${k}" title="Claude">${IC.claude}</span>`;
  const naam = wieNaam(wie);
  return `<span class="avatar${k}" style="background:${avatarKleur(naam)}" title="${esc(naam)}">${esc(initialen(naam))}</span>`;
}

function datumUitIso(iso) { const [j, m, d] = iso.split("-").map(Number); return new Date(j, m - 1, d); }
const hoofdletter = (s) => s.replace(/^./, (c) => c.toUpperCase());
/* Korte datum ("16 dec" of "Dec 16"); het jaartal alleen als het niet dit jaar is. */
function datumKort(d, metJaar = d.getFullYear() !== new Date().getFullYear()) {
  const v = { dag: d.getDate(), maand: namen().maanden[d.getMonth()], jaar: d.getFullYear() };
  return metJaar ? _("{dag} {maand} {jaar}", v) : _("{dag} {maand}", v);
}
function deadlineTekst(iso) {
  const v = isoDag();
  if (iso === v) return _("Vandaag");
  if (iso === plusDagen(v, 1)) return _("Morgen");
  if (iso === plusDagen(v, -1)) return _("Gisteren");
  const d = datumUitIso(iso);
  if (iso > v && iso <= plusDagen(v, 6)) return hoofdletter(namen().dagen[d.getDay()]);
  return datumKort(d);
}
function deadlineKlasse(t) {
  if (!t.deadline || t.status === "klaar") return "";
  const v = isoDag();
  return t.deadline < v ? "te-laat" : t.deadline === v ? "vandaag" : t.deadline === plusDagen(v, 1) ? "morgen" : "";
}
const deadlineHtml = (t) => (t.deadline ? `<span class="deadline ${deadlineKlasse(t)}">${deadlineTekst(t.deadline)}</span>` : "");
const twee = (n) => String(n).padStart(2, "0");
const klok = (d) => `${twee(d.getHours())}:${twee(d.getMinutes())}`;
function tijdstip(iso) {
  const d = new Date(iso);
  return _("{dd}-{mm}-{jaar} {tijd}", { dd: twee(d.getDate()), mm: twee(d.getMonth() + 1), jaar: d.getFullYear(), tijd: klok(d), datum: datumKort(d, true) });
}
function relatief(iso) {
  const d = new Date(iso), min = (Date.now() - d) / 60000, uur = klok(d);
  if (min < 1) return _("zojuist");
  if (min < 60) return _("{n} min geleden", { n: Math.floor(min) });
  const dag = isoDag(d);
  if (dag === isoDag()) return _("vandaag om {uur}", { uur });
  if (dag === plusDagen(isoDag(), -1)) return _("gisteren om {uur}", { uur });
  return _("{datum} om {uur}", { datum: datumKort(d), uur });
}
function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
const linkify = (escaped) => escaped.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');

/* Verwijzing naar een taak om in Claude te plakken of naartoe te slepen: leesbaar voor mensen,
   en met het id zodat Claude hem via de DoDay-MCP precies terugvindt. */
const taakLink = (id) => `${location.origin}${location.pathname}#taak=${id}`;
function claudeVerwijzing(t) {
  const c = catVan(effCat(t)), s = sectieVan(effSectie(t));
  const meta = [];
  if (c) meta.push(_("Categorie: {naam}", { naam: c.naam + (s ? " › " + s.naam : "") }));
  if (t.deadline) meta.push(_("Deadline: {datum}", { datum: datumUitIso(t.deadline).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }) }));
  if (t.prioriteit) meta.push(_("Prioriteit: {prio}", { prio: _(PRIO[t.prioriteit]).toLowerCase() }));
  meta.push(_("Status: {status}", { status: _(STATUS[t.status]).toLowerCase() }));
  if (t.toegewezen) meta.push(_("Toegewezen aan: {wie}", { wie: wieNaam(t.toegewezen) }));
  const regels = [_('DoDay-taak "{titel}" (id: {id})', { titel: t.titel, id: t.id }), meta.join(" · ")];
  if (t.notitie.trim()) regels.push("", t.notitie.trim());
  if (t.subtaken.length) regels.push("", _("Subtaken:"), ...t.subtaken.map((x) => `- [${x.klaar ? "x" : " "}] ${x.titel}`));
  regels.push("", _('Gebruik de DoDay-MCP om deze taak op te halen of op te pakken (taak: "{id}").', { id: t.id }));
  if (/^https?:$/.test(location.protocol)) regels.push(_("Openen in DoDay: {link}", { link: taakLink(t.id) }));
  return regels.join("\n");
}
const claudeKnop = (t) => `<button class="claude-knop" data-actie="claude-kopie" data-id="${esc(t.id)}" title="${_("Verwijzing voor Claude kopiëren (c)")}" aria-label="${_("Verwijzing voor Claude kopiëren")}">${IC.claude}</button>`;

const taakVan = (id) => doc.taken.find((t) => t.id === id && !t.verwijderd);
const catVan = (id) => (id ? doc.categorieen.find((c) => c.id === id && !c.verwijderd) : null);
const sectieVan = (id) => (id ? doc.secties.find((x) => x.id === id && !x.verwijderd) : null);
const persoonVan = (id) => (id ? (doc.personen || []).find((x) => x.id === id && !x.verwijderd) : null);
const naamVan = (soort, id) => (soort === "cat" ? catVan(id) : soort === "persoon" ? persoonVan(id) : sectieVan(id));
/* Verwijzing naar een verdwenen categorie/sectie telt als "zonder" (de taak blijft dan altijd zichtbaar). */
const effCat = (t) => (catVan(t.categorieId) ? t.categorieId : null);
function effSectie(t) { const c = effCat(t); const s = sectieVan(t.sectieId); return c && s && s.categorieId === c ? s.id : null; }

const IC = {
  vink: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  pijl: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  links: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 4L6 8l4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  omlaag: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  kruis: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  dicht: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4l4 4-4 4M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  slotOpen: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  prullenbak: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  puntjes: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3" fill="currentColor"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><circle cx="12.5" cy="8" r="1.3" fill="currentColor"/></svg>',
  lijst: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4h8M5.5 8h8M5.5 12h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="2.6" cy="4" r="1" fill="currentColor"/><circle cx="2.6" cy="8" r="1" fill="currentColor"/><circle cx="2.6" cy="12" r="1" fill="currentColor"/></svg>',
  bord: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.8" y="2.5" width="3.6" height="11" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="6.2" y="2.5" width="3.6" height="7.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="10.6" y="2.5" width="3.6" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  kalender: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  huis: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 7.2L8 2.8l5.5 4.4V13a.7.7 0 01-.7.7H9.6V10H6.4v3.7H3.2a.7.7 0 01-.7-.7z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  rondje: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 8.2l1.8 1.8 3.3-3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  zoek: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.3 10.3l3.2 3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  menu: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  notitie: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3.5h10M3 6.5h10M3 9.5h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  subtaak: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v6.5a2 2 0 002 2h3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="11.5" cy="11" r="2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  reactie: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3.5h10a1 1 0 011 1v6a1 1 0 01-1 1H7l-3 2.5V11.5H3a1 1 0 01-1-1v-6a1 1 0 011-1z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  greep: '<svg viewBox="0 0 16 16" aria-hidden="true"><g fill="currentColor"><circle cx="6" cy="4" r="1.1"/><circle cx="10" cy="4" r="1.1"/><circle cx="6" cy="8" r="1.1"/><circle cx="10" cy="8" r="1.1"/><circle cx="6" cy="12" r="1.1"/><circle cx="10" cy="12" r="1.1"/></g></svg>',
  claude: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.3 4.1 4.3.1-3.5 2.5 1.3 4.1L8 10.1l-3.4 2.5 1.3-4.1L2.4 6l4.3-.1z" fill="currentColor"/></svg>',
  persoon: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="5.8" r="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 13.5c.6-2.4 2.6-3.8 5-3.8s4.4 1.4 5 3.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  filter: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11L9.3 8.6v4l-2.6 1.2V8.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  sorteer: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 2.5v11M2.5 11L5 13.5 7.5 11M11 13.5v-11M8.5 5L11 2.5 13.5 5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  groep: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="4" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="2" y="9.5" width="12" height="4" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
};

/* ================= Opslag (IndexedDB) ================= */
let dbBelofte;
function db() {
  dbBelofte ??= new Promise((ok, fout) => {
    const r = indexedDB.open("doday", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("data");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fout(r.error);
  });
  return dbBelofte;
}
async function idbGet(sleutel) {
  const d = await db();
  return new Promise((ok, fout) => { const r = d.transaction("data").objectStore("data").get(sleutel); r.onsuccess = () => ok(r.result); r.onerror = () => fout(r.error); });
}
async function idbPut(sleutel, waarde) {
  const d = await db();
  return new Promise((ok, fout) => { const tx = d.transaction("data", "readwrite"); tx.objectStore("data").put(waarde, sleutel); tx.oncomplete = () => ok(); tx.onerror = () => fout(tx.error); });
}
async function idbWeg(sleutel) {
  const d = await db();
  return new Promise((ok, fout) => { const tx = d.transaction("data", "readwrite"); tx.objectStore("data").delete(sleutel); tx.oncomplete = () => ok(); tx.onerror = () => fout(tx.error); });
}
const kanaal = "BroadcastChannel" in window ? new BroadcastChannel("doday") : null;

/* Versleuteling (zie kluis.js). Of het document versleuteld is, volgt uit wat er opgeslagen staat; de
   sleutel van dit apparaat staat onder "apparaatsleutel" (niet exporteerbaar). */
const opslag = { sleutel: null, kluis: null, vergrendeld: false };
const versleutelingAan = () => !!opslag.kluis;
class Vergrendeld extends Error {}

/* Eén schrijver tegelijk, over alle tabbladen heen (ontsleutelen kan niet binnen één IndexedDB-transactie). */
const metSlot = (fn) => (navigator.locks ? navigator.locks.request("doday-opslag", fn) : fn());

async function ontsleutelRecord(r) {
  opslag.kluis = r.kluis;
  for (const vers of [false, true]) {
    if (vers || !opslag.sleutel) opslag.sleutel = (await idbGet("apparaatsleutel").catch(() => null)) || null;
    if (!opslag.sleutel) throw new Vergrendeld();
    try { return await ontsleutel(opslag.sleutel, r); } catch (e) { if (!(e instanceof FoutWachtwoord)) throw e; }
  }
  throw new Vergrendeld();
}

/* Het opgeslagen document, ontsleuteld als dat nodig is (null als er niets staat). */
async function leesOpgeslagen() {
  const r = await idbGet("document");
  if (!r) { opslag.kluis = null; return null; }
  if (isVersleuteld(r)) return ontsleutelRecord(r);
  opslag.kluis = null;
  return r;
}

/* Lezen, samenvoegen en schrijven onder één slot: zo overschrijven twee tabbladen elkaars werk nooit. */
async function bewaar() {
  if (opslag.vergrendeld) return;
  try {
    const opgeslagen = await metSlot(async () => {
      const r = await idbGet("document");
      const bestaand = !r ? null : isVersleuteld(r) ? await ontsleutelRecord(r) : r;
      let resultaat = doc;
      try { if (bestaand) resultaat = samenvoegen(normaliseer(bestaand), doc); } catch { resultaat = doc; }
      await idbPut("document", r && isVersleuteld(r) ? await versleutel(opslag.sleutel, r.kluis, resultaat) : resultaat);
      if (!r || !isVersleuteld(r)) opslag.kluis = null;
      return resultaat;
    });
    kanaal?.postMessage("gewijzigd");
    const samen = samenvoegen(doc, opgeslagen);
    if (!gelijk(samen, doc)) { doc = samen; koppeling.gewijzigd = true; renderVanBuiten(); }
  } catch (e) {
    if (e instanceof Vergrendeld) { location.reload(); return; } // elders vergrendeld of opnieuw versleuteld
    toast(_("Opslaan mislukt: {fout}", { fout: e.message }));
  }
}

/* ---------- Versleuteling: ontgrendelen, aan/uit, wachtwoord wijzigen ---------- */
const wwVeld = (id, label, auto = "current-password") =>
  `<label class="veld-label" for="${id}">${label}</label><input class="tekstveld breed-veld" type="password" id="${id}" autocomplete="${auto}">`;
const leesVeld = (id) => $("#dialoog").querySelector("#" + id)?.value || "";
const focusEerste = (d) => setTimeout(() => d.querySelector("input")?.focus(), 30);

/* Bij het openen, als de sleutel van dit apparaat ontbreekt (vergrendeld, of gegevens van een ander apparaat). */
async function ontgrendel(record) {
  opslag.vergrendeld = true;
  let fout = "";
  for (;;) {
    const keuze = await dialoog({
      titel: _("DoDay is vergrendeld"),
      tekst: `<p>${_("Je taken zijn versleuteld. Vul je wachtwoord in; deze browser onthoudt het daarna.")}</p>
        ${wwVeld("dlgWw", _("Wachtwoord"))}${fout ? `<p class="fout-tekst">${esc(fout)}</p>` : ""}`,
      knoppen: [{ label: _("Wachtwoord vergeten?"), waarde: "vergeten" }, { label: _("Ontgrendelen"), waarde: "ok", soort: "primair" }],
      opMount: focusEerste,
    });
    if (keuze === "vergeten") {
      const wis = await dialoog({
        titel: _("Wachtwoord vergeten"),
        tekst: `<p>${_("Zonder wachtwoord zijn de versleutelde taken niet terug te halen; ook niet door de maker van DoDay.")}</p>
          <p>${_("Je kunt opnieuw beginnen: de taken in deze browser worden dan gewist. Daarna kun je een back-up terugzetten. Is Claude gekoppeld, dan komen de taken uit de koppeling vanzelf terug.")}</p>`,
        knoppen: [{ label: _("Terug"), waarde: null }, { label: _("Opnieuw beginnen"), waarde: "wis", soort: "gevaar" }],
      });
      if (wis === "wis") {
        await idbWeg("document"); await idbWeg("apparaatsleutel");
        opslag.kluis = null; opslag.sleutel = null; opslag.vergrendeld = false;
        return null;
      }
      fout = ""; continue;
    }
    if (keuze !== "ok") { fout = ""; continue; }
    try {
      const sleutel = await openKluis(record.kluis, leesVeld("dlgWw"));
      const apparaat = await nietExporteerbaar(sleutel);
      const inhoud = await ontsleutel(apparaat, record);
      await idbPut("apparaatsleutel", apparaat);
      Object.assign(opslag, { sleutel: apparaat, kluis: record.kluis, vergrendeld: false });
      return inhoud;
    } catch (e) {
      fout = e instanceof FoutWachtwoord ? _("Onjuist wachtwoord.") : e.message;
    }
  }
}

async function toonVersleuteling() {
  if (!versleutelingAan()) {
    const keuze = await dialoog({
      titel: _("Geavanceerde beveiliging"),
      breed: true,
      tekst: `<p>${_("Versleutel je taken in deze browser en je back-ups met een wachtwoord (AES-256).")}</p>
        <ul class="zacht">
          <li>${_("Je typt het wachtwoord één keer: deze browser onthoudt het. Je hebt het weer nodig op een andere computer, bij het terugzetten van een back-up en na <i>Nu vergrendelen</i>.")}</li>
          <li>${_("<b>Vergeet het niet.</b> Zonder wachtwoord zijn versleutelde taken en back-ups niet terug te halen.")}</li>
          <li>${_("De kopie voor Claude (<code>~/.doday</code>) en een eigen achtergrondfoto worden niet versleuteld.")}</li>
        </ul>
        ${wwVeld("dlgWw1", _("Wachtwoord (minstens 8 tekens)"), "new-password")}${wwVeld("dlgWw2", _("Herhaal wachtwoord"), "new-password")}`,
      knoppen: [{ label: _("Annuleren"), waarde: null }, { label: _("Versleuteling aanzetten"), waarde: "aan", soort: "primair" }],
      opMount: focusEerste,
    });
    if (keuze !== "aan") return;
    const w1 = leesVeld("dlgWw1"), w2 = leesVeld("dlgWw2");
    if (w1 !== w2) { toast(_("De wachtwoorden zijn niet gelijk.")); return; }
    try {
      const { kluis, sleutel } = await maakKluis(w1);
      const apparaat = await nietExporteerbaar(sleutel);
      await metSlot(async () => {
        const huidig = await leesOpgeslagen();
        const inhoud = huidig ? samenvoegen(normaliseer(huidig), doc) : doc;
        await idbPut("apparaatsleutel", apparaat);
        await idbPut("document", await versleutel(apparaat, kluis, inhoud));
        Object.assign(opslag, { sleutel: apparaat, kluis });
      });
      kanaal?.postMessage("gewijzigd");
      ls.set(LS.backup, null); // oude (onversleutelde) back-ups tellen niet meer als actueel
      renderIndicatoren();
      toast(_("Versleuteling staat aan. Maak een nieuwe back-up: die is nu ook versleuteld."), { label: _("Back-up downloaden"), doe: () => maakBackup() });
    } catch (e) { toast(e.message.startsWith("Het wachtwoord") ? _("Het wachtwoord moet minstens 8 tekens hebben.") : e.message); }
    return;
  }
  const keuze = await dialoog({
    titel: _("Geavanceerde beveiliging"),
    tekst: `<p><span class="ok-tekst">${_("Versleuteling staat aan.")}</span> ${_("Je taken in deze browser en je back-ups zijn versleuteld. Deze browser onthoudt de sleutel.")}</p>
      <p class="zacht">${_("<i>Nu vergrendelen</i> laat deze browser de sleutel vergeten; bij het openen vraagt DoDay dan je wachtwoord.")}</p>`,
    knoppen: [{ label: _("Uitzetten"), waarde: "uit", soort: "gevaar" }, { label: _("Wachtwoord wijzigen"), waarde: "wijzig" },
      { label: _("Nu vergrendelen"), waarde: "slot" }, { label: _("Sluiten"), waarde: null, soort: "primair" }],
  });
  if (keuze === "slot") {
    await idbWeg("apparaatsleutel");
    kanaal?.postMessage("vergrendeld");
    location.reload();
  } else if (keuze === "wijzig") {
    const ok = await dialoog({
      titel: _("Wachtwoord wijzigen"),
      tekst: `${wwVeld("dlgOud", _("Huidig wachtwoord"))}${wwVeld("dlgWw1", _("Nieuw wachtwoord (minstens 8 tekens)"), "new-password")}${wwVeld("dlgWw2", _("Herhaal nieuw wachtwoord"), "new-password")}
        <p class="zacht">${_("Oude back-ups blijven met het oude wachtwoord te openen.")}</p>`,
      knoppen: [{ label: _("Annuleren"), waarde: null }, { label: _("Wijzigen"), waarde: "ok", soort: "primair" }],
      opMount: focusEerste,
    });
    if (ok !== "ok") return;
    const oud = leesVeld("dlgOud"), w1 = leesVeld("dlgWw1"), w2 = leesVeld("dlgWw2");
    if (w1 !== w2) { toast(_("De wachtwoorden zijn niet gelijk.")); return; }
    try {
      const sleutel = await openKluis(opslag.kluis, oud);
      const { kluis } = await maakKluis(w1, sleutel);
      await metSlot(async () => {
        const inhoud = await leesOpgeslagen();
        await idbPut("document", await versleutel(opslag.sleutel, kluis, inhoud || doc));
        opslag.kluis = kluis;
      });
      kanaal?.postMessage("gewijzigd");
      toast(_("Wachtwoord gewijzigd."));
    } catch (e) { toast(e instanceof FoutWachtwoord ? _("Onjuist wachtwoord.") : e.message.startsWith("Het wachtwoord") ? _("Het wachtwoord moet minstens 8 tekens hebben.") : e.message); }
  } else if (keuze === "uit") {
    const ok = await dialoog({
      titel: _("Versleuteling uitzetten?"),
      tekst: `<p>${_("Je taken worden weer onversleuteld in deze browser bewaard, en nieuwe back-ups zijn weer leesbaar.")}</p>${wwVeld("dlgWw", _("Wachtwoord"))}`,
      knoppen: [{ label: _("Annuleren"), waarde: null }, { label: _("Uitzetten"), waarde: "ok", soort: "gevaar" }],
      opMount: focusEerste,
    });
    if (ok !== "ok") return;
    try {
      await openKluis(opslag.kluis, leesVeld("dlgWw"));
      await metSlot(async () => {
        const inhoud = await leesOpgeslagen();
        await idbPut("document", inhoud ? samenvoegen(normaliseer(inhoud), doc) : doc);
        await idbWeg("apparaatsleutel");
        Object.assign(opslag, { sleutel: null, kluis: null });
      });
      kanaal?.postMessage("gewijzigd");
      ls.set(LS.backup, null);
      renderIndicatoren();
      toast(_("Versleuteling staat uit."));
    } catch (e) { toast(e instanceof FoutWachtwoord ? _("Onjuist wachtwoord.") : e.message); }
  }
}

/* Elke wijziging loopt hierlangs: aanpassen, normaliseren, bewaren, synchroniseren, tekenen. */
function wijzig(fn, renderOpties) {
  const resultaat = fn();
  doc = normaliseer(doc);
  bewaar();
  koppeling.gewijzigd = true;
  planSync(400);
  render(renderOpties);
  return resultaat;
}
function wijzigTaak(id, velden, renderOpties) {
  wijzig(() => { const t = taakVan(id); if (t) werkTaakBij(t, velden); }, renderOpties);
}

/* ================= Koppeling met Claude (brug op 127.0.0.1) ================= */
const koppelingAan = () => ls.get(LS.koppeling, true);
const poort = () => Number(ls.get(LS.poort, STANDAARD_POORT)) || STANDAARD_POORT;
const brugUrl = (pad) => `http://127.0.0.1:${poort()}${pad}`;
/* De brug geeft de takenlijst alleen met de koppelcode uit ~/.doday/koppelcode (vraag Claude om de link). */
const geldigeKoppelcode = (c) => /^[A-Za-z0-9_-]{20,64}$/.test(c || "");
const koppelHeaders = (extra = {}) => ({ ...extra, "X-DoDay-Code": ls.get(LS.koppelcode, "") || "" });

function planSync(ms) {
  clearTimeout(koppeling.timer);
  koppeling.timer = setTimeout(synchroniseer, ms);
}

async function synchroniseer() {
  clearTimeout(koppeling.timer);
  if (!koppelingAan()) { zetKoppeling("uit"); return; }
  if (koppeling.bezig) { koppeling.nogmaals = true; return; }
  koppeling.bezig = true;
  let verstuurdeWijziging = false;
  try {
    const st = await (await fetch(brugUrl("/api/status"), { cache: "no-store", targetAddressSpace: "loopback", headers: koppelHeaders(), signal: AbortSignal.timeout(2500) })).json();
    if (st.app !== "doday") throw new Error("Onbekende dienst op deze poort");
    if (st.code !== "ok") { zetKoppeling("code"); return; }
    koppeling.map = st.map;
    if (st.stempel !== koppeling.stempel || koppeling.gewijzigd) {
      verstuurdeWijziging = koppeling.gewijzigd;
      koppeling.gewijzigd = false;
      const r = await fetch(brugUrl("/api/sync"), {
        method: "POST", cache: "no-store", targetAddressSpace: "loopback", headers: koppelHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(doc), signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) throw new Error(`Brug antwoordde ${r.status}`);
      const antwoord = await r.json();
      const binnen = normaliseer(antwoord.document);
      const samen = samenvoegen(doc, binnen); // doc kan intussen lokaal gewijzigd zijn
      koppeling.stempel = antwoord.stempel;
      if (!gelijk(samen, binnen)) koppeling.gewijzigd = true;
      if (!gelijk(samen, doc)) {
        doc = samen;
        renderVanBuiten();
        await bewaar();
      }
    }
    zetKoppeling("verbonden");
  } catch {
    if (verstuurdeWijziging) koppeling.gewijzigd = true;
    zetKoppeling("offline");
  } finally {
    koppeling.bezig = false;
    if (koppeling.nogmaals) { koppeling.nogmaals = false; planSync(50); }
    else if (koppelingAan()) planSync(document.hidden ? 30000 : koppeling.status === "verbonden" ? 3000 : koppeling.status === "code" ? 5000 : 15000);
  }
}

function zetKoppeling(status) {
  if (koppeling.status === status) return;
  koppeling.status = status;
  renderIndicatoren();
  if (ui.weergave === "start") render({ paneel: false });
}

/* Wijzigingen van buitenaf (Claude of een ander tabblad): tekenen zonder werk in uitvoering te verstoren. */
function renderVanBuiten() {
  if (ui.open && !taakVan(ui.open)) ui.open = null;
  render({ paneel: false, vanBuiten: true });
}

/* ================= Back-ups ================= */
function backupActueel() {
  const b = ls.get(LS.backup, null);
  return !!b && b.hash === hash(JSON.stringify(doc));
}

async function maakBackup() {
  const meta = { app: "DoDay", appVersie: APP_VERSIE, gemaakt: new Date().toISOString() };
  const inhoud = versleutelingAan() && opslag.sleutel
    ? { ...meta, ...(await versleutel(opslag.sleutel, opslag.kluis, doc)) }
    : { ...doc, ...meta };
  const blob = new Blob([JSON.stringify(inhoud, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `doday-backup-${isoDag()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  ls.set(LS.backup, { hash: hash(JSON.stringify(doc)), datum: new Date().toISOString() });
  renderIndicatoren();
  toast(versleutelingAan() ? _("Versleutelde back-up gedownload. Je hebt je wachtwoord nodig om hem terug te zetten.") : _("Back-up gedownload. Bewaar het bestand op een veilige plek."));
}

/* Een versleutelde back-up: eerst met de sleutel van dit apparaat (zelfde gegevenssleutel), anders het wachtwoord. */
async function ontsleutelBackup(envelop) {
  if (opslag.sleutel) { try { return await ontsleutel(opslag.sleutel, envelop); } catch {} }
  let fout = "";
  for (;;) {
    const keuze = await dialoog({
      titel: _("Versleutelde back-up"),
      tekst: `<p>${_("Vul het wachtwoord in dat gold toen deze back-up gemaakt werd.")}</p>${wwVeld("dlgWw", _("Wachtwoord"))}${fout ? `<p class="fout-tekst">${esc(fout)}</p>` : ""}`,
      knoppen: [{ label: _("Annuleren"), waarde: null }, { label: _("Openen"), waarde: "ok", soort: "primair" }],
      opMount: focusEerste,
    });
    if (keuze !== "ok") return null;
    try { return await ontsleutel(await openKluis(envelop.kluis, leesVeld("dlgWw")), envelop); }
    catch (e) { fout = e instanceof FoutWachtwoord ? _("Onjuist wachtwoord.") : e.message; }
  }
}

async function zetBackupTerug(bestand) {
  let backup;
  try {
    let inhoud = JSON.parse(await bestand.text());
    if (isVersleuteld(inhoud)) {
      inhoud = await ontsleutelBackup(inhoud);
      if (!inhoud) return;
    }
    backup = normaliseer(inhoud);
  }
  catch (e) { toast(_("Dit bestand is geen DoDay-back-up ({fout}).", { fout: e.message })); return; }
  const aantal = actieveTaken(backup).length, cats = actieveCategorieen(backup).length;
  const keuze = await dialoog({
    titel: _("Back-up terugzetten?"),
    tekst: `<p>${_("In <b>{bestand}</b> staan {taken} en {cats}.", { bestand: esc(bestand.name), taken: _n(aantal, "{n} taak", "{n} taken"), cats: _n(cats, "{n} categorie", "{n} categorieën") })}</p>
      <p>${_("Je huidige takenlijst wordt hierdoor <b>vervangen</b>: taken die niet in de back-up staan, verdwijnen. Maak eventueel eerst een back-up van de huidige stand.")}</p>`,
    knoppen: [{ label: _("Annuleren"), waarde: null }, { label: _("Terugzetten"), waarde: "ja", soort: "gevaar" }],
  });
  if (keuze !== "ja") return;
  ui.open = null;
  wijzig(() => { doc = zetTerug(doc, backup); });
  ls.set(LS.backup, { hash: hash(JSON.stringify(doc)), datum: new Date().toISOString() });
  renderIndicatoren();
  toast(_("Back-up teruggezet."));
}

/* ================= Groepen per weergave ================= */
function weergaveGeldig() {
  if (ui.weergave.startsWith("cat:") && !catVan(ui.weergave.slice(4))) ui.weergave = "mijn";
  if (ui.weergave.startsWith("persoon:") && !persoonVan(ui.weergave.slice(8))) ui.weergave = "mijn";
  if (!["start", "mijn", "claude", "geen"].includes(ui.weergave) && !ui.weergave.startsWith("cat:") && !ui.weergave.startsWith("persoon:")) ui.weergave = "start";
}
const isPersoonWeergave = () => ui.weergave.startsWith("persoon:");
const huidigePersoon = () => (isPersoonWeergave() ? persoonVan(ui.weergave.slice(8)) : null);
const isCatWeergave = () => ui.weergave.startsWith("cat:");
const huidigeCatId = () => (isCatWeergave() ? ui.weergave.slice(4) : null);
const layoutVoorWeergave = () => (ui.weergave === "start" || ui.zoek.trim() ? "lijst" : ui.layout);

const isAfgerond = (t) => t.status === "klaar" && !ui.netAfgerond.has(t.id);
function zichtbaar(t) {
  if (ui.filter === "open") return !isAfgerond(t);
  if (ui.filter === "klaar") return t.status === "klaar";
  return true;
}
const prioRang = (t) => ({ hoog: 0, normaal: 1, laag: 2 }[t.prioriteit] ?? 3);
function sorteer(lijst) {
  const basis = (a, b) => isAfgerond(a) - isAfgerond(b);
  const verder = {
    handmatig: (a, b) => a.volgorde - b.volgorde || a.aangemaakt.localeCompare(b.aangemaakt),
    deadline: (a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999") || a.volgorde - b.volgorde,
    prioriteit: (a, b) => prioRang(a) - prioRang(b) || a.volgorde - b.volgorde,
    naam: (a, b) => a.titel.localeCompare(b.titel, "nl", { sensitivity: "base" }),
    nieuwste: (a, b) => b.aangemaakt.localeCompare(a.aangemaakt) || (a.id < b.id ? -1 : 1),
    oudste: (a, b) => a.aangemaakt.localeCompare(b.aangemaakt) || (a.id < b.id ? -1 : 1),
  }[ui.sorteer] || ((a, b) => a.volgorde - b.volgorde);
  return lijst.sort((a, b) => basis(a, b) || verder(a, b));
}

function scopeTaken() {
  const taken = actieveTaken(doc);
  if (ui.weergave === "claude") return taken.filter((t) => t.toegewezen === CLAUDE);
  if (ui.weergave === "geen") return taken.filter((t) => !effCat(t));
  if (isCatWeergave()) return taken.filter((t) => effCat(t) === huidigeCatId());
  if (isPersoonWeergave()) return taken.filter((t) => t.toegewezen === huidigePersoon()?.naam);
  return taken;
}
function scopeNieuw() {
  if (ui.weergave === "claude") return { toegewezen: CLAUDE };
  if (ui.weergave === "geen") return { categorieId: null };
  if (isCatWeergave()) return { categorieId: huidigeCatId() };
  if (isPersoonWeergave()) return { toegewezen: huidigePersoon()?.naam || null };
  return {};
}

/* Een groep is een sectie in de lijst, een kolom op het bord en een dag in de kalender.
   nieuw: velden voor een taak die hier wordt toegevoegd of naartoe gesleept (null = niet toegestaan).
   sorteerbaar: slepen binnen de groep verandert de volgorde. */
function berekenGroepen() {
  const z = ui.zoek.trim().toLowerCase();
  if (z) {
    const gevonden = actieveTaken(doc).filter((t) => t.titel.toLowerCase().includes(z) || t.notitie.toLowerCase().includes(z)
      || t.subtaken.some((s) => s.titel.toLowerCase().includes(z)) || actieveReacties(t).some((r) => r.tekst.toLowerCase().includes(z)));
    return [{ sleutel: "zoek", titel: _("Resultaten voor “{zoek}”", { zoek: ui.zoek.trim() }), taken: sorteer(gevonden), nieuw: null, sorteerbaar: false }];
  }
  if (ui.weergave === "start") return [{ sleutel: "start", titel: "", taken: [], nieuw: {}, sorteerbaar: false }];
  if (ui.layout === "kalender") return kalenderGroepen();
  const handmatig = ui.sorteer === "handmatig";
  const scope = scopeTaken();

  if (isCatWeergave()) {
    const catId = huidigeCatId();
    const secties = actieveSecties(doc, catId);
    const zonderAlle = scope.filter((t) => !effSectie(t));
    const groepen = [];
    if (zonderAlle.length || !secties.length) {
      groepen.push({ sleutel: `sx:${catId}:`, titel: secties.length ? _("Zonder sectie") : _("Taken"), taken: sorteer(zonderAlle.filter(zichtbaar)), nieuw: { categorieId: catId, sectieId: null }, sorteerbaar: handmatig });
    }
    for (const s of secties) {
      groepen.push({ sleutel: `sx:${catId}:${s.id}`, titel: s.naam, sectie: s, taken: sorteer(scope.filter((t) => effSectie(t) === s.id && zichtbaar(t))), nieuw: { categorieId: catId, sectieId: s.id }, sorteerbaar: handmatig });
    }
    return groepen;
  }

  if (ui.weergave === "claude") {
    const status = (t) => ui.netAfgerond.get(t.id) || t.status;
    const groepen = [
      { sleutel: "cl:bezig", titel: _("Bezig"), kleur: "var(--blauw)", taken: sorteer(scope.filter((t) => status(t) === "bezig")), nieuw: { toegewezen: CLAUDE, status: "bezig" }, sorteerbaar: handmatig },
      { sleutel: "cl:open", titel: _("Te doen"), taken: sorteer(scope.filter((t) => status(t) === "open")), nieuw: { toegewezen: CLAUDE, status: "open" }, sorteerbaar: handmatig },
      { sleutel: "cl:wacht", titel: _("Wacht op input"), kleur: "var(--paars)", taken: sorteer(scope.filter((t) => status(t) === "wacht")), nieuw: { toegewezen: CLAUDE, status: "wacht" }, sorteerbaar: handmatig, verbergLeeg: true },
    ];
    if (ui.filter !== "open") groepen.push({ sleutel: "cl:klaar", titel: _("Afgerond"), kleur: "var(--groen)", taken: scope.filter((t) => status(t) === "klaar").sort((a, b) => (b.afgerond || "").localeCompare(a.afgerond || "")), nieuw: { toegewezen: CLAUDE, status: "klaar" }, sorteerbaar: false });
    if (ui.filter === "klaar") return groepen.filter((g) => g.sleutel === "cl:klaar");
    return groepen;
  }

  if (ui.weergave === "geen") {
    return [{ sleutel: "geen", titel: _("Taken"), taken: sorteer(scope.filter(zichtbaar)), nieuw: { categorieId: null }, sorteerbaar: handmatig }];
  }

  // Mijn taken en de taken van een persoon
  const metPersoon = (groepen) => (isPersoonWeergave()
    ? groepen.map((g) => ({ ...g, nieuw: g.nieuw ? { ...g.nieuw, ...scopeNieuw() } : null }))
    : groepen);
  if (ui.groep === "deadline") return metPersoon(deadlineGroepen(scope, handmatig));
  return metPersoon(categorieGroepen(scope, handmatig));
}

function deadlineGroepen(scope, handmatig) {
  const v = isoDag(), week = plusDagen(v, 7);
  const zicht = scope.filter(zichtbaar);
  const opDatum = (lijst) => lijst.sort((a, b) => isAfgerond(a) - isAfgerond(b) || a.deadline.localeCompare(b.deadline) || a.volgorde - b.volgorde);
  return [
    { sleutel: "dl:laat", titel: _("Te laat"), kleur: "var(--rood)", taken: opDatum(zicht.filter((t) => t.deadline && t.deadline < v)), nieuw: null, sorteerbaar: false, verbergLeeg: true },
    { sleutel: "dl:vandaag", titel: _("Vandaag"), taken: opDatum(zicht.filter((t) => t.deadline === v)), nieuw: { deadline: v }, sorteerbaar: false },
    { sleutel: "dl:week", titel: _("Komende 7 dagen"), taken: opDatum(zicht.filter((t) => t.deadline > v && t.deadline <= week)), nieuw: { deadline: plusDagen(v, 1) }, sorteerbaar: false },
    { sleutel: "dl:later", titel: _("Later"), taken: opDatum(zicht.filter((t) => t.deadline > week)), nieuw: null, sorteerbaar: false, verbergLeeg: true },
    { sleutel: "dl:geen", titel: _("Zonder deadline"), taken: sorteer(zicht.filter((t) => !t.deadline)), nieuw: { deadline: null }, sorteerbaar: handmatig },
  ].filter((g) => !g.verbergLeeg || g.taken.length);
}

function categorieGroepen(scope, handmatig) {
  const groepen = [];
  const cats = actieveCategorieen(doc);
  const zonder = scope.filter((t) => !effCat(t));
  if (zonder.length || !cats.length) groepen.push({ sleutel: "c:", titel: _("Zonder categorie"), taken: sorteer(zonder.filter(zichtbaar)), nieuw: { categorieId: null }, sorteerbaar: handmatig });
  for (const c of cats) {
    groepen.push({ sleutel: `c:${c.id}`, titel: c.naam, kleur: veiligeKleur(c.kleur), cat: c, taken: sorteer(scope.filter((t) => effCat(t) === c.id && zichtbaar(t))), nieuw: { categorieId: c.id }, sorteerbaar: handmatig });
  }
  return groepen;
}

function kalenderDagen(maand) {
  const [j, m] = maand.split("-").map(Number);
  const eerste = new Date(j, m - 1, 1);
  const start = new Date(j, m - 1, 1 - ((eerste.getDay() + 6) % 7)); // maandag ervoor
  const laatste = new Date(j, m, 0);
  const eind = new Date(j, m - 1, laatste.getDate() + (6 - ((laatste.getDay() + 6) % 7)));
  const dagen = [];
  for (let d = new Date(start); d <= eind; d.setDate(d.getDate() + 1)) dagen.push(isoDag(d));
  return dagen;
}

function kalenderGroepen() {
  const scope = scopeTaken().filter((t) => t.deadline && zichtbaar(t));
  const nieuw = scopeNieuw();
  return kalenderDagen(ui.kalMaand).map((dag) => ({
    sleutel: `dag:${dag}`, titel: dag, dag,
    taken: sorteer(scope.filter((t) => t.deadline === dag)),
    nieuw: { ...nieuw, deadline: dag }, sorteerbaar: false,
  }));
}

/* ================= Tekenen ================= */
function render({ paneel = true, vanBuiten = false } = {}) {
  // Tijdens een muisklik niet opnieuw tekenen: anders verdwijnt het element onder de muis en valt de klik weg.
  if (ui.muisOmlaag) {
    const w = ui.renderWacht || {};
    ui.renderWacht = { paneel: paneel || !!w.paneel, vanBuiten: vanBuiten || !!w.vanBuiten };
    return;
  }
  weergaveGeldig();
  const actief = document.activeElement;
  const fk = actief?.dataset?.fk;
  let selectie = null;
  try { if (fk && typeof actief.selectionStart === "number") selectie = [actief.selectionStart, actief.selectionEnd]; } catch {}

  document.body.classList.toggle("paneel-open", !!ui.open);
  document.body.classList.toggle("zijbalk-open", ui.zijbalkOpen);
  document.body.classList.toggle("zijbalk-dicht", ui.zijbalkDicht);
  renderIndicatoren();
  renderZijbalk();
  renderHoofd();
  if (paneel || vanBuiten) renderPaneel(vanBuiten && !paneel);
  renderPop();

  if (fk) {
    const el = document.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (el && el !== document.activeElement) {
      el.focus({ preventScroll: true });
      if (selectie) try { el.setSelectionRange(...selectie); } catch {}
    }
  }
  for (const ta of document.querySelectorAll("textarea[data-auto]")) pasHoogteAan(ta);
}
function pasHoogteAan(ta) { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; }

function renderTopbar() {
  $("#topbar").innerHTML = `
    <button class="topknop" data-actie="zijbalk" aria-label="${_("Zijbalk tonen of verbergen")}">${IC.menu}</button>
    <div class="brand" data-actie="weergave" data-weergave="start" title="${_("Start")}">
      <img class="brand-mark" src="icons/icon.svg" alt=""><div class="brand-title">Do<span>Day</span></div>
    </div>
    <button class="nieuw-knop" data-pop="nieuw">${IC.plus}<span>${_("Nieuw")}</span></button>
    <label class="zoekveld">${IC.zoek}<input type="search" id="zoek" data-fk="zoek" placeholder="${_("Zoeken")}" autocomplete="off" aria-label="${_("Zoeken in taken")}"><kbd>/</kbd></label>
    <div class="topbar-acties" id="indicatoren"></div>`;
}

/* Delen die alleen bij het opstarten en bij het wisselen van taal getekend worden. */
function renderSkelet() {
  document.documentElement.lang = taal;
  $("#zijbalk").setAttribute("aria-label", _("Weergaven en categorieën"));
  $("#paneel").setAttribute("aria-label", _("Taakdetails"));
  renderTopbar();
  $("#zoek").value = ui.zoek;
}

function renderIndicatoren() {
  const el = $("#indicatoren");
  if (!el) return;
  const st = koppeling.status;
  const koppelTekst = _({ verbonden: "Claude gekoppeld", offline: "Claude offline", uit: "Koppeling uit", onbekend: "Koppelen…", code: "Koppelcode nodig" }[st]);
  const heeftData = doc.taken.length || doc.categorieen.length;
  const actueel = backupActueel();
  const b = ls.get(LS.backup, null);
  el.innerHTML = `
    <button class="koppeling koppeling-${st}" data-actie="koppeling" title="${esc(st === "verbonden" ? _("Gesynchroniseerd met {map}", { map: koppeling.map || _("de brug") }) : _("Uitleg over de koppeling met Claude"))}">
      <span class="stip"></span><span class="verberg-smal">${koppelTekst}</span></button>
    ${versleutelingAan() ? "" : `<button class="beveiliging-indicator" data-actie="versleuteling"
        title="${esc(_("Je taken en back-ups zijn niet versleuteld. Klik om versleuteling met een wachtwoord aan te zetten."))}">
        ${IC.slotOpen}<span class="verberg-smal">${_("Geavanceerde beveiliging uit")}</span></button>`}
    ${heeftData ? `<button class="backup-indicator ${actueel ? "ok" : "let-op"}" data-actie="backup"
        title="${esc(actueel ? _("Alles staat in de back-up van {tijd}", { tijd: b ? tijdstip(b.datum) : "" }) : _("Er zijn wijzigingen die nog niet in een back-up staan. Klik om er een te downloaden."))}">
        ${_("Back-up")}<span class="verberg-smal"> ${actueel ? _("actueel") : _("maken")}</span></button>` : ""}
    <button class="top-avatar" data-pop="menu" title="${esc(mijnNaam() || _("Instellingen"))}" aria-label="${_("Instellingen")}">${avatar("ik")}</button>`;
}

const catIcoon = (c, groot = false) => `<span class="cat-icoon${groot ? " groot" : ""}" style="background:${veiligeKleur(c.kleur)}">${esc(initialen(c.naam).slice(0, 1))}</span>`;

function renderZijbalk() {
  const taken = actieveTaken(doc);
  const open = taken.filter((t) => t.status !== "klaar");
  const v = isoDag();
  const laat = open.filter((t) => t.deadline && t.deadline < v);
  const voorClaude = open.filter((t) => t.toegewezen === CLAUDE);
  const actief = (w) => (ui.weergave === w && !ui.zoek ? "actief" : "");
  const navItem = (w, icoon, label, extra = "", attr = "") => `
    <button class="nav-item ${actief(w)}" data-actie="weergave" data-weergave="${w}" ${attr}>
      <span class="nav-icoon">${icoon}</span><span class="nav-label">${label}</span>${extra}</button>`;
  const cats = actieveCategorieen(doc);
  const zonder = open.filter((t) => !effCat(t));
  const personen = actievePersonen(doc);

  $("#zijbalk").innerHTML = `
    <div class="nav">
      ${navItem("start", IC.huis, _("Start"))}
      ${navItem("mijn", IC.rondje, _("Mijn taken"), laat.length ? `<span class="telling rood" title="${_("Te laat")}">${laat.length}</span>` : open.length ? `<span class="telling">${open.length}</span>` : "")}
      ${navItem("claude", `<span class="claude-icoon">${IC.claude}</span>`, "Claude", voorClaude.length ? `<span class="telling">${voorClaude.length}</span>` : "", `data-claude-drop title="${_("Sleep een taak hierheen om hem aan Claude toe te wijzen")}"`)}
    </div>
    <div class="nav-kop"><span>${_("Categorieën")}</span>
      <button class="nav-kop-knop" data-actie="nieuwe-cat" title="${_("Nieuwe categorie")}" aria-label="${_("Nieuwe categorie")}">${IC.plus}</button></div>
    <div class="cat-lijst">
      ${cats.map((c) => {
        const n = open.filter((t) => effCat(t) === c.id).length;
        if (ui.hernoem?.soort === "cat" && ui.hernoem.id === c.id && ui.hernoem.plek === "zijbalk") {
          return `<div class="cat-item">${catIcoon(c)}<input class="cat-invoer" data-fk="hernoem" data-hernoem value="${esc(ui.hernoem.tekst)}" aria-label="${_("Nieuwe naam")}"></div>`;
        }
        return `<div class="cat-item-houder">
          <div class="cat-item ${actief("cat:" + c.id)}" role="button" tabindex="0" data-actie="weergave" data-weergave="cat:${esc(c.id)}"
            draggable="true" data-cat-sleep="${esc(c.id)}" data-cat-drop="${esc(c.id)}">
            ${catIcoon(c)}<span class="nav-label">${esc(c.naam)}</span>${n ? `<span class="telling">${n}</span>` : ""}</div>
          <button class="cat-meer" data-pop="cat-menu" data-id="${esc(c.id)}" aria-label="${_("Opties voor {naam}", { naam: esc(c.naam) })}">${IC.puntjes}</button>
        </div>`;
      }).join("")}
      ${zonder.length ? `<div class="cat-item-houder"><div class="cat-item ${actief("geen")}" role="button" tabindex="0" data-actie="weergave" data-weergave="geen" data-cat-drop="">
        <span class="cat-icoon leeg"></span><span class="nav-label">${_("Zonder categorie")}</span><span class="telling">${zonder.length}</span></div></div>` : ""}
      <button class="nav-toevoegen" data-actie="nieuwe-cat">${IC.plus} ${_("Categorie toevoegen")}</button>
    </div>
    <div class="nav-kop"><span>${_("Personen")}</span>
      <button class="nav-kop-knop" data-actie="nieuwe-persoon" title="${_("Nieuwe persoon")}" aria-label="${_("Nieuwe persoon")}">${IC.plus}</button></div>
    <div class="cat-lijst">
      ${personen.map((p) => {
        const n = open.filter((t) => t.toegewezen === p.naam).length;
        if (ui.hernoem?.soort === "persoon" && ui.hernoem.id === p.id && ui.hernoem.plek === "zijbalk") {
          return `<div class="cat-item">${avatar(p.naam)}<input class="cat-invoer" data-fk="hernoem" data-hernoem value="${esc(ui.hernoem.tekst)}" aria-label="${_("Nieuwe naam")}"></div>`;
        }
        return `<div class="cat-item-houder">
          <div class="cat-item persoon-item ${actief("persoon:" + p.id)}" role="button" tabindex="0" data-actie="weergave" data-weergave="persoon:${esc(p.id)}"
            data-persoon-drop="${esc(p.id)}" title="${_("Sleep een taak hierheen om hem bij {naam} te leggen", { naam: esc(p.naam) })}">
            ${avatar(p.naam)}<span class="nav-label">${esc(p.naam)}</span>${n ? `<span class="telling">${n}</span>` : ""}</div>
          <button class="cat-meer" data-pop="persoon-menu" data-id="${esc(p.id)}" aria-label="${_("Opties voor {naam}", { naam: esc(p.naam) })}">${IC.puntjes}</button>
        </div>`;
      }).join("")}
      <button class="nav-toevoegen" data-actie="nieuwe-persoon">${IC.plus} ${_("Persoon toevoegen")}</button>
    </div>
    <div class="zijbalk-voet">
      <p>${_("Je taken staan alleen in deze browser.")}</p>
      <button data-actie="backup">${_("Back-up downloaden")}</button>
      <div class="zijbalk-versie" title="${_("Versie van DoDay")}">${APP_VERSIE}</div>
    </div>`;
}

function renderHoofd() {
  ui.groepen = berekenGroepen();
  const kop = $("#hoofdKop"), inhoud = $("#hoofdInhoud");
  const layout = layoutVoorWeergave();
  const start = ui.weergave === "start" && !ui.zoek.trim();
  inhoud.className = `hoofd-inhoud layout-${start ? "start" : layout}`;
  inhoud.parentElement.className = `hoofd hoofd-${start ? "start" : layout}`; // voor de stijl met achtergrondfoto
  if (start) {
    kop.innerHTML = "";
    kop.hidden = true;
    inhoud.innerHTML = renderStart();
    return;
  }
  kop.hidden = false;
  kop.innerHTML = renderKop();
  if (layout === "bord") inhoud.innerHTML = renderBord();
  else if (layout === "kalender") inhoud.innerHTML = renderKalender();
  else inhoud.innerHTML = renderLijst();
}

function renderKop() {
  const zoek = ui.zoek.trim();
  let icoon, titel, menu = "";
  if (zoek) { icoon = `<span class="kop-icoon neutraal">${IC.zoek}</span>`; titel = `<h1>${_("Zoeken")}</h1>`; }
  else if (isCatWeergave()) {
    const c = catVan(huidigeCatId());
    icoon = catIcoon(c, true);
    titel = ui.hernoem?.soort === "cat" && ui.hernoem.id === c.id && ui.hernoem.plek === "kop"
      ? `<input class="kop-invoer" data-fk="hernoem" data-hernoem value="${esc(ui.hernoem.tekst)}" aria-label="${_("Naam van de categorie")}">`
      : `<h1 class="klikbaar" data-actie="hernoem-cat" data-id="${esc(c.id)}" data-plek="kop" title="${_("Klik om de naam te wijzigen")}">${esc(c.naam)}</h1>`;
    menu = `<button class="icoonknop" data-pop="cat-menu" data-id="${esc(c.id)}" aria-label="${_("Opties voor deze categorie")}">${IC.omlaag}</button>`;
  } else if (isPersoonWeergave()) {
    const p = huidigePersoon();
    icoon = avatar(p.naam, true);
    titel = ui.hernoem?.soort === "persoon" && ui.hernoem.id === p.id && ui.hernoem.plek === "kop"
      ? `<input class="kop-invoer" data-fk="hernoem" data-hernoem value="${esc(ui.hernoem.tekst)}" aria-label="${_("Naam van de persoon")}">`
      : `<h1 class="klikbaar" data-actie="hernoem-persoon" data-id="${esc(p.id)}" data-plek="kop" title="${_("Klik om de naam te wijzigen")}">${esc(p.naam)}</h1>`;
    menu = `<button class="icoonknop" data-pop="persoon-menu" data-id="${esc(p.id)}" aria-label="${_("Opties voor deze persoon")}">${IC.omlaag}</button>`;
  } else if (ui.weergave === "claude") { icoon = `<span class="kop-icoon claude">${IC.claude}</span>`; titel = `<h1>${_("Toegewezen aan Claude")}</h1>`; }
  else if (ui.weergave === "geen") { icoon = `<span class="kop-icoon neutraal">${IC.lijst}</span>`; titel = `<h1>${_("Zonder categorie")}</h1>`; }
  else { icoon = avatar("ik", true); titel = `<h1>${_("Mijn taken")}</h1>`; }

  const layout = layoutVoorWeergave();
  const tab = (w, ic, l) => `<button class="tab ${layout === w ? "aan" : ""}" data-actie="layout" data-waarde="${w}" role="tab" aria-selected="${layout === w}">${ic} ${_(l)}</button>`;
  const magToevoegen = ui.groepen.some((g) => g.nieuw && g.nieuw.status !== "klaar");
  return `
    <div class="kop-rij">${icoon}${titel}${menu}</div>
    ${zoek ? "" : `<div class="tabs" role="tablist">${tab("lijst", IC.lijst, "Lijst")}${tab("bord", IC.bord, "Bord")}${tab("kalender", IC.kalender, "Kalender")}</div>`}
    <div class="werkbalk">
      <div class="werkbalk-links">
        ${magToevoegen ? `<div class="knopgroep"><button class="knop primair" data-actie="nieuwe-taak">${IC.plus} ${_("Taak toevoegen")}</button>${isCatWeergave() && layout !== "kalender" ? `<button class="knop primair knop-pijl" data-pop="toevoegen" aria-label="${_("Meer toevoegen")}">${IC.omlaag}</button>` : ""}</div>` : ""}
      </div>
      <div class="werkbalk-rechts">
        ${zoek ? "" : `<button class="knop licht ${ui.filter !== "open" ? "actief" : ""}" data-pop="filter">${IC.filter} ${_(FILTER[ui.filter])}</button>`}
        ${layout === "kalender" || zoek ? "" : `<button class="knop licht ${ui.sorteer !== "handmatig" ? "actief" : ""}" data-pop="sorteer">${IC.sorteer} ${ui.sorteer !== "handmatig" ? _("Sorteren: {wijze}", { wijze: _(SORTEER[ui.sorteer]) }) : _("Sorteren")}</button>`}
        ${(ui.weergave === "mijn" || isPersoonWeergave()) && layout !== "kalender" && !zoek ? `<button class="knop licht" data-pop="groep">${IC.groep} ${_("Groeperen: {wijze}", { wijze: ui.groep === "deadline" ? _("Deadline") : _("Categorie") })}</button>` : ""}

      </div>
    </div>`;
}

/* ---------- Lijst ---------- */
function kolommen() {
  const k = ["naam", "toegewezen", "deadline", "prio", "status"];
  if (ui.zoek.trim() || ui.weergave === "claude" || ((ui.weergave === "mijn" || isPersoonWeergave()) && ui.groep === "deadline")) k.push("cat");
  return k;
}
const KOLOM_TITEL = { naam: "Taaknaam", toegewezen: "Toegewezen", deadline: "Deadline", prio: "Prioriteit", status: "Status", cat: "Categorie" };
const KOLOM_BREEDTE = { naam: "minmax(280px, 1fr)", toegewezen: "150px", deadline: "124px", prio: "112px", status: "112px", cat: "180px" };

function renderLijst() {
  const k = kolommen();
  const sjabloon = k.map((x) => KOLOM_BREEDTE[x]).join(" ");
  const geenTaken = !actieveTaken(doc).length && !ui.zoek.trim();
  const magSectie = isCatWeergave() && !ui.zoek.trim();
  return `<div class="lijst" style="--kolommen:${sjabloon}">
    <div class="lijst-kop">${k.map((x) => `<div class="kop-cel">${_(KOLOM_TITEL[x])}</div>`).join("")}</div>
    ${ui.groepen.map((g) => renderLijstGroep(g, k)).join("")}
    ${magSectie ? renderNieuweSectie("rij") : ""}
  </div>${geenTaken ? renderLeeg() : ""}`;
}

function sectieKopTitel(g) {
  if (g.sectie && ui.hernoem?.soort === "sectie" && ui.hernoem.id === g.sectie.id) {
    return `<input class="sectie-invoer" data-fk="hernoem" data-hernoem value="${esc(ui.hernoem.tekst)}" aria-label="${_("Naam van de sectie")}">`;
  }
  if (g.sectie) return `<h2 class="klikbaar" data-actie="hernoem-sectie" data-id="${esc(g.sectie.id)}" title="${_("Klik om de naam te wijzigen")}">${esc(g.titel)}</h2>`;
  if (g.cat) return `<h2 class="klikbaar" data-actie="weergave" data-weergave="cat:${esc(g.cat.id)}">${esc(g.titel)}</h2>`;
  return `<h2>${esc(g.titel)}</h2>`;
}

function renderLijstGroep(g, k) {
  const dicht = !!ui.ingeklapt[g.sleutel];
  const magNieuw = g.nieuw && g.nieuw.status !== "klaar";
  return `<section class="groep" data-zone="${esc(g.sleutel)}">
    <div class="groep-kop">
      <button class="inklap ${dicht ? "dicht" : ""}" data-actie="inklap" data-sleutel="${esc(g.sleutel)}" aria-label="${dicht ? _("Uitklappen") : _("Inklappen")}">${IC.omlaag}</button>
      ${g.kleur ? `<span class="groep-stip" style="background:${g.kleur}"></span>` : ""}
      ${sectieKopTitel(g)}
      <span class="groep-telling">${g.taken.length || ""}</span>
      <span class="groep-acties">
        ${magNieuw ? `<button class="icoonknop klein" data-actie="snel" data-sleutel="${esc(g.sleutel)}" title="${_("Taak toevoegen")}" aria-label="${_("Taak toevoegen")}">${IC.plus}</button>` : ""}
        ${g.sectie ? `<button class="icoonknop klein" data-pop="sectie-menu" data-id="${esc(g.sectie.id)}" aria-label="${_("Opties voor sectie")}">${IC.puntjes}</button>` : ""}
      </span>
    </div>
    ${dicht ? "" : `<div class="groep-rijen">
      ${g.taken.map((t) => renderRij(t, k)).join("")}
      ${magNieuw ? renderSnel(g, "rij") : !g.taken.length ? `<div class="groep-leeg">${_("Geen taken.")}</div>` : ""}
    </div>`}
  </section>`;
}

function statusPill(t) { return `<span class="pill status-${t.status}">${_(STATUS[t.status])}</span>`; }
function prioPill(t) { return t.prioriteit ? `<span class="pill prio-${t.prioriteit}">${_(PRIO[t.prioriteit])}</span>` : ""; }
function catPill(t) {
  const c = catVan(effCat(t));
  if (!c) return "";
  const s = sectieVan(effSectie(t));
  return `<span class="cat-pill"><span class="groep-stip" style="background:${veiligeKleur(c.kleur)}"></span><span class="cat-pill-naam">${esc(c.naam)}${s ? `<span class="zacht"> · ${esc(s.naam)}</span>` : ""}</span></span>`;
}

function vinkKnop(t, klein = false) {
  const klaar = t.status === "klaar";
  return `<button class="vink ${klaar ? "aan" : ""} ${klein ? "klein" : ""}" data-actie="vink" data-id="${esc(t.id)}" aria-label="${klaar ? _("Weer openzetten") : _("Afvinken")}" title="${klaar ? _("Weer openzetten") : _("Markeer als voltooid")}">${IC.vink}</button>`;
}

function kenmerken(t) {
  const k = [];
  if (t.subtaken.length) k.push(`<span class="kenmerk" title="${_("Subtaken")}">${t.subtaken.filter((s) => s.klaar).length}/${t.subtaken.length}${IC.subtaak}</span>`);
  const nReacties = actieveReacties(t).length;
  if (nReacties) k.push(`<span class="kenmerk" title="${_("Reacties")}">${nReacties}${IC.reactie}</span>`);
  if (t.notitie) k.push(`<span class="kenmerk" title="${_("Heeft een beschrijving")}">${IC.notitie}</span>`);
  return k.join("");
}

function renderCel(t, kolom) {
  const id = esc(t.id);
  switch (kolom) {
    case "naam":
      return `<div class="cel cel-naam"><span class="greep" aria-hidden="true">${IC.greep}</span>${vinkKnop(t)}
        <span class="rij-titel">${esc(t.titel)}</span><span class="kenmerken">${kenmerken(t)}</span>
        <span class="rij-mobiel">${deadlineHtml(t)}</span>
        ${claudeKnop(t)}<button class="details-knop" data-actie="open" data-id="${id}">${_("Details")} ${IC.pijl}</button></div>`;
    case "toegewezen":
      return `<div class="cel cel-knop" data-pop="toegewezen" data-id="${id}">${t.toegewezen ? `${avatar(t.toegewezen)}<span class="cel-tekst">${esc(wieNaam(t.toegewezen))}</span>` : `<span class="cel-leeg">${avatar(null)}</span>`}</div>`;
    case "deadline":
      return `<div class="cel cel-knop" data-pop="deadline" data-id="${id}">${t.deadline ? deadlineHtml(t) : `<span class="cel-leeg">${IC.kalender}</span>`}</div>`;
    case "prio":
      return `<div class="cel cel-knop" data-pop="prio" data-id="${id}">${prioPill(t) || `<span class="cel-leeg">—</span>`}</div>`;
    case "status":
      return `<div class="cel cel-knop" data-pop="status" data-id="${id}">${statusPill(t)}</div>`;
    case "cat":
      return `<div class="cel cel-knop" data-pop="categorie" data-id="${id}">${catPill(t) || `<span class="cel-leeg">—</span>`}</div>`;
  }
  return "";
}

function renderRij(t, k) {
  return `<div class="rij ${t.status === "klaar" ? "klaar" : ""} ${ui.open === t.id ? "geselecteerd" : ""}" data-taak="${esc(t.id)}" draggable="true" tabindex="0" data-actie="open" data-id="${esc(t.id)}">
    ${k.map((x) => renderCel(t, x)).join("")}</div>`;
}

function renderSnel(g, soort) {
  const sleutel = esc(g.sleutel);
  if (ui.snel === g.sleutel) {
    return `<div class="snel snel-${soort}"><span class="vink nep">${IC.vink}</span>
      <input data-fk="snel:${sleutel}" data-snel="${sleutel}" value="${esc(ui.snelTekst[g.sleutel] || "")}" placeholder="${_("Naam van de taak, Enter om toe te voegen")}" aria-label="${_("Naam van de nieuwe taak")}" autocomplete="off"></div>`;
  }
  return `<button class="snel-knop snel-knop-${soort}" data-actie="snel" data-sleutel="${sleutel}">${IC.plus} ${_("Taak toevoegen…")}</button>`;
}

function renderNieuweSectie(soort) {
  if (ui.nieuweSectie) {
    return `<div class="nieuwe-sectie nieuwe-sectie-${soort}"><input data-fk="nieuwe-sectie" id="nieuweSectie" value="${esc(ui.nieuweSectie.tekst)}" placeholder="${_("Naam van de sectie, Enter om toe te voegen")}" autocomplete="off" aria-label="${_("Naam van de nieuwe sectie")}"></div>`;
  }
  return `<button class="sectie-toevoegen sectie-toevoegen-${soort}" data-actie="nieuwe-sectie">${IC.plus} ${_("Sectie toevoegen")}</button>`;
}

function renderLeeg() {
  return `<div class="leeg-staat">
    <div class="leeg-icoon">${IC.rondje}</div>
    <h2>${_("Begin met je eerste taak")}</h2>
    <p>${_("Klik op <b>Taak toevoegen</b> of druk op <kbd>n</kbd>. Maak in de zijbalk categorieën aan om je werk te ordenen, en verdeel ze in secties.")}</p>
  </div>`;
}

/* ---------- Bord ---------- */
function renderBord() {
  return `<div class="bord">${ui.groepen.map(renderKolom).join("")}
    ${isCatWeergave() ? `<div class="kolom kolom-nieuw">${renderNieuweSectie("kolom")}</div>` : ""}</div>`;
}

function renderKaart(t) {
  const metCat = ui.weergave === "claude" || (ui.weergave === "mijn" && ui.groep === "deadline");
  const onder = [
    t.toegewezen ? avatar(t.toegewezen) : "",
    deadlineHtml(t),
    prioPill(t),
    t.status === "bezig" || t.status === "wacht" ? statusPill(t) : "",
    metCat ? catPill(t) : "",
    kenmerken(t),
  ].filter(Boolean).join("");
  return `<div class="kaart ${t.status === "klaar" ? "klaar" : ""} ${ui.open === t.id ? "geselecteerd" : ""}" data-taak="${esc(t.id)}" draggable="true" tabindex="0" data-actie="open" data-id="${esc(t.id)}">
    <div class="kaart-boven">${vinkKnop(t)}<span class="kaart-titel">${esc(t.titel)}</span>${claudeKnop(t)}</div>
    ${onder ? `<div class="kaart-onder">${onder}</div>` : ""}
  </div>`;
}

function renderKolom(g) {
  const magNieuw = g.nieuw && g.nieuw.status !== "klaar";
  return `<section class="kolom" data-zone="${esc(g.sleutel)}">
    <div class="kolom-kop">
      ${g.kleur ? `<span class="groep-stip" style="background:${g.kleur}"></span>` : ""}
      ${sectieKopTitel(g)}<span class="groep-telling">${g.taken.length || ""}</span>
      <span class="groep-acties">
        ${magNieuw ? `<button class="icoonknop klein" data-actie="snel" data-sleutel="${esc(g.sleutel)}" aria-label="${_("Taak toevoegen")}">${IC.plus}</button>` : ""}
        ${g.sectie ? `<button class="icoonknop klein" data-pop="sectie-menu" data-id="${esc(g.sectie.id)}" aria-label="${_("Opties voor sectie")}">${IC.puntjes}</button>` : ""}
      </span>
    </div>
    <div class="kolom-kaarten">
      ${g.taken.map(renderKaart).join("")}
      ${magNieuw ? renderSnel(g, "kaart") : ""}
    </div>
  </section>`;
}

/* ---------- Kalender ---------- */
function maandTitel(maand) { const [j, m] = maand.split("-").map(Number); return `${namen().maandenVol[m - 1]} ${j}`; }
function maandPlus(maand, n) { const [j, m] = maand.split("-").map(Number); const d = new Date(j, m - 1 + n, 1); return `${d.getFullYear()}-${twee(d.getMonth() + 1)}`; }

function renderKalender() {
  const v = isoDag();
  return `<div class="kalender">
    <div class="kal-kop">
      <button class="knop licht" data-actie="kal-vandaag">${_("Vandaag")}</button>
      <button class="icoonknop" data-actie="kal-maand" data-delta="-1" aria-label="${_("Vorige maand")}">${IC.links}</button>
      <button class="icoonknop" data-actie="kal-maand" data-delta="1" aria-label="${_("Volgende maand")}">${IC.pijl}</button>
      <h2>${maandTitel(ui.kalMaand)}</h2>
    </div>
    <div class="kal-raster">
      ${namen().weekKort.map((d) => `<div class="kal-weekdag">${d}</div>`).join("")}
      ${ui.groepen.map((g) => {
        const d = datumUitIso(g.dag);
        const buiten = g.dag.slice(0, 7) !== ui.kalMaand;
        return `<div class="kal-dag ${buiten ? "buiten" : ""} ${g.dag === v ? "vandaag" : ""} ${d.getDay() % 6 === 0 ? "weekend" : ""}" data-zone="${esc(g.sleutel)}">
          <div class="kal-dag-kop"><span class="kal-nummer">${d.getDate() === 1 ? datumKort(d, false) : d.getDate()}</span>
            <button class="icoonknop klein kal-plus" data-actie="snel" data-sleutel="${esc(g.sleutel)}" aria-label="${_("Taak toevoegen op {datum}", { datum: datumKort(d, false) })}">${IC.plus}</button></div>
          ${g.taken.map((t) => {
            const c = catVan(effCat(t));
            return `<div class="kal-taak ${t.status === "klaar" ? "klaar" : ""} ${ui.open === t.id ? "geselecteerd" : ""}" style="--kleur:${c ? veiligeKleur(c.kleur) : "var(--rand-sterk)"}"
              data-taak="${esc(t.id)}" draggable="true" tabindex="0" data-actie="open" data-id="${esc(t.id)}">${vinkKnop(t, true)}<span>${esc(t.titel)}</span></div>`;
          }).join("")}
          ${ui.snel === g.sleutel ? renderSnel(g, "kal") : ""}
        </div>`;
      }).join("")}
    </div>
  </div>`;
}

/* ---------- Start ---------- */
function renderStart() {
  const taken = actieveTaken(doc);
  const open = taken.filter((t) => t.status !== "klaar");
  const v = isoDag();
  const nuDatum = new Date();
  const uur = nuDatum.getHours();
  const groet = _(uur < 6 ? "Goedenacht" : uur < 12 ? "Goedemorgen" : uur < 18 ? "Goedemiddag" : "Goedenavond");
  const maandag = plusDagen(v, -((nuDatum.getDay() + 6) % 7));
  const dezeWeek = taken.filter((t) => t.status === "klaar" && t.afgerond && isoDag(new Date(t.afgerond)) >= maandag).length;
  const laat = open.filter((t) => t.deadline && t.deadline < v);
  const bezig = open.filter((t) => t.status === "bezig");

  let lijst;
  if (ui.startTab === "laat") lijst = laat.sort((a, b) => a.deadline.localeCompare(b.deadline));
  else if (ui.startTab === "afgerond") lijst = taken.filter((t) => t.status === "klaar").sort((a, b) => (b.afgerond || "").localeCompare(a.afgerond || ""));
  else lijst = taken.filter((t) => t.status !== "klaar" || ui.netAfgerond.has(t.id)).sort((a, b) => werkvolgorde(a, b, v));
  const meer = lijst.length > 10;
  lijst = lijst.slice(0, 10);
  const tab = (w, l) => `<button class="widget-tab ${ui.startTab === w ? "aan" : ""}" data-actie="start-tab" data-waarde="${w}">${l}</button>`;
  const startGroep = ui.groepen[0];

  const cats = actieveCategorieen(doc);
  const claudeTaken = open.filter((t) => t.toegewezen === CLAUDE).sort((a, b) => (b.status === "bezig") - (a.status === "bezig") || werkvolgorde(a, b, v));

  const widgetRij = (t, extra = "") => `<div class="widget-rij ${t.status === "klaar" ? "klaar" : ""}" data-actie="open" data-id="${esc(t.id)}" tabindex="0">
      ${vinkKnop(t)}<span class="rij-titel">${esc(t.titel)}</span>${extra}${catPill(t)}${deadlineHtml(t)}</div>`;

  return `<div class="start">
    <div class="start-datum">${_("{weekdag} {dag} {maand}", { weekdag: hoofdletter(namen().dagen[nuDatum.getDay()]), dag: nuDatum.getDate(), maand: namen().maandenVol[nuDatum.getMonth()] })}</div>
    <h1 class="start-groet">${groet}${mijnNaam() ? ", " + esc(mijnNaam().split(/\s+/)[0]) : ""}</h1>
    <div class="start-stats">
      <span>${IC.vink} ${_n(dezeWeek, "<b>{n}</b> taak afgerond deze week", "<b>{n}</b> taken afgerond deze week")}</span>
      <span>${IC.rondje} ${_("<b>{n}</b> openstaand", { n: open.length })}</span>
      ${bezig.length ? `<span>${IC.claude} ${_("<b>{n}</b> bezig", { n: bezig.length })}</span>` : ""}
      ${laat.length ? `<span class="rood-tekst">${IC.kalender} ${_("<b>{n}</b> te laat", { n: laat.length })}</span>` : ""}
    </div>
    <div class="start-raster">
      <section class="widget">
        <div class="widget-kop">${avatar("ik", true)}<h2 class="klikbaar" data-actie="weergave" data-weergave="mijn">${_("Mijn taken")}</h2></div>
        <div class="widget-tabs">${tab("binnenkort", _("Binnenkort"))}${tab("laat", `${_("Te laat")}${laat.length ? ` (${laat.length})` : ""}`)}${tab("afgerond", _("Afgerond"))}</div>
        <div class="widget-lijst">
          ${ui.startTab !== "afgerond" ? renderSnel(startGroep, "widget") : ""}
          ${lijst.map((t) => widgetRij(t)).join("") || `<div class="widget-leeg">${_(ui.startTab === "laat" ? "Niets te laat. Mooi zo!" : ui.startTab === "afgerond" ? "Nog niets afgerond." : "Geen openstaande taken.")}</div>`}
          ${meer ? `<button class="widget-meer" data-actie="weergave" data-weergave="mijn">${_("Alle taken bekijken")} ${IC.pijl}</button>` : ""}
        </div>
      </section>
      <section class="widget">
        <div class="widget-kop"><h2>${_("Categorieën")}</h2></div>
        <div class="tegels">
          <button class="tegel tegel-nieuw" data-actie="nieuwe-cat"><span class="cat-icoon groot leeg">${IC.plus}</span><span>${_("Categorie maken")}</span></button>
          ${cats.map((c) => {
            const n = open.filter((t) => effCat(t) === c.id).length;
            return `<button class="tegel" data-actie="weergave" data-weergave="cat:${esc(c.id)}">${catIcoon(c, true)}<span class="tegel-tekst"><span class="tegel-naam">${esc(c.naam)}</span><span class="zacht">${_n(n, "{n} open taak", "{n} open taken")}</span></span></button>`;
          }).join("")}
        </div>
      </section>
      <section class="widget breed">
        <div class="widget-kop"><span class="kop-icoon claude klein">${IC.claude}</span><h2 class="klikbaar" data-actie="weergave" data-weergave="claude">${_("Toegewezen aan Claude")}</h2>
          <span class="koppeling-label koppeling-${koppeling.status}"><span class="stip"></span>${koppeling.status === "verbonden" ? _("gekoppeld") : _("niet gekoppeld")}</span></div>
        <div class="widget-lijst">
          ${claudeTaken.map((t) => widgetRij(t, statusPill(t))).join("")
            || `<div class="widget-leeg">${_("Wijs een taak toe aan Claude (kolom <i>Toegewezen</i>) en vraag in Claude Code: <i>“pak mijn DoDay-taken op”</i>.")}</div>`}

        </div>
      </section>
    </div>
  </div>`;
}

/* ---------- Detailpaneel ---------- */
function renderPaneel(alleenDelen = false) {
  const el = $("#paneel");
  const t = ui.open && taakVan(ui.open);
  if (!t) { el.innerHTML = ""; el.dataset.id = ""; ui.open = null; return; }
  if (alleenDelen && el.dataset.id === t.id && el.contains(document.activeElement)) {
    // Er wordt in het paneel getypt: alleen de delen bijwerken waar de focus niet in zit.
    for (const [sel, html] of [["#pKop", paneelKop(t)], ["#pBanner", paneelBanner(t)], ["#pVelden", paneelVelden(t)], ["#pSub", paneelSubtaken(t)], ["#pAct", paneelActiviteit(t)]]) {
      const deel = $(sel, el);
      if (deel && !deel.contains(document.activeElement)) deel.innerHTML = html;
    }
    for (const veld of ["titel", "notitie"]) {
      const invoer = $(`[data-veld="${veld}"]`, el);
      if (!invoer) continue;
      const b = ui.basis[veld];
      const eigenWijziging = invoer === document.activeElement && (tekstTimers[veld] || (b && invoer.value !== b.waarde));
      if (!eigenWijziging && invoer.value !== t[veld]) { invoer.value = t[veld]; ui.basis[veld] = { id: t.id, waarde: t[veld] }; pasHoogteAan(invoer); }
    }
    return;
  }
  el.dataset.id = t.id;
  el.innerHTML = `
    <div class="paneel-kop" id="pKop">${paneelKop(t)}</div>
    <div class="paneel-scroll">
      <div id="pBanner">${paneelBanner(t)}</div>
      <textarea class="paneel-titel" data-auto data-fk="p-titel" data-veld="titel" rows="1" aria-label="${_("Titel")}">${esc(t.titel)}</textarea>
      <div class="velden" id="pVelden">${paneelVelden(t)}</div>
      <div class="veld-kop">${_("Beschrijving")}</div>
      <textarea class="paneel-notitie" data-auto data-fk="p-notitie" data-veld="notitie" rows="3" placeholder="${_("Waar gaat deze taak over?")}">${esc(t.notitie)}</textarea>
      <div id="pSub">${paneelSubtaken(t)}</div>
      <div class="activiteit" id="pAct">${paneelActiviteit(t)}</div>
    </div>
    <div class="reactie-vak">
      ${avatar("ik")}
      <div class="reactie-invoer">
        <textarea data-auto data-fk="reactie" id="reactieInvoer" rows="1" placeholder="${_("Stel een vraag of plaats een update…")}" aria-label="${_("Reactie")}">${esc(ui.reactieTekst)}</textarea>
        <button class="knop primair klein" data-actie="plaats-reactie">${_("Reageren")}</button>
      </div>
    </div>`;
  ui.basis = { titel: { id: t.id, waarde: t.titel }, notitie: { id: t.id, waarde: t.notitie } };
}

function paneelKop(t) {
  const klaar = t.status === "klaar";
  return `<button class="knop knop-klaar ${klaar ? "aan" : ""}" data-actie="vink" data-id="${esc(t.id)}">${IC.vink} ${klaar ? _("Voltooid") : _("Markeer als voltooid")}</button>
    <span class="vul"></span>
    <button class="knop licht klein claude-kopie-knop" data-actie="claude-kopie" data-id="${esc(t.id)}" title="${_("Kopieert titel, details en id; plak in Claude of sleep de taak naar Claude (c)")}">${IC.claude} ${_("Kopieer voor Claude")}</button>
    <button class="icoonknop" data-actie="verwijder-taak" data-id="${esc(t.id)}" title="${_("Taak verwijderen")}" aria-label="${_("Taak verwijderen")}">${IC.prullenbak}</button>
    <button class="icoonknop" data-actie="sluit-paneel" title="${_("Sluiten (Esc)")}" aria-label="${_("Paneel sluiten")}">${IC.dicht}</button>`;
}

function paneelBanner(t) {
  if (t.status === "klaar") return `<div class="banner banner-klaar">${IC.vink} ${t.afgerond ? _("Deze taak is voltooid op {tijd}.", { tijd: tijdstip(t.afgerond) }) : _("Deze taak is voltooid.")}</div>`;
  if (t.status === "bezig" && t.toegewezen === CLAUDE) return `<div class="banner banner-claude">${IC.claude} ${_("Claude is met deze taak bezig.")}</div>`;
  return "";
}

function paneelVelden(t) {
  const id = esc(t.id);
  const c = catVan(effCat(t));
  const s = sectieVan(effSectie(t));
  return `
    <div class="veld-label">${_("Toegewezen aan")}</div>
    <div><button class="veld-knop" data-pop="toegewezen" data-id="${id}">${avatar(t.toegewezen)}<span>${t.toegewezen ? esc(wieNaam(t.toegewezen)) : `<span class="zacht">${_("Niemand")}</span>`}</span></button></div>
    <div class="veld-label">${_("Deadline")}</div>
    <div><button class="veld-knop" data-pop="deadline" data-id="${id}">${t.deadline ? `<span class="veld-icoon ${deadlineKlasse(t)}">${IC.kalender}</span>${deadlineHtml(t)}<span class="zacht">${datumUitIso(t.deadline).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" })}</span>` : `<span class="veld-icoon">${IC.kalender}</span><span class="zacht">${_("Geen deadline")}</span>`}</button></div>
    <div class="veld-label">${_("Categorie")}</div>
    <div class="veld-groep">
      <button class="veld-knop" data-pop="categorie" data-id="${id}">${c ? `${catIcoon(c)}<span>${esc(c.naam)}</span>` : `<span class="zacht">${_("Zonder categorie")}</span>`}</button>
      ${c ? `<button class="veld-knop" data-pop="sectie" data-id="${id}"><span class="${s ? "" : "zacht"}">${s ? esc(s.naam) : _("Geen sectie")}</span>${IC.omlaag}</button>` : ""}
    </div>
    <div class="veld-label">${_("Prioriteit")}</div>
    <div><button class="veld-knop" data-pop="prio" data-id="${id}">${prioPill(t) || `<span class="zacht">${_("Geen")}</span>`}</button></div>
    <div class="veld-label">${_("Status")}</div>
    <div><button class="veld-knop" data-pop="status" data-id="${id}">${statusPill(t)}</button></div>`;
}

function paneelSubtaken(t) {
  const klaar = t.subtaken.filter((s) => s.klaar).length;
  return `<div class="veld-kop">${_("Subtaken")} ${t.subtaken.length ? `<span class="zacht">${_("{klaar} van {n}", { klaar, n: t.subtaken.length })}</span>` : ""}</div>
    ${t.subtaken.length ? `<div class="voortgang"><span style="width:${Math.round((klaar / t.subtaken.length) * 100)}%"></span></div>` : ""}
    <div class="subtaken">
      ${t.subtaken.map((s) => `<div class="subtaak ${s.klaar ? "klaar" : ""}">
        <button class="vink klein ${s.klaar ? "aan" : ""}" data-actie="sub-vink" data-sub="${esc(s.id)}" aria-label="${s.klaar ? _("Weer openzetten") : _("Afvinken")}">${IC.vink}</button>
        <input data-sub-titel="${esc(s.id)}" data-fk="sub:${esc(s.id)}" value="${esc(s.titel)}" aria-label="${_("Subtaak")}">
        <button class="icoonknop klein" data-actie="sub-weg" data-sub="${esc(s.id)}" aria-label="${_("Subtaak verwijderen")}">${IC.kruis}</button>
      </div>`).join("")}
      <div class="subtaak nieuw">${IC.plus}<input data-fk="sub-nieuw" id="subNieuw" placeholder="${_("Subtaak toevoegen")}" aria-label="${_("Nieuwe subtaak")}" autocomplete="off"></div>
    </div>`;
}

function paneelActiviteit(t) {
  const isIk = (a) => a === "ik" || a === "Ik";
  const items = [
    { tijd: t.aangemaakt, html: `<div class="act-systeem">${IC.plus} ${_("Taak aangemaakt")} · <span title="${tijdstip(t.aangemaakt)}">${relatief(t.aangemaakt)}</span></div>` },
    ...actieveReacties(t).map((r) => ({
      tijd: r.tijd,
      html: `<div class="act-reactie ${r.auteur === CLAUDE ? "van-claude" : ""}">${avatar(isIk(r.auteur) ? "ik" : r.auteur)}
        <div class="act-inhoud"><div class="act-kop"><b>${esc(isIk(r.auteur) ? wieNaam("ik") : r.auteur)}</b> <span class="zacht" title="${tijdstip(r.tijd)}">${relatief(r.tijd)}</span>
          <button class="act-weg" data-actie="reactie-weg" data-id="${esc(t.id)}" data-reactie="${esc(r.id)}" title="${_("Reactie verwijderen")}" aria-label="${_("Reactie verwijderen")}">${IC.prullenbak}</button></div>
        <div class="act-tekst">${linkify(esc(r.tekst)).replace(/\n/g, "<br>")}</div></div></div>`,
    })),
  ];
  if (t.status === "klaar" && t.afgerond) items.push({ tijd: t.afgerond, html: `<div class="act-systeem groen">${IC.vink} ${_("Voltooid")} · <span title="${tijdstip(t.afgerond)}">${relatief(t.afgerond)}</span></div>` });
  items.sort((a, b) => a.tijd.localeCompare(b.tijd));
  return `<div class="veld-kop">${_("Activiteit")}</div>${items.map((i) => i.html).join("")}`;
}

/* ---------- Uitklappers (popovers) ---------- */
function openPop(soort, anker, id) {
  const r = anker.getBoundingClientRect();
  const t = id && taakVan(id);
  ui.pop = { soort, id, x: r.left, y: r.bottom + 4, b: r.width, boven: r.top, maand: (t?.deadline || isoDag()).slice(0, 7) };
  renderPop();
  $("#laag .pop input")?.focus();
}
function sluitPop() { if (!ui.pop) return false; ui.pop = null; renderPop(); return true; }

function popOptie(actie, waarde, inhoud, gekozen) {
  return `<button class="pop-optie ${gekozen ? "gekozen" : ""}" data-actie="${actie}" data-waarde="${esc(waarde)}">${inhoud}<span class="pop-vink">${gekozen ? IC.vink : ""}</span></button>`;
}

function renderPop() {
  const laag = $("#laag");
  if (!ui.pop) { laag.innerHTML = ""; return; }
  const p = ui.pop;
  const t = p.id ? taakVan(p.id) : null;
  let html = "";
  switch (p.soort) {
    case "toegewezen":
      if (!t) break;
      html = popOptie("zet-toegewezen", "", `${avatar(null)} ${_("Niemand")}`, !t.toegewezen)
        + popOptie("zet-toegewezen", "ik", `${avatar("ik")} ${esc(wieNaam("ik"))}`, t.toegewezen === "ik")
        + popOptie("zet-toegewezen", CLAUDE, `${avatar(CLAUDE)} <span>Claude <span class="zacht">${_("pakt hem op via de koppeling")}</span></span>`, t.toegewezen === CLAUDE);
      {
        const personen = actievePersonen(doc);
        const los = t.toegewezen && t.toegewezen !== "ik" && t.toegewezen !== CLAUDE && !zoekPersoon(doc, t.toegewezen);
        if (personen.length || los) html += `<div class="pop-scheiding"></div>`;
        html += personen.map((p) => popOptie("zet-toegewezen", p.naam, `${avatar(p.naam)} ${esc(p.naam)}`, t.toegewezen === p.naam)).join("");
        if (los) html += popOptie("zet-toegewezen", t.toegewezen, `${avatar(t.toegewezen)} ${esc(t.toegewezen)}`, true);
        html += `<div class="pop-scheiding"></div><div class="pop-invoer">${IC.plus}<input id="popNieuwePersoon" data-fk="pop-persoon" placeholder="${_("Nieuwe persoon, Enter")}" autocomplete="off" aria-label="${_("Nieuwe persoon")}"></div>`;
      }
      break;
    case "prio":
      if (!t) break;
      html = popOptie("zet-prio", "", `<span class="zacht">${_("Geen")}</span>`, !t.prioriteit)
        + ["hoog", "normaal", "laag"].map((w) => popOptie("zet-prio", w, `<span class="pill prio-${w}">${_(PRIO[w])}</span>`, t.prioriteit === w)).join("");
      break;
    case "status":
      if (!t) break;
      html = ["open", "bezig", "wacht", "klaar"].map((w) => popOptie("zet-status", w, `<span class="pill status-${w}">${_(STATUS[w])}</span>`, t.status === w)).join("");
      break;
    case "categorie":
      if (!t) break;
      html = popOptie("zet-cat", "", `<span class="cat-icoon leeg"></span> ${_("Zonder categorie")}`, !effCat(t))
        + actieveCategorieen(doc).map((c) => popOptie("zet-cat", c.id, `${catIcoon(c)} ${esc(c.naam)}`, effCat(t) === c.id)).join("")
        + `<div class="pop-scheiding"></div><button class="pop-optie" data-actie="nieuwe-cat" data-voor="${esc(t.id)}">${IC.plus} ${_("Nieuwe categorie…")}</button>`;
      break;
    case "sectie":
      if (!t || !effCat(t)) break;
      html = popOptie("zet-sectie", "", `<span class="zacht">${_("Geen sectie")}</span>`, !effSectie(t))
        + actieveSecties(doc, effCat(t)).map((s) => popOptie("zet-sectie", s.id, esc(s.naam), effSectie(t) === s.id)).join("")
        + `<div class="pop-scheiding"></div><div class="pop-invoer">${IC.plus}<input id="popNieuweSectie" data-fk="pop-sectie" placeholder="${_("Nieuwe sectie, Enter")}" aria-label="${_("Nieuwe sectie")}" autocomplete="off"></div>`;
      break;
    case "deadline":
      if (!t) break;
      html = datumKiezer(t);
      break;
    case "cat-menu": {
      const c = catVan(p.id);
      if (!c) break;
      html = `<button class="pop-optie" data-actie="hernoem-cat" data-id="${esc(c.id)}" data-plek="${isCatWeergave() && huidigeCatId() === c.id ? "kop" : "zijbalk"}">${_("Naam wijzigen")}</button>
        <div class="pop-label">${_("Kleur")}</div>
        <div class="kleurkiezer">${KLEUREN.map((k) => `<button class="kleur ${k === c.kleur ? "aan" : ""}" style="background:${k}" data-actie="cat-kleur" data-id="${esc(c.id)}" data-kleur="${k}" aria-label="${_("Kleur {kleur}", { kleur: k })}"></button>`).join("")}</div>
        <div class="pop-scheiding"></div>
        <button class="pop-optie gevaar" data-actie="cat-weg" data-id="${esc(c.id)}">${_("Categorie verwijderen…")}</button>`;
      break;
    }
    case "persoon-menu": {
      const pers = persoonVan(p.id);
      if (!pers) break;
      html = `<button class="pop-optie" data-actie="hernoem-persoon" data-id="${esc(pers.id)}" data-plek="${huidigePersoon()?.id === pers.id ? "kop" : "zijbalk"}">${_("Naam wijzigen")}</button>
        <div class="pop-scheiding"></div>
        <button class="pop-optie gevaar" data-actie="persoon-weg" data-id="${esc(pers.id)}">${_("Persoon verwijderen…")}</button>`;
      break;
    }
    case "sectie-menu": {
      const s = sectieVan(p.id);
      if (!s) break;
      const bord = ui.layout === "bord";
      html = `<button class="pop-optie" data-actie="hernoem-sectie" data-id="${esc(s.id)}">${_("Naam wijzigen")}</button>
        <button class="pop-optie" data-actie="sectie-schuif" data-id="${esc(s.id)}" data-delta="-1">${bord ? _("Naar links") : _("Omhoog")}</button>
        <button class="pop-optie" data-actie="sectie-schuif" data-id="${esc(s.id)}" data-delta="1">${bord ? _("Naar rechts") : _("Omlaag")}</button>
        <div class="pop-scheiding"></div>
        <button class="pop-optie gevaar" data-actie="sectie-weg" data-id="${esc(s.id)}">${_("Sectie verwijderen…")}</button>`;
      break;
    }
    case "nieuw":
      html = `<button class="pop-optie" data-actie="nieuwe-taak">${IC.rondje} ${_("Taak")}</button>
        <button class="pop-optie" data-actie="nieuwe-cat">${IC.lijst} ${_("Categorie")}</button>
        <button class="pop-optie" data-actie="nieuwe-persoon">${IC.persoon} ${_("Persoon")}</button>
        ${isCatWeergave() ? `<button class="pop-optie" data-actie="nieuwe-sectie">${IC.groep} ${_("Sectie in deze categorie")}</button>` : ""}`;
      break;
    case "toevoegen":
      html = `<button class="pop-optie" data-actie="nieuwe-sectie">${IC.groep} ${_("Sectie toevoegen")}</button>`;
      break;
    case "filter":
      html = Object.entries(FILTER).map(([w, l]) => popOptie("zet-filter", w, _(l), ui.filter === w)).join("");
      break;
    case "sorteer":
      html = Object.entries(SORTEER).map(([w, l]) => popOptie("zet-sorteer", w, _(l), ui.sorteer === w)).join("");
      break;
    case "groep":
      html = popOptie("zet-groep", "categorie", _("Categorie"), ui.groep === "categorie") + popOptie("zet-groep", "deadline", _("Deadline"), ui.groep === "deadline");
      break;
    case "menu": {
      const modus = localStorage.getItem(LS.kleurmodus) || "auto";
      const b = ls.get(LS.backup, null);
      const segment = (actie, gekozen, keuzes) => `<div class="segment">${keuzes.map(([w, l]) => `<button class="${gekozen === w ? "aan" : ""}" data-actie="${actie}" data-waarde="${w}">${l}</button>`).join("")}</div>`;
      html = `<div class="pop-label">${_("Jouw naam")}</div>
        <div class="pop-invoer">${avatar("ik")}<input id="instNaam" data-fk="inst-naam" value="${esc(mijnNaam())}" placeholder="${_("Bijv. Ruben")}" autocomplete="off" aria-label="${_("Jouw naam")}"></div>
        <div class="pop-label">${_("Gegevens")}</div>
        <button class="pop-optie" data-actie="backup"><span>${_("Back-up downloaden")}<br><span class="zacht">${b ? _("laatste: {tijd}", { tijd: tijdstip(b.datum) }) : _("nog nooit gemaakt")}</span></span></button>
        <button class="pop-optie" data-actie="backup-terug">${_("Back-up terugzetten…")}</button>
        <button class="pop-optie" data-actie="koppeling">${_("Koppeling met Claude…")}</button>
        <button class="pop-optie" data-actie="versleuteling">${_("Geavanceerde beveiliging…")}<span class="pop-status">${versleutelingAan() ? _("aan") : _("uit")}</span></button>
        <div class="pop-label">${_("Weergave")}</div>
        ${segment("kleurmodus", modus, [["auto", _("Automatisch")], ["licht", _("Licht")], ["donker", _("Donker")]])}
        ${achtergrondKiezer()}
        <div class="pop-label">${_("Taal")}</div>
        ${segment("taal", taalKeuze(), [["auto", _("Automatisch")], ["nl", "Nederlands"], ["en", "English"]])}
        <div class="pop-scheiding"></div>
        <button class="pop-optie" data-actie="hulp">${_("Uitleg en sneltoetsen")}</button>
        <div class="pop-versie">DoDay ${APP_VERSIE}</div>`;
      break;
    }
  }
  if (!html) { ui.pop = null; laag.innerHTML = ""; return; }
  const actief = document.activeElement;
  const fk = laag.contains(actief) ? actief.dataset.fk : null;
  laag.innerHTML = `<div class="pop pop-${p.soort}" role="menu">${html}</div>`;
  // Binnen het scherm houden: rechts uitlijnen als hij anders buiten beeld valt, of boven het anker zetten.
  const el = $(".pop", laag);
  const w = el.offsetWidth, h = el.offsetHeight;
  let x = p.x, y = p.y;
  if (x + w > innerWidth - 8) x = Math.max(8, p.x + p.b - w);
  if (y + h > innerHeight - 8) y = Math.max(8, p.boven - h - 4);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  if (fk) laag.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus();
}

function datumKiezer(t) {
  const v = isoDag();
  const maand = ui.pop.maand;
  return `<div class="dk-invoer"><input id="popDatum" data-fk="pop-datum" placeholder="${_("Typ: morgen, vr, 14-1, +3")}" autocomplete="off" aria-label="${_("Deadline typen")}"></div>
    <div class="dk-snel">
      <button data-actie="zet-deadline" data-waarde="${v}">${_("Vandaag")}</button>
      <button data-actie="zet-deadline" data-waarde="${plusDagen(v, 1)}">${_("Morgen")}</button>
      <button data-actie="zet-deadline" data-waarde="${leesDatum("ma", v)}">${hoofdletter(namen().dagen[1])}</button>
      <button data-actie="zet-deadline" data-waarde="${plusDagen(v, 7)}">${_("Over een week")}</button>
    </div>
    <div class="dk-kop">
      <button class="icoonknop klein" data-actie="pop-maand" data-delta="-1" aria-label="${_("Vorige maand")}">${IC.links}</button>
      <span>${maandTitel(maand)}</span>
      <button class="icoonknop klein" data-actie="pop-maand" data-delta="1" aria-label="${_("Volgende maand")}">${IC.pijl}</button>
    </div>
    <div class="dk-raster">
      ${namen().weekKort.map((d) => `<span class="dk-wd">${d}</span>`).join("")}
      ${kalenderDagen(maand).map((d) => `<button class="dk-dag ${d.slice(0, 7) !== maand ? "buiten" : ""} ${d === v ? "vandaag" : ""} ${d === t.deadline ? "gekozen" : ""}" data-actie="zet-deadline" data-waarde="${d}">${Number(d.slice(8))}</button>`).join("")}
    </div>
    ${t.deadline ? `<div class="pop-scheiding"></div><button class="pop-optie" data-actie="zet-deadline" data-waarde="">${_("Deadline wissen")}</button>` : ""}`;

}

/* ================= Toasts en dialogen ================= */
function toast(tekst, actie) {
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<span>${esc(tekst)}</span>${actie ? `<button>${esc(actie.label)}</button>` : ""}`;
  $("#toasts").append(el);
  const weg = () => { el.classList.add("weg"); setTimeout(() => el.remove(), 200); };
  if (actie) el.querySelector("button").addEventListener("click", () => { actie.doe(); weg(); });
  setTimeout(weg, actie ? 6500 : 3500);
}

function dialoog({ titel, tekst, knoppen, breed = false, opMount }) {
  const d = $("#dialoog");
  d.className = breed ? "breed" : "";
  d.innerHTML = `<form method="dialog">
    <h2>${esc(titel)}</h2><div class="dialoog-tekst">${tekst}</div>
    <div class="dialoog-knoppen">${knoppen.map((k, i) => `<button class="knop ${k.soort || ""}" value="${i}">${esc(k.label)}</button>`).join("")}</div>
  </form>`;
  // Enter in een invoerveld = de hoofdknop (niet de eerste knop, zoals de browser zou doen).
  const hoofd = Math.max(0, knoppen.findIndex((k) => k.soort === "primair"));
  d.querySelectorAll("input:not([type=checkbox])").forEach((i) => i.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); d.close(String(hoofd)); }
  }));
  opMount?.(d);
  d.returnValue = "";
  return new Promise((ok) => {
    d.addEventListener("close", () => {
      const i = d.returnValue === "" ? NaN : Number(d.returnValue); // Esc geeft "" (= annuleren)
      ok(Number.isInteger(i) && knoppen[i] ? knoppen[i].waarde : null);
    }, { once: true });
    d.showModal();
  });
}

/* ================= Acties ================= */
function vinkAf(id) {
  const t = taakVan(id);
  if (!t) return;
  const voor = structuredClone(t);
  if (t.status === "klaar") {
    ui.netAfgerond.delete(id);
    wijzigTaak(id, { status: "open" });
  } else {
    ui.netAfgerond.set(id, t.status);
    wijzigTaak(id, { status: "klaar" });
    document.querySelectorAll(`[data-taak="${CSS.escape(id)}"]`).forEach((el) => el.classList.add("net-klaar"));
    toast(_("“{titel}” voltooid", { titel: voor.titel }), { label: _("Ongedaan maken"), doe: () => herstel(voor) });
  }
}

function herstel(voor) {
  ui.netAfgerond.delete(voor.id);
  wijzig(() => {
    const i = doc.taken.findIndex((t) => t.id === voor.id);
    const huidig = i >= 0 ? doc.taken[i] : null;
    // Reacties die intussen zijn geplaatst blijven staan.
    const terug = { ...voor, reacties: huidig?.reacties ?? voor.reacties, bijgewerkt: nu() };
    if (i >= 0) doc.taken[i] = terug; else doc.taken.push(terug);
  });
}

function verwijderTaak(id) {
  const t = taakVan(id);
  if (!t) return;
  const voor = structuredClone(t);
  if (ui.open === id) ui.open = null;
  wijzig(() => verwijderItem(doc.taken, id));
  toast(_("“{naam}” verwijderd", { naam: voor.titel }), { label: _("Ongedaan maken"), doe: () => herstel(voor) });
}

async function kopieerVoorClaude(id) {
  const t = taakVan(id);
  if (!t) return;
  const tekst = claudeVerwijzing(t);
  try {
    await navigator.clipboard.writeText(tekst);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = tekst;
    ta.style.cssText = "position:fixed;opacity:0";
    document.body.append(ta);
    ta.select();
    const gelukt = document.execCommand("copy");
    ta.remove();
    if (!gelukt) { toast(_("Kopiëren is niet gelukt.")); return; }
  }
  toast(_("Verwijzing naar “{titel}” gekopieerd. Plak hem in Claude.", { titel: t.titel }));
}

/* #taak=<id> in de adresbalk opent die taak (de link staat in de verwijzing voor Claude). */
function openUitHash() {
  const k = location.hash.match(/^#koppel=([A-Za-z0-9_-]{20,64})$/);
  if (k) {
    history.replaceState(null, "", location.pathname + location.search); // code niet in de geschiedenis laten staan
    ls.set(LS.koppelcode, k[1]);
    ls.set(LS.koppeling, true);
    koppeling.stempel = null; koppeling.gewijzigd = true; koppeling.status = "onbekend";
    renderIndicatoren();
    synchroniseer();
    toast(_("Koppelcode opgeslagen. DoDay synchroniseert nu met Claude."));
    return;
  }
  const m = location.hash.match(/^#taak=([a-zA-Z0-9_-]{1,40})$/);
  if (!m) return;
  history.replaceState(null, "", location.pathname + location.search);
  const t = taakVan(m[1]);
  if (!t) { toast(_("Deze taak staat (nog) niet in deze browser.")); return; }
  const c = effCat(t);
  zetWeergave(c ? "cat:" + c : "mijn");
  openTaak(t.id);
  document.querySelector(`[data-taak="${CSS.escape(t.id)}"]`)?.scrollIntoView({ block: "center" });
}

function openSnel(sleutel) {
  ui.snel = sleutel;
  if (ui.ingeklapt[sleutel]) { delete ui.ingeklapt[sleutel]; ls.set(LS.ingeklapt, ui.ingeklapt); }
  render({ paneel: false });
  const invoer = document.querySelector(`[data-snel="${CSS.escape(sleutel)}"]`);
  invoer?.focus();
  invoer?.scrollIntoView({ block: "nearest" });
}

function nieuweTaakKnop() {
  if (ui.zoek.trim()) { ui.zoek = ""; $("#zoek").value = ""; render({ paneel: false }); }
  if (ui.layout === "kalender" && ui.weergave !== "start") {
    const dag = ui.groepen.find((g) => g.dag === isoDag()) || ui.groepen.find((g) => g.dag?.slice(0, 7) === ui.kalMaand);
    if (dag) return openSnel(dag.sleutel);
  }
  const g = ui.groepen.find((x) => x.nieuw && x.nieuw.status !== "klaar");
  if (g) openSnel(g.sleutel);
}

function voegSnelToe(sleutel) {
  const titel = (ui.snelTekst[sleutel] || "").trim();
  const groep = ui.groepen.find((g) => g.sleutel === sleutel);
  if (!titel || !groep?.nieuw) return;
  ui.snelTekst[sleutel] = "";
  wijzig(() => maakTaak(doc, { ...groep.nieuw, titel }), { paneel: false });
}

function zetWeergave(w) {
  ui.weergave = w;
  ui.zoek = "";
  const zoek = $("#zoek");
  if (zoek) zoek.value = "";
  ui.snel = null;
  ui.pop = null;
  ui.hernoem = null;
  ui.nieuweSectie = null;
  ui.netAfgerond.clear();
  ui.zijbalkOpen = false;
  ls.set(LS.weergave, w);
  render({ paneel: false });
  $("#hoofdInhoud").scrollTop = 0;
}

async function vraagNieuweCategorie() {
  let kleur = KLEUREN[actieveCategorieen(doc).length % KLEUREN.length];
  const keuze = await dialoog({
    titel: _("Nieuwe categorie"),
    tekst: `<label class="dialoog-label" for="dlgNaam">${_("Naam")}</label>
      <input class="tekstveld" id="dlgNaam" placeholder="${_("Bijv. Werk, Thuis, Verbouwing")}" autocomplete="off">
      <div class="dialoog-label">${_("Kleur")}</div>
      <div class="kleurkiezer" id="dlgKleuren">${KLEUREN.map((k) => `<button type="button" class="kleur ${k === kleur ? "aan" : ""}" style="background:${k}" data-kleur="${k}" aria-label="${_("Kleur {kleur}", { kleur: k })}"></button>`).join("")}</div>`,
    knoppen: [{ label: _("Annuleren"), waarde: null }, { label: _("Categorie maken"), waarde: "ok", soort: "primair" }],
    opMount: (d) => d.querySelector("#dlgKleuren").addEventListener("click", (e) => {
      const b = e.target.closest("[data-kleur]");
      if (!b) return;
      kleur = b.dataset.kleur;
      d.querySelectorAll("#dlgKleuren .kleur").forEach((x) => x.classList.toggle("aan", x === b));
    }),
  });
  const naam = $("#dialoog #dlgNaam")?.value.trim();
  return keuze === "ok" && naam ? { naam, kleur } : null;
}

async function nieuweCategorie(voorTaakId) {
  sluitPop();
  const r = await vraagNieuweCategorie();
  if (!r) return;
  const c = wijzig(() => {
    const cat = maakCategorie(doc, r.naam, r.kleur);
    if (voorTaakId) { const t = taakVan(voorTaakId); if (t) werkTaakBij(t, { categorieId: cat.id }); }
    return cat;
  });
  if (!voorTaakId) zetWeergave("cat:" + c.id);
}

async function verwijderCategorie(id) {
  const c = catVan(id);
  if (!c) return;
  sluitPop();
  const aantal = actieveTaken(doc).filter((t) => effCat(t) === id).length;
  const keuze = await dialoog({
    titel: _("Categorie “{naam}” verwijderen?", { naam: c.naam }),
    tekst: `<p>${aantal ? _n(aantal, "Er staat 1 taak in deze categorie. Wat moet daarmee gebeuren?", "Er staan {n} taken in deze categorie. Wat moet daarmee gebeuren?") : _("Deze categorie is leeg.")}</p>`,
    knoppen: aantal
      ? [{ label: _("Annuleren"), waarde: null }, { label: _("Taken ook verwijderen"), waarde: "alles", soort: "gevaar" }, { label: _("Taken bewaren"), waarde: "bewaar", soort: "primair" }]
      : [{ label: _("Annuleren"), waarde: null }, { label: _("Verwijderen"), waarde: "bewaar", soort: "gevaar" }],
  });
  if (!keuze) return;
  // Taken pas binnen wijzig() opzoeken: tijdens de vraag kan er gesynchroniseerd zijn.
  wijzig(() => {
    for (const t of actieveTaken(doc).filter((x) => x.categorieId === id)) {
      if (keuze === "alles") verwijderItem(doc.taken, t.id);
      else werkTaakBij(t, { categorieId: null });
    }
    for (const s of actieveSecties(doc, id)) verwijderItem(doc.secties, s.id);
    verwijderItem(doc.categorieen, id);
  });
  if (ui.weergave === "cat:" + id) zetWeergave("mijn");
  toast(_("Categorie “{naam}” verwijderd", { naam: c.naam }));
}

async function nieuwePersoon() {
  sluitPop();
  const keuze = await dialoog({
    titel: _("Nieuwe persoon"),
    tekst: `<label class="dialoog-label" for="dlgNaam">${_("Naam")}</label>
      <input class="tekstveld" id="dlgNaam" placeholder="${_("Bijv. Louise")}" autocomplete="off">
      <p class="zacht">${_("Taken die bij deze persoon liggen, zie je onder <i>Personen</i> in de zijbalk.")}</p>`,
    knoppen: [{ label: _("Annuleren"), waarde: null }, { label: _("Persoon toevoegen"), waarde: "ok", soort: "primair" }],
  });
  const naam = $("#dialoog #dlgNaam")?.value.trim();
  if (keuze !== "ok" || !naam) return;
  const p = wijzig(() => maakPersoon(doc, naam));
  zetWeergave("persoon:" + p.id);
}

async function verwijderPersoonVraag(id) {
  const p = persoonVan(id);
  if (!p) return;
  sluitPop();
  const aantal = actieveTaken(doc).filter((t) => t.toegewezen === p.naam).length;
  const keuze = await dialoog({
    titel: _("“{naam}” verwijderen?", { naam: p.naam }),
    tekst: `<p>${aantal ? _n(aantal, "Er ligt 1 taak bij {naam}. Die blijft bestaan, maar ligt daarna bij niemand.", "Er liggen {n} taken bij {naam}. Die blijven bestaan, maar liggen daarna bij niemand.", { naam: esc(p.naam) }) : _("Er liggen geen taken bij deze persoon.")}</p>`,
    knoppen: [{ label: _("Annuleren"), waarde: null }, { label: _("Verwijderen"), waarde: "ok", soort: "gevaar" }],
  });
  if (keuze !== "ok") return;
  wijzig(() => verwijderPersoon(doc, id));
  if (ui.weergave === "persoon:" + id) zetWeergave("mijn");
  toast(_("“{naam}” verwijderd", { naam: p.naam }));
}

async function verwijderSectie(id) {
  const s = sectieVan(id);
  if (!s) return;
  sluitPop();
  const aantal = actieveTaken(doc).filter((t) => effSectie(t) === id).length;
  const keuze = await dialoog({
    titel: _("Sectie “{naam}” verwijderen?", { naam: s.naam }),
    tekst: `<p>${aantal ? _n(aantal, "Er staat 1 taak in deze sectie.", "Er staan {n} taken in deze sectie.") : _("Deze sectie is leeg.")}</p>`,
    knoppen: aantal
      ? [{ label: _("Annuleren"), waarde: null }, { label: _("Taken ook verwijderen"), waarde: "alles", soort: "gevaar" }, { label: _("Taken bewaren"), waarde: "bewaar", soort: "primair" }]
      : [{ label: _("Annuleren"), waarde: null }, { label: _("Verwijderen"), waarde: "bewaar", soort: "gevaar" }],
  });
  if (!keuze) return;
  wijzig(() => {
    for (const t of actieveTaken(doc).filter((x) => x.sectieId === id)) {
      if (keuze === "alles") verwijderItem(doc.taken, t.id);
      else werkTaakBij(t, { sectieId: null });
    }
    verwijderItem(doc.secties, id);
  });
}

function schuifSectie(id, delta) {
  const s = sectieVan(id);
  if (!s) return;
  wijzig(() => {
    const lijst = actieveSecties(doc, s.categorieId);
    const i = lijst.findIndex((x) => x.id === id), j = i + delta;
    if (i < 0 || j < 0 || j >= lijst.length) return;
    [lijst[i], lijst[j]] = [lijst[j], lijst[i]];
    lijst.forEach((x, n) => { if (x.volgorde !== n + 1) { x.volgorde = n + 1; x.bijgewerkt = nu(); } });
  }, { paneel: false });
}

function rondHernoemAf(opslaan) {
  const h = ui.hernoem;
  ui.hernoem = null;
  if (!h) return;
  const naam = h.tekst.trim();
  if (opslaan && naam) {
    const huidig = naamVan(h.soort, h.id);
    if (huidig && huidig.naam !== naam) {
      if (h.soort === "persoon") {
        const ander = zoekPersoon(doc, naam);
        if (ander && ander.id !== h.id) { toast(_("Er bestaat al een persoon “{naam}”.", { naam: ander.naam })); render({ paneel: false }); return; }
        wijzig(() => hernoemPersoon(doc, h.id, naam));
        return;
      }
      wijzig(() => { const x = naamVan(h.soort, h.id); if (x) { x.naam = naam; x.bijgewerkt = nu(); } }, { paneel: false });
      return;
    }
  }
  render({ paneel: false });
}

function startHernoem(soort, id, plek = "zijbalk") {
  const huidig = naamVan(soort, id);
  if (!huidig) return;
  ui.pop = null;
  ui.hernoem = { soort, id, plek, tekst: huidig.naam };
  if (plek === "zijbalk") ui.zijbalkOpen = true;
  render({ paneel: false });
  const i = document.querySelector("[data-hernoem]");
  i?.focus();
  i?.select();
}

function maakNieuweSectie(openHouden) {
  const naam = ui.nieuweSectie?.tekst.trim();
  const catId = huidigeCatId();
  ui.nieuweSectie = openHouden ? { tekst: "" } : null;
  if (!naam || !catId) { render({ paneel: false }); return; }
  wijzig(() => maakSectie(doc, catId, naam), { paneel: false });
}

/* Verwijderen is direct (zoals bij taken), met "Ongedaan maken": dat zet een kopie terug met een nieuw id,
   want de grafsteen van het origineel wint bij het synchroniseren altijd. */
function verwijderReactieMetHerstel(taakId, reactieId) {
  let weg = null;
  wijzig(() => { const t = taakVan(taakId); if (t) weg = verwijderReactie(t, reactieId); }, { paneel: true });
  if (!weg) return;
  toast(_("Reactie verwijderd."), { label: _("Ongedaan maken"), doe: () => wijzig(() => {
    const t = taakVan(taakId);
    if (t) werkTaakBij(t, { reacties: [...t.reacties, { ...maakReactie(weg.auteur, weg.tekst), tijd: weg.tijd }] });
  }) });
}

function plaatsReactie() {
  const tekst = ui.reactieTekst.trim();
  const t = ui.open && taakVan(ui.open);
  if (!tekst || !t) return;
  ui.reactieTekst = "";
  const invoer = $("#reactieInvoer");
  if (invoer) { invoer.value = ""; pasHoogteAan(invoer); }
  wijzigTaak(t.id, { reacties: [...t.reacties, maakReactie("ik", tekst)] }, { paneel: false });
  const act = $("#pAct");
  if (act) act.innerHTML = paneelActiviteit(taakVan(t.id));
  const scroll = $(".paneel-scroll");
  if (scroll) scroll.scrollTop = scroll.scrollHeight;
}

/* De MCP-server staat als npm-pakket naast de app (zie scripts/pakket.mjs), dus altijd dezelfde versie. */
const pakketUrl = () => new URL("doday-mcp.tgz", location.href.split("#")[0]).href;

function toonKoppeling() {
  const st = koppeling.status;
  const statusTekst = {
    verbonden: _("<span class=\"ok-tekst\">Verbonden.</span> Taken worden gesynchroniseerd met <code>{map}</code>.", { map: esc(koppeling.map || "~/.doday") }),
    offline: _("<span class=\"let-op-tekst\">Niet bereikbaar.</span> De brug draait niet. Hij start vanzelf zodra je Claude Code opent met de DoDay-MCP, of los met <code>npm run brug</code> in de projectmap."),
    uit: _("De koppeling staat uit. DoDay werkt dan alleen in deze browser."),
    onbekend: _("Bezig met verbinden…"),
    code: _("<span class=\"let-op-tekst\">Koppelcode nodig.</span> De brug draait, maar wil eerst de koppelcode zien. Vraag Claude: <i>“geef mijn DoDay-koppelcode”</i> en open de link, of plak de code hieronder."),
  }[st];
  dialoog({
    titel: _("Koppeling met Claude"),
    breed: true,
    tekst: `<p>${statusTekst}</p>
      <p>${_("Je taken staan in deze browser. Via de koppeling kan Claude (Claude Code) taken toevoegen, opzoeken, oppakken, afvinken en reacties plaatsen. Zolang DoDay open staat zie je dat binnen een paar seconden terug. Wat Claude doet terwijl DoDay dicht is, komt binnen zodra je de pagina weer opent.")}</p>
      <h3>${_("Eenmalig instellen")}</h3>
      <p>${_("Met Node 20 of nieuwer, zonder de code te downloaden. In Claude Code:")}</p>
      <pre><code>claude mcp add doday -s user -- npx -y ${esc(pakketUrl())}</code></pre>
      <p class="zacht">${_("Claude Desktop: zet in <i>Instellingen › Developer › Edit Config</i> onder <code>mcpServers</code>:")}</p>
      <pre><code>"doday": { "command": "npx", "args": ["-y", "${esc(pakketUrl())}"] }</code></pre>
      <p class="zacht">${_("Vraag daarna bijvoorbeeld: <i>“zet ‘offerte nakijken’ op mijn DoDay-lijst onder Werk, deadline vrijdag”</i>, <i>“pak de volgende taak uit DoDay op”</i> of <i>“werk mijn Claude-taken in DoDay af”</i>.")}</p>
      <div class="dialoog-velden">
        <label for="dlgKoppeling">${_("Koppeling")}</label>
        <label class="schakelaar"><input type="checkbox" id="dlgKoppeling" ${koppelingAan() ? "checked" : ""}> ${_("aan")}</label>
        <label for="dlgPoort">${_("Poort")}</label>
        <input class="tekstveld" id="dlgPoort" inputmode="numeric" value="${poort()}">
        <label for="dlgCode">${_("Koppelcode")}</label>
        <input class="tekstveld" id="dlgCode" type="password" autocomplete="off" spellcheck="false" value="${esc(ls.get(LS.koppelcode, ""))}" placeholder="${_("uit ~/.doday/koppelcode")}">
      </div>
      <p class="zacht">${_("De koppelcode zorgt dat alleen deze DoDay je taken via de brug kan lezen, en geen andere pagina op je computer. Je vindt hem in <code>~/.doday/koppelcode</code>, of vraag Claude erom.")}</p>`,
    knoppen: [{ label: _("Sluiten"), waarde: "ok", soort: "primair" }],
  }).then(() => {
    const d = $("#dialoog");
    const aan = d.querySelector("#dlgKoppeling")?.checked ?? true;
    const p = Number(d.querySelector("#dlgPoort")?.value) || STANDAARD_POORT;
    const code = (d.querySelector("#dlgCode")?.value || "").trim();
    const codeVeranderd = code !== ls.get(LS.koppelcode, "") && (code === "" || geldigeKoppelcode(code));
    if (code && !geldigeKoppelcode(code)) toast(_("Dat lijkt geen geldige koppelcode."));
    const veranderd = aan !== koppelingAan() || p !== poort() || codeVeranderd;
    ls.set(LS.koppeling, aan);
    ls.set(LS.poort, p);
    if (codeVeranderd) ls.set(LS.koppelcode, code);
    if (veranderd) { koppeling.stempel = null; koppeling.gewijzigd = true; koppeling.status = "onbekend"; renderIndicatoren(); synchroniseer(); }
  });
}

function toonHulp() {
  dialoog({
    titel: _("Uitleg"),
    breed: true,
    tekst: `<h3>${_("Werken met DoDay")}</h3>
      <ul>${[
        "<b>Categorieën</b> werken als projecten: elk met een lijst, een bord en een kalender. Verdeel ze met <i>Sectie toevoegen</i>.",
        "<b>Taak toevoegen:</b> via <i>Taak toevoegen</i>, de + bij een sectie, of <kbd>n</kbd>. Na Enter kun je meteen de volgende typen.",
        "<b>Direct aanpassen:</b> klik in de lijst op een cel (toegewezen, deadline, prioriteit, status) om hem te wijzigen.",
        "<b>Details:</b> klik op een taak voor beschrijving, subtaken en activiteit. Plaats daar reacties; Claude doet dat ook.",
        "<b>Slepen:</b> naar een andere plek, sectie of kolom, naar een categorie of persoon in de zijbalk, of in de kalender naar een andere dag.",
        "<b>Personen:</b> leg een taak bij iemand via de kolom <i>Toegewezen</i>, of sleep hem op een naam onder <i>Personen</i> in de zijbalk.",
        "<b>Toewijzen aan Claude:</b> via de kolom <i>Toegewezen</i>, of sleep de taak op <i>Claude</i> in de zijbalk. Claude pakt die taken eerst op als je vraagt om DoDay-taken af te werken.",
        "<b>Eén taak aan Claude geven:</b> klik op het Claude-sterretje bij een taak (of druk <kbd>c</kbd>) en plak de verwijzing in Claude. Je kunt een taak ook rechtstreeks naar het Claude-venster slepen.",
      ].map((x) => `<li>${_(x)}</li>`).join("")}</ul>
      <h3>${_("Sneltoetsen")}</h3>
      <ul><li><kbd>n</kbd> ${_("nieuwe taak")}</li><li><kbd>c</kbd> ${_("verwijzing voor Claude kopiëren")}</li><li><kbd>/</kbd> ${_("zoeken")}</li><li><kbd>i</kbd> ${_("intro opnieuw afspelen")}</li><li><kbd>Esc</kbd> ${_("paneel of menu sluiten")}</li><li><kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>Enter</kbd> ${_("reactie plaatsen")}</li></ul>
      <h3>${_("Waar staan mijn gegevens?")}</h3>
      <p>${_("Alleen in deze browser (IndexedDB), op dit apparaat. Er gaat niets naar internet. Maak dus regelmatig een back-up: de knop rechtsboven is <span class=\"let-op-tekst\">oranje</span> zodra er wijzigingen zijn die nog niet in een back-up staan en downloadt met één klik een <code>.json</code>. Terugzetten gaat via je avatar rechtsboven → <i>Back-up terugzetten</i>. Is Claude gekoppeld, dan staat er ook een kopie in <code>~/.doday/doday.json</code>.")}</p>`,
    knoppen: [{ label: _("Sluiten"), waarde: "ok", soort: "primair" }],
  });
}

function pasKleurModusToe(modus) {
  if (modus === "auto") localStorage.removeItem(LS.kleurmodus); else localStorage.setItem(LS.kleurmodus, modus);
  const html = document.documentElement;
  if (modus === "licht") html.setAttribute("data-theme", "light");
  else if (modus === "donker") html.setAttribute("data-theme", "dark");
  else html.removeAttribute("data-theme");
}

/* ================= Achtergrondfoto ================= */
let eigenFotoUrl = null;
const achtergrondKeuze = () => ls.get(LS.achtergrond, STANDAARD_ACHTERGROND);
async function pasAchtergrondToe() {
  const keuze = achtergrondKeuze();
  let url = null;
  if (keuze === "eigen") {
    if (!eigenFotoUrl) {
      const blob = await idbGet("achtergrond-eigen").catch(() => null);
      if (blob instanceof Blob) eigenFotoUrl = URL.createObjectURL(blob);
    }
    url = eigenFotoUrl;
  } else if (ACHTERGRONDEN.some((a) => a.id === keuze)) url = `achtergronden/${keuze}.jpg`;
  const html = document.documentElement;
  html.classList.toggle("met-foto", !!url);
  if (url) html.style.setProperty("--foto", `url("${url}")`); else html.style.removeProperty("--foto");
}

/* Eigen foto: verkleind tot max. 2400 px en als JPEG in IndexedDB bewaard (gaat niet mee in back-ups). */
async function kiesEigenFoto(bestand) {
  if (!bestand.type.startsWith("image/")) { toast(_("Kies een afbeelding (jpg, png, webp…).")); return; }
  let blob = bestand;
  try {
    const bmp = await createImageBitmap(bestand);
    const schaal = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * schaal);
    c.height = Math.round(bmp.height * schaal);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    blob = (await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85))) || bestand;
  } catch {}
  try { await idbPut("achtergrond-eigen", blob); }
  catch (e) { toast(_("Foto opslaan mislukt: {fout}", { fout: e.message })); return; }
  if (eigenFotoUrl) URL.revokeObjectURL(eigenFotoUrl);
  eigenFotoUrl = null;
  ls.set(LS.achtergrond, "eigen");
  await pasAchtergrondToe();
  renderPop();
}

function achtergrondKiezer() {
  const k = achtergrondKeuze();
  const gekozen = ACHTERGRONDEN.find((a) => a.id === k);
  return `<div class="pop-label">${_("Achtergrond")}</div>
    <div class="foto-kiezer">
      <button class="foto-optie geen ${k === "geen" ? "aan" : ""}" data-actie="achtergrond" data-waarde="geen" title="${_("Geen foto")}">${_("Geen")}</button>
      ${ACHTERGRONDEN.map((a) => `<button class="foto-optie ${k === a.id ? "aan" : ""}" data-actie="achtergrond" data-waarde="${a.id}" title="${esc(_(a.naam))}" aria-label="${esc(_(a.naam))}" style="background-image:url('achtergronden/${a.id}-klein.jpg')"></button>`).join("")}
      <button class="foto-optie eigen ${k === "eigen" ? "aan" : ""}" data-actie="eigen-foto" title="${_("Eigen foto kiezen")}" ${k === "eigen" && eigenFotoUrl ? `style="background-image:url('${eigenFotoUrl}')"` : ""}>${k === "eigen" && eigenFotoUrl ? "" : `${IC.plus}<span>${_("Eigen")}</span>`}</button>
    </div>
    ${gekozen ? `<div class="foto-credit">${_("Foto: {maker} op Unsplash", { maker: `<a href="${gekozen.url}" target="_blank" rel="noopener noreferrer">${esc(gekozen.maker)}</a>` })}</div>` : k === "eigen" ? `<div class="foto-credit">${_("Eigen foto")} · <button class="link" data-actie="eigen-foto">${_("andere kiezen")}</button></div>` : ""}`;
}

/* Volgorde tussen buren berekenen (drijvende komma; nooit hernummeren nodig). */
function volgordeTussen(lijst, index) {
  const voor = lijst[index - 1], na = lijst[index];
  if (voor && na) return (voor.volgorde + na.volgorde) / 2;
  if (voor) return voor.volgorde + 1;
  if (na) return na.volgorde - 1;
  return 0;
}

/* ================= Tekstvelden in het paneel (met conflictdetectie) ================= */
const tekstTimers = {};
function bewaarTekstVeld(id, veld, waarde, direct = false) {
  clearTimeout(tekstTimers[veld]);
  tekstTimers[veld] = null;
  const doe = () => {
    tekstTimers[veld] = null;
    const t = taakVan(id);
    if (!t) return;
    const schoon = veld === "titel" ? waarde.replace(/\s*\n\s*/g, " ").trim() : waarde;
    if (veld === "titel" && !schoon) return;
    const b = ui.basis[veld];
    if (b && b.id === id && t[veld] !== b.waarde && t[veld] !== schoon) {
      // Intussen elders gewijzigd (Claude of een ander tabblad): niet blind overschrijven.
      const nieuw = t[veld];
      ui.basis[veld] = { id, waarde: nieuw };
      const invoer = $(`#paneel [data-veld="${veld}"]`);
      if (invoer && ui.open === id) { invoer.value = nieuw; pasHoogteAan(invoer); }
      toast(veld === "titel" ? _("De titel is intussen elders gewijzigd; jouw versie is niet opgeslagen.") : _("De beschrijving is intussen elders gewijzigd; jouw versie is niet opgeslagen."),
        { label: _("Toch mijn versie"), doe: () => wijzigTaak(id, { [veld]: schoon }) });
      return;
    }
    ui.basis[veld] = { id, waarde: schoon };
    if (t[veld] !== schoon) wijzigTaak(id, { [veld]: schoon }, { paneel: false });
  };
  if (direct) doe(); else tekstTimers[veld] = setTimeout(doe, 300);
}

function flushTekstVelden() {
  const p = $("#paneel");
  for (const veld of ["titel", "notitie"]) {
    const el = p.querySelector(`[data-veld="${veld}"]`);
    if (el && ui.open && tekstTimers[veld]) bewaarTekstVeld(ui.open, veld, el.value, true);
  }
}

function openTaak(id) {
  if (ui.open && ui.open !== id) { flushTekstVelden(); ui.reactieTekst = ""; }
  ui.open = id;
  ui.pop = null;
  render();
}

/* ================= Gebeurtenissen ================= */
function koppelGebeurtenissen() {
  // Tekenen uitstellen tot na de klik (zie render()).
  document.addEventListener("pointerdown", (e) => { if (e.button === 0) ui.muisOmlaag = true; }, true);
  const losgelaten = () => {
    if (!ui.muisOmlaag) return;
    ui.muisOmlaag = false;
    setTimeout(() => { const w = ui.renderWacht; ui.renderWacht = null; if (w) render(w); }, 0);
  };
  document.addEventListener("pointerup", losgelaten, true);
  document.addEventListener("pointercancel", losgelaten, true);
  document.addEventListener("dragstart", losgelaten, true);

  document.addEventListener("click", (e) => {
    const popAnker = e.target.closest("[data-pop]");
    const inPop = e.target.closest("#laag");
    if (popAnker && !inPop) {
      e.stopPropagation();
      const soort = popAnker.dataset.pop;
      if (ui.pop && ui.pop.soort === soort && ui.pop.id === popAnker.dataset.id) { sluitPop(); return; }
      openPop(soort, popAnker, popAnker.dataset.id);
      return;
    }
    if (!inPop && ui.pop) sluitPop();
    const el = e.target.closest("[data-actie]");
    if (el) doeActie(el, e);
  });

  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.id === "zoek") { ui.zoek = el.value; ui.snel = null; render({ paneel: false }); return; }
    if (el.dataset.snel !== undefined) { ui.snelTekst[el.dataset.snel] = el.value; return; }
    if (el.dataset.hernoem !== undefined && ui.hernoem) { ui.hernoem.tekst = el.value; return; }
    if (el.id === "nieuweSectie" && ui.nieuweSectie) { ui.nieuweSectie.tekst = el.value; return; }
    if (el.id === "reactieInvoer") { ui.reactieTekst = el.value; pasHoogteAan(el); return; }
    if (el.id === "instNaam") { ls.set(LS.naam, el.value); renderZijbalk(); renderIndicatoren(); return; }
    if (el.id === "popDatum") { el.classList.remove("ongeldig"); return; }
    if (el.tagName === "TEXTAREA" && el.dataset.auto !== undefined) pasHoogteAan(el);
    if ((el.dataset.veld === "titel" || el.dataset.veld === "notitie") && ui.open) bewaarTekstVeld(ui.open, el.dataset.veld, el.value);
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.id === "bestandKiezer") { const f = el.files[0]; el.value = ""; if (f) zetBackupTerug(f); return; }
    if (el.id === "fotoKiezer") { const f = el.files[0]; el.value = ""; if (f) kiesEigenFoto(f); return; }
    if (el.dataset.subTitel && ui.open) {
      const t = taakVan(ui.open);
      const titel = el.value.trim();
      if (t) wijzigTaak(t.id, { subtaken: titel ? t.subtaken.map((s) => (s.id === el.dataset.subTitel ? { ...s, titel } : s)) : t.subtaken.filter((s) => s.id !== el.dataset.subTitel) }, { paneel: false });
    }
  });

  document.addEventListener("focusin", (e) => {
    const veld = e.target.dataset?.veld;
    if ((veld === "titel" || veld === "notitie") && ui.open) {
      const t = taakVan(ui.open);
      if (t && !tekstTimers[veld]) ui.basis[veld] = { id: t.id, waarde: t[veld] };
    }
  });

  document.addEventListener("keydown", opToets);

  document.addEventListener("focusout", (e) => {
    const el = e.target;
    if (el.dataset?.snel !== undefined) {
      // Leeg weggeklikt: invoerregel sluiten. Met tekst laten staan, dan raak je niets kwijt.
      const sleutel = el.dataset.snel;
      setTimeout(() => {
        if (ui.snel === sleutel && !(ui.snelTekst[sleutel] || "").trim() && document.activeElement?.dataset?.snel === undefined) { ui.snel = null; render({ paneel: false }); }
      }, 150);
    }
    if (el.dataset?.hernoem !== undefined && !el.dataset.geannuleerd) {
      setTimeout(() => { if (ui.hernoem && document.activeElement?.dataset?.hernoem === undefined) rondHernoemAf(true); }, 0);
    }
    if (el.id === "nieuweSectie") {
      setTimeout(() => {
        if (!ui.nieuweSectie || document.activeElement?.id === "nieuweSectie") return;
        if (ui.nieuweSectie.tekst.trim()) maakNieuweSectie(false); else { ui.nieuweSectie = null; render({ paneel: false }); }
      }, 150);
    }
    const veld = el.dataset?.veld;
    if ((veld === "titel" || veld === "notitie") && ui.open && tekstTimers[veld]) bewaarTekstVeld(ui.open, veld, el.value, true);
  });

  koppelSlepen();

  // Uitklapper sluiten bij scrollen of een andere venstergrootte (hij staat vast op het scherm).
  document.addEventListener("scroll", (e) => { if (ui.pop && !(e.target instanceof Element && e.target.closest("#laag"))) sluitPop(); }, true);
  window.addEventListener("resize", () => sluitPop());
  window.addEventListener("focus", () => synchroniseer());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) synchroniseer(); });
  kanaal?.addEventListener("message", async (e) => {
    if (e.data === "vergrendeld") { location.reload(); return; }
    if (opslag.vergrendeld) return;
    let opgeslagen;
    try { opgeslagen = await leesOpgeslagen(); }
    catch (fout) { if (fout instanceof Vergrendeld) location.reload(); return; }
    if (!opgeslagen) return;
    const samen = samenvoegen(doc, normaliseer(opgeslagen));
    if (!gelijk(samen, doc)) { doc = samen; renderVanBuiten(); }
  });
  // Na middernacht kloppen "Vandaag" en "Te laat" weer.
  let dag = isoDag();
  setInterval(() => { if (isoDag() !== dag) { dag = isoDag(); render({ paneel: false }); } }, 60000);
}

function doeActie(el, e) {
  const a = el.dataset.actie;
  const waarde = el.dataset.waarde;
  const popTaak = ui.pop?.id;
  switch (a) {
    case "weergave": zetWeergave(el.dataset.weergave); break;
    case "layout": ui.layout = waarde; ls.set(LS.layout, waarde); ui.snel = null; ui.nieuweSectie = null; render({ paneel: false }); break;
    case "open":
      if (e.target.closest(".vink")) return;
      openTaak(el.dataset.id);
      break;
    case "vink": e.stopPropagation(); vinkAf(el.dataset.id); break;
    case "claude-kopie": e.stopPropagation(); kopieerVoorClaude(el.dataset.id); break;
    case "sluit-paneel": flushTekstVelden(); ui.open = null; render(); break;
    case "verwijder-taak": verwijderTaak(el.dataset.id); break;
    case "snel": e.stopPropagation(); openSnel(el.dataset.sleutel); break;
    case "nieuwe-taak": sluitPop(); nieuweTaakKnop(); break;
    case "nieuwe-cat": nieuweCategorie(el.dataset.voor); break;
    case "nieuwe-persoon": nieuwePersoon(); break;
    case "hernoem-persoon": startHernoem("persoon", el.dataset.id, el.dataset.plek || "zijbalk"); break;
    case "persoon-weg": verwijderPersoonVraag(el.dataset.id); break;
    case "nieuwe-sectie": ui.pop = null; ui.nieuweSectie = { tekst: "" }; render({ paneel: false }); $("#nieuweSectie")?.focus(); break;
    case "inklap": {
      const s = el.dataset.sleutel;
      if (ui.ingeklapt[s]) delete ui.ingeklapt[s]; else ui.ingeklapt[s] = true;
      ls.set(LS.ingeklapt, ui.ingeklapt);
      render({ paneel: false });
      break;
    }
    case "zijbalk":
      if (matchMedia("(max-width: 760px)").matches) ui.zijbalkOpen = !ui.zijbalkOpen;
      else { ui.zijbalkDicht = !ui.zijbalkDicht; ls.set(LS.zijbalk, ui.zijbalkDicht); }
      render({ paneel: false });
      break;
    case "zijbalk-dicht": ui.zijbalkOpen = false; render({ paneel: false }); break;
    case "start-tab": ui.startTab = waarde; ls.set(LS.startTab, waarde); render({ paneel: false }); break;
    case "kal-maand": ui.kalMaand = maandPlus(ui.kalMaand, Number(el.dataset.delta)); ui.snel = null; render({ paneel: false }); break;
    case "kal-vandaag": ui.kalMaand = isoDag().slice(0, 7); render({ paneel: false }); break;
    case "backup": sluitPop(); maakBackup(); break;
    case "backup-terug": sluitPop(); $("#bestandKiezer").click(); break;
    case "versleuteling": sluitPop(); toonVersleuteling(); break;
    case "koppeling": sluitPop(); toonKoppeling(); break;
    case "hulp": sluitPop(); toonHulp(); break;
    case "kleurmodus": pasKleurModusToe(waarde); renderPop(); break;
    case "taal": zetTaal(waarde); renderSkelet(); render(); break;

    case "achtergrond": ls.set(LS.achtergrond, waarde); pasAchtergrondToe().then(renderPop); break;
    case "eigen-foto": $("#fotoKiezer").click(); break;
    case "hernoem-cat": startHernoem("cat", el.dataset.id, el.dataset.plek || "zijbalk"); break;
    case "hernoem-sectie": startHernoem("sectie", el.dataset.id); break;
    case "cat-kleur": {
      const id = el.dataset.id, kleur = el.dataset.kleur;
      wijzig(() => { const c = catVan(id); if (c) { c.kleur = kleur; c.bijgewerkt = nu(); } }, { paneel: false });
      break;
    }
    case "cat-weg": verwijderCategorie(el.dataset.id); break;
    case "sectie-weg": verwijderSectie(el.dataset.id); break;
    case "sectie-schuif": ui.pop = null; schuifSectie(el.dataset.id, Number(el.dataset.delta)); break;
    case "zet-toegewezen": ui.pop = null; wijzigTaak(popTaak, { toegewezen: waarde || null }); break;
    case "zet-prio": ui.pop = null; wijzigTaak(popTaak, { prioriteit: waarde || null }); break;
    case "zet-status": {
      ui.pop = null;
      const t = taakVan(popTaak);
      if (!t) { renderPop(); break; }
      if (waarde === "klaar" && t.status !== "klaar") vinkAf(t.id);
      else { ui.netAfgerond.delete(t.id); wijzigTaak(t.id, { status: waarde }); }
      break;
    }
    case "zet-cat": ui.pop = null; wijzigTaak(popTaak, { categorieId: waarde || null }); break;
    case "zet-sectie": ui.pop = null; wijzigTaak(popTaak, { sectieId: waarde || null }); break;
    case "zet-deadline": ui.pop = null; wijzigTaak(popTaak, { deadline: waarde || null }); break;
    case "pop-maand": ui.pop.maand = maandPlus(ui.pop.maand, Number(el.dataset.delta)); renderPop(); break;
    case "zet-filter": ui.pop = null; ui.filter = waarde; ui.netAfgerond.clear(); ls.set(LS.filter, waarde); render({ paneel: false }); break;
    case "zet-sorteer": ui.pop = null; ui.sorteer = waarde; ls.set(LS.sorteer, waarde); render({ paneel: false }); break;
    case "zet-groep": ui.pop = null; ui.groep = waarde; ls.set(LS.groep, waarde); render({ paneel: false }); break;
    case "plaats-reactie": plaatsReactie(); break;
    case "reactie-weg": verwijderReactieMetHerstel(el.dataset.id, el.dataset.reactie); break;
    case "sub-vink": {
      const t = taakVan(ui.open);
      if (t) wijzigTaak(t.id, { subtaken: t.subtaken.map((s) => (s.id === el.dataset.sub ? { ...s, klaar: !s.klaar } : s)) });
      break;
    }
    case "sub-weg": {
      const t = taakVan(ui.open);
      if (t) wijzigTaak(t.id, { subtaken: t.subtaken.filter((s) => s.id !== el.dataset.sub) });
      break;
    }
  }
}

function opToets(e) {
  const el = e.target;
  const inVeld = el.matches?.("input, textarea, select, [contenteditable]");
  const enter = e.key === "Enter" && !e.isComposing;
  if (el.dataset?.snel !== undefined) {
    if (enter) { e.preventDefault(); voegSnelToe(el.dataset.snel); }
    else if (e.key === "Escape") { ui.snel = null; render({ paneel: false }); }
    return;
  }
  if (el.dataset?.hernoem !== undefined) {
    if (enter) { e.preventDefault(); rondHernoemAf(true); }
    else if (e.key === "Escape") { el.dataset.geannuleerd = "1"; rondHernoemAf(false); }
    return;
  }
  if (el.id === "nieuweSectie") {
    if (enter) { e.preventDefault(); maakNieuweSectie(true); }
    else if (e.key === "Escape") { ui.nieuweSectie = null; render({ paneel: false }); }
    return;
  }
  if (el.id === "popDatum" && enter) {
    e.preventDefault();
    const d = leesDatum(el.value);
    if (d === null) { el.classList.add("ongeldig"); return; }
    const id = ui.pop?.id;
    ui.pop = null;
    wijzigTaak(id, { deadline: d || null });
    return;
  }
  if (el.id === "popNieuweSectie" && enter) {
    e.preventDefault();
    const naam = el.value.trim();
    const t = taakVan(ui.pop?.id);
    if (!naam || !t || !effCat(t)) return;
    ui.pop = null;
    wijzig(() => { const s = maakSectie(doc, effCat(t), naam); werkTaakBij(taakVan(t.id), { sectieId: s.id }); });
    return;
  }
  if (el.id === "popNieuwePersoon" && enter) {
    e.preventDefault();
    const naam = el.value.trim();
    const t = taakVan(ui.pop?.id);
    if (!naam || !t) return;
    ui.pop = null;
    wijzig(() => { const p = maakPersoon(doc, naam); werkTaakBij(taakVan(t.id), { toegewezen: p.naam }); });
    return;
  }
  if (el.id === "instNaam" && enter) { e.preventDefault(); sluitPop(); render({ paneel: false }); return; }
  if (el.id === "reactieInvoer" && enter && (e.metaKey || e.ctrlKey)) { e.preventDefault(); plaatsReactie(); return; }
  if (el.dataset?.veld === "titel" && enter) { e.preventDefault(); el.blur(); return; }
  if (el.dataset?.subTitel && enter) { e.preventDefault(); el.blur(); return; }
  if (el.id === "subNieuw" && enter) {
    e.preventDefault();
    const titel = el.value.trim();
    const t = taakVan(ui.open);
    if (titel && t) wijzigTaak(t.id, { subtaken: [...t.subtaken, { id: nieuwId(), titel, klaar: false }] });
    return;
  }
  if (el.id === "zoek" && e.key === "Escape") { el.value = ""; ui.zoek = ""; el.blur(); render({ paneel: false }); return; }
  if (e.key === "Escape") {
    if ($("#dialoog").open) return;
    if (sluitPop()) return;
    if (ui.zijbalkOpen) { ui.zijbalkOpen = false; render({ paneel: false }); return; }
    if (ui.open) { flushTekstVelden(); if (inVeld) el.blur(); ui.open = null; render(); }
    return;
  }
  if (inVeld || e.metaKey || e.ctrlKey || e.altKey || $("#dialoog").open) return;
  if ((e.key === "Enter" || e.key === " ") && el.matches?.('[role="button"],[data-actie="open"]')) { e.preventDefault(); el.click(); return; }
  if (e.key === "n") { e.preventDefault(); nieuweTaakKnop(); }
  else if (e.key === "c" && (el.dataset?.taak || ui.open)) { e.preventDefault(); kopieerVoorClaude(el.dataset?.taak || ui.open); }
  else if (e.key === "/") { e.preventDefault(); $("#zoek").focus(); }
  else if (e.key === "i") { e.preventDefault(); speelIntro(); }
}

/* ---------- Slepen (taken en categorieën) ---------- */
function koppelSlepen() {
  let sleep = null; // { soort: "taak"|"cat", id }
  const wisMarkering = () => document.querySelectorAll(".drop-boven,.drop-onder,.drop-eind,.drop-op").forEach((x) => x.classList.remove("drop-boven", "drop-onder", "drop-eind", "drop-op"));
  const groepVan = (id) => ui.groepen.find((g) => g.taken.some((t) => t.id === id));

  document.addEventListener("dragstart", (e) => {
    const taakEl = e.target.closest?.("[data-taak]");
    const catEl = e.target.closest?.("[data-cat-sleep]");
    if (taakEl) { sleep = { soort: "taak", id: taakEl.dataset.taak }; taakEl.classList.add("sleept"); }
    else if (catEl) { sleep = { soort: "cat", id: catEl.dataset.catSleep }; catEl.classList.add("sleept"); }
    else return;
    sluitPop();
    // Buiten DoDay (bijv. in het Claude-venster) komt de verwijzing als tekst aan.
    const t = sleep.soort === "taak" && taakVan(sleep.id);
    e.dataTransfer.effectAllowed = t ? "copyMove" : "move";
    e.dataTransfer.setData("text/plain", t ? claudeVerwijzing(t) : sleep.id);
    if (t && /^https?:$/.test(location.protocol)) e.dataTransfer.setData("text/uri-list", taakLink(t.id));
  });
  document.addEventListener("dragend", () => {
    sleep = null;
    wisMarkering();
    document.querySelectorAll(".sleept").forEach((x) => x.classList.remove("sleept"));
  });

  document.addEventListener("dragover", (e) => {
    if (!sleep) return;
    wisMarkering();
    if (sleep.soort === "cat") {
      const doel = e.target.closest("[data-cat-sleep]");
      if (!doel || doel.dataset.catSleep === sleep.id) return;
      e.preventDefault();
      const r = doel.getBoundingClientRect();
      doel.classList.add(e.clientY < r.top + r.height / 2 ? "drop-boven" : "drop-onder");
      return;
    }
    const claudeDoel = e.target.closest("[data-claude-drop]");
    if (claudeDoel) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; claudeDoel.classList.add("drop-op"); return; }
    const catDoel = e.target.closest("[data-cat-drop], [data-persoon-drop]");
    if (catDoel) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; catDoel.classList.add("drop-op"); return; }
    const zone = e.target.closest("[data-zone]");
    if (!zone) return;
    const groep = ui.groepen.find((g) => g.sleutel === zone.dataset.zone);
    const zelfde = groepVan(sleep.id) === groep;
    if (!groep || (zelfde && !groep.sorteerbaar) || (!zelfde && !groep.nieuw)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const rij = e.target.closest("[data-taak]");
    if (rij && rij.dataset.taak !== sleep.id && groep.sorteerbaar) {
      const r = rij.getBoundingClientRect();
      rij.classList.add(e.clientY < r.top + r.height / 2 ? "drop-boven" : "drop-onder");
    } else zone.classList.add("drop-eind");
  });

  document.addEventListener("drop", (e) => {
    if (!sleep) return;
    e.preventDefault();
    const s = sleep;
    sleep = null;
    wisMarkering();
    if (s.soort === "cat") {
      const doel = e.target.closest("[data-cat-sleep]");
      if (!doel || doel.dataset.catSleep === s.id) return;
      const r = doel.getBoundingClientRect();
      const erna = e.clientY >= r.top + r.height / 2;
      wijzig(() => {
        const cats = actieveCategorieen(doc).filter((c) => c.id !== s.id);
        const i = cats.findIndex((c) => c.id === doel.dataset.catSleep) + (erna ? 1 : 0);
        cats.splice(i, 0, catVan(s.id));
        cats.forEach((c, n) => { if (c.volgorde !== n + 1) { c.volgorde = n + 1; c.bijgewerkt = nu(); } });
      }, { paneel: false });
      return;
    }
    if (e.target.closest("[data-claude-drop]")) {
      const t = taakVan(s.id);
      if (t && t.toegewezen !== CLAUDE) {
        wijzigTaak(s.id, { toegewezen: CLAUDE });
        toast(_("“{titel}” toegewezen aan Claude", { titel: t.titel }), { label: _("Verwijzing kopiëren"), doe: () => kopieerVoorClaude(s.id) });
      }
      return;
    }
    const persoonDoel = e.target.closest("[data-persoon-drop]");
    if (persoonDoel) {
      const p = persoonVan(persoonDoel.dataset.persoonDrop);
      const t = taakVan(s.id);
      if (p && t && t.toegewezen !== p.naam) {
        wijzigTaak(s.id, { toegewezen: p.naam });
        toast(_("“{titel}” ligt nu bij {naam}", { titel: t.titel, naam: p.naam }));
      }
      return;
    }
    const catDoel = e.target.closest("[data-cat-drop]");
    if (catDoel) {
      const catId = catDoel.dataset.catDrop || null;
      const t = taakVan(s.id);
      if (t && effCat(t) !== catId) {
        const inDoel = actieveTaken(doc).filter((x) => effCat(x) === catId);
        wijzigTaak(s.id, { categorieId: catId, volgorde: inDoel.length ? Math.max(...inDoel.map((x) => x.volgorde)) + 1 : 0 });
        toast(_("Verplaatst naar {naam}", { naam: catId ? catVan(catId).naam : _("Zonder categorie") }));
      }
      return;
    }
    const zone = e.target.closest("[data-zone]");
    const groep = zone && ui.groepen.find((x) => x.sleutel === zone.dataset.zone);
    if (!groep) return;
    const velden = {};
    if (groepVan(s.id) !== groep && groep.nieuw) {
      Object.assign(velden, groep.nieuw);
      if (velden.status === "klaar") ui.netAfgerond.delete(s.id);
    }
    if (groep.sorteerbaar) {
      // Alleen open buren tellen: afgeronde taken staan altijd onderaan met een eigen volgorde.
      const lijst = groep.taken.filter((t) => t.id !== s.id && !isAfgerond(t));
      const rij = e.target.closest("[data-taak]");
      let index = lijst.length;
      if (rij && rij.dataset.taak !== s.id) {
        const i = lijst.findIndex((t) => t.id === rij.dataset.taak);
        if (i >= 0) { const r = rij.getBoundingClientRect(); index = i + (e.clientY >= r.top + r.height / 2 ? 1 : 0); }
      }
      velden.volgorde = volgordeTussen(lijst, index);
    }
    if (Object.keys(velden).length) wijzigTaak(s.id, velden);
  });
}

/* ================= Intro (één keer per versie, en op verzoek met i) ================= */
let introSjabloon = null; // kopie van de intro, zodat je hem met i opnieuw kunt afspelen
const introDuur = () => matchMedia("(prefers-reduced-motion: reduce)").matches ? 700 : 2700;

function laatIntroGaan(intro, wachtMs) {
  let klaar = false;
  const weg = () => {
    if (klaar) return;
    klaar = true;
    intro.classList.add("weg");
    setTimeout(() => { intro.remove(); document.documentElement.classList.add("geen-intro"); }, 650);
  };
  const timer = setTimeout(weg, wachtMs);
  intro.addEventListener("click", () => { clearTimeout(timer); weg(); });
}

function sluitIntro() {
  const intro = document.getElementById("intro");
  if (!intro) return;
  intro.title = _("Klik om over te slaan");
  introSjabloon = intro.outerHTML;
  if (document.documentElement.classList.contains("geen-intro")) { intro.remove(); return; }
  ls.set(LS.intro, APP_VERSIE);
  // Minstens de animatie laten uitspelen (gerekend vanaf het laden van de pagina), tenzij je klikt.
  laatIntroGaan(intro, Math.max(0, introDuur() - performance.now()));
}

function speelIntro() {
  if (!introSjabloon || document.getElementById("intro")) return;
  document.body.insertAdjacentHTML("afterbegin", introSjabloon);
  document.documentElement.classList.remove("geen-intro");
  laatIntroGaan(document.getElementById("intro"), introDuur());
}

/* ================= Nieuwe versie: alles vers laden ================= */
/* Bij een nieuwe release (versie.json op de server wijkt af van APP_VERSIE) gooien we alle caches en de
   service worker weg, halen de app-bestanden opnieuw op en herladen. De taken staan in IndexedDB en blijven. */
const APP_BESTANDEN = ["./", "index.html", "vooraf.js", "styles.css", "app.js", "model.js", "kluis.js", "i18n.js", "sw.js", "manifest.webmanifest"];

async function serverVersie() {
  if (location.protocol === "file:") return null;
  try {
    const r = await fetch(`versie.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    return String((await r.json()).versie || "") || null;
  } catch { return null; }
}

async function laadVers(versie) {
  // Eén poging per versie per tabblad: als de server nog even oude bestanden geeft, geen herlaadlus.
  try { sessionStorage.setItem(SS_HERLADEN, versie); } catch {}
  await bewaar();
  // Alleen wat van DoDay is: andere apps op dezelfde origin laten we met rust.
  const scope = new URL("./", location.href).href;
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) || [];
    await Promise.all(regs.filter((r) => r.scope.startsWith(scope)).map((r) => r.unregister()));
  } catch {}
  try { await Promise.all((await caches.keys()).filter((k) => k.startsWith("doday")).map((k) => caches.delete(k))); } catch {}
  // cache "reload" haalt elk bestand vers op en vervangt meteen de kopie in de HTTP-cache van de browser.
  await Promise.all(APP_BESTANDEN.map((b) => fetch(b, { cache: "reload" }).catch(() => {})));
  location.reload();
}

function wordtBewerkt() {
  const a = document.activeElement;
  return !!(a && (a.matches("input, textarea, select") || a.isContentEditable)) || !!$("#dialoog")?.open;
}

/* opStart: bij het openen meteen vers laden. Later (tabblad weer zichtbaar, elk half uur) alleen als je niet
   midden in iets zit; anders een melding met een knop. */
async function controleerVersie(opStart = false) {
  const versie = await serverVersie();
  if (!versie || versie === APP_VERSIE) return false;
  let alGeprobeerd = null;
  try { alGeprobeerd = sessionStorage.getItem(SS_HERLADEN); } catch {}
  if (alGeprobeerd === versie) return false;
  if (opStart || !wordtBewerkt()) { await laadVers(versie); return true; }
  if (!ui.versieGemeld) {
    ui.versieGemeld = true;
    toast(_("Er is een nieuwe versie van DoDay ({versie}).", { versie }), { label: _("Nu laden"), doe: () => laadVers(versie) });
  }
  return false;
}

/* ================= Opstarten ================= */
async function start() {
  document.getElementById("app").innerHTML = `
    <header class="topbar" id="topbar"></header>
    <div class="werkvlak">
      <div class="zijbalk-scherm" data-actie="zijbalk-dicht"></div>
      <nav class="zijbalk" id="zijbalk"></nav>
      <main class="hoofd"><div class="hoofd-kop" id="hoofdKop"></div><div class="hoofd-inhoud" id="hoofdInhoud"></div></main>
      <aside class="paneel" id="paneel"></aside>
    </div>
    <div id="laag"></div>
    <div class="toasts" id="toasts" aria-live="polite"></div>
    <dialog id="dialoog"></dialog>
    <input type="file" id="bestandKiezer" accept=".json,application/json" hidden>
    <input type="file" id="fotoKiezer" accept="image/*" hidden>`;
  renderSkelet();
  try {
    const record = await idbGet("document");
    let opgeslagen = null;
    if (isVersleuteld(record)) {
      try { opgeslagen = await ontsleutelRecord(record); }
      catch (e) { if (!(e instanceof Vergrendeld)) throw e; opgeslagen = await ontgrendel(record); }
    } else opgeslagen = record;
    if (opgeslagen) doc = normaliseer(opgeslagen);
  } catch (e) {
    toast(_("Kon de opgeslagen taken niet lezen: {fout}", { fout: e.message }));

  }
  navigator.storage?.persist?.();
  pasAchtergrondToe();
  koppelGebeurtenissen();
  render();
  sluitIntro();
  openUitHash();
  window.addEventListener("hashchange", openUitHash);
  synchroniseer();
  if (await controleerVersie(true)) return;
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") controleerVersie(); });
  setInterval(() => controleerVersie(), 30 * 60 * 1000);
}

start();
