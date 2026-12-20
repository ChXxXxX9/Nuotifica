// Gare di tutta Italia: calendario (prima della gara) e risultati ufficiali (a gara finita).
// Niente batterie né parziali: per ogni gara, categoria e sesso c'è la classifica completa.
import {
  inMs, leggiGara, nomeProprio, slug, nomeCategoria, ordineGara, piuGiorni, oggiRoma,
} from './tempi.js';
import { punti } from './punti.js';
import { eNascosto, NOME_NASCOSTO } from './nascosti.js';
import { comeData } from './firestore.js';
import { rigaGaraSquadra } from './dati-italia.js';
import { stagione, leggiPrimato } from './gare.js';
import { scrittureRicerca, scrittureNoti, leggiNotiTutti } from './ricerca.js';
import { stessaCitta } from './toscana.js';

const MESI = {
  gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6,
  luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12,
};
const ENTITA = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', agrave: 'à', egrave: 'è', eacute: 'é', igrave: 'ì', ograve: 'ò', ugrave: 'ù' };
const testo = (h = '') => h.replace(/<[^>]*>/g, ' ')
  .replace(/&(#?\w+);/g, (m, e) => ENTITA[e] ?? (/^#\d+$/.test(e) ? String.fromCodePoint(Number(e.slice(1))) : m))
  .replace(/\s+/g, ' ').trim();

const contenuto = (json) => {
  const d = typeof json === 'string' ? JSON.parse(json) : json;
  return d?.content ?? '';
};

/** Elenco del calendario: una voce per gara. */
export function leggiCalendario(json) {
  const html = contenuto(json);
  const gare = [];
  for (const blocco of html.split('nat_eve_container').slice(1)) {
    const tipo = blocco.split('"')[0].trim();
    const date = [...blocco.matchAll(/nat_eve_d">(\d+)<\/span>\s*<span class="nat_eve_m">(\w+)<\/span>\s*<span class="nat_eve_y">(\d+)/g)]
      .map(([, g, m, a]) => `${a}-${String(MESI[m.toLowerCase()] ?? 1).padStart(2, '0')}-${String(g).padStart(2, '0')}`);
    const nome = testo(blocco.match(/nat_eve_title"[^>]*><span>([\s\S]*?)<\/span>/)?.[1] ?? '');
    const vasca = Number(blocco.match(/nat_eve_pool">\s*Vasca da (\d+)\s*m/i)?.[1]) || null;
    const luoghi = [...blocco.matchAll(/nat_eve_loc">([\s\S]*?)<\/p>/g)].map((m) => testo(m[1])).filter(Boolean);
    const id = blocco.match(/data-id="(\d+)"/)?.[1];
    const etichetta = blocco.match(/data-callbk="_viewDettaglio"\s*>\s*(\w+)\s*</)?.[1] ?? '';
    if (!id || !date.length || !nome) continue;
    gare.push({
      fid: id,
      id: `n${id}`,
      nome,
      federale: /^federale/i.test(tipo),
      dal: date[0],
      al: date[date.length - 1],
      vasca,
      luogo: luoghi.join(' · '),
      risultati: /risultati/i.test(etichetta),
    });
  }
  return gare;
}

/** Dettaglio di una gara: informazioni e (se ci sono) l'elenco delle classifiche. */
export function leggiEvento(json) {
  const html = contenuto(json);
  const info = {};
  for (const m of html.matchAll(/<span class="lbl">([\s\S]*?)<\/span>\s*(?:<a[^>]*>\s*)?<span class="vle">([\s\S]*?)<\/span>/g)) {
    info[testo(m[1]).toLowerCase()] = testo(m[2]);
  }
  const classifiche = [];
  let categoria = '';
  const re = /<h3>([\s\S]*?)<\/h3>|<span class="collegamento"[\s\S]*?data-id="([^"]+)"[\s\S]*?>([^<]*)<\/span>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[1] !== undefined) {
      categoria = testo(m[1]);
      continue;
    }
    const [idEvento, codice, idCategoria, sesso] = m[2].split(';');
    const gara = leggiGara(testo(m[3]));
    if (!gara || !codice) continue;
    classifiche.push({
      idEvento, codice, idCategoria, sesso: sesso === 'F' ? 'F' : 'M', categoria, gara,
    });
  }
  return {
    comitato: info.comitato ?? '',
    impianto: info.impianto ?? '',
    sede: info.sede ?? '',
    vasca: Number((info['base vasca'] ?? '').match(/\d+/)?.[0]) || null,
    categorieAmmesse: info['categorie ammesse'] ?? '',
    iscrizioni: info['inizio/chiusura iscrizioni'] ?? '',
    competizione: info.competizione ?? '',
    classifiche,
  };
}

/** Classifica di una gara: righe con posizione, nome, anno, società e tempo. */
export function leggiClassifica(json) {
  const html = contenuto(json);
  const righe = [];
  for (const blocco of html.split('class="tournament"').slice(1)) {
    const campo = (c) => testo(blocco.match(new RegExp(`class="${c}"[^>]*>([\\s\\S]*?)<\\/p>`))?.[1] ?? '');
    const nome = campo('name');
    if (!nome) continue;
    const t = campo('tempo');
    const ms = inMs(t);
    righe.push({
      posizione: Number(campo('positions')) || null,
      naz: campo('nazione') || null,
      nome: nomeProprio(nome),
      anno: Number(campo('anno')) || null,
      societa: campo('societa'),
      ms,
      stato: ms ? null : (t.toUpperCase() || null),
    });
  }
  return righe;
}

/** Somiglianza tra due nomi di gara (parole in comune). */
export function somiglianza(a, b) {
  const parole = (t) => new Set(slug(t).split('-').filter((p) => p.length > 1 || /\d/.test(p)));
  const x = parole(a);
  const y = parole(b);
  const comuni = [...x].filter((p) => y.has(p)).length;
  return comuni / Math.max(1, Math.min(x.size, y.size));
}

const PAUSA = 250;
const pausa = (ms) => new Promise((r) => { setTimeout(r, ms); });
const ORE_CALENDARIO = 6;
const GIORNI_INDIETRO = 21;
// Gare finite non ancora lette: si riprovano ogni 6 ore, anche se il calendario non dice "Risultati" (non è
// affidabile: molte gare hanno le classifiche senza quella scritta), per tutta la stagione: fino a 150 giorni dopo
// (dal 13/12; con 60 giorni le gare dell'11-12 ottobre restavano "in arrivo" per sempre). Nell'elenco si tengono
// almeno altrettanti giorni.
const GIORNI_RECUPERO = 150;
const ORE_RIPROVA = 6;
// Senza classifiche dopo 14 giorni: "nessun risultato pubblicato" (niente più "in arrivo" per sempre).
const GIORNI_SENZA = 14;
const GIORNI_AVANTI = 45;
const MAX_GARE_PER_GIRO = 2;

/** Un giro sulle gare di tutta Italia: calendario ogni tanto, una gara finita per volta. */
export async function aggiornaNazionali({
  db, fonti, scarica, adesso = new Date().toISOString(), log = console.log, puoScrivere = () => true,
}) {
  if (!fonti?.naz) return { saltato: true };
  const chiedi = async (vista, campi) => {
    await pausa(PAUSA);
    return scarica(`${fonti.naz}&currentpage=${campi.pagina ?? 1}&format=json&view=${vista}`, {
      metodo: 'POST',
      modulo: Object.fromEntries(Object.entries({ 'solr[settore]': 'NUO', ...campi.solr }).filter(([, v]) => v !== undefined)),
    });
  };
  const oggi = oggiRoma(adesso);
  const stato = (await db.leggi('meta/italia')) ?? {};
  stato.gare ??= {};
  stato.fatte ??= {};
  let scritte = false;

  // 1. Calendario (ogni qualche ora): dalla stagione in corso, finché le gare sono entro 45 giorni.
  const vecchio = !stato.calendario || Date.now() - new Date(stato.calendario).getTime() > ORE_CALENDARIO * 3_600_000;
  if (vecchio) {
    const elenco = new Map();
    for (let pagina = 1; pagina <= 12; pagina++) {
      let voci;
      try {
        voci = leggiCalendario(await chiedi('calendario', { pagina, solr: { 'solr[stagione]': stagione(oggi) } }));
      } catch (e) {
        log(`Calendario non letto: ${e.message}`);
        break;
      }
      for (const v of voci) elenco.set(v.id, v);
      if (!voci.length || voci[voci.length - 1].dal > piuGiorni(oggi, GIORNI_AVANTI)) break;
    }
    if (elenco.size) {
      const limite = piuGiorni(oggi, -Math.max(GIORNI_INDIETRO * 3, GIORNI_RECUPERO));
      for (const [id, g] of Object.entries(stato.gare)) if (g.al < limite) delete stato.gare[id];
      for (const v of elenco.values()) {
        if (v.al < limite || v.dal > piuGiorni(oggi, GIORNI_AVANTI)) continue;
        stato.gare[v.id] = { ...stato.gare[v.id], ...v };
      }
      stato.calendario = adesso;
      scritte = true;
      log(`Calendario nazionale: ${elenco.size} gare lette.`);
    }
  }

  // Le gare del Lazio già seguite in diretta non si ripetono.
  const diretta = (await db.leggi('meta/gare-diretta'))?.gare ?? [];
  // (anche le gare nazionali seguite con il cronometraggio in diretta, che hanno lo stesso id). Stesso giorno e
  // nome quasi uguale: con 0,6 bastavano "Trofeo Città di …" per scambiare due gare diverse.
  // Le gare della Toscana lette in diretta (pagine del comitato) hanno spesso un nome diverso da quello del
  // calendario: per loro bastano lo stesso giorno e la stessa città.
  const doppia = (g) => diretta.some((d) => d.id === g.id || (d.dal === g.dal && somiglianza(d.nome, g.nome) >= 0.8)
    || (d.regione === 'Toscana' && d.dal <= g.al && d.al >= g.dal && stessaCitta(g.luogo, d.luogo)));

  // 2. Gare finite non ancora lette (dalle più recenti), anche senza la scritta "Risultati" nel calendario:
  // si prova a leggerle, e se le classifiche non ci sono ancora si riprova dopo qualche ora.
  stato.prove ??= {};
  const ora = Date.parse(adesso);
  const daFare = Object.values(stato.gare)
    .filter((g) => g.al < oggi && g.al >= piuGiorni(oggi, -GIORNI_RECUPERO) && !doppia(g)
      && (!stato.fatte[g.id] || String(stato.fatte[g.id]).startsWith('errore'))
      && (!stato.prove[g.id] || ora - Date.parse(stato.prove[g.id]) > ORE_RIPROVA * 3_600_000))
    .sort((a, b) => Number(Boolean(b.risultati)) - Number(Boolean(a.risultati)) || b.al.localeCompare(a.al))
    .slice(0, MAX_GARE_PER_GIRO);
  const esito = {
    lette: 0, atleti: 0, staffette: [], gareSquadre: [],
  };
  for (const g of daFare) {
    if (!puoScrivere()) break;
    stato.prove[g.id] = adesso;
    scritte = true;
    try {
      const { atleti: n, staffette, gareSquadre } = await leggiGaraNazionale({
        db, g, chiedi, adesso, log,
      });
      esito.lette++;
      esito.atleti += n;
      esito.staffette.push(...staffette);
      esito.gareSquadre.push(...gareSquadre);
      stato.fatte[g.id] = adesso;
      delete stato.prove[g.id];
    } catch (e) {
      if (e.senzaClassifiche) {
        // Classifiche non ancora pubblicate: si riprova; dopo 14 giorni la gara è "senza risultati".
        if (g.al < piuGiorni(oggi, -GIORNI_SENZA)) stato.fatte[g.id] = `vuota ${adesso}`;
      } else {
        log(`Gara ${g.id} non letta: ${e.message}`);
        stato.fatte[g.id] = `errore ${adesso}`;
      }
    }
  }

  // 3. Elenco per l'app (senza i doppioni delle gare in diretta).
  if (scritte) {
    for (const id of Object.keys(stato.fatte)) if (!stato.gare[id]) delete stato.fatte[id];
    for (const id of Object.keys(stato.prove)) if (!stato.gare[id] || stato.fatte[id]) delete stato.prove[id];
    const elenco = Object.values(stato.gare)
      .filter((g) => !doppia(g))
      .map((g) => ({
        id: g.id,
        nome: g.nome,
        luogo: g.luogo,
        dal: g.dal,
        al: g.al,
        vasca: g.vasca,
        fonte: 'italia',
        ...(g.regione ? { regione: g.regione } : {}),
        ...(stato.fatte[g.id] && !/^(errore|vuota)/.test(String(stato.fatte[g.id])) ? { conta: g.conta ?? 0 } : {}),
        ...(String(stato.fatte[g.id] ?? '').startsWith('vuota') ? { senza: true } : {}),
      }))
      .sort((a, b) => b.dal.localeCompare(a.dal) || a.nome.localeCompare(b.nome));
    await db.scrivi('meta/gare-italia', { gare: elenco, aggiornato: comeData(adesso) });
    await db.scrivi('meta/italia', stato);
  }
  return esito;
}

/** Legge e salva i risultati di una gara nazionale. Restituisce quanti atleti ha aggiornato. */
async function leggiGaraNazionale({
  db, g, chiedi, adesso, log,
}) {
  const evento = leggiEvento(await chiedi('risultati', { solr: { 'solr[id_evento]': g.fid } }));
  if (!evento.classifiche.length) {
    const e = new Error('classifiche non ancora pubblicate');
    e.senzaClassifiche = true;
    throw e;
  }
  const vasca = evento.vasca ?? g.vasca ?? 25;
  const staffette = [];
  const gareSquadre = [];
  const lazio = /lazio/i.test(evento.comitato);
  const regione = nomeProprio(evento.comitato.replace(/comitato\s+regionale\s*/i, '').trim()) || null;

  // Atleti già conosciuti (le schede si aggiornano solo per loro, a meno che la gara sia del Lazio).
  const noti = await leggiNotiTutti(db);
  const primati = new Map();
  const categorie = new Map();
  const atleti = new Map();
  const toccati = new Set();
  let conta = 0;

  for (const c of evento.classifiche) {
    let righe;
    try {
      righe = leggiClassifica(await chiedi('dettagliorisultati', {
        solr: {
          'solr[id_evento]': c.idEvento,
          'solr[codice_gara]': c.codice,
          'solr[id_categoria]': c.idCategoria,
          'solr[sesso]': c.sesso,
        },
      }));
    } catch (e) {
      log(`Classifica ${c.gara.breve} ${c.categoria} non letta: ${e.message}`);
      continue;
    }
    const idCat = slug(`${c.categoria} ${c.sesso === 'F' ? 'femmine' : 'maschi'}`);
    if (!categorie.has(idCat)) {
      categorie.set(idCat, {
        cat: idCat, nome: nomeCategoria(`${c.categoria} ${c.sesso === 'F' ? 'femmine' : 'maschi'}`), sx: c.sesso, sede: '', eventi: [],
      });
    }
    const percorso = `primati/${vasca}-${c.gara.codice}-${c.sesso}`;
    if (!c.gara.staffetta && !primati.has(percorso)) {
      primati.set(percorso, (await db.leggi(percorso))?.atleti ?? {});
    }
    const tabella = primati.get(percorso);
    const st = stagione(g.al);
    const uscita = [];
    for (const r of righe) {
      // Staffette: vanno nelle pagine delle squadre.
      if (c.gara.staffetta && r.ms && (r.societa || r.nome)) {
        staffette.push({
          squadra: r.societa || r.nome,
          voce: [c.gara.codice, c.sesso, vasca, r.ms, g.al, g.id, nomeCategoria(`${c.categoria} ${c.sesso === 'F' ? 'femmine' : 'maschi'}`)].join('|'),
        });
      }
      const chiave = c.gara.staffetta ? null : `${slug(r.nome).slice(0, 60)}${r.anno ? `-${r.anno}` : ''}`;
      // Atleta nascosto su richiesta: restano tempo e posizione, senza nome, anno, società e scheda.
      const nascosto = eNascosto(chiave);
      const k = nascosto ? null : chiave;
      const riga = nascosto ? { n: NOME_NASCOSTO, p: r.posizione } : { n: r.nome, s: r.societa, p: r.posizione };
      if (k) riga.k = k;
      if (r.anno && !nascosto) riga.y = r.anno;
      if (r.ms) riga.t = r.ms;
      if (r.stato) riga.x = r.stato;
      const pt = punti(r.ms, c.gara.codice, c.sesso, vasca, g.al);
      if (pt) riga.pt = pt;
      if (k && r.ms && tabella) {
        const prima = leggiPrimato(tabella[k]);
        // (personale di prima, accanto al tempo nell'app; non se i primati contengono già questo tempo)
        if (prima?.p && prima.p !== r.ms) riga.pp = prima.p;
        if (prima?.p && r.ms < prima.p) {
          riga.b = 'PB';
          riga.dp = r.ms - prima.p;
        } else if (prima?.st === st && prima.s && r.ms < prima.s) {
          riga.b = 'SB';
        }
        if ((noti.has(k) || lazio) && (!prima || r.ms < prima.p || prima.st !== st || r.ms < prima.s)) {
          tabella[k] = [Math.min(r.ms, prima?.p ?? Infinity), prima?.st === st ? Math.min(r.ms, prima.s ?? Infinity) : r.ms, st].join('|');
          toccati.add(percorso);
        }
      }
      uscita.push(riga);
      conta++;
      // Gare individuali: nella pagina della squadra dell'atleta ("Ultime gare").
      if (k && r.ms && r.societa && !c.gara.staffetta) {
        gareSquadre.push({
          squadra: r.societa,
          gara: g.id,
          info: g,
          voce: rigaGaraSquadra({
            g: g.id, z: '', k, n: r.nome, y: r.anno, c: c.gara.codice, cat: idCat, sx: c.sesso, t: r.ms, d: g.al, v: vasca,
          }),
        });
      }
      if (k && (r.ms || r.stato) && (noti.has(k) || lazio)) {
        if (!atleti.has(k)) atleti.set(k, { n: r.nome, y: r.anno, s: r.societa, sx: c.sesso, naz: r.naz, risultati: [] });
        const voce = {
          i: `${g.id}|${c.codice}|${c.idCategoria}|${c.sesso}|${k}`,
          g: g.id, gn: g.nome, l: g.luogo, d: g.al, c: c.gara.codice, v: vasca, cat: categorie.get(idCat).nome, ci: idCat,
        };
        if (riga.t) voce.t = riga.t;
        if (riga.x) voce.x = riga.x;
        if (riga.pt) voce.pt = riga.pt;
        if (riga.b) voce.b = riga.b;
        if (riga.dp) voce.dp = riga.dp;
        if (riga.pp) voce.pp = riga.pp;
        atleti.get(k).risultati.push(voce);
      }
    }
    categorie.get(idCat).eventi.push({ c: c.gara.codice, n: c.gara.nome, b: [{ n: 0, tu: '', d: g.al, r: uscita }] });
  }

  // Documenti della gara.
  const scritture = [];
  const riassunto = [];
  for (const [id, doc] of categorie) {
    doc.eventi.sort((a, b) => ordineGara(a.c) - ordineGara(b.c));
    scritture.push({ percorso: `gare/${g.id}/categorie/${id}`, dati: { ...doc, aggiornato: comeData(adesso) } });
    riassunto.push({
      id, nome: doc.nome, sx: doc.sx, docs: [id],
      gare: doc.eventi.map((e) => ({ c: e.c, n: e.n, conta: e.b[0].r.length })),
    });
  }
  riassunto.sort((a, b) => a.nome.localeCompare(b.nome, 'it', { numeric: true }));
  scritture.push({
    percorso: `gare/${g.id}`,
    dati: {
      nome: g.nome,
      luogo: g.luogo,
      dal: g.dal,
      al: g.al,
      vasca,
      regione,
      fonte: 'italia',
      impianto: nomeProprio(evento.impianto),
      categorieAmmesse: evento.categorieAmmesse,
      sedi: evento.impianto ? [nomeProprio(evento.impianto)] : [],
      conta,
      categorie: riassunto,
      aggiornato: comeData(adesso),
    },
  });
  for (const p of toccati) scritture.push({ percorso: p, dati: { atleti: primati.get(p), aggiornato: comeData(adesso) } });
  await db.scriviTanti(scritture);

  // Schede degli atleti, indice di ricerca ed elenco dei conosciuti.
  const avanzate = [];
  for (const [k, a] of atleti) {
    const dati = { n: a.n, s: a.s, sx: a.sx };
    if (a.y) dati.y = a.y;
    if (a.naz) dati.naz = a.naz;
    avanzate.push({
      percorso: `atleti/${k}`, dati, maschera: Object.keys(dati), aggiungi: { r: a.risultati }, oraServer: ['agg'],
    });
  }
  const nuovi = new Map([...atleti].filter(([k]) => !noti.has(k)));
  avanzate.push(...scrittureRicerca(nuovi), ...scrittureNoti(nuovi.keys()));
  if (avanzate.length) await db.commit(avanzate);
  g.conta = conta;
  g.regione = regione;
  log(`Gara ${g.nome} (${g.luogo}): ${evento.classifiche.length} classifiche, ${conta} righe, ${atleti.size} schede, ${staffette.length} staffette.`);
  return { atleti: atleti.size, staffette, gareSquadre };
}

