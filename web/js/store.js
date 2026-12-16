// Accesso ai dati. Due versioni con gli stessi metodi:
//  - StoreSupabase: quella vera (database, foto e funzione IA su Supabase)
//  - StoreDemo: tutto nel browser e IA finta, per provare l'app senza configurare niente

const BUCKET = 'etichette';

export class ErroreLettura extends Error {
  constructor(messaggio, ripetibile) {
    super(messaggio);
    this.ripetibile = ripetibile;
  }
}

function utenteDa(u) {
  if (!u) return null;
  return { id: u.id, email: u.email, nome: u.user_metadata?.nome || '' };
}

function traduciErroreAccesso(e) {
  const m = e?.message || '';
  if (/invalid login credentials/i.test(m)) return 'Email o password sbagliate';
  if (/email not confirmed/i.test(m)) return 'Email non ancora confermata';
  if (/fetch|network/i.test(m)) return 'Nessuna connessione';
  return m || 'Accesso non riuscito';
}

export class StoreSupabase {
  constructor({ supabaseUrl, supabaseKey }) {
    this.demo = false;
    this.sb = window.supabase.createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }

  async utente() {
    const { data } = await this.sb.auth.getSession();
    return utenteDa(data.session?.user);
  }

  alCambioAccesso(cb) {
    this.sb.auth.onAuthStateChange((_evento, sessione) => cb(utenteDa(sessione?.user)));
  }

  async accedi(email, password) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(traduciErroreAccesso(error));
  }

  async esci() {
    await this.sb.auth.signOut();
  }

  async salvaNome(nome) {
    const { error } = await this.sb.auth.updateUser({ data: { nome } });
    if (error) throw error;
  }

  async cambiaPassword(nuova) {
    const { error } = await this.sb.auth.updateUser({ password: nuova });
    if (error) throw new Error(/should be different/i.test(error.message) ? 'La nuova password è uguale a quella vecchia' : error.message);
  }

  async arriviDelGiorno(giorno) {
    const { data, error } = await this.sb.from('arrivi').select('*')
      .eq('data_arrivo', giorno).order('creato_il', { ascending: true });
    if (error) throw error;
    return data;
  }

  async arriviPeriodo(dal, al) {
    const { data, error } = await this.sb.from('arrivi').select('*')
      .gte('data_arrivo', dal).lte('data_arrivo', al)
      .order('data_arrivo', { ascending: true }).order('creato_il', { ascending: true })
      .limit(10000);
    if (error) throw error;
    return data;
  }

  async giorniConArrivi(dal, al) {
    const { data, error } = await this.sb.rpc('giorni_con_arrivi', { dal, al });
    if (error) throw error;
    return Object.fromEntries((data || []).map((r) => [r.giorno, r.righe]));
  }

  async cerca(testo) {
    const { data, error } = await this.sb.rpc('cerca_arrivi', { testo });
    if (error) throw error;
    return data;
  }

  // Salva (o risalva, se era già stata inviata) una riga con la sua foto.
  async salvaArrivo(riga, foto) {
    const r = { ...riga };
    if (foto) {
      const percorso = `${r.data_arrivo}/${r.id}.jpg`;
      const { error } = await this.sb.storage.from(BUCKET)
        .upload(percorso, foto, { contentType: 'image/jpeg', upsert: true });
      if (error && !/already exists|duplicate/i.test(error.message)) throw error;
      r.foto_path = percorso;
    }
    const { data, error } = await this.sb.from('arrivi').upsert(r).select().single();
    if (error) throw error;
    return data;
  }

  async aggiornaArrivo(id, campi) {
    const { data, error } = await this.sb.from('arrivi').update(campi).eq('id', id).select().single();
    if (error) throw error;
    return data;
  }

  async eliminaArrivo(riga) {
    const { error } = await this.sb.from('arrivi').delete().eq('id', riga.id);
    if (error) throw error;
    if (riga.foto_path) await this.sb.storage.from(BUCKET).remove([riga.foto_path]);
  }

  async urlFoto(percorso) {
    if (!percorso) return null;
    const { data, error } = await this.sb.storage.from(BUCKET).createSignedUrl(percorso, 3600);
    if (error) return null;
    return data.signedUrl;
  }

  async leggiEtichetta(richiesta) {
    const { data, error } = await this.sb.functions.invoke('leggi-etichetta', { body: richiesta });
    if (!error) return data;
    let messaggio = 'Lettura non riuscita';
    let ripetibile = true;
    if (error.context && typeof error.context.json === 'function') {
      try {
        const corpo = await error.context.json();
        messaggio = corpo.errore || messaggio;
        ripetibile = corpo.ripetibile !== false;
      } catch { /* risposta non JSON: si riprova */ }
      if (error.context.status === 401) {
        messaggio = 'Accesso scaduto: esci e rientra';
        ripetibile = false;
      }
    } else {
      messaggio = 'Nessuna connessione: riprovo appena torna la rete';
    }
    throw new ErroreLettura(messaggio, ripetibile);
  }
}

// ---------------------------------------------------------------------------
// Modalità demo: dati nel browser (localStorage), IA finta.

const CHIAVE_DEMO = 'arrivi-demo';
const PRODOTTI_DEMO = [
  { prodotto: 'Sedanini 4 x 3 kg', fornitore: 'CucinArte', lotto: 'L6261MDQ', scadenza: '2029-09-18', scadenza_testo: '18/09/2029', peso_kg: 12, confezione: '4 x 3 kg', letto_da: 'gs1', affidabilita: 'alta', problemi: [] },
  { prodotto: 'Fagiolini interi fini', fornitore: 'Pasfrost', lotto: 'L26244-LN02', scadenza: '2028-09-01', scadenza_testo: '01/09/28', peso_kg: 10, confezione: '4 x 2,5 kg', letto_da: 'testo', affidabilita: 'alta', problemi: [] },
  { prodotto: 'Fiori di merluzzo senza pelle', fornitore: 'Atlas Maritime', lotto: '10386', lotto_alternativo: '12885', scadenza: '2028-02-29', scadenza_testo: 'fine 02/2028', peso_kg: 5, letto_da: 'testo', affidabilita: 'media', problemi: ['due_lotti'], note: 'Sull’etichetta ci sono due lotti.' },
  { prodotto: 'Alette di pollo Ruspantino', fornitore: 'Martini Alimentare', lotto: '447100064?', scadenza: '2026-12-01', scadenza_testo: '01.12.26', peso_kg: 2.639, letto_da: 'codice_semplice', affidabilita: 'bassa', problemi: ['foto_sfocata'] },
];

function leggiDemo() {
  try { return JSON.parse(localStorage.getItem(CHIAVE_DEMO)) || { righe: [], utente: null }; } catch { return { righe: [], utente: null }; }
}
function scriviDemo(d) {
  localStorage.setItem(CHIAVE_DEMO, JSON.stringify(d));
}
function miniatura(blob) {
  return new Promise((ok) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => ok(null);
    r.readAsDataURL(blob);
  });
}

export class StoreDemo {
  constructor() {
    this.demo = true;
    this.ascoltatori = [];
    this.contatore = 0;
  }

  async utente() { return leggiDemo().utente; }
  alCambioAccesso(cb) { this.ascoltatori.push(cb); }
  avvisa(u) { this.ascoltatori.forEach((cb) => cb(u)); }

  async accedi(email) {
    const d = leggiDemo();
    d.utente = { id: 'demo', email, nome: '' };
    scriviDemo(d);
    this.avvisa(d.utente);
  }

  async esci() {
    const d = leggiDemo();
    d.utente = null;
    scriviDemo(d);
    this.avvisa(null);
  }

  async salvaNome(nome) {
    const d = leggiDemo();
    if (d.utente) d.utente.nome = nome;
    scriviDemo(d);
    this.avvisa(d.utente);
  }

  async cambiaPassword() { /* in prova non c'è una password vera */ }

  async arriviDelGiorno(giorno) {
    return leggiDemo().righe.filter((r) => r.data_arrivo === giorno);
  }

  async arriviPeriodo(dal, al) {
    return leggiDemo().righe.filter((r) => r.data_arrivo >= dal && r.data_arrivo <= al)
      .sort((a, b) => a.data_arrivo.localeCompare(b.data_arrivo));
  }

  async giorniConArrivi(dal, al) {
    const conta = {};
    for (const r of await this.arriviPeriodo(dal, al)) conta[r.data_arrivo] = (conta[r.data_arrivo] || 0) + 1;
    return conta;
  }

  async cerca(testo) {
    const t = testo.trim().toLowerCase();
    if (t.length < 2) return [];
    return leggiDemo().righe.filter((r) => [r.prodotto, r.lotto, r.lotto_alternativo, r.fornitore]
      .some((v) => (v || '').toLowerCase().includes(t)))
      .sort((a, b) => b.data_arrivo.localeCompare(a.data_arrivo));
  }

  async salvaArrivo(riga, foto) {
    const d = leggiDemo();
    const r = { ...riga, creato_il: riga.creato_il || new Date().toISOString() };
    if (foto) r.foto_path = await miniatura(foto);
    d.righe = d.righe.filter((x) => x.id !== r.id).concat(r);
    try {
      scriviDemo(d);
    } catch {
      r.foto_path = null; // spazio del browser finito: in demo si rinuncia alla foto
      d.righe = d.righe.filter((x) => x.id !== r.id).concat(r);
      scriviDemo(d);
    }
    return r;
  }

  async aggiornaArrivo(id, campi) {
    const d = leggiDemo();
    const r = d.righe.find((x) => x.id === id);
    Object.assign(r, campi);
    scriviDemo(d);
    return r;
  }

  async eliminaArrivo(riga) {
    const d = leggiDemo();
    d.righe = d.righe.filter((x) => x.id !== riga.id);
    scriviDemo(d);
  }

  async urlFoto(percorso) { return percorso || null; }

  async leggiEtichetta(richiesta) {
    await new Promise((ok) => setTimeout(ok, 700 + Math.random() * 800));
    const base = { ...PRODOTTI_DEMO[this.contatore++ % PRODOTTI_DEMO.length] };
    const risultato = {
      prodotto: null, fornitore: null, lotto: null, lotto_alternativo: null, scadenza: null,
      scadenza_testo: null, peso_kg: null, confezione: null, gtin: null, note: null, problemi: [],
      ...base,
    };
    risultato.note = [risultato.note, 'Modalità demo: dati di esempio, non letti dalla foto.'].filter(Boolean).join(' ');
    return { risultato, modello: 'demo', uso: null, demo: true, codici: richiesta.codici };
  }
}

export function creaStore() {
  const cfg = window.APP_CONFIG;
  if (cfg && cfg.supabaseUrl && cfg.supabaseKey && window.supabase) return new StoreSupabase(cfg);
  return new StoreDemo();
}
