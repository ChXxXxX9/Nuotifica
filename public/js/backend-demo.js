// Backend finto con dati di esempio (nomi inventati): serve per l'anteprima con ?demo.
import { DEMO } from './demo-dati.js';
import { impronta } from './impronta.js';
import { riassuntoSquadra } from './dati-italia.js';
import { indiceStagione } from './indice-cloro.js';
import {
  calcolaBrema, documentoBrema, leggiTabelle, ESEMPIO_TABELLE, PROGRAMMA,
} from './brema.js';
const ora = Date.now();
const fa = (ore) => new Date(ora - ore * 3_600_000);
const U = 'https://www.esempio.it/wp-content/uploads/2026';

const POST = [
  {
    id: '350001',
    titolo: 'NUOTO – Finali Campionato Regionale Estivo di Categoria 2026 vl',
    link: 'https://www.esempio.it/nuoto-campionato-regionale-di-categoria-2026-vasca-lunga-fasi-finali/',
    settori: ['nuoto'],
    gruppi: ['categoria'],
    data: fa(600),
    ultimoCambio: fa(0.4),
    novita: { tipo: 'aggiunta', quando: fa(0.4), fileIds: ['a1'] },
    file: [
      { id: 'a1', tipo: 'ammessi', etichetta: 'FcrEC – Elenco Atleti AMMESSI alle Gare AGGIORNATO', aggiornato: true, url: `${U}/07/FcrCvl_RJC_elammessi.pdf`, aggiuntoIl: fa(0.4) },
      { id: 'a2', tipo: 'orari', etichetta: 'comun198- FcrEC – Orari Prime Serie', aggiornato: false, url: `${U}/07/comun198_.pdf`, aggiuntoIl: fa(30) },
      { id: 'a3', tipo: 'orari', etichetta: 'comun197 AGGIORNATO- FcrEC – Orari Serie Successive', aggiornato: true, url: `${U}/07/comun197__.pdf`, aggiuntoIl: fa(30) },
      { id: 'a4', tipo: 'ammessi', etichetta: 'FcrEC – Elenco Staffette Ammesse', aggiornato: false, url: `${U}/07/FcrCvl_RJC_elstaffAmmesse.pdf`, aggiuntoIl: fa(52) },
      { id: 'a5', tipo: 'iscritti', etichetta: 'FcrEC – Elenco Iscritti per Società da tagliare', aggiornato: false, url: `${U}/07/x.pdf`, aggiuntoIl: fa(200) },
      { id: 'a6', tipo: 'comunicati', etichetta: 'comun186-Finali Campionato Regionale Estivo di Categoria vl – Regolamento', aggiornato: false, url: `${U}/06/comun186.pdf`, aggiuntoIl: fa(600) },
    ],
  },
  {
    id: '353900',
    titolo: 'NUOTO – Campionato Regionale Assoluto in vasca corta',
    link: 'https://www.esempio.it/nuoto-campionato-regionale-assoluto-in-vasca-corta/',
    settori: ['nuoto'],
    gruppi: ['categoria'],
    data: fa(50),
    ultimoCambio: fa(50),
    novita: { tipo: 'nuovo', quando: fa(50), fileIds: ['b1', 'b2'] },
    file: [
      { id: 'b1', tipo: 'comunicati', etichetta: 'comun29 – Regolamento e programma gare', aggiornato: false, url: `${U}/10/comun29.pdf`, aggiuntoIl: fa(50) },
      { id: 'b2', tipo: 'startlist', etichetta: 'Programma gare – parte 1', aggiornato: false, url: `${U}/10/prog1.pdf`, aggiuntoIl: fa(50) },
    ],
  },
  {
    id: '354010',
    titolo: 'Chiusura Uffici Comitato Regionale Lazio FIN – 14 Ottobre 2026',
    link: 'https://www.esempio.it/chiusura-uffici-comitato-regionale-lazio-fin-14-ottobre-2026/',
    settori: ['comitato'],
    gruppi: ['categoria', 'esordienti'],
    data: fa(30),
    ultimoCambio: fa(30),
    novita: { tipo: 'nuovo', quando: fa(30), fileIds: [] },
    file: [],
  },
  {
    id: '353950',
    titolo: 'NUOTO – Bozza Calendario Regionale 2026/27',
    link: 'https://www.esempio.it/nuoto-bozza-calendario-regionale-2026-27/',
    settori: ['nuoto'],
    gruppi: ['categoria', 'esordienti'],
    data: fa(130),
    ultimoCambio: fa(130),
    novita: null,
    file: [
      { id: 'c1', tipo: 'calendari', etichetta: 'Bozza calendario regionale nuoto 2026-27', aggiornato: false, url: `${U}/10/cal.pdf`, aggiuntoIl: fa(130) },
    ],
  },
  {
    id: '352000',
    titolo: 'NUOTO: Campionati Regionali Estivi Es/B – Es/A – Risultati Finali – Classifiche',
    link: 'https://www.esempio.it/',
    settori: ['nuoto'],
    gruppi: ['esordienti'],
    data: fa(2400),
    ultimoCambio: fa(2300),
    novita: null,
    file: [
      { id: 'd1', tipo: 'risultati', etichetta: 'Risultati completi', aggiornato: false, url: `${U}/06/r.pdf`, aggiuntoIl: fa(2300) },
      { id: 'd2', tipo: 'classifiche', etichetta: 'Classifica maschile', aggiornato: false, url: `${U}/06/cm.pdf`, aggiuntoIl: fa(2300) },
      { id: 'd3', tipo: 'classifiche', etichetta: 'Classifica femminile', aggiornato: false, url: `${U}/06/cf.pdf`, aggiuntoIl: fa(2300) },
    ],
  },
  {
    id: '354017',
    titolo: 'SALVAMENTO: Bozza Calendario Nuoto per Salvamento 2026/2027 parte 1',
    link: 'https://www.esempio.it/salvamento-bozza-calendario-nuoto-per-salvamento-2026-2027-parte-1/',
    settori: ['salvamento'],
    gruppi: ['categoria', 'esordienti'],
    data: fa(12),
    ultimoCambio: fa(12),
    novita: { tipo: 'nuovo', quando: fa(12), fileIds: ['e1'] },
    file: [
      { id: 'e1', tipo: 'calendari', etichetta: 'Bozza Calendario Salvamento 1 parte 26_27', aggiornato: false, url: `${U}/10/sal.pdf`, aggiuntoIl: fa(12) },
    ],
  },
];

const privati = { nascosti: {}, inAttesa: {}, soloRisultati: {} };
// Anteprima: una richiesta di esempio (aperta da 17 giorni) per vedere la pagina dell'admin.
const fotoRichieste = new Map();
const richieste = [{
  id: 'esempio', uid: 'demo', atleta: 'giulia-rossi-2011', nome: 'Giulia Rossi', tipo: 'togli', chi: 'genitore',
  prova: 'Tessera federale 123456', email: 'genitore@example.com', stato: 'nuova', creato: new Date(Date.now() - 17 * 86_400_000),
}];
// Anteprima: un segnale di esempio per vedere la pagina dell'admin.
const segnali = [{
  uid: 'esempio', n: 6, m: 4, data: '2026-11-19', stato: 'da-vedere',
  atleti: [['Alice Fontana', 2016, 'Nuoto Prenestino'], ['Elena Testa', 2016, 'Delfini Tiburtina'], ['Sofia Sala', 2016, 'Aurora Nuoto'],
    ['Martina Marini', 2016, 'Acquarium Ostia'], ['Aurora Serra', 2016, 'Tritone Roma'], ['Ginevra Conti', 2016, 'Polisportiva Aniene Blu']]
    .map(([n, y, s]) => ({ n, y, s })),
}];
// Anteprima: un account inattivo senza notifiche, da avvisare per email.
const inattivi = [{
  uid: 'esempio-inattivo', email: 'nuotatore@example.com', ultimo: new Date(Date.now() - 1066 * 86_400_000), stato: 'da-avvisare', creato: new Date(),
}];
const lavori = [];
const limiti = [{
  id: 'regionali-2026', nome: 'Regionali di Categoria 2027', etichetta: 'REG', etichettaLunga: 'Qualificato ai Regionali', colore: 'viola', vasca: 25, st: '2026', stato: 'pubblicato',
  dal: '2026-10-01', al: '2027-03-15',
  t: {
    '100SL|M|R': 57_500, '100SL|M|J': 55_800, '100SL|F|R': 63_900, '100SL|F|J': 62_100, '200SL|M|R': 2 * 60_000 + 6_500,
    '100DO|M|R': 66_000, '100DO|F|R': 72_400, '1500SL|M|*': 17 * 60_000, '1500SL|F|*': 18 * 60_000, '100DO|M|*': 60_500, '100DO|F|*': 66_800,
  },
}];

/** Riferimenti inventati del nuovo Indice Cloro per l'anteprima: bonus età che cala fino ai 19 anni, nessun'altra correzione. */
// Record di esempio (nomi inventati): un record italiano di un atleta di Cloro (con l'etichetta sulla sua scheda),
// record stranieri senza scheda, un atleta nascosto e una staffetta.
// Coppa Brema di esempio: 3 concentramenti, 12 squadre inventate, tempi a caso ma verosimili.
let bremaDemoCache = null;
function bremaDemo() {
  if (bremaDemoCache) return bremaDemoCache;
  let seme = 7;
  const caso = () => { seme = (seme * 16807) % 2147483647; return (seme - 1) / 2147483646; };
  const sedi = ['Piscina dei Pini', 'Centro Nuoto Lago', 'Stadio del Nuoto Sud'];
  const squadre = ['Aquila Nuoto', 'Onda Verde', 'Tritone Sport', 'Corallo Nuoto', 'Marea Club', 'Gabbiano Nuoto',
    'Nereide Sport', 'Scoglio Azzurro', 'Laguna Nuoto', 'Riva Blu', 'Flutti Club', 'Delta Nuoto'];
  const nomi = { M: ['Luca', 'Marco', 'Paolo', 'Andrea', 'Simone', 'Davide', 'Matteo', 'Pietro', 'Tommaso', 'Elia'], F: ['Giulia', 'Sara', 'Marta', 'Chiara', 'Elena', 'Sofia', 'Irene', 'Alice', 'Bianca', 'Nora'] };
  const cognomi = ['Bianchi', 'Ferri', 'Galli', 'Conti', 'Moretti', 'Serra', 'Fontana', 'Gatti', 'Leoni', 'Riva', 'Sala', 'Testa'];
  const base = {
    '50SL': 24, '100SL': 53, '200SL': 116, '400SL': 245, '800SL': 520, '1500SL': 980, '100DO': 60, '200DO': 130, '100RA': 67, '200RA': 146,
    '100FA': 58, '200FA': 132, '200MI': 132, '400MI': 280, '4x100MI': 240, '4x100SL': 215,
  };
  const righe = [];
  squadre.forEach((s, i) => {
    const sede = sedi[i % 3];
    const forza = 1 + i * 0.012;
    for (const sx of ['M', 'F']) {
      const quanti = 7 + (i % 4);
      const atleti = Array.from({ length: quanti }, (_, j) => ({
        n: `${nomi[sx][(i + j) % 10]} ${cognomi[(i * 3 + j) % 12]}`, y: 2005 + ((i + j) % 11), k: `demo-${s}-${sx}-${j}`.toLowerCase().replace(/\s+/g, '-'),
      }));
      const individuali = PROGRAMMA[sx].filter((c) => !c.includes('x'));
      individuali.forEach((c, g) => {
        const a = atleti[g % atleti.length];
        const t = Math.round(base[c] * (sx === 'F' ? 1.1 : 1) * forza * (1 + caso() * 0.12) * 1000 / 10) * 10;
        const x = caso() < 0.03 ? 'Squalificato' : null;
        // (un atleta nascosto, per vedere "Atleta nascosto": senza chiave e senza nome, i punti contano per la squadra)
        const nascosto = i === 1 && sx === 'F' && g === 2;
        righe.push({
          sede, sx, c, staffetta: false, t: x ? null : t, x, k: nascosto ? null : a.k, n: nascosto ? 'Atleta nascosto' : a.n, s, y: nascosto ? null : a.y, cat: a.y >= 2014 ? 'Esordienti A' : 'Assoluti',
        });
      });
      for (const c of ['4x100MI', '4x100SL']) {
        const t = Math.round(base[c] * (sx === 'F' ? 1.1 : 1) * forza * (1 + caso() * 0.08) * 100) * 10;
        righe.push({ sede, sx, c, staffetta: true, t, x: null, k: null, n: s, s, y: null, cat: 'Assoluti' });
      }
    }
  });
  const { tabelle } = leggiTabelle(ESEMPIO_TABELLE);
  const calcolo = calcolaBrema({ righe, tabelle });
  bremaDemoCache = {
    ...documentoBrema({
      // (due gare, come nel Lazio 2026: un giorno con un concentramento, il giorno dopo con due)
      calcolo,
      gare: [{ id: 'lbrema-demo', dal: '2026-12-12', sedi: [sedi[0]] }, { id: 'lbrema-demo-2', dal: '2026-12-13', sedi: [sedi[1], sedi[2]] }],
      nome: 'Coppa Brema 2026', adesso: new Date(ora - 12 * 60_000), tabelle,
    }),
    tabelleNome: tabelle.nome,
    soglia: tabelle.soglia,
  };
  return bremaDemoCache;
}
let configBremaDemo = {
  attiva: true, gare: ['lbrema-demo', 'lbrema-demo-2'], nome: 'Coppa Brema 2026', fino: '', tabelle: JSON.stringify(ESEMPIO_TABELLE),
};

function recordDemo() {
  const oggiIso = new Date().toISOString().slice(0, 10);
  const fa5 = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
  const r = (x) => ({ id: `${x.tipo}-${x.cat}-${x.v}-${x.sx}-${x.c}`, visto: fa5, ...x });
  return {
    r: [
      r({ tipo: 'italiano', cat: 'assoluti', v: 25, sx: 'F', c: '100DO', t: 60540, d: '2026-10-31', l: 'Roma', n: 'Elena Testa', s: 'Delfini Tiburtina', k: 'testa-elena-2001', visto: oggiIso }),
      r({ tipo: 'italiano', cat: 'assoluti', v: 25, sx: 'F', c: '50SL', t: 23810, d: '2024-12-11', l: 'Budapest', n: 'Atleta nascosto', nascosto: true }),
      r({ tipo: 'italiano', cat: 'assoluti', v: 25, sx: 'F', c: '200SL', t: 112480, d: '2023-12-07', l: 'Otopeni', n: 'Giulia Esempio' }),
      r({ tipo: 'italiano', cat: 'assoluti', v: 25, sx: 'F', c: '1500SL', t: 958200, d: '2022-11-20', l: 'Riccione', n: 'Sara Prova' }),
      r({ tipo: 'italiano', cat: 'assoluti', v: 25, sx: 'F', c: '4x50SL', t: 95120, d: '2023-12-10', l: 'Otopeni', n: 'Italia', st: true }),
      r({ tipo: 'mondiale', cat: 'assoluti', v: 25, sx: 'F', c: '100DO', t: 54020, d: '2022-12-17', l: 'Melbourne', n: 'Kate Inventata', naz: 'AUS' }),
      r({ tipo: 'mondiale', cat: 'assoluti', v: 50, sx: 'M', c: '100SL', t: 46400, d: '2024-07-31', l: 'Parigi', n: 'Wang Prova', naz: 'CHN' }),
      r({ tipo: 'europeo', cat: 'assoluti', v: 50, sx: 'M', c: '200MI', t: 114060, d: '2024-08-02', l: 'Parigi', n: 'Luc Esempio', naz: 'FRA' }),
      r({ tipo: 'italiano', cat: 'ragazzi', v: 50, sx: 'M', c: '100DO', t: 55120, d: '2025-03-28', l: 'Riccione', n: 'Mario Prova', s: 'Nuoto Club' }),
    ],
    attesa: [],
  };
}

function rifDemo() {
  const oggi = new Date();
  const conclusa = (oggi.getMonth() >= 8 ? oggi.getFullYear() : oggi.getFullYear() - 1) - 1;
  const fasce = ['Esordienti', 'fino a 14', '15-17', '18 e oltre'];
  const gare = ['50SL', '100SL', '200SL', '400SL', '800SL', '1500SL', '50DO', '100DO', '200DO', '50RA', '100RA', '200RA', '50FA', '100FA', '200FA', '100MI', '200MI', '400MI'];
  const perGruppo = (n) => Object.fromEntries(['M', 'F'].flatMap((sx) => fasce.map((f) => [`${sx}|${f}`, new Array(n).fill(0)])));
  const bonus = Array.from({ length: 22 }, (_, i) => Math.max(0, 10 - i) * 25);
  return {
    v: 'demo', conclusa, tab: '2026-09-01', eta0: 9, eta1: 30, zDa: conclusa, D: perGruppo(18), G: perGruppo(72), S: 0,
    Z: { M: { [`s${conclusa}`]: 0 }, F: { [`s${conclusa}`]: 0 } },
    B: Object.fromEntries(['M', 'F'].flatMap((sx) => gare.map((c) => [`${sx}|${c}`, bonus]))),
  };
}

/** Classifiche di prova dagli atleti di esempio (come quelle che scrive il controllore dalle graduatorie). */
function classificaDemo(id) {
  const [st, a, b, c] = id.split('-');
  const righe = [];
  for (const [k, x] of Object.entries(DEMO.atleti)) {
    if (a === 'indice3') {
      if (x.sx !== b) continue;
      const v = indiceStagione((x.r ?? []).filter((r) => r.t), { sx: x.sx, y: x.y }, st, rifDemo(), rifDemo().B);
      if (v) righe.push([k, x.n, x.y ?? '', x.s ?? '', v.valore, v.gare.join(','), ...(v.completo ? [] : ['i'])]);
      continue;
    }
    if (x.sx !== c) continue;
    const migliore = (x.r ?? []).filter((v) => v.t && String(v.v) === a && v.c === b).sort((p, q) => p.t - q.t)[0];
    if (migliore) righe.push([k, x.n, x.y ?? '', x.s ?? '', migliore.t + (st === '2026' ? 0 : 700), migliore.d]);
  }
  righe.sort((p, q) => (a === 'indice3' ? (p.length - q.length) || q[4] - p[4] : p[4] - q[4]));
  const b2 = {};
  righe.forEach((r, i) => { b2[r[0]] = i % 3 === 0 ? i + 2 : i % 3 === 1 ? Math.max(1, i - 1) : i + 1; });
  if (righe[1]) delete b2[righe[1][0]];
  return righe.length ? { righe: righe.map((r) => r.join('|')), b: b2, p: Object.fromEntries(righe.map((r, i) => [r[0], Math.max(1, i)])) } : null;
}

/** Squadre di prova costruite dagli atleti di esempio (come fa il controllore con le graduatorie). */
let cacheSquadre = null;
function squadreDemo() {
  if (cacheSquadre) return cacheSquadre;
  const slug = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const docs = new Map();
  const stagioni = new Map();
  const elenco = {};
  for (const [k, a] of Object.entries(DEMO.atleti)) {
    if (!a.s) continue;
    const id = slug(a.s);
    if (!docs.has(id)) docs.set(id, { n: a.s, m: [], t: {}, st: ['2026', '2025'], sf: [] });
    const sq = docs.get(id);
    sq.m.push(`${k}|${a.n}|${a.y ?? ''}|${a.sx}|2024|2026`);
    for (const v of a.r ?? []) {
      if (!v.t) continue;
      const kt = `${v.v}|${v.c}|${a.sx}`;
      for (const st of ['2026', '2025']) {
        const chiave = `${id}/${st}`;
        if (!stagioni.has(chiave)) stagioni.set(chiave, { t: {}, m: 0 });
        const t = st === '2026' ? v.t : v.t + 900;
        const tab = stagioni.get(chiave).t;
        tab[kt] = [...(tab[kt] ?? []).filter((x) => !x.startsWith(`${k}|`)), `${k}|${t}|${st}-11-01`].sort((x, y) => x.split('|')[1] - y.split('|')[1]);
      }
      sq.t[kt] = [...(sq.t[kt] ?? []).filter((x) => !x.startsWith(`${k}|`)), `${k}|${v.t}|${v.d}|2026`].sort((x, y) => x.split('|')[1] - y.split('|')[1]);
    }
  }
  for (const [id, sq] of docs) {
    sq.sf = [`4x50SL|M|25|${105_420 + id.length * 37}|2026-10-31|l20261031-campionato-regionale-assoluto-v-c-2026-8c6401|Assoluti`,
      `4x100MI|F|25|${262_100 + id.length * 51}|2026-11-08|l20261107-trofeo-gaetano-lanzi-2026-es-a-qualificazioni-2cd761|Esordienti A`];
    elenco[id] = `${sq.n}|${sq.m.length}|${sq.m.length + 3}|2026`;
  }
  cacheSquadre = { docs, stagioni, elenco };
  return cacheSquadre;
}

function righeGareSquadra(id) {
  const slug = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const righe = [];
  for (const [k, a] of Object.entries(DEMO.atleti)) {
    if (!a.s || slug(a.s) !== id) continue;
    for (const v of a.r ?? []) {
      if (!v.t || !v.g || String(v.i ?? '').startsWith('storia') || String(v.c).includes('x')) continue;
      righe.push([v.g, '', k, a.n, a.y ?? '', v.c, v.ci ?? '', a.sx, v.t, v.d, v.v].join('|'));
    }
  }
  return righe;
}

export function creaBackendDemo() {
  const parametri = new URLSearchParams(location.search);
  let utente = parametri.has('ospite') ? null : {
    uid: 'demo', email: 'tu@esempio.it', nome: 'Demo', verificata: true, conGoogle: true,
  };
  let profilo = parametri.has('nuovo') ? null : {
    settori: ['nuoto', 'comitato'],
    gruppi: ['categoria'],
    tipi: ['tutti'],
    pushOn: true,
    tokens: parametri.has('attive') ? ['demo-token'] : [],
    seguiti: parametri.has('nuovo') ? [] : Object.keys(DEMO.atleti).slice(0, 2),
  };
  // La prima gara di esempio è "in corso" oggi, così si vede la diretta.
  const oggi = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
  const elenco = DEMO.elenco.map((g, i) => (i === 0 ? { ...g, dal: oggi, al: oggi } : g));
  const ascoltatori = new Set();
  const consigli = [
    { id: 'c1', tipo: 'idea', testo: 'Sarebbe bello vedere anche i tempi limite dei Criteria.', dispositivo: 'iPhone', stato: 'letto', risposta: 'In arrivo con le Classifiche!', creato: new Date(Date.now() - 86_400_000) },
  ];
  const annunci = [];
  const avvisa = () => ascoltatori.forEach((cb) => cb(utente));
  const pausa = (ms = 250) => new Promise((r) => setTimeout(r, ms));

  return {
    demo: true,
    seguiAccesso(cb) {
      ascoltatori.add(cb);
      setTimeout(() => cb(utente), 0);
      return () => ascoltatori.delete(cb);
    },
    prendiErroreAccesso: async () => null,
    async accediGoogle() { await pausa(); utente = { uid: 'demo', email: 'tu@esempio.it', verificata: true, conGoogle: true }; avvisa(); },
    async registrati(email) { await pausa(); utente = { uid: 'demo', email, verificata: false }; avvisa(); },
    async accediEmail(email) { await pausa(); utente = { uid: 'demo', email, verificata: true }; avvisa(); },
    async recuperaPassword() { await pausa(); },
    async rimandaVerifica() { await pausa(); },
    async ricaricaUtente() { await pausa(); utente.verificata = true; return true; },
    async esci() { utente = null; avvisa(); },
    async leggiProfilo() { await pausa(150); return profilo && { ...profilo }; },
    async salvaProfilo(uid, dati) { await pausa(); profilo = { ...(profilo ?? { tokens: [] }), ...dati }; },
    async salvaAccettato(uid, v) { await pausa(); profilo = { ...profilo, accettato: { v, eta: true, il: new Date() } }; },
    async eliminaAccount() { await pausa(); profilo = null; utente = null; avvisa(); },
    async leggiPost(settori) {
      await pausa(200);
      return POST.filter((p) => p.settori.some((s) => settori.includes(s)))
        .sort((a, b) => b.ultimoCambio - a.ultimoCambio);
    },
    async leggiUnPost(id) { await pausa(120); return POST.find((p) => p.id === id) ?? null; },
    async leggiStato() {
      return { ultimoControllo: new Date(ora - 4 * 60_000), esito: 'ok' };
    },
    async attivaPush() {
      await pausa(400);
      profilo.pushOn = true;
      profilo.tokens = ['demo-token'];
      return 'demo-token';
    },
    async disattivaPushQui() { await pausa(); profilo.tokens = []; },
    async leggiAvvisi(settori) { return this.leggiPost(settori); },
    async leggiGare() {
      await pausa(150);
      const tra = (giorni) => new Intl.DateTimeFormat('sv-SE').format(new Date(Date.now() + giorni * 86_400_000));
      return [
        ...elenco,
        { id: 'n900001', nome: 'Trofeo d\'inverno', luogo: 'Bologna (BO)', dal: tra(6), al: tra(7), vasca: 50, fonte: 'italia' },
        { id: 'n900002', nome: 'Meeting di Natale', luogo: 'Latina (LT)', dal: tra(20), al: tra(20), vasca: 25, fonte: 'italia' },
        { id: 'n900004', nome: 'Campionato Italiano Assoluto Invernale', luogo: 'Riccione (RN)', dal: tra(40), al: tra(43), vasca: 50, fonte: 'italia' },
        { id: 'n900005', nome: 'Trofeo Città di Firenze', luogo: 'Firenze (FI)', dal: tra(-9), al: tra(-9), vasca: 25, fonte: 'italia', regione: 'Toscana', conta: 412 },
        { id: 'n900006', nome: 'Meeting delle Dolomiti', luogo: 'Bolzano/Bozen (BZ)', dal: tra(-16), al: tra(-16), vasca: 25, fonte: 'italia', regione: 'Comitato Provinciale Alto Adige - Sudtirol', conta: 230 },
        // Gara finita da tempo senza classifiche pubblicate (per esempio una manifestazione promozionale).
        {
          id: 'n900003', nome: 'Giornata promozionale', luogo: 'Frosinone (FR)', dal: tra(-20), al: tra(-20), vasca: 25, fonte: 'italia', senza: true,
        },
      ];
    },
    async leggiGara(id) {
      await pausa(150);
      const g = DEMO.gare[id];
      const voce = elenco.find((x) => x.id === id);
      return g ? { ...g, dal: voce.dal, al: voce.al } : null;
    },
    async leggiCategoria(id, doc) { await pausa(120); return DEMO.categorie[`${id}/${doc}`] ?? null; },
    async leggiGaraRete(id) { return this.leggiGara(id); },
    async leggiCategoriaRete(id, doc) { await pausa(300); return DEMO.categorie[`${id}/${doc}`] ?? null; },
    async leggiAtleta(k) { await pausa(120); return DEMO.atleti[k] ?? null; },
    async leggiIndice(lettera) { await pausa(100); return DEMO.indici[lettera] ?? []; },
    async leggiRicerca(prefisso) {
      await pausa(60);
      const tutte = [...new Set(Object.values(DEMO.indici).flat())];
      return tutte.filter((v) => v.split('|')[1].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .split(/[\s'’-]+/).some((p) => p.replace(/[^a-z]/g, '').startsWith(prefisso)));
    },
    // Anteprima: due stagioni passate inventate (dai tempi di adesso, un po' più lenti), con un passaggio
    // e una prima frazione di staffetta, per vedere "Tutte le gare" e le etichette.
    async leggiAtletaItalia(k) {
      await pausa(60);
      const a = DEMO.atleti[k];
      if (!a) return null;
      const doc = { i: `${a.n}|${a.y}|${a.sx}` };
      const gare = [...new Set(a.r.filter((x) => x.t && !x.c.includes('x')).map((x) => x.c))];
      [[2025, 1.02, '2026-03-14', 'Riccione'], [2024, 1.05, '2025-02-09', 'Roma']].forEach(([st, f, d, l], n) => {
        const righe = gare.map((c) => {
          const t = Math.round(a.r.find((x) => x.c === c).t * f);
          return `${c}|25|${t}|${d}|${l}`;
        });
        if (n === 0) righe.push(`100SL|50|${a.sx === 'F' ? 61800 : 55900}|2026-07-02|Roma|f|149618|4x100SL`);
        if (n === 1) righe.push(`100SL|25|${a.sx === 'F' ? 63400 : 57680}|2025-01-04|Roma|p|148147|200SL`);
        doc[`s${st}`] = [`${a.s}|12`, ...righe].join('~');
      });
      return doc;
    },
    async cercaItalia(testo) {
      const righe = await this.leggiRicerca(testo.slice(0, 2));
      const chiavi = (n) => { const p = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`-]+/g, ' ').split(/\s+/); return p.map((_, i) => [...p.slice(i), ...p.slice(0, i)].join(' ')); };
      return righe.filter((v) => chiavi(v.split('|')[1]).some((c) => c.startsWith(testo))).map((v) => `${v}|12`);
    },
    async leggiSquadraItalia() { await pausa(60); return null; },
    async leggiStaffetteSquadra() { await pausa(40); return []; },
    // Anteprima: le gare individuali dalle schede di esempio (solo quelle lette in diretta, non lo storico).
    async leggiGareSquadra(id) {
      await pausa(40);
      const ids = new Set(righeGareSquadra(id).map((x) => x.split('|')[0]));
      return Object.fromEntries(DEMO.elenco.filter((g) => ids.has(g.id)).map((g) => [g.id, [g.nome, g.luogo, g.dal, g.al].join('|')]));
    },
    async leggiGaraSquadra(id, g) {
      await pausa(60);
      return righeGareSquadra(id).filter((x) => x.split('|')[0] === g);
    },
    // Anteprima: il riassunto si costruisce dalle squadre di esempio, come lo fa il controllore.
    async leggiRiassuntoSquadra(id) {
      await pausa(40);
      const { docs, stagioni } = squadreDemo();
      const sq = docs.get(id);
      if (!sq) return null;
      const doc = {};
      for (const st of sq.st) {
        const tab = stagioni.get(`${id}/${st}`)?.t ?? {};
        doc[`s${st}`] = {
          n: sq.n, reg: '12', m: sq.m.map((x) => x.split('|').slice(0, 4).join('|')).join('~'),
          t: Object.fromEntries(Object.entries(tab).map(([kt, righe]) => [kt, righe.join('~')])),
        };
      }
      return riassuntoSquadra(doc, { rif: rifDemo(), bonus: {}, conclusa: rifDemo().conclusa });
    },
    async leggiStagioneSquadraItalia(id, st) {
      await pausa(40);
      const { docs, stagioni } = squadreDemo();
      const sq = docs.get(id);
      const tab = stagioni.get(`${id}/${st}`)?.t;
      if (!sq || !tab) return null;
      return { m: sq.m.map((x) => x.split('|').slice(0, 4).join('|')).join('~'), t: Object.fromEntries(Object.entries(tab).map(([kt, righe]) => [kt, righe.join('~')])) };
    },
    async seguiSquadra(uid, id, notifiche) {
      await pausa(120);
      profilo.squadre = [...new Set([...(profilo.squadre ?? []), id])];
      profilo.notSq = { ...(profilo.notSq ?? {}), [id]: notifiche };
    },
    async smettiSquadra(uid, id) {
      await pausa(120);
      profilo.squadre = (profilo.squadre ?? []).filter((x) => x !== id);
      if (profilo.notSq) delete profilo.notSq[id];
    },
    // Anteprima: riferimenti del nuovo Indice Cloro inventati (bonus età che cala fino ai 19 anni, nessun'altra correzione).
    async leggiRiferimentiIndice() {
      await pausa(40);
      return rifDemo();
    },
    async leggiBonusIndice() {
      return rifDemo().B;
    },
    async segnaVisto(uid, id) {
      profilo.visti = [...new Set([...(profilo.visti ?? []), id])];
    },
    // Anteprima: medie inventate (circa 1'00" ogni 100 m, un po' di più per le femmine e i più giovani).
    async leggiAnnate(st) {
      await pausa(60);
      return new Proxy({}, {
        get: (_, chiave) => {
          const [, c, sx, y] = String(chiave).split('|');
          const metri = Number(String(c ?? '').match(/^\d+/)?.[0]);
          if (!metri || !y) return undefined;
          const eta = Number(st) + 1 - Number(y);
          return `${Math.round(metri * 560 * (sx === 'F' ? 1.08 : 1) * (1 + Math.max(0, 18 - eta) * 0.035))}|10`;
        },
      });
    },
    async leggiStorico() { await pausa(60); return null; },
    async chiediStorico() { return null; },
    async leggiSquadre() { await pausa(60); return squadreDemo().elenco; },
    async leggiSquadra(id) { await pausa(80); const sq = squadreDemo().docs.get(id); return sq ? { id, ...sq } : null; },
    async leggiStagioneSquadra(id, st) { await pausa(60); return squadreDemo().stagioni.get(`${id}/${st}`) ?? null; },
    async leggiTesto() {
      await pausa(80);
      return {
        n: 2,
        p: [
          'COMITATO REGIONALE LAZIO\n\nCAMPIONATO REGIONALE INVERNALE - ELENCO AMMESSI\n\n  100 Stile Libero Maschi\n  1  ROSSI MARCO          2008  NUOTO ESEMPIO       52.10\n  2  BIANCHI LUCA         2009  POLISPORTIVA PROVA  52.88\n  3  VERDI ANDREA         2008  AQUA CLUB ESEMPIO   53.40',
          '  200 Dorso Femmine\n  1  GALLI VIOLA          2010  DELFINI TIBURTINA   2:18.40\n  2  TESTA ELENA          2009  NUOTO ESEMPIO       2:19.02\n  3  ROSSI GIULIA         2011  POLISPORTIVA PROVA  2:21.75',
        ],
      };
    },
    async sonoAdmin() { return parametri.has('admin'); },
    async mandaConsiglio(uid, c) { await pausa(); consigli.unshift({ id: String(Date.now()), ...c, uid, stato: 'nuovo', creato: new Date() }); },
    async mieiConsigli() { await pausa(100); return consigli; },
    async inviaRichiestaPrivacy(uid, { foto = null, ...r }) {
      await pausa();
      const id = String(Date.now());
      if (foto) fotoRichieste.set(id, foto);
      richieste.unshift({
        id, uid, ...r, foto: Boolean(foto), stato: 'nuova', creato: new Date(),
      });
    },
    async leggiFotoRichiesta(id) { await pausa(80); return fotoRichieste.get(id) ?? null; },
    async leggiRichiestePrivacy() { await pausa(80); return richieste.map((r) => ({ ...r })); },
    async aggiornaRichiestaPrivacy(id, stato, chiusa) {
      await pausa();
      const r = richieste.find((x) => x.id === id);
      if (r) Object.assign(r, { stato, ...(chiusa ? { chiusa: new Date() } : {}) });
    },
    async leggiInattivi() { await pausa(80); return inattivi.map((x) => ({ ...x })); },
    async segnaEmailMandata(uid) {
      await pausa();
      const x = inattivi.find((y) => y.uid === uid);
      if (x) Object.assign(x, { stato: 'avvisato', mandata: new Date() });
    },
    async leggiSegnali() { await pausa(80); return segnali.map((x) => ({ ...x })); },
    async decidiSegnale(uid, azione) {
      await pausa();
      const x = segnali.find((y) => y.uid === uid);
      if (x) {
        Object.assign(x, {
          decisione: { azione, il: new Date() },
          stato: {
            ignora: 'ignorato', avviso: 'avviso-da-mandare', sospendi: 'da-sospendere', chiudi: 'da-chiudere', riattiva: 'da-riattivare',
          }[azione],
        });
      }
    },
    async datiAdmin() {
      await pausa(200);
      return {
        utenti: 128, atleti: Object.keys(DEMO.atleti).length, consigli, annunci,
        stato: { ultimoControllo: new Date(Date.now() - 180_000).toISOString(), esito: 'ok', messaggio: 'Nessuna novità.' },
        budget: { scritture: 4210, letture: 380, giorno: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }) },
        budgetGrad: { ultimo: { quando: new Date(Date.now() - 8 * 3_600_000).toISOString(), ok: true, lavoro: 'notte' } },
        diretta: { elenco: { ok: true, dal: new Date(Date.now() - 86_400_000) }, ultimaLettura: new Date(Date.now() - 600_000) },
        sentinella: {},
        conteggi: { atleti: 136566, squadre: 2343, quando: new Date(Date.now() - 2 * 86_400_000) },
        nuovi: {
          oggi: 2, sette: 9, trenta: 31, settimane: Array.from({ length: 8 }, (_, i) => ({ da: new Date(Date.now() - i * 7 * 86_400_000), n: [9, 7, 5, 4, 3, 2, 1, 0][i] })),
        },
        graduatorie: { rtdb: { 2026: new Date(Date.now() - 86_400_000).toISOString(), 2025: new Date(Date.now() - 20 * 86_400_000).toISOString() } },
      };
    },
    async datiGrezzi({ rtdb = [], firestore = [] }) {
      await pausa(80);
      const atleta = (k) => DEMO.atleti[k] ?? null;
      return {
        rtdb: Object.fromEntries(rtdb.map((x) => [x, x.startsWith('a/') && atleta(x.slice(2)) ? { i: `${atleta(x.slice(2)).n}|${atleta(x.slice(2)).y}|${atleta(x.slice(2)).sx}` } : null])),
        firestore: Object.fromEntries(firestore.map((x) => [x, x.startsWith('atleti/') ? atleta(x.slice(7)) : null])),
      };
    },
    async aggiornaConsiglio(id, dati) { await pausa(); Object.assign(consigli.find((c) => c.id === id) ?? {}, dati); },
    async creaAnnuncio(a) { await pausa(); annunci.unshift({ ...a, stato: 'da-inviare', creato: new Date() }); },
    async leggiUtenti() {
      await pausa(120);
      return Array.from({ length: 12 }, (_, i) => ({
        id: `u${i}`, creato: new Date(Date.now() - i * 86_400_000 * 3), aggiornato: new Date(Date.now() - i * 3_600_000), settori: ['nuoto'], seguiti: i % 4, pushOn: i % 3 !== 0, dispositivi: 1 + (i % 2),
      }));
    },
    async creaLavoro(tipo, dati = {}) { await pausa(); lavori.unshift({ id: String(Date.now()), tipo, ...dati, stato: 'da-fare', creato: new Date() }); },
    async leggiNascosti() {
      await pausa(60);
      return { h: Object.keys(privati.nascosti).map(impronta), r: Object.keys(privati.inAttesa).map(impronta) };
    },
    async leggiPrivato(nome) { await pausa(60); return { ...(privati[nome] ?? {}) }; },
    async salvaPrivato(nome, atleti) { await pausa(); privati[nome] = { ...atleti }; },
    async leggiLimiti() { await pausa(80); return limiti.map((l) => ({ ...l })); },
    async leggiRecord() { await pausa(80); return recordDemo(); },
    async leggiLimitiPubblicati() { await pausa(80); return limiti.filter((l) => l.stato !== 'bozza').map((l) => ({ ...l })); },
    async salvaLimite(id, dati) {
      await pausa();
      if (id) {
        Object.assign(limiti.find((l) => l.id === id) ?? {}, dati);
        return id;
      }
      const nuovo = { id: `l${Date.now()}`, ...dati };
      limiti.push(nuovo);
      return nuovo.id;
    },
    async eliminaLimite(id) { await pausa(); limiti.splice(limiti.findIndex((l) => l.id === id), 1); },
    async leggiClassifica(id) { await pausa(90); return classificaDemo(id); },
    async leggiClassificaRete(id) { await pausa(90); return classificaDemo(id); },
    async leggiAggClassifica() { return undefined; },
    async chiediClassifica() { await pausa(60); },
    async salvaObiettivi(uid, obiettivi) { await pausa(); profilo.obiettivi = obiettivi; },
    async salvaLimitiSeguiti(uid, l) { await pausa(); profilo.limiti = l; },
    async leggiCategorie() { await pausa(40); return null; },
    bannerBrema: () => (configBremaDemo.attiva ? { nome: configBremaDemo.nome } : null),
    async leggiBrema() { await pausa(120); return bremaDemo(); },
    async leggiConfigBrema() { await pausa(60); return { ...configBremaDemo }; },
    async salvaConfigBrema(campi) { await pausa(); configBremaDemo = { ...configBremaDemo, ...campi, versione: String(Date.now()) }; },
    async salvaCategorie() { await pausa(); },
    async segui(uid, k) { await pausa(); profilo.seguiti = [...new Set([...(profilo.seguiti ?? []), k])]; },
    async smettiDiSeguire(uid, k) { await pausa(); profilo.seguiti = (profilo.seguiti ?? []).filter((x) => x !== k); },
  };
}
