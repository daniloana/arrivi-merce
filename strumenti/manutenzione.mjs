// Manutenzione giornaliera di Supabase, lanciata da .github/workflows/manutenzione.yml.
//
// 1. Se il progetto è già in pausa non fa nulla (non tocca il database).
// 2. Se l'app non è stata usata per più di GIORNI_PAUSA giorni, mette in pausa
//    il progetto (si riattiva dal pannello di Supabase con "Resume project").
// 3. Altrimenti cancella le foto delle etichette arrivate più di GIORNI_FOTO
//    giorni fa: le righe (prodotto, lotto, scadenza...) restano.
//    Il controllo stesso tiene sveglio il progetto finché l'app è in uso.
//
// "Uso" = ultima riga inserita, ultimo accesso o ultimo rinnovo della sessione
// (avviene ogni volta che qualcuno apre l'app).
//
// Variabili: SUPABASE_ACCESS_TOKEN, PROGETTO, SUPABASE_URL,
//            GIORNI_FOTO (90), GIORNI_PAUSA (30), API_GESTIONE (per le prove).

import { appendFileSync } from 'node:fs';

const env = process.env;
const API = (env.API_GESTIONE || 'https://api.supabase.com').replace(/\/$/, '');
const TOKEN = obbligatoria('SUPABASE_ACCESS_TOKEN');
const PROGETTO = obbligatoria('PROGETTO');
const URL_PROGETTO = obbligatoria('SUPABASE_URL').replace(/\/$/, '');
const GIORNI_FOTO = numero('GIORNI_FOTO', 90);
const GIORNI_PAUSA = numero('GIORNI_PAUSA', 30);
const GIORNI_DOPO_RIAVVIO = numero('GIORNI_DOPO_RIAVVIO', 3); // dopo una riattivazione si lascia tempo per usare l'app
const BUCKET = 'etichette';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function obbligatoria(nome) {
  const v = env[nome];
  if (!v) { console.error(`Manca la variabile ${nome}`); process.exit(1); }
  return v;
}
function numero(nome, base) {
  const n = Number(env[nome]);
  return Number.isFinite(n) && n > 0 ? n : base;
}
function esito(azione) {
  console.log(`Esito: ${azione}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `azione=${azione}\n`);
}

async function gestione(percorso, opzioni = {}) {
  const r = await fetch(`${API}/v1/projects/${PROGETTO}${percorso}`, {
    ...opzioni,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
  });
  const testo = await r.text();
  if (!r.ok) throw new Error(`${opzioni.method ?? 'GET'} ${percorso || '/'}: ${r.status} ${testo.slice(0, 300)}`);
  return testo ? JSON.parse(testo) : null;
}
const sql = (query) => gestione('/database/query', { method: 'POST', body: JSON.stringify({ query }) });

async function chiaveSegreta() {
  const chiavi = await gestione('/api-keys?reveal=true');
  const k = chiavi.find((c) => c.type === 'secret' && c.api_key) ?? chiavi.find((c) => c.name === 'service_role' && c.api_key);
  if (!k) throw new Error('Nessuna chiave segreta trovata nel progetto');
  console.log(`::add-mask::${k.api_key}`); // nei log di GitHub compare come ***
  return k.api_key;
}

async function cancellaDaArchivio(chiave, percorsi) {
  const r = await fetch(`${URL_PROGETTO}/storage/v1/object/${BUCKET}`, {
    method: 'DELETE',
    headers: { apikey: chiave, Authorization: `Bearer ${chiave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: percorsi }),
  });
  if (!r.ok) throw new Error(`Cancellazione foto: ${r.status} ${(await r.text()).slice(0, 300)}`);
}

async function cancellaFotoVecchie() {
  let chiave = null;
  let totale = 0;
  for (let giro = 0; giro < 20; giro++) {
    const righe = await sql(`
      select id, foto_path from public.arrivi
      where foto_path is not null
        and data_arrivo < (now() at time zone 'Europe/Rome')::date - ${GIORNI_FOTO}
      order by data_arrivo
      limit 500`);
    const valide = righe.filter((r) => UUID.test(r.id));
    if (!valide.length) break;
    chiave ??= await chiaveSegreta();

    await cancellaDaArchivio(chiave, valide.map((x) => x.foto_path));

    const id = valide.map((x) => `'${x.id}'`).join(',');
    await sql(`update public.arrivi set foto_path = null where id in (${id})`);
    totale += valide.length;
    if (valide.length < 500) break;
  }
  console.log(`Foto più vecchie di ${GIORNI_FOTO} giorni cancellate: ${totale}`);
}

async function principale() {
  const progetto = await gestione('');
  console.log(`Stato del progetto: ${progetto.status}`);
  if (progetto.status !== 'ACTIVE_HEALTHY') {
    esito('fermo');
    return;
  }

  const [uso] = await sql(`
    select
      (extract(epoch from now() - greatest(
        (select max(creato_il) from public.arrivi),
        (select max(last_sign_in_at)::timestamptz from auth.users),
        (select max(created_at)::timestamptz from auth.refresh_tokens)
      )) / 86400)::float8 as giorni_senza_uso,
      (extract(epoch from now() - pg_postmaster_start_time()) / 86400)::float8 as giorni_da_avvio`);

  const senzaUso = Number(uso?.giorni_senza_uso ?? 0); // null = mai usata: progetto appena creato
  const daAvvio = Number(uso?.giorni_da_avvio ?? 0);
  console.log(`Giorni senza uso: ${senzaUso.toFixed(1)} (pausa oltre ${GIORNI_PAUSA}); giorni dall'avvio del database: ${daAvvio.toFixed(1)}`);

  if (senzaUso > GIORNI_PAUSA && daAvvio >= GIORNI_DOPO_RIAVVIO) {
    await gestione('/pause', { method: 'POST' });
    console.log('App inutilizzata: progetto messo in pausa. Per riattivarlo: pannello Supabase → Resume project.');
    esito('in_pausa');
    return;
  }

  if (env.PROVA_CANCELLAZIONE === 'true') {
    // Lancio manuale di prova: verifica chiave e permessi cancellando un file che non esiste.
    await cancellaDaArchivio(await chiaveSegreta(), ['prova-manutenzione/inesistente.jpg']);
    console.log('Prova di cancellazione riuscita.');
  }
  await cancellaFotoVecchie();
  esito('attivo');
}

try {
  await principale();
} catch (e) {
  console.error(`Errore: ${e.message}`);
  process.exit(1);
}
