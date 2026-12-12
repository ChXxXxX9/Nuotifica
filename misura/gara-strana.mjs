// Tempi strani in una gara (sola lettura): righe con un tempo molto più veloce del solito per la gara.
// Nei log solo numeri; i dettagli escono cifrati.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';

const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);
const live = await db.leggi('meta/live');
const gare = Object.entries(live?.gare ?? {}).filter(([, g]) => g.dal >= '2026-12-01');
const esito = [];
let strane = 0;
let tutte = 0;
for (const [id, g] of gare) {
  const docs = await db.elenca(`gare/${id}/categorie`).catch(() => []);
  for (const d of docs) {
    for (const ev of d.eventi ?? []) {
      const metri = Number(String(ev.c).replace(/^\d+x/, '').match(/\d+/)?.[0] ?? 0);
      for (const b of ev.b ?? []) {
        for (const r of b.r ?? []) {
          if (!r.t) continue;
          tutte++;
          // Più veloce di 1 secondo ogni 10 metri: impossibile.
          if (metri && r.t < metri * 100 * 0.9) {
            strane++;
            esito.push({ gara: id, nome: g.nome, cat: d.cat, c: ev.c, t: r.t, b: b.n, tu: b.tu, d: b.d, k: r.k, n: r.n, sp: r.sp?.slice?.(0, 3), b2: r.b, x: r.x });
          }
        }
      }
    }
  }
}
writeFileSync(`${cartella}/strane.json`, JSON.stringify({ gare: gare.map(([id, g]) => ({ id, ...g })), esito }, null, 1));
console.log(`Gare dal 1/12: ${gare.length}; tempi: ${tutte}; tempi impossibili: ${strane}.`);
