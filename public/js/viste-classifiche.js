// Classifiche: graduatorie del Lazio stile Spotify (▲▼, NUOVO, picco), Indice Cloro, tempi limite
// e "Quanto vale questo tempo?".
import {
  stato, api, esc, barraTop, tabBar, disegna, caricamento, paginaErrore, conCache, percorso, memoria, avviso, conAttesa, eNascosto,
  seArrivaFresco,
} from './nucleo.js';
import {
  tempo, nomeGara, giorno, quando, stagioneCorrente, nomeStagione, stagioneDi, differenza, valePerLimite, testoPeriodoLimite,
  codici, nomeCodice, etichettaTipo,
} from './formato.js';
import { punti } from './punti.js';
import { tastoInfo } from './spiegazioni.js';
import { leggiAtleta } from './viste-atleti.js';
import { htmlEtichetta } from './etichette-limiti.js';

export const GARE = ['50SL', '100SL', '200SL', '400SL', '800SL', '1500SL', '50DO', '100DO', '200DO', '50RA', '100RA', '200RA',
  '50FA', '100FA', '200FA', '100MI', '200MI', '400MI'];
const PRIMA_STAGIONE = 1967; // le graduatorie federali partono dal 1967/68
const PRIMA_NOTTE = 2018; // le classifiche del Lazio preparate di notte partono dal 2018/19

/** Menu delle categorie, diviso per categoria: Ragazzi (tutti), R14, R1, R2; Juniores, J1, J2… (senza Esordienti per l'Indice). */
export function menuCategorie(sx, scelta, { senzaEsordienti = false } = {}) {
  const tutti = sx === 'F'
    ? [['Esordienti', ['EB', 'EA']], ['Ragazze', ['R', 'R1', 'R2']], ['Juniores', ['J', 'J1', 'J2']], ['Cadette e Seniores', ['C', 'S']]]
    : [['Esordienti', ['EB', 'EA']], ['Ragazzi', ['R', 'R14', 'R1', 'R2']], ['Juniores', ['J', 'J1', 'J2']], ['Cadetti e Seniores', ['C', 'S']]];
  const gruppi = senzaEsordienti ? tutti.slice(1) : tutti;
  const nome = (c) => (['R', 'J'].includes(c) ? `${nomeCodice(c, sx)} (tutti gli anni)` : nomeCodice(c, sx));
  return `<option value="tutte" ${scelta === 'tutte' ? 'selected' : ''}>Assoluti</option>${gruppi.map(([g, cs]) => `
    <optgroup label="${esc(g)}">${cs.map((c) => `<option value="${c}" ${scelta === c ? 'selected' : ''}>${esc(nome(c))}</option>`).join('')}</optgroup>`).join('')}`;
}
export const REGIONI = {
  1: 'Piemonte', 3: 'Lombardia', 5: 'Veneto', 6: 'Friuli Venezia Giulia', 7: 'Liguria', 8: 'Emilia Romagna', 9: 'Toscana',
  10: 'Umbria', 11: 'Marche', 12: 'Lazio', 13: 'Abruzzo', 14: 'Molise', 15: 'Campania', 16: 'Puglia', 17: 'Basilicata',
  18: 'Calabria', 19: 'Sicilia', 20: 'Sardegna', 21: 'Bolzano', 22: 'Trento',
};
const LAZIO = '12';
const ORE_VALIDITA = 24;
const nomeRegione = (reg) => (reg === 'it' ? 'Italia' : REGIONI[reg] ?? reg);

const nascosto = (k) => eNascosto(k);
const normalizzaNome = (t = '') => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`-]/g, ' ').replace(/\s+/g, ' ').trim();

/** Sotto-menu della sezione Classifiche. */
export function menuClassifiche(attiva) {
  const voci = [['classifiche', 'Graduatorie'], ['quanto-vale', 'Quanto vale?']];
  return `<nav class="filtri menu-sezione" aria-label="Classifiche">${voci.map(([id, nome]) => `<a class="chip" href="#/${id}" ${id === attiva ? 'aria-current="true"' : ''}>${nome}</a>`).join('')}</nav>`;
}

/* ---------- lettura ---------- */

export function leggiClassifica(id) {
  return conCache(`classifica:${id}`, (fresco) => api.leggiClassifica(id, fresco, { nascosto }), { durata: 600_000 });
}

/**
 * Mentre si aspetta una classifica chiesta al controllore: si guarda solo la sua data (pochi byte) e la si
 * scarica intera (fino a 600 KB) solo quando è più nuova di `primaDel`. Se la data non si può leggere,
 * si legge tutta come prima.
 */
async function nuovaSePronta(id, primaDel) {
  const agg = await api.leggiAggClassifica(id).catch(() => undefined);
  if (agg === null) return null;
  if (agg !== undefined && !((new Date(agg).getTime() || 0) > primaDel)) return null;
  return api.leggiClassificaRete(id);
}

/**
 * Righe di una classifica: { k, n, y, s, valore, d, tp } (tp f = prima frazione di staffetta).
 * I passaggi (tp p, nelle classifiche preparate prima) non valgono da regolamento: si tolgono.
 * Nella classifica dell'Indice "i" = meno di 3 gare diverse (incompleto): in fondo, senza posizione.
 */
export function righeClassifica(doc) {
  return (doc?.righe ?? []).map((riga) => {
    const [k, n, y, s, valore, d, tp] = riga.split('|');
    return {
      k, n, y: Number(y) || null, s, valore: Number(valore), d, tp, incompleto: tp === 'i',
    };
  }).filter((r) => r.tp !== 'p' && !nascosto(r.k));
}

/** Al posto della posizione di chi, nelle classifiche dell'Indice, non ha 3 gare diverse (Appendice 6.5). */
export const SENZA_MINIMO = 'Non ha le gare minime per entrare in classifica';

/** Posizioni (a pari merito stessa posizione) e movimenti rispetto alla settimana scorsa. */
export function conPosizioni(righe, doc, { indice = false, cat = 'tutte', sx, st } = {}) {
  // "Di sempre": la categoria è quella che l'atleta aveva quando ha nuotato quel tempo.
  const filtrate = cat === 'tutte' ? righe
    : righe.filter((r) => codici(r.y, sx, st === 'tutte' ? stagioneDi(r.d ?? '') : st).includes(cat));
  let pos = 0;
  let ultimo = null;
  const base = doc?.b ?? null;
  const conBase = base && Object.keys(base).length > 0;
  // Posizioni della settimana scorsa dentro lo stesso gruppo (categoria).
  let basePos = base;
  if (conBase && cat !== 'tutte') {
    basePos = Object.fromEntries(filtrate.filter((r) => base[r.k]).sort((a, b) => base[a.k] - base[b.k]).map((r, i) => [r.k, i + 1]));
  }
  let n = 0;
  return filtrate.map((r) => {
    // Indice: chi ha meno di 3 gare diverse è in fondo, senza posizione e senza movimenti.
    if (r.incompleto) {
      return {
        ...r, pos: null, mov: null, picco: null, indice,
      };
    }
    n++;
    if (r.valore !== ultimo) pos = n;
    ultimo = r.valore;
    const prima = conBase ? basePos[r.k] : undefined;
    return {
      ...r,
      pos,
      mov: !conBase ? null : prima === undefined ? 'nuovo' : prima - pos,
      picco: cat === 'tutte' ? doc?.p?.[r.k] ?? null : null,
      indice,
    };
  });
}

const badgeMovimento = (mov) => {
  if (mov === null || mov === undefined) return '<span class="mov"></span>';
  if (mov === 'nuovo') return '<span class="mov mov-nuovo">NUOVO</span>';
  if (mov > 0) return `<span class="mov mov-su" aria-label="Salito di ${mov}">▲${mov}</span>`;
  if (mov < 0) return `<span class="mov mov-giu" aria-label="Sceso di ${-mov}">▼${-mov}</span>`;
  return '<span class="mov mov-fermo" aria-label="Stessa posizione">=</span>';
};

/* ---------- graduatorie ---------- */

export async function vistaClassifiche() {
  const qui = () => percorso() === 'classifiche';
  const corrente = stagioneCorrente();
  const scelta = {
    st: corrente, v: 25, sx: 'M', c: '100SL', cat: 'tutte', reg: LAZIO, tutti: false, ...(memoria('classifica-scelta') ?? {}), ...(stato.sceltaClassifica ?? {}),
  };
  if (scelta.c === 'indice' && scelta.reg !== LAZIO) scelta.c = '100SL';
  // Nell'Indice non ci sono Esordienti.
  if (scelta.c === 'indice' && ['EB', 'EA'].includes(scelta.cat)) scelta.cat = 'tutte';
  if (scelta.st !== 'tutte' && Number(scelta.st) > Number(corrente)) scelta.st = corrente;
  if (scelta.sx === 'F' && scelta.cat === 'R14') scelta.cat = 'R';
  const stagioni = [];
  for (let s = Number(corrente); s >= PRIMA_STAGIONE; s--) stagioni.push(String(s));
  // Lazio: per le stagioni non ancora preparate di notte (e per "di sempre") si usa quella su richiesta.
  let lazioSuRichiesta = false;

  // Lazio: classifiche complete (dalle graduatorie di notte). Italia e altre regioni: preparate su richiesta.
  // Le classifiche di una stagione sono intere: la categoria si filtra qui. "Di sempre" ha solo i primi
  // 5000, quindi per l'Italia ogni categoria di sempre è una classifica a sé.
  const catSuRichiesta = () => scelta.reg === 'it' && scelta.st === 'tutte';
  const richiesta = () => ({
    st: scelta.st, v: scelta.v, c: scelta.c, sx: scelta.sx, reg: scelta.reg, cat: catSuRichiesta() ? scelta.cat : 'tutte',
  });
  const notturna = () => scelta.reg === LAZIO && scelta.st !== 'tutte' && Number(scelta.st) >= PRIMA_NOTTE && !lazioSuRichiesta;
  const idDoc = () => {
    if (scelta.c === 'indice') return `${scelta.st}-indice3-${scelta.sx}`;
    if (notturna()) return `${scelta.st}-${scelta.v}-${scelta.c}-${scelta.sx}`;
    const r = richiesta();
    return `${r.st}-${r.v}-${r.c}-${r.sx}-${r.reg}-${r.cat}`;
  };
  let doc;
  let caricando = true;
  let errore = null;
  let inPreparazione = false;
  // Dopo qualche minuto di attesa si propone di riprovare.
  let ritardo = false;
  let attesa = null;

  const ridisegna = (aggiornamento = false) => {
    const indice = scelta.c === 'indice';
    const lazio = scelta.reg === LAZIO;
    const righe = doc && !doc.errore ? conPosizioni(righeClassifica(doc), doc, {
      indice, cat: catSuRichiesta() ? 'tutte' : scelta.cat, sx: scelta.sx, st: scelta.st,
    }) : [];
    const dove = nomeRegione(scelta.reg);
    const risalita = righe.filter((r) => typeof r.mov === 'number' && r.mov > 0).sort((a, b) => b.mov - a.mov).slice(0, 6);
    const seguiti = new Set(stato.profilo?.seguiti ?? []);
    const mostrate = scelta.tutti ? righe : righe.slice(0, 100);
    const voce = (r) => `
            <li class="${seguiti.has(r.k) ? 'seguito' : ''}">
              <a href="#/atleta/${encodeURIComponent(r.k)}">
                ${r.incompleto ? '<span class="pos pos-senza" aria-hidden="true"></span>' : `<span class="pos"><b>${r.pos}</b>${badgeMovimento(r.mov)}</span>`}
                <span class="chi"><b>${esc(r.n)}</b><small>${esc([r.y, r.s].filter(Boolean).join(' · '))}${r.picco && r.picco < r.pos ? ` · picco ${r.picco}°` : ''}</small>${r.incompleto ? `<small class="senza-minimo">${esc(SENZA_MINIMO)}</small>` : ''}</span>
                <span class="quanto">${indice ? `<b>${r.valore}</b><small>${esc((r.d ?? '').split(',').filter(Boolean).map((c) => nomeGara(c, { breve: true })).join(' · '))}</small>`
    : `<b>${esc(tempo(r.valore))}</b><small>${esc([punti(r.valore, scelta.c, scelta.sx, scelta.v, r.d) ? `${punti(r.valore, scelta.c, scelta.sx, scelta.v, r.d)} pt` : '', r.d ? giorno(r.d) : '', etichettaTipo(r.tp)].filter(Boolean).join(' · '))}</small>`}</span>
              </a>
            </li>`;
    const lunga = ritardo && !doc;
    disegna(`
      ${barraTop()}
      <main class="pagina">
        <h1 class="titolo-pagina">Classifiche</h1>
        ${menuClassifiche('classifiche')}
        <div class="scelte-classifica">
          <label class="campo-mini">Dove
            <select data-reg>
              <option value="${LAZIO}" ${scelta.reg === LAZIO ? 'selected' : ''}>Lazio</option>
              <option value="it" ${scelta.reg === 'it' ? 'selected' : ''}>Italia</option>
              <optgroup label="Altre regioni">${Object.entries(REGIONI).filter(([id]) => id !== LAZIO).sort((a, b) => a[1].localeCompare(b[1], 'it'))
    .map(([id, nome]) => `<option value="${id}" ${scelta.reg === id ? 'selected' : ''}>${esc(nome)}</option>`).join('')}</optgroup>
            </select>
          </label>
          <label class="campo-mini">Stagione
            <select data-st>
              <option value="tutte" ${scelta.st === 'tutte' ? 'selected' : ''}>Di sempre</option>
              ${stagioni.map((s) => `<option value="${s}" ${s === scelta.st ? 'selected' : ''}>${nomeStagione(s)}</option>`).join('')}
            </select>
          </label>
          <label class="campo-mini">Categoria
            <select data-categoria>${menuCategorie(scelta.sx, scelta.cat, { senzaEsordienti: indice })}</select>
          </label>
          ${indice ? '' : `<div class="segmenti" role="tablist" aria-label="Vasca">
            ${[25, 50].map((v) => `<button class="segmento" role="tab" data-v="${v}" aria-selected="${scelta.v === v}">${v} m</button>`).join('')}
          </div>`}
          <div class="segmenti" role="tablist" aria-label="Sesso">
            <button class="segmento" role="tab" data-sx="M" aria-selected="${scelta.sx === 'M'}">Maschi</button>
            <button class="segmento" role="tab" data-sx="F" aria-selected="${scelta.sx === 'F'}">Femmine</button>
          </div>
        </div>
        <div class="filtri" role="toolbar" aria-label="Gara">
          ${lazio && scelta.st !== 'tutte' ? `<button class="chip chip-indice" data-c="indice" aria-pressed="${indice}">Indice Cloro</button>` : ''}
          ${GARE.map((c) => `<button class="chip" data-c="${c}" aria-pressed="${scelta.c === c}">${esc(nomeGara(c, { breve: true }))}</button>`).join('')}
        </div>

        <p class="nota" style="margin:2px 0 10px">${indice ? tastoInfo('indice-cloro', 'Come funziona l\'Indice Cloro') : ''}${esc(indice ? 'Indice Cloro della stagione, atleti di Categoria del Lazio: hanno una posizione quelli con almeno 3 gare diverse. Tiene conto dell\'età.' : `Migliori tempi ${scelta.st === 'tutte' ? 'di sempre (tutte le stagioni)' : `della stagione ${nomeStagione(scelta.st)}`}${scelta.cat !== 'tutte' ? ` · ${nomeCodice(scelta.cat, scelta.sx)}` : ''}${scelta.reg === 'it' ? ' in Italia' : ` degli atleti ${scelta.reg === LAZIO ? 'del Lazio' : `della regione ${dove}`}`}, vasca da ${scelta.v} m${doc?.parziale ? ` (i primi ${righeClassifica(doc).length})` : ''}.`)}${doc?.agg ? ` Aggiornata ${esc(quando(doc.agg?.toDate ? doc.agg.toDate() : new Date(doc.agg)))}.` : ''}</p>
        ${inPreparazione && !lunga ? `<p class="avviso-preparazione">${doc && !doc.errore ? 'Aggiornamento in corso: tra qualche minuto vedi i tempi nuovi.' : `Sto preparando la classifica ${scelta.reg === 'it' ? 'nazionale' : `della regione ${esc(dove)}`} (tutti gli atleti): di solito è pronta in un minuto o due, puoi restare qui.`}</p>` : ''}

        ${caricando ? '<p class="caricamento">Carico la classifica…</p>' : errore ? `<p class="errore">${esc(errore)}</p>`
    : doc?.errore && !inPreparazione ? `<div class="vuoto"><strong>Classifica non disponibile adesso</strong>Le graduatorie non hanno risposto. <button class="bottone bottone-piccolo" data-riprova style="margin-top:10px">Riprova</button></div>`
      : lunga ? `<div class="vuoto"><strong>Ci sta mettendo più del solito</strong>La classifica è in coda: puoi aspettare qui o riprovare. <button class="bottone bottone-piccolo" data-riprova style="margin-top:10px">Riprova</button></div>`
        : !righe.length ? (inPreparazione && !doc ? '<p class="caricamento">In preparazione…</p>' : `
          <div class="vuoto"><strong>${doc ? 'Nessun atleta' : 'Classifica in arrivo'}</strong>${doc ? 'In questa gara non ha nuotato nessuno con questi filtri.' : 'Le graduatorie del Lazio si caricano di notte, una stagione dopo l\'altra: torna domani.'}</div>`) : `
          ${righe.length > 30 ? `<label class="cerca cerca-classifica"><input type="search" data-cerca-nome placeholder="Cerca un atleta o una squadra in classifica" autocomplete="off" aria-label="Cerca in classifica"></label>` : ''}
          ${risalita.length ? `
            <section class="risalita" aria-label="In risalita">
              <h2 class="sezione-titolo">In risalita</h2>
              <div class="risalita-elenco">${risalita.map((r) => `
                <a href="#/atleta/${encodeURIComponent(r.k)}" class="risalita-voce"><b>▲${r.mov}</b><span>${esc(r.n.split(' ')[0])} ${esc(r.n.split(' ').slice(1).join(' ').slice(0, 1))}.</span><small>${r.pos}°</small></a>`).join('')}
              </div>
            </section>` : ''}
          <ol class="classifica" data-elenco-classifica>${mostrate.map(voce).join('')}</ol>
          <p class="nota" data-nessuno-trovato hidden>Nessuno con questo nome in classifica.</p>
          ${!scelta.tutti && righe.length > 100 ? `<button class="bottone bottone-secondario" data-tutti style="margin-top:12px">Mostra tutti (${righe.length})</button>` : ''}`}
      </main>
      ${tabBar('classifiche')}`, (el) => {
      const cambia = (modifica) => {
        Object.assign(scelta, modifica, { tutti: false });
        stato.sceltaClassifica = { ...scelta };
        memoria('classifica-scelta', {
          v: scelta.v, sx: scelta.sx, c: scelta.c, cat: scelta.cat, reg: scelta.reg,
        });
        carica();
      };
      el.querySelector('[data-st]').addEventListener('change', (e) => cambia({
        st: e.target.value, ...(e.target.value === 'tutte' && scelta.c === 'indice' ? { c: '100SL' } : {}),
      }));
      el.querySelector('[data-reg]').addEventListener('change', (e) => cambia({
        reg: e.target.value, ...(e.target.value !== LAZIO && scelta.c === 'indice' ? { c: '100SL' } : {}),
      }));
      el.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => cambia({ v: Number(b.dataset.v) })));
      el.querySelectorAll('[data-sx]').forEach((b) => b.addEventListener('click', () => cambia({
        sx: b.dataset.sx, ...(b.dataset.sx === 'F' && scelta.cat === 'R14' ? { cat: 'R' } : {}),
      })));
      el.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => cambia({
        c: b.dataset.c, ...(b.dataset.c === 'indice' && ['EB', 'EA'].includes(scelta.cat) ? { cat: 'tutte' } : {}),
      })));
      el.querySelector('[data-categoria]').addEventListener('change', (e) => {
        const cat = e.target.value;
        // Italia "di sempre": ogni categoria è una classifica a sé (i primi 5000 di sempre non bastano per i più piccoli).
        if (catSuRichiesta()) {
          cambia({ cat });
          return;
        }
        scelta.cat = cat;
        memoria('classifica-scelta', {
          v: scelta.v, sx: scelta.sx, c: scelta.c, cat: scelta.cat, reg: scelta.reg,
        });
        ridisegna(true);
      });
      el.querySelector('[data-tutti]')?.addEventListener('click', () => {
        scelta.tutti = true;
        ridisegna(true);
      });
      // Cerca in classifica: si filtrano le righe (con la loro posizione vera) senza ridisegnare la pagina.
      const cercaNome = el.querySelector('[data-cerca-nome]');
      if (cercaNome) {
        let attesaCerca;
        cercaNome.addEventListener('input', () => {
          clearTimeout(attesaCerca);
          attesaCerca = setTimeout(() => {
            const q = normalizzaNome(cercaNome.value);
            const lista = el.querySelector('[data-elenco-classifica]');
            const trovati = q ? righe.filter((r) => normalizzaNome(`${r.n} ${r.s ?? ''}`).includes(q)).slice(0, 200) : mostrate;
            lista.innerHTML = trovati.map(voce).join('');
            el.querySelector('[data-nessuno-trovato]').hidden = !q || trovati.length > 0;
            const tutti = el.querySelector('[data-tutti]');
            if (tutti) tutti.hidden = !!q;
          }, 120);
        });
      }
      el.querySelectorAll('[data-riprova]').forEach((b) => b.addEventListener('click', () => {
        api.chiediClassifica(richiesta()).catch(() => {});
        inPreparazione = true;
        ritardo = false;
        doc = doc?.errore ? null : doc;
        aspetta(idDoc(), dataDi(doc)?.getTime() ?? 0, Date.now());
        ridisegna(true);
      }));
      el.querySelector('[aria-pressed="true"][data-c]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    }, { aggiornamento });
  };

  const dataDi = (d) => (d?.agg?.toDate ? d.agg.toDate() : d?.agg ? new Date(d.agg) : null);
  async function carica() {
    caricando = true;
    errore = null;
    inPreparazione = false;
    ritardo = false;
    lazioSuRichiesta = false;
    clearTimeout(attesa);
    let id = idDoc();
    ridisegna(true);
    try {
      let letto = await leggiClassifica(id);
      if (!qui() || id !== idDoc()) return;
      // Stagione del Lazio non ancora preparata di notte: si prende quella su richiesta.
      if (!letto && notturna() && scelta.c !== 'indice') {
        lazioSuRichiesta = true;
        id = idDoc();
        letto = await leggiClassifica(id);
        if (!qui() || id !== idDoc()) return;
      }
      doc = letto;
    } catch (err) {
      if (!qui()) return;
      errore = err.message;
      doc = null;
    }
    caricando = false;
    // Italia e altre regioni: se manca (o è di ieri, per la stagione in corso) la si chiede al controllore.
    const vecchia = doc && (scelta.st === corrente || scelta.st === 'tutte') && Date.now() - (dataDi(doc)?.getTime() ?? 0) > ORE_VALIDITA * 3_600_000;
    // Un errore di più di 10 minuti fa: si riprova da soli.
    const erroreVecchio = doc?.errore && Date.now() - (dataDi(doc)?.getTime() ?? 0) > 10 * 60_000;
    if (!errore && !notturna() && scelta.c !== 'indice' && (!doc || vecchia || erroreVecchio)) {
      inPreparazione = true;
      api.chiediClassifica(richiesta()).catch(() => {});
      aspetta(id, dataDi(doc)?.getTime() ?? 0, Date.now());
    }
    ridisegna(true);
  }
  /**
   * Controlla ogni 8 secondi se la classifica chiesta è pronta. Dopo 4 minuti propone di riprovare (e
   * intanto richiede la classifica, nel caso la richiesta si sia persa); smette dopo 15 minuti.
   */
  function aspetta(id, primaDel, inizio) {
    clearTimeout(attesa);
    attesa = setTimeout(async () => {
      if (!qui() || id !== idDoc()) return;
      try {
        // Prima solo la data (pochi byte): la classifica intera si scarica quando è pronta quella nuova.
        const nuovo = await nuovaSePronta(id, primaDel);
        if (nuovo && (dataDi(nuovo)?.getTime() ?? 0) > primaDel) {
          doc = nuovo;
          inPreparazione = false;
          ritardo = false;
          stato.cache.set(`classifica:${id}`, { valore: nuovo, quando: Date.now() });
          ridisegna(true);
          return;
        }
      } catch { /* riproviamo */ }
      if (!ritardo && Date.now() - inizio > 4 * 60_000) {
        ritardo = true;
        api.chiediClassifica(richiesta()).catch(() => {});
        ridisegna(true);
      }
      if (Date.now() - inizio < 15 * 60_000) aspetta(id, primaDel, inizio);
    }, 8_000);
  }
  ridisegna();
  carica();
}

/* ---------- tempi limite ---------- */

export async function leggiLimiti() {
  return conCache('limiti', (fresco) => api.leggiLimitiPubblicati(fresco), { durata: 300_000 });
}

/** I limiti che l'utente segue (se non ha scelto, tutti). */
export function limitiSeguiti(limiti) {
  const scelti = stato.profilo?.limiti;
  return Array.isArray(scelti) ? limiti.filter((l) => scelti.includes(l.id)) : limiti;
}

/**
 * Il limite di un atleta in un set: prima per il suo anno (R14, J1…), poi per la categoria (R, J…),
 * altrimenti quello valido per tutti ("*"). `cat` è un codice o l'elenco dei codici dell'atleta.
 */
export function limitePer(l, codice, sx, cat) {
  const elenco = [...(Array.isArray(cat) ? [...cat].reverse() : [cat]), '*'];
  return elenco.map((c) => l.t?.[`${codice}|${sx}|${c}`]).find(Boolean) ?? null;
}

const ORDINE_CODICI = ['EB', 'EA', 'R', 'R14', 'R1', 'R2', 'J', 'J1', 'J2', 'C', 'S', '*'];
/** Nome della categoria più precisa di un atleta (es. "Ragazzi R14"). */
export const nomeCategoriaAtleta = (cod, sx) => (cod?.length ? nomeCodice(cod[cod.length - 1], sx) : '');

/** Miglior tempo di un atleta in una stagione, gara e vasca. */
export function migliore(risultati, codice, vasca, st) {
  return risultati.filter((v) => v.t && v.c === codice && Number(v.v) === Number(vasca) && stagioneDi(v.d) === String(st))
    .sort((a, b) => a.t - b.t)[0] ?? null;
}

/** Miglior tempo di un atleta per un set di tempi limite: nel periodo per qualificarsi (o nella stagione del set). */
export function miglioreNelPeriodo(risultati, codice, l) {
  return risultati.filter((v) => v.t && v.c === codice && Number(v.v) === Number(l.vasca) && valePerLimite(l, v.d))
    .sort((a, b) => a.t - b.t)[0] ?? null;
}

/** Stato di un atleta rispetto a un limite: preso, quasi (mezzo secondo), manca. */
export function rispettoAlLimite(t, limite) {
  if (!t || !limite) return null;
  if (t <= limite) return { tipo: 'preso', diff: limite - t };
  return { tipo: t - limite <= 500 ? 'quasi' : 'manca', diff: t - limite };
}

export async function vistaLimiti({ aggiornamento: daFresco = false } = {}) {
  const qui = () => percorso() === 'limiti';
  if (!daFresco) caricamento('Carico i tempi limite…', { tab: '' });
  let limiti;
  try {
    limiti = await leggiLimiti();
  } catch (err) {
    if (qui()) paginaErrore(err, { tab: '' });
    return;
  }
  if (!qui()) return;
  limiti = [...limiti].sort((a, b) => String(b.st).localeCompare(String(a.st)) || a.nome.localeCompare(b.nome, 'it'));
  const ridisegna = (aggiornamento = false) => {
    const seguiti = new Set(limitiSeguiti(limiti).map((l) => l.id));
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina">
        <h1 class="titolo-pagina">Tempi limite</h1>
        <p class="intro">I tempi limite pubblicati: aprili per vedere i tempi, chi li ha già presi (nel Lazio o in Italia) e quanto manca ai tuoi atleti. Scegli quali seguire: nella scheda dei tuoi atleti vedi quanto manca, e quando ne prendono uno ti arriva la notifica.</p>
        ${limiti.length ? `<ul class="elenco elenco-limiti">${limiti.map((l) => `
          <li class="scheda limite-voce">
            <a href="#/limiti/${encodeURIComponent(l.id)}">
              <b>${esc(l.nome)}${l.etichetta ? ` ${htmlEtichetta({ corta: l.etichetta, lunga: l.etichettaLunga, colore: l.colore })}` : ''}</b>
              <small>${esc(`Vasca ${l.vasca} m · stagione ${nomeStagione(l.st)} · ${Object.keys(l.t ?? {}).length} tempi`)}</small>
              ${testoPeriodoLimite(l) ? `<small class="periodo-limite">${esc(testoPeriodoLimite(l))}</small>` : ''}
            </a>
            <label class="interruttore"><input type="checkbox" data-segui-limite="${esc(l.id)}" ${seguiti.has(l.id) ? 'checked' : ''}><span>Seguo</span></label>
          </li>`).join('')}</ul>` : '<div class="vuoto"><strong>Ancora nessun tempo limite</strong>Appena vengono pubblicati li trovi qui, con una notifica.</div>'}
      </main>
      ${tabBar('')}`, (el) => {
      el.querySelectorAll('[data-segui-limite]').forEach((x) => x.addEventListener('change', async () => {
        const attuali = new Set(limitiSeguiti(limiti).map((l) => l.id));
        if (x.checked) attuali.add(x.dataset.seguiLimite);
        else attuali.delete(x.dataset.seguiLimite);
        const elenco = [...attuali].slice(0, 10);
        try {
          await api.salvaLimitiSeguiti(stato.utente.uid, elenco);
          stato.profilo = { ...stato.profilo, limiti: elenco };
        } catch (err) {
          avviso(err.message, 'errore');
          x.checked = !x.checked;
        }
      }));
    }, { aggiornamento });
  };
  ridisegna(daFresco);
  seArrivaFresco(['limiti'], qui, () => vistaLimiti({ aggiornamento: true }));
}

/** Il tempo limite che vale per un atleta in una gara (il più preciso: anno, poi categoria, poi "tutti"): la sua colonna. */
function colonnaLimite(l, codice, sx, y) {
  const cod = codici(y, sx, l.st);
  return [...[...cod].reverse(), '*'].find((c) => l.t?.[`${codice}|${sx}|${c}`]) ?? null;
}

/**
 * Chi ha preso un tempo limite (una cella della tabella: gara, sesso, colonna), nel Lazio o in Italia, dalle
 * graduatorie della stagione del set. Tiene solo chi ha quel tempo come suo limite (stessa colonna).
 */
export function qualificati(righe, l, { c, sx, cat }) {
  const lim = l.t?.[`${c}|${sx}|${cat}`];
  if (!lim) return [];
  return righe.filter((r) => r.valore && r.valore <= lim && colonnaLimite(l, c, sx, r.y) === cat
    // Con il periodo per qualificarsi, solo i tempi nuotati nel periodo.
    && (!(l.dal || l.al) || valePerLimite(l, r.d)));
}

let ultimoLimite = 0;
export async function vistaLimite(id, { aggiornamento: daFresco = false } = {}) {
  const mia = ++ultimoLimite;
  const qui = () => mia === ultimoLimite && percorso() === `limiti/${id}`;
  if (!daFresco) caricamento('Apro i tempi limite…', { tab: '' });
  let limiti;
  try {
    limiti = await leggiLimiti();
  } catch (err) {
    if (qui()) paginaErrore(err, { tab: '' });
    return;
  }
  let l = limiti.find((x) => x.id === id);
  if (!l) {
    // Appena pubblicato (per esempio aperto dalla notifica): la copia sul telefono non lo ha ancora.
    limiti = await api.leggiLimitiPubblicati(null, { conCopia: false }).catch(() => limiti);
    stato.cache.set('limiti', { valore: limiti, quando: Date.now() });
    l = limiti.find((x) => x.id === id);
  }
  if (!qui()) return;
  if (!l) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">Tempi limite non trovati</h1><p class="intro">Torna all'<a href="#/limiti">elenco</a>.</p></main>${tabBar('')}`);
    return;
  }
  // Colonne: le categorie (e "tutti") presenti nel set, per sesso.
  const chiavi = Object.keys(l.t ?? {}).map((k) => k.split('|'));
  const categorieDi = (sx) => [...new Set(chiavi.filter((c) => c[1] === sx).map((c) => c[2]))]
    .sort((a, b) => ORDINE_CODICI.indexOf(a) - ORDINE_CODICI.indexOf(b));
  const gare = [...new Set(chiavi.map((c) => c[0]))].sort((a, b) => GARE.indexOf(a) - GARE.indexOf(b));
  let sx = categorieDi('M').length ? 'M' : 'F';
  // Il tempo scelto nella tabella e dove guardare chi l'ha preso.
  let scelto = null;
  let dove = 'lazio';
  let q = { stato: 'nessuno', righe: [] };
  let attesa = null;

  // I tuoi atleti: quanto manca a ciascuno.
  const seguiti = stato.profilo?.seguiti ?? [];
  const seguitiSet = new Set(seguiti);
  let schede = [];

  const idClassifica = () => {
    if (dove === 'it') return `${l.st}-${l.vasca}-${scelto.c}-${sx}-it-tutte`;
    return Number(l.st) >= PRIMA_NOTTE ? `${l.st}-${l.vasca}-${scelto.c}-${sx}` : `${l.st}-${l.vasca}-${scelto.c}-${sx}-${LAZIO}-tutte`;
  };
  const caricaQualificati = async () => {
    clearTimeout(attesa);
    if (!scelto) return;
    const idDoc = idClassifica();
    const suRichiesta = idDoc.split('-').length === 6;
    q = { stato: 'carico', righe: [] };
    ridisegna(true);
    let doc = null;
    try {
      doc = await leggiClassifica(idDoc);
    } catch (err) {
      if (!qui() || idDoc !== idClassifica()) return;
      q = { stato: 'errore', righe: [], errore: err.message };
      ridisegna(true);
      return;
    }
    if (!qui() || idDoc !== idClassifica()) return;
    const data = doc?.agg?.toDate ? doc.agg.toDate() : doc?.agg ? new Date(doc.agg) : null;
    const vecchia = doc && String(l.st) === stagioneCorrente() && Date.now() - (data?.getTime() ?? 0) > ORE_VALIDITA * 3_600_000;
    if (suRichiesta && (!doc || doc.errore || vecchia)) {
      // Italia (o stagioni vecchie del Lazio): la classifica si prepara su richiesta, in un minuto o due.
      api.chiediClassifica({
        st: l.st, v: l.vasca, c: scelto.c, sx, reg: dove === 'it' ? 'it' : LAZIO, cat: 'tutte',
      }).catch(() => {});
      const inizio = Date.now();
      const controlla = async () => {
        if (!qui() || idDoc !== idClassifica()) return;
        const nuovo = await nuovaSePronta(idDoc, data?.getTime() ?? 0).catch(() => null);
        const quando = nuovo?.agg?.toDate ? nuovo.agg.toDate() : nuovo?.agg ? new Date(nuovo.agg) : null;
        if (nuovo && !nuovo.errore && (quando?.getTime() ?? 0) > (data?.getTime() ?? 0)) {
          stato.cache.set(`classifica:${idDoc}`, { valore: nuovo, quando: Date.now() });
          q = { stato: 'pronto', righe: qualificati(righeClassifica(nuovo), l, { ...scelto, sx }), agg: quando };
          ridisegna(true);
          return;
        }
        if (Date.now() - inizio < 6 * 60_000) attesa = setTimeout(controlla, 8000);
        else {
          q = { ...q, stato: doc && !doc.errore ? 'pronto' : 'lenta' };
          ridisegna(true);
        }
      };
      attesa = setTimeout(controlla, 8000);
      if (!doc || doc.errore) {
        q = { stato: 'preparo', righe: [] };
        ridisegna(true);
        return;
      }
    }
    q = {
      stato: doc ? 'pronto' : 'manca', righe: doc ? qualificati(righeClassifica(doc), l, { ...scelto, sx }) : [], agg: data,
    };
    ridisegna(true);
  };

  const sezioneQualificati = () => {
    if (!scelto) return '<p class="nota" style="margin-top:8px">Tocca un tempo nella tabella per vedere chi l\'ha preso, nel Lazio o in Italia.</p>';
    const lim = l.t[`${scelto.c}|${sx}|${scelto.cat}`];
    const nomeCol = scelto.cat === '*' ? 'tutte le categorie' : nomeCodice(scelto.cat, sx);
    const miei = schede.filter((a) => a && a.sx === sx && colonnaLimite(l, scelto.c, sx, a.y) === scelto.cat).map((a) => {
      const sb = miglioreNelPeriodo(a.r ?? [], scelto.c, l);
      return { a, sb, esito: sb ? rispettoAlLimite(sb.t, lim) : null };
    });
    let pos = 0;
    let ultimo = null;
    const righe = q.righe.map((r, i) => {
      if (r.valore !== ultimo) pos = i + 1;
      ultimo = r.valore;
      return `
        <li class="${seguitiSet.has(r.k) ? 'seguito' : ''}"><a href="#/atleta/${encodeURIComponent(r.k)}">
          <span class="pos"><b>${pos}</b></span>
          <span class="chi"><b>${esc(r.n)}</b><small>${esc([r.y, r.s].filter(Boolean).join(' · '))}</small></span>
          <span class="quanto"><b>${esc(tempo(r.valore))}</b><small>${esc([r.d ? giorno(r.d) : '', etichettaTipo(r.tp)].filter(Boolean).join(' · '))}</small></span>
        </a></li>`;
    }).join('');
    return `
      <section class="sezione qualificati" data-qualificati>
        <div class="sezione-testa"><h2 class="sezione-titolo">Chi l'ha preso</h2><span class="nota">${esc(nomeGara(scelto.c, { breve: true }))} · ${esc(nomeCol)} · ${esc(tempo(lim))}</span></div>
        <div class="segmenti" role="tablist" aria-label="Dove">
          <button class="segmento" role="tab" data-dove="lazio" aria-selected="${dove === 'lazio'}">Lazio</button>
          <button class="segmento" role="tab" data-dove="it" aria-selected="${dove === 'it'}">Italia</button>
        </div>
        ${miei.length ? `<ul class="limiti-atleta" style="margin-top:10px">${miei.map(({ a, sb, esito }) => `
          <li class="esito-${esito?.tipo ?? 'manca'}"><span><a href="#/atleta/${encodeURIComponent(a.k)}">${esc(a.n)}</a></span><b>${sb ? esc(tempo(sb.t)) : '–'}</b><small>${!sb ? (l.dal || l.al ? 'nessun tempo nel periodo' : 'nessun tempo in stagione') : esito.tipo === 'preso' ? 'preso ✓' : `manca ${esc(differenza(esito.diff).replace('+', ''))}`}</small></li>`).join('')}</ul>` : ''}
        ${q.stato === 'carico' ? '<p class="caricamento">Carico la graduatoria…</p>'
    : q.stato === 'preparo' ? `<p class="avviso-preparazione">Sto preparando la graduatoria ${dove === 'it' ? 'nazionale' : 'del Lazio'} di questa gara: di solito è pronta in un minuto o due, puoi restare qui.</p>`
      : q.stato === 'lenta' ? '<p class="nota">La graduatoria ci sta mettendo più del solito: riprova tra qualche minuto.</p>'
        : q.stato === 'errore' ? `<p class="errore">${esc(q.errore ?? 'Graduatoria non disponibile adesso.')}</p>`
          : q.stato === 'manca' ? '<p class="nota">La graduatoria di questa stagione non c\'è ancora: si carica di notte.</p>'
            : q.righe.length ? `<p class="nota" style="margin-top:10px">${q.righe.length} ${q.righe.length === 1 ? 'atleta' : 'atleti'} ${dove === 'it' ? 'in Italia' : 'nel Lazio'} con un tempo uguale o migliore ${esc(l.dal || l.al ? 'nel periodo per qualificarsi' : `nella stagione ${nomeStagione(l.st)}`)}, vasca da ${l.vasca} m${q.agg ? ` (graduatorie aggiornate ${esc(quando(q.agg))})` : ''}.</p>
              <ol class="classifica">${righe}</ol>`
              : `<p class="nota" style="margin-top:10px">Ancora nessuno ${dove === 'it' ? 'in Italia' : 'nel Lazio'} sotto questo tempo ${esc(l.dal || l.al ? 'nel periodo per qualificarsi' : `nella stagione ${nomeStagione(l.st)}`)}. Le graduatorie arrivano uno o due giorni dopo la gara.</p>`}
      </section>`;
  };

  const ridisegna = (aggiornamento = false) => {
    const cats = categorieDi(sx);
    const righeAtleti = schede.filter((a) => a && a.sx === sx).map((a) => {
      const cat = codici(a.y, a.sx, l.st);
      const voci = gare.map((c) => {
        const lim = limitePer(l, c, a.sx, cat);
        const sb = lim ? miglioreNelPeriodo(a.r ?? [], c, l) : null;
        return lim && sb ? { c, lim, sb, esito: rispettoAlLimite(sb.t, lim) } : null;
      }).filter(Boolean);
      return { a, cat, voci };
    }).filter((x) => x.voci.length);
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina">
        <h1 class="titolo-pagina" style="font-size:24px">${esc(l.nome)}</h1>
        ${testoPeriodoLimite(l) ? `<p class="periodo-limite">${esc(testoPeriodoLimite(l))}</p>` : ''}
        <p class="intro">${esc(`Vasca ${l.vasca} m · stagione ${nomeStagione(l.st)}`)}${l.etichetta ? ` · etichetta ${htmlEtichetta({ corta: l.etichetta, lunga: l.etichettaLunga, colore: l.colore })} sui tempi che li rispettano` : ''}</p>
        <div class="segmenti" role="tablist" aria-label="Sesso">
          ${['M', 'F'].filter((x) => categorieDi(x).length).map((x) => `<button class="segmento" role="tab" data-sx="${x}" aria-selected="${sx === x}">${x === 'M' ? 'Maschi' : 'Femmine'}</button>`).join('')}
        </div>
        ${righeAtleti.length ? `
          <section class="sezione">
            <div class="sezione-testa"><h2 class="sezione-titolo">I tuoi atleti</h2></div>
            <ul class="elenco">${righeAtleti.map(({ a, cat, voci }) => `
              <li class="scheda limite-atleta">
                <a href="#/atleta/${encodeURIComponent(a.k)}"><b>${esc(a.n)}</b><small>${esc([a.y, nomeCategoriaAtleta(cat, a.sx)].filter(Boolean).join(' · '))}</small></a>
                <ul class="limiti-atleta">${voci.map((v) => `
                  <li class="esito-${v.esito.tipo}"><span>${esc(nomeGara(v.c, { breve: true }))}</span><b>${esc(tempo(v.sb.t))}</b><small>${v.esito.tipo === 'preso' ? 'preso ✓' : `manca ${esc(differenza(v.esito.diff).replace('+', ''))}`}</small></li>`).join('')}
                </ul>
              </li>`).join('')}</ul>
          </section>` : ''}
        <section class="sezione">
          <div class="sezione-testa"><h2 class="sezione-titolo">Tutti i tempi</h2></div>
          <div class="tabella-scorre">
            <table class="tabella-limiti">
              <thead><tr><th>Gara</th>${cats.map((c) => `<th>${esc(nomeCodice(c, sx))}</th>`).join('')}</tr></thead>
              <tbody>${gare.filter((c) => cats.some((cat) => l.t[`${c}|${sx}|${cat}`])).map((c) => `
                <tr><th>${esc(nomeGara(c, { breve: true }))}</th>${cats.map((cat) => {
    const t = l.t[`${c}|${sx}|${cat}`];
    const attivo = scelto && scelto.c === c && scelto.cat === cat;
    return `<td>${t ? `<button type="button" class="tempo-limite" data-q="${esc(c)}|${esc(cat)}" aria-pressed="${attivo}">${esc(tempo(t))}</button>` : '–'}</td>`;
  }).join('')}</tr>`).join('')}
              </tbody>
            </table>
          </div>
          ${sezioneQualificati()}
        </section>
      </main>
      ${tabBar('')}`, (el) => {
      el.querySelectorAll('[data-sx]').forEach((b) => b.addEventListener('click', () => {
        sx = b.dataset.sx;
        scelto = null;
        q = { stato: 'nessuno', righe: [] };
        clearTimeout(attesa);
        ridisegna(true);
      }));
      el.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
        const [c, cat] = b.dataset.q.split('|');
        scelto = { c, cat };
        caricaQualificati().then(() => el.querySelector('[data-qualificati]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
      }));
      el.querySelectorAll('[data-dove]').forEach((b) => b.addEventListener('click', () => {
        dove = b.dataset.dove;
        caricaQualificati();
      }));
    }, { aggiornamento });
  };
  ridisegna(daFresco);
  seArrivaFresco(['limiti'], qui, () => vistaLimite(id, { aggiornamento: true }));
  if (seguiti.length) {
    schede = await Promise.all(seguiti.map((k) => leggiAtleta(k).catch(() => null)));
    if (qui()) ridisegna(true);
  }
}

/* ---------- quanto vale questo tempo? ---------- */

export async function vistaQuantoVale() {
  const qui = () => percorso() === 'quanto-vale';
  const st = stagioneCorrente();
  const scelta = {
    c: '100SL', v: 25, sx: 'M', t: '', y: '', ...(memoria('quanto-vale') ?? {}),
  };
  let limiti = [];
  leggiLimiti().then((x) => {
    limiti = x;
    if (qui()) calcola();
  }).catch(() => {});

  disegna(`
    ${barraTop()}
    <main class="pagina">
      <h1 class="titolo-pagina">Classifiche</h1>
      ${menuClassifiche('quanto-vale')}
      <p class="intro">Scrivi un tempo: ti diciamo quanti punti vale, dove sarebbe nelle graduatorie di quest'anno del Lazio e d'Italia e quali tempi limite prende.</p>
      <form class="modulo quanto-vale" novalidate>
        <div class="riga-campi">
          <label class="campo">Gara
            <select name="c">${GARE.map((c) => `<option value="${c}" ${c === scelta.c ? 'selected' : ''}>${esc(nomeGara(c))}</option>`).join('')}</select>
          </label>
          <label class="campo">Tempo
            <input name="t" inputmode="decimal" autocomplete="off" placeholder="es. 1'02"45 o 1.02.45" value="${esc(scelta.t)}">
          </label>
        </div>
        <div class="riga-campi">
          <div class="segmenti" role="tablist" aria-label="Vasca">
            ${[25, 50].map((v) => `<button type="button" class="segmento" data-v="${v}" aria-selected="${scelta.v === v}">${v} m</button>`).join('')}
          </div>
          <div class="segmenti" role="tablist" aria-label="Sesso">
            ${['M', 'F'].map((x) => `<button type="button" class="segmento" data-sx="${x}" aria-selected="${scelta.sx === x}">${x === 'M' ? 'Maschi' : 'Femmine'}</button>`).join('')}
          </div>
        </div>
        <label class="campo">Anno di nascita (facoltativo, per la categoria)
          <input name="y" inputmode="numeric" maxlength="4" placeholder="es. 2011" value="${esc(scelta.y)}">
        </label>
      </form>
      <div data-esito></div>
    </main>
    ${tabBar('classifiche')}`, (el) => {
    const modulo = el.querySelector('form');
    modulo.addEventListener('submit', (e) => e.preventDefault());
    modulo.addEventListener('input', () => {
      scelta.c = modulo.c.value;
      scelta.t = modulo.t.value;
      scelta.y = modulo.y.value;
      calcola();
    });
    el.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => {
      scelta.v = Number(b.dataset.v);
      el.querySelectorAll('[data-v]').forEach((x) => x.setAttribute('aria-selected', x === b));
      calcola();
    }));
    el.querySelectorAll('[data-sx]').forEach((b) => b.addEventListener('click', () => {
      scelta.sx = b.dataset.sx;
      el.querySelectorAll('[data-sx]').forEach((x) => x.setAttribute('aria-selected', x === b));
      calcola();
    }));
    calcola();
  });

  let giro = 0;
  async function calcola() {
    memoria('quanto-vale', scelta);
    const box = document.querySelector('[data-esito]');
    if (!box) return;
    const ms = leggiTempo(scelta.t);
    if (!ms) {
      box.innerHTML = scelta.t ? '<p class="nota">Scrivi il tempo come 58"45, 1\'02"45 o 1.02.45.</p>' : '';
      return;
    }
    const mio = ++giro;
    const pt = punti(ms, scelta.c, scelta.sx, scelta.v, new Date().toISOString().slice(0, 10));
    const anno = Number(scelta.y) || null;
    const tutti = anno ? codici(anno, scelta.sx, st) : [];
    const cat = tutti.length ? tutti[tutti.length - 1] : null;
    let italia = null;
    const mostra = (classifica) => {
      const righe = classifica ? righeClassifica(classifica) : [];
      const righeIt = italia ? righeClassifica(italia) : [];
      const davantiIt = righeIt.filter((r) => r.valore < ms).length;
      const fuoriIt = italia?.parziale && davantiIt >= righeIt.length;
      const davanti = righe.filter((r) => r.valore < ms).length;
      const inCat = cat ? righe.filter((r) => codici(r.y, scelta.sx, st).includes(cat)) : [];
      const davantiCat = inCat.filter((r) => r.valore < ms).length;
      const valide = limiti.filter((l) => String(l.st) === st && Number(l.vasca) === scelta.v);
      const esitiLimiti = valide.map((l) => {
        const lim = limitePer(l, scelta.c, scelta.sx, tutti);
        return lim ? { l, lim, esito: rispettoAlLimite(ms, lim) } : null;
      }).filter(Boolean);
      box.innerHTML = `
        <div class="cifre" style="margin-top:14px">
          <div class="cifra"><b>${pt ?? '–'}</b><small class="titolo-con-info">Punti World Aquatics${tastoInfo('punti', 'Come funzionano i punti World Aquatics')}</small></div>
          <div class="cifra"><b>${classifica ? `${davanti + 1}°` : '–'}</b><small>${classifica ? `su ${righe.length + 1} nel Lazio` : 'Graduatoria in arrivo'}</small></div>
          ${cat ? `<div class="cifra"><b>${classifica ? `${davantiCat + 1}°` : '–'}</b><small>${esc(nomeCodice(cat, scelta.sx))} Lazio</small></div>` : ''}
          <div class="cifra"><b>${italia ? (fuoriIt ? `>${righeIt.length}°` : `${davantiIt + 1}°`) : '…'}</b><small>${italia ? 'in Italia' : 'Italia in preparazione'}</small></div>
        </div>
        <p class="nota" style="margin-top:8px">Graduatoria del Lazio ${esc(nomeStagione(st))}, vasca da ${scelta.v} m${classifica && righe[0] ? ` · il primo ha ${esc(tempo(righe[0].valore))}` : ''}.</p>
        ${esitiLimiti.length ? `
          <section class="sezione">
            <div class="sezione-testa"><h2 class="sezione-titolo">Tempi limite</h2></div>
            <ul class="elenco limiti-atleta">${esitiLimiti.map(({ l, lim, esito }) => `
              <li class="esito-${esito.tipo}"><span>${esc(l.nome)}</span><b>${esc(tempo(lim))}</b><small>${esito.tipo === 'preso' ? 'preso ✓' : `manca ${esc(differenza(esito.diff).replace('+', ''))}`}</small></li>`).join('')}
            </ul>
          </section>` : ''}`;
    };
    mostra(null);
    let lazio = null;
    try {
      lazio = await leggiClassifica(`${st}-${scelta.v}-${scelta.c}-${scelta.sx}`);
      if (mio === giro && qui()) mostra(lazio);
    } catch { /* resta senza graduatoria */ }
    // La classifica nazionale: se non c'è ancora (o è vecchia) la si chiede, e si vede al prossimo calcolo.
    const r = {
      st, v: scelta.v, c: scelta.c, sx: scelta.sx, reg: 'it', cat: 'tutte',
    };
    try {
      italia = await leggiClassifica(`${st}-${scelta.v}-${scelta.c}-${scelta.sx}-it-tutte`);
      const agg = italia?.agg?.toDate ? italia.agg.toDate() : italia?.agg ? new Date(italia.agg) : null;
      if (!italia || !agg || Date.now() - agg.getTime() > ORE_VALIDITA * 3_600_000) api.chiediClassifica(r).catch(() => {});
      if (italia?.errore) italia = null;
      if (mio === giro && qui()) mostra(lazio);
    } catch { /* niente Italia per ora */ }
  }
}

/** "1'02"45", "1:02.45", "1.02.45", "62.45", "58"45" -> millisecondi. */
export function leggiTempo(testo = '') {
  const t = String(testo).trim().replace(/\s+/g, '').replace(/[’′]/g, "'").replace(/[″“”]/g, '"');
  let m = t.match(/^(\d{1,2})['.:,](\d{2})["'.:,](\d{1,2})$/);
  if (m) return ((Number(m[1]) * 60 + Number(m[2])) * 1000) + Number(m[3].padEnd(2, '0')) * 10;
  m = t.match(/^(\d{1,3})["'.,](\d{1,2})$/);
  if (m) return Number(m[1]) * 1000 + Number(m[2].padEnd(2, '0')) * 10;
  return null;
}
