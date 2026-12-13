// Copia di public/js/brema.js (tenere uguali).
// Coppa Brema (campionato a squadre, fase regionale del Lazio): punti dalle tabelle caricate in Admin e
// classifiche con le regole del regolamento federale. Usato sia dall'app sia dal controllore (copia in
// controller/src/brema.js: tenere uguali). Solo tempi ufficiali, così come arrivano: Cloro non aggiunge niente.

/** Le 15 gare per settore: 13 individuali più le staffette 4x100 mista e 4x100 stile libero. */
export const PROGRAMMA = {
  M: ['50SL', '100SL', '200SL', '400SL', '1500SL', '100DO', '200DO', '100RA', '200RA', '100FA', '200FA', '200MI', '400MI', '4x100MI', '4x100SL'],
  F: ['50SL', '100SL', '200SL', '400SL', '800SL', '100DO', '200DO', '100RA', '200RA', '100FA', '200FA', '200MI', '400MI', '4x100MI', '4x100SL'],
};
export const MAX_GARE_ATLETA = 4;
export const MAX_ATLETI_SETTORE = 10;
export const SOGLIA = 300;
// Una squadra deve coprire almeno i 4/5 delle gare in programma (12 su 15).
export const GARE_MINIME = 12;

const NOMI_STILI = { SL: 'stile libero', DO: 'dorso', RA: 'rana', FA: 'farfalla', MI: 'misti' };
const BREVI_STILI = { SL: 'SL', DO: 'DO', RA: 'RA', FA: 'FA', MI: 'MI' };
/** "4x100MI" -> "4x100 misti", "200FA" -> "200 farfalla". */
export const nomeGaraBrema = (c, breve = false) => {
  const m = String(c).match(/^(\dx)?(\d+)([A-Z]{2})$/);
  if (!m) return c;
  const st = (breve ? BREVI_STILI : NOMI_STILI)[m[3]] ?? m[3];
  return `${m[1] ?? ''}${m[2]} ${m[1] && m[3] === 'MI' && !breve ? 'mista' : st}`;
};

/** "1'02"35", "1:02.35", "62.35", "26.50" o millisecondi -> millisecondi (null se non è un tempo). */
export function tempoMs(v) {
  if (typeof v === 'number') return v > 0 ? Math.round(v) : null;
  const t = String(v ?? '').trim().replace(/\s+/g, '').replace(/[’′]/g, "'").replace(/[″“”]/g, '"');
  const m = t.match(/^(?:(\d{1,2})[':])?(\d{1,2})[."',](\d{1,2})$/);
  if (!m) return null;
  const ms = ((Number(m[1] ?? 0) * 60) + Number(m[2])) * 1000 + Number(m[3].padEnd(2, '0')) * 10;
  return ms > 0 ? ms : null;
}

/**
 * Tabelle caricate in Admin (JSON). Per ogni settore (M, F) e gara, una delle due forme:
 *  - "tabella": [[tempo, punti], …] — con quel tempo o meno si prendono quei punti (a scalini; con
 *    "interpola": true i punti tra due righe si calcolano in proporzione);
 *  - { "base": tempo } — punti = 1000 × (base / tempo)³, troncati (come i punti World Aquatics), senza tetto a
 *    1000 (con "massimo": 1150 in cima al file, il tetto è 1150).
 * Restituisce { tabelle, errori }: le tabelle sono pronte per puntiTabella().
 */
export function leggiTabelle(dati) {
  const errori = [];
  let d = dati;
  if (typeof d === 'string') {
    try { d = JSON.parse(d); } catch { return { tabelle: null, errori: ['Il file non è un JSON valido.'] }; }
  }
  if (!d || typeof d !== 'object' || !d.gare) return { tabelle: null, errori: ['Manca "gare" (i settori M e F con le loro gare).'] };
  const tabelle = {
    nome: String(d.nome ?? 'Tabelle Coppa Brema').slice(0, 80),
    soglia: Number.isFinite(Number(d.soglia)) ? Number(d.soglia) : SOGLIA,
    // Tetto facoltativo (per esempio 1150, dove finisce la tabella stampata): senza, nessun tetto.
    ...(Number(d.massimo) > 0 ? { massimo: Number(d.massimo) } : {}),
    interpola: d.interpola === true,
    gare: { M: {}, F: {} },
  };
  for (const sx of ['M', 'F']) {
    for (const [codice, v] of Object.entries(d.gare?.[sx] ?? {})) {
      const c = String(codice).replace(/X/, 'x');
      if (!PROGRAMMA[sx].includes(c)) {
        errori.push(`${sx} ${codice}: non è una gara della Brema.`);
        continue;
      }
      if (Array.isArray(v) || Array.isArray(v?.tabella)) {
        const righe = (Array.isArray(v) ? v : v.tabella)
          .map((r) => [tempoMs(r?.[0]), Number(r?.[1])])
          .filter(([t, p]) => t && Number.isFinite(p))
          .sort((a, b) => a[0] - b[0]);
        if (!righe.length) { errori.push(`${sx} ${c}: tabella vuota o con tempi non validi.`); continue; }
        tabelle.gare[sx][c] = { righe };
      } else if (v && typeof v === 'object' && tempoMs(v.base)) {
        tabelle.gare[sx][c] = { base: tempoMs(v.base), esponente: Number(v.esponente) || 3 };
      } else {
        errori.push(`${sx} ${c}: serve "tabella" o "base".`);
      }
    }
    const mancano = PROGRAMMA[sx].filter((c) => !tabelle.gare[sx][c]);
    if (mancano.length) errori.push(`${sx}: mancano ${mancano.join(', ')}.`);
  }
  return { tabelle, errori };
}

/** Punti di tabella di un tempo (prima della soglia e delle squalifiche). 0 se la gara non ha tabella. */
export function puntiTabella(tabelle, sesso, codice, ms) {
  const g = tabelle?.gare?.[sesso === 'F' ? 'F' : 'M']?.[codice];
  if (!g || !ms) return 0;
  if (g.base) {
    // 1000 × (base / tempo)³ troncato, con i numeri interi (millisecondi): esatto, nessun errore di virgola
    // (con i decimali del computer un punteggio intero come 512 può uscire 511,9999… e diventare 511).
    const p = g.esponente === 3
      ? Number((1000n * BigInt(g.base) ** 3n) / BigInt(Math.round(ms)) ** 3n)
      : Math.floor(1000 * ((g.base / ms) ** g.esponente));
    return tabelle.massimo ? Math.min(p, tabelle.massimo) : p;
  }
  const r = g.righe;
  // La riga più veloce che il tempo rispetta (tempo uguale o migliore).
  const i = r.findIndex(([t]) => ms <= t);
  if (i < 0) return 0;
  if (!tabelle.interpola || i === 0) return Math.round(r[i][1]);
  const [t0, p0] = r[i - 1];
  const [t1, p1] = r[i];
  return Math.round(p1 + ((p0 - p1) * (t1 - ms)) / (t1 - t0));
}

/** Punti Brema di un tempo: sotto la soglia valgono 0. */
export function puntiBrema(tabelle, sesso, codice, ms) {
  const p = puntiTabella(tabelle, sesso, codice, ms);
  return p >= (tabelle?.soglia ?? SOGLIA) ? p : 0;
}

// Non partiti e fuori gara non entrano nella classifica.
const NON_PARTITI = /^(assente|non partito|ritirato|fuori gara|non classificato|ass|np|rit|fg|nc)$/i;
const eSquadra = (s) => String(s ?? '').trim().toLowerCase();

/**
 * Classifica della Brema dalle righe della gara (tutti i concentramenti).
 * righe: { sede, sx, c, staffetta, t, x, k, n, s, y, cat, idx }  (x = stato, per esempio "Squalificato").
 * Regole (regolamento federale): soglia dei 300 punti; un atleta per gara e per società (oltre, conta il
 * peggiore); al massimo 4 gare individuali per atleta (oltre, contano le 4 peggiori); al massimo 10 atleti
 * per settore (oltre, contano i 10 con meno punti); squalifica: la diretta non dice se tecnica (metà dei
 * punti) o falsa partenza (300 punti), quindi vale 0 con la nota; spareggio: 4x100 mista, poi 4x100 SL.
 */
export function calcolaBrema({ righe, tabelle }) {
  const prestazioni = [];
  for (const r of righe) {
    if (!r || !PROGRAMMA[r.sx]?.includes(r.c)) continue;
    if ((!r.t && !r.x) || (r.x && NON_PARTITI.test(r.x))) continue;
    const base = r.t ? puntiTabella(tabelle, r.sx, r.c, r.t) : 0;
    let punti = 0;
    let nota = '';
    if (r.t && !r.x) {
      punti = base >= tabelle.soglia ? base : 0;
      if (!punti) nota = 'sotto';
    } else {
      nota = 'squalifica';
    }
    prestazioni.push({ ...r, base, punti, conta: true, motivo: nota });
  }

  // Per società e settore.
  const gruppi = new Map();
  for (const p of prestazioni) {
    const chiave = `${p.sx}|${eSquadra(p.s)}`;
    if (!gruppi.has(chiave)) gruppi.set(chiave, []);
    gruppi.get(chiave).push(p);
  }
  const squadre = { M: [], F: [] };
  for (const [, ps] of gruppi) {
    const ind = ps.filter((p) => !p.staffetta);
    const staff = ps.filter((p) => p.staffetta);
    // Al massimo 4 gare individuali per atleta: oltre, contano le 4 peggiori.
    const perAtleta = new Map();
    for (const p of ind) {
      const a = p.k || `${p.n}|${p.y ?? ''}`;
      if (!perAtleta.has(a)) perAtleta.set(a, []);
      perAtleta.get(a).push(p);
    }
    for (const lista of perAtleta.values()) {
      if (lista.length <= MAX_GARE_ATLETA) continue;
      lista.sort((a, b) => a.punti - b.punti).slice(MAX_GARE_ATLETA).forEach((p) => { p.conta = false; p.motivo = 'oltre4'; });
    }
    // Un atleta per gara: se la società ne ha di più, conta il peggiore.
    const perGara = new Map();
    for (const p of [...ind, ...staff]) {
      if (!p.conta) continue;
      if (!perGara.has(p.c)) perGara.set(p.c, []);
      perGara.get(p.c).push(p);
    }
    for (const lista of perGara.values()) {
      if (lista.length <= 1) continue;
      lista.sort((a, b) => a.punti - b.punti).slice(1).forEach((p) => { p.conta = false; p.motivo = 'doppio'; });
    }
    // Al massimo 10 atleti per settore: oltre, contano i 10 con meno punti.
    const totali = [...perAtleta.entries()].map(([a, l]) => [a, l.filter((p) => p.conta).reduce((t, p) => t + p.punti, 0)]);
    if (totali.length > MAX_ATLETI_SETTORE) {
      const fuori = new Set(totali.sort((a, b) => a[1] - b[1]).slice(MAX_ATLETI_SETTORE).map(([a]) => a));
      for (const [a, l] of perAtleta) if (fuori.has(a)) l.forEach((p) => { if (p.conta) { p.conta = false; p.motivo = 'oltre10'; } });
    }
    const contate = ps.filter((p) => p.conta);
    const punti = contate.reduce((t, p) => t + p.punti, 0);
    const staffetta = (c) => contate.find((p) => p.c === c)?.punti ?? 0;
    const sedi = [...new Set(ps.map((p) => p.sede))];
    squadre[ps[0].sx].push({
      s: ps[0].s,
      sede: sedi[0] ?? '',
      punti,
      mi: staffetta('4x100MI'),
      sl: staffetta('4x100SL'),
      gare: new Set(ps.map((p) => p.c)).size,
      atleti: perAtleta.size,
      ...(new Set(ps.map((p) => p.c)).size < GARE_MINIME ? { incompleta: true } : {}),
      // Una squalifica di tipo non chiaro: il totale è "provvisorio" (Parte F8 della Legale).
      ...(contate.some((p) => p.motivo === 'squalifica') ? { provvisorio: true } : {}),
    });
  }
  for (const sx of ['M', 'F']) {
    squadre[sx].sort((a, b) => b.punti - a.punti || b.mi - a.mi || b.sl - a.sl || a.s.localeCompare(b.s));
  }
  return { prestazioni, squadre };
}

/** Posizioni con gli ex aequo (stesso valore = stessa posizione). */
export function conPosizioni(lista, valore) {
  let prima = null;
  let pos = 0;
  return lista.map((x, i) => {
    const v = valore(x);
    if (v !== prima) { pos = i + 1; prima = v; }
    return { ...x, pos };
  });
}

/** Squadre in ordine con lo spareggio (4x100 mista, poi 4x100 SL): posizione uguale solo se tutto è uguale. */
export function posizioniSquadre(lista) {
  return conPosizioni(lista, (x) => `${x.punti}|${x.mi}|${x.sl}`);
}

const pulito = (v) => String(v ?? '').replace(/\|/g, '/');

/**
 * Gare scelte in Admin per la Brema: può essere più di una (nel Lazio 2026 la diretta ne fa due, una per
 * giorno: 12/12 con un concentramento, 13/12 con due). Prima c'era una gara sola (`gara`).
 */
export function gareScelte(config) {
  if (Array.isArray(config?.gare)) return [...new Set(config.gare.filter((x) => typeof x === 'string' && x))];
  return config?.gara ? [config.gara] : [];
}

/**
 * Documento compatto per l'app (uno solo, letto una volta). Firestore non accetta liste dentro liste: ogni
 * prestazione è una riga di testo "sx|c|sede|k|n|s|y|t|x|punti|base|conta|motivo|cat"; le tabelle sono un JSON.
 * `gare`: [{ id, dal, sedi }] (le gare scelte, per i collegamenti ai concentramenti); `sedi`: tutti i
 * concentramenti; `gara`: la prima (per le versioni dell'app di prima).
 */
export function documentoBrema({
  calcolo, gara, gare, sedi, nome, adesso, tabelle,
}) {
  const elenco = gare?.length ? gare : [{ id: gara ?? '', dal: '', sedi: sedi ?? [] }];
  return {
    gara: elenco[0].id,
    gare: elenco.map((g) => ({ id: g.id, dal: g.dal ?? '', sedi: g.sedi ?? [] })),
    nome,
    sedi: sedi ?? [...new Set(elenco.flatMap((g) => g.sedi ?? []))],
    aggiornato: adesso,
    p: calcolo.prestazioni.map((p) => [p.sx, p.c, p.sede, p.k, p.n, p.s, p.y ?? '', p.t ?? '', p.x, p.punti, p.base, p.conta ? 1 : 0, p.motivo, p.cat].map(pulito).join('|')),
    squadre: calcolo.squadre,
    ...(tabelle ? { tab: JSON.stringify(tabelle) } : {}),
  };
}

/** Il contrario di documentoBrema per le prestazioni. */
export function leggiPrestazioni(doc) {
  return (doc?.p ?? []).map((riga) => {
    const [sx, c, sede, k, n, s, y, t, x, punti, base, conta, motivo, cat] = String(riga).split('|');
    return {
      sx, c, sede, k, n, s, y: Number(y) || null, t: Number(t) || null, x, punti: Number(punti) || 0, base: Number(base) || 0,
      conta: conta === '1', motivo, cat, staffetta: /^\dx/.test(c),
    };
  });
}

/**
 * Atleti con i loro punti (solo le gare individuali che contano per la squadra). Parte F4 della Legale: tutti,
 * Esordienti A compresi, con la posizione; fuori gli atleti nascosti (senza chiave, o nascosti dopo:
 * `nascosto(k)`) e chi ha 0 punti in tutto.
 */
export function classificaAtleti(prestazioni, nascosto = () => false) {
  const perAtleta = new Map();
  for (const p of prestazioni) {
    if (p.staffetta || !p.k || nascosto(p.k)) continue;
    const a = p.k;
    if (!perAtleta.has(a)) perAtleta.set(a, { k: p.k, n: p.n, s: p.s, y: p.y, sx: p.sx, sede: p.sede, cat: p.cat, punti: 0, gare: [] });
    const x = perAtleta.get(a);
    x.gare.push(p);
    if (p.conta) x.punti += p.punti;
  }
  return [...perAtleta.values()].filter((a) => a.punti > 0).sort((a, b) => b.punti - a.punti || a.n.localeCompare(b.n));
}

/**
 * File di esempio per Admin, con numeri inventati (Parte F7 della Legale: le tabelle vere non vanno mai nel
 * repository, che è pubblico). Mostra le due forme: "base" e "tabella".
 */
export const ESEMPIO_TABELLE = {
  nome: 'ESEMPIO con numeri inventati: da sostituire con le tabelle della manifestazione',
  soglia: 300,
  interpola: false,
  gare: {
    M: {
      '50SL': { base: '20.00' }, '100SL': { base: '45.00' }, '200SL': { base: '1:40.00' }, '400SL': { base: '3:35.00' },
      '1500SL': { base: '14:20.00' }, '100DO': { base: '49.00' }, '200DO': { base: '1:47.00' }, '100RA': { base: '56.00' },
      '200RA': { base: '2:02.00' }, '100FA': { base: '48.00' }, '200FA': { base: '1:48.00' }, '200MI': { base: '1:50.00' },
      '400MI': { base: '3:58.00' }, '4x100MI': { base: '3:20.00' },
      '4x100SL': {
        tabella: [['3:05.00', 1000], ['3:15.00', 900], ['3:25.00', 800], ['3:35.00', 700], ['3:50.00', 600], ['4:05.00', 500], ['4:25.00', 400], ['4:50.00', 300]],
      },
    },
    F: {
      '50SL': { base: '23.00' }, '100SL': { base: '50.00' }, '200SL': { base: '1:50.00' }, '400SL': { base: '3:52.00' },
      '800SL': { base: '8:00.00' }, '100DO': { base: '55.00' }, '200DO': { base: '1:59.00' }, '100RA': { base: '1:03.00' },
      '200RA': { base: '2:14.00' }, '100FA': { base: '53.00' }, '200FA': { base: '2:00.00' }, '200MI': { base: '2:03.00' },
      '400MI': { base: '4:18.00' }, '4x100MI': { base: '3:42.00' },
      '4x100SL': {
        tabella: [['3:25.00', 1000], ['3:37.00', 900], ['3:49.00', 800], ['4:01.00', 700], ['4:17.00', 600], ['4:35.00', 500], ['4:58.00', 400], ['5:25.00', 300]],
      },
    },
  },
};
