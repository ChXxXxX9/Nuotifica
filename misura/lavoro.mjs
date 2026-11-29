// Una volta sola (29/11/2026): "Rileggi la gara" per la gara di oggi con più concentramenti, così il
// controllore riscrive subito l'elenco delle gare con una carta per concentramento.
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore, comeData } from '../controller/src/firestore.js';

const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);
await db.scrivi('lavori/concentramenti-2911', {
  tipo: 'gara', gara: 'l20261128-1-prova-regionale-di-categoria-2026-f263a8', stato: 'da-fare', creato: comeData(new Date().toISOString()),
});
console.log('Lavoro in coda.');
