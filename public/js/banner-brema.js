// Banner della Coppa Brema in Home (piccolo: il resto della sezione si scarica solo quando si apre).
// Sotto il titolo la scritta della Legale (Parte F1): "Classifiche non ufficiali calcolate da Cloro".
import { esc } from './nucleo.js';

/** Banner della Home (vuoto se la Brema è spenta): arriva con l'elenco delle gare. */
export function bannerBrema(b) {
  if (!b) return '';
  return `
    <a class="banner-brema" href="#/brema">
      <span class="brema-onde" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="brema-testo">
        <b>${esc(b.nome || 'Coppa Brema')}</b>
        <em>Classifiche non ufficiali calcolate da Cloro</em>
      </span>
      <span class="brema-freccia" aria-hidden="true">›</span>
    </a>`;
}
