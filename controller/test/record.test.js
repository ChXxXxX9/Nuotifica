import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classificaLista, listeDalMenu, righeLista, aggiornaElenco, tempiDaRecord, categorieRecord, fuoriAttesa,
  unisciAttesa, giroRecord, nomeRecord, messaggioRecord, NOME_NASCOSTO, DOC_RECORD,
} from '../src/record.js';
import { leggiGara } from '../src/tempi.js';

// Pagine finte, con la stessa forma di quelle vere (indirizzi inventati).
const INDICE = 'https://esempio.test/nuoto/records/vasca-50m/assoluti-maschili.html';
const menu = `<nav>
  <a href="/nuoto/records/vasca-50m/mondiali-maschili.html">Mondiali maschili</a>
  <a href="/nuoto/records/vasca-50m/olimpici-maschili.html">Olimpici maschili</a>
  <a href="/nuoto/records/vasca-50m/assoluti-maschili.html">Assoluti maschili</a>
  <a href="/nuoto/records/vasca-50m/ragazzi-maschili-14-anni.html">Ragazzi maschili 14 anni</a>
  <a href="/nuoto/records/vasca-50m/maschili-trofeo-settecolli.html">Maschili Trofeo Settecolli</a>
  <a href="/nuoto/records/vasca-25m/assoluti-femminili.html">Assoluti femminili</a>
  <a href="/altro/pagina.html">Altro</a>
</nav>`;
const tabella = (righe, { naz = false } = {}) => `<table><tr><td>Specialità</td><td>Atleta</td>${naz ? '<td>Nazione</td>' : ''}<td>Tempo</td><td>Data</td><td>Luogo</td></tr>
${righe.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('\n')}</table>`;

test('record: liste dal menu (niente olimpici, trofei, altre cartelle)', () => {
  assert.deepEqual(classificaLista('Cadetti maschi', 'vasca-50m'), {
    tipo: 'italiano', cat: 'cadetti', sx: 'M', v: 50,
  });
  assert.equal(classificaLista('Esordienti A maschili', 'vasca-50m'), null);
  assert.equal(classificaLista('Rivedi le tue scelte sui cookies', 'vasca-50m'), null);
  const liste = listeDalMenu(menu, INDICE);
  assert.deepEqual(liste.map((l) => `${l.tipo}-${l.cat}-${l.sx}-${l.v}`), [
    'mondiale-assoluti-M-50', 'italiano-assoluti-M-50', 'italiano-ragazzi-14-M-50', 'italiano-assoluti-F-25',
  ]);
});

test('record: righe di una lista (nazione, ex aequo, staffette, società e miste fuori)', () => {
  const html = tabella([
    ['50 Stile Libero', 'Mario ROSSI', '21.37', '08/08/2018', 'Glasgow'],
    ['', 'Luca BIANCHI', '21.37', '02/12/2025', 'Roma'],
    ['200 Stile Libero', "Carlo D'ANGELO", '1:40.69', '30/03/2026', 'Riccione'],
    ['4X50 Stile Libero', 'Squadra Nazionale ROSSI M., BIANCHI L.', '1:22.90', '14/12/2018', 'Hangzhou'],
    ['4x50 Stile Libero M/F', 'Squadra Nazionale X., Y.', '1:27.26', '04/12/2025', 'Lublino'],
    ['SOCIETÀ'],
    ['4X100 Stile Libero', 'Società Uno A., B.', '3:08.60', '14/04/2022', 'Riccione'],
    ['4x50 Mista M/F', 'Tempo limite', '1:43.00', '---', '---'],
  ]);
  const righe = righeLista(html);
  assert.equal(righe.length, 4);
  assert.deepEqual(righe.map((r) => [r.c, r.t, r.d, r.n]), [
    ['50SL', 21370, '2018-08-08', 'Mario Rossi'],
    ['50SL', 21370, '2025-12-02', 'Luca Bianchi'],
    ['200SL', 100690, '2026-03-30', "Carlo D'Angelo"],
    ['4x50SL', 82900, '2018-12-14', 'Squadra Nazionale ROSSI M., BIANCHI L.'],
  ]);
  assert.equal(righe[3].staffetta, true);
  const mondo = righeLista(tabella([['100 Dorso', 'Anna ESEMPIO', 'AUS', '57.33', '01/02/2024', 'Doha (QAT)']], { naz: true }));
  assert.equal(mondo[0].naz, 'AUS');
  assert.equal(mondo[0].l, 'Doha (QAT)');
});

const letto = (x) => ({
  tipo: 'italiano', cat: 'assoluti', sx: 'M', v: 50, c: '100DO', t: 52000, d: '2025-07-01', l: 'Roma', n: 'Mario Rossi', ...x,
});

test('record: elenco, NUOVO, nascosti e tempi in attesa', () => {
  // Prima lettura: nessun record "nuovo" (visto = data del record).
  const uno = aggiornaElenco({ prima: null, letti: [letto()], oggi: '2026-11-29' });
  assert.equal(uno.r[0].visto, '2025-07-01');
  assert.equal(uno.nuovi.length, 0);
  // Record nuovo alla lettura dopo: visto oggi (NUOVO per 5 giorni), e il tempo in attesa esce.
  const prima = {
    r: [{ ...uno.r[0], k: 'rossi-mario-2004' }],
    attesa: [{ id: 'italiano-assoluti-50-M-100DO', t: 51800, d: '2026-11-20', k: 'verdi-ugo-2006' },
      { id: 'italiano-assoluti-50-M-200DO', t: 110000, d: '2026-08-01', k: 'neri-ivo-2007' }],
  };
  const due = aggiornaElenco({
    prima, letti: [letto({ t: 51800, d: '2026-11-20', n: 'Ugo Verdi' })], oggi: '2026-11-29',
  });
  assert.equal(due.r[0].visto, '2026-11-29');
  assert.equal(due.nuovi.length, 1);
  assert.equal(due.r[0].k, undefined); // atleta diverso: l'abbinamento si rifà
  assert.equal(due.attesa.length, 0); // uno entrato nella lista, l'altro scaduto (più di 60 giorni)
  // Lo stesso record alla lettura dopo resta com'è, con il suo abbinamento.
  const tre = aggiornaElenco({ prima: { r: [{ ...due.r[0], k: 'verdi-ugo-2006' }] }, letti: [letto({ t: 51800, d: '2026-11-20', n: 'Ugo Verdi' })], oggi: '2026-12-01' });
  assert.equal(tre.r[0].visto, '2026-11-29');
  assert.equal(tre.r[0].k, 'verdi-ugo-2006');
  // Nascosto: "Atleta nascosto" con tempo, data e luogo, senza nome né società.
  const q = aggiornaElenco({ prima: null, letti: [letto({ s: 'Una Società' })], oggi: '2026-11-29', nascosti: new Set(['mario rossi']) });
  assert.equal(q.r[0].n, NOME_NASCOSTO);
  assert.equal(q.r[0].nascosto, true);
  assert.equal(q.r[0].s, undefined);
  assert.equal(q.r[0].t, 52000);
  assert.equal(nomeRecord({ tipo: 'italiano', cat: 'ragazzi-14' }), 'Record italiano Ragazzi 14 anni');
});

test('record: categorie per i tempi in attesa (niente Esordienti, Ragazzi 14 anni)', () => {
  // Stagione 2026/27: età = 2027 − anno di nascita.
  assert.deepEqual(categorieRecord(2013, 'M', '2026-11-29'), ['assoluti', 'ragazzi', 'ragazzi-14']);
  assert.deepEqual(categorieRecord(2012, 'M', '2026-11-29'), ['assoluti', 'ragazzi']);
  assert.deepEqual(categorieRecord(2009, 'M', '2026-11-29'), ['assoluti', 'juniores']);
  assert.deepEqual(categorieRecord(2008, 'M', '2026-11-29'), ['assoluti', 'cadetti']);
  assert.deepEqual(categorieRecord(2014, 'M', '2026-11-29'), []);
  assert.deepEqual(categorieRecord(2000, 'F', '2026-11-29'), ['assoluti']);
});

test('record: tempi da record trovati in una gara', () => {
  const record = [
    { id: 'italiano-ragazzi-50-M-100DO', t: 56000, d: '2024-07-01' },
    { id: 'italiano-assoluti-50-M-100DO', t: 52000, d: '2025-07-01' },
    { id: 'mondiale-assoluti-50-M-100DO', t: 51600, d: '2025-07-01' },
  ];
  const riga = (ms, anno, k = 'blu-leo-2011') => ({
    riga: {
      ms, sesso: 'M', gara: leggiGara('100 m Dorso'), data: '2026-11-29', atleta: { anno, nome: 'Leo Blu', chiave: k },
    },
    uscita: { k, t: ms },
  });
  const gara = { id: 'g1', vasca: 50, luogo: 'Roma', dal: '2026-11-29' };
  const trovati = tempiDaRecord({ righe: [riga(55900, 2011), riga(57000, 2011, 'altro-x-2011'), riga(55000, 2014, 'giovane-y-2014')], gara, record });
  assert.deepEqual(trovati.map((x) => `${x.id}|${x.k}`), ['italiano-ragazzi-50-M-100DO|blu-leo-2011']);
  // Atleta nascosto (riga senza k): niente.
  assert.equal(tempiDaRecord({ righe: [{ ...riga(51000, 2000), uscita: { t: 51000 } }], gara, record }).length, 0);
  // Il più veloce per ogni record.
  const unite = unisciAttesa([{ id: 'a', t: 100, d: '2026-11-01', k: 'x' }], [{ id: 'a', t: 99, d: '2026-11-02', k: 'y' }, { id: 'b', t: 5, d: '2026-11-02', k: 'y' }]);
  assert.deepEqual(unite.map((x) => `${x.id}|${x.k}`).sort(), ['a|y', 'b|y']);
  assert.equal(fuoriAttesa({ id: 'a', t: 99, d: '2026-11-02' }, [{ id: 'a', t: 99, d: '2026-11-02' }], '2026-11-29'), true);
  assert.equal(fuoriAttesa({ id: 'a', t: 99, d: '2026-11-02' }, [{ id: 'a', t: 100, d: '2025-01-01' }], '2026-11-29'), false);
});

test('record: giro (liste, abbinamento sicuro, notifica a chi segue)', async () => {
  const pagine = new Map([
    [INDICE, `${menu}${tabella([['100 Dorso', 'Mario ROSSI', '52.00', '01/07/2025', 'Roma'], ['200 Dorso', 'Ugo VERDI', '1:55.00', '01/07/2025', 'Roma']])}`],
    ['https://esempio.test/nuoto/records/vasca-50m/mondiali-maschili.html', tabella([['100 Dorso', 'Anna ESEMPIO', 'AUS', '51.60', '01/07/2025', 'Doha (QAT)']], { naz: true })],
  ]);
  const scarica = async (url) => {
    if (!pagine.has(url)) throw new Error('Risposta 404');
    return pagine.get(url);
  };
  const docs = new Map([['users/u1', { seguiti: ['rossi-mario-2004'], tokens: [{ t: 'tok', on: true }] }]]);
  const db = {
    async leggi(p) { return docs.get(p) ?? null; },
    async scrivi(p, d) { docs.set(p, JSON.parse(JSON.stringify(d))); },
    async contieneUno(c, campo, valori) {
      return [...docs.entries()].filter(([p, d]) => p.startsWith(`${c}/`) && (d[campo] ?? []).some((v) => valori.includes(v))).map(([p, d]) => ({ id: p.split('/')[1], ...d }));
    },
  };
  // Due omonimi di Ugo Verdi: nessun abbinamento. Mario Rossi: uno solo con quel tempo, gara, vasca e data.
  const rtdb = {
    async leggi(p) {
      if (p === 'c') return { 'mario rossi~rossi-mario-2004': '', 'mario rossi~rossi-mario-1990': '', 'ugo verdi~verdi-ugo-2000': '', 'ugo verdi~verdi-ugo-2001': '' };
      const atleti = {
        'a/rossi-mario-2004': { n: 'Mario Rossi', r: [{ c: '100DO', v: 50, t: 52000, d: '2025-07-01' }] },
        'a/rossi-mario-1990': { n: 'Mario Rossi', r: [{ c: '100DO', v: 50, t: 58000, d: '2012-07-01' }] },
        'a/verdi-ugo-2000': { n: 'Ugo Verdi', r: [{ c: '200DO', v: 50, t: 115000, d: '2025-07-01' }] },
        'a/verdi-ugo-2001': { n: 'Ugo Verdi', r: [{ c: '200DO', v: 50, t: 115000, d: '2025-07-01' }] },
      };
      return atleti[p] ?? null;
    },
  };
  // Le schede di tutta Italia passano da leggiAtletaItalia: qui si finge il formato già letto.
  const inviati = [];
  const invio = { async push(token, m) { inviati.push(m); return 'ok'; } };
  // Prima lettura: niente notifiche.
  const uno = await giroRecord({
    db, rtdb: conFormato(rtdb), fonti: { indice: INDICE }, scarica, invio, sito: 'https://x.app', adesso: '2026-11-29T10:00:00Z', pausa: 0, log: () => {},
  });
  assert.equal(uno.record, 3);
  assert.equal(uno.nonLette, 2); // le due liste che la pagina finta non ha (restano vuote)
  const doc = docs.get(DOC_RECORD);
  const rossi = doc.r.find((x) => x.n === 'Mario Rossi');
  assert.equal(rossi.k, 'rossi-mario-2004');
  assert.equal(doc.r.find((x) => x.n === 'Ugo Verdi').k, undefined);
  assert.equal(doc.r.find((x) => x.tipo === 'mondiale').k, undefined); // atleta straniero: nessuna scheda
  assert.equal(inviati.length, 0);
  // Prima di 6 ore non si rilegge.
  const presto = await giroRecord({
    db, rtdb: conFormato(rtdb), fonti: { indice: INDICE }, scarica, invio, sito: 'https://x.app', adesso: '2026-11-29T12:00:00Z', pausa: 0, log: () => {},
  });
  assert.equal(presto.saltato, 'letto da poco');
  // Record nuovo di Mario Rossi: notifica solo a chi lo segue.
  pagine.set(INDICE, `${menu}${tabella([['100 Dorso', 'Mario ROSSI', '51.90', '28/11/2026', 'Riccione']])}`);
  const rtdb2 = conFormato({
    async leggi(p) {
      if (p === 'c') return { 'mario rossi~rossi-mario-2004': '' };
      return p === 'a/rossi-mario-2004' ? { n: 'Mario Rossi', r: [{ c: '100DO', v: 50, t: 51900, d: '2026-11-28' }] } : null;
    },
  });
  const due = await giroRecord({
    db, rtdb: rtdb2, fonti: { indice: INDICE }, scarica, invio, sito: 'https://x.app', adesso: '2026-11-29T17:00:00Z', pausa: 0, log: () => {},
  });
  assert.equal(due.nuovi, 1);
  assert.equal(inviati.length, 1);
  assert.deepEqual(inviati[0], messaggioRecord({ ...docs.get(DOC_RECORD).r.find((x) => x.n === 'Mario Rossi') }, 'https://x.app'));
  assert.match(inviati[0].titolo, /^Mario: Record italiano$/);
});

/** Il Realtime Database finto restituisce schede già lette: qui le si rimette nel formato salvato (a/{k}). */
function conFormato(rtdb) {
  return {
    async leggi(p, q) {
      const d = await rtdb.leggi(p, q);
      if (!p.startsWith('a/') || !d) return d;
      // Formato salvato: i = "nome|anno|sesso", s{stagione} = "testa~c|v|t|d|luogo".
      const righe = d.r.map((x) => [x.c, x.v, x.t, x.d, 'Luogo'].join('|'));
      return { i: `${d.n}||M`, s2025: ['x|Lazio', ...righe].join('~') };
    },
  };
}

test('record: la notifica di un tempo da record dice che è in attesa di omologazione', async () => {
  const { messaggioTempo } = await import('../src/gare.js');
  const m = messaggioTempo({ n: 'Leo Blu' }, {
    k: 'blu-leo-2011', t: 55900, b: 'PB', gara: leggiGara('100 m Dorso'), rec: true,
  }, { nome: 'Gara' }, 'https://x.app');
  assert.match(m.corpo, /Tempo da record · in attesa di omologazione/);
});

test('record: liste in JSON (solo ratificati, staffette, ex aequo)', async () => {
  const { righeJson } = await import('../src/record.js');
  const r = (x) => ({
    recordStatus: 2, disciplineGroup: 'Freestyle', disciplineName: '50', disciplineDistance: 50, timeFormatted: '22.75',
    date: '2026-10-16T00:00:00', city: 'Città', nationalityCode: 'USA', preferredFirstName: 'Anna', preferredLastName: 'ESEMPIO',
    yearOfBirth: 2000, personId: 'x', ...x,
  });
  const righe = righeJson({
    records: [
      r(),
      r({ date: '2026-10-29T00:00:00', preferredFirstName: 'Bea', preferredLastName: 'PROVA' }),
      r({ disciplineGroup: 'Butterfly', disciplineName: '200', disciplineDistance: 200, timeFormatted: '01:48.56', recordStatus: 1 }),
      r({ disciplineGroup: 'Medley Relay', disciplineName: '4x100', disciplineDistance: 400, isRelay: true, timeFormatted: '03:18.68', preferredFirstName: null, preferredLastName: null, fullName: 'Paese' }),
    ],
  });
  assert.deepEqual(righe.map((x) => [x.c, x.t, x.d, x.n, x.naz]), [
    ['50SL', 22750, '2026-10-16', 'Anna Esempio', 'USA'],
    ['50SL', 22750, '2026-10-29', 'Bea Prova', 'USA'],
    ['4x100MI', 198680, '2026-10-16', 'Paese', 'USA'],
  ]);
  // Niente anno di nascita né altri dati (regola 1).
  assert.equal(righe[0].yearOfBirth, undefined);
  assert.equal(righe[0].personId, undefined);
});

test('record: una lista letta per la prima volta non ha record nuovi', () => {
  const prima = aggiornaElenco({ prima: null, letti: [letto()], oggi: '2026-11-20' });
  const dopo = aggiornaElenco({
    prima, letti: [letto(), letto({ tipo: 'mondiale', v: 25, t: 48000, d: '2024-12-14' })], oggi: '2026-11-29',
  });
  assert.equal(dopo.nuovi.length, 0);
  assert.equal(dopo.r[1].visto, '2024-12-14');
});

test('record: un tempo troppo più veloce del record è un errore nei dati, non un tempo in attesa', () => {
  const record = [{ id: 'italiano-assoluti-25-F-1500SL', t: 918900, d: '2026-12-04' }];
  const riga = (ms) => ({
    riga: {
      ms, sesso: 'F', gara: leggiGara('1500 m Stile Libero'), data: '2026-12-05', atleta: { anno: 2008, nome: 'Ada Prova', chiave: 'prova-ada-2008' },
    },
    uscita: { k: 'prova-ada-2008', t: ms },
  });
  const gara = { id: 'g', vasca: 25, luogo: 'Roma', dal: '2026-12-05' };
  assert.equal(tempiDaRecord({ righe: [riga(4930)], gara, record }).length, 0);
  assert.equal(tempiDaRecord({ righe: [riga(916000)], gara, record }).length, 1);
  // E quelli già salvati escono al giro dopo.
  assert.equal(fuoriAttesa({ id: 'italiano-assoluti-25-F-1500SL', t: 4930, d: '2026-12-05' }, record, '2026-12-12'), true);
});
