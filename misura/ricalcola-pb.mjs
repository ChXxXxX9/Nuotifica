// Una volta sola: chiede "Rileggi la gara" (con PB e SB ricalcolati) per le gare lette dal 1° novembre.
// Scrive solo i lavori (li esegue il controllore); nell'esito solo il numero.
import { writeFileSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore, comeData } from '../controller/src/firestore.js';

const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);
const live = await db.leggi('meta/live');
const gare = Object.entries(live?.gare ?? {}).filter(([, g]) => g.dal >= '2026-11-01' && g.tipo !== 'naz');
let n = 0;
for (const [id] of gare) {
  const percorso = `lavori/pb-${id}`.slice(0, 400);
  if (await db.leggi(percorso)) continue;
  await db.scrivi(percorso, { tipo: 'gara', gara: id, stato: 'da-fare', creato: comeData(new Date().toISOString()) });
  n++;
}
writeFileSync(`${process.argv[2]}/ricalcola.txt`, `gare dal 1/11: ${gare.length}, lavori scritti: ${n}\n`);
console.log(`Lavori scritti: ${n}.`);
