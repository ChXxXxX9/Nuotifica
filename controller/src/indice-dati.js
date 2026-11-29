// Riferimenti del nuovo Indice Cloro nel Realtime Database (li calcola il workflow "Indice Cloro",
// src/riferimenti-indice.js, una volta a stagione). Solo numeri, nessun nome.
//   ic/rif          testo JSON: il documento per la stagione in corso (D, G, S, Z di tutte le stagioni, B)
//   ic/b/s{st}      testo JSON: i bonus età della stagione conclusa {st} ({ "sesso|gara": [bonus dai 9 ai 30 anni] })
//   ic/v            "{ultima stagione conclusa}|{impronta}": l'app riscarica ic/rif solo quando cambia
// Qui c'è solo la lettura per il controllore (classifiche della notte e riassunti delle squadre).
import { bonusStagione } from './indice-cloro.js';

const json = (x) => {
  if (x == null) return null;
  try {
    return typeof x === 'string' ? JSON.parse(x) : x;
  } catch {
    return null;
  }
};

/** { rif, bonus: { [stagione]: B } } oppure null se i riferimenti non ci sono ancora. */
export async function leggiIndice(rtdb) {
  if (!rtdb) return null;
  const [rif, b] = await Promise.all([rtdb.leggi('ic/rif'), rtdb.leggi('ic/b')]);
  const doc = json(rif);
  if (!doc?.G || !doc?.B) return null;
  const bonus = {};
  for (const [k, x] of Object.entries(b ?? {})) {
    const m = k.match(/^s(\d{4})$/);
    const B = json(x);
    if (m && B) bonus[m[1]] = B;
  }
  return { rif: doc, bonus };
}

/** I bonus età da usare per la stagione `st`. */
export const bonusDi = (indice, st) => (indice ? bonusStagione(indice.rif, st, indice.bonus) : null);

let promessa = null;
/** Come leggiIndice, una volta sola per corsa (i riferimenti cambiano una volta a stagione). */
export function indiceUnaVolta(rtdb) {
  if (!promessa) promessa = leggiIndice(rtdb).catch(() => null);
  return promessa;
}
