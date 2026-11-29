// Copia di public/js/indice-cloro.js (tenere uguali).
// Indice Cloro (versione approvata il 28/11/2026, progetto `claude/cloro-indice-cloro.md`).
// Usato dall'app (scheda, Home, classifiche, squadre) e dal controllore (copia in controller/src/indice-cloro.js:
// tenere uguali). Non calcola i riferimenti: li legge dal documento che prepara il controllore una volta a
// stagione (Realtime Database, ic/rif e ic/b/s{stagione}).
//
// Punteggio di una gara = P' + bonus età + Z − E (+ S per le femmine), dove
//   P'  = punti World Aquatics (una sola tabella per tutte le date) − D (solo vasca da 25)
//   bonus età = 3/4 della distanza dai migliori adulti, per stagione, sesso, gara ed età
//   Z   = correzione d'epoca, per stagione e sesso
//   E   = correzione della gara, per sesso, fascia e livello del tempo (tra E media ed E alta)
//   S   = allineamento delle femmine
// Indice della stagione = 50/30/20 delle 3 gare diverse migliori; quelle che mancano valgono 0.
import { tabella } from './punti.js';

export const GARE_INDICE = ['50SL', '100SL', '200SL', '400SL', '800SL', '1500SL', '50DO', '100DO', '200DO',
  '50RA', '100RA', '200RA', '50FA', '100FA', '200FA', '100MI', '200MI', '400MI'];
const POSTO = Object.fromEntries(GARE_INDICE.map((c, i) => [c, i]));
const PESI = [0.5, 0.3, 0.2];

/** Età della stagione: anno di fine stagione meno anno di nascita ("2025" = 2025/26). */
export const etaStagione = (y, st) => Number(st) + 1 - Number(y);
/** Categoria per l'indice: maschi dai 14 anni, femmine dai 13. */
export const eCategoriaIndice = (sx, eta) => eta >= (sx === 'F' ? 13 : 14);
export const fasciaIndice = (sx, eta) => (!eCategoriaIndice(sx, eta) ? 'Esordienti'
  : eta <= 14 ? 'fino a 14' : eta <= 17 ? '15-17' : '18 e oltre');

/** Punti World Aquatics con la tabella unica del documento (non troncati). */
function puntiBase(ms, c, sx, v, data) {
  const b = tabella(v, data)?.[sx === 'F' ? 'F' : 'M']?.[c];
  return b && ms > 0 ? 1000 * (b / (ms / 1000)) ** 3 : null;
}

/** Bonus età da usare nella stagione `st`: quelli della stagione, o dell'ultima conclusa per la stagione in corso. */
export function bonusStagione(rif, st, perStagione = {}) {
  if (!rif) return null;
  return Number(st) >= rif.conclusa ? rif.B : (perStagione[st] ?? null);
}

function zDi(rif, st, sx) {
  const z = rif.Z?.[sx] ?? {};
  const s = Math.min(Math.max(Number(st), rif.zDa), rif.conclusa);
  return z[`s${s}`] ?? 0;
}

function bonusDi(bonus, sx, c, eta, rif) {
  const riga = bonus?.[`${sx}|${c}`];
  if (!riga) return 0;
  if (eta > rif.eta1) return 0;
  return riga[Math.max(eta, rif.eta0) - rif.eta0] ?? 0;
}

/**
 * Punteggio di ogni gara di una stagione: [[gara, punteggio], …], una voce per gara (la vasca migliore).
 * `risultati`: tempi validi della stagione ({ c, v, t } con t in millesimi; i passaggi vanno già tolti).
 */
export function punteggiGare(risultati, { sx, y }, st, rif, bonus) {
  if (!rif || !bonus || !y || !sx) return [];
  const eta = etaStagione(y, st);
  const fascia = fasciaIndice(sx, eta);
  const d = rif.D?.[`${sx}|${fascia}`] ?? [];
  const g = rif.G?.[`${sx}|${fascia}`] ?? [];
  const migliori = new Map();
  for (const x of risultati) {
    const i = POSTO[x.c];
    if (i === undefined || !(x.t > 0) || ![25, 50].includes(Number(x.v))) continue;
    const p = puntiBase(x.t, x.c, sx, Number(x.v), rif.tab);
    if (p == null) continue;
    const pp = p - (Number(x.v) === 25 ? (d[i] ?? 0) : 0);
    if (!migliori.has(x.c) || pp > migliori.get(x.c)) migliori.set(x.c, pp);
  }
  const z = zDi(rif, st, sx);
  return [...migliori].map(([c, pp]) => {
    const i = POSTO[c];
    const x = pp + bonusDi(bonus, sx, c, eta, rif) + z;
    const [em = 0, ea = 0, lm = 0, la = 0] = g.slice(i * 4, i * 4 + 4);
    const peso = la > lm ? Math.min(1, Math.max(0, (x - lm) / (la - lm))) : 0;
    const e = (1 - peso) * em + peso * ea;
    return [c, x - e + (sx === 'F' ? (rif.S ?? 0) : 0)];
  });
}

/** 50/30/20 dei 3 punteggi più alti; le gare che mancano valgono 0. */
export function indiceDaPunteggi(f) {
  if (!f.length) return null;
  const ord = [...f].sort((a, b) => b[1] - a[1]);
  const tre = ord.slice(0, 3);
  return {
    valore: Math.round(tre.reduce((s, [, x], i) => s + x * PESI[i], 0)),
    completo: ord.length >= 3,
    gare: tre.map(([c]) => c),
  };
}

/** Indice Cloro di un atleta in una stagione (null se non ci sono tempi o riferimenti). */
export function indiceStagione(risultati, atleta, st, rif, bonus) {
  return indiceDaPunteggi(punteggiGare(risultati, atleta, st, rif, bonus));
}

/** In classifica: prima chi ha 3 gare diverse (per valore), poi gli altri in fondo, senza posizione. */
export function ordinaClassifica(voci) {
  return [...voci].sort((a, b) => (b.completo - a.completo) || (b.valore - a.valore));
}

/**
 * Tempi di una squadra in una stagione, atleta per atleta. `tabelle`: { "vasca|gara|sesso": ["chiave|tempo|data[|tipo]", …] }
 * (righe come elenchi o come testo con "~"). I passaggi (tipo p) non valgono. Torna Map chiave -> [{ c, v, t }].
 */
export function tempiPerAtleta(tabelle) {
  const per = new Map();
  for (const [kt, righe] of Object.entries(tabelle ?? {})) {
    const [v, c] = kt.split('|');
    if (POSTO[c] === undefined) continue;
    const elenco = Array.isArray(righe) ? righe : String(righe ?? '').split('~');
    for (const riga of elenco) {
      if (!riga) continue;
      const [k, t, , tp] = String(riga).split('|');
      if (tp === 'p' || !k) continue;
      if (!per.has(k)) per.set(k, []);
      per.get(k).push({ c, v: Number(v), t: Number(t) });
    }
  }
  return per;
}

/**
 * Indice della stagione degli atleti di Categoria di una squadra, con i soli tempi nuotati per la squadra.
 * `info`: Map chiave -> { y, sx }. Torna [{ k, sx, valore, completo, gare }] in ordine di classifica.
 */
export function indiciSquadraStagione(tabelle, info, st, rif, bonus) {
  const voci = [];
  for (const [k, risultati] of tempiPerAtleta(tabelle)) {
    const a = info.get(k);
    if (!a?.y || !a.sx || !eCategoriaIndice(a.sx, etaStagione(a.y, st))) continue;
    const x = indiceStagione(risultati, a, st, rif, bonus);
    if (x) voci.push({ k, sx: a.sx, ...x });
  }
  return ordinaClassifica(voci);
}

/**
 * Migliori prestazioni di sempre: per ogni gara il punteggio più alto tra più elenchi [[gara, punteggio], …]
 * (uno per stagione, ognuno già calcolato con i riferimenti della sua stagione). Torna [[gara, punteggio], …].
 */
export function migliorePerGara(elenchi) {
  const m = new Map();
  for (const f of elenchi) for (const [c, x] of f) if (!m.has(c) || x > m.get(c)) m.set(c, x);
  return [...m];
}

/**
 * Indice di squadra "di sempre" (decisione di Christian del 29/11): per ogni gara il punteggio più alto di tutte
 * le stagioni da Categoria con la squadra, stagione in corso compresa, poi 50/30/20 delle 3 gare diverse migliori,
 * anche di stagioni diverse. Può solo salire. `tabellePerStagione`: { stagione: tabelle della squadra };
 * `info`: Map chiave -> { y, sx }; `bonusDi(st)`: i bonus età della stagione. Torna [{ k, sx, valore, completo, gare }]
 * in ordine di classifica (in fondo chi ha meno di 3 gare diverse).
 */
export function indiciSquadraMigliori(tabellePerStagione, info, rif, bonusDi) {
  const per = new Map();
  for (const [st, tabelle] of Object.entries(tabellePerStagione ?? {})) {
    const bonus = bonusDi(st);
    if (!bonus) continue;
    for (const [k, risultati] of tempiPerAtleta(tabelle)) {
      const a = info.get(k);
      if (!a?.y || !a.sx || !eCategoriaIndice(a.sx, etaStagione(a.y, st))) continue;
      const f = punteggiGare(risultati, a, st, rif, bonus);
      if (!f.length) continue;
      if (!per.has(k)) per.set(k, { sx: a.sx, elenchi: [] });
      per.get(k).elenchi.push(f);
    }
  }
  const voci = [];
  for (const [k, { sx, elenchi }] of per) {
    const x = indiceDaPunteggi(migliorePerGara(elenchi));
    if (x) voci.push({ k, sx, ...x });
  }
  return ordinaClassifica(voci);
}

/**
 * (Fino al cambio del 29/11, poi da togliere.) Indice di squadra "di sempre" di un atleta: media delle stagioni piene (da Categoria, almeno 3 gare diverse
 * con la squadra). La stagione in corso entra appena alza la media; chi non ha stagioni concluse con la
 * squadra usa quella in corso. `stagioni`: [{ st, valore, completo, cat }].
 */
export function indiceSquadraSempre(stagioni, conclusa) {
  const piene = stagioni.filter((x) => x.cat && x.completo);
  const concl = piene.filter((x) => Number(x.st) <= conclusa);
  const inCorso = piene.filter((x) => Number(x.st) > conclusa).sort((a, b) => b.st - a.st)[0];
  if (!concl.length) return inCorso ? { valore: inCorso.valore, stagioni: 1, soloInCorso: true } : null;
  const m = concl.reduce((s, x) => s + x.valore, 0) / concl.length;
  const usate = inCorso && inCorso.valore >= m ? [...concl, inCorso] : concl;
  return {
    valore: Math.round(usate.reduce((s, x) => s + x.valore, 0) / usate.length),
    stagioni: usate.length,
    soloInCorso: false,
  };
}
