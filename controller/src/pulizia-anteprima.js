// Una volta sola (29/11/2026): cancella privato/anteprimaIndice, l'anteprima dell'Indice Cloro tolta dall'Admin.
// Conteneva nomi di atleti: non serve più. Nel log solo "c'era / non c'era".
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from './google.js';
import { creaFirestore } from './firestore.js';

const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);
const prima = await db.leggi('privato/anteprimaIndice');
if (prima) await db.elimina('privato/anteprimaIndice');
const dopo = await db.leggi('privato/anteprimaIndice');
console.log(`::notice title=Pulizia::Anteprima dell'indice ${prima ? 'trovata e cancellata' : 'già assente'}; adesso ${dopo ? 'C\'È ANCORA' : 'non c\'è più'}.`);
if (dopo) process.exit(1);
