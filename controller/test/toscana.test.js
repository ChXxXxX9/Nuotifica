import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  leggiPaginaToscana, collegamenti, dataNelNome, turnoDi, gruppiToscana, stessaCitta, leggiDataCitta, lettoreToscana,
} from '../src/toscana.js';
import { aggiornaGare } from '../src/gare.js';
import { aggiornaNazionali } from '../src/nazionali.js';
import { chiaveAtleta } from '../src/tempi.js';
import { NASCOSTI, NOME_NASCOSTO } from '../src/nascosti.js';

// Pagina inventata nel formato delle classifiche del comitato (una tabella per riga). Nomi e società inventati.
const riga = (...celle) => `<table><tr>${celle.map((c) => `<td>${c}</td>`).join('')}</tr></table>`;
const pagina = ({ data = 'Sabato 19 Dicembre 2026', extra = '' } = {}) => `<html><head><title>GESNUOTO - Classifica gare</title></head><body>
GESNUOTO - Classifica gare
${riga("societa' organizzatrice: Nuoto Prova", 'C.R.Toscano')}
<table><tr><td>4^ CHRISTMAS CUP PROVA</td></tr><tr><td>COLLE VAL D'ELSA ${data} A.V. 08:00 - I.G. 08:45</td></tr>
<tr><td>Base: 25mt - Crono: Automatico</td></tr></table>
${riga('1a Gara&nbsp;&nbsp;&nbsp;100 Misti Esordienti B Femmine', '')}
${riga('1)', 'ROSSI ANNA', '2018', 'NUOTO PROVA', "1'39.20&nbsp;&nbsp;7,0")}
${riga('2)', 'BIANCHI LUCIA', '2018', 'AQUA FINTA', "1'50.50 5,0")}
${riga('1)', 'VERDI SARA', '2017', 'NUOTO PROVA', "1'32.80 7,0")}
${riga('SQ', 'NERI GIULIA', '2017', 'AQUA FINTA', 'Falsa Partenza')}
${riga('2a Gara 50 Stile Libero Ragazzi Maschi', '')}
${riga('1)', "D'ANGELO MARCO", '2011', 'NUOTO PROVA', '25.31 8,0')}
${riga('2)', 'GIALLI PIETRO', '2012', 'AQUA FINTA', '24.10 5,0')}
${riga('3a Gara 4x50 Stile Libero Esordienti A Maschi', '')}
${riga('1)', 'NUOTO PROVA A', "1'55.40")}
${riga('1)ROSSI LUCA')}
${extra}
</body></html>`;

test('Toscana: pagina delle classifiche (intestazione, gare, anni, squalifiche, staffette)', () => {
  const p = leggiPaginaToscana(pagina(), { turno: 'T1' });
  assert.equal(p.data, '2026-12-19');
  assert.equal(p.citta, "Colle Val D'Elsa");
  assert.equal(p.vasca, 25);
  assert.equal(p.crono, 'automatico');
  assert.match(p.titolo, /christmas cup prova/i);
  assert.equal(p.righe.length, 7);
  const [a, b, c, sq, d, e, st] = p.righe;
  assert.equal(a.gara.codice, '100MI');
  assert.equal(a.sesso, 'F');
  assert.equal(a.ms, 99_200);
  assert.equal(a.posizione, 1);
  // Posizioni che ripartono da 1: classifiche per anno di nascita, l'anno va nella categoria.
  assert.equal(a.categoria, 'Esordienti B Femmine 2018');
  assert.equal(b.categoria, 'Esordienti B Femmine 2018');
  assert.equal(c.categoria, 'Esordienti B Femmine 2017');
  assert.equal(sq.stato, 'Squalificato');
  assert.equal(sq.ms, null);
  assert.equal(a.atleta.chiave, chiaveAtleta('Rossi Anna', '', 2018));
  assert.equal(a.atleta.nome, 'Rossi Anna');
  assert.equal(a.societa, 'NUOTO PROVA');
  assert.equal(d.atleta.nome, "D'Angelo Marco");
  assert.equal(d.categoria, 'Ragazzi Maschi');
  assert.equal(d.sesso, 'M');
  assert.equal(e.ms, 24_100);
  assert.equal(st.gara.staffetta, true);
  assert.equal(st.atleta.chiave, null);
  assert.equal(st.ms, 115_400);
  assert.equal(new Set(p.righe.map((r) => r.id)).size, p.righe.length);
  assert.equal(a.data, '2026-12-19');
  assert.equal(a.turno, 'T1');
});

test('Toscana: collegamenti, date e turni dai nomi dei file, città scritte in modo diverso', () => {
  const html = '<a href="docu/COLLE_2026_12_19_XMAS_T1.htm">Mattina</a> <a href="docu\\COLLE_2026_12_19_XMAS_T2.htm">Pomeriggio</a>'
    + ' <a href="docu/x.pdf">PDF</a> <a href="docu/COLLE_2026_12_19_XMAS_T1.htm">doppio</a>';
  const c = collegamenti(html, 'https://esempio.invalid/Nuoto/menu.asp');
  assert.deepEqual(c.map((x) => x.url), [
    'https://esempio.invalid/Nuoto/docu/COLLE_2026_12_19_XMAS_T1.htm',
    'https://esempio.invalid/Nuoto/docu/COLLE_2026_12_19_XMAS_T2.htm',
  ]);
  assert.equal(dataNelNome(c[0].url), '2026-12-19');
  assert.equal(turnoDi(c[1].url), 'T2');
  assert.ok(stessaCitta("Colle di Val d'Elsa (SI)", "Colle Val D'Elsa"));
  assert.ok(!stessaCitta('Livorno (LI)', 'Lucca'));
  assert.deepEqual(leggiDataCitta('LIVORNO Domenica 20 Dicembre 2026'), { data: '2026-12-20', citta: 'Livorno' });
});

test('Toscana: gare di oggi dall\'elenco, riconosciute nel calendario nazionale (stesso id: niente doppioni)', async () => {
  const elenco = '<a href="docu/COLLE_2026_12_19_XMAS_T1.htm">T1</a><a href="docu/COLLE_2026_12_19_XMAS_T2.htm">T2</a>'
    + '<a href="docu/LUCCA_2026_12_13_ALTRA_T1.htm">vecchia</a>';
  const richieste = [];
  const scarica = async (url) => {
    richieste.push(url);
    if (url.endsWith('menu.asp')) return elenco;
    if (url.endsWith('lucca.htm')) return pagina({ data: 'Domenica 13 Dicembre 2026' });
    return pagina();
  };
  const calendario = [
    { fid: '900', nome: 'Christmas Cup Prova 2026', luogo: "Colle di Val d'Elsa (SI)", dal: '2026-12-19', al: '2026-12-19', vasca: 25 },
    { fid: '901', nome: 'Altra gara', luogo: 'Livorno (LI)', dal: '2026-12-19', al: '2026-12-19', vasca: 25 },
  ];
  const gruppi = await gruppiToscana({
    fonti: { elenco: 'https://esempio.invalid/Nuoto/menu.asp' }, scarica, oggi: '2026-12-19', ieri: '2026-12-18', calendario, log: () => {},
  });
  assert.equal(gruppi.length, 1);
  assert.equal(gruppi[0].id, 'n900');
  assert.equal(gruppi[0].regione, 'Toscana');
  assert.equal(gruppi[0].tipo, 'tos');
  // Le pagine delle città (dai nomi dei file dell'archivio): si tiene solo quella di oggi.
  assert.deepEqual(gruppi[0].sedi[0].pagine, ['https://esempio.invalid/colle.htm']);
  assert.ok(richieste.includes('https://esempio.invalid/lucca.htm'));
  // Anche le pagine scritte nel secret.
  const altre = await gruppiToscana({
    fonti: { sito: 'https://esempio.invalid/', pagine: ['collevaldelsa.htm'] }, scarica, oggi: '2026-12-19', calendario, log: () => {},
  });
  assert.deepEqual(altre[0].sedi[0].pagine, ['https://esempio.invalid/collevaldelsa.htm']);
});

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
        const dopo = { ...(docs.get(w.percorso) ?? {}), ...copia(w.dati ?? {}) };
        for (const [campo, valori] of Object.entries(w.aggiungi ?? {})) dopo[campo] = [...(dopo[campo] ?? []), ...copia(valori)];
        docs.set(w.percorso, dopo);
      }
    },
    async elenca() { return []; },
    async contieneUno(collezione, campo, valori) {
      return [...docs.entries()]
        .filter(([p, d]) => p.startsWith(`${collezione}/`) && (d[campo] ?? []).some((v) => valori.includes(v)))
        .map(([p, d]) => ({ id: p.split('/')[1], ...copia(d) }));
    },
    async dove() { return []; },
  };
}

test('Toscana nel giro delle gare: Lazio in pausa, primo giro senza notifiche, poi notifiche; tetto del giorno', async () => {
  const db = dbFinto();
  db.docs.set('meta/italia', {
    gare: { n900: { fid: '900', nome: 'Christmas Cup Prova 2026', luogo: "Colle di Val d'Elsa (SI)", dal: '2026-12-19', al: '2026-12-19', vasca: 25 } },
  });
  db.docs.set('meta/live', { indiceV: 3 });
  let extra = '';
  const scarica = async (url) => {
    if (url === 'L/' || url.startsWith('G/')) throw new Error('il Lazio non si legge');
    if (url.endsWith('menu.asp')) return '<a href="docu/COLLE_2026_12_19_XMAS_T1.htm">T1</a>';
    return pagina({ extra });
  };
  const inviati = [];
  const invio = { async push(token, m) { inviati.push(m); return 'ok'; } };
  const argomenti = {
    db, fonti: { live: 'L/', liveGara: 'G/' }, scarica, invio, sito: 'https://x.app', adesso: '2026-12-19T10:00:00Z', log: () => {},
    pausaLazio: true, fontiToscana: { elenco: 'https://esempio.invalid/Nuoto/menu.asp' },
  };
  const uno = await aggiornaGare(argomenti);
  assert.equal(uno.gare, 1);
  assert.equal(inviati.length, 0);
  const gara = db.docs.get('gare/n900');
  assert.equal(gara.soloClassifica, true);
  assert.equal(gara.regione, 'Toscana');
  assert.equal(gara.fonte, 'diretta');
  const elenco = db.docs.get('meta/gare-diretta').gare;
  assert.equal(elenco.find((g) => g.id === 'n900').regione, 'Toscana');
  const chiave = chiaveAtleta('Viola Elena', '', 2016);
  db.docs.set('users/u1', { seguiti: [chiave], tokens: ['tok'], pushOn: true });
  // Esce la gara dopo: notifica a chi segue l'atleta.
  extra = `${riga('4a Gara 50 Dorso Esordienti A Femmine', '')}${riga('1)', 'VIOLA ELENA', '2016', 'NUOTO PROVA', '38.20 7,0')}`;
  // (un giro ogni 5 minuti al massimo: questo è 6 minuti dopo)
  const due = await aggiornaGare({ ...argomenti, adesso: '2026-12-19T10:06:00Z' });
  assert.equal(due.nuoviTempi, 1);
  assert.equal(inviati.length, 1);
  assert.ok(db.docs.get(`atleti/${chiave}`).r.some((x) => x.t === 38_200 && x.g === 'n900'));
  // Le gare individuali vanno anche nella pagina della squadra ("Ultime gare"), con quanto serve per riaprirle.
  const { leggiRigaGaraSquadra } = await import('../src/dati-italia.js');
  const sue = due.gareSquadre.filter((x) => x.squadra === 'NUOTO PROVA').map((x) => ({ ...x, r: leggiRigaGaraSquadra(x.voce) }));
  assert.ok(sue.some((x) => x.gara === 'n900' && x.r.k === chiave && x.r.t === 38_200 && x.r.c && x.r.cat && x.r.sx === 'F'));
  // Con il tetto del giorno della Toscana già raggiunto non si scrive niente.
  extra += `${riga('5a Gara 50 Rana Esordienti A Femmine', '')}${riga('1)', 'VIOLA ELENA', '2016', 'NUOTO PROVA', '44.00 7,0')}`;
  const tre = await aggiornaGare({
    ...argomenti, adesso: '2026-12-19T10:12:00Z', tetti: { toscana: 100 }, usati: { toscana: 100 },
  });
  assert.equal(tre.nuoviTempi, 0);
});

test('Toscana: pagina della città in testo (<pre>), con i due turni', () => {
  const html = `<html><body><a href="Contagare.asp?loc_pass=prova">PROVA</a><pre>
COLLE VAL D'ELSA - CHRISTMAS CUP PROVA
Organizzazione: NUOTO PROVA C.R.Toscano
Turno gare n.ro: 1 Iscritti alle gare: 862
Sabato 19 Dicembre 2026 A.V. 08:00 - I.G. 08:45
400MX-200RA-50SL

1a Gara  400 Misti Ragazzi Femmine
  1) ROSSI ANNA MARIA            2011 NUOTO PROVA SSD            5'10.20   650,12
  2) BIANCHI LUCIA        RA     2012 AQUA FINTA                 5'21.45   590,00
 SQ  NERI GIULIA                 2011 AQUA FINTA          Virata irregolare
Turno gare n.ro: 2 Iscritti alle gare: 988
Sabato 19 Dicembre 2026 A.V. 14:30 - I.G. 15:15
9a Gara  4x50 Stile Libero Esordienti A Maschi
  1) NUOTO PROVA A                                     1'55.40
</pre></body></html>`;
  const p = leggiPaginaToscana(html);
  assert.equal(p.citta, "Colle Val D'Elsa");
  assert.equal(p.titolo, 'CHRISTMAS CUP PROVA');
  assert.equal(p.data, '2026-12-19');
  assert.equal(p.righe.length, 4);
  const [a, b, sq, st] = p.righe;
  assert.equal(a.atleta.nome, 'Rossi Anna Maria');
  assert.equal(a.anno ?? a.atleta.anno, 2011);
  assert.equal(a.societa, 'NUOTO PROVA SSD');
  assert.equal(a.ms, 310_200);
  assert.equal(a.turno, 'T1');
  assert.equal(b.atleta.nome, 'Bianchi Lucia');
  assert.equal(b.ms, 321_450);
  assert.equal(sq.stato, 'Squalificato');
  assert.equal(sq.societa, 'AQUA FINTA');
  assert.equal(st.gara.staffetta, true);
  assert.equal(st.ms, 115_400);
  assert.equal(st.turno, 'T2');
  // Nessuna classifica ancora (pagina di presentazione): nessuna riga.
  assert.equal(leggiPaginaToscana(html.replace(/1a Gara[\s\S]*<\/pre>/, '</pre>')).righe.length, 0);
});

// Pagina nel formato vero delle pagine delle città (testo a spaziatura fissa, turni dal più recente al primo, gare
// numerate da 1 in ogni turno, sigla della categoria accanto al nome). Nomi e società inventati.
const paginaCitta = ({ dopo = '', primo = '', propaganda = '' } = {}) => `<HTML><BODY>
<iframe src='Contagare.asp?loc_pass=PROVA'></iframe><br><pre>
Organizzazione: NUOTO PROVA                        C.R.Toscano                   19/12/2026 - 18:54
-----------------------------------------------------------------------------------------------------
${propaganda}
                      CHRISTMAS CUP PROVA
                COLLE VAL D'ELSA  Sabato 19 Dicembre 2026 A.V. 14:30 - I.G. 15:15
                              Base: 25mt - Crono: Automatico
-----------------------------------------------------------------------------------------------------
  2a  Gara     4x50 Misti  Esordienti A  Maschi
-----------------------------------------------------------------------------------------------------
<span class='testo13'>  1 Staffetta .....                     NUOTO PROVA A               2'17.60  14,0 *</span>
                              1)ROSSI LUCA . 50DO      35.70
 SQ Staffetta.....                     AQUA FINTA                  Nuotata Irreg. 3^Fr.
-----------------------------------------------------------------------------------------------------
 1a  Gara     800 Stile Libero  Assoluti  Maschi
-----------------------------------------------------------------------------------------------------
<span class='testo13'>  1 ROSSI MARIO                 J  2010 NUOTO PROVA                  8'42.19        </span>
<span class='testo12'> 50m  0'28.78 ()</span>
  2 BIANCHI LUCA               C  2008 AQUA FINTA                   8'44.53
  2 VERDI PAOLO                R  2012 AQUA FINTA                   8'44.53
  4 NERI ANDREA                S  2003 NUOTO PROVA                  8'50.00
${dopo}
                      CHRISTMAS CUP PROVA
                COLLE VAL D'ELSA  Sabato 19 Dicembre 2026 A.V. 08:00 - I.G. 08:45
                              Base: 25mt - Crono: Automatico
-----------------------------------------------------------------------------------------------------
  2a  Gara     50 Stile Libero  Esordienti C  Femmine
-----------------------------------------------------------------------------------------------------
  1 LILLA MARTA                   2019 NUOTO PROVA                    45.00
-----------------------------------------------------------------------------------------------------
  1a  Gara     100 Misti  Esordienti B  Femmine
-----------------------------------------------------------------------------------------------------
  1 GIALLI SARA                   2018 NUOTO PROVA                  1'32.80
  2 ROSA ANNA                     2020 NUOTO PROVA                  1'40.00
  1 AZZURRI ELENA                 2017 AQUA FINTA                   1'30.00
 SQ MARRONI GIULIA                2018 AQUA FINTA                   Falsa Partenza
${primo}
Pos             Società                               Comitato           Punti   Oro Arg Bro
 01)  255096     NUOTO PROVA                                             50,00   2   1   1
 02)  255097     AQUA FINTA                                              13,00   1   1   1
</pre></BODY></HTML>`;

test('Toscana: pagina della città nel formato vero (turni, sigle, pari merito, staffette, propaganda, società)', () => {
  const p = leggiPaginaToscana(paginaCitta());
  assert.equal(p.titolo, 'CHRISTMAS CUP PROVA');
  assert.equal(p.citta, "Colle Val D'Elsa");
  assert.equal(p.data, '2026-12-19');
  assert.deepEqual(p.date, ['2026-12-19']);
  assert.equal(p.vasca, 25);
  assert.equal(p.propaganda, false);
  // Ogni turno ha le sue gare numerate da 1: l'id ha data e ora del turno, quindi non si confondono.
  const ids = p.righe.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  const [st, stSq, a, b, c, d, e, f, g] = p.righe;
  assert.equal(p.righe.length, 9);
  assert.equal(st.gara.staffetta, true);
  assert.equal(st.atleta.nome, 'Nuoto Prova A');
  assert.equal(st.ms, 137_600);
  assert.equal(st.turno, 'T2');
  assert.equal(stSq.stato, 'Squalificato');
  assert.equal(stSq.societa, 'AQUA FINTA');
  assert.ok(a.id.startsWith('12191430-1-'));
  assert.equal(a.categoria, 'Juniores Maschi');
  assert.equal(a.ms, 522_190);
  assert.equal(a.societa, 'NUOTO PROVA');
  // Passaggi sotto la riga: parziali (senza l'arrivo).
  assert.deepEqual(a.parziali, [{ m: 50, ms: 28_780, p: null }]);
  assert.deepEqual(b.parziali, []);
  assert.equal(b.categoria, 'Cadetti Maschi');
  // Pari merito: stessa posizione, nessuna classifica nuova (niente anno nella categoria).
  assert.equal(c.posizione, 2);
  assert.equal(c.categoria, 'Ragazzi Maschi');
  assert.equal(d.categoria, 'Seniores Maschi');
  // Primo turno (in fondo alla pagina): la gara di propaganda (Esordienti C) non entra, e nemmeno chi è più
  // giovane degli Esordienti B. Classifiche per anno di nascita: l'anno nella categoria.
  assert.ok(e.id.startsWith('12190800-1-'));
  assert.equal(e.turno, 'T1');
  assert.equal(e.categoria, 'Esordienti B Femmine 2018');
  assert.equal(f.categoria, 'Esordienti B Femmine 2017');
  assert.equal(g.stato, 'Squalificato');
  assert.equal(g.categoria, 'Esordienti B Femmine 2018');
  assert.ok(!p.righe.some((r) => /lilla|rosa/i.test(r.atleta.nome)));
  assert.equal(p.scartatePropaganda, 2);
  // La classifica delle società in fondo non sono atleti.
  assert.ok(!p.righe.some((r) => /255096/.test(r.atleta.nome) || r.societa.includes('255096')));
  // Un turno di propaganda (dal titolo) non entra; la pagina con altri turni resta buona.
  const conPropaganda = leggiPaginaToscana(paginaCitta({
    propaganda: `                      PROPAGANDA PROVA
                COLLE VAL D'ELSA  Sabato 19 Dicembre 2026 A.V. 18:00 - I.G. 18:30
  1a  Gara     50 Stile Libero  Esordienti A  Femmine
  1 VIOLA ELENA                   2015 NUOTO PROVA                    35.00`,
  }));
  assert.equal(conPropaganda.propaganda, false);
  assert.equal(conPropaganda.titolo, 'CHRISTMAS CUP PROVA');
  assert.equal(conPropaganda.righe.length, 9);
  assert.ok(!conPropaganda.righe.some((r) => /viola/i.test(r.atleta.nome)));
  // Una pagina tutta di propaganda si salta.
  const tutta = leggiPaginaToscana(paginaCitta().replace(/CHRISTMAS CUP PROVA/g, 'TROFEO PROPAGANDA PROVA'));
  assert.equal(tutta.propaganda, true);
});

test('Toscana: ogni pagina una volta per giro; 403, 429 o pagina lenta fermano tutto, senza ritentare', async () => {
  const chiamate = [];
  const finto = (risposte) => async (url, opzioni) => {
    chiamate.push({ url, opzioni });
    const r = risposte[url];
    if (r instanceof Error) throw r;
    return r ?? 'pagina';
  };
  const l = lettoreToscana(finto({}));
  assert.equal(await l.scarica('a'), 'pagina');
  assert.equal(await l.scarica('a'), 'pagina');
  assert.equal(chiamate.length, 1);
  assert.deepEqual(chiamate[0].opzioni, { tentativi: 1, timeout: 20 });
  for (const codice of ['403', '429', '503']) {
    chiamate.length = 0;
    const b = lettoreToscana(finto({ x: new Error(`Risposta ${codice}`) }));
    await assert.rejects(b.scarica('x'), (e) => e.ferma === true);
    await assert.rejects(b.scarica('y'), (e) => e.ferma === true);
    assert.equal(chiamate.length, 1);
    assert.equal(b.blocco, `risposta ${codice}`);
  }
  // 404 (pagina che non c'è): non ferma.
  const n = lettoreToscana(finto({ x: new Error('Risposta 404') }));
  await assert.rejects(n.scarica('x'));
  assert.equal(n.blocco, null);
  assert.equal(await n.scarica('y'), 'pagina');
  // Pagina lenta (oltre 15 secondi, o tempo scaduto): ferma.
  let t = 0;
  const lenta = lettoreToscana(async () => { t += 16_000; return 'ok'; }, { ora: () => t });
  assert.equal(await lenta.scarica('x'), 'ok');
  assert.equal(lenta.blocco, 'pagina troppo lenta');
  const scaduta = lettoreToscana(finto({ x: new Error('connessione non riuscita (curl 28)') }));
  await assert.rejects(scaduta.scarica('x'));
  assert.equal(scaduta.blocco, 'pagina troppo lenta');
});

const calendarioProva = {
  gare: { n900: { fid: '900', nome: 'Christmas Cup Prova 2026', luogo: "Colle di Val d'Elsa (SI)", dal: '2026-12-19', al: '2026-12-19', vasca: 25 } },
};

test('Toscana nel giro: il sito risponde 403, ci si ferma fino a domani senza altri tentativi', async () => {
  const db = dbFinto();
  db.docs.set('meta/italia', calendarioProva);
  db.docs.set('meta/live', { indiceV: 3 });
  const chiamate = [];
  let blocca = true;
  const scarica = async (url) => {
    chiamate.push(url);
    if (blocca) throw new Error('Risposta 403');
    return paginaCitta();
  };
  const log = [];
  const argomenti = {
    db, fonti: {}, scarica, invio: null, sito: 'https://x.app', adesso: '2026-12-19T10:00:00Z', log: (m) => log.push(m),
    pausaLazio: true, fontiToscana: { sito: 'https://esempio.invalid/', elenco: 'https://esempio.invalid/Nuoto/menu.asp', pagine: ['prova.htm'] },
  };
  await aggiornaGare(argomenti);
  assert.equal(chiamate.length, 1);
  assert.equal(db.docs.get('meta/live').tos.ferma, '2026-12-19');
  assert.ok(log.some((m) => /mi fermo fino a domani/.test(m)));
  // Nei log solo numeri: niente indirizzi.
  assert.ok(!log.some((m) => /esempio\.invalid|https?:/.test(m)));
  // Più tardi, lo stesso giorno: nessuna richiesta.
  blocca = false;
  await aggiornaGare({ ...argomenti, adesso: '2026-12-19T13:00:00Z' });
  assert.equal(chiamate.length, 1);
  // Il giorno dopo si riparte.
  await aggiornaGare({ ...argomenti, adesso: '2026-12-20T10:00:00Z' });
  assert.ok(chiamate.length > 1);
});

test('Toscana nel giro: ogni pagina una volta per giro e al massimo un giro ogni 5 minuti', async () => {
  const db = dbFinto();
  db.docs.set('meta/italia', calendarioProva);
  db.docs.set('meta/live', { indiceV: 3 });
  const chiamate = [];
  const scarica = async (url) => {
    chiamate.push(url);
    return url.endsWith('menu.asp') ? '<a href="docu/COLLEVALDELSA_2026_11_15_PROVA_T1.htm">x</a>' : paginaCitta();
  };
  const argomenti = {
    db, fonti: {}, scarica, invio: null, sito: 'https://x.app', adesso: '2026-12-19T10:00:00Z', log: () => {},
    pausaLazio: true, fontiToscana: { sito: 'https://esempio.invalid/', elenco: 'https://esempio.invalid/Nuoto/menu.asp' },
  };
  const uno = await aggiornaGare(argomenti);
  assert.equal(uno.gare, 1);
  // Elenco e pagina della città: una volta ciascuno, anche se la pagina serve due volte.
  assert.equal(chiamate.length, 2);
  assert.equal(new Set(chiamate).size, 2);
  assert.equal(db.docs.get('gare/n900').regione, 'Toscana');
  // Due minuti dopo: niente.
  await aggiornaGare({ ...argomenti, adesso: '2026-12-19T10:02:00Z' });
  assert.equal(chiamate.length, 2);
  // Sei minuti dopo: solo la pagina della città (l'elenco si rilegge ogni mezz'ora).
  await aggiornaGare({ ...argomenti, adesso: '2026-12-19T10:06:00Z' });
  assert.equal(chiamate.length, 3);
});

test('Toscana nel giro: atleta nascosto, tempi impossibili, miglioramenti enormi confermati in 3 letture', async () => {
  const db = dbFinto();
  db.docs.set('meta/italia', calendarioProva);
  db.docs.set('meta/live', { indiceV: 3 });
  const nascosto = chiaveAtleta('Bianchi Luca', '', 2008);
  const seguito = chiaveAtleta('Neri Andrea', '', 2003);
  NASCOSTI.set(nascosto, { n: 'prova' });
  // Personale di prima nei 100 stile: 1'10"00. Un 58"00 è un miglioramento enorme (oltre l'8%).
  db.docs.set('primati/25-100SL-M', { atleti: { [seguito]: '70000|70000|2026' } });
  db.docs.set(`atleti/${seguito}`, {
    n: 'Neri Andrea', y: 2003, sx: 'M', r: [
      { i: 'n800|x', g: 'n800', c: '100SL', v: 25, d: '2026-11-15', t: 70_000 },
      { i: 'n800|y', g: 'n800', c: '800SL', v: 25, d: '2026-11-15', t: 520_000 },
    ],
  });
  db.docs.set('users/u1', { seguiti: [nascosto, seguito], tokens: ['tok'], pushOn: true });
  let dopo = '';
  const scarica = async (url) => (url.endsWith('menu.asp') ? '' : paginaCitta({ dopo }));
  const inviati = [];
  const invio = { async push(token, m) { inviati.push(m); return 'ok'; } };
  const fontiToscana = { sito: 'https://esempio.invalid/', pagine: ['prova.htm'] };
  let minuti = 0;
  const giro = () => {
    minuti += 6;
    return aggiornaGare({
      db, fonti: {}, scarica, invio, sito: 'https://x.app', adesso: new Date(Date.parse('2026-12-19T10:00:00Z') + minuti * 60_000).toISOString(),
      log: () => {}, pausaLazio: true, fontiToscana,
    });
  };
  const tempi = () => (db.docs.get(`atleti/${seguito}`)?.r ?? []).filter((x) => x.g === 'n900' && (x.c === '100SL' || x.c === '50SL')).map((x) => x.t);
  try {
    await giro();
    // Nascosto: nella classifica resta "Atleta nascosto", senza nome, anno, società e scheda.
    const cat = [...db.docs.entries()].filter(([k]) => k.startsWith('gare/n900/categorie/')).map(([, v]) => v);
    const righe = cat.flatMap((c) => c.eventi.flatMap((e) => e.b.flatMap((x) => x.r)));
    assert.ok(righe.some((r) => r.n === NOME_NASCOSTO && !r.k && !r.y && !r.s));
    assert.ok(!righe.some((r) => /bianchi/i.test(r.n ?? '')));
    assert.equal(db.docs.get(`atleti/${nascosto}`), undefined);
    // Escono altre gare: un tempo impossibile (50 stile in 15"00) si salta; il nascosto non manda notifiche;
    // il miglioramento enorme aspetta 3 letture uguali.
    dopo = ` 4a  Gara     100 Stile Libero  Assoluti  Maschi
  1 NERI ANDREA                S  2003 NUOTO PROVA                    58.00
 3a  Gara     50 Stile Libero  Assoluti  Maschi
  1 BIANCHI LUCA               C  2008 AQUA FINTA                     24.00
  2 NERI ANDREA                S  2003 NUOTO PROVA                    15.00`;
    await giro();
    assert.equal(inviati.length, 0);
    assert.deepEqual(tempi(), []);
    await giro();
    assert.equal(inviati.length, 0);
    assert.deepEqual(tempi(), []);
    const conferma = await giro();
    assert.equal(conferma.nuoviTempi, 1);
    assert.equal(inviati.length, 1);
    assert.match(inviati[0].titolo, /Nuovo personale/);
    assert.deepEqual(tempi(), [58_000]);
    assert.equal(db.docs.get('primati/25-100SL-M').atleti[seguito].split('|')[0], '58000');
    // Accanto al tempo, il personale di prima (qui 1'10"00): nella gara e nella scheda.
    const righe100 = [...db.docs.entries()].filter(([k]) => k.startsWith('gare/n900/categorie/'))
      .flatMap(([, c]) => c.eventi.filter((e) => e.c === '100SL').flatMap((e) => e.b.flatMap((x) => x.r)));
    const sua = righe100.find((r) => r.k === seguito);
    assert.equal(sua.pp, 70_000);
    assert.equal(sua.b, 'PB');
    assert.equal(sua.dp, -12_000);
    assert.equal(db.docs.get(`atleti/${seguito}`).r.find((x) => x.g === 'n900' && x.c === '100SL').pp, 70_000);
    // Un tempo che non migliora: il personale di prima resta accanto (nessun PB).
    const neri800 = [...db.docs.entries()].filter(([k]) => k.startsWith('gare/n900/categorie/'))
      .flatMap(([, c]) => c.eventi.filter((e) => e.c === '800SL').flatMap((e) => e.b.flatMap((x) => x.r))).find((r) => r.k === seguito);
    assert.equal(neri800.pp, 520_000);
    assert.equal(neri800.b, undefined);
    assert.equal(db.docs.get(`atleti/${nascosto}`), undefined);
  } finally {
    NASCOSTI.delete(nascosto);
  }
});

test('Toscana: la stessa gara dalla fonte nazionale a gara finita non si rilegge (niente doppioni)', async () => {
  const db = dbFinto();
  db.docs.set('meta/italia', {
    calendario: '2026-12-21T09:00:00Z',
    gare: {
      n900: { id: 'n900', fid: '900', nome: 'Christmas Cup Prova 2026', luogo: "Colle di Val d'Elsa (SI)", dal: '2026-12-19', al: '2026-12-19', vasca: 25, risultati: true },
      n901: { id: 'n901', fid: '901', nome: '4° Trofeo di Natale', luogo: 'Livorno (LI)', dal: '2026-12-19', al: '2026-12-20', vasca: 25, risultati: true },
    },
    fatte: {},
  });
  // In diretta: la prima con lo stesso id, la seconda trovata solo dalla pagina (nome diverso, stessa città).
  db.docs.set('meta/gare-diretta', {
    gare: [
      { id: 'n900', nome: 'Christmas Cup Prova 2026', luogo: "Colle Val D'elsa", dal: '2026-12-19', al: '2026-12-19', regione: 'Toscana' },
      { id: 't20261219-trofeo-natale-abc123', nome: 'TROFEO NATALE', luogo: 'Livorno', dal: '2026-12-19', al: '2026-12-20', regione: 'Toscana' },
    ],
  });
  const chiamate = [];
  const scarica = async (url) => {
    chiamate.push(url);
    return JSON.stringify({ data: [] });
  };
  await aggiornaNazionali({ db, fonti: { naz: 'N?x=1' }, scarica, adesso: '2026-12-21T10:00:00Z', log: () => {} });
  assert.ok(!chiamate.some((u) => /view=risultati/.test(u)));
  const elenco = db.docs.get('meta/gare-italia')?.gare ?? [];
  assert.ok(!elenco.some((g) => g.id === 'n900' || g.id === 'n901'));
});

test('Toscana: una pagina riusata per un\'altra gara non finisce nella gara di prima', async () => {
  const { righeToscana } = await import('../src/toscana.js');
  const sede = { sede: 'tosx', pagine: ['p.htm'], titolo: 'CHRISTMAS CUP PROVA', dal: '2026-12-19', al: '2026-12-19' };
  let html = paginaCitta();
  const scarica = async () => html;
  assert.equal((await righeToscana(sede, scarica)).righe.length, 9);
  // Stessa pagina, stessa gara con il titolo scritto un po' diverso: si legge.
  html = paginaCitta().replace(/CHRISTMAS CUP PROVA/g, 'CHRISTMAS CUP PROVA 2026');
  assert.equal((await righeToscana(sede, scarica)).righe.length, 9);
  // La pagina ora ha un'altra gara (altro titolo): niente.
  html = paginaCitta().replace(/CHRISTMAS CUP PROVA/g, 'TROFEO DI NATALE');
  assert.equal((await righeToscana(sede, scarica)).righe.length, 0);
  // Stesso titolo ma un altro giorno: niente.
  html = paginaCitta().replace(/Sabato 19 Dicembre/g, 'Sabato 9 Gennaio').replace(/2026 A\.V/g, '2027 A.V');
  assert.equal((await righeToscana(sede, scarica)).righe.length, 0);
  // Sede di prima (senza titolo e giorni): si legge come prima.
  assert.equal((await righeToscana({ sede: 'tosx', pagine: ['p.htm'] }, scarica)).righe.length, 9);
});

test('Toscana: pagina vista vuota (presentazione), poi le prime classifiche mandano le notifiche', async () => {
  const db = dbFinto();
  db.docs.set('meta/italia', calendarioProva);
  db.docs.set('meta/live', { indiceV: 3 });
  const seguito = chiaveAtleta('Neri Andrea', '', 2003);
  db.docs.set('users/u1', { seguiti: [seguito], tokens: ['tok'], pushOn: true });
  const presentazione = `<pre>
Organizzazione: NUOTO PROVA                        C.R.Toscano
-----------------------------------------------------------------
                      CHRISTMAS CUP PROVA
                COLLE VAL D'ELSA  Sabato 19 Dicembre 2026 A.V. 08:00 - I.G. 08:45
Turno gare n.ro: 1 Iscritti alle gare: 862
Stampa di presentazione in attesa dell'emissione delle classifiche
</pre>`;
  let html = presentazione;
  const inviati = [];
  const invio = { async push(token, m) { inviati.push(m); return 'ok'; } };
  const argomenti = {
    db, fonti: {}, scarica: async () => html, invio, sito: 'https://x.app', log: () => {},
    pausaLazio: true, fontiToscana: { sito: 'https://esempio.invalid/', pagine: ['prova.htm'] },
  };
  await aggiornaGare({ ...argomenti, adesso: '2026-12-19T08:00:00Z' });
  assert.equal(db.docs.get('gare/n900'), undefined);
  assert.ok(Object.keys(db.docs.get('meta/live').tos.vuote).length === 1);
  // Escono le prime classifiche: sono risultati nuovi, la notifica parte.
  html = paginaCitta();
  const due = await aggiornaGare({ ...argomenti, adesso: '2026-12-19T08:06:00Z' });
  assert.ok(due.nuoviTempi >= 1);
  assert.equal(inviati.length, 1);
  assert.equal(db.docs.get('gare/n900').regione, 'Toscana');
});

test('Toscana: gara UNICA con la classifica per categoria (le posizioni ripartono) e i parziali', () => {
  const p = leggiPaginaToscana(`<pre>
                                      CHRISTMAS CUP PROVA
            COLLE VAL D'ELSA  Sabato 19 Dicembre 2026 A.V. 08:00 - I.G. 08:45
                              Base: 25mt - Crono: Automatico
-----------------------------------------------------------------------------------------------------
  1a  Gara     400 Misti  UNICA  (Rag,Jun,Cad.,Sen.)  Maschi
-----------------------------------------------------------------------------------------------------
  1 ROSSI MARIO                 C  2008 NUOTO PROVA                        4'31.66  10,0 *
 50m  0'28.44 ()          100m  1'01.03 (32'59)    150m  1'36.46 (35'43)    200m  2'11.08 (34'62)
 250m  2'48.76 (37'68)    300m  3'27.73 (38'97)    350m  4'00.01 (32'28)    400m  4'31.66 (31'65)
  2 BIANCHI LUCA                C  2007 AQUA FINTA                         5'39.84   7,0 *
  1 VERDI PAOLO              J  2009 NUOTO PROVA                        4'44.05  10,0 *
  2 NERI ANDREA              J  2010 AQUA FINTA                         4'52.13   7,0 *
  1 GIALLI LUCA              R  2011 AQUA FINTA                         4'32.89  10,0 *
</pre>`);
  assert.deepEqual(p.righe.map((r) => r.categoria), ['Cadetti Maschi', 'Cadetti Maschi', 'Juniores Maschi', 'Juniores Maschi', 'Ragazzi Maschi']);
  assert.deepEqual(p.righe.map((r) => r.posizione), [1, 2, 1, 2, 1]);
  assert.equal(p.righe[0].gara.codice, '400MI');
  assert.deepEqual(p.righe[0].parziali.map((x) => x.m), [50, 100, 150, 200, 250, 300, 350]);
  assert.equal(p.righe[0].parziali[0].ms, 28_440);
  assert.equal(p.righe[0].parziali.at(-1).ms, 240_010);
  assert.equal(p.righe[1].parziali.length, 0);
});

test('Notifiche: un tempo porta alla gara (categoria, gara, atleta aperto); un personale alla pagina del personale', async () => {
  const { messaggioTempo } = await import('../src/gare.js');
  const base = {
    k: 'rossi-mario-2010', t: 62_340, gara: { codice: '100SL', breve: '100 SL' }, garaId: 'n900', vasca: 25, cat: 'ragazzi-maschi',
  };
  const tempo = messaggioTempo({ n: 'Mario Rossi' }, base, { nome: 'Christmas Cup' }, 'https://x.app');
  assert.equal(tempo.url, 'https://x.app/#/gara/n900?c=ragazzi-maschi&e=100SL&a=rossi-mario-2010');
  const conc = messaggioTempo({ n: 'Mario Rossi' }, { ...base, sede: 'Piscina Prova' }, { nome: 'X' }, 'https://x.app');
  assert.equal(conc.url, 'https://x.app/#/gara/n900?c=ragazzi-maschi&e=100SL&a=rossi-mario-2010&z=Piscina+Prova');
  const pb = messaggioTempo({ n: 'Mario Rossi' }, { ...base, b: 'PB', dp: -450 }, { nome: 'X' }, 'https://x.app');
  assert.equal(pb.url, 'https://x.app/#/atleta/rossi-mario-2010/gara/100SL?v=25');
  const limite = messaggioTempo({ n: 'Mario Rossi' }, { ...base, limite: 'Regionali' }, { nome: 'X' }, 'https://x.app');
  assert.equal(limite.url, 'https://x.app/#/atleta/rossi-mario-2010/gara/100SL?v=25');
  // Senza gara (vecchi avvisi): la scheda dell'atleta.
  const vecchio = messaggioTempo({ n: 'Mario Rossi' }, { k: 'rossi-mario-2010', t: 62_340, gara: { codice: '100SL', breve: '100 SL' } }, { nome: 'X' }, 'https://x.app');
  assert.equal(vecchio.url, 'https://x.app/#/atleta/rossi-mario-2010');
});

test('Pagine delle squadre: staffette e gare individuali sotto la squadra giusta', async () => {
  const { salvaStaffette } = await import('../src/avvisi-squadre.js');
  const { rigaGaraSquadra } = await import('../src/dati-italia.js');
  const db = dbFinto();
  db.docs.set('meta/squadre', { squadre: { 'nuoto-prova': 'Nuoto Prova|3|10|2026|12' } });
  const scritte = {};
  const rtdb = { async aggiorna(voci) { Object.assign(scritte, voci); return Object.keys(voci).length; } };
  const voce = rigaGaraSquadra({
    g: 'l2026.x', z: 'Piscina A', k: 'rossi-mario-2010', n: 'Mario Rossi', y: 2010, c: '100SL', cat: 'ragazzi-maschi', sx: 'M', t: 62_340, d: '2026-12-13', v: 25,
  });
  const n = await salvaStaffette({
    db,
    rtdb,
    staffette: [{ squadra: 'NUOTO PROVA', voce: '4x50SL|M|25|123000|2026-12-13|l2026.x|Ragazzi maschi' }],
    risultati: [{
      squadra: 'Nuoto Prova', gara: 'l2026.x', voce, info: { nome: 'Trofeo | Prova', luogo: 'Roma', dal: '2026-12-13', al: '2026-12-14' },
    }],
  });
  assert.equal(n, 3);
  assert.equal(scritte['sqgi/nuoto-prova/l2026_x'], 'Trofeo   Prova|Roma|2026-12-13|2026-12-14');
  const chiavi = Object.keys(scritte);
  assert.ok(chiavi.some((x) => x.startsWith('sqr/nuoto-prova/')));
  assert.ok(chiavi.some((x) => x.startsWith('sqg/nuoto-prova/l2026_x/')));
  assert.equal(scritte[chiavi.find((x) => x.startsWith('sqg/'))], voce);
});
