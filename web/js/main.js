// App "Arrivi merce": interfaccia e navigazione.
import { creaStore } from './store.js';
import * as coda from './coda.js';
import * as lettura from './lettura.js';
import { apriFotocamera } from './fotocamera.js';
import { esportaExcel, esportaPDF, ETICHETTE_LETTO_DA } from './esporta.js';
import { esc, avviso, finestra, chiedi, mostraFoto } from './ui.js';
import {
  oggi, aggiungiGiorni, breve, lunga, nomeMese, statoScadenza, grigliaMese, isoValida, dataDaIso, isoDaData,
} from './date.js';

const VERSIONE = '__VERSIONE__';

const S = {
  store: null,
  utente: null,
  giorno: oggi(),
  meseCal: oggi(),
  calendario: false,
  righe: [],
  conteggi: {},
  voci: [],
  miniature: new Map(),
  cacheGiorni: new Map(),
};

const app = document.getElementById('app');
const $ = (sel, el = document) => el.querySelector(sel);

const TESTI_PROBLEMI = {
  foto_sfocata: 'Foto sfocata: controlla bene lotto e scadenza, o rifai la foto',
  nome_mancante: 'Il nome del prodotto non si legge: scrivilo tu',
  lotto_mancante: 'Lotto non trovato',
  scadenza_mancante: 'Scadenza non trovata',
  due_lotti: 'Sull’etichetta ci sono due lotti: controlla quale tenere',
  lotto_diverso_dal_codice: 'Il lotto stampato è diverso da quello nel codice a barre',
  piu_etichette: 'Nella foto ci sono più etichette: controlla che sia il prodotto giusto',
  non_e_un_etichetta: 'Non sembra un’etichetta (bolla o foglio?)',
};
const AFFIDABILITA = { alta: 'Lettura sicura', media: 'Da controllare', bassa: 'Lettura incerta' };

// ---------------------------------------------------------------------------
// Avvio

async function avvia() {
  S.store = creaStore();
  S.utente = await S.store.utente();
  lettura.impostaUtente(S.utente);
  S.store.alCambioAccesso((u) => {
    const prima = S.utente?.id;
    S.utente = u;
    lettura.impostaUtente(u);
    if ((u?.id || null) !== (prima || null)) disegna();
  });
  window.addEventListener('hashchange', disegna);
  window.addEventListener('coda-cambiata', () => aggiornaCoda());
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker', e));
  }
  await lettura.avvia(S.store);
  disegna();
}

// ---------------------------------------------------------------------------
// Navigazione

function rotta() {
  const [, vista, param] = location.hash.split('/');
  if (vista === 'giorno' && isoValida(param)) return { vista: 'giorno', giorno: param };
  if (['verifica', 'cerca', 'altro'].includes(vista)) return { vista };
  return { vista: 'giorno', giorno: oggi() };
}

function vaiAlGiorno(iso) {
  const nuovo = `#/giorno/${iso}`;
  if (location.hash === nuovo) disegna(); else location.hash = nuovo;
}

async function disegna() {
  if (!S.utente) return disegnaAccesso();
  if (!S.utente.nome) chiediNome();
  const r = rotta();
  if (r.giorno) S.giorno = r.giorno;
  app.innerHTML = `
    ${S.store.demo ? '<div class="banner-demo">Modalità prova: i dati restano in questo telefono e la lettura è finta.</div>' : ''}
    <main id="vista" class="vista-${r.vista}"></main>
    <nav class="barra">
      <a href="#/giorno/${S.giorno}" class="${r.vista === 'giorno' ? 'attiva' : ''}"><span class="ico">📅</span>Arrivi</a>
      <a href="#/verifica" class="${r.vista === 'verifica' ? 'attiva' : ''}"><span class="ico">✅</span>Verifica<b class="badge" hidden></b></a>
      <button type="button" class="barra-scatta" data-a="scansiona" aria-label="Scansiona etichette">📷</button>
      <a href="#/cerca" class="${r.vista === 'cerca' ? 'attiva' : ''}"><span class="ico">🔍</span>Cerca</a>
      <a href="#/altro" class="${r.vista === 'altro' ? 'attiva' : ''}"><span class="ico">⚙️</span>Altro</a>
    </nav>`;
  const vista = $('#vista');
  await aggiornaCoda(false);
  if (r.vista === 'giorno') await vistaGiorno(vista);
  if (r.vista === 'verifica') vistaVerifica(vista);
  if (r.vista === 'cerca') vistaCerca(vista);
  if (r.vista === 'altro') vistaAltro(vista);
}

// Clic su qualsiasi elemento con data-a="azione"
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-a]');
  if (!el || el.closest('.camera')) return;
  const a = el.dataset.a;
  const azioni = {
    scansiona: () => scansiona(),
    'giorno-prec': () => vaiAlGiorno(aggiungiGiorni(S.giorno, -1)),
    'giorno-succ': () => vaiAlGiorno(aggiungiGiorni(S.giorno, 1)),
    oggi: () => vaiAlGiorno(oggi()),
    calendario: () => { S.calendario = !S.calendario; S.meseCal = S.giorno; disegna(); },
    'mese-prec': () => { S.meseCal = spostaMese(S.meseCal, -1); disegnaCalendario(); },
    'mese-succ': () => { S.meseCal = spostaMese(S.meseCal, 1); disegnaCalendario(); },
    'scegli-giorno': () => { S.calendario = false; vaiAlGiorno(el.dataset.giorno); },
    riga: () => apriModifica(S.righe.find((r) => r.id === el.dataset.id) || S.risultati?.find((r) => r.id === el.dataset.id)),
    manuale: () => apriModifica(null),
    'esporta-giorno': () => menuEsporta(S.righe, `Arrivi del ${breve(S.giorno)}`, `arrivi-${S.giorno}`),
    'foto-coda': () => fotoCoda(el.dataset.id),
    riprova: () => lettura.riprova(el.dataset.id),
    scarta: () => scarta(el.dataset.id),
    'conferma-sicure': () => confermaSicure(),
    piu: () => passo(el, 1),
    meno: () => passo(el, -1),
    esci: async () => { if (await chiedi('Vuoi uscire dall’app?', { si: 'Esci' })) await S.store.esci(); },
  };
  if (azioni[a]) {
    ev.preventDefault();
    try { await azioni[a](); } catch (e) { console.error(e); avviso(e.message || 'Qualcosa non ha funzionato', 'errore'); }
  }
});

function spostaMese(iso, delta) {
  const d = dataDaIso(iso);
  return isoDaData(new Date(d.getFullYear(), d.getMonth() + delta, 1));
}

// ---------------------------------------------------------------------------
// Accesso

function disegnaAccesso() {
  app.innerHTML = `
    <main class="accesso">
      <img src="icone/icona-192.png" alt="" class="logo">
      <h1>Arrivi merce</h1>
      <p>Registro di lotti e scadenze della merce in arrivo.</p>
      ${S.store.demo ? '<p class="nota">Modalità prova: scrivi un’email qualsiasi per entrare.</p>' : ''}
      <form class="modulo" data-f="accesso">
        <label>Email<input type="email" name="email" autocomplete="username" required></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" ${S.store.demo ? '' : 'required'}></label>
        <button class="btn primario grande" type="submit">Entra</button>
      </form>
    </main>`;
  $('[data-f=accesso]').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const btn = ev.target.querySelector('button');
    btn.disabled = true;
    try {
      await S.store.accedi(f.get('email').trim(), f.get('password'));
    } catch (e) {
      avviso(e.message, 'errore');
      btn.disabled = false;
    }
  });
}

let nomeChiesto = false;
function chiediNome() {
  if (nomeChiesto) return;
  nomeChiesto = true;
  const { el, chiudi } = finestra(`
    <form class="modulo" data-f="nome">
      <h3>Come ti chiami?</h3>
      <p class="nota">Il nome compare accanto a ogni riga che registri.</p>
      <label>Nome<input name="nome" required autocomplete="given-name"></label>
      <button class="btn primario" type="submit">Salva</button>
    </form>`);
  el.querySelector('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nome = new FormData(ev.target).get('nome').trim();
    if (!nome) return;
    await S.store.salvaNome(nome);
    S.utente = { ...S.utente, nome };
    lettura.impostaUtente(S.utente);
    chiudi();
  });
}

// ---------------------------------------------------------------------------
// Vista "Arrivi" (un giorno alla volta + calendario)

async function vistaGiorno(vista) {
  const eOggi = S.giorno === oggi();
  vista.innerHTML = `
    <div class="nav-giorno">
      <button type="button" class="btn-tondo" data-a="giorno-prec" aria-label="Giorno prima">‹</button>
      <button type="button" class="data-giorno" data-a="calendario">
        <span>${esc(lunga(S.giorno))}</span><small>${eOggi ? 'oggi' : esc(dataDaIso(S.giorno).getFullYear())} ▾</small>
      </button>
      <button type="button" class="btn-tondo" data-a="giorno-succ" aria-label="Giorno dopo">›</button>
    </div>
    <div id="calendario"></div>
    ${eOggi ? '' : '<button type="button" class="link" data-a="oggi">Torna a oggi</button>'}
    <div class="riepilogo" id="riepilogo">Carico…</div>
    <ul class="lista" id="lista"></ul>
    <div class="azioni-fondo">
      <button type="button" class="btn" data-a="manuale">+ Aggiungi a mano</button>
      <button type="button" class="btn" data-a="esporta-giorno">⬇️ Esporta</button>
    </div>`;
  if (S.calendario) disegnaCalendario();
  try {
    S.righe = await S.store.arriviDelGiorno(S.giorno);
    S.cacheGiorni.set(S.giorno, S.righe);
  } catch (e) {
    console.error(e);
    $('#riepilogo').textContent = 'Senza rete non posso mostrare gli arrivi salvati. Le foto nuove restano comunque in coda.';
    return;
  }
  const inCoda = S.voci.filter((v) => v.dataArrivo === S.giorno).length;
  $('#riepilogo').innerHTML = `${S.righe.length} ${S.righe.length === 1 ? 'riga registrata' : 'righe registrate'}`
    + (inCoda ? ` · <a href="#/verifica">${inCoda} ${inCoda === 1 ? 'foto' : 'foto'} da verificare</a>` : '');
  $('#lista').innerHTML = S.righe.length
    ? S.righe.map((r) => htmlRiga(r)).join('')
    : '<li class="vuoto">Nessun arrivo registrato in questo giorno.<br>Premi 📷 per scansionare le etichette.</li>';
}

function htmlRiga(r, conData = false) {
  const stato = statoScadenza(r.scadenza, r.data_arrivo);
  const scad = r.scadenza ? breve(r.scadenza) : (r.scadenza_testo || '—');
  const meta = [
    r.colli != null ? `${r.colli} ${r.colli === 1 ? 'collo' : 'colli'}` : null,
    r.peso_kg != null ? `${Number(r.peso_kg).toLocaleString('it-IT')} kg` : null,
    r.fornitore,
    r.inserito_da_nome,
  ].filter(Boolean).map(esc).join(' · ');
  return `
    <li class="riga" data-a="riga" data-id="${esc(r.id)}">
      ${conData ? `<div class="riga-data">Arrivato ${esc(lunga(r.data_arrivo, true))}</div>` : ''}
      <div class="riga-titolo">${esc(r.prodotto || 'Prodotto senza nome')}</div>
      <div class="riga-dati">
        <span>Lotto <b>${esc(r.lotto || '—')}</b>${r.lotto_alternativo ? ` <small>(anche ${esc(r.lotto_alternativo)})</small>` : ''}</span>
        <span class="scad ${stato || ''}">Scad. <b>${esc(scad)}</b>${stato === 'scaduto' ? ' · scaduto!' : stato === 'vicina' ? ' · a breve' : ''}</span>
      </div>
      ${meta ? `<div class="riga-meta">${meta}</div>` : ''}
    </li>`;
}

async function disegnaCalendario() {
  const box = $('#calendario');
  if (!box) return;
  if (!S.calendario) { box.innerHTML = ''; return; }
  const g = grigliaMese(S.meseCal);
  const meseCorrente = dataDaIso(S.meseCal).getMonth();
  const disegnaGriglia = () => {
    box.innerHTML = `
      <div class="calendario">
        <div class="cal-testa">
          <button type="button" class="btn-tondo" data-a="mese-prec" aria-label="Mese prima">‹</button>
          <b>${esc(nomeMese(S.meseCal))}</b>
          <button type="button" class="btn-tondo" data-a="mese-succ" aria-label="Mese dopo">›</button>
        </div>
        <div class="cal-griglia">
          ${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((x) => `<span class="cal-nome">${x}</span>`).join('')}
          ${g.giorni.map((iso) => {
            const n = S.conteggi[iso] || 0;
            const classi = ['cal-g',
              dataDaIso(iso).getMonth() !== meseCorrente ? 'fuori' : '',
              iso === oggi() ? 'oggi' : '', iso === S.giorno ? 'scelto' : '', n ? 'con' : ''].join(' ');
            return `<button type="button" class="${classi}" data-a="scegli-giorno" data-giorno="${iso}">${Number(iso.slice(8))}${n ? `<i>${n}</i>` : ''}</button>`;
          }).join('')}
        </div>
      </div>`;
  };
  disegnaGriglia();
  try {
    S.conteggi = { ...S.conteggi, ...(await S.store.giorniConArrivi(g.giorni[0], g.giorni[g.giorni.length - 1])) };
    disegnaGriglia();
  } catch (e) { console.warn(e); }
}

// ---------------------------------------------------------------------------
// Scansione e coda

async function scansiona() {
  const giorno = oggi();
  const n = await apriFotocamera(async (blob) => {
    await coda.aggiungi({
      id: coda.nuovoId(), creato: Date.now(), dataArrivo: giorno, foto: blob,
      stato: 'in_attesa', tentativi: 0, prossimo: 0, codici: null, gs1: null, dati: null, errore: null,
    });
    lettura.pianifica(0);
  });
  if (n > 0) location.hash = '#/verifica';
}

function miniatura(voce) {
  if (!S.miniature.has(voce.id)) S.miniature.set(voce.id, URL.createObjectURL(voce.foto));
  return S.miniature.get(voce.id);
}

// Aggiorna contatore e, se si è nella vista "Verifica", solo le schede cambiate.
async function aggiornaCoda(ridisegna = true) {
  S.voci = await coda.tutte();
  for (const [id, url] of S.miniature) {
    if (!S.voci.some((v) => v.id === id)) { URL.revokeObjectURL(url); S.miniature.delete(id); }
  }
  const badge = $('.barra .badge');
  if (badge) {
    const n = S.voci.length;
    badge.hidden = n === 0;
    badge.textContent = n;
  }
  if (ridisegna && rotta().vista === 'verifica' && $('#schede')) await aggiornaSchede();
}

function vistaVerifica(vista) {
  vista.innerHTML = `
    <h2>Da verificare</h2>
    <p class="nota" id="nota-verifica"></p>
    <button type="button" class="btn primario grande" data-a="conferma-sicure" id="conferma-sicure" hidden></button>
    <div id="schede"></div>`;
  aggiornaSchede();
}

async function righeDelGiorno(giorno) {
  if (!S.cacheGiorni.has(giorno)) {
    try { S.cacheGiorni.set(giorno, await S.store.arriviDelGiorno(giorno)); } catch { S.cacheGiorni.set(giorno, []); }
  }
  return S.cacheGiorni.get(giorno);
}

const norm = (s) => (s || '').toString().toUpperCase().replace(/[^A-Z0-9]/g, '');

async function duplicato(voce) {
  const lotto = norm(voce.dati?.lotto);
  if (lotto.length < 3) return null;
  const salvata = (await righeDelGiorno(voce.dataArrivo)).find((r) => norm(r.lotto) === lotto);
  if (salvata) return `Già registrato oggi: ${salvata.prodotto}, lotto ${salvata.lotto}`;
  const altra = S.voci.find((v) => v.id !== voce.id && v.dati && norm(v.dati.lotto) === lotto && v.creato < voce.creato);
  if (altra) return 'Stesso lotto di un’altra foto in questa lista: forse è un doppione';
  return null;
}

function firma(v) {
  return `${v.stato}|${v.errore || ''}|${v.stato === 'in_attesa' ? v.tentativi : ''}`;
}

let schedeInCorso = false;
let schedeDaRifare = false;
async function aggiornaSchede() {
  if (schedeInCorso) { schedeDaRifare = true; return; }
  schedeInCorso = true;
  try {
    do {
      schedeDaRifare = false;
      await aggiornaSchedeOra();
    } while (schedeDaRifare);
  } finally {
    schedeInCorso = false;
  }
}

async function aggiornaSchedeOra() {
  const box = $('#schede');
  if (!box) return;
  const voci = S.voci;
  const nota = $('#nota-verifica');
  const inLettura = voci.filter((v) => v.stato === 'in_attesa' || v.stato === 'in_lettura').length;
  nota.textContent = voci.length
    ? `${voci.length} foto${inLettura ? ` · ${inLettura} in lettura` : ''}. Controlla i dati e premi Conferma.`
    : '';
  // Rimuove le schede delle foto non più in coda
  box.querySelectorAll('.scheda').forEach((el) => { if (!voci.some((v) => v.id === el.dataset.id)) el.remove(); });
  for (const v of voci) {
    let el = box.querySelector(`.scheda[data-id="${v.id}"]`);
    if (el && el.dataset.firma === firma(v)) continue;
    const nuovo = document.createElement('div');
    nuovo.innerHTML = await htmlScheda(v);
    const scheda = nuovo.firstElementChild;
    scheda.dataset.firma = firma(v);
    if (el) el.replaceWith(scheda); else box.appendChild(scheda);
    collegaScheda(scheda, v);
  }
  if (!voci.length) {
    box.innerHTML = '<p class="vuoto">Nessuna foto da verificare.<br>Premi 📷 per scansionare le etichette.</p>';
  } else {
    box.querySelector('.vuoto')?.remove();
  }
  const sicure = await vociSicure();
  const btn = $('#conferma-sicure');
  btn.hidden = sicure.length < 2;
  btn.textContent = `Conferma le ${sicure.length} letture sicure`;
}

async function vociSicure() {
  const sicure = [];
  for (const v of S.voci) {
    const d = v.dati;
    if (v.stato === 'letta' && d && d.affidabilita === 'alta' && !d.problemi?.length && d.prodotto && d.lotto && d.scadenza && !(await duplicato(v))) sicure.push(v);
  }
  return sicure;
}

async function htmlScheda(v) {
  const img = `<img class="miniatura" src="${miniatura(v)}" alt="Foto etichetta" data-a="foto-coda" data-id="${v.id}">`;
  if (v.stato === 'in_attesa' || v.stato === 'in_lettura') {
    const testo = v.stato === 'in_lettura' ? 'Sto leggendo l’etichetta…'
      : navigator.onLine === false ? 'In attesa di rete…'
        : v.errore ? `Riprovo tra poco (${esc(v.errore)})` : 'In coda…';
    return `<div class="scheda in-lettura" data-id="${v.id}">${img}<div class="attesa"><span class="rotella"></span>${testo}</div></div>`;
  }
  if (v.stato === 'errore') {
    return `<div class="scheda errore" data-id="${v.id}">${img}
      <div class="attesa"><b>Lettura non riuscita</b><br>${esc(v.errore)}</div>
      <div class="riga-pulsanti"><button type="button" class="btn" data-a="scarta" data-id="${v.id}">Scarta</button>
      <button type="button" class="btn primario" data-a="riprova" data-id="${v.id}">Riprova</button></div></div>`;
  }
  const d = v.dati || {};
  const dup = await duplicato(v);
  const problemi = (d.problemi || []).map((p) => `<li>⚠️ ${esc(TESTI_PROBLEMI[p] || p)}</li>`);
  if (dup) problemi.push(`<li>🔁 ${esc(dup)}</li>`);
  const stato = statoScadenza(d.scadenza, v.dataArrivo);
  if (stato === 'scaduto') problemi.push('<li>⛔ Prodotto già scaduto al momento dell’arrivo</li>');
  if (stato === 'vicina') problemi.push('<li>⏰ Scade entro 3 giorni dall’arrivo</li>');
  const salvataggio = v.stato === 'da_salvare';
  return `
    <form class="scheda modulo ${salvataggio ? 'in-salvataggio' : ''}" data-id="${v.id}" data-f="scheda">
      <div class="scheda-alto">
        ${img}
        <div class="etichette">
          <span class="tag letto-${esc(d.letto_da)}">${esc(ETICHETTE_LETTO_DA[d.letto_da] || '')}</span>
          <span class="tag aff-${esc(d.affidabilita)}">${esc(AFFIDABILITA[d.affidabilita] || '')}</span>
          ${v.dataArrivo !== oggi() ? `<span class="tag">Arrivo ${esc(breve(v.dataArrivo))}</span>` : ''}
        </div>
      </div>
      ${problemi.length ? `<ul class="problemi">${problemi.join('')}</ul>` : ''}
      ${campiModulo(d, { dataArrivo: v.dataArrivo })}
      ${salvataggio ? `<p class="nota">Salvataggio in attesa di rete…${v.errore ? ` (${esc(v.errore)})` : ''}</p>` : ''}
      <div class="riga-pulsanti">
        <button type="button" class="btn" data-a="scarta" data-id="${v.id}">Scarta</button>
        <button type="submit" class="btn primario" ${salvataggio ? 'disabled' : ''}>Conferma</button>
      </div>
    </form>`;
}

// Campi comuni a scheda di verifica e finestra di modifica.
function campiModulo(d, { dataArrivo }) {
  const val = (x) => esc(x ?? '');
  return `
    <label>Prodotto<input name="prodotto" value="${val(d.prodotto)}" required></label>
    <div class="due">
      <label>Lotto<input name="lotto" value="${val(d.lotto)}" autocapitalize="characters"></label>
      <label>Scadenza<input type="date" name="scadenza" value="${val(d.scadenza)}">
        ${d.scadenza_testo ? `<small>stampata: ${val(d.scadenza_testo)}</small>` : ''}</label>
    </div>
    ${d.lotto_alternativo ? `<label>Altro lotto sull’etichetta<input name="lotto_alternativo" value="${val(d.lotto_alternativo)}"></label>` : ''}
    <div class="due">
      <label>Colli
        <div class="passo">
          <button type="button" data-a="meno" aria-label="Meno">−</button>
          <input name="colli" type="number" min="0" inputmode="numeric" value="${val(d.colli)}">
          <button type="button" data-a="piu" aria-label="Più">+</button>
        </div>
      </label>
      <label>Peso (kg)<input name="peso_kg" inputmode="decimal" value="${d.peso_kg != null ? val(String(d.peso_kg).replace('.', ',')) : ''}"></label>
    </div>
    <details ${d.note ? 'open' : ''}>
      <summary>Altri dati</summary>
      <label>Fornitore<input name="fornitore" value="${val(d.fornitore)}"></label>
      <label>Note<textarea name="note" rows="2">${val(d.note)}</textarea></label>
      <label>Data di arrivo<input type="date" name="data_arrivo" value="${val(dataArrivo)}" required></label>
    </details>`;
}

function leggiCampi(form) {
  const f = new FormData(form);
  const testo = (k) => { const x = (f.get(k) ?? '').toString().trim(); return x || null; };
  const numero = (k) => { const x = testo(k); if (x == null) return null; const n = Number(x.replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const campi = {
    prodotto: testo('prodotto') || '',
    lotto: testo('lotto'),
    scadenza: isoValida(testo('scadenza')) ? testo('scadenza') : null,
    colli: numero('colli') != null ? Math.max(0, Math.round(numero('colli'))) : null,
    peso_kg: numero('peso_kg'),
    fornitore: testo('fornitore'),
    note: testo('note'),
    data_arrivo: isoValida(testo('data_arrivo')) ? testo('data_arrivo') : null,
  };
  if (form.querySelector('[name=lotto_alternativo]')) campi.lotto_alternativo = testo('lotto_alternativo');
  return campi;
}

function passo(btn, delta) {
  const input = btn.parentElement.querySelector('input');
  const attuale = Number(input.value) || 0;
  input.value = Math.max(0, attuale + delta);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function collegaScheda(scheda, voce) {
  if (scheda.dataset.f !== 'scheda') return;
  let timer = null;
  // Ogni modifica viene salvata subito nella coda: non si perde se l'app si chiude.
  scheda.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const v = await coda.prendi(voce.id);
      if (!v || v.stato !== 'letta') return;
      const { data_arrivo: dataArrivo, ...campi } = leggiCampi(scheda);
      await coda.aggiorna(v.id, { dati: { ...v.dati, ...campi }, dataArrivo: dataArrivo || v.dataArrivo });
    }, 400);
  });
  // "Invio" sulla tastiera passa al campo successivo invece di confermare per sbaglio.
  scheda.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
    ev.preventDefault();
    const campi = [...scheda.querySelectorAll('input:not([type=hidden])')];
    const prossimo = campi[campi.indexOf(ev.target) + 1];
    if (prossimo) prossimo.focus(); else ev.target.blur();
  });
  scheda.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearTimeout(timer);
    const v = await coda.prendi(voce.id);
    if (!v) return;
    const { data_arrivo: dataArrivo, ...campi } = leggiCampi(scheda);
    if (!campi.prodotto) { avviso('Scrivi il nome del prodotto', 'errore'); return; }
    await conferma({ ...v, dati: { ...v.dati, ...campi }, dataArrivo: dataArrivo || v.dataArrivo });
  });
}

async function conferma(v, silenzioso = false) {
  await coda.aggiorna(v.id, { stato: 'da_salvare', dati: v.dati, dataArrivo: v.dataArrivo, prossimo: 0, errore: null });
  try {
    await lettura.salva(v);
    S.cacheGiorni.delete(v.dataArrivo);
    if (!silenzioso) avviso(`Salvato: ${v.dati.prodotto}`, 'ok');
    return true;
  } catch (e) {
    console.error(e);
    await coda.aggiorna(v.id, { errore: e.message });
    if (!silenzioso) avviso('Non riesco a salvare ora: riprovo appena c’è rete', 'errore');
    return false;
  }
}

async function confermaSicure() {
  const sicure = await vociSicure();
  if (!sicure.length) return;
  if (!(await chiedi(`Confermare ${sicure.length} righe lette con sicurezza, senza controllarle una per una?`, { si: 'Conferma' }))) return;
  let ok = 0;
  for (const v of sicure) if (await conferma(v, true)) ok++;
  avviso(ok === sicure.length ? `Salvate ${ok} righe` : `Salvate ${ok} righe su ${sicure.length}: le altre appena c’è rete`, ok === sicure.length ? 'ok' : 'errore');
}

async function scarta(id) {
  if (!(await chiedi('Scartare questa foto? I dati letti andranno persi.', { si: 'Scarta', pericolo: true }))) return;
  await coda.elimina(id);
}

async function fotoCoda(id) {
  const v = S.voci.find((x) => x.id === id);
  if (v) mostraFoto(miniatura(v));
}

// ---------------------------------------------------------------------------
// Modifica di una riga salvata, o nuova riga a mano

async function apriModifica(riga) {
  const nuova = !riga;
  const d = riga || { data_arrivo: S.giorno, letto_da: 'manuale' };
  const urlFoto = riga?.foto_path ? await S.store.urlFoto(riga.foto_path) : null;
  const { el, chiudi } = finestra(`
    <form class="modulo" data-f="modifica">
      <h3>${nuova ? 'Nuovo arrivo' : 'Modifica arrivo'}</h3>
      ${urlFoto ? `<img class="miniatura grande" src="${esc(urlFoto)}" alt="Foto etichetta" data-foto>` : ''}
      ${campiModulo(d, { dataArrivo: d.data_arrivo })}
      ${nuova ? '' : `<p class="nota">Inserito da ${esc(d.inserito_da_nome || '—')} · ${esc(ETICHETTE_LETTO_DA[d.letto_da] || '')}</p>`}
      <div class="riga-pulsanti">
        ${nuova ? '' : '<button type="button" class="btn pericolo" data-elimina>Elimina</button>'}
        <button type="button" class="btn" data-chiudi>Annulla</button>
        <button type="submit" class="btn primario">Salva</button>
      </div>
    </form>`);
  el.querySelector('[data-foto]')?.addEventListener('click', () => mostraFoto(urlFoto));
  el.querySelector('[data-elimina]')?.addEventListener('click', async () => {
    if (!(await chiedi(`Eliminare «${d.prodotto}» dal registro?`, { si: 'Elimina', pericolo: true }))) return;
    await S.store.eliminaArrivo(riga);
    chiudi();
    avviso('Riga eliminata');
    S.cacheGiorni.delete(d.data_arrivo);
    disegna();
  });
  el.querySelector('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const campi = leggiCampi(ev.target);
    if (!campi.prodotto) { avviso('Scrivi il nome del prodotto', 'errore'); return; }
    campi.data_arrivo = campi.data_arrivo || d.data_arrivo;
    try {
      if (nuova) {
        await S.store.salvaArrivo({
          id: coda.nuovoId(), ...campi, letto_da: 'manuale',
          inserito_da_nome: S.utente.nome || S.utente.email,
        }, null);
      } else {
        await S.store.aggiornaArrivo(riga.id, campi);
      }
      chiudi();
      avviso('Salvato', 'ok');
      S.cacheGiorni.delete(campi.data_arrivo);
      S.cacheGiorni.delete(d.data_arrivo);
      if (rotta().vista === 'cerca') vistaCerca($('#vista'), true); else disegna();
    } catch (e) {
      console.error(e);
      avviso(`Non salvato: ${e.message || 'controlla la connessione'}`, 'errore');
    }
  });
}

// ---------------------------------------------------------------------------
// Ricerca

function vistaCerca(vista, ripeti = false) {
  if (!ripeti || !$('[data-f=cerca]')) {
    vista.innerHTML = `
      <h2>Cerca</h2>
      <p class="nota">Trova quando è arrivato un prodotto: scrivi parte del nome, del lotto o del fornitore.</p>
      <form class="cerca" data-f="cerca">
        <input type="search" name="q" placeholder="Es. sedanini oppure L6261" value="${esc(S.testoRicerca || '')}" enterkeyhint="search">
        <button class="btn primario" type="submit">Cerca</button>
      </form>
      <ul class="lista" id="risultati"></ul>`;
    $('[data-f=cerca]').addEventListener('submit', (ev) => {
      ev.preventDefault();
      S.testoRicerca = new FormData(ev.target).get('q').trim();
      eseguiRicerca();
    });
  }
  if (S.testoRicerca) eseguiRicerca();
}

async function eseguiRicerca() {
  const box = $('#risultati');
  if (S.testoRicerca.length < 2) { box.innerHTML = '<li class="vuoto">Scrivi almeno 2 caratteri.</li>'; return; }
  box.innerHTML = '<li class="vuoto">Cerco…</li>';
  try {
    S.risultati = await S.store.cerca(S.testoRicerca);
    box.innerHTML = S.risultati.length
      ? S.risultati.map((r) => htmlRiga(r, true)).join('')
      : '<li class="vuoto">Nessun risultato.</li>';
  } catch (e) {
    console.error(e);
    box.innerHTML = '<li class="vuoto">Ricerca non riuscita: controlla la connessione.</li>';
  }
}

// ---------------------------------------------------------------------------
// Esportazione

function menuEsporta(righe, titolo, nomeFile) {
  if (!righe.length) { avviso('Non ci sono righe da esportare'); return; }
  const { el, chiudi } = finestra(`
    <h3>Esporta ${righe.length} righe</h3>
    <div class="colonna-pulsanti">
      <button type="button" class="btn primario grande" data-x="excel">Excel (.xlsx)</button>
      <button type="button" class="btn grande" data-x="pdf">PDF</button>
      <button type="button" class="btn" data-chiudi>Annulla</button>
    </div>`);
  el.addEventListener('click', async (ev) => {
    const x = ev.target.closest('[data-x]')?.dataset.x;
    if (!x) return;
    chiudi();
    try {
      if (x === 'excel') await esportaExcel(righe, titolo, nomeFile);
      else await esportaPDF(righe, titolo, nomeFile);
    } catch (e) {
      console.error(e);
      avviso('Esportazione non riuscita', 'errore');
    }
  });
}

// ---------------------------------------------------------------------------
// Altro: nome, esportazione di un periodo, installazione, uscita

function vistaAltro(vista) {
  const primoMese = `${oggi().slice(0, 8)}01`;
  vista.innerHTML = `
    <h2>Altro</h2>
    <section class="pannello">
      <h3>Esporta un periodo</h3>
      <form class="modulo" data-f="periodo">
        <div class="due">
          <label>Dal<input type="date" name="dal" value="${primoMese}" required></label>
          <label>Al<input type="date" name="al" value="${oggi()}" required></label>
        </div>
        <button class="btn primario" type="submit">Esporta</button>
      </form>
    </section>
    <section class="pannello">
      <h3>Il tuo nome</h3>
      <form class="modulo" data-f="nome-altro">
        <label>Compare accanto alle righe che registri<input name="nome" value="${esc(S.utente.nome)}" required></label>
        <button class="btn" type="submit">Salva nome</button>
      </form>
    </section>
    ${S.store.demo ? '' : `<section class="pannello">
      <h3>Cambia password</h3>
      <form class="modulo" data-f="password">
        <label>Nuova password (almeno 8 caratteri)<input type="password" name="password" minlength="8" autocomplete="new-password" required></label>
        <button class="btn" type="submit">Cambia password</button>
      </form>
    </section>`}
    <section class="pannello">
      <h3>Installa sul telefono</h3>
      <p><b>Android (Chrome):</b> menu ⋮ → <i>Installa app</i> o <i>Aggiungi a schermata Home</i>.</p>
      <p><b>iPhone (Safari):</b> pulsante Condividi → <i>Aggiungi alla schermata Home</i>.</p>
    </section>
    <section class="pannello">
      <p class="nota">Accesso come ${esc(S.utente.email)}${S.store.demo ? ' (modalità prova)' : ''} · versione ${esc(VERSIONE.startsWith('__') ? 'sviluppo' : VERSIONE)}</p>
      <button type="button" class="btn" data-a="esci">Esci</button>
    </section>`;
  $('[data-f=periodo]').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const dal = f.get('dal');
    const al = f.get('al');
    if (dal > al) { avviso('La data iniziale è dopo quella finale', 'errore'); return; }
    try {
      const righe = await S.store.arriviPeriodo(dal, al);
      menuEsporta(righe, `Arrivi dal ${breve(dal)} al ${breve(al)}`, `arrivi-${dal}_${al}`);
    } catch (e) {
      console.error(e);
      avviso('Non riesco a leggere i dati: controlla la connessione', 'errore');
    }
  });
  $('[data-f=password]')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nuova = new FormData(ev.target).get('password');
    try {
      await S.store.cambiaPassword(nuova);
      ev.target.reset();
      avviso('Password cambiata', 'ok');
    } catch (e) {
      avviso(e.message || 'Password non cambiata', 'errore');
    }
  });
  $('[data-f=nome-altro]').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nome = new FormData(ev.target).get('nome').trim();
    if (!nome) return;
    await S.store.salvaNome(nome);
    S.utente = { ...S.utente, nome };
    lettura.impostaUtente(S.utente);
    avviso('Nome salvato', 'ok');
  });
}

avvia().catch((e) => {
  console.error(e);
  app.innerHTML = `<main class="accesso"><h1>Errore all’avvio</h1><p>${esc(e.message)}</p></main>`;
});
