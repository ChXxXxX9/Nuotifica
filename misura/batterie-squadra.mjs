// Indagine (una tantum): atleti di una squadra nella stagione in corso, solo Categoria, con l'Indice Cloro
// della stagione senza bonus età (e, per confronto, con). Esiti cifrati; nei log solo numeri.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { trovaUrlRtdb, creaRtdb } from '../controller/src/rtdb.js';
import { creaFirestore } from '../controller/src/firestore.js';
import { leggiRiassuntoSquadra, leggiAtletaItalia } from '../controller/src/dati-italia.js';
import { leggiIndice, bonusDi } from '../controller/src/indice-dati.js';
import { indiceStagione, etaStagione, eCategoriaIndice } from '../controller/src/indice-cloro.js';
import { caricaPrivato, eNascosto } from '../controller/src/nascosti.js';

const SQUADRA = 'vita-ssd';
const uscita = process.argv[2] ?? 'esiti';
mkdirSync(uscita, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const chiama = creaClientGoogle(creaGestoreToken(account));
const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
const db = creaFirestore(chiama, account.project_id);
await caricaPrivato(db);

const sq = leggiRiassuntoSquadra(await rtdb.leggi(`sqx/${SQUADRA}`));
const st = [...sq.st].sort().reverse()[0];
const indice = await leggiIndice(rtdb);
const bonus = bonusDi(indice, st);
const membri = sq.m.map((riga) => {
  const [k, n, y, sx, da, a] = riga.split('|');
  return { k, n, y: Number(y), sx, da, a };
}).filter((x) => x.a === st && !eNascosto(x.k));
const atleti = [];
let esordienti = 0;
let senzaTempi = 0;
for (const m of membri) {
  if (!eCategoriaIndice(m.sx, etaStagione(m.y, st))) { esordienti++; continue; }
  const a = leggiAtletaItalia(await rtdb.leggi(`a/${m.k}`));
  const tempi = (a?.r ?? []).filter((x) => x.i.startsWith(`i${st}-`) && x.tp !== 'p' && x.t > 0).map((x) => ({ c: x.c, v: x.v, t: x.t }));
  if (!tempi.length) { senzaTempi++; continue; }
  const senza = indiceStagione(tempi, { sx: m.sx, y: m.y }, st, indice.rif, {});
  const con = indiceStagione(tempi, { sx: m.sx, y: m.y }, st, indice.rif, bonus);
  atleti.push({
    k: m.k, n: m.n, y: m.y, sx: m.sx, senza, con, gare: tempi.length,
  });
}
writeFileSync(`${uscita}/batterie.json`, JSON.stringify({ squadra: sq.n, st, atleti }, null, 1));
console.log(`Stagione ${st}. Componenti della stagione: ${membri.length}. Esordienti: ${esordienti}. Senza tempi: ${senzaTempi}. Di Categoria con indice: ${atleti.length} (M ${atleti.filter((x) => x.sx === 'M').length}, F ${atleti.filter((x) => x.sx === 'F').length}).`);
