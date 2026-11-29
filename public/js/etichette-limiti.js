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
  const viste = new Set();
  for (const l of conEtichetta) {
    if (String(l.st) !== st || Number(l.vasca) !== Number(v)) continue;
    const cod = codici(y, sx, l.st);
    const lim = [...[...cod].reverse(), '*'].map((x) => l.t?.[`${c}|${sx}|${x}`]).find(Boolean);
    if (lim && t <= lim) viste.add(String(l.etichetta).trim());
  }
  return [...viste];
}

/** HTML delle etichette (come quelle di PB e SB). */
export const htmlEtichette = (elenco) => (elenco ?? []).map((e) => `<span class="badge badge-limite">${esc(e)}</span>`).join('');
