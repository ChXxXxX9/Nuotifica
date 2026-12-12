// Controllo dei tempi da record in attesa (solo lettura). Nei log solo numeri; il resto esce cifrato.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';

const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);
const doc = await db.leggi('record/attuali');
const live = await db.leggi('meta/live');
const ids = new Set((doc?.attesa ?? []).map((a) => a.id));
const gare = Object.fromEntries(Object.entries(live?.gare ?? {}).filter(([id]) => (doc?.attesa ?? []).some((a) => a.g === id)));
writeFileSync(`${cartella}/attesa.json`, JSON.stringify({
  attesa: doc?.attesa ?? [], record: (doc?.r ?? []).filter((r) => ids.has(r.id)), gare,
  recenti: (doc?.r ?? []).filter((r) => r.visto >= '2026-12-01'),
}, null, 1));
console.log(`In attesa: ${(doc?.attesa ?? []).length}.`);
