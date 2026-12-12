// Sezione Record: record mondiali, europei e italiani (assoluti e di categoria) in vigore, dalle liste
// ufficiali, più i tempi da record trovati nelle gare e non ancora nella lista ("in attesa di omologazione").
// Regole della Legale (Parte E2): solo i dati della lista; atleti stranieri senza scheda; nascosti come
// "Atleta nascosto"; niente Esordienti; nessuna classifica di chi ha più record; nessuna fonte né logo.
import {
  esc, barraTop, tabBar, disegna, caricamento, paginaErrore, percorso, memoria, eNascosto, piede,
} from './nucleo.js';
import {
  tempo, nomeGara, ordineGara, oggi, piuGiorni,
} from './formato.js';
import {
  leggiRecord, impostaRecord, nomeRecord, SIGLA_RECORD, TESTO_ATTESA,
} from './etichette-limiti.js';

/** Quanti giorni un record nuovo ha la scritta "NUOVO" (Appendice 7). */
export const GIORNI_NUOVO = 5;
export const NOTA_RECORD = 'Record mondiali, europei e italiani, assoluti e di categoria, presi dalle liste ufficiali. Fanno fede solo quelle.';
const TIPI = [['mondiale', 'Mondiali'], ['europeo', 'Europei'], ['italiano', 'Italiani']];
const CATEGORIE = [['assoluti', 'Assoluti'], ['cadetti', 'Cadetti'], ['juniores', 'Juniores'], ['ragazzi', 'Ragazzi'], ['ragazzi-14', 'Ragazzi 14 anni']];

const fmtData = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});
/** Data di un record, sempre con l'anno ("5 dic 2014"). */
const giorno = (iso) => (iso ? fmtData.format(new Date(`${iso}T12:00:00Z`)).replace(/\./g, '') : '');

/** Un record è "NUOVO" per 5 giorni da quando è comparso nella lista. */
export const eNuovo = (r, oggiIso = oggi()) => Boolean(r?.visto) && r.visto >= piuGiorni(oggiIso, -GIORNI_NUOVO)
  // (e solo se il record è di poco prima: una lista vecchia letta per la prima volta non ha record "nuovi")
  && r.d >= piuGiorni(r.visto, -60);
/** Ci sono record nuovi (per il riquadro della Home)? */
export const recordNuovi = (doc) => (doc?.r ?? []).filter((r) => eNuovo(r)).length;

/** Nome da mostrare: "Atleta nascosto" per chi ha chiesto di togliere la scheda. */
const nascosto = (r) => r.nascosto || (r.k && eNascosto(r.k));

function rigaRecord(r, { attesa = false } = {}) {
  const nome = nascosto(r) ? 'Atleta nascosto' : r.n;
  // Solo gli atleti di Cloro (abbinamento sicuro, deciso dal controllore) hanno il link alla scheda.
  const link = !nascosto(r) && r.k && !r.st;
  const dettaglio = [nascosto(r) ? '' : (r.naz || r.s || ''), giorno(r.d), r.l].filter(Boolean).join(' · ');
  return `
    <li class="riga-record${attesa ? ' riga-record-attesa' : ''}">
      <span class="gara-record">${esc(nomeGara(r.c, { breve: true }))}</span>
      <span class="chi-record">
        ${link ? `<a href="#/atleta/${encodeURIComponent(r.k)}"><b>${esc(nome)}</b></a>` : `<b>${esc(nome)}</b>`}
        <small>${esc(dettaglio)}</small>
        ${attesa ? `<small class="testo-attesa"><span class="badge badge-record badge-attesa">${esc(SIGLA_RECORD[r.tipo])}</span> ${esc(TESTO_ATTESA)}</small>` : ''}
      </span>
      <span class="tempo-record"><b>${esc(tempo(r.t))}</b>${!attesa && eNuovo(r) ? '<span class="mov mov-nuovo">NUOVO</span>' : ''}</span>
    </li>`;
}

export async function vistaRecord() {
  const qui = () => percorso() === 'record';
  caricamento('Carico i record…', { tab: '' });
  let doc;
  try {
    doc = await leggiRecord();
  } catch (err) {
    if (qui()) paginaErrore(err, { tab: '' });
    return;
  }
  if (!qui()) return;
  impostaRecord(doc);
  const scelta = {
    tipo: 'italiano', cat: 'assoluti', v: 50, sx: 'M', ...(memoria('scelta-record') ?? {}),
  };
  const ridisegna = () => {
    if (scelta.sx === 'F' && scelta.cat === 'ragazzi-14') scelta.cat = 'ragazzi';
    const cat = scelta.tipo === 'italiano' ? scelta.cat : 'assoluti';
    const filtra = (x) => x.tipo === scelta.tipo && (x.cat ?? 'assoluti') === cat && Number(x.v) === scelta.v && x.sx === scelta.sx;
    const ordina = (a, b) => ordineGara(a.c) - ordineGara(b.c) || a.d.localeCompare(b.d);
    const elenco = (doc?.r ?? []).filter(filtra).sort(ordina);
    const individuali = elenco.filter((r) => !r.st);
    const staffette = elenco.filter((r) => r.st);
    const recordDi = new Map((doc?.r ?? []).map((r) => [r.id, r.t]));
    const attesa = (doc?.attesa ?? []).filter(filtra).filter((a) => !nascosto(a))
      // (un tempo troppo più veloce del record è un errore nei dati: non si mostra)
      .filter((a) => !recordDi.has(a.id) || Number(a.t) >= Number(recordDi.get(a.id)) * 0.96)
      .sort(ordina);
    const categorie = CATEGORIE.filter(([id]) => scelta.sx === 'M' || id !== 'ragazzi-14');
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina">
        <h1 class="titolo-pagina">Record</h1>
        <p class="intro">${esc(NOTA_RECORD)}</p>
        <div class="segmenti" role="tablist" aria-label="Record" style="margin-bottom:10px">
          ${TIPI.map(([id, nome]) => `<button class="segmento" role="tab" data-tipo="${id}" aria-selected="${scelta.tipo === id}">${nome}</button>`).join('')}
        </div>
        <div class="scelte-classifica">
          ${scelta.tipo === 'italiano' ? `<label class="campo-mini">Categoria
            <select data-cat>${categorie.map(([id, nome]) => `<option value="${id}" ${cat === id ? 'selected' : ''}>${nome}</option>`).join('')}</select>
          </label>` : ''}
          <div class="segmenti" role="tablist" aria-label="Vasca">
            ${[50, 25].map((v) => `<button class="segmento" role="tab" data-v="${v}" aria-selected="${scelta.v === v}">${v} m</button>`).join('')}
          </div>
          <div class="segmenti" role="tablist" aria-label="Sesso">
            <button class="segmento" role="tab" data-sx="M" aria-selected="${scelta.sx === 'M'}">Maschi</button>
            <button class="segmento" role="tab" data-sx="F" aria-selected="${scelta.sx === 'F'}">Femmine</button>
          </div>
        </div>
        <h2 class="titolo-risultati">${esc(nomeRecord({ tipo: scelta.tipo, cat }))} · vasca ${scelta.v} m · ${scelta.sx === 'M' ? 'maschi' : 'femmine'}</h2>
        ${attesa.length ? `<ul class="elenco elenco-record">${attesa.map((a) => rigaRecord(a, { attesa: true })).join('')}</ul>` : ''}
        ${individuali.length ? `<ul class="elenco elenco-record">${individuali.map((r) => rigaRecord(r)).join('')}</ul>`
    : `<div class="vuoto"><strong>Nessun record</strong>${!doc?.r?.length ? 'Le liste dei record arrivano a breve: torna tra un po\'.'
      : scelta.tipo !== 'italiano' && scelta.v === 25 ? 'I record mondiali ed europei in vasca da 25 m arrivano a breve.'
        : 'Per questa scelta la lista ufficiale non ha record.'}</div>`}
        ${staffette.length ? `<h2 class="titolo-risultati">Staffette</h2><ul class="elenco elenco-record">${staffette.map((r) => rigaRecord(r)).join('')}</ul>` : ''}
      </main>
      ${piede()}
      ${tabBar('')}`, (el) => {
      el.querySelectorAll('[data-tipo]').forEach((b) => b.addEventListener('click', () => { scelta.tipo = b.dataset.tipo; salva(); }));
      el.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => { scelta.v = Number(b.dataset.v); salva(); }));
      el.querySelectorAll('[data-sx]').forEach((b) => b.addEventListener('click', () => { scelta.sx = b.dataset.sx; salva(); }));
      el.querySelector('[data-cat]')?.addEventListener('change', (e) => { scelta.cat = e.target.value; salva(); });
    });
  };
  const salva = () => {
    memoria('scelta-record', scelta);
    ridisegna();
  };
  ridisegna();
}
