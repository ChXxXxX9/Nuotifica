// Avviso temporaneo nelle schede con risultati delle gare in diretta da sistemare (richiesta di Christian del
// 13/12/2026): doppioni e tempi sbagliati poi corretti, sistemati lunedì 14/12 all'1:00. L'elenco
// (dati/avviso-schede.json) contiene solo impronte delle chiavi, mai nomi; dopo "fino" l'avviso sparisce da solo.
import { impronta } from './impronta.js';

let elenco = null;

function caricaElenco() {
  elenco ??= fetch('/dati/avviso-schede.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (d ? { fino: Date.parse(d.fino), c: new Set(d.c ?? []), d: new Set(d.d ?? []) } : null))
    .catch(() => null);
  return elenco;
}

/** "c" (tempo sbagliato), "d" (doppioni, etichette o date) oppure null. */
export async function avvisoScheda(k) {
  if (!k) return null;
  const e = await caricaElenco();
  if (!e || !(Date.now() < e.fino)) return null;
  const h = impronta(k);
  return e.c.has(h) ? 'c' : e.d.has(h) ? 'd' : null;
}

export function htmlAvvisoScheda(tipo) {
  if (!tipo) return '';
  const testo = tipo === 'c'
    ? 'In questa scheda c\'è un tempo sbagliato di una gara in diretta, poi corretto, che può comparire anche come personale, e qualche risultato può comparire due volte. Lo sistemiamo lunedì 14 dicembre all\'1:00.'
    : 'In questa scheda alcuni risultati delle gare in diretta compaiono due volte, oppure con un\'etichetta (PB, SB) o una data sbagliata. Li sistemiamo lunedì 14 dicembre all\'1:00.';
  return `<p class="avviso-scheda" role="note"><b>Ci scusiamo.</b> ${testo}</p>`;
}
