// Nuovo Indice Cloro nell'app: i riferimenti (dal Realtime Database, con la copia sul telefono) e l'indice
// di un atleta dai suoi tempi. Il calcolo è in indice-cloro.js (lo stesso del controllore).
import { api, conCache } from './nucleo.js';
import { stagioneCorrente, stagioneDi } from './formato.js';
import {
  indiceStagione, bonusStagione, eCategoriaIndice, etaStagione,
} from './indice-cloro.js';

/** Riferimenti per la stagione in corso (null se non ci sono). */
export const riferimentiIndice = () => conCache('indice-rif', async (fresco) => (await api.leggiRiferimentiIndice?.(fresco)) ?? null, { durata: 3_600_000 });

/** I bonus età da usare per la stagione `st`: quelli del documento, o quelli di quella stagione conclusa. */
export async function bonusIndice(rif, st) {
  if (!rif) return null;
  const vicini = bonusStagione(rif, st, {});
  if (vicini) return vicini;
  const B = await conCache(`indice-b:${st}`, async () => (await api.leggiBonusIndice?.(st, rif.v)) ?? null, { durata: 3_600_000 });
  return B ?? null;
}

/** Indice Cloro di un atleta ({ y, sx }) in una stagione, da tutti i suoi tempi (si tengono quelli della stagione). */
export function indiceDellaStagione(risultati, atleta, st, rif) {
  if (!rif || !atleta?.y || !atleta?.sx) return null;
  const s = String(st);
  const tempi = (risultati ?? []).filter((x) => x.t > 0 && x.tp !== 'p' && stagioneDi(x.d) === s)
    .map((x) => ({ c: x.c, v: Number(x.v), t: Number(x.t) }));
  if (!tempi.length) return null;
  const x = indiceStagione(tempi, { sx: atleta.sx, y: Number(atleta.y) }, s, rif, bonusStagione(rif, s, {}));
  return x ? { ...x, st: s } : null;
}

/** È un Esordiente in quella stagione (per l'Indice: maschi sotto i 14 anni, femmine sotto i 13)? */
export const esordienteIndice = (atleta, st) => Boolean(atleta?.y && atleta?.sx) && !eCategoriaIndice(atleta.sx, etaStagione(atleta.y, st));

/**
 * Indice della scheda: quello della stagione in corso, e se non ha ancora tempi in questa stagione quello della scorsa.
 * Per la Home (`perTe`): la stagione scorsa finché in questa non ci sono 3 gare diverse.
 */
export function indiceAtleta(risultati, atleta, rif, { perTe = false } = {}) {
  const st = stagioneCorrente();
  const ora = indiceDellaStagione(risultati, atleta, st, rif);
  if (ora && (!perTe || ora.completo)) return ora;
  const prima = indiceDellaStagione(risultati, atleta, String(Number(st) - 1), rif);
  return prima ?? ora;
}
