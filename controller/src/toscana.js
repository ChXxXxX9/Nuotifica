// Diretta della Toscana (dal 19/12/2026): le pagine delle classifiche del comitato toscano, che escono gara per gara
// durante il turno. Gli indirizzi non stanno nel codice (che è pubblico): arrivano dal secret FONTI_TOSCANA, un JSON
// con "elenco" (la pagina con i collegamenti alle pagine delle gare) e/o "sito". Le pagine si riusano alla gara
// dopo nella stessa città: vanno lette mentre la gara è in corso; dopo, la stessa gara arriva dalla fonte nazionale
// a gara finita, con lo stesso id (si riconosce nel calendario nazionale: stesso giorno, stessa città).
import {
  inMs, leggiGara, nomeProprio, chiaveAtleta, impronta, slug,
} from './tempi.js';
import { somiglianza } from './nazionali.js';
import { categoria as categoriaPerEta, stagioneDi } from './categorie.js';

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
 * Le righe di una pagina, ognuna come elenco di celle, nell'ordine della pagina. Le pagine delle città sono testo a
 * spaziatura fissa (<pre>): ogni riga di testo è una riga con una cella sola. Le pagine dell'archivio sono tabelle
 * (una riga di tabella per atleta). Senza né l'una né l'altra cosa si usano le righe di testo.
 */
export function righePagina(html = '') {
  const corpo = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  const uscita = [];
  for (const m of corpo.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>|<pre[^>]*>([\s\S]*?)<\/pre>/gi)) {
    if (m[1] !== undefined) {
      const celle = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => testo(c[1])).filter((c) => c !== '');
      if (celle.length) uscita.push(celle);
    } else {
      // (qui gli spazi contano: tra la società e il motivo di una squalifica ce ne sono almeno due)
      for (const linea of m[2].replace(/<br\s*\/?>/gi, '\n').split(/\r?\n/)) {
        const t = testo(linea.replace(/[ \t]{2,}/g, (x) => '\u0001'.repeat(x.length))).replace(/\u0001+/g, (x) => ' '.repeat(x.length));
        if (t.trim()) uscita.push([t]);
      }
    }
  }
  if (uscita.length) return uscita;
  return corpo.split(/<br\s*\/?>|\r?\n|<\/p>|<\/div>/i).map((r) => testo(r)).filter(Boolean).map((r) => [r]);
}

const TEMPO = String.raw`(\d{1,2}'\d{1,2}[.,"]\d{2}|\d{1,2}[.,"]\d{2})`;
// (una sigla di categoria in fondo al nome, se c'è: "ROSSI ANNA EA 2016")
const SIGLA_CATEGORIA = /^(EA|EB|ES[AB]?|R1?4?|RA|RAG|R[12]|J[12]?|JU|JUN|C[12]?|CA|CAD|S|SE|SEN|ASS|M\d{2}|U\d{2})$/i;

/** Una riga di testo di una classifica -> celle come nelle tabelle: [posizione o sigla, nome, anno, società, tempo]. */
export function celleDaTesto(linea = '', staffetta = false) {
  if (staffetta) {
    // ("  1 Staffetta .....      RARI NANTES A     2'17.60": la parola "Staffetta" e i puntini non sono il nome)
    linea = linea.replace(/staffetta\s*\.*\s*/i, '');
    const m = linea.match(new RegExp(String.raw`^\s*(\d{1,3})\s*[).°]?\s+(.+?)\s+${TEMPO}(?=\s|$)`));
    if (m) return [m[1], m[2], m[3]];
    const sq = linea.match(/^\s*(SQ\w*|RIT\w*|RT|NP|ASS\w*|NC|FG)\b\.?\s+(.+?)(\s{2,}.*)?$/i);
    return sq ? [sq[1], sq[2].trim(), (sq[3] ?? '').trim() || sq[1]] : null;
  }
  const m = linea.match(new RegExp(String.raw`^\s*(\d{1,3})\s*[).°]?\s+(.+?)\s+((?:19|20)\d{2})\s+(.+?)\s+${TEMPO}(?=\s|$)(.*)$`));
  const sq = m ? null : linea.match(/^\s*(SQ\w*|RIT\w*|RT|NP|ASS\w*|NC|FG)\b\.?\s+(.+?)\s+((?:19|20)\d{2})\s+(.+)$/i);
  if (!m && !sq) return null;
  const [, primo, nomeGrezzo, anno, resto] = m ?? sq;
  const parole = nomeGrezzo.trim().split(/\s+/);
  const siglaCat = parole.length >= 3 && SIGLA_CATEGORIA.test(parole.at(-1)) ? parole.pop().toUpperCase() : '';
  let celle;
  if (m) celle = [primo, parole.join(' '), anno, resto.trim(), m[5] + (m[6] ?? '')];
  else {
    // Squalificati: la società e il motivo, separati da almeno due spazi (o tutto società se non si capisce).
    const [societa, ...motivo] = resto.split(/\s{2,}/);
    celle = [primo, parole.join(' '), anno, societa.trim(), motivo.join(' ').trim() || primo];
  }
  // (la sigla della categoria dell'atleta, "J", "R", "EA"…, serve per le gare "Assoluti" con più categorie insieme)
  celle.sigla = siglaCat;
  return celle;
}

const NOMI_SIGLE = {
  EA: 'Esordienti A', EB: 'Esordienti B', ESA: 'Esordienti A', ESB: 'Esordienti B', R: 'Ragazzi', RA: 'Ragazzi', RAG: 'Ragazzi',
  R14: 'Ragazzi', R1: 'Ragazzi', R2: 'Ragazzi', J: 'Juniores', J1: 'Juniores', J2: 'Juniores', JU: 'Juniores', JUN: 'Juniores',
  C: 'Cadetti', C1: 'Cadetti', C2: 'Cadetti', CA: 'Cadetti', CAD: 'Cadetti', S: 'Seniores', SE: 'Seniores', SEN: 'Seniores',
};

/**
 * Propaganda (bambini, attività non agonistica): come nel Lazio, non si legge. Si riconosce dal titolo della
 * manifestazione o della gara, e dall'età (più giovani degli Esordienti B).
 */
export const PROPAGANDA = /propaganda|giovanissim|pulcin|cuccioli|esordienti\s*c\b|scuola\s+nuoto|non\s+agonist|promozional/i;

/** Categoria di una riga: quella della gara, o quella dell'atleta (sigla) se la gara ne mette insieme più di una. */
function categoriaRiga(evento, siglaCat) {
  const sesso = evento.sesso === 'F' ? 'Femmine' : 'Maschi';
  const generica = /^(assoluti|unica|open|tutte|categoria)\b|\(/i.test(evento.categoria);
  if (generica && NOMI_SIGLE[siglaCat]) return `${NOMI_SIGLE[siglaCat]} ${sesso}`;
  if (generica && /^M\d{2}$/.test(siglaCat)) return `Master ${siglaCat.slice(1)} ${sesso}`;
  return evento.categoria.replace(/^unica\s*\([^)]*\)\s*/i, 'Assoluti ').replace(/\s+/g, ' ').trim();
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
 * della diretta del Lazio (vedi live.js), senza batterie e corsie (la pagina non le ha); i parziali, se ci sono.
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
  let turnoCorrente = turno;
  // Una pagina può avere più turni (per esempio mattina e pomeriggio), ognuno con la sua intestazione
  // ("LARCIANO Domenica 13 Dicembre 2026 A.V. 08:00 - …") e le gare numerate da 1: il turno entra nell'id.
  let blocco = null;
  const blocchi = [];
  const date = new Set();
  let propagandaTurno = false;
  let ultimaRigaTitolo = '';
  let scartatePropaganda = 0;
  for (let celle of righe) {
    const unita = celle.join(' ').trim();
    const dc = leggiDataCitta(unita);
    if (dc) {
      if (!info) info = dc;
      date.add(dc.data);
      const ora = unita.match(/A\.?\s*V\.?\s*:?\s*(\d{1,2})[:.](\d{2})/i);
      blocco = { data: dc.data, ora: ora ? `${ora[1].padStart(2, '0')}${ora[2]}` : '', titolo: ultimaRigaTitolo };
      blocchi.push(blocco);
      propagandaTurno = PROPAGANDA.test(ultimaRigaTitolo);
      evento = null;
      continue;
    }
    const eTitolo = !/organizza|classifica gare|classifica\s+(per\s+)?societ|^pos\.?\s+societ|gesnuoto|turno\s+gare|iscritti|anno\s+agonistico|^\d{2,4}[A-Z]{2}(-|$)|start\s*list|^[-=_*~.\s]+$/i.test(unita)
      && /[a-zà-ú]{3}/i.test(unita) && !/\d'\d{2}[.,]\d{2}|\b\d{1,2}[.,]\d{2}\b/.test(unita)
      && !/^\d+\s*[aª°^]?\s*gara\b/i.test(unita) && !/base\s*:?\s*(25|50)\s*m/i.test(unita) && !celleDaTesto(unita);
    // (l'ultima riga "di titolo" prima dell'intestazione di un turno è il titolo di quel turno)
    if (eTitolo) ultimaRigaTitolo = unita;
    if (!info && !titolo && eTitolo) titolo = unita;
    // Classifica delle società (in fondo o in cima alla pagina): non sono atleti.
    if (/^\s*pos\.?\s+societ|classifica\s+(per\s+)?societ/i.test(unita)) {
      evento = null;
      continue;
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
      const chiaveTurno = blocco ? `${blocco.data.slice(5).replace('-', '')}${blocco.ora}` : turnoCorrente;
      evento = g ? { numero: Number(intest[1]), chiaveTurno, blocco, ...g } : null;
      if (evento && (propagandaTurno || PROPAGANDA.test(intest[2]))) {
        evento = null;
        scartatePropaganda++;
      }
      ultimaPosizione = 0;
      gruppo = 0;
      continue;
    }
    const turnoTesto = unita.match(/turno\s+gare\s+n\.?\s*ro\s*:?\s*(\d+)/i);
    if (turnoTesto) {
      turnoCorrente = `T${turnoTesto[1]}`;
      continue;
    }
    if (!evento) continue;
    // Passaggi sotto la riga dell'atleta (" 50m  0'28.44 ()   100m  1'01.03 (32'59) …"): i parziali.
    if (/^\d{2,4}\s*m\s+\d/i.test(unita)) {
      const ultima = uscita.at(-1);
      if (ultima && ultima.evento === evento && !evento.gara.staffetta && ultima.ms) {
        const distanza = Number(String(evento.gara.codice ?? '').match(/^\d+/)?.[0] ?? 0);
        for (const m of unita.matchAll(/(\d{2,4})\s*m\s+((?:\d{1,2}')?\d{1,2}[.,]\d{2})/gi)) {
          const metri = Number(m[1]);
          const tempo = inMs(m[2].replace(',', '.'));
          if (metri > 0 && tempo && (!distanza || metri < distanza) && !ultima.parziali.some((x) => x.m === metri)) {
            ultima.parziali.push({ m: metri, ms: tempo, p: null });
          }
        }
        ultima.parziali.sort((a, b) => a.m - b.m);
      }
      continue;
    }
    // Righe di testo (pagine delle città): si portano alla forma delle celle delle tabelle.
    if (celle.length === 1) {
      const daTesto = celleDaTesto(celle[0], evento.gara.staffetta);
      if (!daTesto) continue;
      celle = daTesto;
    }
    const primo = celle[0] ?? '';
    const pos = primo.match(/^(\d+)\s*\)?\.?$/);
    const sigla = primo.toUpperCase().replace(/[^A-Z]/g, '');
    const statoIniziale = STATI[sigla] ?? null;
    if (!pos && !statoIniziale) continue;
    // (righe dei frazionisti delle staffette, "1)NOME COGNOME": hanno meno celle e si saltano)
    if (celle.length < 3) continue;
    const posizione = pos ? Number(pos[1]) : null;
    if (posizione !== null) {
      // (a pari merito la posizione si ripete: non è una classifica nuova)
      if (posizione < ultimaPosizione) gruppo++;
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
    // Più giovani degli Esordienti B: propaganda, non si legge.
    const dataRiga = evento.blocco?.data ?? info?.data ?? null;
    if (anno && dataRiga && !evento.gara.staffetta && !categoriaPerEta(anno, evento.sesso === 'F' ? 'F' : 'M', stagioneDi(dataRiga))
      && Number(stagioneDi(dataRiga)) + 1 - anno < 19) {
      scartatePropaganda++;
      continue;
    }
    const nomeBello = nomeProprio(nome);
    const riga = {
      id: `${evento.chiaveTurno ? `${evento.chiaveTurno}-` : ''}${evento.numero}-${evento.gara.staffetta ? `${slug(societa)}-${posizione ?? sigla}` : `${slug(nomeBello)}-${anno ?? ''}`}`,
      categoria: categoriaRiga(evento, celle.sigla ?? ''),
      // (categoria presa dalla sigla dell'atleta: le posizioni ripartono per categoria, non per anno)
      daSigla: categoriaRiga(evento, celle.sigla ?? '') !== categoriaRiga(evento, ''),
      sesso: evento.sesso === 'X' ? 'M' : evento.sesso,
      gara: evento.gara,
      turno: turnoCorrente,
      batteria: 0,
      corsia: null,
      posizione,
      ms,
      stato,
      data: dataRiga,
      atleta: {
        chiave: evento.gara.staffetta ? null : chiaveAtleta(nomeBello, '', anno),
        nome: evento.gara.staffetta ? nomeProprio(societa) : nomeBello,
        anno: evento.gara.staffetta ? null : anno,
        naz: null,
        codice: null,
      },
      societa: String(societa ?? '').trim(),
      parziali: [],
      evento,
      gruppo,
      annoGruppo: anno,
    };
    const chiaveEvento = `${evento.chiaveTurno}|${evento.numero}`;
    if (!perEvento.has(chiaveEvento)) perEvento.set(chiaveEvento, []);
    perEvento.get(chiaveEvento).push(riga);
    riga.blocco = evento.blocco;
    uscita.push(riga);
  }
  // Classifiche divise per anno di nascita (le posizioni ripartono da 1): l'anno va nel nome della categoria.
  for (const righeEvento of perEvento.values()) {
    if (!righeEvento.some((r) => r.gruppo > 0)) continue;
    const annoDi = new Map();
    for (const r of righeEvento) if (!annoDi.has(r.gruppo) && r.annoGruppo) annoDi.set(r.gruppo, r.annoGruppo);
    // (l'anno dell'atleta, se c'è: i squalificati in fondo alla gara non sono dell'ultimo gruppo)
    for (const r of righeEvento) {
      if (!r.daSigla && (r.annoGruppo || annoDi.has(r.gruppo))) r.categoria = `${r.categoria} ${r.annoGruppo || annoDi.get(r.gruppo)}`;
    }
  }
  // Turni in ordine di orario: T1, T2… (solo da mostrare; nell'id c'è data e ora, che non cambiano).
  const ordineTurni = [...new Set(blocchi.map((b) => `${b.data}${b.ora}`))].sort();
  for (const r of uscita) {
    if (r.blocco && ordineTurni.length > 1) r.turno = `T${ordineTurni.indexOf(`${r.blocco.data}${r.blocco.ora}`) + 1}`;
    delete r.blocco;
    delete r.evento;
    delete r.daSigla;
    delete r.gruppo;
    delete r.annoGruppo;
  }
  // (titolo di un turno di propaganda: il nome della gara è quello di un altro turno, se c'è)
  if (PROPAGANDA.test(titolo)) titolo = blocchi.find((b) => b.titolo && !PROPAGANDA.test(b.titolo))?.titolo ?? titolo;
  // Pagine delle città: "COLLE VAL D'ELSA - CHRISTMAS CUP" (città, poi nome della gara).
  let citta = info?.citta ?? null;
  let nomeGara = titolo.replace(/\s+/g, ' ').trim();
  const diviso = nomeGara.match(/^(.+?)\s+-\s+(.+)$/);
  if (!citta && diviso) {
    citta = nomeProprio(diviso[1]);
    nomeGara = diviso[2];
  }
  const tutteLeDate = [...date].sort();
  return {
    titolo: nomeGara,
    citta,
    // (la data della pagina è quella del primo turno; "date" le ha tutte, per le gare su più giorni)
    data: tutteLeDate[0] ?? info?.data ?? null,
    date: tutteLeDate,
    vasca,
    crono,
    righe: uscita,
    // (la pagina si salta tutta solo se tutti i suoi turni sono di propaganda)
    propaganda: blocchi.length ? blocchi.every((b) => PROPAGANDA.test(b.titolo)) : PROPAGANDA.test(titolo),
    scartatePropaganda,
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
 * Pagine delle città da guardare: quelle scritte nel secret ("pagine", indirizzi interi o rispetto a "sito") e quelle
 * delle città che compaiono nell'elenco dei risultati ("elenco": i file dell'archivio si chiamano CITTA_AAAA_MM_GG_…,
 * e la pagina della città è "citta.htm" nel sito).
 */
export function pagineCandidate(fonti = {}, htmlElenco = '') {
  const sito = fonti.sito || (fonti.elenco ? new URL('/', fonti.elenco).href : null);
  const uscita = new Set();
  for (const p of fonti.pagine ?? []) {
    try {
      uscita.add(new URL(p, sito ?? undefined).href);
    } catch { /* indirizzo non valido: si salta */ }
  }
  // (l'elenco può essere anche la pagina di una città: allora è una pagina da guardare)
  if (fonti.elenco && /\.html?(\?|#|$)/i.test(fonti.elenco)) uscita.add(new URL(fonti.elenco).href);
  if (htmlElenco && sito) {
    const radice = new URL(sito);
    for (const l of collegamenti(htmlElenco, fonti.elenco)) {
      const citta = decodeURIComponent(l.url).match(/\/([A-Za-z]+)_20\d{2}_\d{2}_\d{2}_/)?.[1];
      if (citta) uscita.add(new URL(`${citta.toLowerCase()}.htm`, sito).href);
      // Pagine di città collegate direttamente ("collevaldelsa.htm", nella radice del sito).
      const u = new URL(l.url);
      if (u.host === radice.host && /^\/[a-z]+\.html?$/i.test(u.pathname)) uscita.add(u.href);
    }
  }
  return [...uscita];
}

/**
 * Gare toscane di oggi (e di ieri, per quelle su due giorni): si leggono le pagine delle città, si tengono quelle con
 * la data di oggi e si raggruppano per gara (stesso giorno e stesso titolo). Ogni gara ha una sede con le sue pagine.
 * L'id è quello della gara nel calendario nazionale, se si riconosce, così a gara finita la fonte nazionale non la
 * ripete.
 */
export async function gruppiToscana({
  fonti, scarica, oggi, ieri, calendario = [], log = console.log, maxPagine = 24,
}) {
  if (!fonti?.elenco && !fonti?.pagine?.length && !fonti?.sito) return [];
  const giorni = new Set([oggi, ieri].filter(Boolean));
  let elenco = '';
  if (fonti.elenco) {
    try {
      elenco = await scarica(fonti.elenco);
    } catch (e) {
      log(`Toscana: elenco non letto (${e.message}).`);
    }
  }
  const candidati = pagineCandidate(fonti, elenco).slice(0, maxPagine);
  const pagine = [];
  let propaganda = 0;
  for (const url of candidati) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const html = await scarica(url);
      const p = leggiPaginaToscana(html, { turno: turnoDi(url) });
      if (!p.date?.some((d) => giorni.has(d))) continue;
      if (p.propaganda) {
        propaganda++;
        continue;
      }
      pagine.push({ url, ...p });
    } catch (e) {
      // (sito che blocca o rallenta: ci si ferma subito, senza provare le altre pagine)
      if (e.ferma) break;
      log(`Toscana: una pagina non letta (${e.message}).`);
    }
  }
  if (propaganda) log(`Toscana: ${propaganda} pagine di propaganda saltate.`);
  const gare = new Map();
  for (const p of pagine) {
    const chiave = `${p.data}|${slug(p.titolo || p.citta || '')}`;
    if (!gare.has(chiave)) gare.set(chiave, { ...p, pagine: [] });
    gare.get(chiave).pagine.push(p.url);
  }
  return [...gare.values()].map((g) => {
    const fine = g.date?.at(-1) ?? g.data;
    const candidatiCal = calendario
      .filter((c) => c.dal <= g.data && c.al >= g.data && stessaCitta(c.luogo, g.citta))
      .map((c) => ({ c, punti: somiglianza(c.nome ?? '', g.titolo ?? '') }))
      .sort((x, y) => y.punti - x.punti);
    const c = candidatiCal[0]?.c;
    if (c && PROPAGANDA.test(c.nome ?? '')) return null;
    const nome = c?.nome ?? g.titolo ?? `Gara a ${g.citta}`;
    const id = c?.fid ? `n${c.fid}` : `t${g.data.replace(/-/g, '')}-${slug(nome).slice(0, 40).replace(/-+$/, '')}-${impronta(`${g.data}|${nome}`).slice(0, 6)}`;
    if (!c) log('Toscana: una gara non trovata nel calendario nazionale, uso i dati della pagina.');
    return {
      id,
      nome,
      luogo: c?.luogo ?? g.citta ?? '',
      dal: c?.dal && c.dal <= g.data ? c.dal : g.data,
      al: c?.al && c.al >= fine ? c.al : fine,
      vasca: c?.vasca ?? g.vasca ?? 25,
      regione: 'Toscana',
      tipo: 'tos',
      soloClassifica: true,
      sedi: [{
        sede: `tos${impronta(`${id}`).slice(0, 10)}`,
        piscina: g.citta ?? '',
        pagine: g.pagine,
        // (per riconoscere una pagina già riusata per un'altra gara: titolo e giorni di questa)
        titolo: g.titolo ?? '',
        dal: c?.dal && c.dal <= g.data ? c.dal : g.data,
        al: c?.al && c.al >= fine ? c.al : fine,
      }],
    };
  }).filter(Boolean);
}

/**
 * Come si scaricano le pagine della Toscana in un giro (Parte G della valutazione legale):
 * - ogni pagina al massimo una volta per giro (l'elenco delle gare e le classifiche servono due volte);
 * - un tentativo solo, niente richieste a raffica;
 * - se il sito blocca Cloro (403, 429, 503) o rallenta, la Toscana si ferma per quel giorno: non si aggira il
 *   blocco (niente altri indirizzi, niente programmi che si fingono un browser, niente proxy).
 */
export function lettoreToscana(scarica, { lento = 15_000, ora = () => Date.now() } = {}) {
  const pagine = new Map();
  const lettore = {
    blocco: null,
    richieste: 0,
    async scarica(url) {
      if (lettore.blocco) {
        const e = new Error('Toscana ferma per oggi');
        e.ferma = true;
        throw e;
      }
      if (pagine.has(url)) return pagine.get(url);
      const inizio = ora();
      lettore.richieste++;
      let corpo;
      try {
        corpo = await scarica(url, { tentativi: 1, timeout: 20 });
      } catch (e) {
        const codice = String(e.message).match(/Risposta (403|429|503)\b/)?.[1];
        if (codice) lettore.blocco = `risposta ${codice}`;
        else if (/curl 28\b/.test(e.message)) lettore.blocco = 'pagina troppo lenta';
        if (lettore.blocco) e.ferma = true;
        throw e;
      }
      if (ora() - inizio > lento) lettore.blocco = 'pagina troppo lenta';
      pagine.set(url, corpo);
      return corpo;
    },
  };
  return lettore;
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
    const p = leggiPaginaToscana(html, { turno: turnoDi(url) });
    // Le pagine si riusano alla gara dopo nella stessa città: una pagina che ora ha un'altra gara (titolo
    // senza niente in comune) non si legge, e delle righe si tengono solo quelle dei giorni di questa gara.
    if (sede.titolo && p.titolo && somiglianza(p.titolo, sede.titolo) < 0.5) continue;
    for (const r of p.righe) {
      if (sede.dal && r.data && (r.data < sede.dal || r.data > sede.al)) continue;
      if (viste.has(r.id)) continue;
      viste.add(r.id);
      righe.push(r);
    }
  }
  return { righe, firma: impronta(corpi.map((c) => c.html).join('\n')) };
}
