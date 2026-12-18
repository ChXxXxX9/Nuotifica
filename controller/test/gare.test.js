import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  inMs, formatta, leggiGara, nomeProprio, chiaveAtleta, nomeCategoria, oggiRoma,
} from '../src/tempi.js';
import { punti } from '../src/punti.js';
import {
  periodo, leggiElenco, raggruppa, leggiRisultati, indovinaVasca,
} from '../src/live.js';
import {
  costruisciSede, aggiornaGare, stagione, leggiNoti,
} from '../src/gare.js';

const campione = (nome) => readFileSync(new URL(`./campioni/${nome}`, import.meta.url), 'utf8');

test('tempi: lettura e scrittura', () => {
  assert.equal(inMs('58.88'), 58_880);
  assert.equal(inMs("2'05.40"), 125_400);
  assert.equal(inMs('2\'05"40'), 125_400);
  assert.equal(inMs('1:02.45'), 62_450);
  assert.equal(inMs("15'08.24"), 908_240);
  assert.equal(inMs('ASS'), null);
  assert.equal(inMs('SQ'), null);
  assert.equal(formatta(125_400), '2\'05"40');
  assert.equal(formatta(58_880), '58"88');
  assert.equal(formatta(62_050), '1\'02"05');
});

test('gare, nomi e categorie', () => {
  assert.deepEqual(leggiGara('200 m Stile Libero').codice, '200SL');
  assert.equal(leggiGara('50 Farfalla').codice, '50FA');
  assert.equal(leggiGara('400 m Misti').breve, '400 MI');
  assert.equal(leggiGara('4x50 m Stile Libero').staffetta, true);
  assert.equal(leggiGara('50 m Trasporto manichino'), null);
  assert.equal(nomeProprio("D'ANGELO"), "D'Angelo");
  assert.equal(nomeProprio('DE ROSSI'), 'De Rossi');
  assert.equal(chiaveAtleta('De Rossi', 'Luca', 2012), 'de-rossi-luca-2012');
  assert.equal(nomeCategoria('ES/A FEMMINE 2016'), 'Esordienti A femmine 2016');
  assert.equal(nomeCategoria('ASSOLUTI MASCHI'), 'Assoluti maschi');
});

test('punti World Aquatics', () => {
  // 200 SL uomini, vasca corta 2026/27: base 98.61 → 1'45"12 = 825 punti.
  assert.equal(punti(105_120, '200SL', 'M', 25, '2026-10-31'), 825);
  // Record del mondo = 1000.
  assert.equal(punti(19_900, '50SL', 'M', 25, '2026-10-01'), 1000);
  assert.equal(punti(60_000, '4x50SL', 'M', 25, '2026-10-01'), null);
  assert.equal(punti(60_000, '100MI', 'M', 50, '2026-07-01'), null); // non esiste in vasca lunga
});

test('periodo delle gare', () => {
  assert.deepEqual(periodo('07-08/11/2026'), { dal: '2026-11-07', al: '2026-11-08' });
  assert.deepEqual(periodo('31-01/10-11/2026'), { dal: '2026-10-31', al: '2026-11-01' });
  assert.deepEqual(periodo('07/11/2026'), { dal: '2026-11-07', al: '2026-11-07' });
  assert.deepEqual(periodo('30-02/12-01/2027'), { dal: '2026-12-30', al: '2027-01-02' });
  assert.equal(indovinaVasca('Campionato Regionale di Categoria 2026 - V.L.', '2026-03-01'), 50);
  assert.equal(indovinaVasca('Campionato Regionale Assoluto V.C. 2026', '2026-07-01'), 25);
  assert.equal(stagione('2026-11-07'), '2026');
  assert.equal(stagione('2026-07-07'), '2025');
});

test('elenco delle ultime gare: sedi raggruppate, niente propaganda', () => {
  const voci = leggiElenco(campione('elenco.html'));
  assert.ok(voci.length >= 10);
  assert.ok(voci.every((v) => !/propaganda/i.test(v.titolo)));
  const gruppi = raggruppa(voci);
  const lanzi = gruppi.find((g) => /Lanzi/.test(g.nome));
  assert.equal(lanzi.sedi.length, 4);
  assert.equal(lanzi.dal, '2026-11-07');
  // Stesso nome con spazi diversi = stessa gara.
  const categoria = gruppi.filter((g) => /Regionale di Categoria 2026/.test(g.nome));
  assert.equal(categoria.length, 1);
  assert.equal(categoria[0].vasca, 50);
});

test('risultati di una sede: tempi, stati e parziali', () => {
  const righe = leggiRisultati(campione('gara-assoluti.json'));
  assert.equal(righe.length, 64);
  const prima = righe[0];
  assert.equal(prima.gara.codice, '100DO');
  assert.equal(prima.sesso, 'F');
  assert.equal(prima.ms, 58_880);
  assert.deepEqual(prima.parziali, [{ m: 50, ms: 28_260, p: 1 }]);
  assert.match(prima.atleta.chiave, /^[a-z-]+-\d{4}$/);
  const millecinque = righe.find((r) => r.gara.codice === '1500SL' && r.ms);
  assert.ok(millecinque.parziali.length >= 20);
});

test('personali e stagionali: PB solo se migliora, badge ricordati tra un giro e l\'altro', () => {
  const gara = { id: 'g1', nome: 'Prova', luogo: 'Roma', dal: '2026-11-07', vasca: 25 };
  const riga = (id, ms, data = '2026-11-07') => ({
    id, categoria: 'RAGAZZI MASCHI', sesso: 'M', gara: leggiGara('100 m Stile Libero'), turno: '001',
    batteria: 1, corsia: 4, posizione: 1, ms, stato: null, data,
    atleta: { chiave: 'ferri-luca-2012', nome: 'Luca Ferri', anno: 2012, naz: 'ITA', codice: '1' },
    societa: 'Aurora', parziali: [],
  });
  const primati = new Map([['primati/25-100SL-M', { 'ferri-luca-2012': '63000|63000|2026' }]]);
  const uno = costruisciSede({ gara, sede: 'abcdef1234', piscina: 'P', righe: [riga('r1', 62_450)], primati });
  const r1 = [...uno.documenti.values()][0].eventi[0].b[0].r[0];
  assert.equal(r1.b, 'PB');
  assert.equal(r1.dp, -550);
  assert.equal(primati.get('primati/25-100SL-M')['ferri-luca-2012'], '62450|62450|2026');
  assert.equal(uno.atleti.get('ferri-luca-2012').risultati[0].b, 'PB');

  // Giro dopo: la stessa riga non è nuova e tiene il suo PB, anche se il primato è già aggiornato.
  const noti = leggiNoti(uno.ricorda);
  const due = costruisciSede({ gara, sede: 'abcdef1234', piscina: 'P', righe: [riga('r1', 62_450)], primati, noti });
  assert.equal([...due.documenti.values()][0].eventi[0].b[0].r[0].b, 'PB');
  assert.equal(due.nuove.length, 0);
  assert.equal(due.atleti.size, 0);

  // Un tempo peggiore del personale ma migliore dello stagionale (nuova stagione) → niente PB.
  primati.set('primati/25-100SL-M', { 'ferri-luca-2012': '60000|64000|2026' });
  const tre = costruisciSede({ gara, sede: 'x', piscina: 'P', righe: [riga('r2', 63_500)], primati });
  assert.equal([...tre.documenti.values()][0].eventi[0].b[0].r[0].b, 'SB');
});

test('personali e stagionali dallo storico: una rilettura non toglie i PB, i turni contano in ordine', () => {
  const gara = { id: 'g1', nome: 'Prova', luogo: 'Roma', dal: '2026-11-07', vasca: 25 };
  const riga = (id, ms, turno, data = '2026-11-07') => ({
    id, categoria: 'RAGAZZI MASCHI', sesso: 'M', gara: leggiGara('100 m Stile Libero'), turno,
    batteria: 1, corsia: 4, posizione: 1, ms, stato: null, data,
    atleta: { chiave: 'ferri-luca-2012', nome: 'Luca Ferri', anno: 2012, naz: 'ITA', codice: '1' },
    societa: 'Aurora', parziali: [],
  });
  // I primati contengono già il tempo della batteria (gara letta prima): con i primati il PB si perdeva.
  const primati = new Map([['primati/25-100SL-M', { 'ferri-luca-2012': '62450|62450|2026' }]]);
  const storia = new Map([['ferri-luca-2012', [
    { c: '100SL', v: 25, t: 63_000, d: '2026-10-11' },
    { c: '100SL', v: 25, t: 62_450, d: '2026-11-07', i: 'g1|r1' }, // questa stessa gara: non conta
    { c: '100SL', v: 50, t: 61_000, d: '2026-09-01' }, // altra vasca
  ]]]);
  const uno = costruisciSede({
    gara, sede: 'abcdef1234', piscina: 'P', righe: [riga('r2', 62_100, '002'), riga('r1', 62_450, '001')], primati, storia, ricalcola: true,
  });
  const righe = [...uno.documenti.values()][0].eventi[0].b.flatMap((b) => b.r);
  const per = Object.fromEntries(righe.map((x) => [x.t, x]));
  assert.equal(per[62_450].b, 'PB');
  assert.equal(per[62_450].dp, -550);
  assert.equal(per[62_100].b, 'PB'); // la finale migliora la batteria
  assert.equal(per[62_100].dp, -350);
  assert.equal(uno.nuove.length, 0); // ricalcolo: niente notifiche né schede
  assert.equal(uno.atleti.size, 0);

  // Senza tempi prima (esordio) niente PB.
  const due = costruisciSede({
    gara, sede: 'abcdef1234', piscina: 'P', righe: [riga('r1', 62_450, '001')], primati: new Map(), storia: new Map([['ferri-luca-2012', []]]),
  });
  assert.equal([...due.documenti.values()][0].eventi[0].b[0].r[0].b, undefined);
});

// Firestore finto, con le operazioni usate dal giro delle gare.
function dbFinto() {
  const docs = new Map();
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const conta = { letture: 0, scritture: 0 };
  return {
    docs,
    conta,
    async leggi(p) { conta.letture++; return docs.has(p) ? copia(docs.get(p)) : null; },
    async scrivi(p, d) { conta.scritture++; docs.set(p, copia(d)); },
    async aggiorna(p, d) { conta.scritture++; docs.set(p, { ...docs.get(p), ...copia(d) }); },
    async scriviTanti(elenco) { for (const { percorso, dati } of elenco) await this.scrivi(percorso, dati); },
    async leggiTanti(percorsi) { return new Map(percorsi.map((p) => [p, docs.has(p) ? copia(docs.get(p)) : null])); },
    async commit(elenco) {
      for (const w of elenco) {
        conta.scritture++;
        const prima = docs.get(w.percorso) ?? {};
        const dopo = { ...prima, ...copia(w.dati ?? {}) };
        for (const [campo, valori] of Object.entries(w.aggiungi ?? {})) {
          const esistenti = dopo[campo] ?? [];
          for (const v of valori) if (!esistenti.some((e) => JSON.stringify(e) === JSON.stringify(v))) esistenti.push(copia(v));
          dopo[campo] = esistenti;
        }
        for (const campo of w.oraServer ?? []) dopo[campo] = 'ora';
        docs.set(w.percorso, dopo);
      }
    },
    async elenca(collezione) {
      return [...docs.entries()].filter(([p]) => p.startsWith(`${collezione}/`) && p.split('/').length === 2)
        .map(([p, d]) => ({ id: p.split('/')[1], ...copia(d) }));
    },
    async contieneUno(collezione, campo, valori) {
      return [...docs.entries()]
        .filter(([p, d]) => p.startsWith(`${collezione}/`) && (d[campo] ?? []).some((v) => valori.includes(v)))
        .map(([p, d]) => ({ id: p.split('/')[1], ...copia(d) }));
    },
  };
}

test('giro delle gare: primo giro senza notifiche, poi notifica a chi segue l\'atleta', async () => {
  const db = dbFinto();
  const elenco = campione('elenco.html');
  let assoluti = campione('gara-assoluti.json');
  const esordienti = campione('gara-esordienti.json');
  const fonti = { live: 'L/', liveGara: 'G/' };
  const scarica = async (url) => {
    if (url === 'L/') return elenco;
    if (url.startsWith('G/72a5f6')) return assoluti;
    return esordienti;
  };
  const inviati = [];
  const invio = { async push(token, m) { inviati.push({ token, ...m }); return 'ok'; } };
  // Siamo durante il Regionale Assoluto (31/10 - 01/11).
  const adesso = '2026-11-01T10:00:00Z';
  assert.equal(oggiRoma(adesso), '2026-11-01');

  // Primo giro: legge la gara in corso e due sedi mai lette, nessuna notifica.
  const uno = await aggiornaGare({ db, fonti, scarica, invio, sito: 'https://x.app', adesso, log: () => {} });
  assert.equal(inviati.length, 0);
  assert.ok(uno.gare >= 1);
  const stato = db.docs.get('meta/live');
  const sedeAss = Object.keys(stato.sedi).find((s) => s.startsWith('72a5f6'));
  assert.ok(sedeAss, 'la sede in gara è stata letta');
  const idGara = stato.sedi[sedeAss].gara;
  const gara = db.docs.get(`gare/${idGara}`);
  assert.equal(gara.vasca, 25);
  assert.equal(gara.categorie.length, 2);
  assert.ok(gara.conta > 0);
  const docCat = db.docs.get(`gare/${idGara}/categorie/${gara.categorie[0].docs[0]}`);
  assert.ok(docCat.eventi[0].b[0].r[0].n);
  assert.ok(db.docs.get('meta/gare-diretta').gare.length >= 1);

  // Un atleta e la sua scheda.
  const righe = leggiRisultati(assoluti);
  const scelta = righe.find((r) => r.gara.codice === '100DO' && r.ms && r.sesso === 'M');
  const scheda = db.docs.get(`atleti/${scelta.atleta.chiave}`);
  assert.equal(scheda.n, scelta.atleta.nome);
  assert.ok(scheda.r.some((v) => v.c === '100DO' && v.t === scelta.ms && v.pt > 0));
  // Si trova sia dal cognome sia dal nome di battesimo (due lettere per pezzo dell'indice).
  for (const parola of scelta.atleta.nome.split(' ')) {
    const p = parola.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 2);
    if (p.length < 2) continue;
    assert.ok(db.docs.get(`ricerca/${p}`).l.some((v) => v.startsWith(`${scelta.atleta.chiave}|`)), p);
  }
  assert.ok(db.docs.get(`noti/${scelta.atleta.chiave[0]}`).k.includes(scelta.atleta.chiave));

  // Qualcuno segue quell'atleta.
  db.docs.set('users/u1', { seguiti: [scelta.atleta.chiave], tokens: ['tok'], pushOn: true });

  // Secondo giro con la gara invariata: niente da fare.
  await aggiornaGare({ db, fonti, scarica, invio, sito: 'https://x.app', adesso, log: () => {} });
  assert.equal(inviati.length, 0);

  // Terzo giro: il tempo dell'atleta migliora, e prima di questa gara aveva un tempo più lento (in un'altra gara).
  // I PB si decidono con i tempi di PRIMA della gara (una correzione dello stesso tempo non è un personale).
  db.docs.get(`atleti/${scelta.atleta.chiave}`).r.push({
    i: 'altra|1', g: 'altra', c: '100DO', v: 25, t: 51000, d: '2026-10-11',
  });
  const nuovo = JSON.parse(assoluti);
  for (const gareCat of Object.values(nuovo.results)) {
    for (const batt of Object.values(gareCat)) {
      for (const atleti of Object.values(batt)) {
        for (const a of atleti) if (a.id === scelta.id) a.time = '50.01';
      }
    }
  }
  assoluti = JSON.stringify(nuovo);
  const tre = await aggiornaGare({ db, fonti, scarica, invio, sito: 'https://x.app', adesso, log: () => {} });
  assert.equal(tre.nuoviTempi, 1);
  assert.equal(inviati.length, 1);
  assert.match(inviati[0].titolo, /Nuovo personale/);
  assert.match(inviati[0].corpo, /100 DO in 50"01/);
  assert.match(inviati[0].url, /#\/atleta\//);

  // L'elenco delle gare non risponde più (sito sovraccarico): le sedi della gara in corso si leggono lo stesso.
  const sovraccarico = async (url) => {
    if (url === 'L/') throw new Error('Risposta 508');
    return scarica(url);
  };
  for (const gareCat of Object.values(nuovo.results)) {
    for (const batt of Object.values(gareCat)) {
      for (const atleti of Object.values(batt)) {
        for (const a of atleti) if (a.id === scelta.id) a.time = '49.90';
      }
    }
  }
  assoluti = JSON.stringify(nuovo);
  const righeLog = [];
  const quattro = await aggiornaGare({
    db, fonti, scarica: sovraccarico, invio, sito: 'https://x.app', adesso, log: (t) => righeLog.push(t),
  });
  assert.equal(quattro.nuoviTempi, 1);
  assert.equal(inviati.length, 2);
  assert.match(inviati[1].corpo, /100 DO in 49"90/);
  assert.ok(righeLog.some((t) => /elenco non letto \(Risposta 508\)/.test(t)));
  assert.ok(righeLog.some((t) => /gare in corso già note/.test(t)));
  // Anche con un elenco vuoto (pagina di errore con risposta 200).
  const vuoto = async (url) => (url === 'L/' ? '<html>Resource Limit Is Reached</html>' : scarica(url));
  const cinque = await aggiornaGare({ db, fonti, scarica: vuoto, invio, sito: 'https://x.app', adesso, log: () => {} });
  assert.ok(cinque.gare >= 0);
  // A gara finita (oltre il giorno dopo) le gare note non si leggono più.
  const { gareInCorsoNote } = await import('../src/gare.js');
  assert.equal(gareInCorsoNote(db.docs.get('meta/live'), '2027-02-15').length, 0);
  assert.ok(gareInCorsoNote(db.docs.get('meta/live'), '2026-11-01').length >= 1);

  // Un tempo sbagliato poi corretto dalla fonte non resta come PB. Qui la fonte sostituisce la riga (id nuovo)
  // con un tempo più lento: il risultato vecchio esce dalla scheda e il personale torna quello di prima.
  const k = scelta.atleta.chiave;
  const tempiScheda = () => db.docs.get(`atleti/${k}`).r.filter((x) => x.c === '100DO').map((x) => x.t).sort();
  const cambia = (fn) => {
    for (const gareCat of Object.values(nuovo.results)) {
      for (const batt of Object.values(gareCat)) {
        for (const atleti of Object.values(batt)) for (const a of atleti) fn(a);
      }
    }
    assoluti = JSON.stringify(nuovo);
  };
  const giro = () => aggiornaGare({ db, fonti, scarica, invio, sito: 'https://x.app', adesso, log: () => {} });
  const primato = () => db.docs.get('primati/25-100DO-M').atleti[k].split('|').map(Number);
  assert.deepEqual(tempiScheda(), [49_900, 51_000]);
  assert.equal(primato()[0], 49_900);
  cambia((a) => { if (a.id === scelta.id) { a.id = `${scelta.id}b`; a.time = '55.00'; } });
  await giro();
  assert.deepEqual(tempiScheda(), [51_000, 55_000]);
  assert.ok(!db.docs.get(`atleti/${k}`).r.some((x) => x.i === `${idGara}|${scelta.id}`));
  assert.equal(primato()[0], 51_000);

  // Un miglioramento enorme (più dell'8%) aspetta 3 letture uguali prima di diventare PB, scheda e notifica,
  // e la sede si rilegge anche se la fonte non cambia più.
  const avvisiPrima = inviati.length;
  cambia((a) => { if (a.id === `${scelta.id}b`) a.time = '45.00'; });
  await giro();
  assert.equal(inviati.length, avvisiPrima);
  assert.deepEqual(tempiScheda(), [51_000]);
  assert.equal(primato()[0], 51_000);
  assert.equal(db.docs.get('meta/live').sedi[sedeAss].sospetti, 1);
  await giro();
  assert.equal(inviati.length, avvisiPrima);
  const conferma = await giro();
  assert.equal(conferma.nuoviTempi, 1);
  assert.match(inviati.at(-1).titolo, /Nuovo personale/);
  assert.deepEqual(tempiScheda(), [45_000, 51_000]);
  assert.equal(primato()[0], 45_000);
  assert.equal(db.docs.get('meta/live').sedi[sedeAss].sospetti, undefined);

  // Un tempo impossibile per qualche minuto (la riga si salta) non toglie il risultato dalla scheda.
  cambia((a) => { if (a.id === `${scelta.id}b`) a.time = '20.00'; });
  await giro();
  assert.deepEqual(tempiScheda(), [45_000, 51_000]);
  cambia((a) => { if (a.id === `${scelta.id}b`) a.time = '45.00'; });
  const tornato = await giro();
  assert.equal(tornato.nuoviTempi, 0);
  assert.deepEqual(tempiScheda(), [45_000, 51_000]);

  // La fonte ripubblica la riga con un id nuovo e lo stesso tempo: è la stessa riga (niente notifica, niente
  // doppione nella scheda: cambia solo l'id).
  const avvisiOra = inviati.length;
  cambia((a) => { if (a.id === `${scelta.id}b`) a.id = `${scelta.id}c`; });
  const ripubblicata = await giro();
  assert.equal(ripubblicata.nuoviTempi, 0);
  assert.equal(inviati.length, avvisiOra);
  assert.deepEqual(tempiScheda(), [45_000, 51_000]);
  assert.ok(db.docs.get(`atleti/${k}`).r.some((x) => x.i === `${idGara}|${scelta.id}c` && x.t === 45_000 && x.b === 'PB'));
  assert.equal(primato()[0], 45_000);
});

test('gare di tutta Italia: calendario, dettaglio e classifica', async () => {
  const { leggiCalendario, leggiEvento, leggiClassifica, somiglianza } = await import('../src/nazionali.js');
  const cal = leggiCalendario(campione('fin-calendario.json'));
  assert.ok(cal.length >= 10);
  const g = cal[0];
  assert.match(g.id, /^n\d+$/);
  assert.match(g.dal, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok([25, 50].includes(g.vasca));
  assert.ok(cal.some((x) => x.risultati));
  const ev = leggiEvento(campione('fin-evento.json'));
  assert.match(ev.comitato, /LAZIO/);
  assert.equal(ev.vasca, 25);
  assert.equal(ev.classifiche.length, 34);
  assert.deepEqual(
    { c: ev.classifiche[0].gara.codice, s: ev.classifiche[0].sesso, cat: ev.classifiche[0].categoria },
    { c: '50SL', s: 'M', cat: 'Assoluti' },
  );
  assert.ok(ev.classifiche.some((c) => c.sesso === 'F'));
  const righe = leggiClassifica(campione('fin-dettaglio.json'));
  assert.equal(righe.length, 44);
  assert.equal(righe[0].posizione, 1);
  assert.equal(righe[0].ms, 21_870);
  assert.match(righe[0].nome, /^[A-Z][a-z]+ [A-Z][a-z]+/);
  assert.ok(somiglianza('Trofeo Gaetano Lanzi 2026 ES/A - Qualificazioni', 'Qualificazioni "Trofeo Gaetano Lanzi" 2026 Es/A') >= 0.9);
  assert.ok(somiglianza('1 Meeting ARENA Intercentri', '1° MEETING ARENA INTERCENTRI AQUANIENE') >= 0.6);
  assert.ok(somiglianza('Campionato Regionale Assoluto', 'Trofeo Città di Rimini') < 0.3);
});

test('gare di tutta Italia: un giro salva la gara e le schede (gara del Lazio)', async () => {
  const { aggiornaNazionali } = await import('../src/nazionali.js');
  const db = dbFinto();
  const cal = campione('fin-calendario.json');
  const ev = campione('fin-evento.json');
  const det = campione('fin-dettaglio.json');
  const chiamate = [];
  const scarica = async (url, opz) => {
    chiamate.push({ url, opz });
    if (url.includes('view=calendario')) return url.includes('currentpage=1') ? cal : JSON.stringify({ content: '' });
    if (url.includes('view=risultati')) return ev;
    return det;
  };
  const esito = await aggiornaNazionali({
    db, fonti: { naz: 'N?x=1' }, scarica, adesso: '2026-11-16T10:00:00Z', log: () => {},
  });
  // Due gare finite per giro (anche senza la scritta "Risultati" nel calendario), dalle più recenti.
  assert.equal(esito.lette, 2);
  assert.ok(chiamate.every((c) => c.opz.metodo === 'POST' && c.opz.modulo['solr[settore]'] === 'NUO'));
  const elenco = db.docs.get('meta/gare-italia').gare;
  assert.ok(elenco.length >= 10);
  const fatta = elenco.find((g) => g.conta);
  const gara = db.docs.get(`gare/${fatta.id}`);
  assert.equal(gara.fonte, 'italia');
  assert.equal(gara.regione, 'Lazio');
  assert.ok(gara.categorie.length >= 2);
  assert.ok(db.docs.get(`gare/${fatta.id}/categorie/${gara.categorie[0].docs[0]}`).eventi[0].b[0].r[0].t);
  assert.ok([...db.docs.keys()].some((p) => p.startsWith('noti/')));
  // Secondo giro: la stessa gara non si rilegge.
  const prima = chiamate.length;
  const due = await aggiornaNazionali({
    db, fonti: { naz: 'N?x=1' }, scarica, adesso: '2026-11-16T10:05:00Z', log: () => {},
  });
  assert.ok(due.lette <= 2);
  assert.ok(chiamate.length - prima < 80);
  // Gara finita da più di 14 giorni senza classifiche: "nessun risultato pubblicato", non più "in arrivo".
  const vuoto = JSON.stringify({ content: '<span class="lbl">Comitato</span><span class="vle">Comitato Regionale Lazio</span>' });
  const scaricaVuota = async (url, opz) => (url.includes('view=risultati') ? vuoto : scarica(url, opz));
  const stato = db.docs.get('meta/italia');
  const altra = Object.values(stato.gare).find((g) => !stato.fatte[g.id] && g.al < '2026-12-01');
  if (altra) {
    stato.prove = {};
    for (const g of Object.values(stato.gare)) if (g.id !== altra.id && !stato.fatte[g.id]) stato.fatte[g.id] = 'x';
    db.docs.set('meta/italia', stato);
    await aggiornaNazionali({
      db, fonti: { naz: 'N?x=1' }, scarica: scaricaVuota, adesso: `${piuGiorniTest(altra.al, 20)}T10:00:00Z`, log: () => {},
    });
    assert.match(String(db.docs.get('meta/italia').fatte[altra.id]), /^vuota/);
    assert.equal(db.docs.get('meta/gare-italia').gare.find((g) => g.id === altra.id).senza, true);
  }
  // Gara mai letta, finita da più di 60 giorni (per esempio a inizio stagione): si legge lo stesso.
  const st2 = db.docs.get('meta/italia');
  const vecchia = Object.values(st2.gare).find((g) => !st2.fatte[g.id] || st2.fatte[g.id] === 'x');
  assert.ok(vecchia);
  {
    st2.prove = {};
    for (const g of Object.values(st2.gare)) if (g.id !== vecchia.id && st2.fatte[g.id] !== true) st2.fatte[g.id] = st2.fatte[g.id] || 'x';
    delete st2.fatte[vecchia.id];
    db.docs.set('meta/italia', st2);
    const tardi = await aggiornaNazionali({
      db, fonti: { naz: 'N?x=1' }, scarica, adesso: `${piuGiorniTest(vecchia.al, 70)}T10:00:00Z`, log: () => {},
    });
    assert.equal(tardi.lette, 1);
    assert.ok(!/^(errore|vuota)/.test(String(db.docs.get('meta/italia').fatte[vecchia.id])));
    assert.ok(db.docs.get('meta/gare-italia').gare.some((g) => g.id === vecchia.id && g.conta !== undefined));
  }
});

function piuGiorniTest(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

test('concentramenti: nell\'elenco una voce per sede (nome della piscina) solo se sono più di una', async () => {
  const { concentramenti } = await import('../src/gare.js');
  const sedi = { a: { piscina: 'Pietralata Conc.E', conta: 10 }, b: { piscina: 'Valco San Paolo Conc.F', conta: 7 }, c: { piscina: 'Pietralata Conc.E', conta: 3 } };
  assert.deepEqual(concentramenti(['a', 'b', 'c'], sedi), { sedi: [{ n: 'Pietralata Conc.E', conta: 13 }, { n: 'Valco San Paolo Conc.F', conta: 7 }] });
  assert.deepEqual(concentramenti(['a', 'c'], sedi), {});
  assert.deepEqual(concentramenti([], sedi), {});
});

test('recupero dopo una pausa: le gare finite prima di oggi si leggono, ma senza notifiche in ritardo', async () => {
  const db = dbFinto();
  const elenco = campione('elenco.html');
  let assoluti = campione('gara-assoluti.json');
  const esordienti = campione('gara-esordienti.json');
  const fonti = { live: 'L/', liveGara: 'G/' };
  const scarica = async (url) => {
    if (url === 'L/') return elenco;
    if (url.startsWith('G/72a5f6')) return assoluti;
    return esordienti;
  };
  const inviati = [];
  const invio = { async push(token, m) { inviati.push(m); return 'ok'; } };
  // Durante la pausa (Lazio fermo) non si legge niente del Lazio.
  const fermo = await aggiornaGare({
    db, fonti, scarica, invio, sito: 'https://x.app', adesso: '2026-11-01T10:00:00Z', log: () => {}, pausaLazio: true,
  });
  assert.equal(fermo.gare ?? 0, 0);
  await aggiornaGare({ db, fonti, scarica, invio, sito: 'https://x.app', adesso: '2026-11-01T10:00:00Z', log: () => {} });
  const righe = leggiRisultati(assoluti);
  const scelta = righe.find((r) => r.gara.codice === '100DO' && r.ms && r.sesso === 'M');
  db.docs.set('users/u1', { seguiti: [scelta.atleta.chiave], tokens: ['tok'], pushOn: true });
  const nuovo = JSON.parse(assoluti);
  for (const gareCat of Object.values(nuovo.results)) {
    for (const batt of Object.values(gareCat)) {
      for (const atleti of Object.values(batt)) for (const a of atleti) if (a.id === scelta.id) a.time = '56.01';
    }
  }
  assoluti = JSON.stringify(nuovo);
  // Il giorno dopo la fine: è un recupero, la scheda si aggiorna ma nessuna notifica.
  const dopo = await aggiornaGare({ db, fonti, scarica, invio, sito: 'https://x.app', adesso: '2026-11-02T10:00:00Z', log: () => {} });
  assert.equal(inviati.length, 0);
  assert.ok(dopo.stime.recupero > 0);
  assert.ok(db.docs.get(`atleti/${scelta.atleta.chiave}`).r.some((x) => x.t === 56_010));
});
