/* DoDay — opslag in de browser: IndexedDB (database "doday", store "data"), het slot over tabbladen heen,
   en het (ont)sleutelen van het document met de sleutel van dit apparaat (zie kluis.js).
   Sleutels in de store: "document", "apparaatsleutel" en "achtergrond-eigen". */
import { ontsleutel, isVersleuteld, FoutWachtwoord } from "./kluis.js";

let dbBelofte;
export function db() {
  dbBelofte ??= new Promise((ok, fout) => {
    const r = indexedDB.open("doday", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("data");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fout(r.error);
  });
  return dbBelofte;
}
export async function idbGet(sleutel) {
  const d = await db();
  return new Promise((ok, fout) => { const r = d.transaction("data").objectStore("data").get(sleutel); r.onsuccess = () => ok(r.result); r.onerror = () => fout(r.error); });
}
export async function idbPut(sleutel, waarde) {
  const d = await db();
  return new Promise((ok, fout) => { const tx = d.transaction("data", "readwrite"); tx.objectStore("data").put(waarde, sleutel); tx.oncomplete = () => ok(); tx.onerror = () => fout(tx.error); });
}
export async function idbWeg(sleutel) {
  const d = await db();
  return new Promise((ok, fout) => { const tx = d.transaction("data", "readwrite"); tx.objectStore("data").delete(sleutel); tx.oncomplete = () => ok(); tx.onerror = () => fout(tx.error); });
}
export const kanaal = "BroadcastChannel" in window ? new BroadcastChannel("doday") : null;

/* Versleuteling (zie kluis.js). Of het document versleuteld is, volgt uit wat er opgeslagen staat; de
   sleutel van dit apparaat staat onder "apparaatsleutel" (niet exporteerbaar). */
export const opslag = { sleutel: null, kluis: null, vergrendeld: false };
export const versleutelingAan = () => !!opslag.kluis;
export class Vergrendeld extends Error {}

/* Eén schrijver tegelijk, over alle tabbladen heen (ontsleutelen kan niet binnen één IndexedDB-transactie). */
export const metSlot = (fn) => (navigator.locks ? navigator.locks.request("doday-opslag", fn) : fn());

export async function ontsleutelRecord(r) {
  opslag.kluis = r.kluis;
  for (const vers of [false, true]) {
    if (vers || !opslag.sleutel) opslag.sleutel = (await idbGet("apparaatsleutel").catch(() => null)) || null;
    if (!opslag.sleutel) throw new Vergrendeld();
    try { return await ontsleutel(opslag.sleutel, r); } catch (e) { if (!(e instanceof FoutWachtwoord)) throw e; }
  }
  throw new Vergrendeld();
}

/* Het opgeslagen document, ontsleuteld als dat nodig is (null als er niets staat). */
export async function leesOpgeslagen() {
  const r = await idbGet("document");
  if (!r) { opslag.kluis = null; return null; }
  if (isVersleuteld(r)) return ontsleutelRecord(r);
  opslag.kluis = null;
  return r;
}
