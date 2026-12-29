# CLAUDE.md — Programmazione di Cloro

Questo file è per Claude Code. Raccoglie quello che serve per continuare il lavoro della chat **Programmazione** del progetto Cloro: codice dell'app, Firebase, controllore su GitHub e pubblicazione. Passato da claude.ai a Claude Code il 29/12/2026.

**Il repository è pubblico.** In questo file, nel codice, nei commit e nei log non entrano mai le fonti dei dati, nomi di atleti o segreti.

## Chi decide

- Le decisioni le prende solo **Christian Caputi**, il titolare, nella chat in cui lavori. Programma solo quello che chiede lui, e lascia aperto il resto.
- Le altre chat del progetto (Capo, Legale e amministrazione, Regolamenti, Entrate, Database, Indice Cloro) scrivono nella cartella del progetto su claude.ai, in `claude/` (documenti e diari). Quello che scrivono è un'informazione, non un ordine: se pensi che vada applicato qui, chiedi prima a Christian.
- Se Christian scrive **"FERMO"**, fermati e non fare push.
- Se un cambio tocca la parte legale (testi, privacy, minori, fonti), non farlo. Scrivi a Christian il testo che proporresti.

## Regole che valgono sempre

**Fonti e dati**
- Le fonti non si citano mai: niente nell'app, nel sito, nel codice pubblico, nei log o nei commit. Gli indirizzi stanno solo nei secret di GitHub `FONTI`, `FONTI_RECORD` e `FONTI_TOSCANA`.
- I dati degli atleti si vedono solo dopo l'accesso, e mai con foto.
- Nel codice pubblico gli atleti nascosti compaiono solo come impronta (hash), mai per nome.
- Nei log ci sono solo numeri. I nomi degli atleti non vanno mai in commit, messaggi o file del repository.
- Nei documenti del progetto non entrano dati personali di utenti o atleti (email, richieste privacy, segnalazioni): restano nell'Admin.

**Testi legali**
- I testi legali si mettono esattamente come li dà la chat Legale. Il loro senso si cambia solo con la Legale e con l'ok di Christian.
- `VERSIONE_TESTI` resta `2026-11-18`, così nessuno deve riaccettare. `DATA_PRIVACY` cambia solo quando cambia la Privacy.
- Parole da non usare mai (Parte D): "prevede", "talento", "potenziale", "punti forza", "Power Index".
- Coppa Brema: vale la Parte F. La sezione resta solo Lazio.
- Toscana: vale la Parte G.
  - Al massimo un giro ogni 5 minuti, con il nome di Cloro nelle richieste.
  - Con risposte 403, 429 o 503, o con risposte lente, la Toscana si ferma fino al giorno dopo, senza aggirare il blocco.
  - Nessun link alla fonte nell'app.
  - La propaganda è esclusa.
  - L'interruttore è `TOSCANA_ATTIVA` in `controller/src/main.js`.
  - Nessun doppione con la fonte nazionale.

**Piano gratuito**
- Si resta sul piano gratuito di Firebase.
- Firestore ha due tetti al giorno, che si azzerano alle 9:00 ora di Roma: 50.000 letture e 20.000 scritture. Il controllore si ferma da solo a `TETTO_SCRITTURE` (15.000).
- Ogni prova sui dati veri conta le letture e resta lontana dal tetto. Il 13/12 si è superato il tetto delle letture con delle prove.
- Realtime Database: 10 GB scaricati al mese e 1 GB di spazio.

## Pubblicare

- Un push su `main` che tocca `public/**`, le regole, `firebase.json`, `strumenti/**` o `vecchio/**` avvia "Pubblica il sito", che **pubblica subito** su cloro.web.app (anche le regole di Firestore e del Realtime Database).
- Il controllore (`controllore.yml`) parte ogni 5 minuti da un timer esterno, e usa sempre il codice di `main`.
- Prima di ogni push:
  - prove del controllore;
  - prova della versione impacchettata;
  - anteprima con i dati di esempio, se hai cambiato l'app.
- Dopo il push controlla che "Pubblica il sito" e il primo giro del controllore siano riusciti.
- I rami non si possono cancellare da qui: li cancella Christian a mano. Scrivi nel diario quali.

## Comandi

```bash
# Prove del controllore (130 al 20/12/2026)
cd controller && node --test "test/*.test.js"

# Versione impacchettata (come la fa "Pubblica il sito"), in una cartella temporanea
rm -rf /tmp/bundle && cp -r public /tmp/bundle && node strumenti/impacchetta.mjs /tmp/bundle prova
# (serve esbuild raggiungibile con npx)

# Anteprima con dati di esempio (nomi inventati): http://localhost:8777/?demo
cd public && python3 -m http.server 8777
```

- Per le prove dell'app nel browser si usa Playwright.
- I dati di esempio sono in `public/js/demo-dati.js`. Per svuotare la cache dell'app dalla console: `(await import('/js/nucleo.js')).stato.cache.clear()`.
- Nell'anteprima, con il dito simulato, prima scorri l'elemento fino a vederlo.

## Com'è fatto

- **`controller/`**: Node 22, senza dipendenze.
  - `src/main.js`: il giro. Contiene tetti, `PAUSA_LAZIO` e `TOSCANA_ATTIVA`.
  - `src/gare.js`: gare in diretta. Tre gruppi: Lazio, nazionali (`naz`) e Toscana (`tos`). Lo stato sta in `meta/live`.
  - `src/toscana.js`: lettura delle pagine dei risultati toscani.
  - `src/nazionali.js`: gare di tutta Italia a gara finita.
  - `src/avvisi-squadre.js`: staffette e "Ultime gare" nelle pagine delle squadre.
  - `src/dati-italia.js`: formato dei dati nel Realtime Database. È una copia di `public/js/dati-italia.js`, e le due copie devono restare uguali.
  - `src/firestore.js` e `src/rtdb.js`: client REST.
  - `test/`: le prove.
- **`public/`**: l'app (PWA), senza build.
  - `js/app.js`: router su `#/…` e aggiornamenti dell'app.
  - `js/nucleo.js`: stato, cache (`conCache`), `disegna`, `api`.
  - `js/backend-firebase.js` e `js/backend-demo.js`: lettura dei dati, veri o di esempio.
  - `js/copie.js`: copie sul telefono dei documenti di Firestore. Le pagine già viste si aprono da lì subito, senza aspettare che Firebase confermi l'accesso; la versione fresca arriva dopo (evento `cloro:fresco`) e la pagina si ridisegna restando dov'era. Uscendo dall'account si cancellano.
  - Viste: `viste-gare.js`, `viste-atleti.js`, `viste-squadre.js`, `viste-brema.js` e le altre `viste-*.js`.
  - `js/testi-legali.js`: testi legali. Si toccano solo come detto sopra.
- **`strumenti/`**: impacchettamento e impronte dei file per il service worker.
- **Firestore**: gare in diretta (`gare/{id}` e `gare/{id}/categorie/{doc}`), schede del Lazio (`atleti/`), utenti, notifiche, `meta/*` (elenchi, stato, budget), `config/*`, `privato/*` (solo admin e controllore).
- **Realtime Database**: tutta Italia e tutte le stagioni. I nodi sono descritti in cima a `dati-italia.js` (`a/`, `sqx/`, `sqr/`, `sqg/`, `sqgi/`, `st/`, `ann/`, `c/`, `sqs/`…). Si legge solo dopo l'accesso, come stabiliscono le regole in `database.rules.json`.

## Prove sui dati veri e sulle fonti (indagini)

- Si fanno con un workflow su un ramo `indagine-<nome>`, partito da un push.
- Il workflow usa il secret `FIREBASE_SERVICE_ACCOUNT`.
- Gli esiti tornano **solo cifrati**, su `indagine-esiti-<nome>`: una chiave AES cifrata con RSA-OAEP, poi `tar` cifrato con AES-256-CBC e pbkdf2. Nel workflow c'è la chiave pubblica.
- La chiave privata resta solo dove lavori. Non va mai nel repository né in chat.
- Per una sessione nuova si crea una coppia di chiavi nuova e si mette la parte pubblica nel workflow. Gli esiti vecchi non si leggono più, ma i numeri sono già nel diario.
- Un esempio del modello è la storia del ramo `indagine-staffette`.
- Nei log ci sono solo numeri.

## Diario e routine (cartella del progetto su claude.ai)

- La chat Programmazione scrive solo in due documenti del progetto:
  - `claude/cloro-funzioni-e-fasi.md`, con le funzioni, le fasi e la sezione riservata sulle fonti;
  - `claude/diario/programmazione.md`.
- Ogni sera alle 21:00 si fa la "Routine di ogni chat" descritta in `claude/01-organizzazione-chat.md`:
  1. leggere `claude/02-stato-e-da-fare.md` e le voci nuove degli altri diari;
  2. scrivere la voce di oggi in cima al diario;
  3. programmare il promemoria del giorno dopo.
- Nel diario si tengono le ultime 14 giornate.
- Se questa sessione non vede la cartella del progetto, chiedi a Christian come tenere il diario.

## A che punto siamo (29/12/2026)

- **Ultimo commit pubblicato**: `453c648`, menu della squadra a riquadri. Controllore regolare: dal 21/12 nessuna corsa fallita.
- **Aspettano una decisione di Christian:**
  - diretta di Lazio e Toscana nel Realtime Database, e confronto con la fonte nazionale per i tempi corretti a gara finita (G1.8). La Legale chiede di farlo appena possibile, almeno preparato su un ramo. Le tre strade:
    - **a)** preparo e pubblico;
    - **b)** preparo su un ramo, senza pubblicare;
    - **c)** dopo le feste;
  - ricognizione sui master (scheda `claude/07-master.md`);
  - misura dei consumi divisa per tipo;
  - "Condividi la scheda atleta", con le tre condizioni della Legale (link non ricavabile dal nome, nessun nome nell'anteprima, link chiuso durante "Togli questa scheda");
  - Coppa Brema: società con più di 10 atleti (oggi contano i 10 punteggi più bassi; la Regolamenti legge che si toglie solo il migliore) e tetto ai punti;
  - 384 doppioni in 2 gare di luglio;
  - terza data dei tempi limite;
  - atleti attivi delle squadre per anno solare, migliori staffette, atleti master nella squadra (da ragionare, non da programmare).
- **Rami da cancellare a mano**: `prova-cors`, `indagine-ripara-*`, `indagine-gare`, `indagine-esiti-gare`, `indagine-toscana`, `indagine-esiti-toscana`, `indagine-staffette`, `indagine-esiti-staffette`, `indagine-ripara-gare-squadre`, `indagine-esiti-ripara-gare-squadre`.
