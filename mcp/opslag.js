/* De kopie van de takenlijst waar de MCP-server mee werkt.

   De echte gegevens staan in de browser (IndexedDB). Dit bestand is
   alleen de brievenbus tussen Claude en die browser: de MCP-server leest en schrijft hier, en
   zodra DoDay open staat synchroniseert de pagina via de brug (brug.js) met dit bestand.
   Map: $DODAY_MAP of ~/.doday */

import fs from "node:fs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { leegDocument, normaliseer, gelijk } from "../model.js";

export const MAP = process.env.DODAY_MAP || path.join(os.homedir(), ".doday");
export const BESTAND = path.join(MAP, "doday.json");
const SLOT = BESTAND + ".lock";
export const CODE_BESTAND = path.join(MAP, "koppelcode");

/* Koppelcode: een geheim dat alleen in ~/.doday staat (en in de browser waar je hem invult). De brug
   geeft de takenlijst alleen aan wie hem meestuurt, zodat een andere pagina op je computer er niet bij kan. */
const geldigeCode = (c) => /^[A-Za-z0-9_-]{20,64}$/.test(c);
export function koppelcode({ vernieuw = false } = {}) {
  if (!vernieuw) {
    try { const c = fs.readFileSync(CODE_BESTAND, "utf8").trim(); if (geldigeCode(c)) return c; } catch {}
  }
  fs.mkdirSync(MAP, { recursive: true, mode: 0o700 });
  const code = randomBytes(24).toString("base64url");
  const tijdelijk = `${CODE_BESTAND}.tmp-${process.pid}`;
  fs.writeFileSync(tijdelijk, code + "\n", { mode: 0o600 });
  fs.renameSync(tijdelijk, CODE_BESTAND);
  return code;
}
export function codeKlopt(gegeven) {
  if (typeof gegeven !== "string" || !geldigeCode(gegeven)) return false;
  const a = Buffer.from(gegeven), b = Buffer.from(koppelcode());
  return a.length === b.length && timingSafeEqual(a, b);
}

export function lees() {
  let tekst;
  try {
    tekst = fs.readFileSync(BESTAND, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return leegDocument();
    throw e;
  }
  try {
    return normaliseer(JSON.parse(tekst));
  } catch (e) {
    // Nooit een onleesbaar bestand overschrijven: eerst opzijzetten.
    const opzij = `${BESTAND}.onleesbaar-${Date.now()}`;
    fs.renameSync(BESTAND, opzij);
    process.stderr.write(`DoDay: ${BESTAND} was onleesbaar (${e.message}); verplaatst naar ${opzij}\n`);
    return leegDocument();
  }
}

function schrijf(doc) {
  fs.mkdirSync(MAP, { recursive: true, mode: 0o700 });
  const tijdelijk = `${BESTAND}.tmp-${process.pid}`;
  fs.writeFileSync(tijdelijk, JSON.stringify(doc, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tijdelijk, BESTAND); // atomair: een lezer ziet nooit een half bestand
}

const wacht = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/* Slot (lockfile) tussen MCP-server en brug (twee of meer processen).
   - Het slotbestand bevat {"pid","tijd","sleutel"} van de eigenaar.
   - Een slot is achtergelaten ("oud") als het ouder is dan SLOT_OUD_MS of als het proces dat het
     schreef niet meer bestaat. Wachten duurt maximaal SLOT_WACHT_MS (ruim boven SLOT_OUD_MS, zodat
     een achtergelaten slot altijd binnen de wachttijd wordt overgenomen).
   - Overnemen gaat atomair: het oude slotbestand wordt eerst hernoemd naar een unieke naam. Maar één
     proces kan dat winnen; daarna wordt gecontroleerd of we echt het oude slot te pakken hebben (en
     niet een vers slot van een ander proces dat er net tussendoor kwam; dat wordt dan teruggezet).
     Daarna gewoon opnieuw proberen met 'wx', dus ook dan krijgt maar één proces het slot. */
export const SLOT_OUD_MS = 5000;
export const SLOT_WACHT_MS = 8000;

function leesSlot(bestand) {
  try {
    const tekst = fs.readFileSync(bestand, "utf8");
    let info = null;
    try { info = JSON.parse(tekst); } catch {}
    const mtime = fs.statSync(bestand).mtimeMs;
    return { tekst, info, mtime };
  } catch {
    return null; // weg (of net weg)
  }
}

function procesLeeft(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true; // onbekend: niet op gokken
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

function isOud(slot, nuMs = Date.now()) {
  const tijd = Number.isFinite(slot.info?.tijd) ? slot.info.tijd : slot.mtime;
  if (nuMs - tijd > SLOT_OUD_MS) return true;
  // Vers slot van een dood proces (gecrasht); een leeg bestand (net aangemaakt) is nooit dood.
  return !!slot.info && !procesLeeft(slot.info.pid);
}

/* Probeert een oud slot atomair over te nemen. Geeft true als het oude slot weg is. */
function neemOudSlotOver() {
  const opzij = `${SLOT}.oud-${process.pid}-${Math.random().toString(36).slice(2)}`;
  try {
    fs.renameSync(SLOT, opzij);
  } catch {
    return false; // een ander was ons voor (of het slot is net vrijgegeven)
  }
  const gepakt = leesSlot(opzij);
  if (gepakt && !isOud(gepakt)) {
    // Mis: tussen kijken en hernoemen heeft iemand een nieuw slot gemaakt. Terugzetten
    // (link faalt als er intussen wéér een slot staat; dan houdt die het slot).
    try { fs.linkSync(opzij, SLOT); } catch {}
    fs.rmSync(opzij, { force: true });
    return false;
  }
  fs.rmSync(opzij, { force: true });
  return true;
}

function pakSlot() {
  fs.mkdirSync(MAP, { recursive: true, mode: 0o700 });
  const sleutel = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const tot = Date.now() + SLOT_WACHT_MS;
  for (;;) {
    let fd;
    try {
      fd = fs.openSync(SLOT, "wx", 0o600);
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const slot = leesSlot(SLOT);
      if (slot && isOud(slot) && neemOudSlotOver()) continue; // meteen opnieuw proberen
      if (Date.now() > tot) throw new Error("DoDay-bestand is bezet; probeer het zo opnieuw.");
      wacht(10 + Math.floor(Math.random() * 15));
      continue;
    }
    try {
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, tijd: Date.now(), sleutel }));
    } finally {
      fs.closeSync(fd);
    }
    return sleutel;
  }
}

function geefSlotVrij(sleutel) {
  // Alleen ons eigen slot weghalen (is het als "oud" overgenomen, dan is het niet meer van ons).
  const slot = leesSlot(SLOT);
  if (slot?.info?.sleutel === sleutel) fs.rmSync(SLOT, { force: true });
}

function metSlot(fn) {
  const sleutel = pakSlot();
  try {
    return fn();
  } finally {
    geefSlotVrij(sleutel);
  }
}

/* fn krijgt het document, mag het aanpassen en geeft een resultaat terug.
   Er wordt alleen geschreven als het document echt veranderd is.
   Geeft { resultaat, document, stempel } terug: document is de (genormaliseerde) stand die nu in
   het bestand staat; de stempel is bepaald terwijl het slot nog vastzat, dus hoort
   precies bij de inhoud die na deze wijziging in het bestand staat. */
export function wijzigMetStempel(fn) {
  return metSlot(() => {
    const doc = lees();
    const voor = JSON.stringify(doc);
    const resultaat = fn(doc);
    const na = normaliseer(doc);
    if (JSON.stringify(na) !== voor) schrijf(na);
    return { resultaat, document: na, stempel: stempel() };
  });
}

/* Als wijzigMetStempel, maar geeft alleen het resultaat van fn terug. */
export function wijzig(fn) {
  return wijzigMetStempel(fn).resultaat;
}

const hash = (bytes) => createHash("sha1").update(bytes).digest("hex").slice(0, 20);

/* Herkenningsteken van de huidige inhoud van het bestand (hash van de bytes); verandert bij elke
   inhoudelijke wijziging, ook als de grootte gelijk blijft. "0" als er nog geen bestand is. */
export function stempel() {
  try {
    return hash(fs.readFileSync(BESTAND));
  } catch {
    return "0";
  }
}

/* Document en stempel uit één en dezelfde leesactie, zodat ze zeker bij elkaar horen. */
export function leesMetStempel() {
  let bytes;
  try {
    bytes = fs.readFileSync(BESTAND);
  } catch (e) {
    if (e.code === "ENOENT") return { document: leegDocument(), stempel: "0" };
    throw e;
  }
  try {
    return { document: normaliseer(JSON.parse(bytes.toString("utf8"))), stempel: hash(bytes) };
  } catch {
    return { document: lees(), stempel: stempel() }; // lees() zet een onleesbaar bestand opzij
  }
}

export { gelijk };
