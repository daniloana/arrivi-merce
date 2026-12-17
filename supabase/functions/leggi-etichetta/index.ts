// Funzione "leggi-etichetta": riceve la foto di un'etichetta dall'app,
// la manda a Claude e restituisce prodotto, lotto, scadenza e il resto.
//
// La chiave API di Anthropic sta solo qui (variabile ANTHROPIC_API_KEY),
// mai nell'app sul telefono. La funzione risponde solo a chi ha fatto
// l'accesso all'app (vedi utenteConnesso).

import { ISTRUZIONI, SCHEMA } from './istruzioni.ts';

const MODELLO = Deno.env.get('MODELLO_IA') ?? 'claude-haiku-5-5';
const VERSIONE_API = '2026-10-21';
const MAX_BYTE_IMMAGINE = 5 * 1024 * 1024; // limite di Claude per immagine

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function risposta(stato: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), {
    status: stato,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

type Codice = { formato?: string; testo?: string; gs1?: string };

// Con le nuove chiavi "publishable" il controllo verify_jwt lascia passare
// anche chi non ha fatto l'accesso: qui si verifica che il token sia di un
// utente vero, così nessuno può consumare il credito API dall'esterno.
async function utenteConnesso(req: Request): Promise<boolean> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const url = Deno.env.get('SUPABASE_URL');
  const apikey = req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!token || !url || !apikey || token === apikey) return false;
  try {
    const r = await fetch(`${url}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey },
    });
    if (!r.ok) return false;
    const utente = await r.json();
    return typeof utente?.id === 'string' && utente.id.length > 0;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return risposta(405, { errore: 'Usa POST' });

  if (!(await utenteConnesso(req))) {
    return risposta(401, { errore: 'Accesso scaduto: esci e rientra nell\'app', ripetibile: false });
  }

  const chiave = Deno.env.get('ANTHROPIC_API_KEY');
  if (!chiave) return risposta(500, { errore: 'Chiave API mancante sul server', ripetibile: false });

  let dati: { immagine?: string; tipo?: string; codici?: Codice[] };
  try {
    dati = await req.json();
  } catch {
    return risposta(400, { errore: 'Richiesta non valida', ripetibile: false });
  }
  const immagine = typeof dati.immagine === 'string' ? dati.immagine.replace(/^data:[^,]+,/, '') : '';
  const tipo = ['image/jpeg', 'image/png', 'image/webp'].includes(dati.tipo ?? '') ? dati.tipo! : 'image/jpeg';
  if (!immagine) return risposta(400, { errore: 'Foto mancante', ripetibile: false });
  if (immagine.length * 0.75 > MAX_BYTE_IMMAGINE) return risposta(413, { errore: 'Foto troppo grande', ripetibile: false });

  // Codici a barre già letti dal telefono: aiutano il modello e rendono certo il lotto.
  const codici = Array.isArray(dati.codici) ? dati.codici.slice(0, 8) : [];
  let aiuto = 'Il telefono non ha letto codici a barre da questa foto.';
  if (codici.length) {
    const righe = codici.map((c) => {
      const base = `- ${String(c.formato ?? 'codice').slice(0, 30)}: ${String(c.testo ?? '').slice(0, 200)}`;
      return c.gs1 ? `${base} (GS1 decodificato: ${String(c.gs1).slice(0, 200)})` : base;
    });
    aiuto = `Codici a barre letti dal telefono in questa foto (affidabili al 100%):\n${righe.join('\n')}`;
  }

  const corpo = {
    model: MODELLO,
    max_tokens: 1024,
    system: ISTRUZIONI,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: tipo, data: immagine } },
        { type: 'text', text: `${aiuto}\n\nEstrai i dati da questa etichetta.` },
      ],
    }],
    output_config: { format: { type: 'json_schema', schema: SCHEMA } },
  };

  let r: Response;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': chiave,
        'anthropic-version': VERSIONE_API,
        'content-type': 'application/json',
      },
      body: JSON.stringify(corpo),
    });
  } catch (e) {
    console.error('Anthropic non raggiungibile', e);
    return risposta(503, { errore: 'Servizio IA non raggiungibile', ripetibile: true });
  }

  const testo = await r.text();
  if (!r.ok) {
    console.error('Errore Anthropic', r.status, testo.slice(0, 500));
    if (/credit balance/i.test(testo)) {
      return risposta(402, { errore: 'Credito API esaurito: va ricaricato sulla console Anthropic', ripetibile: false });
    }
    if (r.status === 401 || r.status === 403) {
      return risposta(500, { errore: 'Chiave API non valida', ripetibile: false });
    }
    const ripetibile = r.status === 429 || r.status >= 500;
    return risposta(ripetibile ? 503 : 502, { errore: `Errore del servizio IA (${r.status})`, ripetibile });
  }

  try {
    const msg = JSON.parse(testo);
    if (msg.stop_reason === 'refusal') {
      return risposta(422, { errore: 'Il modello non ha letto la foto', ripetibile: false });
    }
    const blocco = (msg.content ?? []).find((b: { type: string }) => b.type === 'text');
    const risultato = JSON.parse(blocco?.text ?? '');
    return risposta(200, {
      risultato,
      modello: msg.model,
      uso: msg.usage ? { input: msg.usage.input_tokens, output: msg.usage.output_tokens } : null,
    });
  } catch (e) {
    console.error('Risposta non leggibile', e, testo.slice(0, 500));
    return risposta(502, { errore: 'Risposta del servizio IA non leggibile', ripetibile: true });
  }
});
