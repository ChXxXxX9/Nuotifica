import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comprimiClassifica, apriClassifica, COMPRESSE_DAL } from '../src/compressione.js';
import { eseguiRichieste, comprimiVecchieClassifiche } from '../src/classifiche.js';

const DOPO = '2026-12-03T10:00:00Z';

test('classifiche compresse: si aprono uguali; errori e date di prima restano come sono', () => {
  const righe = Array.from({ length: 3000 }, (_, i) => `atleta-${i}-2010|Nome ${i} Società|2010|Società Nuoto ${i % 40}|${60000 + i}|2026-11-0${1 + (i % 8)}`).join('~');
  const doc = {
    agg: DOPO, righe, b: { 'atleta-1-2010': 2 }, bd: DOPO, p: { 'atleta-1-2010': 1 }, parziale: false,
  };
  const z = comprimiClassifica(doc, DOPO);
  assert.deepEqual(Object.keys(z).sort(), ['agg', 'z']);
  assert.equal(z.agg, DOPO);
  assert.deepEqual(apriClassifica(z), doc);
  // Molto più leggera (il Realtime Database non comprime le risposte).
  assert.ok(JSON.stringify(z).length * 3 < JSON.stringify(doc).length, `${JSON.stringify(z).length} su ${JSON.stringify(doc).length}`);
  // Errori e classifiche scritte prima della data: come prima.
  const errore = { errore: 'fonte non raggiungibile', agg: DOPO };
  assert.deepEqual(comprimiClassifica(errore, DOPO), errore);
  assert.deepEqual(comprimiClassifica(doc, '2026-12-01T10:00:00Z'), doc);
  assert.deepEqual(apriClassifica(doc), doc);
  assert.equal(apriClassifica(null), null);
  assert.ok(Date.parse(COMPRESSE_DAL) > Date.parse('2026-11-29T23:59:00+01:00'));
});

test('classifiche su richiesta dopo la data: scritte compresse, movimenti dalla classifica compressa di prima', async () => {
  const campione = readFileSync(new URL('./campioni/graduatoria.json', import.meta.url), 'utf8');
  const docs = new Map([['richieste/a', { st: '2026', v: 25, c: '100SL', sx: 'M', reg: 'it', cat: 'tutte', creato: '1' }]]);
  const db = {
    async elenca(c) { return [...docs].filter(([p]) => p.startsWith(`${c}/`)).map(([p, d]) => ({ id: p.split('/')[1], ...d })); },
    async leggi(p) { return docs.get(p) ?? null; },
    async scrivi(p, d) { docs.set(p, d); },
    async elimina(p) { docs.delete(p); },
  };
  const rt = new Map();
  const rtdb = { async leggi(p) { return rt.get(p) ?? null; }, async scrivi(p, d) { rt.set(p, JSON.parse(JSON.stringify(d))); } };
  const scarica = async () => campione;
  await eseguiRichieste({ db, rtdb, fonti: { naz: 'N?x=1' }, scarica, adesso: DOPO, log: () => {} });
  const scritta = rt.get('cl/2026-25-100SL-M-it-tutte');
  assert.deepEqual(Object.keys(scritta).sort(), ['agg', 'z']);
  const aperta = apriClassifica(scritta);
  assert.ok(aperta.righe.split('~').length >= 1);
  assert.ok(aperta.b && aperta.p);
  // Il giorno dopo: si rifà leggendo quella compressa per i movimenti (la base resta quella di ieri).
  docs.set('richieste/a', { st: '2026', v: 25, c: '100SL', sx: 'M', reg: 'it', cat: 'tutte', creato: '2' });
  await eseguiRichieste({ db, rtdb, fonti: { naz: 'N?x=1' }, scarica, adesso: '2026-12-04T10:00:00Z', log: () => {} });
  const seconda = apriClassifica(rt.get('cl/2026-25-100SL-M-it-tutte'));
  assert.equal(seconda.bd, DOPO);
  assert.deepEqual(seconda.b, aperta.b);
  assert.equal(seconda.righe, aperta.righe);
});

test('classifiche scritte prima: compresse di notte una volta sola, dopo la data; errori e rifatte non si toccano', async () => {
  const albero = {
    cl: {
      vecchia: { agg: '2026-11-20T10:00:00Z', righe: 'a|A|2010|S|60000|~b|B|2010|S|61000|', b: { a: 1, b: 2 }, p: { a: 1, b: 2 }, bd: 'x', parziale: false },
      errore: { agg: '2026-11-20T10:00:00Z', errore: 'fonte non raggiungibile' },
      nuova: comprimiClassifica({ agg: DOPO, righe: 'c|C|2011|S|59000|' }, DOPO),
    },
  };
  const prendi = (p) => p.split('/').reduce((x, k) => (x == null ? undefined : x[k]), albero);
  const scritte = [];
  const rtdb = {
    async chiavi(p) { return new Set(Object.keys(prendi(p) ?? {})); },
    async leggi(p) { const v = prendi(p); return v === undefined ? null : JSON.parse(JSON.stringify(v)); },
    async scrivi(p, v) { scritte.push(p); albero.cl[p.split('/')[1]] = v; },
  };
  assert.equal(await comprimiVecchieClassifiche({ rtdb, adesso: '2026-12-01T10:00:00Z', log: () => {} }), 0);
  assert.equal(await comprimiVecchieClassifiche({ rtdb, adesso: DOPO, log: () => {} }), 1);
  assert.deepEqual(scritte, ['cl/vecchia']);
  assert.deepEqual(Object.keys(albero.cl.vecchia).sort(), ['agg', 'z']);
  assert.equal(apriClassifica(albero.cl.vecchia).righe, 'a|A|2010|S|60000|~b|B|2010|S|61000|');
  assert.deepEqual(apriClassifica(albero.cl.vecchia).b, { a: 1, b: 2 });
  assert.equal(albero.cl.errore.errore, 'fonte non raggiungibile');
  assert.equal(await comprimiVecchieClassifiche({ rtdb, adesso: DOPO, log: () => {} }), 0);
});
