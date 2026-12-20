// Riparazione (una tantum): "Ultime gare" delle squadre (sqg/sqgi) dalle gare già lette di questa stagione
// (documenti delle categorie in Firestore). Nei log solo numeri.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { trovaUrlRtdb, creaRtdb } from '../controller/src/rtdb.js';
import { creaFirestore } from '../controller/src/firestore.js';
import { rigaGaraSquadra } from '../controller/src/dati-italia.js';
import { salvaStaffette } from '../controller/src/avvisi-squadre.js';

const DAL = '2026-09-01';
const MAX_LETTURE = 6000;
const uscita = process.argv[2] ?? 'esiti';
mkdirSync(uscita, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const chiama = creaClientGoogle(creaGestoreToken(account));
const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
const db = creaFirestore(chiama, account.project_id);

const elenco = new Map();
for (const m of ['meta/gare-diretta', 'meta/gare-italia']) {
  for (const g of (await db.leggi(m))?.gare ?? []) if (g?.id && (g.al ?? g.dal ?? '') >= DAL) elenco.set(g.id, g);
}
const ids = [...elenco.keys()];
const gareDoc = await db.leggiTanti(ids.map((id) => `gare/${id}`));
const risultati = [];
let lette = 0;
let saltate = 0;
for (const id of ids.sort((a, b) => (elenco.get(b).dal ?? '').localeCompare(elenco.get(a).dal ?? ''))) {
  const voce = elenco.get(id);
  const gara = gareDoc.get(`gare/${id}`);
  if (!gara?.categorie?.length) continue;
  const percorsi = gara.categorie.flatMap((c) => c.docs ?? []).map((d) => `gare/${id}/categorie/${d}`);
  if (db.conta.letture + percorsi.length > MAX_LETTURE) {
    saltate++;
    continue;
  }
  lette++;
  for (const [p, doc] of await db.leggiTanti(percorsi)) {
    if (!doc?.eventi) continue;
    for (const ev of doc.eventi) {
      if (/^\d+x/i.test(ev.c ?? '')) continue;
      for (const b of ev.b ?? []) {
        for (const r of b.r ?? []) {
          if (!r.k || !r.t || !r.s) continue;
          risultati.push({
            squadra: r.s,
            gara: id,
            info: {
              nome: gara.nome ?? voce.nome, luogo: gara.luogo ?? voce.luogo, dal: gara.dal ?? voce.dal, al: gara.al ?? voce.al,
            },
            voce: rigaGaraSquadra({
              g: id, z: doc.sede ?? b.sede ?? '', k: r.k, n: r.n, y: r.y, c: ev.c, cat: doc.cat ?? p.split('~').pop(), sx: doc.sx, t: r.t, d: b.d ?? gara.dal, v: gara.vasca,
            }),
          });
        }
      }
    }
  }
}
const scritte = await salvaStaffette({ db, rtdb, risultati });
const riassunto = `Gare in elenco: ${elenco.size}. Lette: ${lette}. Saltate per il tetto: ${saltate}. Letture Firestore: ${db.conta.letture}. Righe: ${risultati.length}. Voci scritte: ${scritte}.`;
writeFileSync(`${uscita}/riassunto.txt`, riassunto);
console.log(riassunto);
