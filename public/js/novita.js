// Le novità mostrate una volta sola, a tutto schermo.
import {
  pocoMovimento, STIVALE, TOSCANA, LAZIO,
} from './nucleo.js';

/**
 * Novità del 19/12/2026: la Toscana. Una volta sola per account (lo decide app.js). Lo stivale si disegna, il Lazio
 * si accende, poi la Toscana si colora con due onde. Niente movimento se il telefono ne chiede meno.
 * La fonte non si cita (Parte G della valutazione legale).
 */
export function novitaToscana({ quandoVisto, apriGare } = {}) {
  if (document.querySelector('.novita')) return;
  const el = document.createElement('div');
  el.className = `novita${pocoMovimento ? ' ferma' : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'novita-titolo');
  el.innerHTML = `
    <div class="novita-scena">
      <svg class="novita-mappa" viewBox="-4 -4 190 222" aria-hidden="true">
        <path class="nm-stivale" pathLength="1" d="${STIVALE}"/>
        <path class="nm-lazio" d="${LAZIO}"/>
        <path class="nm-toscana" d="${TOSCANA}"/>
        <circle class="nm-onda" cx="71" cy="80" r="9"/>
        <circle class="nm-onda o2" cx="71" cy="80" r="9"/>
        <text class="nm-nome nm-nome-lazio" x="86" y="124" text-anchor="end">Lazio</text>
        <text class="nm-nome nm-nome-toscana" x="52" y="84" text-anchor="end">Toscana</text>
      </svg>
      <p class="novita-etichetta">Novità</p>
      <h2 id="novita-titolo">Ora c'è anche la Toscana</h2>
      <p class="novita-testo">Anche le gare della Toscana ora arrivano quasi in diretta: le classifiche escono gara per gara, appena finisce ogni gara.</p>
      <p class="novita-dove">Le trovi in Gare: scegli Toscana nel menu Dove.</p>
      <div class="novita-tasti">
        <button class="bottone" data-vai>Vedi le gare della Toscana</button>
        <button class="bottone bottone-secondario" data-chiudi>Ho capito</button>
      </div>
    </div>`;
  document.body.append(el);
  document.documentElement.style.overflow = 'hidden';
  setTimeout(() => el.querySelector('[data-vai]')?.focus({ preventScroll: true }), pocoMovimento ? 0 : 2600);
  let chiusa = false;
  const chiudi = (poi) => {
    if (chiusa) return;
    chiusa = true;
    quandoVisto?.();
    document.documentElement.style.overflow = '';
    const fine = () => {
      el.remove();
      poi?.();
    };
    if (pocoMovimento) return fine();
    el.classList.add('esce');
    return setTimeout(fine, 400);
  };
  el.querySelector('[data-chiudi]').addEventListener('click', () => chiudi());
  el.querySelector('[data-vai]').addEventListener('click', () => chiudi(apriGare));
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') chiudi(); });
}
