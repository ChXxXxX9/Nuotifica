import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  leggiTabelle, puntiTabella, puntiBrema, calcolaBrema, documentoBrema, leggiPrestazioni, classificaAtleti,
  posizioniSquadre, ESEMPIO_TABELLE, PROGRAMMA, tempoMs, gareScelte,
} from '../src/brema.js';
import {
  aggiornaBrema, bannerBrema, righeDaDocumenti, nascondi,
} from '../src/giro-brema.js';

const { tabelle: ESEMPIO } = leggiTabelle(ESEMPIO_TABELLE);

test('Brema: la copia del controllore è uguale a quella dell\'app', () => {
  const app = readFileSync(new URL('../../public/js/brema.js', import.meta.url), 'utf8');
  const controllore = readFileSync(new URL('../src/brema.js', import.meta.url), 'utf8');
  assert.equal(controllore.split('\n').slice(1).join('\n'), app);
});

test('Brema: tabelle dal JSON (file di esempio valido, errori chiari)', () => {
  const { tabelle, errori } = leggiTabelle(JSON.stringify(ESEMPIO_TABELLE));
  assert.deepEqual(errori, []);
  for (const sx of ['M', 'F']) assert.equal(Object.keys(tabelle.gare[sx]).length, PROGRAMMA[sx].length);
  assert.match(leggiTabelle('non json').errori[0], /JSON/);
  assert.match(leggiTabelle({}).errori[0], /gare/);
  const { errori: e2 } = leggiTabelle({ gare: { M: { '50SL': { base: '20.00' }, '100XX': { base: '1' } }, F: {} } });
  assert.ok(e2.some((x) => /100XX/.test(x)) && e2.some((x) => /^M: mancano/.test(x)) && e2.some((x) => /^F: mancano/.test(x)));
});

test('Brema: punti da formula e da tabella (a scalini o in proporzione), soglia dei 300', () => {
  assert.equal(tempoMs('1:02.35'), 62350);
  assert.equal(tempoMs('1\'02"35'), 62350);
  // Formula: tempo uguale alla base = 1000.
  assert.equal(puntiTabella(ESEMPIO, 'M', '50SL', 20000), 1000);
  assert.equal(puntiTabella(ESEMPIO, 'M', '50SL', 25000), Math.floor(1000 * (20 / 25) ** 3));
  // Tabella a scalini: con 3:10.00 si prendono i punti di 3:15.00.
  assert.equal(puntiTabella(ESEMPIO, 'M', '4x100SL', tempoMs('3:10.00')), 900);
  assert.equal(puntiTabella(ESEMPIO, 'M', '4x100SL', tempoMs('6:00.00')), 0);
  const interp = leggiTabelle({ ...ESEMPIO_TABELLE, interpola: true }).tabelle;
  assert.equal(puntiTabella(interp, 'M', '4x100SL', tempoMs('3:10.00')), 950);
  // Sotto la soglia: 0.
  assert.equal(puntiBrema(ESEMPIO, 'F', '50SL', 40_000), 0);
  assert.ok(puntiBrema(ESEMPIO, 'F', '50SL', 30_000) >= 300);
});

const riga = (o) => ({
  sede: 'Piscina A', sx: 'M', staffetta: /^\dx/.test(o.c), x: null, y: 2008, cat: 'Juniores', ...o,
});

test('Brema: regole del regolamento (4 gare, un atleta per gara, 10 atleti, squalifiche, soglia, spareggio)', () => {
  const righe = [];
  // Squadra A: un atleta con 5 gare individuali (contano le 4 peggiori).
  for (const [c, t] of [['50SL', 24000], ['100SL', 52000], ['200SL', 115000], ['100DO', 60000], ['100FA', 58000]]) {
    righe.push(riga({ s: 'A', k: 'a1', n: 'Atleta A1', c, t }));
  }
  // Squadra A: due atleti nella stessa gara (conta il peggiore).
  righe.push(riga({ s: 'A', k: 'a2', n: 'Atleta A2', c: '200RA', t: 140000 }));
  righe.push(riga({ s: 'A', k: 'a3', n: 'Atleta A3', c: '200RA', t: 150000 }));
  // Squalificato (la diretta non dice di che tipo): 0 con la nota. Assente: fuori.
  righe.push(riga({ s: 'A', k: 'a4', n: 'Atleta A4', c: '100RA', t: null, x: 'Squalificato' }));
  righe.push(riga({ s: 'A', k: 'a5', n: 'Atleta A5', c: '400SL', t: null, x: 'Assente' }));
  // Sotto la soglia.
  righe.push(riga({ s: 'A', k: 'a6', n: 'Atleta A6', c: '1500SL', t: 30 * 60_000 }));
  // Staffette.
  righe.push(riga({ s: 'A', n: 'A', c: '4x100MI', t: 230_000 }));
  righe.push(riga({ s: 'A', n: 'A', c: '4x100SL', t: 210_000 }));
  // Squadra B: 11 atleti (contano i 10 con meno punti).
  for (let i = 0; i < 11; i++) righe.push(riga({ s: 'B', k: `b${i}`, n: `Atleta B${i}`, c: PROGRAMMA.M[i], t: null }));
  const tempiB = { '50SL': 25000, '100SL': 54000, '200SL': 118000, '400SL': 250000, '1500SL': 1_000_000, '100DO': 61000, '200DO': 132000, '100RA': 68000, '200RA': 148000, '100FA': 59000, '200FA': 130000 };
  for (const r of righe) if (r.s === 'B') r.t = tempiB[r.c];

  const { prestazioni, squadre } = calcolaBrema({ righe, tabelle: ESEMPIO });
  const di = (k, c) => prestazioni.find((p) => p.k === k && p.c === c);
  // 5 gare: la migliore non conta.
  const a1 = prestazioni.filter((p) => p.k === 'a1');
  assert.equal(a1.filter((p) => p.conta).length, 4);
  const migliore = a1.reduce((m, p) => (p.punti > m.punti ? p : m));
  assert.equal(migliore.conta, false);
  assert.equal(migliore.motivo, 'oltre4');
  // Due atleti nella stessa gara: conta il peggiore.
  assert.equal(di('a2', '200RA').conta, false);
  assert.equal(di('a2', '200RA').motivo, 'doppio');
  assert.equal(di('a3', '200RA').conta, true);
  // Squalificato: 0 con la nota; assente non c'è.
  assert.equal(di('a4', '100RA').punti, 0);
  assert.equal(di('a4', '100RA').motivo, 'squalifica');
  assert.equal(di('a5', '400SL'), undefined);
  // Sotto la soglia.
  assert.equal(di('a6', '1500SL').punti, 0);
  assert.equal(di('a6', '1500SL').motivo, 'sotto');
  // 11 atleti: quello con più punti resta fuori.
  const b = prestazioni.filter((p) => p.s === 'B');
  assert.equal(b.filter((p) => !p.conta).length, 1);
  const fuori = b.find((p) => !p.conta);
  assert.equal(fuori.motivo, 'oltre10');
  assert.ok(b.every((p) => p.punti <= fuori.punti));
  // Totali di squadra = somma delle prestazioni che contano; staffette per lo spareggio.
  const sqA = squadre.M.find((x) => x.s === 'A');
  assert.equal(sqA.punti, prestazioni.filter((p) => p.s === 'A' && p.conta).reduce((t, p) => t + p.punti, 0));
  assert.ok(sqA.mi > 0 && sqA.sl > 0);
  assert.equal(sqA.incompleta, true);
  // Spareggio: a parità di punti conta la 4x100 mista.
  const pari = posizioniSquadre([{ s: 'X', punti: 100, mi: 50, sl: 0 }, { s: 'Y', punti: 100, mi: 60, sl: 0 }]
    .sort((a, b2) => b2.punti - a.punti || b2.mi - a.mi));
  assert.deepEqual(pari.map((x) => [x.s, x.pos]), [['Y', 1], ['X', 2]]);
  // Atleti: solo le gare individuali che contano.
  const atl = classificaAtleti(prestazioni);
  assert.equal(atl.find((x) => x.k === 'a1').punti, a1.filter((p) => p.conta).reduce((t, p) => t + p.punti, 0));
  assert.ok(!atl.some((x) => x.n === 'A'));
  // Chi ha 0 punti in tutto (squalificato, sotto i 300) non è in classifica; squalifica di tipo non chiaro:
  // totale "provvisorio".
  assert.ok(!atl.some((x) => x.k === 'a4' || x.k === 'a6'));
  assert.equal(sqA.provvisorio, true);
  assert.equal(squadre.M.find((x) => x.s === 'B').provvisorio, undefined);
  // Atleti nascosti: fuori dalla classifica degli atleti (anche se nascosti dopo il calcolo).
  assert.ok(!classificaAtleti(prestazioni, (k) => k === 'a1').some((x) => x.k === 'a1'));
});

test('Brema: documento compatto (senza liste dentro liste) e ritorno', () => {
  const righe = [riga({ s: 'A|B', k: 'a1', n: 'Atleta', c: '50SL', t: 24000 }), riga({ s: 'A', n: 'A', c: '4x100MI', t: 230000 })];
  const calcolo = calcolaBrema({ righe, tabelle: ESEMPIO });
  const doc = documentoBrema({ calcolo, gara: 'g', sedi: ['Piscina A'], nome: 'Coppa Brema', adesso: 'ora', tabelle: ESEMPIO });
  assert.ok(doc.p.every((x) => typeof x === 'string'));
  assert.equal(typeof doc.tab, 'string');
  const ps = leggiPrestazioni(doc);
  assert.equal(ps.length, 2);
  assert.equal(ps[0].s, 'A/B');
  assert.equal(ps[0].t, 24000);
  assert.equal(ps[1].staffetta, true);
  assert.deepEqual(JSON.parse(doc.tab).gare.M['50SL'], ESEMPIO.gare.M['50SL']);
});

function dbFinto(iniziali = {}) {
  const docs = new Map(Object.entries(iniziali));
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const conta = { letture: 0, scritture: 0 };
  return {
    docs,
    conta,
    async leggi(p) { conta.letture++; return docs.has(p) ? copia(docs.get(p)) : null; },
    async scrivi(p, d) { conta.scritture++; docs.set(p, copia(d)); },
    async aggiorna(p, d) { conta.scritture++; docs.set(p, { ...docs.get(p), ...copia(d) }); },
    async elenca(coll) {
      const n = coll.split('/').length + 1;
      const out = [...docs.entries()].filter(([p]) => p.startsWith(`${coll}/`) && p.split('/').length === n)
        .map(([p, d]) => ({ id: p.split('/').pop(), ...copia(d) }));
      conta.letture += Math.max(1, out.length);
      return out;
    },
  };
}

test('Brema: giro del controllore (banner, ricalcolo solo quando serve)', async () => {
  const categoria = {
    sede: 'Piscina A',
    sx: 'M',
    nome: 'Assoluti maschi',
    eventi: [
      { c: '50SL', b: [{ r: [{ n: 'Atleta Uno', k: 'uno-2008', s: 'A', y: 2008, t: 24000 }, { n: 'Atleta Due', k: 'due-2007', s: 'B', y: 2007, x: 'Squalificato' }] }] },
      { c: '4x100SL', b: [{ r: [{ n: 'A', s: 'A', t: 210000 }] }] },
      { c: '50DO', b: [{ r: [{ n: 'Atleta Uno', k: 'uno-2008', s: 'A', y: 2008, t: 28000 }] }] },
    ],
  };
  const db = dbFinto({
    'config/brema': { attiva: true, gara: 'lbrema', nome: 'Coppa Brema 2026', fino: '2026-12-23', tabelle: JSON.stringify(ESEMPIO_TABELLE), versione: 'v1' },
    'meta/gare-diretta': { gare: [] },
    'gare/lbrema': { nome: 'Coppa Brema', sedi: ['Piscina A'] },
    'gare/lbrema/categorie/aa~m': categoria,
  });
  assert.deepEqual(righeDaDocumenti([categoria]).map((r) => r.c), ['50SL', '50SL', '4x100SL', '50DO']);
  const config = () => db.docs.get('config/brema');
  const uno = await aggiornaBrema({ db, config: config(), adesso: '2026-12-20T10:00:00Z', oggi: '2026-12-20', log: () => {} });
  assert.equal(uno.banner, 'acceso');
  assert.deepEqual(db.docs.get('meta/gare-diretta').brema, { nome: 'Coppa Brema 2026', fino: '2026-12-23' });
  const cl = db.docs.get('brema/classifica');
  // 50DO non è una gara della Brema: fuori.
  assert.equal(cl.p.length, 3);
  assert.equal(cl.squadre.M.length, 2);
  assert.equal(config().calcolato, 'v1');
  // Giro dopo senza novità: nessuna lettura della gara, nessuna scrittura.
  const prima = { ...db.conta };
  await aggiornaBrema({ db, config: config(), adesso: '2026-12-20T10:05:00Z', oggi: '2026-12-20', log: () => {} });
  assert.deepEqual(db.conta, prima);
  // La gara è stata aggiornata in questo giro: si ricalcola.
  await aggiornaBrema({ db, config: config(), toccate: ['lbrema'], adesso: '2026-12-20T10:10:00Z', oggi: '2026-12-20', log: () => {} });
  assert.ok(db.conta.scritture > prima.scritture);
  // Spenta in Admin (o dopo "fino"): il banner sparisce.
  assert.equal(bannerBrema({ ...config(), attiva: false }, '2026-12-20'), null);
  assert.equal(bannerBrema(config(), '2026-12-24'), null);
  db.docs.set('config/brema', { ...config(), attiva: false });
  const spenta = await aggiornaBrema({ db, config: config(), adesso: '2026-12-20T10:15:00Z', oggi: '2026-12-20', log: () => {} });
  assert.equal(spenta.banner, 'spento');
  assert.equal(db.docs.get('meta/gare-diretta').brema, null);
});

test('Brema: atleti nascosti, anche dopo la gara e a sezione spenta (punti alla squadra, niente nome)', async () => {
  const righe = [riga({ s: 'A', k: 'uno-2008', n: 'Atleta Uno', c: '50SL', t: 24000 }), riga({ s: 'A', k: 'due-2007', n: 'Atleta Due', c: '100SL', t: 52000 })];
  const nascoste = nascondi(righe, (k) => k === 'uno-2008');
  assert.equal(nascoste[0].k, null);
  assert.equal(nascoste[0].n, 'Atleta nascosto');
  assert.equal(nascoste[1].n, 'Atleta Due');
  const calcolo = calcolaBrema({ righe: nascoste, tabelle: ESEMPIO });
  const sq = calcolo.squadre.M[0];
  assert.equal(sq.punti, calcolo.prestazioni.reduce((t, p) => t + p.punti, 0));
  assert.ok(!classificaAtleti(calcolo.prestazioni).some((a) => a.n === 'Atleta nascosto'));

  const categoria = {
    sede: 'Piscina A', sx: 'M', nome: 'Assoluti maschi',
    eventi: [{ c: '50SL', b: [{ r: [{ n: 'Atleta Uno', k: 'uno-2008', s: 'A', y: 2008, t: 24000 }] }] }],
  };
  const db = dbFinto({
    'config/brema': { attiva: false, gara: 'lbrema', tabelle: JSON.stringify(ESEMPIO_TABELLE), versione: 'v1', calcolato: 'v1', firmaNascosti: 'f0', pubblicato: 'null' },
    'meta/gare-diretta': { gare: [] },
    'gare/lbrema': { nome: 'Coppa Brema', sedi: ['Piscina A'] },
    'gare/lbrema/categorie/aa~m': categoria,
  });
  // Sezione spenta, nessuna novità: niente da fare.
  await aggiornaBrema({ db, config: db.docs.get('config/brema'), firmaNascosti: 'f0', log: () => {} });
  assert.equal(db.docs.get('brema/classifica'), undefined);
  // Un atleta viene nascosto: si ricalcola anche a sezione spenta, e il nome sparisce.
  await aggiornaBrema({ db, config: db.docs.get('config/brema'), firmaNascosti: 'f1', eNascosto: (k) => k === 'uno-2008', log: () => {} });
  const doc = db.docs.get('brema/classifica');
  assert.ok(doc.p.every((x) => !x.includes('Atleta Uno') && !x.includes('uno-2008')));
  assert.equal(doc.squadre.M[0].punti > 0, true);
  assert.equal(db.docs.get('config/brema').firmaNascosti, 'f1');
});

test('Brema: tempo base, troncato (non arrotondato), senza tetto a 1000 (tetto solo con "massimo")', () => {
  const { tabelle, errori } = leggiTabelle({
    soglia: 300,
    gare: {
      M: Object.fromEntries(PROGRAMMA.M.map((c) => [c, { base: '50.00' }])),
      F: Object.fromEntries(PROGRAMMA.F.map((c) => [c, { base: '50.00' }])),
    },
  });
  assert.deepEqual(errori, []);
  // Anche le staffette con "base".
  assert.equal(puntiTabella(tabelle, 'M', '4x100SL', 50000), 1000);
  // 1000 × (50 / 51,23)³ = 929,69 → 929 (arrotondando sarebbe 930); 1000 × (50 / 54,42)³ = 775,59 → 775 (non 776);
  // 1000 × (50 / 52,95)³ = 842,00005 → 842.
  assert.equal(puntiTabella(tabelle, 'M', '100SL', 51230), 929);
  assert.equal(puntiTabella(tabelle, 'M', '100SL', 54420), 775);
  assert.equal(puntiTabella(tabelle, 'M', '100SL', 52950), 842);
  // Più veloce del tempo base: sopra 1000, troncato (1012,71 → 1012; nel Lazio si sono visti 1013 e 1014).
  assert.equal(puntiTabella(tabelle, 'M', '100SL', 49790), 1012);
  // Tutti i valori uguali al calcolo esatto con le frazioni.
  for (let t = 40000; t <= 90000; t += 10) {
    assert.equal(puntiTabella(tabelle, 'F', '200SL', t), Number((1000n * 50000n ** 3n) / BigInt(t) ** 3n));
  }
  // Con "massimo": 1150 il tetto c'è (senza, 40"00 darebbe 1953).
  assert.equal(puntiTabella(tabelle, 'M', '100SL', 40000), 1953);
  const json = {
    massimo: 1150,
    gare: {
      M: Object.fromEntries(PROGRAMMA.M.map((c) => [c, { base: '50.00' }])),
      F: Object.fromEntries(PROGRAMMA.F.map((c) => [c, { base: '50.00' }])),
    },
  };
  assert.equal(puntiTabella(leggiTabelle(json).tabelle, 'M', '100SL', 40000), 1150);
});

test('Brema: più gare scelte in Admin (una per giorno) messe insieme in una classifica', async () => {
  assert.deepEqual(gareScelte({ gara: 'x' }), ['x']);
  assert.deepEqual(gareScelte({ gare: ['a', 'b', 'a', ''], gara: 'a' }), ['a', 'b']);
  assert.deepEqual(gareScelte({ gare: [], gara: 'a' }), []);
  assert.deepEqual(gareScelte(null), []);
  const cat = (sede, s, t) => ({
    sede, sx: 'M', nome: 'Assoluti maschi',
    eventi: [{ c: '50SL', b: [{ r: [{ n: `Atleta ${s}`, k: `a-${s}`.toLowerCase(), s, y: 2008, t }] }] }],
  });
  const db = dbFinto({
    'config/brema': { attiva: true, gare: ['l13', 'l12'], gara: 'l13', nome: 'Coppa Brema 2026', tabelle: JSON.stringify(ESEMPIO_TABELLE), versione: 'v1' },
    'meta/gare-diretta': { gare: [] },
    'gare/l12': { nome: 'Campionato a squadre', dal: '2026-12-12', sedi: ['Conc. A/B'] },
    'gare/l12/categorie/aa~m': cat('Conc. A/B', 'A', 24000),
    'gare/l13': { nome: 'Campionato a squadre', dal: '2026-12-13', sedi: ['Conc. C/D', 'Conc. E'] },
    'gare/l13/categorie/aa~m~1': cat('Conc. C/D', 'C', 25000),
    'gare/l13/categorie/aa~m~2': cat('Conc. E', 'E', 26000),
  });
  const config = () => db.docs.get('config/brema');
  await aggiornaBrema({ db, config: config(), adesso: '2026-12-13T18:00:00Z', oggi: '2026-12-13', log: () => {} });
  assert.deepEqual(db.docs.get('meta/gare-diretta').brema, { nome: 'Coppa Brema 2026' });
  const cl = db.docs.get('brema/classifica');
  // Tutte e tre le squadre (dei due giorni) nella stessa classifica, gare in ordine di data.
  assert.deepEqual(cl.squadre.M.map((x) => x.s), ['A', 'C', 'E']);
  assert.deepEqual(cl.gare.map((g) => g.id), ['l12', 'l13']);
  assert.deepEqual(cl.gare[1].sedi, ['Conc. C/D', 'Conc. E']);
  assert.deepEqual(cl.sedi, ['Conc. A/B', 'Conc. C/D', 'Conc. E']);
  assert.equal(cl.gara, 'l12');
  // Si ricalcola quando arriva un risultato nuovo in una delle due gare, non in altre.
  const prima = { ...db.conta };
  await aggiornaBrema({ db, config: config(), toccate: ['altra'], adesso: '2026-12-13T18:05:00Z', oggi: '2026-12-13', log: () => {} });
  assert.deepEqual(db.conta, prima);
  await aggiornaBrema({ db, config: config(), toccate: ['l12'], adesso: '2026-12-13T18:10:00Z', oggi: '2026-12-13', log: () => {} });
  assert.ok(db.conta.scritture > prima.scritture);
  // Una gara scelta che non c'è (ancora): si calcola con quelle che ci sono.
  const log = [];
  db.docs.set('config/brema', { ...config(), gare: ['l12', 'manca'], versione: 'v2' });
  await aggiornaBrema({ db, config: config(), adesso: '2026-12-13T18:15:00Z', oggi: '2026-12-13', log: (x) => log.push(x) });
  assert.deepEqual(db.docs.get('brema/classifica').squadre.M.map((x) => x.s), ['A']);
  assert.ok(log.some((x) => x.includes('1 gare su 2')));
  // La sezione è solo del Lazio: una gara toscana scelta per sbaglio non conta (resta una gara normale).
  db.docs.set('gare/t20', { nome: 'Coppa Caduti di Brema', dal: '2026-12-20', regione: 'Toscana', sedi: ['Livorno'] });
  db.docs.set('gare/t20/categorie/aa~m', cat('Livorno', 'T', 23000));
  db.docs.set('config/brema', { ...config(), gare: ['l12', 't20'], versione: 'v3' });
  await aggiornaBrema({ db, config: config(), adesso: '2026-12-20T18:15:00Z', oggi: '2026-12-20', log: (x) => log.push(x) });
  assert.deepEqual(db.docs.get('brema/classifica').squadre.M.map((x) => x.s), ['A']);
  assert.deepEqual(db.docs.get('brema/classifica').gare.map((g) => g.id), ['l12']);
  assert.ok(log.some((x) => x.includes('non sono del Lazio')));
});
