# Arrivi merce

Web app per registrare **lotti e scadenze della merce in arrivo** in un centro cottura.
Si fotografano le etichette dei colli una dopo l'altra; l'app legge prodotto, lotto e scadenza,
li fa controllare e li salva in un registro condiviso, consultabile per giorno, cercabile per lotto
(utile durante i controlli sanitari) ed esportabile in Excel o PDF.

## Come funziona

```
Telefono (web app installabile)                    Supabase (piano gratuito)               Anthropic
┌───────────────────────────────┐   foto ridotta   ┌──────────────────────────┐  foto   ┌────────────┐
│ fotocamera a raffica          │ ───────────────▶ │ funzione leggi-etichetta │ ──────▶ │ Claude     │
│ codice a barre letto in locale│ ◀─────────────── │ (tiene la chiave API)    │ ◀────── │ Haiku 5.5  │
│ coda offline (IndexedDB)      │   dati letti     └──────────────────────────┘  JSON   └────────────┘
│ verifica e conferma           │   righe + foto   ┌──────────────────────────┐
│ calendario, ricerca, export   │ ◀──────────────▶ │ database + foto + login  │
└───────────────────────────────┘                  └──────────────────────────┘
```

- **Codice a barre nel telefono**: se l'etichetta ha un codice GS1 (quello con i numeri tra parentesi,
  es. `(10)` lotto e `(15)`/`(17)` scadenza), il telefono lo legge da solo con
  [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) e quei dati sono esatti.
- **IA per tutto il resto**: la foto (ridotta a 1568 px) va alla funzione `leggi-etichetta`, che la
  manda a Claude con le istruzioni in `supabase/functions/leggi-etichetta/istruzioni.ts` e riceve
  un JSON con uno schema fisso. La colonna **Letto da** dice da dove viene il dato.
- **Niente si perde**: le foto restano nel telefono finché non sono confermate; se manca la rete
  l'app riprova da sola.
- **Lista condivisa**: chi usa l'app vede le stesse righe, con il nome di chi le ha inserite.

## Cartelle

| Cartella | Contenuto |
| --- | --- |
| `web/` | La web app (HTML, CSS, JavaScript senza build). È quello che va su GitHub Pages. |
| `web/js/` | `main.js` interfaccia · `lettura.js` coda e lettura · `codici.js`/`gs1.js` codici a barre · `store.js` dati · `esporta.js` Excel/PDF |
| `web/vendor/` | Librerie esterne copiate qui (Supabase, zxing-wasm, SheetJS, jsPDF) |
| `supabase/migrations/` | Tabella `arrivi`, permessi, ricerca, bucket delle foto |
| `supabase/functions/leggi-etichetta/` | La funzione che chiama Claude e le sue istruzioni |
| `.github/workflows/pubblica.yml` | Pubblicazione automatica a ogni modifica su `main` |
| `.github/workflows/manutenzione.yml` | Ogni notte: foto vecchie e pausa per inutilizzo (vedi *Manutenzione*) |
| `strumenti/` | Banco di prova della lettura e script della manutenzione notturna |
| `test/` | Test automatici (`npm test`) |

## Messa in funzione (una volta sola)

### 1. Chiave API di Anthropic (la crea chi paga)
1. Su [platform.claude.com](https://platform.claude.com) crea un account e aggiungi un po' di credito (Billing).
2. In **Limits** imposta un limite di spesa mensile basso (es. 5 $): con ~50 foto al giorno si spende meno di 1 $ al mese.
3. In **API keys** crea una chiave e passala a chi gestisce il repository (poi cancella il messaggio).

### 2. Supabase
1. Su [supabase.com](https://supabase.com) crea un progetto (regione in Europa) e annota la **password del database**.
2. Da **Project Settings** annota: *Project ID*, *Project URL* e la *publishable key* (in **API Keys**).
3. Da **Account → Access Tokens** crea un token per il deploy automatico.
4. In **Authentication → Sign In / Providers** disattiva *Allow new users to sign up*
   (così nessun estraneo può registrarsi) e lascia attivo *Email*.
5. In **Authentication → Users → Add user** crea gli utenti (email e password), con *Auto Confirm User*.

### 3. GitHub
1. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions**:
   - *Variables*: `SUPABASE_PROJECT_ID`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`
   - *Secrets*: `SUPABASE_ACCESS_TOKEN`, `ANTHROPIC_API_KEY` (e, se serve, `SUPABASE_DB_PASSWORD`)
3. **Actions → Pubblica → Run workflow** (oppure fai una modifica su `main`).
   Al termine l'app è su `https://<utente>.github.io/<repository>/`.

Finché le variabili non ci sono, l'app viene pubblicata in **modalità prova**: dati solo nel browser
e lettura finta, utile per provare l'interfaccia.

### 4. Sui telefoni
Apri l'indirizzo, entra con email e password, poi installa l'app:
- **Android (Chrome)**: menu ⋮ → *Installa app*
- **iPhone (Safari)**: Condividi → *Aggiungi alla schermata Home*

## Manutenzione

- **Credito API finito**: l'app mostra «Credito API esaurito». Si ricarica dalla console di Anthropic.
- **Cambiare modello**: aggiungi il secret `MODELLO_IA` nelle *Edge Function Secrets* di Supabase
  (es. `claude-sonnet-5-5` per letture più accurate ma più costose). Quando un modello viene
  ritirato, basta aggiornare il valore predefinito in `supabase/functions/leggi-etichetta/index.ts`.
- **Foto vecchie (automatico)**: ogni notte il workflow *Manutenzione* cancella le foto delle merci
  arrivate più di 90 giorni fa; le righe (prodotto, lotto, scadenza…) restano. Le foto pesano circa
  70 KB l'una, quindi il GB gratuito di Supabase non si riempie mai.
- **Pausa per inutilizzo (automatico)**: finché l'app viene usata, la manutenzione notturna tiene
  sveglio il progetto Supabase (sul piano gratuito si fermerebbe dopo una settimana senza attività).
  Se nessuno la usa per più di 30 giorni, la manutenzione mette il progetto in pausa: per
  riattivarlo, pannello di Supabase → progetto → **Resume project** (i dati restano; c'è tempo un anno).
  Dopo la riattivazione ci sono 3 giorni per usare l'app prima che torni in pausa.
  I due numeri (`GIORNI_FOTO`, `GIORNI_PAUSA`) si cambiano in `.github/workflows/manutenzione.yml`.
- **Migliorare la lettura**: modifica `istruzioni.ts` e misura il risultato con il banco di prova
  (sotto) prima di pubblicare.

## Sviluppo

```bash
npm install                 # solo per test e banco di prova
npm test                    # test automatici (lettura GS1, unione dei risultati)
cd web && python3 -m http.server 8000   # l'app in locale, in modalità prova
```

Banco di prova (le foto stanno in `prove/`, esclusa da git perché il repository è pubblico):

```bash
ANTHROPIC_API_KEY=sk-ant-... node strumenti/prova-etichette.mjs prove/foto prove/atteso.csv
```

`atteso.csv` ha le colonne `file;lotto;scadenza` e serve a contare quante letture sono corrette.
