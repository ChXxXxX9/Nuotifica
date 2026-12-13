// Coppa Brema (per ora le gare del Lazio; il resto d'Italia è in arrivo): animazione d'ingresso e menu con le
// classifiche di squadre, gare e atleti (generali e di concentramento), "Quanto vale un tempo" in punti Brema e
// collegamenti ai concentramenti. Un solo documento (brema/classifica) calcolato dal controllore.
// Regole e testi della Legale (Parte F, `cloro-legale-coppa-brema.md`, approvata il 13/12): "non ufficiale" sempre
// in vista; nome solo per dire di che gara si parla (niente loghi, coppe, podi); atleti nascosti fuori dalla
// classifica degli atleti e dalla ricerca, "Atleta nascosto" nelle gare; squalifica di tipo non chiaro
// "Squalifica · punti da confermare" e totale "provvisorio"; tabelle mai mostrate né scaricabili.
import {
  esc, barraTop, tabBar, disegna, caricamento, paginaErrore, percorso, parametriHash, api, stato, memoria, pocoMovimento, eNascosto, piede,
} from './nucleo.js';
import { tempo, giorno } from './formato.js';
import {
  leggiPrestazioni, classificaAtleti, posizioniSquadre, conPosizioni, nomeGaraBrema, PROGRAMMA, puntiTabella, GARE_MINIME,
} from './brema.js';
import { leggiTempo } from './viste-classifiche.js';
import { tastoInfo } from './spiegazioni.js';

// Testi brevi della Legale (Parte F, "Testi nuovi"): si mettono come sono.
const TESTI = {
  menu: 'Punti e classifiche calcolati da Cloro con i tempi della diretta. Non sono ufficiali e possono cambiare: fa fede solo la classifica ufficiale, che esce dopo le verifiche.',
  squadreLazio: 'Somma dei punti di tutte le gare, calcolata da Cloro per le squadre del Lazio. Non è la classifica ufficiale.',
  squadreConcentramento: 'Solo le gare di questo concentramento. Non è una classifica ufficiale.',
  gare: 'Punti Brema di ogni prestazione. Sotto i 300 punti una prestazione vale 0.',
  atleti: 'Punti Brema delle gare individuali di ogni atleta. È un calcolo di Cloro: nella Coppa Brema contano solo le squadre.',
  quanto: 'Scrivi un tempo e vedi quanti punti Brema vale. È un calcolo di Cloro, non ufficiale.',
  squalifica: 'Squalifica · punti da confermare',
  provvisorio: 'provvisorio',
  nascosto: 'Atleta nascosto',
};
// Perché una prestazione non conta per la squadra (regolamento): testi miei, solo spiegazioni del calcolo.
const MOTIVI = {
  sotto: 'sotto i 300 punti: vale 0',
  squalifica: TESTI.squalifica,
  oltre4: 'oltre le 4 gare dell\'atleta: contano le 4 peggiori',
  doppio: 'più atleti della società in questa gara: conta il peggiore',
  oltre10: 'oltre i 10 atleti del settore: contano i 10 con meno punti',
};
const SETTORI = [['M', 'Maschile'], ['F', 'Femminile']];
const VOCI = [
  ['squadre', 'Classifica squadre', 'Tutte le squadre e ogni concentramento'],
  ['gare', 'Classifica gare', 'Punti Brema di ogni prestazione'],
  ['atleti', 'Classifica atleti', 'Quanti punti ha fatto ognuno, con la ricerca'],
  ['punti', 'Quanto vale un tempo', 'Scrivi un tempo, vedi i punti Brema'],
  ['concentramenti', 'Concentramenti', 'Tutte le batterie, gara per gara'],
];
const IN_ARRIVO = 'Per ora ci sono le gare del Lazio: il resto d\'Italia è in arrivo.';

const fmtOra = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
const fmtGiorno = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', timeZone: 'Europe/Rome' });
const punti = (n) => new Intl.NumberFormat('it-IT').format(n ?? 0);

// Lo stivale (Italia, Sicilia e Sardegna), disegnato a mano: poche centinaia di byte, nessun file.
const STIVALE = 'M15.3 68.4L25.3 66.0L35.7 55.6L49.0 62.0L56.5 73.0L59.5 85.0L68.4 95.6L78.8 103.4L87.7 109.6L96.6 119.0L107.0 119.6L114.4 127.6L118.2 131.6L125.6 139.0L135.3 143.4L139.0 153.0L143.4 165.0L137.5 178.0L136.0 185.0L142.7 185.4L150.1 175.6L158.3 164.0L157.5 156.0L149.4 150.0L153.8 135.0L160.5 138.0L170.9 143.0L176.4 148.0L178.7 141.6L170.2 131.0L156.1 121.6L144.9 117.4L139.7 112.0L143.9 106.0L135.3 105.0L123.4 102.4L114.4 94.8L110.0 86.0L105.5 73.0L90.7 63.0L86.2 54.0L88.4 45.0L86.2 35.6L96.6 31.0L107.8 31.6L104.8 21.0L107.0 14.0L87.7 10.4L84.0 2.4L72.8 4.4L59.5 7.0L54.2 16.0L41.6 14.0L35.7 23.0L28.2 15.0L20.1 25.6L7.4 26.4L3.7 40.0L7.4 56.0Z'
  + 'M88.0 188.0L90.7 182.0L101.8 180.0L111.5 183.4L130.8 179.0L129.3 192.0L127.8 203.0L127.5 210.8L118.9 208.4L105.5 200.0L90.7 191.6Z'
  + 'M25.3 125.0L40.1 119.0L46.1 124.4L48.3 138.0L46.8 154.0L45.3 161.4L38.6 160.0L31.2 166.4L27.9 162.4L29.0 150.0L28.2 138.0L26.0 132.4Z';
export const svgStivale = (classe = '') => `<svg class="stivale ${classe}" viewBox="-4 -4 190 222" aria-hidden="true"><path pathLength="1" d="${STIVALE}"/></svg>`;

// Animazione d'ingresso (sobria, Parte F3): lo stivale si disegna, l'acqua sale, compare il nome. Solo CSS,
// una volta per apertura dell'app, niente se il telefono chiede meno movimento.
let introVista = false;
function intro(nome) {
  if (introVista || pocoMovimento) return;
  introVista = true;
  const el = document.createElement('div');
  el.className = 'brema-intro';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<span class="brema-intro-onda"></span><span class="brema-intro-onda o2"></span>${svgStivale('stivale-intro')}<b>${esc(nome)}</b>`;
  document.body.append(el);
  setTimeout(() => el.remove(), 1900);
}

const qui = (sotto) => percorso() === (sotto ? `brema/${sotto}` : 'brema');
// Colori della sezione (diversi dal resto di Cloro).
const OPZIONI = { classeBody: 'brema' };

async function carica(sotto) {
  const giaQui = stato.cache.get('brema')?.valore;
  if (!giaQui) caricamento('Carico la Coppa Brema…', { tab: '' });
  try {
    const doc = await api.leggiBrema();
    stato.cache.set('brema', { valore: doc, il: Date.now() });
    return doc;
  } catch (err) {
    if (qui(sotto)) paginaErrore(err, { tab: '' });
    return null;
  }
}

function testa(doc, titolo) {
  const agg = doc?.aggiornato ? new Date(doc.aggiornato) : null;
  return `
    <div class="brema-testa">
      <p class="brema-occhiello"><span>${esc(doc?.nome || 'Coppa Brema')}</span><span class="brema-non-ufficiale">Non ufficiale</span>${tastoInfo('brema', 'Punti Brema')}</p>
      <h1 class="titolo-pagina">${esc(titolo)}</h1>
      ${agg ? `<p class="brema-agg">Aggiornata ${esc(fmtGiorno.format(agg))} alle ${esc(fmtOra.format(agg))}</p>` : ''}
    </div>`;
}

const nota = (testo) => `<p class="nota brema-nota">${esc(testo)}</p>`;

function scelteComuni(scelta, doc, { settore = true, tutti = false } = {}) {
  const sedi = doc?.sedi ?? [];
  return `
    <div class="scelte-classifica">
      ${settore ? `<div class="segmenti" role="tablist" aria-label="Settore">
        ${tutti ? `<button class="segmento" role="tab" data-sx="" aria-selected="${!scelta.sx}">Tutti</button>` : ''}
        ${SETTORI.map(([id, nome]) => `<button class="segmento" role="tab" data-sx="${id}" aria-selected="${scelta.sx === id}">${nome}</button>`).join('')}
      </div>` : ''}
      ${sedi.length > 1 ? `<label class="campo-mini">Dove
        <select data-z>
          <option value="">Tutti i concentramenti</option>
          ${sedi.map((s) => `<option value="${esc(s)}" ${scelta.z === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
        </select>
      </label>` : ''}
    </div>`;
}

function collegaScelte(el, scelta, ridisegna) {
  el.querySelectorAll('[data-sx]').forEach((b) => b.addEventListener('click', () => { scelta.sx = b.dataset.sx; ridisegna(); }));
  el.querySelector('[data-z]')?.addEventListener('change', (e) => { scelta.z = e.target.value; ridisegna(); });
}

// Atleti nascosti (anche dopo il calcolo): "Atleta nascosto", senza collegamento alla scheda.
const nascosto = (p) => !p.k || eNascosto(p.k);
const nomeAtleta = (p) => (nascosto(p) ? TESTI.nascosto : p.n);
const linkAtleta = (p, html) => (!nascosto(p) ? `<a href="#/atleta/${encodeURIComponent(p.k)}">${html}</a>` : `<div class="riga">${html}</div>`);
const valorePrestazione = (p) => (p.t ? tempo(p.t) : (p.x || '—'));

/* ---------- menu ---------- */

async function menu() {
  const doc = await carica('');
  if (!qui('') || doc === null) return;
  intro(doc?.nome || 'Coppa Brema');
  if (!doc?.p) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina pagina-brema">${testa(doc, 'Coppa Brema')}
      ${nota(TESTI.menu)}
      <div class="vuoto"><strong>Classifiche in arrivo</strong>Appena escono i primi risultati qui trovi squadre, gare e atleti.</div>
      <p class="brema-arrivo">${svgStivale('stivale-mini')}<span>${esc(IN_ARRIVO)}</span></p></main>${tabBar('')}`, null, OPZIONI);
    return;
  }
  const ps = leggiPrestazioni(doc);
  const capo = (sx) => posizioniSquadre(doc.squadre?.[sx] ?? [])[0];
  disegna(`
    ${barraTop({ indietro: true })}
    <main class="pagina pagina-brema">
      ${testa(doc, 'Coppa Brema')}
      ${nota(TESTI.menu)}
      <div class="brema-capi">
        ${SETTORI.map(([sx, nome]) => {
    const c = capo(sx);
    return `<a class="brema-capo" href="#/brema/squadre?sx=${sx}"><small>Davanti · ${nome}</small><b>${esc(c?.s ?? '—')}</b><span>${c ? `${punti(c.punti)} punti${c.provvisorio ? ` · ${TESTI.provvisorio}` : ''}` : 'ancora nessun risultato'}</span></a>`;
  }).join('')}
      </div>
      <nav class="brema-menu" aria-label="Coppa Brema">
        ${VOCI.map(([id, nome, sotto], i) => `
          <a class="brema-voce" href="#/brema/${id}" style="--i:${i}">
            <b>${esc(nome)}</b><small>${esc(id === 'concentramenti' ? `${doc.sedi?.length ?? 0} concentramenti · ${sotto}` : sotto)}</small>
          </a>`).join('')}
        <div class="brema-voce brema-voce-arrivo" style="--i:${VOCI.length}" aria-disabled="true">
          ${svgStivale('stivale-mini')}<b>Resto d'Italia</b><small>In arrivo</small>
        </div>
      </nav>
      <p class="brema-arrivo"><span>${esc(IN_ARRIVO)}</span></p>
      <p class="brema-conta">${punti(ps.filter((p) => !p.staffetta).length)} prestazioni individuali · ${punti(ps.filter((p) => p.staffetta).length)} staffette</p>
      ${piede()}
    </main>
    ${tabBar('')}`, null, OPZIONI);
}

/* ---------- squadre ---------- */

async function squadre() {
  const doc = await carica('squadre');
  if (!qui('squadre') || !doc) return;
  const ps = leggiPrestazioni(doc);
  const h = parametriHash();
  const scelta = { sx: h.get('sx') || memoria('brema-sx') || 'M', z: h.get('z') ?? '' };
  const ridisegna = () => {
    memoria('brema-sx', scelta.sx);
    const lista = posizioniSquadre((doc.squadre?.[scelta.sx] ?? []).filter((x) => !scelta.z || x.sede === scelta.z));
    // Dettaglio di una squadra: punti gara per gara (niente classifica interna degli atleti, Parte F6).
    const dettaglio = (s) => ps.filter((p) => p.sx === scelta.sx && p.s === s)
      .sort((a, b) => PROGRAMMA[scelta.sx].indexOf(a.c) - PROGRAMMA[scelta.sx].indexOf(b.c));
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina pagina-brema">
        ${testa(doc, 'Classifica squadre')}
        ${scelteComuni(scelta, doc)}
        ${nota(scelta.z ? TESTI.squadreConcentramento : TESTI.squadreLazio)}
        <h2 class="titolo-risultati">${scelta.z ? esc(scelta.z) : 'Tutti i concentramenti'} · ${scelta.sx === 'M' ? 'maschile' : 'femminile'}</h2>
        ${lista.length ? `<ol class="classifica brema-squadre">${lista.map((x) => `
          <li>
            <details>
              <summary>
                <span class="pos"><b>${x.pos}</b></span>
                <span class="chi"><b>${esc(x.s)}</b><small>${esc([doc.sedi?.length > 1 && !scelta.z ? x.sede : '', `${x.gare} gare`, `${x.atleti} atleti`].filter(Boolean).join(' · '))}</small>
                  ${x.incompleta ? `<small class="senza-minimo">Meno di ${GARE_MINIME} gare su 15</small>` : ''}</span>
                <span class="quanto"><b>${punti(x.punti)}</b>${x.provvisorio ? `<small class="brema-provvisorio">${TESTI.provvisorio}</small>` : `<small>4x100 MI ${punti(x.mi)} · SL ${punti(x.sl)}</small>`}</span>
              </summary>
              <ul class="brema-dettaglio">${dettaglio(x.s).map((p) => `
                <li class="${p.conta ? '' : 'non-conta'}">
                  <span class="gara">${esc(nomeGaraBrema(p.c, true))}</span>
                  <span class="chi">${esc(p.staffetta ? 'Staffetta' : nomeAtleta(p))}${p.conta && p.motivo !== 'squalifica' ? '' : `<small>${esc(MOTIVI[p.motivo] ?? 'non conta')}</small>`}</span>
                  <span class="t">${esc(valorePrestazione(p))}</span>
                  <b class="pt">${p.conta ? punti(p.punti) : '—'}</b>
                </li>`).join('')}</ul>
            </details>
          </li>`).join('')}</ol>` : '<div class="vuoto"><strong>Nessuna squadra</strong>Per questa scelta non ci sono ancora risultati.</div>'}
        <p class="nota">A parità di punti conta la 4x100 mista, poi la 4x100 stile libero.</p>
      </main>
      ${tabBar('')}`, (el) => collegaScelte(el, scelta, ridisegna), OPZIONI);
  };
  ridisegna();
}

/* ---------- gare ---------- */

async function gare() {
  const doc = await carica('gare');
  if (!qui('gare') || !doc) return;
  const ps = leggiPrestazioni(doc);
  const h = parametriHash();
  const scelta = { sx: h.get('sx') || memoria('brema-sx') || 'M', z: h.get('z') ?? '', c: h.get('c') || '' };
  const ridisegna = () => {
    memoria('brema-sx', scelta.sx);
    if (!PROGRAMMA[scelta.sx].includes(scelta.c)) [scelta.c] = PROGRAMMA[scelta.sx];
    const lista = conPosizioni(ps.filter((p) => p.sx === scelta.sx && p.c === scelta.c && (!scelta.z || p.sede === scelta.z))
      .sort((a, b) => b.punti - a.punti || (a.t || 9e9) - (b.t || 9e9)), (p) => `${p.punti}|${p.t}`);
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina pagina-brema">
        ${testa(doc, 'Classifica gare')}
        ${scelteComuni(scelta, doc)}
        <div class="filtri brema-gare" role="tablist" aria-label="Gara">
          ${PROGRAMMA[scelta.sx].map((c) => `<button class="chip" role="tab" data-c="${c}" aria-pressed="${scelta.c === c}">${esc(nomeGaraBrema(c, true))}</button>`).join('')}
        </div>
        ${nota(TESTI.gare)}
        <h2 class="titolo-risultati">${esc(nomeGaraBrema(scelta.c))} · ${scelta.z ? esc(scelta.z) : 'tutti i concentramenti'}</h2>
        ${lista.length ? `<ol class="classifica">${lista.map((p) => `
          <li class="${p.conta ? '' : 'non-conta'}">${linkAtleta(p.staffetta ? { ...p, k: '' } : p, `
            <span class="pos"><b>${p.pos}</b></span>
            <span class="chi"><b>${esc(p.staffetta ? p.s : nomeAtleta(p))}</b><small>${esc([p.staffetta ? '' : p.s, doc.sedi?.length > 1 && !scelta.z ? p.sede : ''].filter(Boolean).join(' · '))}</small>
              ${p.conta && p.motivo !== 'squalifica' && p.motivo !== 'sotto' ? '' : `<small class="senza-minimo">${esc(MOTIVI[p.motivo] ?? '')}</small>`}</span>
            <span class="quanto"><b>${p.motivo === 'squalifica' ? '—' : punti(p.punti)}</b><small>${esc(valorePrestazione(p))}</small></span>`)}
          </li>`).join('')}</ol>` : '<div class="vuoto"><strong>Nessun risultato</strong>Questa gara non è ancora stata nuotata.</div>'}
      </main>
      ${tabBar('')}`, (el) => {
      collegaScelte(el, scelta, ridisegna);
      el.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { scelta.c = b.dataset.c; ridisegna(); }));
    }, OPZIONI);
  };
  ridisegna();
}

/* ---------- atleti ---------- */

async function atleti() {
  const doc = await carica('atleti');
  if (!qui('atleti') || !doc) return;
  // Tutti, Esordienti A compresi, con la posizione; fuori i nascosti e chi ha 0 punti (Parte F4).
  const tutti = classificaAtleti(leggiPrestazioni(doc), (k) => eNascosto(k));
  const h = parametriHash();
  const scelta = { sx: h.get('sx') ?? '', z: h.get('z') ?? '', q: '' };
  let attesa = null;
  const ridisegna = (soloElenco = false) => {
    const lista = conPosizioni(tutti.filter((a) => (!scelta.sx || a.sx === scelta.sx) && (!scelta.z || a.sede === scelta.z)), (a) => a.punti);
    const q = scelta.q.trim().toLowerCase();
    const trovati = lista.filter((a) => !q || `${a.n} ${a.s}`.toLowerCase().includes(q));
    const elenco = trovati.length ? `<ol class="classifica">${trovati.slice(0, q ? 200 : 300).map((a) => `
      <li>${linkAtleta(a, `
        <span class="pos"><b>${a.pos}</b></span>
        <span class="chi"><b>${esc(a.n)}</b><small>${esc([a.s, doc.sedi?.length > 1 && !scelta.z ? a.sede : ''].filter(Boolean).join(' · '))}</small></span>
        <span class="quanto"><b>${punti(a.punti)}</b><small>${a.gare.length} ${a.gare.length === 1 ? 'gara' : 'gare'}</small></span>`)}
      </li>`).join('')}</ol>` : '<div class="vuoto"><strong>Nessun atleta</strong>Prova con un altro nome o un\'altra società.</div>';
    if (soloElenco) {
      const box = document.querySelector('[data-elenco-atleti]');
      if (box) { box.innerHTML = elenco; return; }
    }
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina pagina-brema">
        ${testa(doc, 'Classifica atleti')}
        <label class="campo cerca-brema"><span class="nascosto">Cerca</span>
          <input type="search" data-q placeholder="Cerca un atleta o una società" value="${esc(scelta.q)}" autocomplete="off">
        </label>
        ${scelteComuni(scelta, doc, { tutti: true })}
        ${nota(TESTI.atleti)}
        <div data-elenco-atleti>${elenco}</div>
      </main>
      ${tabBar('')}`, (el) => {
      collegaScelte(el, scelta, () => ridisegna());
      el.querySelector('[data-q]')?.addEventListener('input', (e) => {
        scelta.q = e.target.value;
        clearTimeout(attesa);
        attesa = setTimeout(() => ridisegna(true), 120);
      });
    }, OPZIONI);
  };
  ridisegna();
}

/* ---------- quanto vale un tempo ---------- */

async function quantoVale() {
  const doc = await carica('punti');
  if (!qui('punti') || !doc) return;
  // Le tabelle servono solo al calcolo: non si mostrano e non si scaricano (Parte F7).
  let tabelle = null;
  try { tabelle = doc.tab ? JSON.parse(doc.tab) : null; } catch { tabelle = null; }
  const scelta = { sx: memoria('brema-sx') || 'M', c: '100SL', t: '' };
  const ridisegna = () => {
    memoria('brema-sx', scelta.sx);
    if (!PROGRAMMA[scelta.sx].includes(scelta.c)) [scelta.c] = PROGRAMMA[scelta.sx];
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina pagina-brema">
        ${testa(doc, 'Quanto vale un tempo')}
        ${nota(TESTI.quanto)}
        ${tabelle ? `
        <form class="modulo brema-quanto" data-quanto>
          ${scelteComuni(scelta, { sedi: [] })}
          <label class="campo-mini">Gara
            <select data-gara>${PROGRAMMA[scelta.sx].map((c) => `<option value="${c}" ${scelta.c === c ? 'selected' : ''}>${esc(nomeGaraBrema(c))}</option>`).join('')}</select>
          </label>
          <label class="campo">Tempo
            <input data-tempo inputmode="decimal" placeholder="es. 1'02&quot;35 o 1.02.35" value="${esc(scelta.t)}" autocomplete="off">
          </label>
          <div class="brema-esito" data-esito aria-live="polite"></div>
        </form>`
    : '<div class="vuoto"><strong>Tabelle in arrivo</strong>Le tabelle di punteggio di questa edizione non sono ancora state caricate.</div>'}
      </main>
      ${tabBar('')}`, (el) => {
      collegaScelte(el, scelta, ridisegna);
      const calcola = () => {
        const ms = leggiTempo(scelta.t);
        const box = el.querySelector('[data-esito]');
        if (!box) return;
        if (!scelta.t.trim()) { box.innerHTML = ''; return; }
        if (!ms) { box.innerHTML = '<p class="nota">Scrivi il tempo così: 1\'02"35, 1.02.35 oppure 58.40.</p>'; return; }
        const base = puntiTabella(tabelle, scelta.sx, scelta.c, ms);
        const valgono = base >= tabelle.soglia ? base : 0;
        box.innerHTML = `<b class="brema-punti">${punti(valgono)}</b><span>punti Brema</span>${valgono ? '' : '<small>Sotto i 300 punti una prestazione vale 0.</small>'}`;
      };
      el.querySelector('[data-gara]')?.addEventListener('change', (e) => { scelta.c = e.target.value; calcola(); });
      el.querySelector('[data-tempo]')?.addEventListener('input', (e) => { scelta.t = e.target.value; calcola(); });
      el.querySelector('[data-quanto]')?.addEventListener('submit', (e) => e.preventDefault());
      calcola();
    }, OPZIONI);
  };
  ridisegna();
}

/* ---------- concentramenti ---------- */

async function concentramenti() {
  const doc = await carica('concentramenti');
  if (!qui('concentramenti') || !doc) return;
  const ps = leggiPrestazioni(doc);
  // Le gare della Brema possono essere più di una (una per giorno): ogni concentramento porta alla sua gara;
  // il concentramento si sceglie nella pagina della gara solo se quella gara ne ha più di uno.
  const gare = doc.gare?.length ? doc.gare
    : [{ id: doc.gara, dal: '', sedi: doc.sedi?.length ? doc.sedi : [...new Set(ps.map((p) => p.sede))] }];
  const voci = gare.flatMap((g) => (g.sedi ?? []).map((s) => ({ s, g })));
  const piuGiorni = new Set(gare.map((g) => g.dal)).size > 1;
  disegna(`
    ${barraTop({ indietro: true })}
    <main class="pagina pagina-brema">
      ${testa(doc, 'Concentramenti')}
      <ul class="brema-sedi">${voci.map(({ s, g }) => {
    const sq = new Set(ps.filter((p) => p.sede === s).map((p) => p.s)).size;
    return `<li><a href="#/gara/${encodeURIComponent(g.id)}${g.sedi.length > 1 ? `?z=${encodeURIComponent(s)}` : ''}">
        <b>${esc(s)}</b><small>${esc([piuGiorni && g.dal ? giorno(g.dal) : '', `${sq} società`, 'batterie, classifiche e parziali'].filter(Boolean).join(' · '))}</small><span aria-hidden="true">›</span></a>
        <a class="brema-sede-classifica" href="#/brema/squadre?z=${encodeURIComponent(s)}">Classifica (non ufficiale) di questo concentramento</a></li>`;
  }).join('')}</ul>
      <p class="brema-arrivo">${svgStivale('stivale-mini')}<span>${esc(IN_ARRIVO)}</span></p>
    </main>
    ${tabBar('')}`, null, OPZIONI);
}

export async function vistaBrema(sotto = '') {
  const viste = {
    '': menu, squadre, gare, atleti, punti: quantoVale, concentramenti,
  };
  return (viste[sotto] ?? menu)();
}
