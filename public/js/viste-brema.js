// Coppa Brema (solo Lazio, edizione in corso): banner in Home, animazione d'ingresso e menu con le classifiche
// di squadre, gare e atleti (generali e di concentramento), "Quanto vale un tempo" in punti Brema e collegamenti
// ai concentramenti. Un solo documento (brema/classifica) calcolato dal controllore. Grafica da decidere con
// Christian; i testi segnati "da Legale" aspettano la chat Legale.
import {
  esc, barraTop, tabBar, disegna, caricamento, paginaErrore, percorso, parametriHash, api, stato, memoria, pocoMovimento, eNascosto, piede,
} from './nucleo.js';
import { tempo } from './formato.js';
import {
  leggiPrestazioni, classificaAtleti, posizioniSquadre, conPosizioni, nomeGaraBrema, PROGRAMMA, puntiTabella, GARE_MINIME,
} from './brema.js';
import { eEsordiente, stagioneDi } from './categorie.js';
import { leggiTempo } from './viste-classifiche.js';

// Testi proposti (da confermare con la Legale, che li decide).
export const NOTA_NON_UFFICIALE = 'Classifica non ufficiale, calcolata da Cloro con i tempi pubblicati man mano. Fa fede solo la classifica ufficiale della federazione.';
const NOTA_SQUALIFICA = 'Squalificato: qui vale 0. Nella classifica ufficiale può valere 300 punti (falsa partenza) o metà dei punti (squalifica tecnica): i risultati pubblicati non dicono quale.';
const MOTIVI = {
  sotto: 'sotto i 300 punti: vale 0',
  squalifica: 'squalificato: vale 0 (vedi nota)',
  oltre4: 'oltre le 4 gare dell\'atleta: contano le 4 peggiori',
  doppio: 'più atleti della società in questa gara: conta il peggiore',
  oltre10: 'oltre i 10 atleti del settore: contano i 10 con meno punti',
};
const SETTORI = [['M', 'Maschile'], ['F', 'Femminile']];
const VOCI = [
  ['squadre', 'Classifica squadre', 'Tutto il Lazio e ogni concentramento'],
  ['gare', 'Classifica gare', 'Punti Brema di ogni prestazione'],
  ['atleti', 'Classifica atleti', 'Quanti punti ha fatto ognuno, con la ricerca'],
  ['punti', 'Quanto vale un tempo', 'Scrivi un tempo, vedi i punti Brema'],
  ['concentramenti', 'Concentramenti', 'Tutte le batterie, gara per gara'],
];

const fmtOra = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
const fmtGiorno = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', timeZone: 'Europe/Rome' });
const punti = (n) => new Intl.NumberFormat('it-IT').format(n ?? 0);

// Animazione d'ingresso: solo CSS, una volta per apertura dell'app, niente se il telefono chiede meno movimento.
let introVista = false;
function intro(nome) {
  if (introVista || pocoMovimento) return;
  introVista = true;
  const el = document.createElement('div');
  el.className = 'brema-intro';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<span class="brema-intro-onda"></span><span class="brema-intro-onda o2"></span><b>${esc(nome)}</b>`;
  document.body.append(el);
  setTimeout(() => el.remove(), 1500);
}

const qui = (sotto) => percorso() === (sotto ? `brema/${sotto}` : 'brema');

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
      <p class="brema-occhiello">${esc(doc?.nome || 'Coppa Brema')}</p>
      <h1 class="titolo-pagina">${esc(titolo)}</h1>
      ${agg ? `<p class="brema-agg">Aggiornata ${esc(fmtGiorno.format(agg))} alle ${esc(fmtOra.format(agg))}</p>` : ''}
    </div>`;
}

const notaNonUfficiale = () => `<p class="nota brema-nota">${esc(NOTA_NON_UFFICIALE)}</p>`;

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
          <option value="">Tutto il Lazio</option>
          ${sedi.map((s) => `<option value="${esc(s)}" ${scelta.z === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
        </select>
      </label>` : ''}
    </div>`;
}

function collegaScelte(el, scelta, ridisegna) {
  el.querySelectorAll('[data-sx]').forEach((b) => b.addEventListener('click', () => { scelta.sx = b.dataset.sx; ridisegna(); }));
  el.querySelector('[data-z]')?.addEventListener('change', (e) => { scelta.z = e.target.value; ridisegna(); });
}

const nomeAtleta = (p) => (p.k && eNascosto(p.k) ? 'Atleta nascosto' : p.n);
const linkAtleta = (p, html) => (p.k && !eNascosto(p.k) ? `<a href="#/atleta/${encodeURIComponent(p.k)}">${html}</a>` : `<div class="riga">${html}</div>`);
const valorePrestazione = (p) => (p.t ? tempo(p.t) : (p.x || '—'));

/* ---------- menu ---------- */

async function menu() {
  const doc = await carica('');
  if (!qui('') || doc === null) return;
  intro(doc?.nome || 'Coppa Brema');
  if (!doc?.p) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina">${testa(doc, 'Coppa Brema')}
      <div class="vuoto"><strong>Classifiche in arrivo</strong>Appena escono i primi risultati qui trovi squadre, gare e atleti.</div></main>${tabBar('')}`);
    return;
  }
  const ps = leggiPrestazioni(doc);
  const capo = (sx) => posizioniSquadre(doc.squadre?.[sx] ?? [])[0];
  disegna(`
    ${barraTop({ indietro: true })}
    <main class="pagina pagina-brema">
      ${testa(doc, 'Coppa Brema')}
      <div class="brema-capi">
        ${SETTORI.map(([sx, nome]) => {
    const c = capo(sx);
    return `<a class="brema-capo" href="#/brema/squadre?sx=${sx}"><small>In testa · ${nome}</small><b>${esc(c?.s ?? '—')}</b><span>${c ? `${punti(c.punti)} punti` : 'ancora nessun risultato'}</span></a>`;
  }).join('')}
      </div>
      <nav class="brema-menu" aria-label="Coppa Brema">
        ${VOCI.map(([id, nome, sotto], i) => `
          <a class="brema-voce" href="#/brema/${id}" style="--i:${i}">
            <b>${esc(nome)}</b><small>${esc(id === 'concentramenti' ? `${doc.sedi?.length ?? 0} concentramenti · ${sotto}` : sotto)}</small>
          </a>`).join('')}
      </nav>
      <p class="brema-conta">${punti(ps.filter((p) => !p.staffetta).length)} prestazioni individuali · ${punti(ps.filter((p) => p.staffetta).length)} staffette</p>
      ${notaNonUfficiale()}
      ${piede()}
    </main>
    ${tabBar('')}`);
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
    const dettaglio = (s) => ps.filter((p) => p.sx === scelta.sx && p.s === s)
      .sort((a, b) => PROGRAMMA[scelta.sx].indexOf(a.c) - PROGRAMMA[scelta.sx].indexOf(b.c));
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina pagina-brema">
        ${testa(doc, 'Classifica squadre')}
        ${scelteComuni(scelta, doc)}
        <h2 class="titolo-risultati">${scelta.z ? esc(scelta.z) : 'Tutto il Lazio'} · ${scelta.sx === 'M' ? 'maschile' : 'femminile'}</h2>
        ${lista.length ? `<ol class="classifica brema-squadre">${lista.map((x) => `
          <li>
            <details>
              <summary>
                <span class="pos"><b>${x.pos}</b></span>
                <span class="chi"><b>${esc(x.s)}</b><small>${esc([doc.sedi?.length > 1 && !scelta.z ? x.sede : '', `${x.gare} gare`, `${x.atleti} atleti`].filter(Boolean).join(' · '))}</small>
                  ${x.incompleta ? `<small class="senza-minimo">Meno di ${GARE_MINIME} gare su 15</small>` : ''}</span>
                <span class="quanto"><b>${punti(x.punti)}</b><small>4x100 MI ${punti(x.mi)} · SL ${punti(x.sl)}</small></span>
              </summary>
              <ul class="brema-dettaglio">${dettaglio(x.s).map((p) => `
                <li class="${p.conta ? '' : 'non-conta'}">
                  <span class="gara">${esc(nomeGaraBrema(p.c, true))}</span>
                  <span class="chi">${esc(p.staffetta ? 'Staffetta' : nomeAtleta(p))}${p.conta ? '' : `<small>${esc(MOTIVI[p.motivo] ?? 'non conta')}</small>`}</span>
                  <span class="t">${esc(valorePrestazione(p))}</span>
                  <b class="pt">${p.conta ? punti(p.punti) : '—'}</b>
                </li>`).join('')}</ul>
            </details>
          </li>`).join('')}</ol>` : '<div class="vuoto"><strong>Nessuna squadra</strong>Per questa scelta non ci sono ancora risultati.</div>'}
        <p class="nota">A parità di punti conta la 4x100 mista, poi la 4x100 stile libero.</p>
        ${ps.some((p) => p.motivo === 'squalifica') ? `<p class="nota">${esc(NOTA_SQUALIFICA)}</p>` : ''}
        ${notaNonUfficiale()}
      </main>
      ${tabBar('')}`, (el) => collegaScelte(el, scelta, ridisegna));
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
      .sort((a, b) => b.punti - a.punti || (a.t || 9e9) - (b.t || 9e9)), (p) => p.punti);
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina pagina-brema">
        ${testa(doc, 'Classifica gare')}
        ${scelteComuni(scelta, doc)}
        <div class="filtri brema-gare" role="tablist" aria-label="Gara">
          ${PROGRAMMA[scelta.sx].map((c) => `<button class="chip" role="tab" data-c="${c}" aria-pressed="${scelta.c === c}">${esc(nomeGaraBrema(c, true))}</button>`).join('')}
        </div>
        <h2 class="titolo-risultati">${esc(nomeGaraBrema(scelta.c))} · ${scelta.z ? esc(scelta.z) : 'tutto il Lazio'}</h2>
        ${lista.length ? `<ol class="classifica">${lista.map((p) => `
          <li class="${p.conta ? '' : 'non-conta'}">${linkAtleta(p, `
            <span class="pos"><b>${p.pos}</b></span>
            <span class="chi"><b>${esc(p.staffetta ? p.s : nomeAtleta(p))}</b><small>${esc([p.staffetta ? '' : p.s, doc.sedi?.length > 1 && !scelta.z ? p.sede : ''].filter(Boolean).join(' · '))}</small>
              ${p.conta && p.motivo !== 'squalifica' && p.motivo !== 'sotto' ? '' : `<small class="senza-minimo">${esc(MOTIVI[p.motivo] ?? '')}</small>`}</span>
            <span class="quanto"><b>${punti(p.punti)}</b><small>${esc(valorePrestazione(p))}${p.base && p.base !== p.punti ? ` · tabella ${punti(p.base)}` : ''}</small></span>`)}
          </li>`).join('')}</ol>` : '<div class="vuoto"><strong>Nessun risultato</strong>Questa gara non è ancora stata nuotata.</div>'}
        ${lista.some((p) => p.motivo === 'squalifica') ? `<p class="nota">${esc(NOTA_SQUALIFICA)}</p>` : ''}
        ${notaNonUfficiale()}
      </main>
      ${tabBar('')}`, (el) => {
      collegaScelte(el, scelta, ridisegna);
      el.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { scelta.c = b.dataset.c; ridisegna(); }));
    });
  };
  ridisegna();
}

/* ---------- atleti ---------- */

async function atleti() {
  const doc = await carica('atleti');
  if (!qui('atleti') || !doc) return;
  const tutti = classificaAtleti(leggiPrestazioni(doc));
  const st = stagioneDi(new Date().toISOString().slice(0, 10));
  // Esordienti (da decidere con la Legale): con la posizione, senza posizione (in fondo) o fuori dalla classifica.
  const regola = doc.esordienti || 'senza-posizione';
  const esordiente = (a) => /esordienti/i.test(a.cat ?? '') || (a.y && eEsordiente(a.y, a.sx, st));
  const h = parametriHash();
  const scelta = { sx: h.get('sx') ?? '', z: h.get('z') ?? '', q: '' };
  let attesa = null;
  const ridisegna = (soloElenco = false) => {
    const filtro = (a) => (!scelta.sx || a.sx === scelta.sx) && (!scelta.z || a.sede === scelta.z);
    const base = tutti.filter(filtro).filter((a) => regola !== 'esclusi' || !esordiente(a));
    const conPos = conPosizioni(base.filter((a) => regola === 'posizione' || !esordiente(a)), (a) => a.punti);
    const senzaPos = regola === 'senza-posizione' ? base.filter(esordiente) : [];
    const q = scelta.q.trim().toLowerCase();
    const cerca = (a) => !q || `${nomeAtleta(a)} ${a.s}`.toLowerCase().includes(q);
    const riga = (a) => `
      <li>${linkAtleta(a, `
        <span class="pos">${a.pos ? `<b>${a.pos}</b>` : ''}</span>
        <span class="chi"><b>${esc(nomeAtleta(a))}</b><small>${esc([a.s, doc.sedi?.length > 1 && !scelta.z ? a.sede : ''].filter(Boolean).join(' · '))}</small>
          ${!a.pos ? '<small class="senza-minimo">Esordiente: senza posizione</small>' : ''}</span>
        <span class="quanto"><b>${punti(a.punti)}</b><small>${a.gare.length} ${a.gare.length === 1 ? 'gara' : 'gare'}</small></span>`)}
      </li>`;
    const elenco = `
      ${conPos.filter(cerca).length ? `<ol class="classifica">${conPos.filter(cerca).slice(0, q ? 200 : 300).map(riga).join('')}</ol>` : ''}
      ${senzaPos.filter(cerca).length ? `<h2 class="titolo-risultati">Esordienti</h2><ul class="classifica">${senzaPos.filter(cerca).map(riga).join('')}</ul>` : ''}
      ${!conPos.filter(cerca).length && !senzaPos.filter(cerca).length ? '<div class="vuoto"><strong>Nessun atleta</strong>Prova con un altro nome o un\'altra società.</div>' : ''}`;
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
        <p class="nota">Punti delle gare individuali che contano per la squadra (le staffette no).</p>
        <div data-elenco-atleti>${elenco}</div>
        ${notaNonUfficiale()}
      </main>
      ${tabBar('')}`, (el) => {
      collegaScelte(el, scelta, () => ridisegna());
      el.querySelector('[data-q]')?.addEventListener('input', (e) => {
        scelta.q = e.target.value;
        clearTimeout(attesa);
        attesa = setTimeout(() => ridisegna(true), 120);
      });
    });
  };
  ridisegna();
}

/* ---------- quanto vale un tempo ---------- */

async function quantoVale() {
  const doc = await carica('punti');
  if (!qui('punti') || !doc) return;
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
        ${tabelle ? `
        <form class="modulo brema-quanto" data-quanto>
          ${scelteComuni(scelta, { sedi: [] })}
          <label class="campo-mini">Gara
            <select data-gara>${PROGRAMMA[scelta.sx].map((c) => `<option value="${c}" ${scelta.c === c ? 'selected' : ''}>${esc(nomeGaraBrema(c))}</option>`).join('')}</select>
          </label>
          <label class="campo">Tempo
            <input data-tempo inputmode="decimal" placeholder="es. 1'02\\"35 o 1.02.35" value="${esc(scelta.t)}" autocomplete="off">
          </label>
          <div class="brema-esito" data-esito aria-live="polite"></div>
        </form>
        <p class="nota">Con le tabelle di punteggio caricate per questa edizione${doc.tabelleNome ? ` (${esc(doc.tabelleNome)})` : ''}. Sotto i ${punti(tabelle.soglia)} punti la prestazione vale 0.</p>`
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
        box.innerHTML = `<b class="brema-punti">${punti(valgono)}</b><span>punti Brema</span>${valgono ? '' : `<small>${base ? `Da tabella ${punti(base)}: sotto i ${punti(tabelle.soglia)} punti vale 0.` : 'Il tempo è fuori dalla tabella: vale 0.'}</small>`}`;
      };
      el.querySelector('[data-gara]')?.addEventListener('change', (e) => { scelta.c = e.target.value; calcola(); });
      el.querySelector('[data-tempo]')?.addEventListener('input', (e) => { scelta.t = e.target.value; calcola(); });
      el.querySelector('[data-quanto]')?.addEventListener('submit', (e) => e.preventDefault());
      calcola();
    });
  };
  ridisegna();
}

/* ---------- concentramenti ---------- */

async function concentramenti() {
  const doc = await carica('concentramenti');
  if (!qui('concentramenti') || !doc) return;
  const ps = leggiPrestazioni(doc);
  const sedi = doc.sedi?.length ? doc.sedi : [...new Set(ps.map((p) => p.sede))];
  disegna(`
    ${barraTop({ indietro: true })}
    <main class="pagina pagina-brema">
      ${testa(doc, 'Concentramenti')}
      <ul class="brema-sedi">${sedi.map((s) => {
    const sq = new Set(ps.filter((p) => p.sede === s).map((p) => p.s)).size;
    return `<li><a href="#/gara/${encodeURIComponent(doc.gara)}${sedi.length > 1 ? `?z=${encodeURIComponent(s)}` : ''}">
        <b>${esc(s)}</b><small>${sq} società · batterie, classifiche e parziali</small><span aria-hidden="true">›</span></a>
        <a class="brema-sede-classifica" href="#/brema/squadre?z=${encodeURIComponent(s)}">Classifica di questo concentramento</a></li>`;
  }).join('')}</ul>
    </main>
    ${tabBar('')}`);
}

export async function vistaBrema(sotto = '') {
  const viste = {
    '': menu, squadre, gare, atleti, punti: quantoVale, concentramenti,
  };
  return (viste[sotto] ?? menu)();
}
