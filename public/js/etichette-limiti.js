// Etichette dei tempi limite: accanto a PB e SB, su ogni tempo che rispetta un set di tempi limite pubblicato a
// cui l'admin ha dato un'etichetta (per esempio "Italiani", "Criteria", "Regionali"). Si calcolano qui dai
// limiti pubblicati, quindi valgono anche per i tempi nuotati prima che l'etichetta ci fosse.
import { api, conCache, esc } from './nucleo.js';
import { codici, stagioneDi } from './formato.js';

let conEtichetta = [];

/** Carica i limiti pubblicati (gli stessi della sezione Tempi limite, in memoria per 5 minuti). */
export async function preparaEtichette() {
  try {
    const limiti = await conCache('limiti', () => api.leggiLimitiPubblicati(), { durata: 300_000 });
    conEtichetta = (limiti ?? []).filter((l) => String(l.etichetta ?? '').trim());
  } catch { /* senza etichette */ }
}

/** Colori a scelta dell'admin (diversi da quelli di PB, SB e "da staffetta"). */
export const COLORI_ETICHETTA = [['arancio', 'Arancio'], ['viola', 'Viola'], ['rosa', 'Rosa'], ['blu', 'Blu']];
const colore = (c) => (COLORI_ETICHETTA.some(([x]) => x === c) ? c : 'arancio');

/**
 * Le etichette di un tempo: quelle dei set della sua stagione e della sua vasca in cui il tempo è uguale o
 * migliore del limite dell'atleta (il più preciso: anno, poi categoria, poi "tutti"). I passaggi non valgono.
 * `d` è la data del tempo (per la stagione), `y` l'anno di nascita, `sx` il sesso.
 */
export function etichetteLimiti({
  t, c, v, sx, y, d, tp,
}) {
  if (!conEtichetta.length || !(t > 0) || !c || !y || !d || !['M', 'F'].includes(sx) || tp === 'p') return [];
  const st = stagioneDi(d);
  const viste = new Map();
  for (const l of conEtichetta) {
    if (String(l.st) !== st || Number(l.vasca) !== Number(v)) continue;
    const cod = codici(y, sx, l.st);
    const lim = [...[...cod].reverse(), '*'].map((x) => l.t?.[`${c}|${sx}|${x}`]).find(Boolean);
    const corta = String(l.etichetta).trim();
    if (lim && t <= lim && !viste.has(corta)) {
      viste.set(corta, { corta, lunga: String(l.etichettaLunga ?? '').trim() || l.nome || corta, colore: colore(l.colore) });
    }
  }
  return [...viste.values()];
}

/** HTML di un'etichetta: corta negli elenchi (come PB), intera dentro la scheda del tempo (come PERSONALE). */
export const htmlEtichetta = (e, { lunga = false } = {}) => `<span class="badge badge-limite colore-${esc(colore(e.colore))}"${lunga ? '' : ` title="${esc(e.lunga ?? '')}"`}>${esc(lunga ? (e.lunga ?? e.corta) : e.corta)}</span>`;
export const htmlEtichette = (elenco, opzioni = {}) => (elenco ?? []).map((e) => htmlEtichetta(e, opzioni)).join('');
