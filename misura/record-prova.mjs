// Prova del giro dei record sui dati veri: legge le liste, abbina gli atleti e scrive record/attuali
// (che l'app non può ancora leggere: la regola arriva con la pubblicazione). Nessuna notifica.
// Nei log solo numeri; il documento esce solo cifrato.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';
import { trovaUrlRtdb, creaRtdb } from '../controller/src/rtdb.js';
import { scarica, leggiFonti } from '../controller/src/fonti.js';
import { caricaPrivato, eNascosto, NASCOSTI } from '../controller/src/nascosti.js';
import { giroRecord, DOC_RECORD } from '../controller/src/record.js';

const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const chiama = creaClientGoogle(creaGestoreToken(account));
const db = creaFirestore(chiama, account.project_id);
const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
await caricaPrivato(db);
const fonti = leggiFonti(process.env.FONTI_RECORD);
// Una volta: le liste internazionali della vasca da 25, lette la prima volta con il codice di prima,
// si tolgono e si rileggono come liste nuove (senza record "nuovi").
const vecchio = await db.leggi(DOC_RECORD);
if (vecchio?.r?.length) {
  const r = vecchio.r.filter((x) => !(Number(x.v) === 25 && x.tipo !== 'italiano'));
  if (r.length !== vecchio.r.length) await db.aggiorna(DOC_RECORD, { r });
}
const esito = await giroRecord({
  db, rtdb, fonti, scarica, invio: null, sito: '', adesso: new Date().toISOString(), eNascosto, forza: true,
  nomiNascosti: [...NASCOSTI.entries()].map(([k, x]) => x?.n || k.replace(/-\d{4}$/, '').replace(/-/g, ' ')),
  log: () => {},
});
const doc = await db.leggi(DOC_RECORD);
writeFileSync(`${cartella}/record-giro.json`, JSON.stringify({ esito, doc }, null, 1));
const perLista = {};
for (const r of doc?.r ?? []) perLista[`${r.tipo}-${r.cat}-${r.sx}-${r.v}`] = (perLista[`${r.tipo}-${r.cat}-${r.sx}-${r.v}`] ?? 0) + 1;
writeFileSync(`${cartella}/record.txt`, `${JSON.stringify(esito)}\n${JSON.stringify(perLista)}\n`);
console.log(`Record: ${esito.record}, liste ${esito.liste}, non lette ${esito.nonLette}, abbinati ${esito.abbinati} su ${esito.provati}.`);
