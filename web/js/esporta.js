// Esportazione in Excel e PDF. Le librerie si caricano solo quando servono.
import { breve, oggi } from './date.js';

const caricati = {};
function caricaScript(src) {
  if (!caricati[src]) {
    caricati[src] = new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => ko(new Error(`Impossibile caricare ${src}`));
      document.head.appendChild(s);
    });
  }
  return caricati[src];
}

export const ETICHETTE_LETTO_DA = {
  gs1_telefono: 'Codice GS1 (letto dal telefono)',
  gs1: 'Codice GS1 (letto dalla foto)',
  codice_semplice: 'Codice + testo',
  testo: 'Solo testo',
  manuale: 'Inserito a mano',
};

const COLONNE = ['Data arrivo', 'Prodotto', 'Lotto', 'Scadenza', 'Colli', 'Peso (kg)', 'Fornitore', 'Note', 'Inserito da', 'Letto da'];

function righeTabella(righe, perExcel) {
  return righe.map((r) => {
    const data = (iso) => (iso ? (perExcel ? new Date(`${iso}T12:00:00`) : breve(iso)) : '');
    const lotto = r.lotto_alternativo ? `${r.lotto || ''} (anche: ${r.lotto_alternativo})` : (r.lotto || '');
    const scadenza = r.scadenza ? data(r.scadenza) : (r.scadenza_testo || '');
    return [
      data(r.data_arrivo), r.prodotto || '', lotto, scadenza,
      r.colli ?? '', r.peso_kg != null ? Number(r.peso_kg) : '',
      r.fornitore || '', r.note || '', r.inserito_da_nome || '', ETICHETTE_LETTO_DA[r.letto_da] || '',
    ];
  });
}

// Condivide il file (WhatsApp, email...) se il telefono lo permette, altrimenti lo scarica.
async function consegna(blob, nome) {
  const file = new File([blob], nome, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: nome });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function esportaExcel(righe, titolo, nomeFile) {
  await caricaScript('vendor/xlsx.mini.min.js');
  const XLSX = window.XLSX;
  const dati = [[titolo], [], COLONNE, ...righeTabella(righe, true)];
  const foglio = XLSX.utils.aoa_to_sheet(dati, { cellDates: true, dateNF: 'dd/mm/yyyy' });
  foglio['!cols'] = [12, 34, 22, 12, 7, 10, 18, 36, 16, 26].map((wch) => ({ wch }));
  // Formato data italiano anche nelle celle già convertite.
  for (const indirizzo of Object.keys(foglio)) {
    if (indirizzo[0] !== '!' && foglio[indirizzo].t === 'd') foglio[indirizzo].z = 'dd/mm/yyyy';
  }
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, foglio, 'Arrivi');
  const buffer = XLSX.write(libro, { bookType: 'xlsx', type: 'array', cellDates: true });
  await consegna(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${nomeFile}.xlsx`);
}

export async function esportaPDF(righe, titolo, nomeFile) {
  await caricaScript('vendor/jspdf.umd.min.js');
  await caricaScript('vendor/jspdf.plugin.autotable.min.js');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFontSize(14);
  doc.text(titolo, 14, 15);
  doc.setFontSize(9);
  doc.text(`${righe.length} ${righe.length === 1 ? 'riga' : 'righe'} · creato il ${breve(oggi())}`, 14, 21);
  doc.autoTable({
    head: [COLONNE.slice(0, 9)],
    body: righeTabella(righe, false).map((r) => r.slice(0, 9)),
    startY: 25,
    styles: { fontSize: 8, cellPadding: 1.5 },
    headStyles: { fillColor: [31, 111, 92] },
    columnStyles: { 1: { cellWidth: 60 }, 7: { cellWidth: 55 } },
  });
  await consegna(doc.output('blob'), `${nomeFile}.pdf`);
}
