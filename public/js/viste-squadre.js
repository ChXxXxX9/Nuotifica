// Squadre: elenco e pagina della squadra (menu con le sezioni: migliori per gara di sempre o di una stagione,
// classifica atleti, atleti attivi ed ex, ultime gare dei suoi atleti, staffette svolte).
import {
  stato, api, esc, barraTop, tabBar, disegna, caricamento, paginaErrore, conCache, giaInCache, percorso, parametriHash, memoria, avviso, eNascosto, ICONE,
} from './nucleo.js';
import {
  tempo, nomeGara, ordineGara, giorno, iniziali, categoria, gruppoCategoria, stagioneDi, etichettaTipo,
} from './formato.js';
import { REGIONI } from './viste-classifiche.js';
import {
  squadraDaStagioni, leggiRiassuntoSquadra, leggiStagioneSquadra as stagioneDaItalia, VERSIONE_RIASSUNTO, leggiRigaGaraSquadra, leggiInfoGaraSquadra,
} from './dati-italia.js';
import { tastoInfo, apriFoglio } from './spiegazioni.js';
import { indiciSquadraStagione } from './indice-cloro.js';
import { riferimentiIndice, bonusIndice } from './indice-uso.js';
import { SENZA_MINIMO } from './viste-classifiche.js';

const nascosto = (k) => eNascosto(k);
const normalizza = (t = '') => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const nomeStagione = (st) => `${st}/${String(Number(st) + 1).slice(2)}`;

const leggiElenco = () => conCache('squadre', (fresco) => api.leggiSquadre(fresco), { durata: 600_000 });
/**
 * Squadra: stagione per stagione da tutta Italia (Realtime Database), più le staffette lette nelle gare
 * (Firestore). Se tutta Italia non c'è ancora, la squadra com'era prima (Firestore).
 */
const leggiSquadra = (id) => conCache(`squadra:${id}`, async () => {
  const [riassunto, prima, staffette] = await Promise.all([
    api.leggiRiassuntoSquadra?.(id).catch(() => null) ?? null,
    api.leggiSquadra(id).catch(() => null),
    api.leggiStaffetteSquadra?.(id).catch(() => []) ?? [],
  ]);
  // Staffette: quelle lette prima (Firestore) più quelle di tutte le gare (Realtime Database), senza doppioni.
  const sf = [...new Set([...(prima?.sf ?? []), ...(staffette ?? [])])];
  // (un riassunto di prima, con l'indice che conta anche le gare da Esordienti, non si usa più).
  const sq = leggiRiassuntoSquadra(riassunto);
  if (sq && sq.v >= VERSIONE_RIASSUNTO) return { id, ...sq, sf, italia: true };
  // Riassunto non ancora pronto: la squadra intera (più pesante) o, prima ancora, quella del Lazio.
  const tutta = squadraDaStagioni(await api.leggiSquadraItalia(id).catch(() => null));
  if (tutta) return { id, ...tutta, sf, italia: true };
  return prima ? { ...prima, sf } : null;
}, { durata: 300_000 });
const leggiStagione = async (id, st) => {
  const sq = await leggiSquadra(id);
  if (sq?.stagioni) return sq.stagioni[st] ?? null;
  if (sq?.italia) {
    return conCache(`squadra:${id}:${st}`, async () => stagioneDaItalia(await api.leggiStagioneSquadraItalia(id, st)), { durata: 300_000 });
  }
  return conCache(`squadra:${id}:${st}`, () => api.leggiStagioneSquadra(id, st), { durata: 300_000 });
};

function righeElenco(elenco) {
  return Object.entries(elenco ?? {}).map(([id, riga]) => {
    const [n, attivi, totale, ultima, reg] = riga.split('|');
    return {
      id, n, attivi: Number(attivi) || 0, totale: Number(totale) || 0, ultima, reg: reg || '12',
    };
  });
}

/* ---------- elenco ---------- */

export async function vistaSquadre(q = '') {
  const qui = () => ['squadre', 'classifiche'].includes(percorso());
  const testoIniziale = q || stato.ricercaSquadre || '';
  if (!giaInCache('squadre')) caricamento('Carico le squadre…', { tab: 'atleti' });
  let tutte;
  try {
    tutte = righeElenco(await leggiElenco());
  } catch (err) {
    if (qui()) paginaErrore(err, { tab: 'atleti' });
    return;
  }
  if (!qui()) return;
  const parole = (t) => normalizza(t).split(/\s+/).filter((p) => p.length >= 2);
  const presenti = new Set(tutte.map((x) => x.reg));
  let regione = memoria('squadre-regione') ?? '12';
  if (regione !== 'it' && !presenti.has(regione)) regione = '12';
  const filtra = (t) => {
    const p = parole(t);
    const qui = regione === 'it' ? tutte : tutte.filter((x) => x.reg === regione);
    const scelte = p.length ? qui.filter((x) => p.every((w) => normalizza(x.n).includes(w))) : qui;
    return scelte.sort((a, b) => (b.ultima ?? '').localeCompare(a.ultima ?? '') || b.attivi - a.attivi || a.n.localeCompare(b.n, 'it'));
  };
  const voce = (x) => `
    <li><a href="#/squadra/${encodeURIComponent(x.id)}">
      <span class="iniziali" aria-hidden="true">${esc(iniziali(x.n))}</span>
      <span class="chi"><b>${esc(x.n)}</b><small>${x.attivi} ${x.attivi === 1 ? 'atleta' : 'atleti'} nel ${esc(nomeStagione(x.ultima))}${regione === 'it' && REGIONI[x.reg] ? ` · ${esc(REGIONI[x.reg])}` : ''}</small></span>
    </a></li>`;
  disegna(`
    ${barraTop({ indietro: true })}
    <main class="pagina">
      <h1 class="titolo-pagina">Squadre</h1>
      <p class="intro">Le società: chi nuota per loro, i migliori tempi di sempre e di ogni stagione, le staffette.</p>
      ${presenti.size > 1 ? `<div class="scelte-classifica"><label class="modulo"><span>Dove</span>
        <select data-regione>
          <option value="it"${regione === 'it' ? ' selected' : ''}>Tutta Italia</option>
          ${Object.entries(REGIONI).filter(([id]) => presenti.has(id)).sort((a, b) => a[1].localeCompare(b[1], 'it'))
    .map(([id, nome]) => `<option value="${id}"${regione === id ? ' selected' : ''}>${esc(nome)}</option>`).join('')}
        </select></label></div>` : ''}
      <label class="cerca cerca-squadre">
        <span class="nascosto">Cerca una squadra</span>${ICONE.cerca}
        <input type="search" placeholder="Nome della squadra" autocomplete="off" enterkeyhint="search" value="${esc(testoIniziale)}">
      </label>
      ${tutte.length ? '<ul class="elenco elenco-squadre" data-elenco></ul>' : `
        <div class="vuoto"><strong>Squadre in arrivo</strong>Stiamo leggendo le graduatorie stagione per stagione: le squadre compaiono qui nelle prossime ore.</div>`}
      <p class="nota" style="margin-top:18px">Tutte le società d'Italia che compaiono nelle graduatorie, dal 1970 a oggi: scegli la regione qui sopra.</p>
    </main>
    ${tabBar('atleti')}`, (el) => {
    const input = el.querySelector('input');
    const box = el.querySelector('[data-elenco]');
    const mostra = () => {
      stato.ricercaSquadre = input.value;
      if (!box) return;
      const scelte = filtra(input.value);
      box.innerHTML = scelte.length ? scelte.slice(0, 120).map(voce).join('') : '<li class="vuoto"><strong>Nessuna squadra</strong>Prova con un\'altra parola del nome.</li>';
    };
    input.addEventListener('input', mostra);
    el.querySelector('[data-regione]')?.addEventListener('change', (e) => {
      regione = e.target.value;
      memoria('squadre-regione', regione);
      mostra();
    });
    mostra();
  });
}

/* ---------- pagina della squadra ---------- */

// Le sezioni della squadra (menu come quello della Coppa Brema): ognuna con i suoi filtri.
const SEZIONI = [['migliori', 'Migliori per gara'], ['classifica', 'Classifica atleti'], ['atleti', 'Atleti attivi'], ['gare', 'Ultime gare'], ['staffette', 'Staffette svolte']];
const ICONE_SEZIONI = {
  migliori: 'coppa', classifica: 'barre', atleti: 'persone', gare: 'cronometro', staffette: 'onde',
};
let ultimaVista = 0;

export async function vistaSquadra(id) {
  // (un'istanza sola alla volta: passando da una sezione all'altra l'indirizzo resta lo stesso)
  const mia = ++ultimaVista;
  const qui = () => mia === ultimaVista && (percorso() === `squadra/${id}` || percorso() === `squadra/${encodeURIComponent(id)}`);
  const sezione = SEZIONI.some(([s]) => s === parametriHash().get('s')) ? parametriHash().get('s') : '';
  if (!giaInCache(`squadra:${id}`)) caricamento('Apro la squadra…', { tab: 'atleti' });
  // I riferimenti dell'Indice Cloro arrivano insieme alla squadra, non dopo.
  const rifIndice = riferimentiIndice().catch(() => null);
  let sq;
  try {
    sq = await leggiSquadra(id);
  } catch (err) {
    if (qui()) paginaErrore(err, { tab: 'atleti' });
    return;
  }
  if (!qui()) return;
  if (!sq) {
    disegna(`${barraTop({ indietro: true })}<main class="pagina"><h1 class="titolo-pagina">Squadra non trovata</h1><p class="intro">Torna all'<a href="#/squadre">elenco delle squadre</a>.</p></main>${tabBar('atleti')}`);
    return;
  }

  // Componenti: "chiave|nome|anno|sesso|prima stagione|ultima stagione".
  const membri = (sq.m ?? []).map((riga) => {
    const [k, n, y, sx, da, a] = riga.split('|');
    return {
      k, n, y, sx, da, a,
    };
  }).filter((x) => !nascosto(x.k));
  const perChiave = new Map(membri.map((x) => [x.k, x]));
  const stagioni = [...(sq.st ?? [])].sort().reverse();
  const ultima = stagioni[0] ?? '';
  const precedente = String(Number(ultima) - 1);
  // Atleti della squadra: chi ha gareggiato nell'ultima stagione o nella precedente. Ex: gli altri.
  const attivi = membri.filter((x) => x.a >= precedente);
  const exAtleti = membri.filter((x) => x.a < precedente);
  // Elenco delle gare (nomi; e quali sono gare master): serve alle staffette e alle ultime gare.
  const elencoGare = () => (stato.gare ? Promise.resolve(stato.gare)
    : conCache('gare', (fresco) => api.leggiGare(fresco), { durata: 30_000 }).catch(() => []));
  // Staffette, senza doppioni (la stessa staffetta può essere stata salvata due volte con la categoria scritta diversa).
  const staffette = [...new Map((sq.sf ?? []).map((riga) => {
    const [c, sx, v, t, d, g, cat] = riga.split('|');
    return {
      c, sx, v: Number(v), t: Number(t), d, g, cat: cat ?? '',
    };
  }).sort((a, b) => b.cat.length - a.cat.length).map((x) => [`${x.g}|${x.c}|${x.sx}|${x.t}`, x])).values()];
  const vasche = [...new Set([...Object.keys(sq.t ?? {}).map((kt) => Number(kt.split('|')[0])), ...staffette.map((x) => x.v)])].sort();
  const pref = memoria(`squadra-vista`) ?? {};
  const scelta = {
    st: 'sempre',
    v: vasche.includes(pref.v) ? pref.v : (vasche.includes(25) ? 25 : vasche[0] ?? 25),
    sx: pref.sx === 'F' ? 'F' : 'M',
    gruppo: ['esordienti', 'categoria'].includes(pref.gruppo) ? pref.gruppo : 'tutti',
    rsx: ['M', 'F'].includes(pref.rsx) ? pref.rsx : 'tutti',
    asx: 'tutti',
    ssx: 'tutti',
    sv: 'tutte',
    rTutti: false,
    aperta: null,
    exAperti: false,
    garaAperta: null,
    gareTutte: false,
  };
  const ricorda = () => memoria('squadra-vista', {
    v: scelta.v, sx: scelta.sx, gruppo: scelta.gruppo, rsx: scelta.rsx,
  });

  // Classifica atleti per Indice Cloro, solo atleti di Categoria e solo tempi nuotati per la squadra: della stagione
  // (calcolata qui dalle tabelle della stagione) o di sempre (isq nel riassunto: migliori prestazioni di sempre con la squadra).
  // In fondo, senza posizione, chi non ha le gare minime.
  const info = new Map(membri.map((x) => [x.k, { y: Number(x.y) || null, sx: x.sx }]));
  const rif = await rifIndice;
  if (!qui()) return;
  let bonusScelta = null;
  let tabelleStagione = null;
  const cacheRoster = new Map();
  const classificaAtleti = () => {
    const chiave = `${scelta.st}|${scelta.rsx}`;
    if (cacheRoster.has(chiave)) return cacheRoster.get(chiave);
    let elenco = null;
    if (scelta.st === 'sempre') elenco = sq.isq ?? null;
    else if (tabelleStagione && rif) elenco = bonusScelta ? indiciSquadraStagione(tabelleStagione, info, scelta.st, rif, bonusScelta) : [];
    if (!elenco) return null;
    elenco = elenco.filter((x) => !nascosto(x.k) && (scelta.rsx === 'tutti' || x.sx === scelta.rsx));
    cacheRoster.set(chiave, elenco);
    return elenco;
  };
  // Anni passati in squadra: "2018/19 – 2024/25" (o una stagione sola).
  const periodoInSquadra = (m) => (!m?.da ? '' : m.da === m.a ? nomeStagione(m.da) : `${nomeStagione(m.da)} – ${nomeStagione(m.a)}`);
  const MAX_SQUADRE = 5;
  const seguita = () => (stato.profilo?.squadre ?? []).includes(id);
  const notifiche = () => stato.profilo?.notSq?.[id] ?? ['pb', 'staffette'];
  const nomeAtleta = (k) => perChiave.get(k)?.n ?? k.replace(/-\d{4}$/, '').replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
  const etichettaCat = (x) => {
    const c = categoria(x.y, x.sx, ultima);
    return c ? { EB: 'Es. B', EA: 'Es. A', R: 'Ragazzi', J: 'Juniores', C: 'Cadetti', S: 'Seniores' }[c] : '';
  };

  const tabella = () => {
    // Righe "chiave|tempo|data|stagione[|tipo]" (di sempre) o "chiave|tempo|data[|tipo]" (di una stagione);
    // tipo: p passaggio, f prima frazione di staffetta.
    const sempre = scelta.st === 'sempre';
    const sorgente = sempre ? (sq.t ?? {}) : (tabelleStagione ?? {});
    const gare = new Map();
    for (const [kt, righe] of Object.entries(sorgente)) {
      const [v, c, sx] = kt.split('|');
      if (Number(v) !== scelta.v || sx !== scelta.sx) continue;
      const filtrate = righe.map((riga) => {
        const p = riga.split('|');
        return {
          k: p[0], t: Number(p[1]), d: p[2], s: sempre ? (p[3] ?? '') : scelta.st, tp: sempre ? p[4] : p[3],
        };
      }).filter((r) => !nascosto(r.k)).filter((r) => scelta.gruppo === 'tutti'
        || gruppoCategoria(categoria(perChiave.get(r.k)?.y, scelta.sx, r.s || stagioneDi(r.d))) === scelta.gruppo);
      if (filtrate.length) gare.set(c, filtrate);
    }
    return [...gare].sort((a, b) => ordineGara(a[0]) - ordineGara(b[0]));
  };

  // Ultime gare (gare individuali dei suoi atleti) e nomi delle gare: si leggono solo quando servono.
  let gareSquadra = null;
  const righeGara = new Map();
  let gareNote = null;
  const garaMaster = (g) => {
    const x = gareNote?.get(g);
    return x ? x.master === true || /master/i.test(x.nome ?? '') : false;
  };
  // Staffette dei master: dalla categoria ("Master", "M80-99", "M120-159"…) o dalla gara (una gara master).
  const eMaster = (x) => /master|^m\s?\d{2,3}(\s?-\s?\d{2,3})?\b/i.test(String(x.cat ?? '').trim()) || garaMaster(x.g);

  const tastoNotifiche = `<button class="tasto-icona" data-notifiche-sq aria-label="Notifiche di questa squadra">${ICONE.ingranaggio}</button>`;
  const selettoreStagione = () => `
    <select class="scegli-ordine" data-st aria-label="Periodo">
      <option value="sempre" ${scelta.st === 'sempre' ? 'selected' : ''}>Di sempre</option>
      ${stagioni.map((s) => `<option value="${esc(s)}" ${scelta.st === s ? 'selected' : ''}>${esc(nomeStagione(s))}</option>`).join('')}
    </select>`;
  const segmentiVascaSesso = () => `
    <div class="segmenti" role="tablist" aria-label="Vasca e sesso">
      ${vasche.map((v) => `<button class="segmento" role="tab" data-v="${v}" aria-selected="${scelta.v === v}">${v} m</button>`).join('')}
      <button class="segmento" role="tab" data-sx="M" aria-selected="${scelta.sx === 'M'}">Maschi</button>
      <button class="segmento" role="tab" data-sx="F" aria-selected="${scelta.sx === 'F'}">Femmine</button>
    </div>`;
  const chipsGruppo = () => `
    <div class="filtri" role="toolbar" aria-label="Categorie" style="margin-top:10px">
      ${[['tutti', 'Tutti'], ['categoria', 'Categoria'], ['esordienti', 'Esordienti']].map(([g, nome]) => `<button class="chip" data-gruppo="${g}" aria-pressed="${scelta.gruppo === g}">${nome}</button>`).join('')}
    </div>`;
  const segmentiTuttiMF = (attr, valore, femmine = 'Femmine') => `
    <div class="segmenti" role="tablist" aria-label="Chi">
      ${[['tutti', 'Tutti'], ['M', 'Maschi'], ['F', femmine]].map(([v, nome]) => `<button class="segmento" role="tab" data-${attr}="${v}" aria-selected="${valore === v}">${nome}</button>`).join('')}
    </div>`;

  /* ----- menu della squadra ----- */
  const paginaMenu = () => `
    <section class="testa-atleta">
      <span class="iniziali" style="width:56px;height:56px;border-radius:18px;font-size:18px" aria-hidden="true">${esc(iniziali(sq.n ?? id))}</span>
      <h1>${esc(sq.n ?? id)}</h1>
      <div class="cifre">
        <div class="cifra"><b>${attivi.length}</b><small>Atleti attivi</small></div>
        <div class="cifra"><b>${membri.length}</b><small>Da sempre</small></div>
        <div class="cifra"><b>${stagioni.length}</b><small>Stagioni</small></div>
      </div>
      <div class="segui-squadra">
        <button class="bottone bottone-piccolo ${seguita() ? 'bottone-secondario' : ''}" data-segui-sq aria-pressed="${seguita()}">${seguita() ? 'Seguita ✓' : 'Segui la squadra'}</button>
      </div>
    </section>
    <div class="griglia-sezioni menu-squadra" role="navigation" aria-label="Sezioni della squadra">
      ${SEZIONI.map(([s, nome]) => `
        <a class="tessera-sezione" href="#/squadra/${encodeURIComponent(id)}?s=${s}">${ICONE[ICONE_SEZIONI[s]]}<b>${esc(nome)}</b><small>${esc({
    migliori: 'Di sempre e di ogni stagione',
    classifica: 'Indice Cloro nella squadra',
    atleti: `${attivi.length} ${attivi.length === 1 ? 'attivo' : 'attivi'}${exAtleti.length ? ` · ${exAtleti.length} ex` : ''}`,
    gare: 'Cosa hanno nuotato, gara per gara',
    staffette: staffette.length ? `${staffette.length} dalle gare che leggiamo` : 'Dalle gare che leggiamo',
  }[s])}</small></a>`).join('')}
    </div>`;

  /* ----- migliori per gara ----- */
  const paginaMigliori = () => {
    const gare = tabella();
    return `
      <div class="sezione-testa"><h1 class="titolo-pagina" style="margin:0">Migliori per gara</h1>${selettoreStagione()}</div>
      <div style="margin-top:12px">${segmentiVascaSesso()}</div>
      ${chipsGruppo()}
      <section class="sezione">
        ${scelta.st !== 'sempre' && tabelleStagione === null ? '<p class="caricamento">Carico la stagione…</p>' : gare.length ? `
          <ul class="elenco classifica-squadra">${gare.map(([c, righe]) => {
    const primo = righe[0];
    const aperta = scelta.aperta === c;
    return `
            <li class="${aperta ? 'aperta' : ''}">
              <button type="button" class="riga-gara" data-gara="${esc(c)}" aria-expanded="${aperta}">
                <span class="gara-nome">${esc(nomeGara(c, { breve: true }))}</span>
                <span class="chi"><b>${esc(nomeAtleta(primo.k))}</b><small>${esc(scelta.st === 'sempre' ? `${nomeStagione(primo.s)} · ${giorno(primo.d)}` : giorno(primo.d))}</small></span>
                <span class="quanto"><b>${esc(tempo(primo.t))}</b><small>${primo.tp ? `${esc(etichettaTipo(primo.tp))} · ` : ''}${righe.length} ${righe.length === 1 ? 'atleta' : 'atleti'}</small></span>
              </button>
              ${aperta ? `<ol class="classifica-interna">${righe.slice(0, scelta.garaTutti ? Infinity : 50).map((r, i) => `
                <li><a href="#/atleta/${encodeURIComponent(r.k)}">
                  <span class="pos"><b>${i + 1}</b></span>
                  <span class="chi"><b>${esc(nomeAtleta(r.k))}</b><small>${esc([perChiave.get(r.k)?.y, scelta.st === 'sempre' ? nomeStagione(r.s) : giorno(r.d)].filter(Boolean).join(' · '))}</small></span>
                  <span class="quanto"><b>${esc(tempo(r.t))}</b>${r.tp ? `<small>${esc(etichettaTipo(r.tp))}</small>` : ''}</span>
                </a></li>`).join('')}</ol>${!scelta.garaTutti && righe.length > 50 ? `<button class="bottone bottone-secondario bottone-piccolo" data-gara-tutti style="margin:8px 0 4px">Mostra tutti (${righe.length})</button>` : ''}` : ''}
            </li>`;
  }).join('')}</ul>` : `<div class="vuoto"><strong>Nessun tempo qui</strong>Prova con l'altra vasca o con ${scelta.sx === 'M' ? 'le femmine' : 'i maschi'}.</div>`}
      </section>
      <p class="nota" style="margin-top:20px">Tempi dalle graduatorie di ogni stagione e dalle gare che leggiamo. Prima del 2018/19 ci possono essere anche tempi presi a mano.</p>`;
  };

  /* ----- classifica atleti ----- */
  const paginaClassifica = () => `
    <div class="sezione-testa"><h1 class="titolo-pagina titolo-con-info" style="margin:0">Classifica atleti ${tastoInfo('indice-squadra', 'Come funziona l\'indice nella squadra')}</h1>${selettoreStagione()}</div>
    <p class="nota" style="margin:8px 0 10px">${scelta.st === 'sempre'
    ? 'Indice di sempre: il miglior punteggio di ogni gara di tutti gli anni da Categoria con questa squadra, con la media 50/30/20 delle 3 gare migliori. Può solo salire.'
    : 'Indice Cloro della stagione, con i soli tempi nuotati per questa squadra. Entrano gli atleti di Categoria (dai Ragazzi in su).'}</p>
    ${segmentiTuttiMF('rsx', scelta.rsx)}
    ${!sq.italia || (scelta.st === 'sempre' && !sq.isq) || !rif ? '<p class="nota">La classifica arriva appena la squadra è caricata con tutte le sue stagioni.</p>' : (() => {
    const elenco = classificaAtleti();
    if (!elenco) return '<p class="caricamento">Carico la stagione…</p>';
    if (!elenco.length) return '<p class="nota">Nessun atleta qui.</p>';
    let pos = 0;
    return `<ol class="classifica" style="margin-top:10px">${elenco.slice(0, scelta.rTutti ? Infinity : 30).map((x) => {
      if (x.completo) pos++;
      return `
        <li><a href="#/atleta/${encodeURIComponent(x.k)}">
          ${x.completo ? `<span class="pos"><b>${pos}</b></span>` : '<span class="pos pos-senza" aria-hidden="true"></span>'}
          <span class="chi"><b>${esc(nomeAtleta(x.k))}</b><small>${esc([perChiave.get(x.k)?.y, scelta.rsx === 'tutti' ? x.sx : '', (x.gare ?? []).map((c) => nomeGara(c, { breve: true })).join(', '), scelta.st === 'sempre' ? periodoInSquadra(perChiave.get(x.k)) : ''].filter(Boolean).join(' · '))}</small>${x.completo ? '' : `<small class="senza-minimo">${esc(SENZA_MINIMO)}</small>`}</span>
          <span class="quanto"><b>${x.valore}</b><small>indice</small></span>
        </a></li>`;
    }).join('')}</ol>
      ${!scelta.rTutti && elenco.length > 30 ? `<button class="bottone bottone-secondario" data-roster-tutti style="margin-top:10px">Mostra tutti (${elenco.length})</button>` : ''}`;
  })()}`;

  /* ----- atleti attivi (e, dentro, gli ex) ----- */
  const paginaAtleti = () => {
    const filtro = (x) => (scelta.asx === 'tutti' || x.sx === scelta.asx)
      && (scelta.gruppo === 'tutti' || gruppoCategoria(categoria(x.y, x.sx, ultima)) === scelta.gruppo);
    const attuali = attivi.filter(filtro).sort((a, b) => b.a.localeCompare(a.a) || a.n.localeCompare(b.n, 'it'));
    const ex = exAtleti.filter((x) => scelta.asx === 'tutti' || x.sx === scelta.asx).sort((a, b) => b.a.localeCompare(a.a) || a.n.localeCompare(b.n, 'it'));
    return `
      <div class="sezione-testa"><h1 class="titolo-pagina" style="margin:0">Atleti attivi</h1><span class="nota">${attuali.length}</span></div>
      <div style="margin-top:12px">${segmentiTuttiMF('asx', scelta.asx)}</div>
      ${chipsGruppo()}
      <p class="nota" style="margin:10px 0">Hanno gareggiato nel ${esc(nomeStagione(precedente))} o nel ${esc(nomeStagione(ultima))}.</p>
      ${attuali.length ? `<ul class="elenco risultati-ricerca">${attuali.map((x) => `
        <li><a href="#/atleta/${encodeURIComponent(x.k)}"><b>${esc(x.n)}</b><small>${esc([x.y, x.sx === 'F' ? 'F' : 'M', etichettaCat(x)].filter(Boolean).join(' · '))}</small></a></li>`).join('')}</ul>` : '<p class="nota">Nessuno qui.</p>'}
      ${ex.length ? `
        <section class="sezione">
          <div class="sezione-testa"><h2 class="sezione-titolo">Ex atleti</h2><span class="nota">${ex.length}</span></div>
          <p class="nota" style="margin:-4px 0 10px">Non gareggiano almeno dal ${esc(nomeStagione(precedente))}.</p>
          <button class="bottone bottone-secondario" data-ex>${scelta.exAperti ? 'Nascondi' : 'Mostra'} gli ex atleti (${ex.length})</button>
          ${scelta.exAperti ? `<ul class="elenco risultati-ricerca" style="margin-top:10px">${ex.map((x) => `
            <li><a href="#/atleta/${encodeURIComponent(x.k)}"><b>${esc(x.n)}</b><small>${esc(x.da === x.a ? nomeStagione(x.da) : `${nomeStagione(x.da)} – ${nomeStagione(x.a)}`)}</small></a></li>`).join('')}</ul>` : ''}
        </section>` : ''}`;
  };

  /* ----- ultime gare: prima la gara (il concentramento), dentro le gare di ogni atleta ----- */
  const indirizzoRisultato = (r) => `#/gara/${encodeURIComponent(r.g)}?${new URLSearchParams({
    ...(r.cat ? { c: r.cat } : {}), e: r.c, a: r.k, ...(r.z ? { z: r.z } : {}),
  })}`;
  const paginaGare = () => {
    if (gareSquadra === null) return '<h1 class="titolo-pagina">Ultime gare</h1><p class="caricamento">Carico le gare…</p>';
    const elenco = gareSquadra.slice(0, scelta.gareTutte ? Infinity : 20);
    return `
      <div class="sezione-testa"><h1 class="titolo-pagina" style="margin:0">Ultime gare</h1><span class="nota">${gareSquadra.length}</span></div>
      <p class="nota" style="margin:8px 0 12px">Le gare individuali dei suoi atleti, dalle gare che leggiamo. Apri una gara per vedere cosa ha nuotato ognuno.</p>
      ${elenco.length ? `<ul class="elenco classifica-squadra ultime-gare">${elenco.map((x) => {
    const aperta = scelta.garaAperta === x.chiave;
    const righe = righeGara.get(x.chiave);
    let dentro = '';
    if (aperta) {
      if (!righe) dentro = '<p class="caricamento" style="margin:8px 0">Carico…</p>';
      else if (!righe.length) dentro = '<p class="nota" style="margin:8px 0">Nessun tempo qui.</p>';
      else {
        // Per concentramento (se sono più di uno), poi per atleta.
        const sedi = [...new Set(righe.map((r) => r.z || ''))];
        dentro = sedi.map((z) => {
          const perAtleta = new Map();
          for (const r of righe.filter((y) => (y.z || '') === z)) {
            if (!perAtleta.has(r.k)) perAtleta.set(r.k, []);
            perAtleta.get(r.k).push(r);
          }
          const atleti = [...perAtleta].sort((a, b) => (a[1][0].n || nomeAtleta(a[0])).localeCompare(b[1][0].n || nomeAtleta(b[0]), 'it'));
          return `${sedi.length > 1 && z ? `<h3 class="sede-ultime">${esc(z)}</h3>` : ''}
            <ul class="atleti-gara">${atleti.map(([k, suoi]) => `
              <li>
                <a class="chi-gara" href="#/atleta/${encodeURIComponent(k)}"><b>${esc(perChiave.get(k)?.n || suoi[0].n || nomeAtleta(k))}</b><small>${esc([suoi[0].y, suoi[0].sx].filter(Boolean).join(' · '))}</small></a>
                <ul class="nuotate">${suoi.sort((a, b) => ordineGara(a.c) - ordineGara(b.c)).map((r) => `
                  <li><a href="${indirizzoRisultato(r)}"><span>${esc(nomeGara(r.c, { breve: true }))}</span><b>${esc(tempo(r.t))}</b></a></li>`).join('')}</ul>
              </li>`).join('')}</ul>`;
        }).join('');
      }
    }
    return `
          <li class="${aperta ? 'aperta' : ''}">
            <button type="button" class="riga-gara riga-ultima" data-ultima="${esc(x.chiave)}" aria-expanded="${aperta}">
              <span class="chi"><b>${esc(x.nome || 'Gara')}</b><small>${esc([x.dal ? (x.al && x.al !== x.dal ? `${giorno(x.dal)} – ${giorno(x.al)}` : giorno(x.dal)) : '', x.luogo].filter(Boolean).join(' · '))}</small></span>
            </button>
            ${dentro}
          </li>`;
  }).join('')}</ul>
        ${!scelta.gareTutte && gareSquadra.length > 20 ? `<button class="bottone bottone-secondario" data-gare-tutte style="margin-top:10px">Mostra tutte (${gareSquadra.length})</button>` : ''}`
    : '<div class="vuoto"><strong>Ancora nessuna gara</strong>Le gare dei suoi atleti compaiono qui dalle gare che leggiamo.</div>'}`;
  };

  /* ----- staffette svolte ----- */
  const paginaStaffette = () => {
    const miste = staffette.some((x) => x.sx === 'X');
    const vascheS = [...new Set(staffette.map((x) => x.v))].sort();
    const elenco = staffette.filter((x) => (scelta.sv === 'tutte' || x.v === Number(scelta.sv))
      && (scelta.ssx === 'tutti' || x.sx === scelta.ssx))
      .sort((a, b) => (b.d ?? '').localeCompare(a.d ?? '') || ordineGara(a.c) - ordineGara(b.c));
    return `
      <div class="sezione-testa"><h1 class="titolo-pagina" style="margin:0">Staffette svolte</h1><span class="nota">${elenco.length}</span></div>
      ${staffette.length ? `
        ${vascheS.length > 1 ? `<div class="segmenti" role="tablist" aria-label="Vasca" style="margin-top:12px">
          ${['tutte', ...vascheS].map((v) => `<button class="segmento" role="tab" data-sv="${v}" aria-selected="${String(scelta.sv) === String(v)}">${v === 'tutte' ? 'Tutte' : `${v} m`}</button>`).join('')}
        </div>` : ''}
        <div class="filtri" role="toolbar" aria-label="Chi" style="margin-top:10px">
          ${[['tutti', 'Tutte'], ['M', 'Maschili'], ['F', 'Femminili'], ...(miste ? [['X', 'Miste']] : [])].map(([v, nome]) => `<button class="chip" data-ssx="${v}" aria-pressed="${scelta.ssx === v}">${nome}</button>`).join('')}
        </div>
        ${elenco.length ? `<ul class="elenco classifica-squadra" style="margin-top:12px">${elenco.map((x) => `
          <li><a class="riga-gara" href="#/gara/${encodeURIComponent(x.g)}?${new URLSearchParams({ e: x.c, rt: String(x.t), rs: sq.n ?? id, ...(x.sx ? { sx: x.sx } : {}) })}">
            <span class="gara-nome">${esc(nomeGara(x.c, { breve: true }))}</span>
            <span class="chi"><b>${esc(x.cat || 'Staffetta')}${eMaster(x) ? ' <span class="badge badge-master">Master</span>' : ''}</b><small>${esc([giorno(x.d), gareNote?.get(x.g)?.nome].filter(Boolean).join(' · '))}</small></span>
            <span class="quanto"><b>${esc(tempo(x.t))}</b><small>${x.v} m</small></span>
          </a></li>`).join('')}</ul>` : '<p class="nota" style="margin-top:12px">Nessuna staffetta qui.</p>'}` : ''}
      <p class="nota" style="margin-top:14px">Le staffette compaiono qui dalle gare che leggiamo, in tutta Italia (le graduatorie federali non hanno le staffette, quindi quelle vecchie non ci sono).</p>`;
  };

  // Notifiche della squadra: dalla rotellina in alto a destra (seguire la squadra e scegliere cosa ricevere).
  const VOCI_NOTIFICHE = [['pb', 'Personali dei suoi atleti'], ['tempi', 'Tutti i tempi nuovi'], ['staffette', 'Staffette']];
  const segui = async (scelte) => {
    const uid = stato.utente?.uid;
    if (!uid || !stato.profilo) return false;
    if ((stato.profilo.squadre ?? []).length >= MAX_SQUADRE) {
      avviso(`Puoi seguire al massimo ${MAX_SQUADRE} squadre: togline una dalla sua pagina.`, 'errore');
      return false;
    }
    await api.seguiSquadra(uid, id, scelte);
    stato.profilo.squadre = [...(stato.profilo.squadre ?? []), id];
    stato.profilo.notSq = { ...(stato.profilo.notSq ?? {}), [id]: scelte };
    return true;
  };
  const smetti = async () => {
    const uid = stato.utente?.uid;
    if (!uid || !stato.profilo) return;
    await api.smettiSquadra(uid, id);
    stato.profilo.squadre = (stato.profilo.squadre ?? []).filter((x) => x !== id);
    if (stato.profilo.notSq) delete stato.profilo.notSq[id];
    avviso(`Non segui più ${sq.n ?? 'la squadra'}.`);
  };
  const apriNotifiche = () => {
    const gia = seguita();
    const caselle = `<fieldset class="scelte-notifiche" aria-label="Notifiche di questa squadra">
      ${VOCI_NOTIFICHE.map(([v, nome]) => `<label><input type="checkbox" value="${v}" ${notifiche().includes(v) ? 'checked' : ''}> ${nome}</label>`).join('')}</fieldset>`;
    const scelteDi = (finestra) => [...finestra.querySelectorAll('.scelte-notifiche input:checked')].map((x) => x.value);
    let finestra = null;
    const testo = gia
      ? `<p>Scegli cosa ricevere da ${esc(sq.n ?? 'questa squadra')}.</p>${caselle}`
      : `<p>Segui ${esc(sq.n ?? 'la squadra')} per ricevere le notifiche dei suoi atleti. Scegli cosa ricevere:</p>${caselle}`;
    const pulsanti = gia
      ? [{ testo: 'Non seguire più', secondario: true, azione: () => smetti().then(() => ridisegna(true)).catch((err) => avviso(err.message, 'errore')) }, { testo: 'Fatto' }]
      : [{ testo: 'Chiudi', secondario: true }, {
        testo: 'Segui',
        azione: async () => {
          try {
            if (await segui(scelteDi(finestra))) {
              avviso(memoria('token') ? `Segui ${sq.n ?? 'la squadra'}.` : `Segui ${sq.n ?? 'la squadra'}. Attiva le notifiche per sapere subito i tempi.`);
              ridisegna(true);
            }
          } catch (err) {
            avviso(err.message, 'errore');
          }
        },
      }];
    finestra = apriFoglio('Notifiche della squadra', testo, pulsanti);
    if (!gia) return;
    // Squadra già seguita: ogni scelta si salva subito.
    finestra.querySelectorAll('.scelte-notifiche input').forEach((c) => c.addEventListener('change', async () => {
      const uid = stato.utente?.uid;
      if (!uid) return;
      const scelte = scelteDi(finestra);
      try {
        await api.seguiSquadra(uid, id, scelte);
        stato.profilo.notSq = { ...(stato.profilo.notSq ?? {}), [id]: scelte };
        avviso(scelte.length ? 'Notifiche della squadra salvate.' : 'Nessuna notifica da questa squadra (la segui lo stesso).');
      } catch (err) {
        avviso(err.message, 'errore');
      }
    }));
  };

  const caricaStagione = async () => {
    if (scelta.st === 'sempre') return;
    const st = scelta.st;
    try {
      const [dati, bonus] = await Promise.all([leggiStagione(id, st), bonusIndice(rif, st).catch(() => null)]);
      if (!qui() || scelta.st !== st) return;
      tabelleStagione = dati?.t ?? {};
      bonusScelta = bonus;
    } catch {
      tabelleStagione = {};
    }
    ridisegna(true);
  };

  const ridisegna = (aggiornamento = false) => {
    if (!qui()) return;
    const corpo = {
      '': paginaMenu, migliori: paginaMigliori, classifica: paginaClassifica, atleti: paginaAtleti, gare: paginaGare, staffette: paginaStaffette,
    }[sezione]();
    disegna(`
      ${barraTop({ indietro: true, titolo: sezione ? (sq.n ?? '') : '', azioni: tastoNotifiche })}
      <main class="pagina pagina-squadra">${corpo}</main>
      ${tabBar('atleti')}`, (el) => {
      el.querySelector('[data-notifiche-sq]')?.addEventListener('click', apriNotifiche);
      el.querySelector('[data-st]')?.addEventListener('change', (e) => {
        scelta.st = e.target.value;
        scelta.aperta = null;
        scelta.rTutti = false;
        tabelleStagione = null;
        bonusScelta = null;
        ridisegna(true);
        caricaStagione();
      });
      el.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => {
        scelta.v = Number(b.dataset.v);
        scelta.aperta = null;
        ricorda();
        ridisegna(true);
      }));
      el.querySelectorAll('[data-sx]').forEach((b) => b.addEventListener('click', () => {
        scelta.sx = b.dataset.sx;
        scelta.aperta = null;
        ricorda();
        ridisegna(true);
      }));
      el.querySelectorAll('[data-rsx]').forEach((b) => b.addEventListener('click', () => {
        scelta.rsx = b.dataset.rsx;
        scelta.rTutti = false;
        ricorda();
        ridisegna(true);
      }));
      el.querySelectorAll('[data-asx]').forEach((b) => b.addEventListener('click', () => {
        scelta.asx = b.dataset.asx;
        ridisegna(true);
      }));
      el.querySelectorAll('[data-ssx]').forEach((b) => b.addEventListener('click', () => {
        scelta.ssx = b.dataset.ssx;
        ridisegna(true);
      }));
      el.querySelectorAll('[data-sv]').forEach((b) => b.addEventListener('click', () => {
        scelta.sv = b.dataset.sv;
        ridisegna(true);
      }));
      el.querySelector('[data-roster-tutti]')?.addEventListener('click', () => {
        scelta.rTutti = true;
        ridisegna(true);
      });
      // Segui la squadra (dal menu): poi le notifiche si scelgono dalla rotellina.
      el.querySelector('[data-segui-sq]')?.addEventListener('click', async (e) => {
        const bottone = e.currentTarget;
        if (!stato.utente?.uid || !stato.profilo) return;
        bottone.disabled = true;
        try {
          if (seguita()) await smetti();
          else if (await segui(notifiche())) {
            avviso(memoria('token') ? `Segui ${sq.n ?? 'la squadra'}: le notifiche si scelgono dalla rotellina in alto a destra.` : `Segui ${sq.n ?? 'la squadra'}. Attiva le notifiche per sapere subito i tempi.`);
          }
          ridisegna(true);
        } catch (err) {
          bottone.disabled = false;
          avviso(err.message, 'errore');
        }
      });
      el.querySelector('[data-gara-tutti]')?.addEventListener('click', () => {
        scelta.garaTutti = true;
        ridisegna(true);
      });
      el.querySelectorAll('[data-gara]').forEach((b) => b.addEventListener('click', () => {
        scelta.garaTutti = false;
        scelta.aperta = scelta.aperta === b.dataset.gara ? null : b.dataset.gara;
        ridisegna(true);
      }));
      el.querySelectorAll('[data-gruppo]').forEach((b) => b.addEventListener('click', () => {
        scelta.gruppo = b.dataset.gruppo;
        scelta.aperta = null;
        ricorda();
        ridisegna(true);
      }));
      el.querySelector('[data-ex]')?.addEventListener('click', () => {
        scelta.exAperti = !scelta.exAperti;
        ridisegna(true);
      });
      el.querySelector('[data-gare-tutte]')?.addEventListener('click', () => {
        scelta.gareTutte = true;
        ridisegna(true);
      });
      el.querySelectorAll('[data-ultima]').forEach((b) => b.addEventListener('click', async () => {
        const chiave = b.dataset.ultima;
        scelta.garaAperta = scelta.garaAperta === chiave ? null : chiave;
        ridisegna(true);
        if (!scelta.garaAperta || righeGara.has(chiave)) return;
        try {
          const righe = await conCache(`squadra:${id}:gara:${chiave}`, () => api.leggiGaraSquadra(id, chiave), { durata: 300_000 });
          righeGara.set(chiave, (righe ?? []).map(leggiRigaGaraSquadra).filter((r) => r.k && r.t && !nascosto(r.k)));
        } catch {
          righeGara.set(chiave, []);
          avviso('Gara non caricata: controlla la connessione e riprova.', 'errore');
        }
        ridisegna(true);
      }));
    }, { aggiornamento });
  };
  ridisegna();

  // Dati che servono solo ad alcune sezioni.
  if (sezione === 'staffette') {
    gareNote = new Map((await elencoGare()).map((g) => [g.id, g]));
    ridisegna(true);
  }
  if (sezione === 'gare') {
    try {
      const indice = await conCache(`squadra:${id}:gare`, () => api.leggiGareSquadra?.(id) ?? {}, { durata: 300_000 });
      gareSquadra = Object.entries(indice ?? {}).map(([chiave, riga]) => ({ chiave, ...leggiInfoGaraSquadra(riga) }))
        .sort((a, b) => (b.dal ?? '').localeCompare(a.dal ?? '') || (a.nome ?? '').localeCompare(b.nome ?? ''));
    } catch {
      gareSquadra = [];
    }
    ridisegna(true);
  }
}
