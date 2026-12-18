// Diretta della Toscana (dal 19/12/2026): le pagine delle classifiche del comitato toscano, che escono gara per gara
// durante il turno. Gli indirizzi non stanno nel codice (che è pubblico): arrivano dal secret FONTI_TOSCANA, un JSON
// con "elenco" (la pagina con i collegamenti alle pagine delle gare) e/o "sito". Le pagine si riusano alla gara
// dopo nella stessa città: vanno lette mentre la gara è in corso; dopo, la stessa gara arriva dalla fonte nazionale
// a gara finita, con lo stesso id (si riconosce nel calendario nazionale: stesso giorno, stessa città).
import {
  inMs, leggiGara, nomeProprio, chiaveAtleta, impronta, slug,
} from './tempi.js';
import { somiglianza } from './nazionali.js';

const MESI = {
  gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6,
  luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12,
};
const GIORNI = /\b(luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica)\b/i;
const ENTITA = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', agrave: 'à', egrave: 'è', eacute: 'é', igrave: 'ì',
  ograve: 'ò', ugrave: 'ù', Agrave: 'À', Egrave: 'È', Igrave: 'Ì', Ograve: 'Ò', Ugrave: 'Ù', deg: '°', ordf: 'ª', ordm: 'º',
};
const testo = (h = '') => String(h).replace(/<[^>]*>/g, ' ')
  .replace(/&(#?\w+);/g, (m, e) => ENTITA[e] ?? (/^#\d+$/.test(e) ? String.fromCodePoint(Number(e.slice(1)))
    : /^#x[0-9a-f]+$/i.test(e) ? String.fromCodePoint(Number.parseInt(e.slice(2), 16)) : m))
  .replace(/[\u00a0\ufeff]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const STATI = {
  SQ: 'Squalificato', SQUAL: 'Squalificato', RT: 'Ritirato', RIT: 'Ritirato', NP: 'Non partito', ASS: 'Assente',
  NC: 'Non classificato', FG: 'Fuori gara',
};

/**
 * Le righe di una pagina, ognuna come elenco di celle. Le pagine sono tabelle (una riga di tabella per atleta);
 * se non ci sono tabelle, si usano le righe di testo.
 */
export function righePagina(html = '') {
  const corpo = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  const tr = [...corpo.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  if (tr.length) {
    return tr.map((m) => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => testo(c[1])).filter((c) => c !== ''))
      .filter((celle) => celle.length);
  }
  return corpo.split(/<br\s*\/?>|\r?\n|<\/p>|<\/div>/i).map((r) => testo(r)).filter(Boolean)
    .map((r) => r.split(/\s{2,}|\t|\|/).map((c) => c.trim()).filter(Boolean));
}

/** "CALENZANO Domenica 13 Dicembre 2026 ..." -> { citta, data } */
export function leggiDataCitta(riga = '') {
  const m = riga.match(/(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(\d{4})/i);
  if (!m) return null;
  const data = `${m[3]}-${String(MESI[m[2].toLowerCase()]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  const prima = riga.slice(0, m.index).replace(GIORNI, '').replace(/[-,:]+\s*$/, '').trim();
  return { data, citta: nomeProprio(prima) || null };
}

/** Testo dopo "1a Gara": "100 Misti Esordienti B Femmine" -> { gara, sesso, categoria }. */
export function leggiIntestazioneGara(resto = '') {
  const gara = leggiGara(resto);
  if (!gara) return null;
  const sesso = /femmin|donne|\bf\b/i.test(resto) ? 'F' : 'M';
  const misto = /mist[ie]\s*(m\s*\/\s*f|maschi\s*e\s*femmine)|\bmixed\b/i.test(resto);
  const categoria = resto
    .replace(/^\s*(\d\s*x\s*)?\d{2,4}\s*(m\b|mt\b|metri\b)?\s*(stile\s*libero|stile|dorso|rana|farfalla|delfino|misti|mista|sl|do|ra|fa|mi)\b\.?/i, '')
    .replace(/\s+/g, ' ')
    .trim() || 'Assoluti';
  return { gara, sesso: misto ? 'X' : sesso, categoria };
}

/**
 * Una pagina delle classifiche -> { titolo, citta, data, vasca, righe }. Ogni riga ha la stessa forma delle righe
 * della diretta del Lazio (vedi live.js), senza batterie, corsie e parziali (la pagina non li ha).
 */
export function leggiPaginaToscana(html = '', { turno = '' } = {}) {
  const righe = righePagina(html);
  let titolo = '';
  let info = null;
  let vasca = null;
  let crono = null;
  const uscita = [];
  let evento = null;
  let ultimaPosizione = 0;
  let gruppo = 0;
  const perEvento = new Map();
  for (const celle of righe) {
    const unita = celle.join(' ');
    if (!info) {
      const dc = leggiDataCitta(unita);
      if (dc) {
        info = dc;
        continue;
      }
      if (!/organizzatrice|classifica gare|gesnuoto/i.test(unita) && unita.length > 3 && !/^\d+\s*[aª°^]?\s*gara\b/i.test(unita)) titolo = unita;
    }
    if (!vasca) {
      const v = unita.match(/base\s*:?\s*(25|50)\s*m/i);
      if (v) {
        vasca = Number(v[1]);
        crono = /crono\s*:?\s*manual/i.test(unita) ? 'manuale' : /crono\s*:?\s*autom/i.test(unita) ? 'automatico' : null;
        continue;
      }
    }
    const intest = unita.match(/^(\d+)\s*[aª°^]?\s*gara\s+(.+)$/i);
    if (intest) {
      const g = leggiIntestazioneGara(intest[2]);
      evento = g ? { numero: Number(intest[1]), ...g } : null;
      ultimaPosizione = 0;
      gruppo = 0;
      continue;
    }
    if (!evento) continue;
    const primo = celle[0] ?? '';
    const pos = primo.match(/^(\d+)\s*\)?\.?$/);
    const sigla = primo.toUpperCase().replace(/[^A-Z]/g, '');
    const statoIniziale = STATI[sigla] ?? null;
    if (!pos && !statoIniziale) continue;
    // (righe dei frazionisti delle staffette, "1)NOME COGNOME": hanno meno celle e si saltano)
    if (celle.length < 3) continue;
    const posizione = pos ? Number(pos[1]) : null;
    if (posizione !== null) {
      if (posizione <= ultimaPosizione) gruppo++;
      ultimaPosizione = posizione;
    }
    const iAnno = celle.findIndex((c, i) => i > 0 && /^(19|20)\d{2}$/.test(c));
    let nome;
    let anno = null;
    let societa;
    let tempoTesto;
    if (evento.gara.staffetta || iAnno < 0) {
      nome = celle[1];
      societa = celle[1];
      tempoTesto = celle.slice(2).join(' ');
    } else {
      nome = celle[iAnno - 1];
      anno = Number(celle[iAnno]);
      societa = celle[iAnno + 1] ?? '';
      tempoTesto = celle.slice(iAnno + 2).join(' ');
    }
    if (!nome) continue;
    const t = tempoTesto.match(/(\d{1,2}'\d{1,2}[.,"]\d{1,2}|\d{1,2}[.,"]\d{1,2})/);
    const ms = statoIniziale ? null : inMs(t?.[1]?.replace(',', '.'));
    const parolaStato = tempoTesto.toUpperCase().match(/\b(SQ|SQUAL\w*|RIT\w*|RT|NP|ASS\w*|NC|FG|FALSA\s+PART\w*)\b/)?.[1] ?? '';
    const stato = ms ? null : (statoIniziale ?? (STATI[parolaStato.replace(/[^A-Z]/g, '')] ?? (/FALSA/.test(parolaStato) ? 'Squalificato' : null)));
    if (!ms && !stato) continue;
    const nomeBello = nomeProprio(nome);
    const riga = {
      id: `${evento.numero}-${evento.gara.staffetta ? `${slug(societa)}-${posizione ?? sigla}` : `${slug(nomeBello)}-${anno ?? ''}`}`,
      categoria: evento.categoria,
      sesso: evento.sesso === 'X' ? 'M' : evento.sesso,
      gara: evento.gara,
      turno,
      batteria: 0,
      corsia: null,
      posizione,
      ms,
      stato,
      data: info?.data ?? null,
      atleta: {
        chiave: evento.gara.staffetta ? null : chiaveAtleta(nomeBello, '', anno),
        nome: evento.gara.staffetta ? nomeProprio(societa) : nomeBello,
        anno: evento.gara.staffetta ? null : anno,
        naz: null,
        codice: null,
      },
      societa: String(societa ?? '').trim(),
      parziali: [],
      gruppo,
      annoGruppo: anno,
    };
    if (!perEvento.has(evento.numero)) perEvento.set(evento.numero, []);
    perEvento.get(evento.numero).push(riga);
    uscita.push(riga);
  }
  // Classifiche divise per anno di nascita (le posizioni ripartono da 1): l'anno va nel nome della categoria.
  for (const righeEvento of perEvento.values()) {
    if (!righeEvento.some((r) => r.gruppo > 0)) continue;
    const annoDi = new Map();
    for (const r of righeEvento) if (!annoDi.has(r.gruppo) && r.annoGruppo) annoDi.set(r.gruppo, r.annoGruppo);
    for (const r of righeEvento) if (annoDi.has(r.gruppo)) r.categoria = `${r.categoria} ${annoDi.get(r.gruppo)}`;
  }
  for (const r of uscita) {
    delete r.gruppo;
    delete r.annoGruppo;
  }
  return {
    titolo: titolo.replace(/\s+/g, ' ').trim(), citta: info?.citta ?? null, data: info?.data ?? null, vasca, crono, righe: uscita,
  };
}

/** Collegamenti a pagine delle classifiche in una pagina (elenco o pagina di una gara), con l'indirizzo intero. */
export function collegamenti(html = '', base = '') {
  const visti = new Set();
  const uscita = [];
  for (const m of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].replace(/\\/g, '/');
    if (!/\.html?(\?|#|$)/i.test(href)) continue;
    let url;
    try {
      url = new URL(href, base).href;
    } catch {
      continue;
    }
    if (visti.has(url)) continue;
    visti.add(url);
    uscita.push({ url, etichetta: testo(m[2]) });
  }
  return uscita;
}

/** "Colle di Val d'Elsa (SI)" e "Colle Val D'elsa": stessa città (le parole quasi tutte uguali). */
export function stessaCitta(luogo = '', citta = '') {
  const prima = (t) => String(t ?? '').split(' · ')[0].replace(/\(.*$/, '').trim();
  const a = prima(luogo);
  const b = prima(citta);
  return Boolean(a && b) && somiglianza(a, b) >= 0.6;
}

/** Data scritta nel nome del file ("..._2026_12_19_..."), se c'è. */
export function dataNelNome(url = '') {
  const m = decodeURIComponent(url).match(/(20\d{2})[_-](\d{2})[_-](\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Turno dal nome del file ("_T1.htm" -> "T1"). */
export const turnoDi = (url = '') => decodeURIComponent(url).match(/_T(\d)\b/i)?.[0].slice(1).toUpperCase() ?? '';

/**
 * Gare toscane di oggi (e di ieri, per quelle su due giorni): dall'elenco si prendono le pagine delle classifiche,
 * si leggono le loro intestazioni e si raggruppano per gara (stesso giorno e stesso titolo). Ogni gara ha una sede
 * con tutte le sue pagine (i turni). L'id è quello della gara nel calendario nazionale, se si riconosce, così a gara
 * finita la fonte nazionale non la ripete.
 */
export async function gruppiToscana({
  fonti, scarica, oggi, ieri, calendario = [], log = console.log, maxPagine = 16,
}) {
  const partenza = fonti?.elenco || fonti?.sito;
  if (!partenza) return [];
  const elenco = await scarica(partenza);
  const giorni = new Set([oggi, ieri].filter(Boolean));
  let candidati = collegamenti(elenco, partenza);
  // Con la data nel nome del file si scartano subito le gare di altri giorni.
  candidati = candidati.filter((c) => {
    const d = dataNelNome(c.url);
    return d ? giorni.has(d) : true;
  }).slice(0, maxPagine);
  const pagine = [];
  for (const c of candidati) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const html = await scarica(c.url);
      const p = leggiPaginaToscana(html, { turno: turnoDi(c.url) });
      if (!p.data || !giorni.has(p.data)) continue;
      pagine.push({ url: c.url, ...p });
    } catch (e) {
      log(`Toscana: una pagina non letta (${e.message}).`);
    }
  }
  const gare = new Map();
  for (const p of pagine) {
    const chiave = `${p.data}|${slug(p.titolo || p.citta || '')}`;
    if (!gare.has(chiave)) gare.set(chiave, { ...p, pagine: [] });
    gare.get(chiave).pagine.push(p.url);
  }
  return [...gare.values()].map((g) => {
    const candidatiCal = calendario
      .filter((c) => c.dal <= g.data && c.al >= g.data && stessaCitta(c.luogo, g.citta))
      .map((c) => ({ c, punti: somiglianza(c.nome ?? '', g.titolo ?? '') }))
      .sort((x, y) => y.punti - x.punti);
    const c = candidatiCal[0]?.c;
    const nome = c?.nome ?? g.titolo ?? `Gara a ${g.citta}`;
    const id = c?.fid ? `n${c.fid}` : `t${g.data.replace(/-/g, '')}-${slug(nome).slice(0, 40).replace(/-+$/, '')}-${impronta(`${g.data}|${nome}`).slice(0, 6)}`;
    if (!c) log('Toscana: una gara non trovata nel calendario nazionale, uso i dati della pagina.');
    return {
      id,
      nome,
      luogo: c?.luogo ?? g.citta ?? '',
      dal: c?.dal && c.dal <= g.data ? c.dal : g.data,
      al: c?.al && c.al >= g.data ? c.al : g.data,
      vasca: c?.vasca ?? g.vasca ?? 25,
      regione: 'Toscana',
      tipo: 'tos',
      soloClassifica: true,
      sedi: [{ sede: `tos${impronta(`${id}`).slice(0, 10)}`, piscina: g.citta ?? '', pagine: g.pagine }],
    };
  });
}

/** Righe di tutte le pagine (turni) di una gara toscana. */
export async function righeToscana(sede, scarica) {
  const corpi = [];
  for (const url of sede.pagine ?? []) {
    // eslint-disable-next-line no-await-in-loop
    corpi.push({ url, html: await scarica(url) });
  }
  const righe = [];
  const viste = new Set();
  for (const { url, html } of corpi) {
    for (const r of leggiPaginaToscana(html, { turno: turnoDi(url) }).righe) {
      if (viste.has(r.id)) continue;
      viste.add(r.id);
      righe.push(r);
    }
  }
  return { righe, firma: impronta(corpi.map((c) => c.html).join('\n')) };
}
