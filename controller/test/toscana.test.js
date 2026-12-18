import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  leggiPaginaToscana, collegamenti, dataNelNome, turnoDi, gruppiToscana, stessaCitta, leggiDataCitta,
} from '../src/toscana.js';
import { aggiornaGare } from '../src/gare.js';
import { chiaveAtleta } from '../src/tempi.js';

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
  const due = await aggiornaGare(argomenti);
  assert.equal(due.nuoviTempi, 1);
  assert.equal(inviati.length, 1);
  assert.ok(db.docs.get(`atleti/${chiave}`).r.some((x) => x.t === 38_200 && x.g === 'n900'));
  // Con il tetto del giorno della Toscana già raggiunto non si scrive niente.
  extra += `${riga('5a Gara 50 Rana Esordienti A Femmine', '')}${riga('1)', 'VIOLA ELENA', '2016', 'NUOTO PROVA', '44.00 7,0')}`;
  const tre = await aggiornaGare({ ...argomenti, tetti: { toscana: 100 }, usati: { toscana: 100 } });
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
