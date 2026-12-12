import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confrontaLimiti } from '../src/gare.js';
import { leggiGara } from '../src/tempi.js';

test('tempi limite: con il periodo per qualificarsi contano solo i tempi nel periodo', () => {
  const base = {
    nome: 'Regionali', st: '2026', vasca: 25, t: { '100SL|M|*': 60000 },
  };
  const tempo = (data) => ({
    t: 59000, data, y: 2008, sesso: 'M', vasca: 25, gara: leggiGara('100 m Stile Libero'),
  });
  // Senza periodo: la stagione del set.
  assert.equal(confrontaLimiti(tempo('2026-11-29'), [base]).limite, 'Regionali');
  assert.equal(confrontaLimiti(tempo('2026-06-01'), [base]).limite, undefined);
  // Con il periodo: dentro sì, prima (tempi vecchi) e dopo (chiuso) no; anche a cavallo di due stagioni.
  const conPeriodo = { ...base, dal: '2026-06-01', al: '2027-03-15' };
  assert.equal(confrontaLimiti(tempo('2026-06-01'), [conPeriodo]).limite, 'Regionali');
  assert.equal(confrontaLimiti(tempo('2026-05-31'), [conPeriodo]).limite, undefined);
  assert.equal(confrontaLimiti(tempo('2027-03-16'), [conPeriodo]).limite, undefined);
});

test('gare: un tempo impossibile (valore provvisorio sbagliato della fonte) si salta', async () => {
  const { tempoPossibile } = await import('../src/gare.js');
  assert.equal(tempoPossibile({ ms: 4930, gara: leggiGara('1500 m Stile Libero') }), false);
  assert.equal(tempoPossibile({ ms: 20880, gara: leggiGara('50 m Stile Libero') }), true);
  assert.equal(tempoPossibile({ ms: 188240, gara: leggiGara('4x100 m Stile Libero') }), true);
  assert.equal(tempoPossibile({ ms: null, gara: leggiGara('100 m Dorso') }), true);
});
