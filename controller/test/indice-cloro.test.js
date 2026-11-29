import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GARE_INDICE, punteggiGare, indiceDaPunteggi, indiceStagione, ordinaClassifica, indiceSquadraSempre,
  tempiPerAtleta, indiciSquadraStagione, bonusStagione, fasciaIndice, eCategoriaIndice,
} from '../src/indice-cloro.js';
import { datiClassificaIndice, voceIndice } from '../src/graduatorie.js';
import { riassuntoSquadra, leggiRiassuntoSquadra, rigaSquadra } from '../src/dati-italia.js';
import { tabella } from '../src/punti.js';

// Riferimenti finti, solo numeri: D 10 in vasca da 25, nessuna correzione delle gare, bonus età 100 a 12 anni.
const zeri = (n) => new Array(n).fill(0);
const fasce = ['Esordienti', 'fino a 14', '15-17', '18 e oltre'];
const RIF = {
  conclusa: 2025,
  tab: '2026-09-01',
  eta0: 9,
  eta1: 30,
  zDa: 2020,
  D: Object.fromEntries(['M', 'F'].flatMap((sx) => fasce.map((f) => [`${sx}|${f}`, new Array(18).fill(10)]))),
  G: Object.fromEntries(['M', 'F'].flatMap((sx) => fasce.map((f) => [`${sx}|${f}`, zeri(72)]))),
  S: 40,
  Z: { M: { s2020: 30, s2025: 5 }, F: { s2020: 20, s2025: 0 } },
  B: Object.fromEntries(['M', 'F'].flatMap((sx) => GARE_INDICE.map((c) => [`${sx}|${c}`, [300, 250, 200, 100, 60, 30, 10, ...zeri(15)]]))),
};
const base = (v, c, sx = 'M') => tabella(v, RIF.tab)[sx][c];
/** Tempo (millesimi) che vale `p` punti World Aquatics con la tabella del documento. */
const tempoDa = (p, c, v = 50, sx = 'M') => Math.round((1000 * base(v, c, sx)) / Math.cbrt(p / 1000));

test('età, categoria e fascia', () => {
  assert.equal(eCategoriaIndice('M', 13), false);
  assert.equal(eCategoriaIndice('M', 14), true);
  assert.equal(eCategoriaIndice('F', 13), true);
  assert.equal(fasciaIndice('F', 12), 'Esordienti');
  assert.equal(fasciaIndice('M', 14), 'fino a 14');
  assert.equal(fasciaIndice('F', 17), '15-17');
  assert.equal(fasciaIndice('M', 18), '18 e oltre');
});

test('50/30/20 delle 3 gare diverse migliori; quelle che mancano valgono 0', () => {
  assert.deepEqual(indiceDaPunteggi([['100SL', 700], ['200SL', 650], ['400SL', 600], ['50SL', 100]]), { valore: 665, completo: true, gare: ['100SL', '200SL', '400SL'] });
  assert.deepEqual(indiceDaPunteggi([['100SL', 700], ['200SL', 650]]), { valore: 545, completo: false, gare: ['100SL', '200SL'] });
  assert.equal(indiceDaPunteggi([]), null);
});

test('punteggio di una gara: P − D (solo vasca da 25) + bonus + Z (+ S per le femmine), la vasca migliore', () => {
  const adulto = { sx: 'M', y: 2000 }; // 26 anni nel 2025: niente bonus
  const f = punteggiGare([
    { c: '100SL', v: 50, t: tempoDa(600, '100SL', 50) },
    { c: '100SL', v: 25, t: tempoDa(605, '100SL', 25) }, // 605 − 10 = 595: vale la vasca da 50
    { c: '200SL', v: 25, t: tempoDa(500, '200SL', 25) },
    { c: '4X100SL', v: 50, t: 200000 }, // staffetta: non conta
  ], adulto, 2025, RIF, RIF.B);
  const m = Object.fromEntries(f);
  assert.equal(Object.keys(m).length, 2);
  assert.ok(Math.abs(m['100SL'] - 605) < 0.5); // 600 + Z 5
  assert.ok(Math.abs(m['200SL'] - 495) < 0.5); // 500 − 10 + 5
  const ragazza = punteggiGare([{ c: '100SL', v: 50, t: tempoDa(400, '100SL', 50, 'F') }], { sx: 'F', y: 2013 }, 2025, RIF, RIF.B);
  // 13 anni: bonus 60, Z 0, S 40.
  assert.ok(Math.abs(ragazza[0][1] - (400 + 60 + 0 + 40)) < 0.5);
});

test('Z: prima della prima stagione valida si usa la sua, la stagione in corso usa l\'ultima conclusa', () => {
  const t = [{ c: '100SL', v: 50, t: tempoDa(600, '100SL', 50) }];
  const a = { sx: 'M', y: 1970 };
  const vecchio = indiceStagione(t, a, 1995, RIF, RIF.B); // come il 2020: Z 30
  const inCorso = indiceStagione(t, a, 2026, RIF, RIF.B); // come il 2025: Z 5
  assert.equal(vecchio.valore, Math.round(0.5 * 630));
  assert.equal(inCorso.valore, Math.round(0.5 * 605));
});

test('bonus della stagione: quello della stagione conclusa per le stagioni passate, B per le ultime', () => {
  const vecchi = { 2019: { x: 1 } };
  assert.equal(bonusStagione(RIF, 2026, vecchi), RIF.B);
  assert.equal(bonusStagione(RIF, 2025, vecchi), RIF.B);
  assert.deepEqual(bonusStagione(RIF, 2019, vecchi), { x: 1 });
  assert.equal(bonusStagione(RIF, 2018, vecchi), null);
  assert.deepEqual(punteggiGare([{ c: '100SL', v: 50, t: 60000 }], { sx: 'M', y: 2000 }, 2018, RIF, null), []);
});

test('classifica: prima chi ha 3 gare, poi gli altri in fondo', () => {
  const ord = ordinaClassifica([
    { k: 'a', valore: 500, completo: false }, { k: 'b', valore: 400, completo: true }, { k: 'c', valore: 450, completo: true },
  ]);
  assert.deepEqual(ord.map((x) => x.k), ['c', 'b', 'a']);
});

test('indice di squadra di sempre: media delle stagioni piene, la stagione in corso entra solo se alza la media', () => {
  const s = (st, valore, completo = true, cat = true) => ({
    st, valore, completo, cat,
  });
  assert.deepEqual(indiceSquadraSempre([s(2023, 500), s(2024, 600), s(2026, 540)], 2025), { valore: 550, stagioni: 2, soloInCorso: false });
  assert.deepEqual(indiceSquadraSempre([s(2023, 500), s(2024, 600), s(2026, 560)], 2025), { valore: 553, stagioni: 3, soloInCorso: false });
  // Stagioni non piene (meno di 3 gare, o da Esordiente) non contano.
  assert.deepEqual(indiceSquadraSempre([s(2023, 900, false), s(2024, 600), s(2022, 800, true, false)], 2025), { valore: 600, stagioni: 1, soloInCorso: false });
  assert.deepEqual(indiceSquadraSempre([s(2026, 480)], 2025), { valore: 480, stagioni: 1, soloInCorso: true });
  assert.equal(indiceSquadraSempre([s(2024, 480, false)], 2025), null);
});

test('tempi di una squadra per atleta: senza passaggi, solo gare individuali', () => {
  const per = tempiPerAtleta({ '50|100SL|M': ['a|60000|2025-12-01', 'b|61000|2025-12-01|p'], '25|4X50SL|M': 'a|100000|2025-12-01', '25|200SL|M': 'a|130000|2025-12-02|f~b|131000|2025-12-02' });
  assert.deepEqual(per.get('a'), [{ c: '100SL', v: 50, t: 60000 }, { c: '200SL', v: 25, t: 130000 }]);
  assert.deepEqual(per.get('b'), [{ c: '200SL', v: 25, t: 131000 }]);
});

test('indici della stagione di una squadra: solo atleti di Categoria', () => {
  const info = new Map([['grande', { y: 2008, sx: 'M' }], ['piccolo', { y: 2014, sx: 'M' }]]);
  const tab = {
    '50|100SL|M': [`grande|${tempoDa(600, '100SL')}|2025-12-01`, `piccolo|${tempoDa(300, '100SL')}|2025-12-01`],
    '50|200SL|M': [`grande|${tempoDa(550, '200SL')}|2025-12-01`],
  };
  const voci = indiciSquadraStagione(tab, info, 2025, RIF, RIF.B);
  assert.deepEqual(voci.map((v) => v.k), ['grande']);
  assert.equal(voci[0].completo, false);
});

test('classifica dell\'Indice del Lazio: in fondo con "i" chi ha meno di 3 gare, movimenti solo per chi ha la posizione', () => {
  const adesso = '2026-11-29T10:00:00.000Z';
  const voci = [
    {
      k: 'a', n: 'Anna', y: 2009, s: 'Uno', valore: 500, completo: true, gare: ['100SL', '200SL', '50SL'],
    },
    {
      k: 'b', n: 'Bea', y: 2009, s: 'Due', valore: 700, completo: false, gare: ['100SL', '200SL'],
    },
    {
      k: 'c', n: 'Cara', y: 2008, s: 'Uno', valore: 650, completo: true, gare: ['100RA', '200RA', '50RA'],
    },
  ];
  const dati = datiClassificaIndice(voci, null, adesso, true);
  assert.deepEqual(dati.righe, [
    'c|Cara|2008|Uno|650|100RA,200RA,50RA',
    'a|Anna|2009|Uno|500|100SL,200SL,50SL',
    'b|Bea|2009|Due|700|100SL,200SL|i',
  ]);
  assert.deepEqual(dati.b, { c: 1, a: 2 });
  assert.deepEqual(dati.p, { c: 1, a: 2 });
  const passata = datiClassificaIndice(voci, null, adesso, false);
  assert.equal(passata.b, undefined);
});

test('voce dell\'Indice: niente Esordienti, niente passaggi', () => {
  const ind = { rif: RIF, bonus: {} };
  const tempi = (sx) => [
    { c: '100SL', v: 50, t: tempoDa(500, '100SL', 50, sx) },
    { c: '200SL', v: 50, t: tempoDa(900, '200SL', 50, sx), tp: 'p' },
  ];
  assert.equal(voceIndice({
    k: 'e', n: 'E', y: 2013, s: 'X', sx: 'M', risultati: tempi('M'),
  }, 2025, ind), null); // 13 anni, maschio: Esordiente
  const v = voceIndice({
    k: 'r', n: 'R', y: 2013, s: 'X', sx: 'F', risultati: tempi('F'),
  }, 2025, ind); // 13 anni, femmina: Categoria
  assert.deepEqual(v.gare, ['100SL']);
  assert.equal(v.completo, false);
  assert.equal(voceIndice({ k: 'x', y: 2000, sx: 'M', risultati: tempi('M') }, 2025, null), null);
});

test('riassunto della squadra: indice di sempre nuovo (ic3)', () => {
  const tempi = (k, ...p) => p.map(([c, q]) => [c, k, q]);
  const stagione = (st, membri, righe) => {
    const t = new Map();
    for (const [c, k, q] of righe) {
      const kt = `50|${c}|M`;
      if (!t.has(kt)) t.set(kt, new Map());
      t.get(kt).set(k, { t: tempoDa(q, c), d: `${st + 1}-01-10` });
    }
    return rigaSquadra({ n: 'Squadra', reg: '12', membri, t });
  };
  const membri = new Map([['a', { n: 'Aldo', y: 2000, sx: 'M' }], ['b', { n: 'Bruno', y: 2000, sx: 'M' }]]);
  const doc = {
    s2024: stagione(2024, membri, [...tempi('a', ['100SL', 600], ['200SL', 600], ['400SL', 600]), ...tempi('b', ['100SL', 700])]),
    s2025: stagione(2025, membri, [...tempi('a', ['100SL', 500], ['200SL', 500], ['400SL', 500])]),
  };
  const indice = { rif: RIF, bonus: { 2024: RIF.B }, conclusa: 2025 };
  const r = riassuntoSquadra(doc, indice);
  const sq = leggiRiassuntoSquadra(r);
  assert.equal(sq.ic3.length, 2);
  const [a, b] = sq.ic3;
  assert.equal(a.k, 'a');
  assert.equal(a.completo, true);
  assert.equal(a.stagioni, 2);
  // 2024: 600 (nel documento finto non c'è la Z del 2024); 2025: 600 − 100 + Z 5 = 505 → media 552,5
  assert.ok(Math.abs(a.valore - 553) <= 1);
  assert.equal(b.k, 'b');
  assert.equal(b.completo, false);
  assert.equal(riassuntoSquadra(doc).ic3, undefined);
});

test('indice di squadra di sempre: migliori prestazioni di sempre, gara per gara, solo da Categoria', async () => {
  const { indiciSquadraMigliori, migliorePerGara } = await import('../src/indice-cloro.js');
  assert.deepEqual(migliorePerGara([[['100SL', 500], ['200SL', 450]], [['100SL', 480], ['50SL', 300]]]), [['100SL', 500], ['200SL', 450], ['50SL', 300]]);
  // Aldo (2000): 3 gare in 3 stagioni diverse, ognuna con la Z della sua stagione (finta: 0 nel 2023, 5 nel 2025).
  // Marco (2012): nel 2025 ha 14 anni (Categoria), nel 2024 ne aveva 13 (Esordiente): quella stagione non conta.
  const info = new Map([['aldo', { y: 2000, sx: 'M' }], ['marco', { y: 2012, sx: 'M' }]]);
  const tabelle = {
    2023: { '50|100SL|M': [`aldo|${tempoDa(600, '100SL')}|2024-01-10`] },
    2024: { '50|200SL|M': [`aldo|${tempoDa(550, '200SL')}|2025-01-10`, `marco|${tempoDa(900, '200SL')}|2025-01-10`] },
    2025: {
      '50|400SL|M': [`aldo|${tempoDa(500, '400SL')}|2026-01-10`],
      '50|100SL|M': [`aldo|${tempoDa(400, '100SL')}|2026-01-10`, `marco|${tempoDa(300, '100SL')}|2026-01-10`],
    },
  };
  const voci = indiciSquadraMigliori(tabelle, info, RIF, () => RIF.B);
  const aldo = voci.find((v) => v.k === 'aldo');
  assert.equal(aldo.completo, true);
  assert.deepEqual(aldo.gare, ['100SL', '200SL', '400SL']);
  // 600 (2023, Z 0), 550 (2024, Z 0), 505 (2025, Z 5) → 300 + 165 + 101 = 566
  assert.ok(Math.abs(aldo.valore - 566) <= 1);
  const marco = voci.find((v) => v.k === 'marco');
  assert.equal(marco.completo, false);
  assert.deepEqual(marco.gare, ['100SL']);
  assert.deepEqual(voci.map((v) => v.k), ['aldo', 'marco']);
});
