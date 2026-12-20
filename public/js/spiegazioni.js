// Il tasto "i": spiega come funzionano i numeri di Cloro (Indice Cloro, indice nella squadra, Indice annata, punti).
// Basta mettere tastoInfo('indice-cloro') nella pagina: il clic apre la spiegazione, in un foglio dal basso
// con il titolo fermo in alto, il testo che scorre e "Ho capito" sempre in vista.
import { ICONE, esc } from './nucleo.js';

// Testi dell'Appendice 6 (Parte D, nuovo Indice Cloro; 6.2 "indice nella squadra" aggiornata il 29/11 per l'indice
// di sempre con le migliori prestazioni): si mettono come sono; il grassetto è solo grafica.
const SPIEGAZIONI = {
  'indice-cloro': {
    titolo: 'Indice Cloro',
    testo: `
      <p>L'<strong>Indice Cloro</strong> è un solo numero per atleta e per stagione: dice quanto è forte nel complesso, tenendo conto della sua età.</p>
      <p><strong>Come si calcola.</strong> Ogni tempo diventa un punteggio, partendo dai punti World Aquatics. Poi Cloro lo rende confrontabile:</p>
      <ul>
        <li><strong>tra vasca da 25 e da 50</strong>: le due vasche sono sulla stessa scala, e per ogni gara conta la migliore;</li>
        <li><strong>tra le età</strong>: chi è più giovane riceve un bonus, che copre i tre quarti della distanza tra i migliori d'Italia della sua età e i migliori adulti;</li>
        <li><strong>tra le gare</strong>: velocisti, mezzofondisti e specialisti di ogni stile partono alla pari;</li>
        <li><strong>tra maschi e femmine</strong>: le migliori italiane valgono quanto i migliori italiani;</li>
        <li><strong>tra gli anni</strong>: ogni stagione è portata al livello di oggi, così chi era tra i migliori in passato vale quanto chi è tra i migliori adesso.</li>
      </ul>
      <p>Poi si prendono le <strong>3 gare diverse</strong> con il punteggio più alto: la prima conta per il <strong>50%</strong>, la seconda per il <strong>30%</strong>, la terza per il <strong>20%</strong>. Se le gare sono meno di 3, quelle che mancano valgono 0.</p>
      <p class="esempio"><em>Esempio:</em> 700, 650 e 600 danno 0,5 × 700 + 0,3 × 650 + 0,2 × 600 = <strong>665</strong>. Con due gare sole, 700 e 650, l'indice è 545.</p>
      <p><strong>Perché così.</strong> Premia l'atleta completo: chi ha tre gare forti sta davanti a chi ne ha una sola fortissima.</p>
      <p><strong>Quando cambia.</strong> Appena esce un tempo nuovo, e durante la stagione può solo salire. A fine stagione può spostarsi di poco, una volta sola. A inizio stagione, finché non ci sono 3 gare nuove, la Home mostra l'indice della stagione scorsa.</p>
      <p><strong>Classifiche.</strong> Entrano gli atleti di Categoria (dai Ragazzi in su) con almeno 3 gare diverse nella stagione. Gli altri sono in fondo, senza posizione. Gli Esordienti vedono il loro indice nella scheda, ma non entrano nelle classifiche dell'Indice.</p>
      <p><strong>Da sapere.</strong></p>
      <ul>
        <li>Tra i ragazzi, chi cresce prima dei coetanei può sembrare più forte di quanto resterà: l'indice dice com'è andata una stagione, non come andranno le prossime.</li>
        <li>Nelle stagioni più vecchie i dati sono meno completi, e il confronto con oggi è meno preciso.</li>
        <li>È un calcolo automatico di Cloro, non ufficiale.</li>
      </ul>`,
  },
  'indice-squadra': {
    titolo: 'Indice nella squadra',
    testo: `
      <p>Nella pagina di una squadra contano <strong>solo i tempi nuotati per quella squadra</strong>, e solo gli atleti di Categoria (dai Ragazzi in su).</p>
      <ul>
        <li><strong>Della stagione</strong>: l'Indice Cloro di quella stagione, calcolato con i soli tempi nuotati per la squadra.</li>
        <li><strong>Di sempre</strong>: il meglio dell'atleta con quella squadra. Per ogni gara si prende il miglior punteggio di tutti gli anni da Categoria nuotati per la squadra, stagione in corso compresa. Poi si fa la stessa media 50/30/20 con le 3 gare diverse migliori, anche di stagioni diverse.</li>
        <li><strong>Può solo salire</strong>: un tempo nuovo può migliorarlo, una stagione andata meno bene non lo abbassa.</li>
        <li>Chi ha meno di 3 gare diverse con la squadra, anche contando stagioni diverse, è in fondo, senza posizione.</li>
      </ul>
      <p>Per sapere come si calcola l'indice di una stagione, vedi la spiegazione dell'<button type="button" class="link-info" data-info="indice-cloro">Indice Cloro</button>.</p>`,
  },
  annata: {
    titolo: 'Indice annata',
    testo: `
      <p>L'<strong>Indice annata</strong> confronta <strong>un singolo tempo</strong> con la media dei <strong>10 migliori d'Italia nati nello stesso anno</strong>, nella stessa gara e vasca, nella stagione. <strong>100</strong> vuol dire andare come loro, sopra 100 più veloce, sotto 100 più lento.</p>
      <p>I punti World Aquatics confrontano con il record del mondo, e per un ragazzo di 12 anni sono sempre bassi. L'Indice annata invece dice come va rispetto ai suoi coetanei. Un riferimento simile, i migliori della stessa età, serve anche per il bonus età dell'Indice Cloro.</p>
      <p>A inizio stagione, quando la sua annata ha ancora pochi tempi, si usano quelli di chi aveva la sua stessa età la stagione scorsa.</p>`,
  },
  // Parte F della Legale (Coppa Brema, 13/12): tasto "i" della sezione, testo come è.
  brema: {
    titolo: 'Punti Brema',
    testo: `
      <p>La <strong>Coppa Brema</strong> è il campionato italiano a squadre, in vasca da 25. Ogni prestazione vale dei punti, presi dalle tabelle di punteggio della manifestazione:</p>
      <ul>
        <li>sotto i 300 punti la prestazione vale 0;</li>
        <li>una squalifica tecnica dimezza i punti;</li>
        <li>una falsa partenza vale 300 punti;</li>
        <li>un'infrazione grave vale 0.</li>
      </ul>
      <p>Ogni squadra somma i punti dei suoi atleti e delle staffette. A parità conta la 4x100 mista, poi la 4x100 stile libero.</p>
      <p><strong>Da sapere.</strong></p>
      <ul>
        <li>Cloro calcola punti e classifiche con i tempi della diretta, man mano che arrivano. Non sono ufficiali: la classifica ufficiale esce dopo le verifiche, e fa fede solo quella.</li>
        <li>La classifica degli atleti è un'aggiunta di Cloro: nella Coppa Brema contano solo le squadre.</li>
        <li>La sezione resta aperta per tutta la manifestazione e qualche giorno dopo.</li>
      </ul>`,
  },
  punti: {
    titolo: 'Punti World Aquatics',
    testo: `
      <p>I <strong>punti World Aquatics</strong> (gli ex "punti FINA") sono il punteggio internazionale del nuoto per <strong>un singolo tempo</strong>. Lo confrontano con un tempo base vicino al record del mondo: <strong>1000</strong> è il livello del tempo base, e più il tempo è lento più i punti scendono. Cloro li calcola dai tempi con le tabelle di World Aquatics.</p>
      <p>Servono a confrontare gare diverse, ma non tengono conto dell'età e non mettono del tutto alla pari tutte le gare: per questo l'Indice Cloro parte da loro e poi li corregge.</p>
      <p>Cloro non è collegato a World Aquatics: il nome serve solo a spiegare il calcolo.</p>`,
  },
};

/** Il tasto "i" accanto a un titolo. */
export function tastoInfo(id, etichetta = 'Come funziona') {
  return `<button type="button" class="tasto-info" data-info="${esc(id)}" aria-label="${esc(etichetta)}">${ICONE.info}</button>`;
}

let aperta = null;

/**
 * Un foglio dal basso: titolo fermo in alto, testo che scorre, pulsanti sempre in vista.
 * `pulsanti`: [{ testo, secondario, azione }] (ogni pulsante chiude il foglio, poi fa la sua azione).
 */
export function apriFoglio(titolo, testo, pulsanti = [{ testo: 'Ho capito' }], { quandoChiuso } = {}) {
  // Un foglio alla volta: da una spiegazione si può aprirne un'altra (per esempio dall'indice nella squadra).
  aperta?.chiudi();
  const finestra = document.createElement('dialog');
  finestra.className = 'foglio-info';
  finestra.setAttribute('aria-labelledby', 'foglio-info-titolo');
  finestra.innerHTML = `
    <div class="foglio-info-testa"><h2 id="foglio-info-titolo">${esc(titolo)}</h2></div>
    <div class="foglio-info-corpo" tabindex="-1">${testo}</div>
    <div class="foglio-info-piede${pulsanti.length > 1 ? ' due' : ''}">${pulsanti.map((x, i) => `<button type="button" class="bottone${x.secondario ? ' bottone-secondario' : ''}" data-pulsante="${i}">${esc(x.testo)}</button>`).join('')}</div>`;
  document.body.append(finestra);
  // Sotto il foglio la pagina non scorre (su iPhone, senza questo, il dito trascina la pagina dietro).
  const radice = document.documentElement;
  const primaOverflow = radice.style.overflow;
  radice.style.overflow = 'hidden';
  const chiudi = () => {
    if (aperta?.finestra !== finestra) return;
    aperta = null;
    radice.style.overflow = primaOverflow;
    finestra.close?.();
    finestra.remove();
    quandoChiuso?.();
  };
  aperta = { finestra, chiudi };
  finestra.querySelectorAll('[data-pulsante]').forEach((b) => b.addEventListener('click', () => {
    chiudi();
    pulsanti[Number(b.dataset.pulsante)].azione?.();
  }));
  // Un tocco fuori dal foglio lo chiude.
  finestra.addEventListener('click', (e) => { if (e.target === finestra) chiudi(); });
  finestra.addEventListener('cancel', (e) => {
    e.preventDefault();
    chiudi();
  });
  if (finestra.showModal) finestra.showModal();
  else finestra.setAttribute('open', '');
  // Si parte dall'inizio del testo (senza, il fuoco sul pulsante in fondo può far partire il foglio già scorso).
  const corpo = finestra.querySelector('.foglio-info-corpo');
  corpo.scrollTop = 0;
  corpo.focus({ preventScroll: true });
  return finestra;
}

function apri(id) {
  const s = SPIEGAZIONI[id];
  if (s) apriFoglio(s.titolo, s.testo);
}

/**
 * Avviso "Nuovo Indice Cloro" (Appendice 6.5), una volta sola: "Come funziona" apre la spiegazione dell'indice,
 * "Ho capito" chiude. `quandoVisto` parte appena l'avviso si chiude, in qualsiasi modo.
 */
export function avvisoNuovoIndice({ quandoVisto } = {}) {
  apriFoglio('Nuovo Indice Cloro', `
      <p>L'Indice Cloro ora tiene conto dell'età e mette alla pari vasche, gare, maschi e femmine e stagioni diverse. Per questo valori e posizioni sono cambiati, anche nelle stagioni passate.</p>`, [
    { testo: 'Come funziona', secondario: true, azione: () => apri('indice-cloro') },
    { testo: 'Ho capito' },
  ], { quandoChiuso: quandoVisto });
}

/**
 * Annuncio della sezione Record, una volta sola. La Privacy dice che i cambi importanti si annunciano nell'app:
 * per questo c'è la riga "Abbiamo aggiornato l'Informativa privacy." (Appendice 7).
 */
export function avvisoRecord({ quandoVisto } = {}) {
  apriFoglio('Nuovo: i Record', `
      <p>In Cloro ora ci sono i record mondiali, europei e italiani, assoluti e di categoria. Li trovi nella Home, nella sezione Record.</p>
      <p><a href="#/privacy">Abbiamo aggiornato l'Informativa privacy.</a></p>`, [
    { testo: 'Apri i Record', secondario: true, azione: () => { location.hash = '#/record'; } },
    { testo: 'Ho capito' },
  ], { quandoChiuso: quandoVisto });
}

// Cambiando pagina il foglio si chiude.
window.addEventListener('hashchange', () => aperta?.chiudi());

// Un solo ascoltatore per tutta l'app.
document.addEventListener('click', (e) => {
  const tasto = e.target.closest?.('[data-info]');
  if (!tasto) return;
  e.preventDefault();
  e.stopPropagation();
  apri(tasto.dataset.info);
});
