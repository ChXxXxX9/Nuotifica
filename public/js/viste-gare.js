// Sezione Gare: elenco delle gare e pagina di una gara (categorie, gare, batterie, classifica, parziali).
import {
  stato, api, esc, barraTop, tabBar, disegna, caricamento, paginaErrore, ICONE, conCache, giaInCache,
  percorso, parametriHash, memoria, avviso, radice,
  condividiLink,
} from './nucleo.js';
import {
  tempo, differenza, nomeGara, periodo, mese, metri, velocita, oggi, stagioneDi, codici, nomeCodice, ordineGara, giorno,
} from './formato.js';
import { punti } from './punti.js';
import { codiciPerSesso } from './categorie.js';
import { seguiAtleta, eSeguito } from './viste-atleti.js';
import { preparaEtichette, etichetteLimiti, htmlEtichette } from './etichette-limiti.js';
import { riempiPosizioni } from './posizioni.js';
import { tastoInfo } from './spiegazioni.js';
import {
  annateDi, riferimento, indiceAnnata, scriviIndice, riempiAnnata,
} from './annata.js';

/* ---------- stato di una gara: in diretta, in corso, in programma, svolta ---------- */

/** live = in corso con risultati in diretta; corso = in corso, risultati a fine gara. */
export function statoGara(g) {
  const o = oggi();
  if (!g?.dal) return 'svolta';
  if (g.dal > o) return 'programma';
  if ((g.al ?? g.dal) < o) return 'svolta';
  return g.fonte === 'italia' ? 'corso' : 'live';
}

function etichettaStato(g) {
  const s = statoGara(g);
  if (s === 'live') return '<span class="live">LIVE</span>';
  if (s === 'corso') return '<span class="etichetta-stato etichetta-corso">IN CORSO</span>';
  if (s === 'programma') {
    const giorni = Math.round((new Date(`${g.dal}T12:00:00`) - new Date(`${oggi()}T12:00:00`)) / 86_400_000);
    return `<span class="etichetta-stato etichetta-programma">${giorni === 1 ? 'DOMANI' : `TRA ${giorni} GIORNI`}</span>`;
  }
  return '<span class="etichetta-stato etichetta-svolta">SVOLTA</span>';
}

/**
 * Ogni concentramento (sede) di una gara è una gara a sé nell'elenco, con le sue batterie: l'elenco del
 * controllore ha `sedi: [{ n, conta }]` quando sono più di uno.
 */
export function perConcentramento(gare) {
  return (gare ?? []).flatMap((g) => ((g.sedi ?? []).length > 1
    ? g.sedi.map((x) => ({ ...g, sede: x.n, conta: x.conta }))
    : [g]));
}

export function cartaGara(g, { li = true, href = null } = {}) {
  const s = statoGara(g);
  const info = s === 'programma'
    ? `${g.vasca ? `Vasca ${esc(g.vasca)} m · ` : ''}risultati a gara finita`
    : [g.vasca ? `Vasca ${esc(g.vasca)} m` : '', g.conta ? `${g.conta} risultati` : g.senza ? 'nessun risultato pubblicato' : (g.fonte === 'italia' ? 'risultati a gara finita' : '')].filter(Boolean).join(' · ');
  const a = `
    <a class="carta-gara stato-${s}" href="${href ?? (g.sede ? `#/gara/${esc(g.id)}?z=${esc(encodeURIComponent(g.sede))}` : `#/gara/${esc(g.id)}`)}">
      <span class="carta-gara-testa">
        <span class="carta-gara-info">${esc(periodo(g.dal, g.al))} · ${esc(g.sede ?? g.luogo ?? '')}</span>
        ${etichettaStato(g)}
      </span>
      <span class="carta-gara-nome">${esc(g.nome)}</span>
      ${info ? `<span class="carta-gara-info">${info}</span>` : ''}
    </a>`;
  return li ? `<li>${a}</li>` : a;
}

const PROVINCE_LAZIO = /\((RM|LT|FR|VT|RI)\)/;
export const delLazio = (g) => /lazio/i.test(g.regione ?? '') || (g.fonte === 'diretta' && !g.regione) || PROVINCE_LAZIO.test(g.luogo ?? '');

/* ---------- regione di una gara e gare nazionali ---------- */

// Province per regione: le gare del calendario hanno quasi sempre la sigla nel luogo ("Roma (RM)"), anche quando
// la regione non c'è ancora (si sa solo dopo aver letto i risultati).
const PROVINCE = {
  Abruzzo: 'AQ CH PE TE', Basilicata: 'MT PZ', Calabria: 'CS CZ KR RC VV', Campania: 'AV BN CE NA SA',
  'Emilia-Romagna': 'BO FC FE MO PC PR RA RE RN', 'Friuli Venezia Giulia': 'GO PN TS UD', Lazio: 'FR LT RI RM VT',
  Liguria: 'GE IM SP SV', Lombardia: 'BG BS CO CR LC LO MB MI MN PV SO VA', Marche: 'AN AP FM MC PU', Molise: 'CB IS',
  Piemonte: 'AL AT BI CN NO TO VB VC', Puglia: 'BA BR BT FG LE TA', Sardegna: 'CA CI NU OG OR OT SS SU VS',
  Sicilia: 'AG CL CT EN ME PA RG SR TP', Toscana: 'AR FI GR LI LU MS PI PO PT SI', 'Trentino-Alto Adige': 'BZ TN',
  Umbria: 'PG TR', "Valle d'Aosta": 'AO', Veneto: 'BL PD RO TV VE VI VR',
};
export const REGIONI_GARE = Object.keys(PROVINCE);
const REGIONE_DI_PROVINCIA = new Map(Object.entries(PROVINCE).flatMap(([r, ps]) => ps.split(' ').map((p) => [p, r])));
const semplice = (t = '') => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// (i comitati provinciali di Trento e di Bolzano e la delegazione del Molise hanno nomi propri)
const NOMI_REGIONE = [
  ['Trentino-Alto Adige', /trent|alto adige|bolzano|sudtirol/], ['Emilia-Romagna', /emilia|romagna/],
  ['Friuli Venezia Giulia', /friuli|giulia/], ["Valle d'Aosta", /aosta/],
  ...REGIONI_GARE.filter((r) => !['Trentino-Alto Adige', 'Emilia-Romagna', 'Friuli Venezia Giulia', "Valle d'Aosta"].includes(r))
    .map((r) => [r, new RegExp(semplice(r))]),
];

/** Gare nazionali: quelle con il cronometraggio nazionale in diretta e i campionati italiani (non le loro prove). */
export function eNazionale(g) {
  if (g.regione === 'Italia') return true;
  const n = semplice(g.nome);
  return /campionat[oi] italian|criteria (nazional|giovanil)|settecolli/.test(n)
    && !/\bprov[ae]\b|qualificazion|preliminar|ammission|regional/.test(n);
}

/** Regione di una gara: quella scritta (dal comitato), altrimenti dalla sigla della provincia nel luogo. */
export function regioneGara(g) {
  const r = semplice(g.regione);
  if (r && r !== 'italia') {
    const trovata = NOMI_REGIONE.find(([, re]) => re.test(r));
    if (trovata) return trovata[0];
  }
  for (const m of String(g.luogo ?? '').matchAll(/\(([A-Z]{2})\)/g)) {
    if (REGIONE_DI_PROVINCIA.has(m[1])) return REGIONE_DI_PROVINCIA.get(m[1]);
  }
  return g.fonte === 'diretta' && !g.regione ? 'Lazio' : null;
}

/** Dove si guardano le gare: tutta Italia, le gare nazionali o una regione (le nazionali stanno a parte). */
const nellAmbito = (g, ambito) => (ambito === 'tutte' ? true
  : ambito === 'nazionali' ? eNazionale(g)
    : !eNazionale(g) && regioneGara(g) === ambito);
const testoRicerca = (g) => semplice(`${g.nome} ${g.luogo ?? ''} ${g.sede ?? ''}`);

/* ---------- elenco ---------- */

export async function vistaGare() {
  const ambitoValido = (a) => a === 'tutte' || a === 'nazionali' || REGIONI_GARE.includes(a);
  let ambito = memoria('ambito-gare');
  if (!ambitoValido(ambito)) ambito = 'Lazio';
  let q = '';
  let riempiElenco = null;

  // Elenco delle gare scelte (in vasca adesso, in programma, svolte per mese), con la ricerca.
  const elencoHtml = (tutte) => {
    const parole = semplice(q).split(/\s+/).filter(Boolean);
    const trova = (g) => parole.every((p) => testoRicerca(g).includes(p));
    const gare = tutte.filter((g) => nellAmbito(g, ambito) && trova(g));
    if (!gare.length) {
      const altrove = parole.length && ambito !== 'tutte' ? tutte.filter(trova).length : 0;
      if (altrove) {
        return `<div class="vuoto" style="margin-top:12px"><strong>Nessuna gara qui</strong>
          ${altrove === 1 ? 'Ce n\'è una' : `Ce ne sono ${altrove}`} in un'altra regione o tra le nazionali.
          <button class="bottone bottone-secondario" data-cerca-ovunque style="margin-top:12px">Cerca in tutta Italia</button></div>`;
      }
      return parole.length
        ? '<div class="vuoto" style="margin-top:12px"><strong>Nessuna gara trovata</strong>Prova con un\'altra parola del nome o con la città.</div>'
        : '<div class="vuoto" style="margin-top:12px"><strong>Ancora nessuna gara</strong>Appena iniziano a uscire i risultati le trovi qui.</div>';
    }
    const adesso = gare.filter((g) => ['live', 'corso'].includes(statoGara(g)));
    const prossime = gare.filter((g) => statoGara(g) === 'programma').sort((a, b) => a.dal.localeCompare(b.dal));
    const svolte = gare.filter((g) => statoGara(g) === 'svolta');
    const perMese = new Map();
    for (const g of svolte) {
      const m = mese(g.dal);
      if (!perMese.has(m)) perMese.set(m, []);
      perMese.get(m).push(g);
    }
    return `
      ${adesso.length ? `<h2 class="mese mese-live">In vasca adesso</h2><ul class="elenco-gare">${adesso.map((g) => cartaGara(g)).join('')}</ul>` : ''}
      ${prossime.length ? `<h2 class="mese mese-programma">In programma</h2><ul class="elenco-gare">${(parole.length ? prossime : prossime.slice(0, 15)).map((g) => cartaGara(g)).join('')}</ul>` : ''}
      ${svolte.length ? '<h2 class="mese mese-svolta">Svolte</h2>' : ''}
      ${[...perMese].map(([m, elenco]) => `<h3 class="mese-sotto">${esc(m)}</h3><ul class="elenco-gare">${elenco.map((g) => cartaGara(g)).join('')}</ul>`).join('')}`;
  };

  const ridisegna = (aggiornamento = false) => {
    const tutte = perConcentramento(stato.gare);
    const conta = new Map();
    for (const g of tutte ?? []) {
      const r = eNazionale(g) ? 'nazionali' : regioneGara(g);
      if (r) conta.set(r, (conta.get(r) ?? 0) + 1);
    }
    const regioni = REGIONI_GARE.filter((r) => conta.has(r) || r === ambito);
    disegna(`
      ${barraTop()}
      <main class="pagina">
        <h1 class="titolo-pagina">Gare</h1>
        <p class="sottotitolo">Le gare di tutta Italia. In diretta quelle del Lazio e le grandi gare nazionali, con batterie, finali e parziali, e quelle della Toscana, con le classifiche gara per gara; le altre a gara finita.</p>
        <div class="scelte-classifica" style="margin-top:14px">
          <label class="campo-mini">Dove
            <select data-ambito-gare>
              <option value="tutte" ${ambito === 'tutte' ? 'selected' : ''}>Tutta Italia</option>
              <option value="nazionali" ${ambito === 'nazionali' ? 'selected' : ''}>Gare nazionali</option>
              <optgroup label="Regioni">${regioni.map((r) => `<option value="${esc(r)}" ${ambito === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</optgroup>
            </select>
          </label>
        </div>
        <label class="cerca cerca-gare">
          <span class="nascosto">Cerca una gara</span>${ICONE.cerca}
          <input type="search" data-cerca-gare placeholder="Cerca una gara: nome o città" autocomplete="off" enterkeyhint="search" value="${esc(q)}">
        </label>
        <p class="legenda"><span class="punto-legenda live-l"></span>Live <span class="punto-legenda programma-l"></span>In programma <span class="punto-legenda svolta-l"></span>Svolta</p>
        <div data-elenco-gare>${tutte ? elencoHtml(tutte) : '<p class="caricamento" role="status">Carico le gare…</p>'}</div>
      </main>
      ${tabBar('gare')}`, (el) => {
      const riempi = () => {
        const box = el.querySelector('[data-elenco-gare]');
        const lista = perConcentramento(stato.gare);
        if (!box || !lista) return;
        box.innerHTML = elencoHtml(lista);
        box.querySelector('[data-cerca-ovunque]')?.addEventListener('click', () => {
          ambito = 'tutte';
          memoria('ambito-gare', ambito);
          ridisegna(true);
        });
      };
      riempi();
      riempiElenco = riempi;
      el.querySelector('[data-ambito-gare]')?.addEventListener('change', (e) => {
        ambito = e.target.value;
        memoria('ambito-gare', ambito);
        ridisegna(true);
      });
      el.querySelector('[data-cerca-gare]')?.addEventListener('input', (e) => {
        q = e.target.value;
        riempi();
      });
    }, { aggiornamento });
  };
  // Dati nuovi mentre si scrive nella ricerca: si rifà solo l'elenco, così la tastiera resta aperta.
  const aggiorna = () => {
    if (document.activeElement?.matches?.('[data-cerca-gare]') && riempiElenco) riempiElenco();
    else ridisegna(true);
  };
  ridisegna();
  try {
    const prima = JSON.stringify(stato.gare);
    stato.gare = await conCache('gare', (fresco) => api.leggiGare(fresco), { durata: 30_000 });
    if (percorso() === 'gare' && JSON.stringify(stato.gare) !== prima) aggiorna();
    const fresco = (e) => {
      if (percorso() !== 'gare') {
        window.removeEventListener('cloro:fresco', fresco);
        return;
      }
      if (e.detail.chiave !== 'gare') return;
      stato.gare = stato.cache.get('gare')?.valore ?? stato.gare;
      aggiorna();
    };
    window.addEventListener('cloro:fresco', fresco);
  } catch (err) {
    if (!stato.gare) paginaErrore(err, { tab: 'gare', indietro: false });
  }
}

/** Gara ancora senza risultati (in programma o appena finita): le informazioni che abbiamo. */
function paginaSenzaRisultati(voce, gara) {
  const futura = statoGara(voce) === 'programma';
  disegna(`
    ${barraTop({ indietro: true })}
    <main class="pagina">
      <div class="testa-gara">
        <div class="riga"><span class="sottotitolo">${esc([voce.luogo, periodo(voce.dal, voce.al), voce.vasca ? `vasca ${voce.vasca} m` : ''].filter(Boolean).join(' · '))}</span>${etichettaStato(voce)}</div>
        <h1>${esc(voce.nome)}</h1>
      </div>
      ${gara?.categorieAmmesse ? `<p class="nota">Categorie: ${esc(gara.categorieAmmesse)}</p>` : ''}
      <div class="vuoto" style="margin-top:16px"><strong>${futura ? 'In programma' : voce.senza ? 'Nessun risultato pubblicato' : 'Risultati in arrivo'}</strong>${futura
    ? 'I risultati arrivano a gara finita: li trovi qui, e se segui qualcuno che nuota ti avvisiamo.'
    : voce.senza ? 'Per questa gara non sono state pubblicate classifiche (per esempio manifestazioni promozionali o master).'
      : 'Per questa gara i risultati escono a gara finita: appena li riceviamo compaiono qui.'}</div>
    </main>
    ${tabBar('gare')}`);
}

/* ---------- precaricamento: si inizia a leggere la gara appena il dito tocca la carta ---------- */

const leggiGaraCache = (id) => conCache(`gara:${id}`, (fresco) => api.leggiGara(id, fresco), { durata: 30_000 });
const leggiCategoriaCache = (id, doc, durata) => conCache(`cat:${id}:${doc}`, (fresco) => api.leggiCategoria(id, doc, fresco), { durata });

async function precarica(id) {
  try {
    const gara = await leggiGaraCache(id);
    const cat = gara?.categorie?.find((c) => c.id === memoria(`cat-${id}`)) ?? gara?.categorie?.[0];
    if (cat) await Promise.all(cat.docs.map((d) => leggiCategoriaCache(id, d, 120_000)));
  } catch { /* si riprova all'apertura */ }
}
document.addEventListener('pointerdown', (e) => {
  const a = e.target.closest?.('a[href^="#/gara/"]');
  if (a) precarica(decodeURIComponent(a.getAttribute('href').slice(7).split('?')[0]));
}, { passive: true });

/* ---------- una gara ---------- */

let timerTribuna = null;
let wakeLock = null;

async function tieniAcceso(acceso) {
  try {
    if (acceso && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!acceso && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { /* non supportato: pazienza */ }
}

/** Unisce gli eventi di una categoria che arrivano da più sedi. */
function unisciCategoria(documenti, { tutte = false } = {}) {
  const eventi = new Map();
  const sedi = new Set(documenti.filter(Boolean).map((d) => d.sede ?? ''));
  const piuSedi = tutte ? sedi.size > 1 : documenti.filter(Boolean).length > 1;
  for (const doc of documenti) {
    if (!doc) continue;
    for (const e of doc.eventi ?? []) {
      if (!eventi.has(e.c)) eventi.set(e.c, { c: e.c, n: e.n, b: [] });
      for (const b of e.b ?? []) {
        // (in "Tutti" ogni batteria si porta dietro la sua categoria, da mostrare accanto alla posizione)
        eventi.get(e.c).b.push({ ...b, sede: piuSedi ? doc.sede : '', ...(doc.catNome ? { catBreve: breveCategoria(doc.catNome) } : {}) });
      }
    }
  }
  const tutti = [...eventi.values()];
  // Con tutte le categorie insieme le gare si mettono nell'ordine solito (stile, poi distanza).
  return tutte ? tutti.sort((a, b) => ordineGara(a.c) - ordineGara(b.c)) : tutti;
}

/** Nome corto di una categoria, accanto alla posizione in "Tutti": "Jun", "EsA 15", "M25". */
export function breveCategoria(nome = '') {
  const senza = String(nome).replace(/\b(maschi|femmine|maschile|femminile|uomini|donne|misti)\b/gi, '').replace(/\s+/g, ' ').trim();
  const anno = senza.match(/\b(?:19|20)\d{2}\b/)?.[0];
  const base = senza.replace(/\b(?:19|20)\d{2}\b/, '').trim();
  const es = base.match(/^esordienti\s+([abc])\b/i);
  const master = base.match(/^master\s*(\d+)/i);
  let corto = es ? `Es${es[1].toUpperCase()}` : master ? `M${master[1]}` : base.slice(0, 3);
  corto = corto.charAt(0).toUpperCase() + corto.slice(1);
  return anno ? `${corto} ${anno.slice(2)}` : corto;
}

/** Posizione di ogni tempo nella classifica complessiva della gara. */
/**
 * Classifica di una gara. Se ci sono finali: prima chi le ha nuotate (A, poi B…) nell'ordine d'arrivo,
 * poi gli altri con il tempo delle batterie. Ogni atleta compare una volta sola.
 */
function classificaEvento(evento) {
  const tutte = evento.b.flatMap((b) => b.r.map((r) => ({ r, b })));
  const chi = (r) => r.k || `${r.n}|${r.s ?? ''}`;
  const finali = tutte.filter((x) => x.b.fi).sort((x, y) => x.b.fi - y.b.fi || (x.r.t ?? 9e9) - (y.r.t ?? 9e9));
  const inFinale = new Set(finali.map((x) => chi(x.r)));
  const altre = tutte.filter((x) => !x.b.fi && !inFinale.has(chi(x.r)));
  // Più turni senza finali (es. serie e spareggi): vale il miglior tempo di ognuno.
  const migliore = new Map();
  for (const x of altre) {
    const prima = migliore.get(chi(x.r));
    if (!prima || (x.r.t && (!prima.r.t || x.r.t < prima.r.t))) migliore.set(chi(x.r), x);
  }
  const resto = [...migliore.values()];
  const conTempo = [...finali.filter((x) => x.r.t), ...resto.filter((x) => x.r.t).sort((a, b) => a.r.t - b.r.t)];
  const senza = [...finali, ...resto].filter((x) => !x.r.t);
  const posizioni = new Map();
  let pos = 0;
  let ultimo = null;
  conTempo.forEach((x, i) => {
    // A pari tempo stessa posizione (nelle finali conta l'ordine d'arrivo).
    if (x.b.fi || x.r.t !== ultimo) pos = i + 1;
    ultimo = x.r.t;
    posizioni.set(x.r, pos);
  });
  return { conTempo, senza, posizioni };
}

function posizioniClassifica(evento) {
  const { posizioni } = classificaEvento(evento);
  return (r) => posizioni.get(r) ?? null;
}

const nomeBatteria = (b, conTurni) => b.nb ?? `${conTurni ? `Turno ${Number(b.tu) || b.tu} · ` : ''}Batteria ${b.n}`;
const siglaBatteria = (b) => b.nc ?? (b.n ? `B${b.n}` : '');

/**
 * I parziali di un tempo, con i numeri veri. Le frazioni dopo la prima (che comprende la partenza) si
 * confrontano con il ritmo medio dell'atleta in quelle frazioni: `delta` = secondi persi (+) o guadagnati (−)
 * rispetto a nuotare quella frazione al ritmo medio (con frazioni di lunghezza diversa si conta per metro).
 * Migliore e peggiore: la frazione più veloce e la più lenta per metro, prima esclusa. Servono almeno due
 * frazioni confrontabili; altrimenti niente barre.
 */
export function analisiParziali(r, dist) {
  const vuoto = {
    passaggi: [], frazioni: [], delta: [], veloce: [], lenta: [],
  };
  if (!r?.t || !dist) return vuoto;
  // Parziali in ordine, crescenti e dentro la gara (scarta doppioni e valori impossibili).
  const sp = [...(r.sp ?? [])].filter((p) => p.m > 0 && p.m < dist && p.t > 0).sort((a, b) => a.m - b.m);
  const passaggi = [];
  for (const p of sp) {
    const prima = passaggi[passaggi.length - 1];
    if (prima && (p.m === prima.m || p.t <= prima.t)) continue;
    if (p.t >= r.t) continue;
    passaggi.push({ m: p.m, t: p.t, p: p.p });
  }
  passaggi.push({ m: dist, t: r.t });
  if (passaggi.length < 2) return vuoto;
  const frazioni = passaggi.map((p, i) => (i === 0 ? p.t : p.t - passaggi[i - 1].t));
  const lunghezze = passaggi.map((p, i) => (i === 0 ? p.m : p.m - passaggi[i - 1].m));
  const delta = frazioni.map(() => null);
  const confrontabili = frazioni.map((_, i) => i).filter((i) => i > 0);
  if (confrontabili.length < 2) {
    return {
      passaggi, frazioni, delta, veloce: [], lenta: [],
    };
  }
  const tempoTot = confrontabili.reduce((x, i) => x + frazioni[i], 0);
  const metriTot = confrontabili.reduce((x, i) => x + lunghezze[i], 0);
  const perMetro = tempoTot / metriTot;
  for (const i of confrontabili) delta[i] = Math.round(frazioni[i] - perMetro * lunghezze[i]);
  // A parità (al centesimo per 50 m) si segnano tutte.
  const ritmo = (i) => Math.round((frazioni[i] * 50) / lunghezze[i] / 10);
  const minimo = Math.min(...confrontabili.map(ritmo));
  const massimo = Math.max(...confrontabili.map(ritmo));
  const veloce = minimo === massimo ? [] : confrontabili.filter((i) => ritmo(i) === minimo);
  const lenta = minimo === massimo ? [] : confrontabili.filter((i) => ritmo(i) === massimo);
  return {
    passaggi, frazioni, delta, veloce, lenta,
  };
}

/* ---------- confronto con il personale ---------- */

// Tolto per ora (Christian, 19/12): resta solo il personale scritto nella scheda del tempo.
const CONFRONTO_ACCESO = false;

/** Passaggi di un tempo (con l'arrivo), come mappa metri -> tempo al passaggio. */
function passaggiDi(t, sp, dist) {
  const { passaggi } = analisiParziali({ t, sp }, dist);
  return passaggi.length > 1 ? new Map(passaggi.map((p) => [p.m, p.t])) : null;
}

/** Il personale da confrontare: quello di prima se questo tempo è un PB, altrimenti quello di adesso. */
export function personaleDaConfrontare({ r, codice, vasca, data, garaId, voci = [] }) {
  const sue = voci.filter((x) => x.c === codice && Number(x.v) === Number(vasca) && x.t && !x.x
    && !(x.g === garaId && x.t === r.t));
  // (a parità di tempo, quello con i passaggi)
  const meglio = (a, b) => (b.t < a.t || (b.t === a.t && b.sp?.length && !a.sp?.length) ? b : a);
  if (r.pp && r.t < r.pp) {
    const prima = sue.filter((x) => (x.d ?? '') <= data);
    const stesso = prima.filter((x) => x.t === r.pp);
    if (stesso.length) return { ...stesso.reduce(meglio), prima: true };
    return { t: r.pp, prima: true };
  }
  const migliore = sue.length ? sue.reduce(meglio) : null;
  if (r.pp && (!migliore || r.pp < migliore.t)) return { t: r.pp };
  return migliore;
}

async function mostraConfronto(box, {
  r, codice, vasca, data, garaId, sx,
}) {
  box.innerHTML = '<p class="caricamento">Cerco il personale…</p>';
  let scheda = null;
  try {
    scheda = await api.leggiAtleta(r.k);
  } catch { /* si confronta con quello che c'è */ }
  const dist = metri(codice);
  const pb = personaleDaConfrontare({
    r, codice, vasca, data, garaId, voci: scheda?.r ?? [],
  });
  if (!pb) {
    box.innerHTML = `<p class="nota">Non c'è ancora un personale in vasca da ${esc(String(vasca))} m da confrontare: questo è il primo tempo che conosciamo.</p>`;
    return;
  }
  const d = r.t - pb.t;
  const qui = passaggiDi(r.t, r.sp, dist);
  const suo = passaggiDi(pb.t, pb.sp, dist);
  let comuni = qui && suo ? [...qui.keys()].filter((m) => suo.has(m)).sort((a, b) => a - b) : [];
  // (gare lunghe: un passaggio ogni 100 m, più l'arrivo, per non avere 30 righe)
  if (comuni.length > 16) comuni = comuni.filter((m) => m % 100 === 0 || m === dist);
  const ptQui = r.pt ?? punti(r.t, codice, sx, vasca, data);
  const ptSuo = punti(pb.t, codice, sx, vasca, pb.d ?? data);
  const doveQuando = (x) => [x.d ? giorno(x.d) : '', x.gn ?? ''].filter(Boolean).join(' · ');
  const classe = (x) => (x < 0 ? 'buono' : x > 0 ? 'calo' : '');
  // Frazioni tra i passaggi in comune: dove si guadagna e dove si perde.
  const righe = comuni.map((m, i) => {
    const da = i ? comuni[i - 1] : 0;
    const fq = qui.get(m) - (da ? qui.get(da) : 0);
    const fp = suo.get(m) - (da ? suo.get(da) : 0);
    return {
      m, da, q: qui.get(m), p: suo.get(m), cum: qui.get(m) - suo.get(m), fq, fp, df: fq - fp,
    };
  });
  const scala = Math.max(...righe.map((x) => Math.abs(x.df)), 1);
  const guadagno = righe.length > 1 ? righe.reduce((a, b) => (b.df < a.df ? b : a)) : null;
  const perdita = righe.length > 1 ? righe.reduce((a, b) => (b.df > a.df ? b : a)) : null;
  const meta = righe.find((x) => x.m === dist / 2);
  const tratto = (x) => `${x.da}–${x.m} m`;
  box.innerHTML = `
    <div class="confronto">
      <div class="confronto-testa">
        <div><small>Questa gara</small><b>${esc(tempo(r.t))}</b><span>${esc(giorno(data))}</span></div>
        <div class="confronto-diff"><b class="${classe(d)}">${esc(differenza(d) || '=')}</b><small>${d < 0 ? 'meglio' : d > 0 ? 'peggio' : 'uguale'}</small></div>
        <div><small>${pb.prima ? 'Personale di prima' : 'Personale'}</small><b>${esc(tempo(pb.t))}</b><span>${esc(doveQuando(pb))}</span></div>
      </div>
      <div class="confronto-cifre">
        ${dist ? `<span><small>km/h</small><b>${esc(velocita(dist, r.t).replace(' km/h', ''))}</b><em>${esc(velocita(dist, pb.t).replace(' km/h', ''))}</em></span>` : ''}
        ${dist ? `<span><small>passo ai 100 m</small><b>${esc(tempo(Math.round((r.t * 100) / dist)))}</b><em>${esc(tempo(Math.round((pb.t * 100) / dist)))}</em></span>` : ''}
        ${ptQui && ptSuo ? `<span><small>punti</small><b>${ptQui}</b><em>${ptSuo}</em></span>` : ''}
      </div>
      <p class="confronto-legenda"><b>Grassetto</b>: questa gara · <em>corsivo</em>: personale</p>
      ${righe.length > 1 ? `
        <div class="confronto-passaggi" aria-label="Passaggi a confronto">
          <div class="cp cp-testa"><span>Metri</span><span>Questa</span><span>PB</span><span>Frazione</span></div>
          ${righe.map((x) => {
    const largo = Math.max(Math.round((Math.abs(x.df) / scala) * 50), x.df === 0 ? 0 : 2);
    return `
          <div class="cp">
            <span class="cp-m">${x.m} m</span>
            <span><b>${esc(tempo(x.q))}</b><small class="${classe(x.cum)}">${esc(differenza(x.cum) || '=')}</small></span>
            <span><em>${esc(tempo(x.p))}</em></span>
            <span class="cp-fraz"><i class="cp-barra" aria-hidden="true"><i class="${x.df <= 0 ? 'piu-veloce' : 'piu-lenta'}" style="${x.df <= 0 ? 'right:50%' : 'left:50%'};width:${largo}%"></i></i><small class="${classe(x.df)}">${esc(differenza(x.df) || '=')}</small></span>
          </div>`;
  }).join('')}
          <p class="fraz-nota">Sotto ogni passaggio: quanto sei avanti (−) o indietro (+) rispetto al personale. La barra: la frazione di quel tratto, più veloce (verde) o più lenta (rosso) di quella del personale.</p>
        </div>
        <ul class="confronto-frasi">
          ${guadagno && guadagno.df < 0 ? `<li>Guadagni di più tra <b>${tratto(guadagno)}</b>: <b class="buono">${esc(differenza(guadagno.df))}</b>.</li>` : ''}
          ${perdita && perdita.df > 0 ? `<li>Perdi di più tra <b>${tratto(perdita)}</b>: <b class="calo">${esc(differenza(perdita.df))}</b>.</li>` : ''}
          ${meta ? `<li>A metà gara (${meta.m} m) eri <b class="${classe(meta.cum)}">${esc(differenza(meta.cum) || 'pari')}</b> ${meta.cum ? 'rispetto al personale' : 'con il personale'}.</li>` : ''}
        </ul>`
    : `<p class="nota">${!qui ? 'Questa gara non ha i passaggi' : !suo ? 'Il personale non ha i passaggi (per esempio se viene da una gara letta a gara finita)' : 'I passaggi delle due gare non si possono confrontare'}: il confronto è solo sul tempo finale.</p>`}
    </div>`;
}

/** Scheda di un risultato: tempo, posizioni, punti e parziali disegnati. */
export function schedaRisultato({
  r, codice, batteria, nomeBatt, posTot, extra = '', nota = '', rif = '', etichette = [], confronto = false,
}) {
  const dist = metri(codice);
  const { passaggi, frazioni, delta, veloce, lenta } = analisiParziali(r, dist);
  const conParziali = passaggi.length > 1;
  const conBarre = delta.some((d) => d != null);
  const scala = Math.max(...delta.filter((d) => d != null).map(Math.abs), 1);
  // Andatura: prima metà contro seconda metà.
  let andatura = '';
  const meta = passaggi.find((p) => p.m === dist / 2);
  if (conParziali && meta && dist >= 100) {
    const prima = meta.t;
    const seconda = r.t - meta.t;
    const d = seconda - prima;
    andatura = `
      <div class="andatura">
        <span><small>Prima metà</small><b>${esc(tempo(prima))}</b></span>
        <span><small>Seconda metà</small><b>${esc(tempo(seconda))}</b></span>
        <span><small>${d <= 0 ? 'In progressione' : 'Calo'}</small><b class="${d <= 0 ? 'buono' : 'calo'}">${esc(differenza(d) || '0"00')}</b></span>
      </div>`;
  }
  const cifre = [
    r.pt ? `<div><b>${r.pt}</b><small class="titolo-con-info">punti${tastoInfo('punti', 'Come funzionano i punti World Aquatics')}</small></div>` : '',
    r.p ? `<div><b>${r.p}°</b><small>${/finale/i.test(nomeBatt ?? '') ? 'in finale' : /serie/i.test(nomeBatt ?? '') ? 'nella serie' : 'in batteria'}</small></div>` : '',
    posTot ? `<div><b>${posTot}°</b><small>in classifica</small></div>` : '',
    r.t && dist ? `<div><b>${esc(velocita(dist, r.t).replace(' km/h', ''))}</b><small>km/h di media</small></div>` : '',
  ].filter(Boolean);
  const seguito = r.k && eSeguito(r.k);
  return `
    <div class="dettaglio">
      <div class="dettaglio-testa">
        <div>
          <span class="dettaglio-tempo">${r.t ? esc(tempo(r.t)) : esc(r.x ?? '–')}</span>
          ${r.b ? `<span class="badge ${r.b === 'PB' ? 'badge-pb' : 'badge-sb'}">${r.b === 'PB' ? 'PERSONALE' : 'STAGIONALE'}</span>` : ''}
          ${htmlEtichette(etichette, { lunga: true })}
        </div>
        <span class="dettaglio-dove">${esc([nomeBatt ?? (batteria ? `Batteria ${batteria}` : ''), r.c ? `corsia ${r.c}` : ''].filter(Boolean).join(' · '))}</span>
      </div>
      ${(() => {
    // Personale (il controllore salva quello di prima in `pp`): migliorato di quanto, o quanto manca.
    // (il tasto "Confronta con il personale" è pronto ma tolto per ora, decisione di Christian del 19/12)
    const testo = r.t && r.pp && !r.x
      ? (r.t < r.pp ? `<b class="buono">${esc(differenza(r.t - r.pp))}</b> sul personale di prima (${esc(tempo(r.pp))})`
        : r.t === r.pp ? `Uguale al personale (${esc(tempo(r.pp))})`
          : `<b class="calo">${esc(differenza(r.t - r.pp))}</b> dal personale (${esc(tempo(r.pp))})`)
      : r.b === 'PB' && r.dp ? `<b class="buono">${esc(differenza(r.dp))}</b> sul personale di prima` : '';
    const tasto = CONFRONTO_ACCESO && confronto && r.k && r.t && !r.x && dist && !/^4x/i.test(codice ?? '')
      ? `<button type="button" class="tasto-confronta" data-confronta aria-expanded="false" aria-label="Confronta con il personale" title="Confronta con il personale">${ICONE.confronta}<span>Confronta</span></button>` : '';
    if (!testo && !tasto) return '';
    return `<div class="riga-personale"><p class="dettaglio-personale">${testo}</p>${tasto}</div>${tasto ? '<div data-confronto></div>' : ''}`;
  })()}
      ${nota}
      ${cifre.length ? `<div class="cifre-piccole" style="grid-template-columns:repeat(${cifre.length},minmax(0,1fr))">${cifre.join('')}</div>` : ''}
      ${conParziali ? `
        <div class="parziali-grafico ${conBarre ? '' : 'senza-barre'}" aria-label="Parziali">
          <div class="fraz fraz-testa"><span>Metri</span>${conBarre ? '<span class="fraz-testa-barra">rispetto al suo ritmo</span>' : ''}<span>Frazione</span><span>Passaggio</span></div>
          ${passaggi.map((p, i) => {
    const d = delta[i];
    const largo = d == null ? 0 : Math.max(Math.round((Math.abs(d) / scala) * 50), d === 0 ? 0 : 2);
    return `
            <div class="fraz ${lenta.includes(i) ? 'fraz-lenta' : ''} ${veloce.includes(i) ? 'fraz-veloce' : ''}">
              <span class="fraz-m">${p.m} m</span>
              ${conBarre ? `<span class="fraz-barra ${d == null ? 'fraz-barra-vuota' : ''}" aria-hidden="true">${d == null ? '' : `<i class="${d <= 0 ? 'piu-veloce' : 'piu-lenta'}" style="${d <= 0 ? 'right:50%' : 'left:50%'};width:${largo}%"></i>`}</span>` : ''}
              <span class="fraz-t">${esc(tempo(frazioni[i]))}${d != null ? `<small>${d === 0 ? '=' : esc(differenza(d))}</small>` : conBarre ? '<small>partenza</small>' : ''}</span>
              <span class="fraz-c">${esc(tempo(p.t))}${p.p ? ` <em>${p.p}°</em>` : ''}</span>
            </div>`;
  }).join('')}
          ${conBarre ? `<p class="fraz-legenda"><span class="voce-legenda"><span class="punto-legenda veloce-l"></span>più veloce del suo ritmo</span><span class="voce-legenda"><span class="punto-legenda lenta-l"></span>più lenta</span></p>
          ${veloce.length ? `<p class="fraz-nota">Migliore: <b class="buono">${veloce.map((i) => `${passaggi[i].m} m`).join(', ')}</b> · peggiore: <b class="calo">${lenta.map((i) => `${passaggi[i].m} m`).join(', ')}</b></p>` : ''}
          <p class="fraz-nota">Il ritmo è la media delle frazioni dopo la prima, che comprende la partenza e non si confronta.${passaggi.some((p) => p.p) ? ' ° = posizione al passaggio.' : ''}</p>`
    : `<p class="fraz-nota">Con due sole frazioni non c'è un ritmo da confrontare: la differenza tra le due metà è qui sotto.${passaggi.some((p) => p.p) ? ' ° = posizione al passaggio.' : ''}</p>`}
        </div>
        ${andatura}`
    : (r.t && dist > 50 ? '<p class="nota">Parziali non disponibili per questa gara.</p>' : '')}
      ${r.t ? '<div data-posizioni></div>' : ''}
      ${extra}
      ${rif ? `<a class="link-segnala" href="#/consigli?tipo=errore&rif=${encodeURIComponent(rif.slice(0, 200))}">Segnala un errore</a>` : ''}
      ${r.k ? `
        <div class="dettaglio-azioni">
          <a class="bottone bottone-secondario bottone-piccolo" href="#/atleta/${encodeURIComponent(r.k)}">Scheda atleta</a>
          <button class="bottone bottone-piccolo ${seguito ? 'bottone-secondario' : ''}" data-segui="${esc(r.k)}" data-nome="${esc(r.n)}">${seguito ? 'Seguito ✓' : 'Segui'}</button>
        </div>` : ''}
    </div>`;
}

function rigaRisultato(i, r, {
  posizione, sotto, indice, limiti = [],
} = {}) {
  const seguito = r.k && eSeguito(r.k);
  const etichette = [
    indice != null ? `<span class="punti punti-annata">${esc(scriviIndice(indice))} IA</span>` : '',
    r.b ? `<span class="badge ${r.b === 'PB' ? 'badge-pb' : 'badge-sb'}">${r.b}</span>` : '',
    htmlEtichette(limiti),
    r.pt ? `<span class="punti">${r.pt} pt</span>` : '',
  ].join('');
  return `
    <li class="risultato ${seguito ? 'seguito' : ''}">
      <button type="button" aria-expanded="false" data-i="${i}">
        <span class="pos"><b>${posizione ?? r.p ?? '–'}</b><small>${esc(sotto ?? (r.c ? `C${r.c}` : ''))}</small></span>
        <span class="chi"><b>${esc(r.n)}</b><small>${esc([r.y, r.s].filter(Boolean).join(' · '))}</small></span>
        <span class="quanto">
          ${r.t ? `<b>${esc(tempo(r.t))}</b>` : `<b class="stato">${esc(r.x ?? '–')}</b>`}
          ${etichette ? `<span class="etichette">${etichette}</span>` : ''}
        </span>
      </button>
    </li>`;
}

/* ---------- classifica: un concentramento o tutti, una categoria o tutte ---------- */

/** Codici di categoria di un atleta nella stagione della gara (es. ['R', 'R14']). */
const codiciDi = (r, sx, st) => (r.y && ['M', 'F'].includes(sx) ? codici(r.y, sx, st) : []);

/**
 * Le scelte possibili per la classifica di un evento: i concentramenti (sedi, con le date) se sono più di uno,
 * e le categorie degli atleti (con gli anni di Ragazzi e Juniores) se sono più di una.
 */
export function filtriClassifica(evento, { sx, st } = {}) {
  const sedi = new Map();
  for (const b of evento.b) {
    if (!b.sede) continue;
    const x = sedi.get(b.sede) ?? { sede: b.sede, dal: b.d ?? '', al: b.d ?? '' };
    if (b.d && (!x.dal || b.d < x.dal)) x.dal = b.d;
    if (b.d && (!x.al || b.d > x.al)) x.al = b.d;
    sedi.set(b.sede, x);
  }
  const presenti = new Set(evento.b.flatMap((b) => b.r.flatMap((r) => codiciDi(r, sx, st))));
  const cat = codiciPerSesso(sx).filter((c) => presenti.has(c));
  const larghe = cat.filter((c) => c.length <= 2 && !/\d/.test(c));
  return {
    sedi: sedi.size > 1 ? [...sedi.values()].sort((a, b) => a.dal.localeCompare(b.dal) || a.sede.localeCompare(b.sede)) : [],
    categorie: larghe.length > 1 || cat.length > larghe.length ? cat : [],
  };
}

/** L'evento con le sole batterie di un concentramento e i soli atleti di una categoria (se scelti). */
export function filtraEvento(evento, { sede = '', categoria = '', sx, st } = {}) {
  if (!sede && !categoria) return evento;
  return {
    ...evento,
    b: evento.b.filter((b) => !sede || b.sede === sede)
      .map((b) => ({ ...b, r: categoria ? b.r.filter((r) => codiciDi(r, sx, st).includes(categoria)) : b.r }))
      .filter((b) => b.r.length),
  };
}

/** Righe e HTML per la vista "batterie", "classifica" o "annata". Le righe servono ad aprire le schede. */
function costruisciElenco(evento, vista, contesto = {}) {
  const righe = [];
  // Etichette dei tempi limite (es. "Italiani") per ogni tempo.
  const lim = (r, b) => etichetteLimiti({
    t: r.t, c: evento.c, v: contesto.v, sx: contesto.sx, y: r.y, d: b?.d, k: r.k,
  });
  const posTot = posizioniClassifica(evento);
  const conTurni = new Set(evento.b.map((b) => b.tu)).size > 1;
  if (vista === 'annata') {
    // Piccola classifica interna: chi è andato meglio rispetto ai migliori d'Italia della sua annata.
    const { conTempo, posizioni } = classificaEvento(evento);
    const { annate, v, sx } = contesto;
    const conIndice = conTempo.map((x) => ({
      x,
      indice: indiceAnnata(x.r.t, riferimento({
        c: evento.c, v, sx, y: x.r.y,
      }, annate?.ora, annate?.prima)),
    }));
    const ordinati = [...conIndice.filter((z) => z.indice != null).sort((a, b) => b.indice - a.indice), ...conIndice.filter((z) => z.indice == null)];
    const pezzi = ordinati.map(({ x, indice }, n) => {
      const et = lim(x.r, x.b);
      righe.push({
        r: x.r, codice: evento.c, batteria: x.b.n, nomeBatt: nomeBatteria(x.b, conTurni), posTot: posizioni.get(x.r), d: x.b.d, etichette: et,
      });
      return rigaRisultato(righe.length - 1, x.r, {
        posizione: indice != null ? n + 1 : '–', sotto: indice != null ? `${posizioni.get(x.r)}° cl.` : '', indice, limiti: et,
      });
    });
    return {
      righe,
      html: `<p class="nota" style="margin-top:10px">${tastoInfo('annata', 'Come funziona l\'Indice annata')}Indice annata (IA): il tempo rispetto alla media dei 10 migliori d'Italia nati nello stesso anno, in questa gara e vasca (100 = come loro, più alto = meglio). Sotto la posizione, quella in classifica.</p>
        <ol class="risultati" style="margin-top:8px">${pezzi.join('')}</ol>`,
    };
  }
  if (vista === 'batterie') {
    // Le batterie sono di un solo concentramento (sede): mai mescolate con quelle di un altro.
    const batterie = contesto.sede ? evento.b.filter((b) => b.sede === contesto.sede) : evento.b;
    const html = batterie.map((b) => `
      <h3 class="batteria-titolo ${b.fi ? 'titolo-finale' : ''}"><span>${esc(nomeBatteria(b, conTurni))}</span><span>${esc([b.sede, b.d ? periodo(b.d) : ''].filter(Boolean).join(' · '))}</span></h3>
      <ol class="risultati">${b.r.map((r) => {
    const et = lim(r, b);
    righe.push({
      r, codice: evento.c, batteria: b.n, nomeBatt: nomeBatteria(b, conTurni), posTot: posTot(r), d: b.d, etichette: et,
    });
    return rigaRisultato(righe.length - 1, r, { limiti: et });
  }).join('')}</ol>`).join('');
    return { righe, html };
  }
  const { conTempo, senza, posizioni } = classificaEvento(filtraEvento(evento, contesto));
  const pezzi = conTempo.map((x) => {
    const pos = posizioni.get(x.r);
    const et = lim(x.r, x.b);
    righe.push({
      r: x.r, codice: evento.c, batteria: x.b.n, nomeBatt: nomeBatteria(x.b, conTurni), posTot: pos, d: x.b.d, etichette: et,
    });
    return rigaRisultato(righe.length - 1, x.r, { posizione: pos, sotto: x.b.catBreve ?? siglaBatteria(x.b), limiti: et });
  });
  for (const x of senza) {
    righe.push({ r: x.r, codice: evento.c, batteria: x.b.n, nomeBatt: nomeBatteria(x.b, conTurni), posTot: null });
    pezzi.push(rigaRisultato(righe.length - 1, x.r, { posizione: '–', sotto: x.b.catBreve ?? siglaBatteria(x.b) }));
  }
  return { righe, html: `<ol class="risultati" style="margin-top:12px">${pezzi.join('')}</ol>` };
}

export async function vistaGara(id) {
  clearInterval(timerTribuna);
  const qui = () => percorso() === `gara/${id}`;
  if (!giaInCache(`gara:${id}`)) caricamento('Apro la gara…', { tab: 'gare' });
  // Etichette dei tempi limite: si caricano insieme alla gara.
  const etichettePronte = preparaEtichette();

  let gara;
  try {
    [gara] = await Promise.all([leggiGaraCache(id), etichettePronte]);
  } catch (err) {
    if (qui()) paginaErrore(err);
    return;
  }
  if (!qui()) return;
  const voce = (stato.gare ?? []).find((g) => g.id === id);
  if (!gara || (!gara.categorie?.length && voce)) {
    if (voce) {
      paginaSenzaRisultati(voce, gara);
      return;
    }
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">Gara non trovata</h1><p class="intro">Torna all'<a href="#/gare">elenco delle gare</a>.</p></main>${tabBar('gare')}`);
    return;
  }
  const categorie = gara.categorie ?? [];
  // "Tutti": per ogni sesso con almeno due categorie, tutte le categorie insieme, in un'unica classifica per gara
  // (gli assoluti). Si leggono i documenti di tutte le sue categorie solo quando si sceglie.
  const tutteLeCategorie = ['F', 'M'].map((sx) => {
    const sue = categorie.filter((c) => c.sx === sx);
    if (sue.length < 2) return null;
    return {
      id: `tutti-${sx.toLowerCase()}`,
      nome: sx === 'F' ? 'Tutte · Femmine' : 'Tutti · Maschi',
      sx,
      tutte: true,
      docs: sue.flatMap((c) => c.docs),
      nomeDoc: new Map(sue.flatMap((c) => c.docs.map((d) => [d, c.nome]))),
    };
  }).filter(Boolean);
  const scelte = [...tutteLeCategorie, ...categorie];
  if (!categorie.length) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">${esc(gara.nome)}</h1><div class="vuoto"><strong>Ancora nessun risultato</strong>Appena escono li trovi qui.</div></main>${tabBar('gare')}`);
    return;
  }
  const live = statoGara(gara) === 'live';
  const tribuna = memoria('tribuna') === true;
  const durata = live ? 30_000 : 600_000;
  // Più concentramenti (sedi): ognuno è una gara a sé, con le sue batterie (z nell'indirizzo). La classifica
  // è del concentramento o, a scelta, totale (t=tutti).
  const sediGara = (gara.sedi ?? []).length > 1 ? gara.sedi : [];
  const sedeDi = () => {
    const z = parametriHash().get('z');
    return sediGara.includes(z) ? z : '';
  };

  // Categoria, gara e vista scelte: stanno nell'indirizzo, ma si cambiano senza ricaricare la pagina.
  const scelta = () => {
    const p = parametriHash();
    const cat = scelte.find((c) => c.id === p.get('c')) ?? scelte.find((c) => c.id === memoria(`cat-${id}`)) ?? categorie[0];
    return { cat, e: p.get('e'), v: p.get('v') };
  };
  const vai = (params) => {
    const { cat, e, v } = scelta();
    const attuali = parametriHash();
    const tieni = Object.fromEntries(['z', 'k', 't'].filter((x) => attuali.get(x)).map((x) => [x, attuali.get(x)]));
    const q = new URLSearchParams({
      c: cat.id, ...(e ? { e } : {}), ...(v ? { v } : {}), ...tieni, ...params,
    });
    for (const x of ['z', 'k', 't']) if (!q.get(x)) q.delete(x);
    if (params.c && params.c !== cat.id) q.delete('e');
    history.replaceState(null, '', `#/gara/${encodeURIComponent(id)}?${q}`);
    mostraCategoria({ aggiornamento: true });
  };
  const documentiDi = (cat) => cat.docs.map((d) => giaInCache(`cat:${id}:${d}`));
  let righe = [];
  let aperta = null;
  // Arrivati da una notifica (a: l'atleta) o dalle staffette di una squadra (rt: il tempo, rs: la squadra):
  // si apre subito quel risultato, una volta sola.
  const cercato = (() => {
    const q = parametriHash();
    return { a: q.get('a'), rt: Number(q.get('rt')) || null, rs: q.get('rs') };
  })();
  let cercatoFatto = !cercato.a && !cercato.rt;
  const pulito = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
  const eCercato = (r) => (cercato.a ? r?.k === cercato.a
    : Boolean(cercato.rt) && r?.t === cercato.rt
      && (!cercato.rs || [r.s, r.n].some((x) => pulito(x) && (pulito(x).includes(pulito(cercato.rs)) || pulito(cercato.rs).includes(pulito(x))))));
  const apriCercato = () => {
    if (cercatoFatto) return;
    cercatoFatto = true;
    const i = righe.findIndex((x) => eCercato(x.r));
    const b = i >= 0 ? radice.querySelector(`.risultato > button[data-i="${i}"]`) : null;
    if (b) {
      b.click();
      b.scrollIntoView({ block: 'center' });
    }
    const q = parametriHash();
    ['a', 'rt', 'rs', 'sx'].forEach((x) => q.delete(x));
    history.replaceState(null, '', `#/gara/${encodeURIComponent(id)}?${q}`);
  };

  const pagina = ({
    cat, eventi, evento, vista, caricando, annate, sede = '', tutti = false,
  }) => {
    // (gare a gara finita, e gare in diretta che escono solo come classifiche, gara per gara, come in Toscana)
    const soloClassifica = gara.fonte === 'italia' || gara.soloClassifica === true;
    // ("Tutti": solo la classifica, perché le batterie sono di una categoria alla volta)
    const senzaBatterie = soloClassifica || cat.tutte === true;
    let elenco = { righe: [], html: '' };
    // L'evento è già quello del concentramento (o di tutti, nella classifica totale). In classifica anche la categoria (k).
    const st = evento ? stagioneDi(evento.b.find((b) => b.d)?.d ?? gara.dal) : null;
    const filtri = evento && vista === 'classifica' ? filtriClassifica(evento, { sx: cat.sx, st }) : { sedi: [], categorie: [] };
    const p = parametriHash();
    const categoria = filtri.categorie.includes(p.get('k')) ? p.get('k') : '';
    const atleti = evento ? evento.b.reduce((t, b) => t + b.r.length, 0) : 0;
    if (evento) {
      elenco = costruisciElenco(evento, vista, {
        annate, v: gara.vasca, sx: cat.sx, st, categoria,
      });
    }
    const conScopo = vista === 'classifica' && Boolean(sede);
    const sceltaFiltri = conScopo || filtri.categorie.length ? `
          <div class="filtri-classifica">
            ${conScopo ? `<label class="campo-mini">Classifica
              <select data-t>
                <option value="">Solo questo concentramento</option>
                <option value="tutti" ${tutti ? 'selected' : ''}>Totale (tutti i concentramenti)</option>
              </select></label>` : ''}
            ${filtri.categorie.length ? `<label class="campo-mini">Categoria
              <select data-k>
                <option value="">Tutte le categorie</option>
                ${filtri.categorie.map((c) => `<option value="${esc(c)}" ${c === categoria ? 'selected' : ''}>${esc(['R', 'J'].includes(c) ? `${nomeCodice(c, cat.sx)} (tutti gli anni)` : nomeCodice(c, cat.sx))}</option>`).join('')}
              </select></label>` : ''}
          </div>` : '';
    righe = elenco.righe;
    aperta = null;
    return `
      ${barraTop({
    indietro: true,
    azioni: `
      ${live ? `<button class="tasto-icona" data-azione="aggiorna" aria-label="Aggiorna i risultati">${ICONE.aggiorna}</button>` : ''}
      <button class="tasto-icona" data-azione="condividi" aria-label="Condividi la gara">${ICONE.condividiTasto}</button>
      <button class="tasto-icona ${tribuna ? 'attivo' : ''}" data-azione="tribuna" aria-pressed="${tribuna}" aria-label="Modalità tribuna: caratteri grandi e schermo acceso">${ICONE.tribuna}</button>`,
  })}
      <main class="pagina">
        <div class="testa-gara stato-${statoGara(gara)}">
          <div class="riga"><span class="sottotitolo">${esc([gara.luogo, periodo(gara.dal, gara.al), gara.vasca ? `vasca ${gara.vasca} m` : ''].filter(Boolean).join(' · '))}</span>${etichettaStato(gara)}</div>
          <h1>${esc(gara.nome)}</h1>
          ${sede ? `<p class="sottotitolo" style="margin-top:4px">${esc(sede)}</p>` : ''}
        </div>
        <a class="bottone bottone-secondario bottone-piccolo link-squadre-gara" href="${esc(indirizzoSquadre())}">Squadre in gara</a>
        <nav class="chips" aria-label="Categorie">
          ${scelte.map((c) => `<button class="chip ${c.tutte ? 'chip-tutti' : ''}" data-c="${esc(c.id)}" aria-pressed="${c.id === cat.id}">${esc(c.nome)}</button>`).join('')}
        </nav>
        ${caricando ? '<p class="caricamento" role="status">Carico i risultati…</p>' : evento ? `
          <nav class="chips" aria-label="Gare" style="margin-top:8px">
            ${eventi.map((e) => `<button class="chip" data-e="${esc(e.c)}" aria-pressed="${e.c === evento.c}">${esc(nomeGara(e.c, { breve: true }))}</button>`).join('')}
          </nav>
          <h2 class="evento-titolo">${esc(evento.n || nomeGara(evento.c))}</h2>
          <p class="sottotitolo">${esc(cat.nome)} · ${senzaBatterie || tutti ? '' : `${evento.b.length} ${evento.b.length === 1 ? 'batteria' : 'batterie'} · `}${atleti} ${atleti === 1 ? 'atleta' : 'atleti'}${tutti ? ' in tutti i concentramenti' : ''}</p>
          ${soloClassifica ? `<p class="nota" style="margin-top:8px">${gara.fonte === 'italia' ? 'Risultati a gara finita: classifica completa, senza batterie e parziali.' : 'Classifiche gara per gara, appena escono: senza batterie.'}</p>` : ''}
          ${cat.tutte ? '<p class="nota" style="margin-top:8px">Tutte le categorie insieme, in ordine di tempo. Accanto alla posizione, la categoria.</p>' : ''}
          <div class="segmenti" role="tablist" aria-label="Vista">
            ${senzaBatterie ? '' : `<button class="segmento" role="tab" data-v="batterie" aria-selected="${vista === 'batterie'}">Batterie</button>`}
            <button class="segmento" role="tab" data-v="classifica" aria-selected="${vista === 'classifica'}">Classifica</button>
            ${gara.vasca && ['M', 'F'].includes(cat.sx) ? `<button class="segmento" role="tab" data-v="annata" aria-selected="${vista === 'annata'}">Annata</button>` : ''}
          </div>
          ${sceltaFiltri}
          ${elenco.html}
          <p class="nota" style="margin-top:16px">Tocca un nome per la sua gara: parziali, punti e posizioni. Punti World Aquatics; PB = nuovo personale, SB = migliore della stagione.</p>`
    : '<div class="vuoto" style="margin-top:16px"><strong>Ancora nessun risultato</strong>Appena escono li trovi qui.</div>'}
      </main>
      ${tabBar('gare')}`;
  };

  const collega = (el) => {
    el.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => vai({ c: b.dataset.c })));
    el.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', () => vai({ e: b.dataset.e })));
    el.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => vai({ v: b.dataset.v })));
    el.querySelector('[data-t]')?.addEventListener('change', (e) => vai({ t: e.target.value }));
    el.querySelector('[data-k]')?.addEventListener('change', (e) => vai({ k: e.target.value }));
    // Un risultato aperto alla volta; la scheda si disegna solo quando si apre.
    el.querySelectorAll('.risultato > button').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.i);
      const prima = el.querySelector('.risultato > button[aria-expanded="true"]');
      if (prima) {
        prima.setAttribute('aria-expanded', 'false');
        prima.parentElement.querySelector('.dettaglio')?.remove();
      }
      if (aperta === i) {
        aperta = null;
        return;
      }
      aperta = i;
      b.setAttribute('aria-expanded', 'true');
      const rx = righe[i];
      b.insertAdjacentHTML('afterend', schedaRisultato({
        ...rx,
        confronto: true,
        rif: [decodeURIComponent(location.hash.replace(/^#\//, '').split('?')[0]), rx.codice ? nomeGara(rx.codice, { breve: true }) : '', rx.nomeBatt,
          rx.r?.n, rx.r?.t ? tempo(rx.r.t) : rx.r?.x].filter(Boolean).join(' · '),
      }));
      const scheda = b.nextElementSibling;
      scheda.querySelector('[data-segui]')?.addEventListener('click', (e) => seguiAtleta(e.currentTarget.dataset.segui, e.currentTarget.dataset.nome, e.currentTarget));
      scheda.querySelector('[data-confronta]')?.addEventListener('click', (e) => {
        const box = scheda.querySelector('[data-confronto]');
        const aperto = Boolean(box.innerHTML);
        e.currentTarget.setAttribute('aria-expanded', String(!aperto));
        if (aperto) {
          box.innerHTML = '';
          return;
        }
        mostraConfronto(box, {
          r: rx.r, codice: rx.codice, vasca: gara.vasca, data: rx.d ?? gara.dal, garaId: id, sx: scelta().cat.sx,
        });
      });
      // Dove si piazza questo tempo nelle graduatorie della stagione (Lazio e Italia).
      const { cat } = scelta();
      const riga = righe[i];
      riempiPosizioni(scheda, {
        t: riga.r.t, c: riga.codice, v: gara.vasca, sx: cat.sx, st: stagioneDi(riga.d ?? gara.dal), y: riga.r.y, k: riga.r.k,
      });
      riempiAnnata(scheda, {
        t: riga.r.t, c: riga.codice, v: gara.vasca, sx: cat.sx, st: stagioneDi(riga.d ?? gara.dal), y: riga.r.y,
      });
      const sotto = scheda.getBoundingClientRect().bottom - (window.innerHeight - 90);
      if (sotto > 0) window.scrollBy({ top: Math.min(sotto, b.getBoundingClientRect().top - 70), behavior: 'smooth' });
    }));
    el.querySelector('[data-azione="tribuna"]').addEventListener('click', () => {
      memoria('tribuna', !tribuna);
      vistaGara(id);
    });
    el.querySelector('[data-azione="aggiorna"]')?.addEventListener('click', () => aggiornaDaRete({ manuale: true }));
    // (il link porta a quello che si sta guardando: gara, concentramento, categoria e gara nuotata)
    el.querySelector('[data-azione="condividi"]').addEventListener('click', () => condividiLink({
      titolo: gara.nome,
      testo: `${gara.nome}${gara.luogo ? ` · ${gara.luogo}` : ''} su Cloro`,
      url: `${location.origin}/${location.hash}`,
    }));
  };

  /** Gara con più concentramenti aperta senza dire quale (per esempio da un vecchio collegamento): si sceglie qui. */
  const paginaConcentramenti = (cat, e) => {
    const voceElenco = (stato.gare ?? []).find((g) => g.id === id);
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina">
        <div class="testa-gara stato-${statoGara(gara)}">
          <div class="riga"><span class="sottotitolo">${esc([gara.luogo, periodo(gara.dal, gara.al), gara.vasca ? `vasca ${gara.vasca} m` : ''].filter(Boolean).join(' · '))}</span>${etichettaStato(gara)}</div>
          <h1>${esc(gara.nome)}</h1>
        </div>
        <p class="intro" style="margin-top:12px">Questa gara si svolge in più concentramenti, ognuno con le sue batterie: apri il tuo.</p>
        <ul class="elenco-gare">${sediGara.map((x) => cartaGara({
    ...gara, id, sede: x, conta: voceElenco?.sedi?.find((y) => y.n === x)?.conta,
  }, { href: `#/gara/${encodeURIComponent(id)}?${new URLSearchParams({ z: x, c: cat.id, ...(e ? { e } : {}) })}` })).join('')}</ul>
      </main>
      ${tabBar('gare')}`);
  };

  /** Indirizzo delle squadre in gara (del concentramento, se ce ne sono più di uno). */
  const indirizzoSquadre = (squadra = '') => {
    const z = sedeDi();
    return `#/gara/${encodeURIComponent(id)}?${new URLSearchParams({ ...(z ? { z } : {}), s: 'squadre', ...(squadra ? { sq: squadra } : {}) })}`;
  };
  /** Indirizzo di una gara (evento) della pagina: categoria e codice, nel concentramento. */
  const indirizzoEvento = (c, codice) => {
    const z = sedeDi();
    return `#/gara/${encodeURIComponent(id)}?${new URLSearchParams({ ...(z ? { z } : {}), c, e: codice, v: 'batterie' })}`;
  };

  /**
   * Squadre in gara: tutte le società del concentramento, poi gli atleti di una con le loro gare (ognuna porta
   * alla sua gara). Servono le categorie del concentramento: si leggono solo quelle (una volta per sede).
   */
  const mostraSquadre = async (sede) => {
    const squadraScelta = parametriHash().get('sq') ?? '';
    const testa = `
      ${barraTop({ indietro: true })}
      <main class="pagina">
        <div class="testa-gara stato-${statoGara(gara)}">
          <div class="riga"><span class="sottotitolo">${esc([gara.luogo, periodo(gara.dal, gara.al), gara.vasca ? `vasca ${gara.vasca} m` : ''].filter(Boolean).join(' · '))}</span>${etichettaStato(gara)}</div>
          <h1>${esc(gara.nome)}</h1>
          ${sede ? `<p class="sottotitolo" style="margin-top:4px">${esc(sede)}</p>` : ''}
        </div>`;
    disegna(`${testa}<p class="caricamento" role="status">Carico le squadre…</p></main>${tabBar('gare')}`);
    let letti;
    try {
      const tutti = categorie.flatMap((c) => c.docs.map((d) => ({ c, d })));
      const prefisso = (d) => String(d).split('~')[0];
      const sedeDi2 = new Map();
      for (const { d } of tutti) {
        const x = giaInCache(`cat:${id}:${d}`);
        if (x?.sede) sedeDi2.set(prefisso(d), x.sede);
      }
      const daLeggere = tutti.filter(({ d }) => !sede || !sedeDi2.has(prefisso(d)) || sedeDi2.get(prefisso(d)) === sede);
      letti = (await Promise.all(daLeggere.map(({ c, d }) => leggiCategoriaCache(id, d, durata).then((x) => ({ c, x })))))
        .filter(({ x }) => x && (!sede || x.sede === sede));
    } catch (err) {
      if (qui()) paginaErrore(err);
      return;
    }
    if (!qui()) return;
    const squadre = new Map();
    for (const { c, x } of letti) {
      for (const ev of x.eventi ?? []) {
        const conTurni = new Set((ev.b ?? []).map((b) => b.tu)).size > 1;
        for (const b of ev.b ?? []) {
          for (const r of b.r ?? []) {
            if (!r.s) continue;
            if (!squadre.has(r.s)) squadre.set(r.s, { n: r.s, atleti: new Map(), staffette: [] });
            const sq = squadre.get(r.s);
            const voce = {
              c: ev.c, cat: c.id, catNome: c.nome, t: r.t, x: r.x, b: r.b, d: b.d, batt: nomeBatteria(b, conTurni),
              limiti: etichetteLimiti({
                t: r.t, c: ev.c, v: gara.vasca, sx: x.sx, y: r.y, d: b.d, k: r.k,
              }),
            };
            if (/x/i.test(ev.c)) {
              sq.staffette.push(voce);
              continue;
            }
            const chi = r.k || `${r.n}|${r.y ?? ''}`;
            if (!sq.atleti.has(chi)) sq.atleti.set(chi, { k: r.k, n: r.n, y: r.y, gare: [] });
            sq.atleti.get(chi).gare.push(voce);
          }
        }
      }
    }
    const rigaGara = (g) => `
      <li><a class="riga-gara-squadra" href="${esc(indirizzoEvento(g.cat, g.c))}">
        <span class="cosa"><b>${esc(nomeGara(g.c, { breve: true }))}</b><small>${esc([g.catNome, g.batt, g.d ? periodo(g.d) : ''].filter(Boolean).join(' · '))}</small></span>
        <span class="quanto">${g.t ? `<b>${esc(tempo(g.t))}</b>` : `<b class="stato">${esc(g.x ?? '–')}</b>`}${g.b ? `<span class="badge ${g.b === 'PB' ? 'badge-pb' : 'badge-sb'}">${g.b}</span>` : ''}${htmlEtichette(g.limiti)}</span>
      </a></li>`;
    const ordinaGare = (a, b) => ordineGara(a.c) - ordineGara(b.c) || String(a.d ?? '').localeCompare(String(b.d ?? ''));
    const sq = squadraScelta ? squadre.get(squadraScelta) : null;
    if (sq) {
      const atleti = [...sq.atleti.values()].sort((a, b) => a.n.localeCompare(b.n, 'it'));
      disegna(`${testa}
        <p style="margin-top:12px"><a href="${esc(indirizzoSquadre())}">← Tutte le squadre in gara</a></p>
        <h2 class="evento-titolo">${esc(sq.n)}</h2>
        <p class="sottotitolo">${atleti.length} ${atleti.length === 1 ? 'atleta' : 'atleti'}${sq.staffette.length ? ` · ${sq.staffette.length} ${sq.staffette.length === 1 ? 'staffetta' : 'staffette'}` : ''}</p>
        <ul class="elenco atleti-in-gara">${atleti.map((a) => `
          <li class="scheda">
            ${a.k ? `<a class="chi" href="#/atleta/${encodeURIComponent(a.k)}"><b>${esc(a.n)}</b><small>${esc([a.y, 'scheda atleta'].filter(Boolean).join(' · '))}</small></a>` : `<span class="chi"><b>${esc(a.n)}</b><small>${esc(a.y ?? '')}</small></span>`}
            <ul class="gare-in-gara">${[...a.gare].sort(ordinaGare).map(rigaGara).join('')}</ul>
          </li>`).join('')}
          ${sq.staffette.length ? `<li class="scheda"><span class="chi"><b>Staffette</b></span><ul class="gare-in-gara">${[...sq.staffette].sort(ordinaGare).map(rigaGara).join('')}</ul></li>` : ''}
        </ul>
        <p class="nota" style="margin-top:12px">Tocca una gara per aprirla.</p>
      </main>${tabBar('gare')}`);
      return;
    }
    const elenco = [...squadre.values()].map((x) => ({
      ...x, nAtleti: x.atleti.size, nGare: [...x.atleti.values()].reduce((t, a) => t + a.gare.length, 0),
    })).sort((a, b) => b.nAtleti - a.nAtleti || a.n.localeCompare(b.n, 'it'));
    const voce = (x) => `<li><a class="voce-squadra-gara" href="${esc(indirizzoSquadre(x.n))}"><b>${esc(x.n)}</b><small>${esc([`${x.nAtleti} ${x.nAtleti === 1 ? 'atleta' : 'atleti'}`, `${x.nGare} ${x.nGare === 1 ? 'gara' : 'gare'}`, x.staffette.length ? `${x.staffette.length} ${x.staffette.length === 1 ? 'staffetta' : 'staffette'}` : ''].filter(Boolean).join(' · '))}</small></a></li>`;
    disegna(`${testa}
        <p style="margin-top:12px"><a href="#/gara/${encodeURIComponent(id)}${sede ? `?z=${encodeURIComponent(sede)}` : ''}">← Torna alla gara</a></p>
        <div class="sezione-testa" style="margin-top:8px"><h2 class="sezione-titolo">Squadre in gara</h2><span class="nota">${elenco.length}</span></div>
        ${elenco.length > 8 ? '<label class="cerca"><input type="search" data-filtro-squadre placeholder="Cerca una squadra" aria-label="Cerca una squadra"></label>' : ''}
        ${elenco.length ? `<ul class="elenco squadre-in-gara" data-elenco-squadre>${elenco.map(voce).join('')}</ul>` : '<div class="vuoto"><strong>Ancora nessuna squadra</strong>Appena escono i risultati le trovi qui.</div>'}
      </main>${tabBar('gare')}`, (el) => {
      const box = el.querySelector('[data-elenco-squadre]');
      el.querySelector('[data-filtro-squadre]')?.addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        box.innerHTML = elenco.filter((x) => !q || x.n.toLowerCase().includes(q)).map(voce).join('') || '<li class="nota">Nessuna squadra.</li>';
      });
    });
  };

  const mostraCategoria = async ({ aggiornamento = false } = {}) => {
    const { cat, e, v } = scelta();
    memoria(`cat-${id}`, cat.id);
    const vista = v === 'annata' && gara.vasca && ['M', 'F'].includes(cat.sx) ? 'annata'
      : gara.fonte === 'italia' || gara.soloClassifica === true || cat.tutte === true || v === 'classifica' ? 'classifica' : 'batterie';
    let sede = sedeDi();
    const atletaCercato = parametriHash().get('a');
    // Una staffetta da aprire (dalla pagina della squadra) va cercata come un atleta: nel suo concentramento.
    const staffettaCercata = !cercatoFatto && Boolean(cercato.rt);
    if (sediGara.length && !sede && !atletaCercato && !staffettaCercata) {
      paginaConcentramenti(cat, e);
      return;
    }
    if (parametriHash().get('s') === 'squadre') {
      await mostraSquadre(sede);
      return;
    }
    let docs = documentiDi(cat);
    if (docs.some((d) => d === undefined)) {
      disegna(pagina({ cat, caricando: true, sede }), collega, { aggiornamento, classeBody: tribuna ? 'tribuna' : '' });
      try {
        docs = await Promise.all(cat.docs.map((d) => leggiCategoriaCache(id, d, durata)));
      } catch (err) {
        if (qui()) paginaErrore(err);
        return;
      }
      if (!qui() || scelta().cat.id !== cat.id) return;
    }
    if (sediGara.length && !sede) {
      // Da una scheda atleta (a) o da una staffetta (rt): il concentramento dove ha gareggiato.
      const trovato = atletaCercato ? (r) => r.k === atletaCercato : eCercato;
      const suo = docs.find((d) => d?.eventi?.some((ev) => (!e || !staffettaCercata || ev.c === e) && ev.b?.some((b) => b.r?.some(trovato))))?.sede;
      if (!suo || !sediGara.includes(suo)) {
        paginaConcentramenti(cat, e);
        return;
      }
      sede = suo;
      const q = parametriHash();
      q.set('z', suo);
      q.delete('a');
      history.replaceState(null, '', `#/gara/${encodeURIComponent(id)}?${q}`);
    }
    // "Tutti": ogni documento si porta dietro il nome della sua categoria.
    if (cat.tutte) docs = docs.map((x, i) => (x ? { ...x, catNome: cat.nomeDoc.get(cat.docs[i]) } : x));
    // Le batterie (e l'annata) sono solo del concentramento; la classifica anche di tutti, se si sceglie.
    const unisci = (elenco) => unisciCategoria(elenco, { tutte: cat.tutte === true });
    const eventi = unisci(sede ? docs.filter((d) => d && d.sede === sede) : docs);
    const codice = (eventi.find((x) => x.c === e) ?? eventi[0])?.c;
    const tutti = Boolean(sede) && vista === 'classifica' && parametriHash().get('t') === 'tutti';
    const evento = (tutti ? unisci(docs) : eventi).find((x) => x.c === codice);
    let annate = null;
    if (vista === 'annata' && evento) {
      const st = stagioneDi(evento.b.find((b) => b.d)?.d ?? gara.dal);
      if (!giaInCache(`annate:${st}`)) disegna(pagina({ cat, caricando: true, sede }), collega, { aggiornamento: true, classeBody: tribuna ? 'tribuna' : '' });
      annate = await annateDi(st);
      if (!qui() || scelta().cat.id !== cat.id) return;
    }
    disegna(pagina({
      cat, eventi, evento, vista, annate, sede, tutti,
    }), collega, { aggiornamento: true, classeBody: tribuna ? 'tribuna' : '' });
    apriCercato();
  };

  /**
   * Risultati dal server (non dalla copia sul telefono): la gara (categorie nuove) e le categorie aperte.
   * Con il tasto Aggiorna (`manuale`) si dice sempre com'è andata; in diretta si ridisegna solo se c'è del nuovo
   * e nessuna scheda è aperta.
   */
  let aggiornando = false;
  const aggiornaDaRete = async ({ manuale = false } = {}) => {
    if (aggiornando) return;
    aggiornando = true;
    const { cat } = scelta();
    const tasto = radice.querySelector('[data-azione="aggiorna"]');
    if (manuale && tasto) {
      tasto.disabled = true;
      tasto.classList.add('gira');
    }
    try {
      const [garaNuova, ...docs] = await Promise.all([api.leggiGaraRete(id), ...cat.docs.map((d) => api.leggiCategoriaRete(id, d))]);
      const prima = cat.docs.map((d) => JSON.stringify(giaInCache(`cat:${id}:${d}`) ?? null)).join('\n');
      cat.docs.forEach((d, i) => stato.cache.set(`cat:${id}:${d}`, { valore: docs[i], quando: Date.now() }));
      const categorieCambiate = garaNuova && JSON.stringify(garaNuova.categorie ?? []) !== JSON.stringify(gara.categorie ?? []);
      if (garaNuova) stato.cache.set(`gara:${id}`, { valore: garaNuova, quando: Date.now() });
      const cambiato = categorieCambiate || docs.map((x) => JSON.stringify(x ?? null)).join('\n') !== prima;
      if (!qui()) return;
      const ora = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      if (manuale) avviso(cambiato ? `Risultati aggiornati alle ${ora}.` : `Nessun risultato nuovo: controllato alle ${ora}.`);
      if (categorieCambiate) vistaGara(id);
      else if (cambiato && (manuale || aperta === null)) mostraCategoria({ aggiornamento: true });
    } catch {
      if (manuale && qui()) avviso('Aggiornamento non riuscito: controlla la connessione e riprova.', 'errore');
    } finally {
      aggiornando = false;
      const t = radice.querySelector('[data-azione="aggiorna"]');
      if (t) {
        t.disabled = false;
        t.classList.remove('gira');
      }
    }
  };

  // Staffetta di una squadra senza la categoria: si cerca in quale categoria (e concentramento) c'è.
  if (cercato.rt && !parametriHash().get('c')) {
    const q0 = parametriHash();
    const e = q0.get('e');
    const sx = q0.get('sx');
    // (c.gare: [{ c: codice, n, conta }])
    const haGara = (c) => !e || !c.gare?.length || c.gare.some((x) => (x?.c ?? x) === e);
    const possibili = categorie.filter((c) => haGara(c) && (!sx || !c.sx || c.sx === sx || c.sx === 'X'));
    for (const c of possibili.slice(0, 12)) {
      // eslint-disable-next-line no-await-in-loop
      const docs = await Promise.all(c.docs.map((d) => leggiCategoriaCache(id, d, durata).catch(() => null)));
      const doc = docs.find((x) => x?.eventi?.some((ev) => (!e || ev.c === e) && ev.b?.some((b) => b.r?.some(eCercato))));
      if (!doc) continue;
      const q = parametriHash();
      q.set('c', c.id);
      if (sediGara.length && doc.sede) q.set('z', doc.sede);
      history.replaceState(null, '', `#/gara/${encodeURIComponent(id)}?${q}`);
      break;
    }
    if (!qui()) return;
  }

  await mostraCategoria();

  // Dati più freschi arrivati dopo la copia salvata sul telefono: si ridisegna (se non c'è una scheda aperta).
  const fresco = (e) => {
    if (!qui()) {
      window.removeEventListener('cloro:fresco', fresco);
      return;
    }
    if (e.detail.chiave.startsWith(`cat:${id}:`) && aperta === null) mostraCategoria({ aggiornamento: true });
  };
  window.addEventListener('cloro:fresco', fresco);

  // Tribuna: schermo acceso e, durante la gara, risultati che si aggiornano da soli.
  tieniAcceso(tribuna);
  if (live) {
    timerTribuna = setInterval(() => {
      if (!qui()) {
        clearInterval(timerTribuna);
        tieniAcceso(false);
        return;
      }
      if (document.visibilityState === 'visible' && aperta === null) aggiornaDaRete();
    }, tribuna ? 30_000 : 60_000);
  }
}

