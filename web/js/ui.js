// Piccoli aiuti per l'interfaccia.

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let timerToast = null;
export function avviso(testo, tipo = 'info') {
  const el = document.getElementById('toast');
  el.textContent = testo;
  el.className = `toast visibile ${tipo}`;
  clearTimeout(timerToast);
  timerToast = setTimeout(() => { el.className = 'toast'; }, tipo === 'errore' ? 5000 : 2500);
}

// Finestra sopra la pagina. contenuto: HTML; restituisce l'elemento e una funzione per chiuderla.
export function finestra(contenuto, { classe = '' } = {}) {
  const sfondo = document.createElement('div');
  sfondo.className = 'finestra-sfondo';
  sfondo.innerHTML = `<div class="finestra ${classe}" role="dialog" aria-modal="true">${contenuto}</div>`;
  document.body.appendChild(sfondo);
  document.body.classList.add('senza-scroll');
  const chiudi = () => {
    sfondo.remove();
    if (!document.querySelector('.finestra-sfondo, .camera')) document.body.classList.remove('senza-scroll');
  };
  sfondo.addEventListener('click', (e) => {
    if (e.target === sfondo || e.target.closest('[data-chiudi]')) chiudi();
  });
  return { el: sfondo.querySelector('.finestra'), chiudi };
}

export function chiedi(domanda, { si = 'Sì', no = 'Annulla', pericolo = false } = {}) {
  return new Promise((ok) => {
    const { el, chiudi } = finestra(`
      <p class="domanda">${esc(domanda)}</p>
      <div class="riga-pulsanti">
        <button type="button" class="btn" data-r="no">${esc(no)}</button>
        <button type="button" class="btn ${pericolo ? 'pericolo' : 'primario'}" data-r="si">${esc(si)}</button>
      </div>`);
    el.addEventListener('click', (e) => {
      const r = e.target.closest('[data-r]')?.dataset.r;
      if (!r) return;
      chiudi();
      ok(r === 'si');
    });
  });
}

export function mostraFoto(url) {
  if (!url) return;
  const { el } = finestra(`<img class="foto-grande" src="${esc(url)}" alt="Foto dell'etichetta"><button type="button" class="btn" data-chiudi>Chiudi</button>`, { classe: 'finestra-foto' });
  el.querySelector('img').addEventListener('click', () => el.querySelector('[data-chiudi]').click());
}
