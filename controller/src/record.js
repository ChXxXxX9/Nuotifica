// Sezione Record: liste ufficiali dei record mondiali, europei e italiani (assoluti e di categoria).
// Regole della Legale (Parte E2, approvate da Christian il 29/11):
//  - solo i dati della lista: nome, nazionalità o società, gara, vasca, categoria, tempo, data, luogo;
//  - solo i record in vigore; niente Esordienti; nessuna classifica di chi ha più record;
//  - atleti stranieri solo nella lista (nessuna scheda); nascosti come "Atleta nascosto";
//  - etichetta su una scheda solo con lo stesso tempo, gara, vasca e data, e lo stesso nome;
//  - un tempo da record trovato in una gara è "in attesa di omologazione" finché non entra nella lista.
// Gli indirizzi delle liste non stanno nel codice: arrivano dal secret FONTI_RECORD ("indice": una pagina
// con il menu delle liste). Nei log solo numeri.
import {
  inMs, leggiGara, nomeProprio, piuGiorni, formatta,
} from './tempi.js';
import { chiaviRicerca, leggiAtletaItalia } from './dati-italia.js';
import { tokensAttivi } from './invio.js';
import { categoria as categoriaDi, stagioneDi, REGOLE_BASE } from './categorie.js';
import { comeData } from './firestore.js';

export const DOC_RECORD = 'record/attuali';
export const NOME_NASCOSTO = 'Atleta nascosto';
/** Ogni quanto si rileggono le liste (le liste ufficiali cambiano di rado; i tempi nuovi arrivano dalle gare). */
export const ORE_LETTURA = 6;
/** Un tempo da record che dopo tanti giorni non è entrato nella lista non è stato omologato: si toglie. */
export const GIORNI_ATTESA = 60;

export const TIPI = ['mondiale', 'europeo', 'italiano'];
export const CATEGORIE = ['assoluti', 'cadetti', 'juniores', 'ragazzi', 'ragazzi-14'];

const pulisci = (s = '') => String(s).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
  .replace(/&#0?39;|&rsquo;|&apos;/gi, "'")
  .replace(/&quot;/gi, '"')
  .replace(/&agrave;/gi, 'à')
  .replace(/&egrave;/gi, 'è')
  .replace(/&eacute;/gi, 'é')
  .replace(/&igrave;/gi, 'ì')
  .replace(/&ograve;/gi, 'ò')
  .replace(/&ugrave;/gi, 'ù')
  .replace(/&Agrave;/g, 'À')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/\s+/g, ' ')
  .trim();

/** Che lista è, dal testo del suo link nel menu e dalla cartella (vasca). null = da non usare. */
export function classificaLista(testo = '', gruppo = '') {
  const t = pulisci(testo).toLowerCase();
  const v = /25/.test(gruppo) ? 25 : /50/.test(gruppo) ? 50 : null;
  const sx = /femmin/.test(t) ? 'F' : /maschi/.test(t) ? 'M' : null;
  if (!v || !sx) return null;
  // Solo mondiali, europei e italiani (assoluti e categorie da Ragazzi in su); niente olimpici, trofei,
  // master, Esordienti.
  if (/olimpic|trofeo|settecolli|master|esordient|campionat|meeting|societ/.test(t)) return null;
  let tipo = null;
  let cat = 'assoluti';
  if (/mondial/.test(t)) tipo = 'mondiale';
  else if (/europe/.test(t)) tipo = 'europeo';
  else if (/assolut|italian/.test(t)) tipo = 'italiano';
  else if (/cadett/.test(t)) { tipo = 'italiano'; cat = 'cadetti'; }
  else if (/junior/.test(t)) { tipo = 'italiano'; cat = 'juniores'; }
  else if (/ragazz/.test(t)) { tipo = 'italiano'; cat = /14/.test(t) ? 'ragazzi-14' : 'ragazzi'; }
  if (!tipo) return null;
  if (tipo !== 'italiano' && /junior|giovan/.test(t)) return null; // (giovanili internazionali: non previsti)
  return { tipo, cat, sx, v };
}

/** Le liste di record nel menu della pagina indice: [{ url, tipo, cat, sx, v, testo }]. */
export function listeDalMenu(html, indice) {
  const base = new URL(indice);
  const cartella = `${base.pathname.split('/').slice(0, -2).join('/')}/`;
  const liste = new Map();
  for (const m of String(html).matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    let url;
    try { url = new URL(m[1], base); } catch { continue; }
    if (url.host !== base.host || !url.pathname.startsWith(cartella) || !/\.html?$/.test(url.pathname)) continue;
    const gruppo = url.pathname.slice(cartella.length).split('/')[0];
    const tipo = classificaLista(m[2], gruppo);
    if (!tipo) continue;
    const chiave = `${tipo.tipo}-${tipo.cat}-${tipo.sx}-${tipo.v}`;
    if (!liste.has(chiave)) liste.set(chiave, { url: url.href, ...tipo, testo: pulisci(m[2]) });
  }
  return [...liste.values()];
}

/** "05/12/2014" → "2014-12-05". */
export function dataIso(testo = '') {
  const m = String(testo).match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (!m) return null;
  let anno = Number(m[3]);
  if (anno < 100) anno += anno > 50 ? 1900 : 2000;
  return `${anno}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
}

/** "Marco ORSI (ITA)" → { n: "Marco Orsi", cognome: "Orsi", nome: "Marco", naz: "ITA" }. */
export function leggiNome(testo = '') {
  let t = pulisci(testo);
  let naz = null;
  const mNaz = t.match(/\(([A-Z]{3})\)\s*$/) ?? t.match(/\s([A-Z]{3})$/);
  if (mNaz && /\(/.test(mNaz[0])) {
    naz = mNaz[1];
    t = t.slice(0, mNaz.index).trim();
  }
  const parole = t.split(' ').filter(Boolean);
  // Il cognome è scritto in maiuscolo (es. "Marco ORSI", "Carlos D'AMBROSIO").
  const maiuscola = (p) => /\p{L}/u.test(p) && p === p.toLocaleUpperCase('it') && p.replace(/[^\p{L}]/gu, '').length > 1;
  const cognome = parole.filter(maiuscola);
  const nome = parole.filter((p) => !maiuscola(p));
  const proprio = (x) => nomeProprio(x.join(' '));
  // Nomi che non si leggono così (per esempio "Emma McKEON"): si tengono come sono scritti.
  if (!cognome.length || !nome.length) return { n: t, cognome: null, nome: null, naz };
  return { n: `${proprio(nome)} ${proprio(cognome)}`, cognome: proprio(cognome), nome: proprio(nome), naz };
}

/**
 * Righe di una lista: tabelle HTML con intestazione (Specialità / Gara, Atleta, Tempo, Data, Luogo e, se c'è,
 * Società o Nazione). Le tabelle dei record di società (dopo una riga "Società") non si usano.
 */
export function righeLista(html) {
  const righe = [];
  for (const t of String(html).matchAll(/<table[\s\S]*?<\/table>/gi)) {
    let colonne = null;
    let fermo = false;
    let garaPrima = null;
    for (const r of t[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
      const celle = [...r[0].matchAll(/<t([hd])[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => pulisci(c[2]));
      if (!celle.length) continue;
      const basse = celle.map((c) => c.toLowerCase());
      if (basse.some((c) => /^specialit|^gara$|^evento$/.test(c)) && basse.some((c) => /^tempo/.test(c))) {
        colonne = {
          gara: basse.findIndex((c) => /^specialit|^gara$|^evento$/.test(c)),
          atleta: basse.findIndex((c) => /^atlet|^nome|^nuotat/.test(c)),
          tempo: basse.findIndex((c) => /^tempo/.test(c)),
          data: basse.findIndex((c) => /^data/.test(c)),
          luogo: basse.findIndex((c) => /^luogo|^citt|^localit|^sede/.test(c)),
          soc: basse.findIndex((c) => /^societ/.test(c)),
          naz: basse.findIndex((c) => /^naz|^paese/.test(c)),
        };
        fermo = false;
        continue;
      }
      if (celle.length === 1 || (basse[0] && /^societ/.test(basse[0]) && celle.filter(Boolean).length === 1)) {
        if (/societ/.test(basse[0])) fermo = true;
        continue;
      }
      if (!colonne || fermo) continue;
      const testoGara = celle[colonne.gara] ?? '';
      // Staffette miste (M/F): non hanno un sesso solo, si lasciano fuori.
      if (/m\s*\/\s*f|mist[ae]\s+m\/?f|mixed/i.test(testoGara)) { garaPrima = null; continue; }
      // Riga senza gara: record eguagliato, stessa gara della riga sopra.
      const gara = testoGara ? leggiGara(testoGara) : garaPrima;
      garaPrima = gara;
      const ms = inMs(String(celle[colonne.tempo] ?? '').replace(/,/g, '.'));
      const d = dataIso(celle[colonne.data] ?? '');
      if (!gara || !ms || !d) continue;
      const atleta = celle[colonne.atleta] ?? '';
      const nome = gara.staffetta ? { n: pulisci(atleta), naz: null } : leggiNome(atleta);
      righe.push({
        c: gara.codice,
        staffetta: Boolean(gara.staffetta),
        t: ms,
        d,
        l: celle[colonne.luogo] ?? '',
        ...nome,
        ...(colonne.soc >= 0 && celle[colonne.soc] ? { s: celle[colonne.soc] } : {}),
        ...(colonne.naz >= 0 && celle[colonne.naz] ? { naz: celle[colonne.naz] } : {}),
      });
    }
  }
  return righe;
}

const STILI_JSON = {
  freestyle: 'SL', backstroke: 'DO', breaststroke: 'RA', butterfly: 'FA', medley: 'MI', 'freestyle relay': 'SL', 'medley relay': 'MI',
};

/**
 * Righe di una lista in JSON (liste internazionali): solo i record ratificati (recordStatus 2) e solo i dati
 * della regola 1: nome, nazionalità, gara, tempo, data, luogo.
 */
export function righeJson(dati) {
  const elenco = typeof dati === 'string' ? JSON.parse(dati) : dati;
  const righe = [];
  for (const x of elenco?.records ?? []) {
    if (Number(x.recordStatus) !== 2) continue; // in attesa di ratifica: non ancora nella lista ufficiale
    const gruppo = String(x.disciplineGroup ?? '').toLowerCase();
    const stile = STILI_JSON[gruppo];
    const staffetta = Boolean(x.isRelay) || gruppo.includes('relay');
    const c = staffetta ? `${String(x.disciplineName ?? '').toLowerCase()}${stile}` : `${Number(x.disciplineDistance)}${stile}`;
    const t = inMs(String(x.timeFormatted ?? '').replace(/^0(\d:)/, '$1'));
    const d = String(x.date ?? '').slice(0, 10);
    if (!stile || !t || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^(4x)?\d+(SL|DO|RA|FA|MI)$/.test(c)) continue;
    const nome = staffetta ? { n: String(x.fullName ?? x.nationalityName ?? '') } : leggiNome(`${x.preferredFirstName ?? ''} ${x.preferredLastName ?? ''}`);
    righe.push({
      c, staffetta, t, d, l: String(x.city ?? ''), ...nome, naz: x.nationalityCode ?? null,
    });
  }
  return righe;
}

/** Identificativo di un record: tipo, categoria, vasca, sesso e gara (un record in vigore per ognuno). */
export const idRecord = (r) => `${r.tipo}-${r.cat}-${r.v}-${r.sx}-${r.c}`;

/** Come si legge un nome per confrontarlo (senza accenti, maiuscole, apostrofi). */
export const nomeConfronto = (n = '') => String(n).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z ]+/g, ' ')
  .split(' ')
  .filter(Boolean)
  .sort()
  .join(' ');

/**
 * Nuovo elenco dei record in vigore, dalle liste lette. Ricorda quando ogni record è comparso la prima volta
 * (per "NUOVO" per 5 giorni) e toglie i tempi in attesa che sono entrati nella lista o sono scaduti.
 * `nascosti`: nomi (forma di nomeConfronto) degli atleti nascosti, che compaiono come "Atleta nascosto".
 */
export function aggiornaElenco({ prima, letti, oggi, nascosti = new Set() }) {
  // Stesso record di prima = stessa gara, categoria, tempo e data (gli ex aequo hanno date diverse).
  const chiave = (x) => `${idRecord(x)}|${x.t}|${x.d}`;
  const vecchi = new Map((prima?.r ?? []).map((r) => [chiave(r), r]));
  const primaLettura = !prima?.r?.length;
  // Una lista letta per la prima volta (per esempio una lista nuova) non ha record "nuovi".
  const lista = (x) => `${x.tipo}-${x.cat}-${x.sx}-${x.v}`;
  const listeNote = new Set((prima?.r ?? []).map(lista));
  const r = [];
  for (const x of letti) {
    const v = vecchi.get(chiave(x));
    // Visto la prima volta: alla prima lettura di tutte le liste vale la data del record, così i record
    // vecchi non sembrano nuovi.
    const visto = v ? v.visto : primaLettura || !listeNote.has(lista(x)) ? x.d : oggi;
    const nascosto = !x.staffetta && nascosti.has(nomeConfronto(x.n));
    r.push({
      id: idRecord(x),
      tipo: x.tipo,
      cat: x.cat,
      v: x.v,
      sx: x.sx,
      c: x.c,
      t: x.t,
      d: x.d,
      l: x.l,
      n: nascosto ? NOME_NASCOSTO : x.n,
      ...(nascosto ? { nascosto: true } : {}),
      ...(x.staffetta ? { st: true } : {}),
      ...(!nascosto && x.naz ? { naz: x.naz } : {}),
      ...(!nascosto && x.s ? { s: x.s } : {}),
      ...(v?.k && !nascosto ? { k: v.k } : {}),
      ...(v?.kp && !nascosto ? { kp: v.kp } : {}),
      visto,
    });
  }
  const attesa = (prima?.attesa ?? []).filter((a) => !fuoriAttesa(a, r, oggi));
  return { r, attesa, nuovi: primaLettura ? [] : r.filter((x) => x.visto === oggi && !vecchi.has(chiave(x)) && recente(x)) };
}

/** "NUOVO" (e notifica) solo per un record di poco prima: entrato nella lista entro 60 giorni dalla gara. */
export const recente = (x) => Boolean(x.visto) && x.d >= piuGiorni(x.visto, -GIORNI_ATTESA);

/** Un tempo in attesa esce quando entra nella lista (o un record uguale o migliore, più recente), o scade. */
export function fuoriAttesa(a, record, oggi) {
  const entrato = record.some((x) => x.id === a.id && (x.t < a.t || (x.t === a.t && x.d >= a.d)));
  // Un tempo troppo più veloce del record non è un record: è un errore nei dati della gara.
  const impossibile = record.some((x) => x.id === a.id && !plausibile(a.t, x.t));
  return entrato || impossibile || a.d < piuGiorni(oggi, -GIORNI_ATTESA);
}

/**
 * Un tempo che batte un record di più del 4% non è credibile (i record migliorano di pochi decimi): di solito
 * è un tempo sbagliato nei dati della gara (un passaggio, un tempo scritto male). Non diventa "in attesa".
 */
export const MARGINE_RECORD = 0.96;
export const plausibile = (t, record) => Number(t) >= Number(record) * MARGINE_RECORD;

/** Il record in vigore per un tempo nuotato in gara (per i tempi in attesa), per categoria dell'atleta. */
export function categorieRecord(anno, sesso, data, regole = REGOLE_BASE) {
  const cat = categoriaDi(anno, sesso, stagioneDi(data), regole);
  const elenco = ['assoluti'];
  if (/^ragazz/i.test(cat ?? '')) {
    elenco.push('ragazzi');
    // Ragazzi maschi di 14 anni (R14): hanno anche la loro lista.
    if (sesso === 'M' && Number(stagioneDi(data)) + 1 - Number(anno) === 14) elenco.push('ragazzi-14');
  } else if (/^junior/i.test(cat ?? '')) elenco.push('juniores');
  else if (/^cadett/i.test(cat ?? '')) elenco.push('cadetti');
  else if (/^esordient/i.test(cat ?? '')) return [];
  return elenco;
}

/**
 * Tempi da record nelle righe nuove di una gara: per ogni riga (individuale, con atleta non nascosto) i record
 * in vigore che quel tempo batte (o eguaglia). Restituisce le voci "in attesa di omologazione".
 */
export function tempiDaRecord({ righe, gara, record, regole = REGOLE_BASE }) {
  const perId = new Map((record ?? []).map((r) => [r.id, r]));
  const trovati = [];
  for (const { riga: x, uscita } of righe) {
    if (!x.ms || x.gara.staffetta || !uscita.k) continue;
    const data = x.data ?? gara.dal;
    const cats = categorieRecord(x.atleta.anno, x.sesso, data, regole);
    for (const tipo of TIPI) {
      for (const cat of tipo === 'italiano' ? cats : ['assoluti']) {
        if (!cats.length) continue;
        const id = idRecord({ tipo, cat, v: Number(gara.vasca), sx: x.sesso, c: x.gara.codice });
        const rec = perId.get(id);
        if (!rec || x.ms > rec.t || (rec.d >= data && x.ms === rec.t) || !plausibile(x.ms, rec.t)) continue;
        trovati.push({
          id, tipo, cat, v: Number(gara.vasca), sx: x.sesso, c: x.gara.codice, t: x.ms, d: data,
          l: gara.luogo ?? '', n: x.atleta.nome, k: uscita.k, g: gara.id,
        });
      }
    }
  }
  return trovati;
}

/** Unisce i tempi in attesa nuovi a quelli che c'erano (per ogni record il più veloce, poi il primo). */
export function unisciAttesa(prima = [], nuovi = []) {
  const per = new Map();
  for (const a of [...prima, ...nuovi]) {
    const chiave = `${a.id}|${a.k}|${a.t}|${a.d}`;
    if (!per.has(chiave)) per.set(chiave, a);
  }
  // Per ogni record si tiene solo il tempo più veloce (a parità, il primo nuotato).
  const migliori = new Map();
  for (const a of per.values()) {
    const m = migliori.get(a.id);
    if (!m || a.t < m.t || (a.t === m.t && a.d < m.d)) migliori.set(a.id, a);
  }
  return [...migliori.values()];
}

export const documentoRecord = ({ r, attesa, adesso, letto }) => ({
  r, attesa, aggiornato: comeData(adesso), ...(letto ? { letto } : {}),
});

// ---------- giro del controllore ----------

/** Nome intero di un record (Appendice 7), come nell'app. */
export function nomeRecord(r) {
  const NOMI = {
    cadetti: 'Cadetti', juniores: 'Juniores', ragazzi: 'Ragazzi', 'ragazzi-14': 'Ragazzi 14 anni',
  };
  if (r.tipo === 'mondiale') return 'Record mondiale';
  if (r.tipo === 'europeo') return 'Record europeo';
  return NOMI[r.cat] ? `Record italiano ${NOMI[r.cat]}` : 'Record italiano';
}

/**
 * Abbinamento sicuro di un record a un atleta di Cloro (regola 4): stesso nome (indice di ricerca) e, nei suoi
 * tempi di tutta Italia, lo stesso tempo nella stessa gara, vasca e data. Solo se c'è un atleta solo così.
 */
export async function abbinaAtleta({ rtdb, record: r, leggiAtleta }) {
  const [chiave] = chiaviRicerca(r.n);
  if (!chiave) return null;
  const voci = await rtdb.leggi('c', {
    orderBy: '"$key"', startAt: JSON.stringify(`${chiave}~`), endAt: JSON.stringify(`${chiave}~`), limitToFirst: 12,
  }).catch(() => null);
  const chiavi = [...new Set(Object.keys(voci ?? {}).map((x) => x.split('~')[1]).filter(Boolean))];
  const trovati = [];
  for (const k of chiavi) {
    // eslint-disable-next-line no-await-in-loop
    const a = await leggiAtleta(k);
    if (!a || nomeConfronto(a.n) !== nomeConfronto(r.n)) continue;
    if ((a.r ?? []).some((x) => x.c === r.c && Number(x.v) === Number(r.v) && Number(x.t) === Number(r.t) && x.d === r.d)) trovati.push(k);
  }
  return trovati.length === 1 ? trovati[0] : null;
}

/** Notifica di un record nuovo nella lista ufficiale, a chi segue l'atleta (regola 8). */
export function messaggioRecord(r, sito) {
  return {
    titolo: `${r.n.split(' ')[0]}: ${nomeRecord(r)}`,
    corpo: [`${leggiGara(r.c)?.breve ?? r.c} in ${formatta(r.t)}`, r.l].filter(Boolean).join(' · ').slice(0, 180),
    url: `${sito}/#/atleta/${encodeURIComponent(r.k)}`,
    tag: `record-${r.id}`,
  };
}

/**
 * Giro dei record: ogni ORE_LETTURA ore rilegge le liste dal menu della pagina indice (secret FONTI_RECORD),
 * aggiorna record/attuali, abbina gli atleti di Cloro e avvisa chi li segue dei record nuovi.
 */
export async function giroRecord({
  db, rtdb, fonti, scarica, invio, sito, adesso = new Date().toISOString(), log = console.log,
  eNascosto = () => false, nomiNascosti = [], forza = false, pausa = 700,
}) {
  if (!fonti?.indice) return { saltato: 'senza fonte' };
  const prima = await db.leggi(DOC_RECORD);
  const letto = prima?.letto ? Date.parse(prima.letto) : 0;
  if (!forza && letto && Date.parse(adesso) - letto < ORE_LETTURA * 3_600_000) return { saltato: 'letto da poco' };

  const indice = await scarica(fonti.indice);
  const liste = listeDalMenu(indice, fonti.indice);
  if (!liste.length) throw new Error('nessuna lista dei record nel menu');
  const letti = [];
  let nonLette = 0;
  for (const l of liste) {
    let righe = null;
    try {
      // eslint-disable-next-line no-await-in-loop
      righe = righeLista(l.url === fonti.indice ? indice : await scarica(l.url));
    } catch { /* lista non letta: restano i record di prima */ }
    const stessa = (x) => x.tipo === l.tipo && x.cat === l.cat && x.sx === l.sx && Number(x.v) === l.v;
    if (!righe?.length) {
      nonLette++;
      letti.push(...(prima?.r ?? []).filter(stessa).map((x) => ({ ...x, staffetta: Boolean(x.st) })));
    } else {
      letti.push(...righe.map((x) => ({
        ...x, tipo: l.tipo, cat: l.cat, sx: l.sx, v: l.v,
      })));
    }
    // eslint-disable-next-line no-await-in-loop
    if (pausa) await new Promise((ok) => { setTimeout(ok, pausa); });
  }
  // Liste in JSON (internazionali, per ora la vasca da 25): solo quelle che il menu non ha già.
  for (const l of fonti.json ?? []) {
    const lista = {
      tipo: l.tipo, cat: 'assoluti', sx: l.sx, v: Number(l.v),
    };
    if (!TIPI.includes(lista.tipo) || !['M', 'F'].includes(lista.sx) || ![25, 50].includes(lista.v)) continue;
    if (liste.some((x) => x.tipo === lista.tipo && x.cat === 'assoluti' && x.sx === lista.sx && x.v === lista.v)) continue;
    let righe = null;
    try {
      // eslint-disable-next-line no-await-in-loop
      righe = righeJson(await scarica(l.url));
    } catch { /* non letta */ }
    const stessa = (x) => x.tipo === lista.tipo && x.cat === 'assoluti' && x.sx === lista.sx && Number(x.v) === lista.v;
    if (!righe?.length) {
      nonLette++;
      letti.push(...(prima?.r ?? []).filter(stessa).map((x) => ({ ...x, staffetta: Boolean(x.st) })));
    } else letti.push(...righe.map((x) => ({ ...x, ...lista })));
    liste.push({ ...lista, json: true });
  }
  const oggi = adesso.slice(0, 10);
  const nascosti = new Set(nomiNascosti.map(nomeConfronto));
  const { r, attesa, nuovi } = aggiornaElenco({ prima, letti, oggi, nascosti });

  // Abbinamenti sicuri agli atleti di Cloro (pochi per giro; quelli già provati non si riprovano).
  let abbinati = 0;
  let provati = 0;
  if (rtdb) {
    const cache = new Map();
    const leggiAtleta = async (k) => {
      if (!cache.has(k)) cache.set(k, leggiAtletaItalia(await rtdb.leggi(`a/${k}`).catch(() => null)));
      return cache.get(k);
    };
    for (const x of r) {
      // Chi non è stato abbinato si riprova dopo una settimana (i dati di tutta Italia si aggiornano).
      if (x.k || (x.kp && String(x.kp) > piuGiorni(oggi, -7)) || x.st || x.nascosto || provati >= 120) continue;
      provati++;
      // eslint-disable-next-line no-await-in-loop
      const k = await abbinaAtleta({ rtdb, record: x, leggiAtleta });
      if (k && !eNascosto(k)) {
        x.k = k;
        abbinati++;
      } else x.kp = oggi;
    }
  }
  for (const x of r) if (x.k && eNascosto(x.k)) delete x.k;
  const attesaOk = attesa.filter((a) => !eNascosto(a.k));

  await db.scrivi(DOC_RECORD, documentoRecord({
    r, attesa: attesaOk, adesso, letto: adesso,
  }));

  // Record nuovi nella lista: notifica solo a chi segue l'atleta (se è un atleta di Cloro).
  let push = 0;
  const daAvvisare = nuovi.filter((x) => x.k && !x.nascosto && !eNascosto(x.k));
  if (daAvvisare.length && invio) {
    const utenti = await db.contieneUno('users', 'seguiti', [...new Set(daAvvisare.map((x) => x.k))]);
    for (const u of utenti) {
      if (u.pushOn === false) continue;
      const loro = daAvvisare.filter((x) => u.seguiti?.includes(x.k)).slice(0, 3);
      for (const token of tokensAttivi(u)) {
        for (const x of loro) {
          // eslint-disable-next-line no-await-in-loop
          if ((await invio.push(token, messaggioRecord(x, sito))) === 'ok') push++;
        }
      }
    }
  }
  const esito = {
    liste: liste.length, nonLette, record: r.length, nuovi: nuovi.length, attesa: attesaOk.length, abbinati, provati, push,
  };
  log(`Record: ${JSON.stringify(esito)}`);
  return esito;
}
