// Banco di prova: legge una cartella di foto di etichette con lo stesso prompt
// e lo stesso modello della funzione, e confronta il risultato con i valori attesi.
//
// Uso:
//   npm install
//   ANTHROPIC_API_KEY=sk-ant-... node strumenti/prova-etichette.mjs prove/foto prove/atteso.csv
//
// atteso.csv: file;lotto;scadenza (scadenza AAAA-MM-GG, vuota se non leggibile)
// La cartella prove/ è esclusa da git: le foto restano fuori dal repository pubblico.

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { readBarcodes } from 'zxing-wasm/reader';
import { ISTRUZIONI, SCHEMA } from '../supabase/functions/leggi-etichetta/istruzioni.ts';
import { leggiGS1, descriviGS1 } from '../web/js/gs1.js';
import { unisciRisultati } from '../web/js/unione.js';

const [cartella, fileAtteso] = process.argv.slice(2);
const chiave = process.env.ANTHROPIC_API_KEY;
const modello = process.env.MODELLO_IA || 'claude-haiku-5-5';
if (!cartella || !chiave) {
  console.error('Uso: ANTHROPIC_API_KEY=... node strumenti/prova-etichette.mjs <cartella foto> [atteso.csv]');
  process.exit(1);
}

const atteso = {};
if (fileAtteso) {
  for (const riga of fs.readFileSync(fileAtteso, 'utf8').split('\n').slice(1)) {
    const [file, lotto, scadenza] = riga.split(';').map((x) => (x || '').trim());
    if (file) atteso[file] = { lotto, scadenza };
  }
}
const norm = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function leggi(file) {
  const originale = fs.readFileSync(file);
  // Codici a barre come nel telefono (lato lungo 2400 px)
  const perCodici = await sharp(originale).rotate().resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
  const trovati = await readBarcodes(new Blob([perCodici]), { tryHarder: true, tryRotate: true, tryDownscale: true, textMode: 'HRI', maxNumberOfSymbols: 8, formats: [] });
  const codici = [];
  let gs1 = null;
  for (const r of trovati.filter((x) => x.isValid && x.text)) {
    const g = leggiGS1(r.text);
    codici.push({ formato: r.format, testo: r.text, gs1: g ? descriviGS1(g) : null });
    if (g && (g.lotto || g.scadenza) && !gs1) gs1 = g;
  }
  // Foto per l'IA (lato lungo 1568 px, come nell'app)
  const perIA = await sharp(originale).rotate().resize(1568, 1568, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const aiuto = codici.length
    ? `Codici a barre letti dal telefono in questa foto (affidabili al 100%):\n${codici.map((c) => `- ${c.formato}: ${c.testo}${c.gs1 ? ` (GS1 decodificato: ${c.gs1})` : ''}`).join('\n')}`
    : 'Il telefono non ha letto codici a barre da questa foto.';
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': chiave, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: modello,
      max_tokens: 1024,
      system: ISTRUZIONI,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: perIA.toString('base64') } },
        { type: 'text', text: `${aiuto}\n\nEstrai i dati da questa etichetta.` },
      ] }],
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    }),
  });
  const msg = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(msg).slice(0, 300)}`);
  const ia = JSON.parse(msg.content.find((b) => b.type === 'text').text);
  return { dati: unisciRisultati(ia, gs1), uso: msg.usage };
}

const file = fs.readdirSync(cartella).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
let lottiOk = 0; let scadOk = 0; let confrontati = 0; let input = 0; let output = 0;
for (const f of file) {
  try {
    const { dati, uso } = await leggi(path.join(cartella, f));
    input += uso.input_tokens; output += uso.output_tokens;
    const a = atteso[f];
    let esito = '';
    if (a) {
      confrontati++;
      const lotto = norm(dati.lotto) === norm(a.lotto) || (!a.lotto && !dati.lotto);
      const scad = (dati.scadenza || '') === (a.scadenza || '');
      if (lotto) lottiOk++;
      if (scad) scadOk++;
      esito = `${lotto ? '✓' : `✗ lotto atteso ${a.lotto || '—'}`} ${scad ? '✓' : `✗ scadenza attesa ${a.scadenza || '—'}`}`;
    }
    console.log(`${f}  ${dati.prodotto} | lotto ${dati.lotto} | scad ${dati.scadenza} | ${dati.letto_da} | ${dati.affidabilita} ${dati.problemi.join(',')}  ${esito}`);
  } catch (e) {
    console.log(`${f}  ERRORE ${e.message}`);
  }
}
if (confrontati) console.log(`\nLotti corretti: ${lottiOk}/${confrontati} · Scadenze corrette: ${scadOk}/${confrontati}`);
const costo = (input * 0.10 + output * 0.50) / 1e6;
console.log(`Token: ${input} in, ${output} out · costo stimato $${costo.toFixed(4)} (prezzi Haiku 5.5)`);
