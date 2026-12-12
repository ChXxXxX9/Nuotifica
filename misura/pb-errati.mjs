// PB sbagliati segnalati da Christian (due atlete, 200 SL): da dove viene il tempo sbagliato? Sola lettura.
// Gli atleti si riconoscono da un'impronta della chiave (niente nomi nel codice). Nei log solo numeri.
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';
import { trovaUrlRtdb, creaRtdb } from '../controller/src/rtdb.js';
import { leggiAtletaItalia } from '../controller/src/dati-italia.js';

const IMPRONTE = ['14a98f8baf6e87d9a2de', '3f81b02ca16a44790511'];
const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const chiama = creaClientGoogle(creaGestoreToken(account));
const db = creaFirestore(chiama, account.project_id);
const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
const impronta = (k) => createHash('sha256').update(k.replace(/-\d{4}$/, '')).digest('hex').slice(0, 20);
// Chiavi candidate: atleti delle gare in diretta e delle gare d'Italia lette da ottobre.
const chiavi = new Set();
const live = (await db.leggi('meta/live')) ?? {};
const italia = (await db.leggi('meta/italia')) ?? {};
const gare = [
  ...Object.entries(live.gare ?? {}).filter(([, g]) => g.dal >= '2026-10-01').map(([id]) => id),
  ...Object.entries(italia.fatte ?? {}).filter(([id, f]) => !String(f).startsWith('errore') && (italia.gare?.[id]?.al ?? '') >= '2026-10-01').map(([id]) => id),
];
const righeGara = [];
for (const id of gare) {
  const docs = await db.elenca(`gare/${id}/categorie`).catch(() => []);
  for (const d of docs) {
    for (const ev of d.eventi ?? []) {
      for (const b of ev.b ?? []) {
        for (const r of b.r ?? []) {
          if (!r.k) continue;
          chiavi.add(r.k);
          if (IMPRONTE.includes(impronta(r.k)) && ev.c === '200SL') righeGara.push({ gara: id, cat: d.cat, sede: d.sede, b: b.n, tu: b.tu, d: b.d, ...r, sp: undefined });
        }
      }
    }
  }
}
const trovati = [...chiavi].filter((k) => IMPRONTE.includes(impronta(k)));
const uscita = { gare: gare.length, chiavi: chiavi.size, trovati: trovati.length, atleti: [] };
for (const k of trovati) {
  const scheda = await db.leggi(`atleti/${k}`);
  const it = leggiAtletaItalia(await rtdb.leggi(`a/${k}`).catch(() => null));
  const st = await rtdb.leggi(`st/${k}`).catch(() => null);
  const primati = {};
  for (const v of [25, 50]) primati[v] = (await db.leggi(`primati/${v}-200SL-F`))?.atleti?.[k] ?? null;
  uscita.atleti.push({
    k,
    scheda200: (scheda?.r ?? []).filter((x) => x.c === '200SL').map((x) => ({ ...x, sp: undefined })),
    italia200: (it?.r ?? []).filter((x) => x.c === '200SL'),
    storico200: st ? Object.fromEntries(Object.entries(st).filter(([c]) => /200SL/i.test(c))) : null,
    primati,
    righeGara: righeGara.filter((r) => r.k === k),
  });
}
writeFileSync(`${cartella}/pb-errati.json`, JSON.stringify(uscita, null, 1));
console.log(`Gare: ${uscita.gare}; atleti: ${uscita.chiavi}; trovati: ${uscita.trovati}.`);
