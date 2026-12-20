// Sezione Atleti: ricerca, scheda atleta (personali, grafico, storico) e "Segui".
import {
  stato, api, esc, barraTop, tabBar, disegna, caricamento, paginaErrore, ICONE, conCache, giaInCache,
  percorso, memoria, avviso, conAttesa, eNascosto, fuoriRicerca,
  linkDiCloro, parametriHash,
} from './nucleo.js';
import {
  tempo, nomeGara, ordineGara, giorno, iniziali, differenza, codici, stagioneCorrente, stagioneDi, nomeStagione,
  etichettaTipo, fraseTipo, testoPeriodoLimite, oggi,
} from './formato.js';
import {
  leggiLimiti, limitiSeguiti, limitePer, migliore, miglioreNelPeriodo, rispettoAlLimite, leggiTempo, nomeCategoriaAtleta, REGIONI,
} from './viste-classifiche.js';
import { coriandoli } from './coriandoli.js';
import { leggiAtletaItalia as datiItalia, testoRicerca, leggiRigaRicerca } from './dati-italia.js';
import { punti } from './punti.js';
import { schedaRisultato } from './viste-gare.js';
import { riempiPosizioni } from './posizioni.js';
import { riempiAnnata } from './annata.js';
import { tastoInfo } from './spiegazioni.js';
import { riferimentiIndice, indiceAtleta, esordienteIndice } from './indice-uso.js';
import { preparaEtichette, etichetteLimiti, htmlEtichette } from './etichette-limiti.js';

export const MAX_SEGUITI = 10;

const normalizza = (t = '') => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Risultati senza doppioni (se un tempo è stato corretto vale l'ultima versione) e senza i passaggi
 * (i 100 dentro un 200…: da regolamento non valgono come tempo).
 */
export function risultatiPuliti(r = []) {
  const perId = new Map();
  for (const v of r) if (v.tp !== 'p') perId.set(v.i ?? `${v.g}|${v.c}|${v.d}|${v.t}`, v);
  // Lo stesso tempo arrivato da più fonti (gara letta in diretta e graduatorie): si tiene il più completo.
  const ricchezza = (v) => (v.sp ? 4 : 0) + (v.ci ? 2 : 0) + (v.f ? 0 : 1);
  const perTempo = new Map();
  // Se una delle copie sa che il tempo è un passaggio o una prima frazione, lo sa anche quella che resta.
  const tipo = (x) => (x?.tp ? { tp: x.tp, ...(x.og ? { og: x.og } : {}) } : {});
  for (const v of perId.values()) {
    const chiave = v.t ? `${v.d}|${v.c}|${v.v}|${v.t}` : `${v.i}`;
    const prima = perTempo.get(chiave);
    if (!prima || ricchezza(v) > ricchezza(prima)) {
      perTempo.set(chiave, !v.tp && prima?.tp ? { ...v, ...tipo(prima), g: v.g ?? prima.g } : v);
    } else if (v.tp && !prima.tp) {
      perTempo.set(chiave, { ...prima, ...tipo(v), g: prima.g ?? v.g });
    }
  }
  return [...perTempo.values()].sort((a, b) => (b.d ?? '').localeCompare(a.d ?? ''));
}

/** I migliori di ogni stagione da tutta Italia (una sola lettura). */
async function leggiDaItalia(k) {
  const doc = await conCache(`italia:${k}`, (fresco) => api.leggiAtletaItalia(k, fresco), { durata: 600_000 });
  const a = datiItalia(doc);
  if (!a) return null;
  a.r = a.r.map((v) => {
    const pt = punti(v.t, v.c, a.sx, v.v, v.d);
    return pt ? { ...v, pt } : v;
  });
  return a;
}

/** Storico gara per gara (solo per gli atleti seguiti da qualcuno): { agg, nessuno, r }. */
async function leggiStoricoAtleta(k) {
  const doc = await conCache(`storico:${k}`, (fresco) => api.leggiStorico(k, fresco), { durata: 300_000 });
  if (!doc) return null;
  const r = Object.entries(doc.g ?? {}).flatMap(([c, testo]) => String(testo).split('~').filter(Boolean).map((riga) => {
    const [v, t, d, l] = riga.split('|');
    return {
      i: `h-${c}-${v}-${d}-${t}`, c, v: Number(v), t: Number(t), d, gn: l || 'Gara', l, f: 2,
    };
  }));
  return { agg: doc.agg, nessuno: !!doc.nessuno, r };
}

/** Scheda di un atleta: la sua scheda (gare lette e graduatorie del Lazio) più i migliori di ogni stagione di tutta Italia. */
export async function leggiAtleta(k, { fresco = false, italia = true } = {}) {
  if (fresco) stato.cache.delete(`atleta:${k}`);
  // (i passaggi della scheda si tolgono, ma si ricordano per pulire lo storico)
  const pulisci = (a) => (a ? {
    ...a, k, r: risultatiPuliti(a.r), passaggi: (a.r ?? []).filter((v) => v.tp === 'p').map((v) => `${v.c}|${v.v}|${v.t}|${v.d}`),
  } : null);
  const base = conCache(`atleta:${k}`, async (fresco) => pulisci(await api.leggiAtleta(k, (nuovo) => fresco(pulisci(nuovo)))), { durata: 60_000 });
  if (!italia) return base;
  const [scheda, daItalia, storico] = await Promise.all([base, leggiDaItalia(k).catch(() => null), leggiStoricoAtleta(k).catch(() => null)]);
  const conPunti = (sx, r) => r.map((v) => {
    const pt = v.pt ?? punti(v.t, v.c, sx, v.v, v.d);
    return pt ? { ...v, pt } : v;
  });
  const insieme = scheda ?? (daItalia ? pulisci(daItalia) : null);
  if (!insieme) return null;
  const sx = insieme.sx ?? daItalia?.sx;
  // Lo storico della federazione non dice quali tempi sono passaggi: si tolgono quelli che conosciamo.
  const passaggi = new Set([...(daItalia?.px ?? []), ...(scheda?.passaggi ?? [])]);
  const valido = (v) => !passaggi.has(`${v.c}|${v.v}|${v.t}|${v.d}`);
  return {
    ...insieme,
    reg: insieme.reg ?? daItalia?.reg,
    storico: storico ? { agg: storico.agg, nessuno: storico.nessuno, n: storico.r.length } : null,
    // Punti su tutti i tempi (anche quelli delle gare lette), così l'Indice Cloro è uguale ovunque.
    r: conPunti(sx, risultatiPuliti([...insieme.r, ...(scheda && daItalia ? daItalia.r : []), ...(storico?.r ?? []).filter(valido)])),
  };
}

/**
 * Dati brevi degli atleti seguiti, per "Per te": ultima gara e Indice Cloro (quello della stagione scorsa
 * finché in questa non ci sono 3 gare diverse).
 */
export async function leggiSeguiti(chiavi) {
  const [schede, rif] = await Promise.all([
    Promise.all(chiavi.map((k) => (eNascosto(k) ? null : leggiAtleta(k).catch(() => null)))),
    riferimentiIndice().catch(() => null),
  ]);
  return chiavi.map((k, i) => {
    // Scheda tolta su richiesta: il nome si tiene dalla copia sul telefono.
    if (eNascosto(k)) {
      const prima = (stato.seguitiDati ?? []).find((x) => x.k === k);
      return { k, n: prima?.n ?? k.replace(/-\d{4}$/, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) };
    }
    const a = schede[i];
    if (!a) return { k, n: k.replace(/-\d{4}$/, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) };
    const ic = indiceAtleta(a.r ?? [], a, rif, { perTe: true });
    return {
      k, n: a.n, s: a.s, ultimo: a.r?.find((v) => v.t) ?? null, ic: ic ? { valore: ic.valore, st: ic.st } : null,
    };
  });
}

export const eSeguito = (k) => (stato.profilo?.seguiti ?? []).includes(k);

/** Segui / smetti di seguire. Aggiorna il bottone passato. */
export async function seguiAtleta(k, nome, bottone) {
  const seguiti = stato.profilo?.seguiti ?? [];
  const gia = seguiti.includes(k);
  if (!gia && seguiti.length >= MAX_SEGUITI) {
    avviso(`Puoi seguire al massimo ${MAX_SEGUITI} atleti: togline uno dalla sua scheda.`, 'errore');
    return;
  }
  try {
    await conAttesa(bottone, () => (gia ? api.smettiDiSeguire(stato.utente.uid, k) : api.segui(stato.utente.uid, k)));
    // Chi segue un atleta ne vuole tutte le gare: si chiede lo storico (arriva in pochi minuti).
    if (!gia) api.chiediStorico?.(k).catch(() => {});
    stato.profilo.seguiti = gia ? seguiti.filter((x) => x !== k) : [...seguiti, k];
    stato.seguitiDati = null;
    stato.aggiornatoIl = 0;
    if (bottone) {
      bottone.textContent = gia ? 'Segui' : 'Seguito ✓';
      bottone.classList.toggle('bottone-secondario', !gia);
      bottone.setAttribute('aria-pressed', String(!gia));
    }
    if (gia) {
      avviso(`Non segui più ${nome}.`);
    } else {
      avviso(memoria('token')
        ? `Segui ${nome}: quando esce un suo tempo ti arriva una notifica.`
        : `Segui ${nome}. Attiva le notifiche per sapere subito i suoi tempi.`);
    }
  } catch (err) {
    avviso(err.message, 'errore');
  }
}

/* ---------- ricerca ---------- */

const ORE_INDICE = 12;

/** Le due lettere che dicono quale pezzo dell'indice leggere (come le calcola il controllore). */
const prefisso = (parola) => normalizza(parola).replace(/[^a-z]/g, '').slice(0, 2);
const testoCerca = (t) => normalizza(t).replace(/['’`-]/g, ' ');

async function leggiPezzo(p) {
  const chiave = `ricerca-${p}`;
  const salvato = memoria(chiave);
  if (salvato && Date.now() - salvato.quando < ORE_INDICE * 3_600_000) return salvato.voci;
  const elenco = await conCache(`ricerca:${p}`, () => api.leggiRicerca(p), { durata: 600_000 });
  // Una voce per atleta (vale l'ultima: ad esempio se ha cambiato società).
  const perChiave = new Map();
  for (const riga of elenco ?? []) {
    const [k, n, y, sq] = riga.split('|');
    perChiave.set(k, { k, n, y, s: sq, cerca: `${testoCerca(n)} ${testoCerca(n).replace(/\s+/g, '')} ${testoCerca(sq ?? '')}` });
  }
  const voci = [...perChiave.values()];
  try {
    memoria(chiave, { quando: Date.now(), voci });
  } catch { /* poco spazio: si rilegge la prossima volta */ }
  return voci;
}

/** Tutta Italia: le voci il cui nome (in qualsiasi ordine delle parole) inizia con quello scritto. */
async function cercaInItalia(testo) {
  const q = testoRicerca(testo);
  const leggi = (x, quanti) => conCache(`italia-cerca:${x}:${quanti}`, () => api.cercaItalia(x, quanti), { durata: 600_000 });
  // L'indice si legge solo per inizio del nome (almeno 3 lettere, al massimo 100 voci): non si può scorrere.
  if (q.length < 3) return [];
  let righe = await leggi(q, 80);
  const parola = [...q.split(' ')].sort((x, y) => y.length - x.length)[0];
  if (!righe.length && q.includes(' ') && parola.length >= 3) {
    // Parole in un ordine diverso dal nome: si cerca la più lunga e si filtra qui.
    righe = await leggi(parola, 100);
  }
  return righe.map((riga) => {
    const v = leggiRigaRicerca(riga);
    return { ...v, cerca: `${testoCerca(v.n)} ${testoCerca(v.n).replace(/\s+/g, '')} ${testoCerca(v.s ?? '')}` };
  });
}

/** Atleti: con tre lettere o più in tutta Italia (più gli atleti del Lazio delle gare lette), con due nel Lazio. */
export async function cerca(testo) {
  const parole = testoCerca(testo).split(/\s+/).filter((p) => p.length >= 2);
  if (!parole.length) return [];
  const guida = [...parole].sort((x, y) => y.length - x.length)[0];
  const lettere = normalizza(guida).replace(/[^a-z]/g, '');
  const [italia, lazio] = await Promise.all([
    lettere.length >= 3 ? cercaInItalia(testo).catch(() => []) : [],
    leggiPezzo(prefisso(guida)).catch((e) => (lettere.length >= 3 ? [] : Promise.reject(e))),
  ]);
  const perChiave = new Map(lazio.map((v) => [v.k, v]));
  for (const v of italia) perChiave.set(v.k, v);
  const voci = [...perChiave.values()];
  const trovati = voci.filter((v) => !fuoriRicerca(v.k) && parole.every((p) => v.cerca.includes(p)));
  const primo = parole[0];
  const iniziaCon = (v) => testoCerca(v.n).split(' ').some((x) => x.startsWith(primo));
  return trovati
    .sort((a, b) => Number(!iniziaCon(a)) - Number(!iniziaCon(b)) || a.n.localeCompare(b.n, 'it'))
    .slice(0, 40);
}

/** Squadre con il nome che contiene tutte le parole scritte. */
export async function cercaSquadre(testo) {
  const parole = testoCerca(testo).split(/\s+/).filter((p) => p.length >= 2);
  if (!parole.length) return [];
  const elenco = await conCache('squadre', (fresco) => api.leggiSquadre(fresco), { durata: 600_000 });
  return Object.entries(elenco ?? {})
    .map(([id, riga]) => {
      const [n, attivi, totale, ultima, reg] = riga.split('|');
      return {
        id, n, attivi: Number(attivi), totale: Number(totale), ultima, reg,
      };
    })
    .filter((x) => parole.every((p) => testoCerca(x.n).includes(p)))
    .sort((a, b) => b.attivi - a.attivi)
    .slice(0, 8);
}

const voceSquadra = (x) => `<li><a href="#/squadra/${encodeURIComponent(x.id)}"><b>${esc(x.n)}</b><small>Squadra · ${x.attivi} ${x.attivi === 1 ? 'atleta' : 'atleti'} nell'ultima stagione${x.reg && x.reg !== '12' && REGIONI[x.reg] ? ` · ${esc(REGIONI[x.reg])}` : ''}</small></a></li>`;

export async function vistaAtleti() {
  const seguiti = stato.profilo?.seguiti ?? [];
  const testoPrima = stato.ricerca ?? '';
  disegna(`
    ${barraTop()}
    <main class="pagina">
      <h1 class="titolo-pagina">Cerca</h1>
      <p class="intro" style="margin-top:-4px">Atleti e squadre di tutta Italia.</p>
      <label class="cerca">
        <span class="nascosto">Cerca un atleta o una squadra</span>
        ${ICONE.cerca}
        <input type="search" placeholder="Nome di un atleta o di una squadra" autocomplete="off" enterkeyhint="search" value="${esc(testoPrima)}">
      </label>
      <div data-risultati></div>
      ${seguiti.length ? `
        <section class="sezione" data-seguiti>
          <div class="sezione-testa"><h2 class="sezione-titolo">Che segui</h2><span class="nota">${seguiti.length}/${MAX_SEGUITI}</span></div>
          <ul class="elenco risultati-ricerca" data-elenco-seguiti><li class="caricamento">Carico…</li></ul>
        </section>` : ''}
      <a class="richiamo richiamo-secondario" href="#/squadre" style="margin-top:18px">
        ${ICONE.squadra ?? ICONE.atleti ?? ''}
        <span><strong>Tutte le squadre</strong><small>Sfoglia le società per regione: componenti, migliori tempi, staffette.</small></span>
      </a>
      <p class="nota" style="margin-top:18px">Ci sono gli atleti di tutta Italia con il migliore tempo di ogni stagione, più quelli delle gare che leggiamo. Le stagioni più vecchie stanno arrivando.</p>
    </main>
    ${tabBar('atleti')}`, (el) => {
    const input = el.querySelector('input');
    const box = el.querySelector('[data-risultati]');
    let attesa;
    let giro = 0;
    const esegui = async () => {
      const testo = input.value.trim();
      // (un link di Cloro incollato, per esempio su iPhone dove i link si aprono in Safari: si va lì)
      const link = linkDiCloro(testo);
      if (link) {
        input.value = '';
        stato.ricerca = '';
        location.hash = link;
        return;
      }
      stato.ricerca = testo;
      const mio = ++giro;
      if (testo.length < 2) {
        box.innerHTML = '';
        return;
      }
      box.innerHTML = '<p class="caricamento">Cerco…</p>';
      try {
        const [trovati, squadre] = await Promise.all([cerca(testo), cercaSquadre(testo).catch(() => [])]);
        if (mio !== giro) return;
        box.innerHTML = trovati.length || squadre.length
          ? `${squadre.length ? `<h2 class="titolo-risultati">Squadre</h2><ul class="elenco risultati-ricerca">${squadre.map(voceSquadra).join('')}</ul>` : ''}
            ${trovati.length ? `<h2 class="titolo-risultati">Atleti</h2><ul class="elenco risultati-ricerca">${trovati.map((v) => `
              <li><a href="#/atleta/${encodeURIComponent(v.k)}"><b>${esc(v.n)}</b><small>${esc([v.y, v.s, v.reg && v.reg !== '12' ? REGIONI[v.reg] : ''].filter(Boolean).join(' · '))}</small></a></li>`).join('')}</ul>` : ''}`
          : '<div class="vuoto"><strong>Nessuno trovato</strong>Prova con il cognome (o il nome della squadra). Stiamo caricando tutta Italia: se manca qualcuno, arriva a breve.</div>';
      } catch (err) {
        if (mio === giro) box.innerHTML = `<p class="errore">${esc(err.message)}</p>`;
      }
    };
    input.addEventListener('input', () => {
      clearTimeout(attesa);
      attesa = setTimeout(esegui, 120);
    });
    if (testoPrima) esegui();
    else if (!seguiti.length) input.focus();

    const elencoSeguiti = el.querySelector('[data-elenco-seguiti]');
    if (elencoSeguiti) {
      leggiSeguiti(seguiti).then((schede) => {
        if (percorso() !== 'atleti') return;
        elencoSeguiti.innerHTML = schede.map((a) => `
          <li><a href="#/atleta/${encodeURIComponent(a.k)}"><b>${esc(a.n)}</b><small>${esc([a.ic ? `Indice Cloro ${a.ic.valore}${a.ic.st !== stagioneCorrente() ? ' · stagione scorsa' : ''}` : '', a.ultimo ? `ultima gara ${nomeGara(a.ultimo.c, { breve: true })} ${tempo(a.ultimo.t)}` : (a.s ?? '')].filter(Boolean).join(' · '))}</small></a></li>`).join('');
      }).catch(() => { elencoSeguiti.innerHTML = ''; });
    }
  });
}

/* ---------- scheda atleta ---------- */

/** Migliori tempi per vasca e gara. */
function personali(risultati) {
  const migliori = new Map();
  for (const v of risultati) {
    if (!v.t || !v.c || v.c.includes('x')) continue;
    const chiave = `${v.v}|${v.c}`;
    const m = migliori.get(chiave);
    if (!m || v.t < m.t) migliori.set(chiave, v);
  }
  return migliori;
}

/* ---------- andamento dei tempi: un'onda, con il dito sopra si legge ogni tempo ---------- */

/** Curva morbida che passa per tutti i punti senza "rimbalzi" (cubica monotona, Fritsch-Carlson). */
function percorsoMorbido(pts) {
  const n = pts.length;
  if (n < 2) return '';
  const f = (x) => x.toFixed(1);
  if (n === 2) return `M${f(pts[0].x)},${f(pts[0].y)} L${f(pts[1].x)},${f(pts[1].y)}`;
  const dx = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1].x - pts[i].x);
    m.push((pts[i + 1].y - pts[i].y) / dx[i]);
  }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
    } else {
      const a = t[i] / m[i];
      const b = t[i + 1] / m[i];
      const q = a * a + b * b;
      if (q > 9) {
        const tau = 3 / Math.sqrt(q);
        t[i] = tau * a * m[i];
        t[i + 1] = tau * b * m[i];
      }
    }
  }
  let d = `M${f(pts[0].x)},${f(pts[0].y)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${f(pts[i].x + h)},${f(pts[i].y + t[i] * h)} ${f(pts[i + 1].x - h)},${f(pts[i + 1].y - t[i + 1] * h)} ${f(pts[i + 1].x)},${f(pts[i + 1].y)}`;
  }
  return d;
}

/**
 * L'andamento di una gara: un'onda dal primo tempo all'ultimo (più in alto = più veloce). Di base è segnato il
 * personale; scorrendo con il dito (o con il mouse, o con le frecce) si legge ogni tempo: data, gara, distanza
 * dal personale. I punti sono in ordine e alla stessa distanza tra loro, così anche 50 gare si leggono.
 */
function graficoOnda(punti) {
  if (punti.length < 2) {
    return '<p class="nota" style="padding:8px 4px">Serve almeno un altro tempo in questa gara per disegnare l\'onda.</p>';
  }
  const L = 340;
  const A = 160;
  const m = { s: 46, d: 12, a: 16, b: 22 };
  const tempi = punti.map((p) => p.t);
  const min = Math.min(...tempi);
  const max = Math.max(...tempi);
  const margine = Math.max((max - min) * 0.14, 150);
  const y0 = min - margine;
  const y1 = max + margine;
  const X = (i) => m.s + (i / (punti.length - 1)) * (L - m.s - m.d);
  const Y = (t) => m.a + ((t - y0) / (y1 - y0)) * (A - m.a - m.b);
  const pts = punti.map((p, i) => ({ x: X(i), y: Y(p.t) }));
  const linea = percorsoMorbido(pts);
  const fondo = `${linea} L${pts[pts.length - 1].x.toFixed(1)},${A - m.b} L${pts[0].x.toFixed(1)},${A - m.b} Z`;
  const iPb = tempi.indexOf(min);
  // Cambi di stagione: una riga leggera con la stagione.
  const stagioni = punti.map((p, i) => (i && stagioneDi(p.d) !== stagioneDi(punti[i - 1].d) ? i : -1)).filter((i) => i > 0);
  return `
    <div class="onda" data-onda tabindex="0" role="group" aria-label="Andamento dei tempi: ${punti.length} tempi dal ${esc(giorno(punti[0].d))} al ${esc(giorno(punti[punti.length - 1].d))}, personale ${esc(tempo(min))}. Usa le frecce per scorrere.">
      <div class="onda-info" data-onda-info aria-live="polite"></div>
      <svg viewBox="0 0 ${L} ${A}" aria-hidden="true">
        <defs>
          <linearGradient id="onda-sfumata" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stop-color="currentColor" stop-opacity="0.32"/>
            <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <line class="asse" x1="${m.s}" x2="${L - m.d}" y1="${Y(min).toFixed(1)}" y2="${Y(min).toFixed(1)}" stroke-dasharray="3 4"/>
        <text class="etichetta" x="${m.s - 6}" y="${(Y(min) + 4).toFixed(1)}" text-anchor="end">${esc(tempo(min))}</text>
        <text class="etichetta" x="${m.s - 6}" y="${(Y(max) + 4).toFixed(1)}" text-anchor="end">${esc(tempo(max))}</text>
        ${stagioni.map((i) => `<line class="stagione" x1="${((X(i - 1) + X(i)) / 2).toFixed(1)}" x2="${((X(i - 1) + X(i)) / 2).toFixed(1)}" y1="${m.a - 6}" y2="${A - m.b}"/><text class="etichetta etichetta-stagione" x="${((X(i - 1) + X(i)) / 2 + 3).toFixed(1)}" y="${m.a - 6}">${esc(nomeStagione(stagioneDi(punti[i].d)).slice(2))}</text>`).join('')}
        <path class="onda-fondo" d="${fondo}"/>
        <path class="onda-linea" d="${linea}"/>
        <circle class="onda-pb" cx="${pts[iPb].x.toFixed(1)}" cy="${pts[iPb].y.toFixed(1)}" r="5"/>
        <line class="onda-guida" data-onda-guida x1="0" x2="0" y1="${m.a - 4}" y2="${A - m.b}"/>
        <circle class="onda-punto" data-onda-punto r="6"/>
        <text class="etichetta" x="${m.s}" y="${A - 5}">${esc(giorno(punti[0].d))}</text>
        <text class="etichetta" x="${L - m.d}" y="${A - 5}" text-anchor="end">${esc(giorno(punti[punti.length - 1].d))}</text>
      </svg>
    </div>`;
}

/**
 * Il dito (o il mouse, o le frecce) sull'onda: si legge il tempo di quel punto, e il punto resta lì anche
 * lasciando il dito (di base è il personale). `scelto` è il punto da cui partire, `quandoCambia` lo ricorda.
 */
function collegaOnda(el, punti, { scelto = null, quandoCambia = null } = {}) {
  const box = el.querySelector('[data-onda]');
  if (!box) return;
  const svg = box.querySelector('svg');
  const info = box.querySelector('[data-onda-info]');
  const guida = box.querySelector('[data-onda-guida]');
  const punto = box.querySelector('[data-onda-punto]');
  const L = 340;
  const ms = 46;
  const md = 12;
  const tempi = punti.map((p) => p.t);
  const min = Math.min(...tempi);
  const iPb = tempi.indexOf(min);
  const xDi = (i) => ms + (i / (punti.length - 1)) * (L - ms - md);
  // (le y si leggono dalla curva disegnata: stesso calcolo del grafico)
  const yDi = (() => {
    const A = 160;
    const a = 16;
    const b = 22;
    const max = Math.max(...tempi);
    const margine = Math.max((max - min) * 0.14, 150);
    return (t) => a + ((t - (min - margine)) / ((max + margine) - (min - margine))) * (A - a - b);
  })();
  let attuale = iPb;
  const mostra = (i) => {
    attuale = i;
    quandoCambia?.(i);
    const p = punti[i];
    const x = xDi(i);
    guida.setAttribute('x1', x.toFixed(1));
    guida.setAttribute('x2', x.toFixed(1));
    punto.setAttribute('cx', x.toFixed(1));
    punto.setAttribute('cy', yDi(p.t).toFixed(1));
    const d = p.t - min;
    info.innerHTML = `<b>${esc(tempo(p.t))}</b>${i === iPb ? '<span class="badge badge-pb">PB</span>' : `<em class="calo">${esc(differenza(d))}</em>`}<small>${esc([giorno(p.d), p.gn].filter(Boolean).join(' · '))}</small>`;
    // Il riquadro segue il punto, senza uscire dal grafico.
    const largo = box.clientWidth;
    const pos = (x / L) * largo;
    info.style.left = `${Math.max(0, Math.min(largo - info.offsetWidth, pos - info.offsetWidth / 2))}px`;
    box.classList.toggle('sul-pb', i === iPb);
  };
  const vicino = (clientX) => {
    const r = svg.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * L;
    const i = Math.round(((x - ms) / (L - ms - md)) * (punti.length - 1));
    return Math.max(0, Math.min(punti.length - 1, i));
  };
  // Con il dito: il punto segue il dito mentre è appoggiato. Con il mouse: segue il mouse. Lasciando, resta lì.
  let premuto = false;
  svg.addEventListener('pointerdown', (e) => {
    premuto = true;
    mostra(vicino(e.clientX));
  });
  svg.addEventListener('pointermove', (e) => {
    if (premuto || e.pointerType === 'mouse') mostra(vicino(e.clientX));
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => svg.addEventListener(t, () => { premuto = false; }));
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      mostra(Math.max(0, Math.min(punti.length - 1, attuale + (e.key === 'ArrowLeft' ? -1 : 1))));
    }
  });
  mostra(scelto !== null && scelto >= 0 && scelto < punti.length ? scelto : iPb);
}

/* ---------- pezzi in comune tra scheda, pagina del personale e pagina di un tempo ---------- */

/** Un tempo dell'atleta ha un indirizzo suo (per la pagina della prestazione). */
const idPrestazione = (x) => x.i ?? `${x.d}|${x.c}|${x.v}|${x.t ?? x.x ?? ''}`;
const indirizzoPersonale = (k, c, v) => `#/atleta/${encodeURIComponent(k)}/gara/${encodeURIComponent(c)}?v=${v}`;
const indirizzoPrestazione = (k, x) => `#/atleta/${encodeURIComponent(k)}/tempo?i=${encodeURIComponent(idPrestazione(x))}`;

/** Il migliore di una lista di tempi (a parità, quello con i passaggi). */
const miglioreDi = (voci) => voci.filter((x) => x.t).reduce((m, x) => (!m || x.t < m.t || (x.t === m.t && x.sp?.length && !m.sp?.length) ? x : m), null);

/** Carica l'atleta per le pagine di dettaglio (personale, prestazione), con gli stessi messaggi della scheda. */
async function caricaAtleta(k, qui) {
  if (!giaInCache(`atleta:${k}`)) caricamento('Apro la scheda…');
  let a;
  try {
    [a] = await Promise.all([leggiAtleta(k), preparaEtichette()]);
  } catch (err) {
    if (qui()) paginaErrore(err, { tab: 'atleti' });
    return null;
  }
  if (!qui()) return null;
  if (eNascosto(k)) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">Scheda non disponibile</h1><p class="intro">Questa scheda è stata tolta su richiesta.</p></main>${tabBar('atleti')}`);
    return null;
  }
  if (!a) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">Scheda in arrivo</h1><p class="intro">Non abbiamo ancora i tempi di questo atleta. Intanto torna alla <a href="#/atleti">ricerca</a>.</p></main>${tabBar('atleti')}`);
    return null;
  }
  return a;
}

/** Scheda di una prestazione (la stessa delle gare: parziali, punti, posizioni, indice annata) e come riempirla. */
function strumentiScheda(a, k) {
  const limitiDi = (x) => etichetteLimiti({
    t: x.t, c: x.c, v: x.v, sx: a.sx, y: a.y, d: x.d, tp: x.tp, k,
  });
  const dettaglio = (x, { pb = false } = {}) => schedaRisultato({
    r: {
      t: x.t, sp: x.sp, b: pb ? 'PB' : x.b, dp: pb ? null : x.dp, pt: x.pt, x: x.x, n: a.n, pp: pb ? null : x.pp,
    },
    codice: x.c,
    nomeBatt: [x.cat, `vasca ${x.v} m`].filter(Boolean).join(' · '),
    rif: [`atleta ${k}`, nomeGara(x.c, { breve: true }), `vasca ${x.v}`, x.d, x.t ? tempo(x.t) : x.x, x.g ? `gara ${x.g}` : x.gn].filter(Boolean).join(' · '),
    nota: x.tp ? `<p class="nota-tipo">${esc(fraseTipo(x.tp, x.og))}</p>` : '',
    etichette: limitiDi(x),
    extra: `<p class="nota" style="margin:8px 0 0">${esc([giorno(x.d), x.gn, x.f === 1 ? 'migliore della stagione dalle graduatorie' : ''].filter(Boolean).join(' · '))}</p>
      ${x.ci ? `<a class="bottone bottone-secondario bottone-piccolo" style="margin-top:10px" href="#/gara/${encodeURIComponent(x.g)}?c=${encodeURIComponent(x.ci)}&e=${encodeURIComponent(x.c)}&a=${encodeURIComponent(k)}">Apri la gara</a>`
    : /^n\d+$/.test(x.g ?? '') ? '<span data-apri-gara></span>' : ''}`,
  });
  const riempiDettaglio = (box, x) => {
    const dati = {
      t: x.t, c: x.c, v: x.v, sx: a.sx, st: stagioneDi(x.d), y: a.y,
    };
    riempiPosizioni(box, { ...dati, k });
    riempiAnnata(box, dati);
    // Gara da cui è preso il tempo: il collegamento c'è solo se quella gara la abbiamo anche noi.
    const posto = box.querySelector('[data-apri-gara]');
    if (!posto) return;
    conCache(`gara:${x.g}`, (fresco) => api.leggiGara(x.g, fresco), { durata: 600_000 }).then((g) => {
      if (!g || !posto.isConnected) return;
      const e = x.tp && x.og ? x.og : x.c;
      posto.outerHTML = `<a class="bottone bottone-secondario bottone-piccolo" style="margin-top:10px" href="#/gara/${encodeURIComponent(x.g)}?e=${encodeURIComponent(e)}&a=${encodeURIComponent(k)}">${x.tp === 'f' ? 'Apri la staffetta' : x.tp === 'p' ? 'Apri la gara intera' : 'Apri la gara'}</a>`;
    }).catch(() => {});
  };
  return { limitiDi, dettaglio, riempiDettaglio };
}

/* ---------- pagina di un personale: il personale con tutti i dati, l'onda e tutte le gare su quella distanza ---------- */

/** Data in forma confrontabile ("2023-07-02"), qualunque sia il formato in cui arriva ("2023-7-2", "02/07/2023"). */
function dataOrdinabile(d) {
  const t = String(d ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return t;
}
const perData = (x, y) => (dataOrdinabile(x.d) < dataOrdinabile(y.d) ? -1 : dataOrdinabile(x.d) > dataOrdinabile(y.d) ? 1 : 0);
// (ogni ordine mostra sempre tutte le gare: cambia solo da quale si parte)
const ORDINI = {
  recenti: { nome: 'Più recenti', fn: (x, y) => perData(y, x) },
  vecchie: { nome: 'Meno recenti', fn: (x, y) => perData(x, y) },
  veloci: { nome: 'Più veloci', fn: (x, y) => (x.t ?? Infinity) - (y.t ?? Infinity) || perData(y, x) },
  lente: { nome: 'Più lente', fn: (x, y) => (y.t ?? -1) - (x.t ?? -1) || perData(y, x) },
};

export async function vistaPersonale(k, c, vScelta) {
  const base = `atleta/${encodeURIComponent(k)}/gara/`;
  const qui = () => percorso().startsWith(base) || percorso().startsWith(`atleta/${k}/gara/`);
  const a = await caricaAtleta(k, qui);
  if (!a) return;
  const { limitiDi, dettaglio, riempiDettaglio } = strumentiScheda(a, k);
  const risultati = (a.r ?? []).filter((x) => x.c === c);
  const vasche = [...new Set(risultati.filter((x) => x.t).map((x) => Number(x.v)))].sort((x, y) => x - y);
  const v = vasche.includes(vScelta) ? vScelta : (vasche.includes(25) ? 25 : vasche[0]);
  const tempi = risultati.filter((x) => Number(x.v) === v);
  const pb = miglioreDi(tempi);
  const seguitoDaMe = eSeguito(k);
  const notaStorico = a.storico && !a.storico.nessuno
    ? `<p class="nota" style="margin:-4px 0 10px">Tutte le gare in vasca, aggiornate ogni settimana.</p>`
    : a.storico?.nessuno ? ''
      : seguitoDaMe ? '<p class="nota" style="margin:-4px 0 10px">Sto preparando lo storico di tutte le sue gare: tra pochi minuti lo trovi qui.</p>'
        : '<p class="nota" style="margin:-4px 0 10px">Qui c\'è il migliore di ogni stagione e le gare che leggiamo: segui l\'atleta per vedere tutte le sue gare.</p>';
  const disegnaPagina = (aggiornamento = false) => {
    const ordine = ORDINI[memoria('ordine-gare-atleta')] ? memoria('ordine-gare-atleta') : 'recenti';
    const elenco = [...tempi].sort(ORDINI[ordine].fn);
    const puntiOnda = tempi.filter((x) => x.t).sort(perData);
    const scelto = ondaScelta ? puntiOnda.findIndex((x) => idPrestazione(x) === ondaScelta) : -1;
    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina">
        <p class="sopratitolo"><a href="#/atleta/${encodeURIComponent(k)}">${esc(a.n)}</a></p>
        <h1 class="titolo-pagina">${esc(nomeGara(c))}</h1>
        ${vasche.length > 1 ? `
          <div class="segmenti" role="tablist" aria-label="Vasca" style="margin-top:12px">
            ${vasche.map((x) => `<a class="segmento" role="tab" href="${indirizzoPersonale(k, c, x)}" aria-selected="${x === v}">Vasca ${x} m</a>`).join('')}
          </div>` : `<p class="nota" style="margin-top:6px">Vasca ${v} m</p>`}
        ${pb ? `
          <h2 class="sezione-titolo" style="margin-top:18px">Personale</h2>
          <div class="pb-dettaglio" data-pb>${dettaglio(pb, { pb: true })}</div>
          <div class="scheda grafico">
            <div class="grafico-testa"><b>Andamento</b><small>${puntiOnda.length} ${puntiOnda.length === 1 ? 'tempo' : 'tempi'}</small></div>
            ${graficoOnda(puntiOnda)}
          </div>` : '<div class="vuoto"><strong>Nessun tempo</strong>In questa vasca non ci sono ancora tempi.</div>'}
        <section class="sezione">
          <div class="sezione-testa" data-elenco-gare>
            <h2 class="sezione-titolo">Tutte le gare <span class="nota" style="text-transform:none;letter-spacing:0">${elenco.length}</span></h2>
            <select class="scegli-ordine" data-ordine aria-label="Ordina le gare">
              ${Object.entries(ORDINI).map(([x, o]) => `<option value="${x}" ${x === ordine ? 'selected' : ''}>${o.nome}</option>`).join('')}
            </select>
          </div>
          ${notaStorico}
          <ul class="storico gare-distanza">
            ${elenco.map((x) => `
              <li>
                <a class="voce-storico" href="${indirizzoPrestazione(k, x)}">
                  <span style="min-width:0">
                    <span class="cosa" style="display:block">${esc(giorno(x.d))}</span>
                    <span class="dove" style="display:block">${esc(x.gn ?? '')}${x.f === 1 ? ' · migliore della stagione' : ''}</span>
                  </span>
                  <span class="quanto">
                    ${x.t ? `<b>${esc(tempo(x.t))}</b>` : `<b class="nota">${esc(x.x ?? '–')}</b>`}
                    <span class="etichette" style="display:flex;gap:6px">
                      ${x === pb ? '<span class="badge badge-pb">PB</span>' : ''}
                      ${x.tp ? `<span class="badge badge-tipo">${esc(etichettaTipo(x.tp))}</span>` : ''}
                      ${htmlEtichette(limitiDi(x))}
                      ${x.t && pb && x !== pb ? `<span class="punti">${esc(differenza(x.t - pb.t))}</span>` : (x.pt ? `<span class="punti">${x.pt} pt</span>` : '')}
                    </span>
                  </span>
                </a>
              </li>`).join('')}
          </ul>
        </section>
      </main>
      ${tabBar('atleti')}`, (el) => {
      const boxPb = el.querySelector('[data-pb]');
      if (pb && boxPb) riempiDettaglio(boxPb, pb);
      collegaOnda(el, puntiOnda, { scelto, quandoCambia: (i) => { ondaScelta = idPrestazione(puntiOnda[i]); } });
      el.querySelector('[data-ordine]').addEventListener('change', (e) => {
        memoria('ordine-gare-atleta', e.currentTarget.value);
        disegnaPagina(true);
        // Si torna all'inizio dell'elenco, che ora parte dalla gara giusta.
        document.querySelector('[data-elenco-gare]')?.scrollIntoView({ block: 'start' });
      });
    }, { aggiornamento });
  };
  let ondaScelta = null;
  disegnaPagina();
  // Se dalla rete arriva una scheda più nuova (per esempio lo storico di tutte le gare), si ridisegna con quella.
  const fresco = (e) => {
    if (!qui()) {
      window.removeEventListener('cloro:fresco', fresco);
      return;
    }
    if ([`atleta:${k}`, `italia:${k}`, `storico:${k}`].includes(e.detail.chiave)) {
      window.removeEventListener('cloro:fresco', fresco);
      vistaPersonale(k, c, vScelta);
    }
  };
  window.addEventListener('cloro:fresco', fresco);
}

/* ---------- pagina di una prestazione ---------- */

export async function vistaPrestazione(k, id) {
  const qui = () => percorso() === `atleta/${encodeURIComponent(k)}/tempo` || percorso() === `atleta/${k}/tempo`;
  const a = await caricaAtleta(k, qui);
  if (!a) return;
  const x = (a.r ?? []).find((y) => idPrestazione(y) === id);
  if (!x) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">Tempo non trovato</h1><p class="intro">Questo tempo non c'è più nella scheda (per esempio se la fonte lo ha corretto). Torna alla <a href="#/atleta/${encodeURIComponent(k)}">scheda di ${esc(a.n)}</a>.</p></main>${tabBar('atleti')}`);
    return;
  }
  const { dettaglio, riempiDettaglio } = strumentiScheda(a, k);
  const stessa = (a.r ?? []).filter((y) => y.c === x.c && Number(y.v) === Number(x.v));
  const pb = miglioreDi(stessa);
  const ePb = pb && x.t === pb.t && x.d === pb.d;
  disegna(`
    ${barraTop({ indietro: true })}
    <main class="pagina">
      <p class="sopratitolo"><a href="#/atleta/${encodeURIComponent(k)}">${esc(a.n)}</a></p>
      <h1 class="titolo-pagina">${esc(nomeGara(x.c))}</h1>
      <p class="nota" style="margin-top:6px">${esc([giorno(x.d), x.gn, `vasca ${x.v} m`].filter(Boolean).join(' · '))}</p>
      <div class="pb-dettaglio" data-tempo style="margin-top:14px">${dettaglio(x, { pb: ePb })}</div>
      ${pb && !ePb && x.t ? `<p class="nota" style="margin-top:12px">Personale di oggi: <b>${esc(tempo(pb.t))}</b> (${esc(giorno(pb.d))}), ${esc(differenza(x.t - pb.t))} da questo tempo.</p>` : ''}
      <p class="riga-link" style="margin-top:16px"><a href="${indirizzoPersonale(k, x.c, Number(x.v))}">Tutte le gare dei ${esc(nomeGara(x.c, { breve: true }))} in vasca ${esc(String(x.v))} m</a></p>
    </main>
    ${tabBar('atleti')}`, (el) => riempiDettaglio(el.querySelector('[data-tempo]'), x));
}

export async function vistaAtleta(k) {
  const qui = () => percorso() === `atleta/${encodeURIComponent(k)}` || percorso() === `atleta/${k}`;
  if (!giaInCache(`atleta:${k}`)) caricamento('Apro la scheda…');
  // I riferimenti dell'Indice Cloro e le etichette dei tempi limite arrivano insieme alla scheda, non dopo.
  const rifIndice = riferimentiIndice().catch(() => null);
  const etichettePronte = preparaEtichette();
  let a;
  try {
    a = await leggiAtleta(k);
  } catch (err) {
    if (qui()) paginaErrore(err, { tab: 'atleti' });
    return;
  }
  if (!qui()) return;
  // Se dalla rete arriva una scheda più nuova di quella salvata sul telefono, si ridisegna.
  const fresco = (e) => {
    if (!qui()) {
      window.removeEventListener('cloro:fresco', fresco);
      return;
    }
    if ([`atleta:${k}`, `italia:${k}`, `storico:${k}`].includes(e.detail.chiave)) {
      window.removeEventListener('cloro:fresco', fresco);
      vistaAtleta(k);
    }
  };
  window.addEventListener('cloro:fresco', fresco);
  if (eNascosto(k)) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">Scheda non disponibile</h1><p class="intro">Questa scheda è stata tolta su richiesta.</p></main>${tabBar('atleti')}`);
    return;
  }
  if (!a) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">Scheda in arrivo</h1><p class="intro">Non abbiamo ancora i tempi di questo atleta: stiamo caricando tutta Italia, una stagione alla volta, e a breve ci sarà anche lui. Intanto torna alla <a href="#/atleti">ricerca</a>.</p></main>${tabBar('atleti')}`);
    return;
  }

  const risultati = a.r ?? [];
  // Storico gara per gara: c'è per gli atleti seguiti (si chiede appena qualcuno li segue).
  const seguitoDaMe = eSeguito(k);
  if (seguitoDaMe && !a.storico) api.chiediStorico?.(k).catch(() => {});
  const notaStorico = a.storico && !a.storico.nessuno
    ? `<p class="nota" style="margin:-4px 0 10px">Tutte le gare in vasca (${a.storico.n}), aggiornate ogni settimana.</p>`
    : a.storico?.nessuno ? ''
      : seguitoDaMe ? '<p class="nota" style="margin:-4px 0 10px">Sto preparando lo storico di tutte le sue gare: tra pochi minuti lo trovi qui.</p>'
        : '<p class="nota" style="margin:-4px 0 10px">Qui c\'è il migliore di ogni stagione: segui l\'atleta per vedere tutte le sue gare.</p>';
  const best = personali(risultati);
  const vasche = [...new Set([...best.values()].map((v) => v.v))].sort();
  let limiti = null;
  let ultimaScelta = {};
  const st = stagioneCorrente();
  // Indice Cloro della stagione in corso (se non ha ancora tempi, quello della scorsa), per tutti, Esordienti compresi.
  const [rif] = await Promise.all([rifIndice, etichettePronte]);
  const indice = indiceAtleta(risultati, a, rif);
  if (!qui()) return;
  const { limitiDi } = strumentiScheda(a, k);
  const esordiente = indice && esordienteIndice(a, indice.st);
  // Quante gare per ogni personale (gara e vasca), da scrivere sotto il tempo.
  const quante = new Map();
  for (const x of risultati) if (x.t) quante.set(`${x.c}|${x.v}`, (quante.get(`${x.c}|${x.v}`) ?? 0) + 1);

  const disegnaScheda = ({ vasca, aggiornamento = false } = {}) => {
    ultimaScelta = { vasca };
    const v = vasca ?? (memoria(`vasca-${k}`) && vasche.includes(memoria(`vasca-${k}`)) ? memoria(`vasca-${k}`) : (vasche.includes(25) ? 25 : vasche[0]));
    const pb = [...best.values()].filter((x) => x.v === v).sort((x, y) => ordineGara(x.c) - ordineGara(y.c));
    const seguito = eSeguito(k);
    const gare = new Set(risultati.map((x) => x.g)).size;
    const maxPunti = Math.max(0, ...risultati.map((x) => x.pt ?? 0));

    disegna(`
      ${barraTop({ indietro: true })}
      <main class="pagina">
        <section class="testa-atleta">
          <span class="iniziali" style="width:56px;height:56px;border-radius:18px;font-size:18px" aria-hidden="true">${esc(iniziali(a.n))}</span>
          <h1>${esc(a.n)}</h1>
          <p class="info">${esc([a.y, a.sx === 'F' ? 'Femmine' : a.sx === 'M' ? 'Maschi' : ''].filter(Boolean).join(' · '))}${a.s ? ` · <a href="#/squadre?q=${encodeURIComponent(a.s)}">${esc(a.s)}</a>` : ''}${a.reg && a.reg !== '12' && REGIONI[a.reg] ? ` · ${esc(REGIONI[a.reg])}` : ''}</p>
          <button class="bottone ${seguito ? 'bottone-secondario' : ''}" data-segui aria-pressed="${seguito}">${seguito ? 'Seguito ✓' : 'Segui'}</button>
          <div class="cifre">
            <div class="cifra"><b>${risultati.filter((x) => x.t).length}</b><small>Tempi in ${gare} ${gare === 1 ? 'gara' : 'gare'}</small></div>
            <div class="cifra"><b>${maxPunti || '–'}</b><small>Punti max</small></div>
            <div class="cifra cifra-indice"><b>${indice?.valore ?? '–'}</b><small class="titolo-con-info">Indice Cloro${indice && indice.st !== st ? ` ${esc(nomeStagione(indice.st))}` : ''}${tastoInfo('indice-cloro', 'Come funziona l\'Indice Cloro')}</small></div>
          </div>
          ${esordiente ? '<p class="nota nota-esordienti">Gli Esordienti non entrano nelle classifiche dell\'Indice.</p>' : ''}
        </section>

        ${sezioneLimiti()}
        ${seguito ? sezioneObiettivi() : ''}

        ${pb.length ? `
          <section class="sezione">
            <div class="sezione-testa"><h2 class="sezione-titolo">Personali</h2></div>
            ${vasche.length > 1 ? `
              <div class="segmenti" role="tablist" aria-label="Vasca">
                ${vasche.map((x) => `<button class="segmento" role="tab" data-vasca="${x}" aria-selected="${x === v}">Vasca ${x} m</button>`).join('')}
              </div>` : `<p class="nota" style="margin-bottom:10px">Vasca ${v} m</p>`}
            <div class="personali">
              ${pb.map((x) => `
                <a class="personale" href="${indirizzoPersonale(k, x.c, v)}">
                  <small>${esc(nomeGara(x.c, { breve: true }))}</small>
                  <b>${esc(tempo(x.t))}</b>
                  <span>${esc(giorno(x.d))}${x.pt ? ` · ${x.pt} pt` : ''}</span>
                  <span class="personale-quante">${quante.get(`${x.c}|${x.v}`) ?? 1} ${(quante.get(`${x.c}|${x.v}`) ?? 1) === 1 ? 'gara' : 'gare'} ›</span>
                  ${x.tp ? `<span class="badge badge-tipo">${esc(etichettaTipo(x.tp))}</span>` : ''}
                  ${limitiDi(x).length ? `<span class="etichette-personale">${htmlEtichette(limitiDi(x))}</span>` : ''}
                </a>`).join('')}
            </div>
            <p class="nota" style="margin-top:10px">Tocca un personale per vedere tutti i suoi dati, l'andamento e tutte le gare su quella distanza.</p>
          </section>` : '<div class="vuoto"><strong>Ancora nessun tempo</strong>Appena nuota una gara la trovi qui.</div>'}
        ${notaStorico}
        <p class="nota" style="margin-top:20px">Ci sono i tempi delle gare che leggiamo, il migliore di ogni stagione per gara e vasca e, per gli atleti seguiti, tutte le gare (prima del 2018/19 anche tempi presi a mano).</p>
        <p class="riga-link" style="margin-top:12px"><a href="#/consigli?tipo=errore&rif=${encodeURIComponent(`atleta ${k} · ${a.n}`)}">Segnala un errore in questa scheda</a></p>
        <p class="riga-link"><a href="#/richiesta/${encodeURIComponent(k)}">Sei questo atleta o un suo genitore?</a></p>
      </main>
      ${tabBar('atleti')}`, (el) => {
      el.querySelector('[data-segui]').addEventListener('click', (e) => seguiAtleta(k, a.n, e.currentTarget));
      el.querySelectorAll('[data-vasca]').forEach((b) => b.addEventListener('click', () => {
        memoria(`vasca-${k}`, Number(b.dataset.vasca));
        disegnaScheda({ vasca: Number(b.dataset.vasca), aggiornamento: true });
      }));
      collegaObiettivi(el);
    }, { aggiornamento });
  };
  /* Tempi limite seguiti: per ogni gara nuotata quest'anno, preso / quasi / quanto manca. */
  function esitiLimiti() {
    if (!limiti) return [];
    const cat = codici(a.y, a.sx, st);
    // I set della stagione, e quelli il cui periodo per qualificarsi è ancora aperto (anche a cavallo di due stagioni).
    return limitiSeguiti(limiti).filter((l) => String(l.st) === st || (l.al && l.al >= oggi())).map((l) => {
      const gareL = [...new Set(Object.keys(l.t ?? {}).map((x) => x.split('|')[0]))];
      const voci = gareL.map((c) => {
        const lim = limitePer(l, c, a.sx, cat);
        const sb = lim ? miglioreNelPeriodo(risultati, c, l) : null;
        return lim && sb ? { c, lim, sb, esito: rispettoAlLimite(sb.t, lim) } : null;
      }).filter(Boolean).sort((x, y) => ordineGara(x.c) - ordineGara(y.c));
      return { l, voci };
    }).filter((x) => x.voci.length);
  }
  function sezioneLimiti() {
    const esiti = esitiLimiti();
    if (!esiti.length) return '';
    return `
      <section class="sezione">
        <div class="sezione-testa"><h2 class="sezione-titolo">Tempi limite</h2><a href="#/limiti">Scegli</a></div>
        ${esiti.map(({ l, voci }) => {
    // Chiusi: si aprono toccandoli (sopra si vede solo quanti ne ha presi).
    const presi = voci.filter((v) => v.esito.tipo === 'preso').length;
    return `
          <details class="scheda limite-atleta">
            <summary><span><b>${esc(l.nome)}</b><small>Vasca ${l.vasca} m${codici(a.y, a.sx, st).length ? ` · ${esc(nomeCategoriaAtleta(codici(a.y, a.sx, st), a.sx))}` : ''}</small>${testoPeriodoLimite(l) ? `<small class="periodo-limite">${esc(testoPeriodoLimite(l))}</small>` : ''}</span><span class="conta-limiti">${presi ? `${presi} ${presi === 1 ? 'preso' : 'presi'} su ${voci.length}` : `${voci.length} ${voci.length === 1 ? 'gara' : 'gare'}`}</span></summary>
            <ul class="limiti-atleta">${voci.map((v) => `
              <li class="esito-${v.esito.tipo}"><span>${esc(nomeGara(v.c, { breve: true }))}</span><b>${esc(tempo(v.sb.t))}</b><small>${v.esito.tipo === 'preso' ? 'preso ✓' : `${v.esito.tipo === 'quasi' ? 'quasi! ' : ''}manca ${esc(tempo(v.esito.diff))}`} · limite ${esc(tempo(v.lim))}</small></li>`).join('')}
            </ul>
            <a class="link-set-limiti" href="#/limiti/${encodeURIComponent(l.id)}">Apri i tempi limite</a>
          </details>`;
  }).join('')}
      </section>`;
  }
  /* Coriandoli la prima volta che si vede un limite preso da un atleta seguito. */
  function forseFesta() {
    if (!eSeguito(k)) return;
    const visti = new Set(memoria(`festa-${k}`) ?? []);
    const nuovi = esitiLimiti().flatMap(({ l, voci }) => voci.filter((v) => v.esito.tipo === 'preso').map((v) => ({ id: `${l.id}|${v.c}`, nome: l.nome, c: v.c })))
      .filter((x) => !visti.has(x.id));
    if (!nuovi.length) return;
    nuovi.forEach((x) => visti.add(x.id));
    memoria(`festa-${k}`, [...visti]);
    coriandoli();
    avviso(`${a.n.split(' ')[0]} ha preso il limite: ${nuovi[0].nome} (${nomeGara(nuovi[0].c, { breve: true })})${nuovi.length > 1 ? ` e altri ${nuovi.length - 1}` : ''}!`);
  }

  /* Obiettivi: tempo da raggiungere per gara e vasca, con la proiezione a fine stagione. */
  const chiaveObiettivo = (c, v) => `${k}|${c}|${v}`;
  function obiettiviAtleta() {
    return Object.entries(stato.profilo?.obiettivi ?? {}).filter(([x]) => x.startsWith(`${k}|`)).map(([x, t]) => {
      const [, c, v] = x.split('|');
      return { c, v: Number(v), t: Number(t) };
    }).sort((x, y) => ordineGara(x.c) - ordineGara(y.c) || x.v - y.v);
  }
  function proiezione(c, v) {
    const punti = risultati.filter((x) => x.t && x.c === c && Number(x.v) === v && stagioneDi(x.d) === st).sort((x, y) => x.d.localeCompare(y.d));
    if (punti.length < 2) return null;
    const giorniDa = (d) => (Date.parse(d) - Date.parse(punti[0].d)) / 86_400_000;
    const xs = punti.map((p) => giorniDa(p.d));
    const ys = punti.map((p) => p.t);
    const mx = xs.reduce((p, q) => p + q, 0) / xs.length;
    const my = ys.reduce((p, q) => p + q, 0) / ys.length;
    const den = xs.reduce((p, x) => p + (x - mx) ** 2, 0);
    if (!den) return null;
    const pend = xs.reduce((p, x, i) => p + (x - mx) * (ys[i] - my), 0) / den;
    const fine = `${Number(st) + 1}-${v === 25 ? '04-30' : '08-10'}`;
    // Chi migliora rallenta con il tempo: metà della tendenza, al massimo l'1,5% sul migliore.
    const sb = Math.min(...ys);
    const stima = sb + pend * 0.5 * Math.max(0, giorniDa(fine) - giorniDa(punti[punti.length - 1].d));
    return Math.round(Math.max(sb * 0.985, Math.min(sb, stima)));
  }
  function sezioneObiettivi() {
    const elenco = obiettiviAtleta();
    const gareNuotate = [...new Set(risultati.filter((x) => x.t).map((x) => `${x.c}|${x.v}`))]
      .map((x) => x.split('|')).sort((x, y) => ordineGara(x[0]) - ordineGara(y[0]) || x[1] - y[1]);
    return `
      <section class="sezione">
        <div class="sezione-testa"><h2 class="sezione-titolo">Obiettivi</h2></div>
        ${elenco.length ? `<ul class="elenco obiettivi">${elenco.map((o) => {
    const sb = migliore(risultati, o.c, o.v, st) ?? migliore(risultati, o.c, o.v, String(Number(st) - 1));
    const pr = proiezione(o.c, o.v);
    const preso = sb && sb.t <= o.t;
    const primo = risultati.filter((x) => x.t && x.c === o.c && Number(x.v) === o.v).sort((x, y) => x.d.localeCompare(y.d))[0];
    const partenza = Math.max(primo?.t ?? 0, sb?.t ?? 0);
    const quota = preso ? 100 : sb && partenza > o.t ? Math.max(4, Math.min(96, Math.round(((partenza - sb.t) / (partenza - o.t)) * 100))) : 4;
    return `
            <li class="scheda obiettivo ${preso ? 'raggiunto' : ''}">
              <div class="obiettivo-testa"><b>${esc(nomeGara(o.c, { breve: true }))} · ${o.v} m</b><span>obiettivo <b>${esc(tempo(o.t))}</b></span>
                <button class="tasto-icona piccolo" data-togli-obiettivo="${esc(chiaveObiettivo(o.c, o.v))}" aria-label="Togli obiettivo">×</button></div>
              <div class="barra-progresso" aria-hidden="true"><i style="width:${quota}%"></i></div>
              <p class="nota">${preso ? `Raggiunto con ${esc(tempo(sb.t))}! 🎉` : sb ? `Migliore stagionale ${esc(tempo(sb.t))}: mancano ${esc(tempo(sb.t - o.t))}.` : 'Ancora nessun tempo quest\'anno.'}
              ${!preso && pr ? ` Al ritmo di quest'anno a fine stagione: <b>${esc(tempo(pr))}</b>${pr <= o.t ? ' — ce la può fare.' : '.'}` : ''}</p>
            </li>`;
  }).join('')}</ul>` : '<p class="nota">Fissa un tempo da raggiungere: ti mostriamo quanto manca e dove arriva a fine stagione se continua così.</p>'}
        ${gareNuotate.length ? `
          <form class="modulo modulo-obiettivo" data-obiettivo novalidate>
            <select name="gara" aria-label="Gara">${gareNuotate.map(([c, v]) => `<option value="${c}|${v}">${esc(nomeGara(c, { breve: true }))} · ${v} m</option>`).join('')}</select>
            <input name="tempo" inputmode="decimal" placeholder="es. 1'02&quot;45" aria-label="Tempo obiettivo">
            <button class="bottone bottone-piccolo" type="submit">Aggiungi</button>
          </form>` : ''}
      </section>`;
  }
  function collegaObiettivi(el) {
    const salva = async (obiettivi, bottone) => {
      try {
        await conAttesa(bottone, () => api.salvaObiettivi(stato.utente.uid, obiettivi));
        stato.profilo = { ...stato.profilo, obiettivi };
        disegnaScheda({ ...ultimaScelta, aggiornamento: true });
      } catch (err) {
        avviso(err.message, 'errore');
      }
    };
    el.querySelector('[data-obiettivo]')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const ms = leggiTempo(f.tempo.value);
      if (!ms) {
        avviso('Scrivi il tempo come 58"45 o 1\'02"45.', 'errore');
        return;
      }
      const [c, v] = f.gara.value.split('|');
      const obiettivi = { ...(stato.profilo?.obiettivi ?? {}), [chiaveObiettivo(c, v)]: ms };
      if (Object.keys(obiettivi).length > 60) {
        avviso('Hai già 60 obiettivi: togline qualcuno.', 'errore');
        return;
      }
      salva(obiettivi, f.querySelector('button'));
    });
    el.querySelectorAll('[data-togli-obiettivo]').forEach((b) => b.addEventListener('click', () => {
      const obiettivi = { ...(stato.profilo?.obiettivi ?? {}) };
      delete obiettivi[b.dataset.togliObiettivo];
      salva(obiettivi, b);
    }));
  }

  disegnaScheda();
  leggiLimiti().then((x) => {
    limiti = x;
    if (!qui() || !x.length) return;
    disegnaScheda({ ...ultimaScelta, aggiornamento: true });
    forseFesta();
  }).catch(() => {});
}

