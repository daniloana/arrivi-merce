// Test dell'unione tra risposta dell'IA e codice GS1 letto dal telefono.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unisciRisultati } from '../web/js/unione.js';
import { leggiGS1 } from '../web/js/gs1.js';

const ia = (x) => ({
  prodotto: 'Prodotto', fornitore: null, lotto: null, lotto_alternativo: null, scadenza: null, scadenza_testo: null,
  peso_kg: null, confezione: null, gtin: null, letto_da: 'testo', affidabilita: 'alta', problemi: [], note: null, ...x,
});

test('bastoncini Tiko: lotto stampato diverso da quello del codice', () => {
  const gs1 = leggiGS1('(01)05905009022174(15)280411(10)677020600');
  const d = unisciRisultati(ia({ lotto: 'L6284F84', scadenza: '2028-04-11' }), gs1);
  assert.equal(d.lotto, 'L6284F84');
  assert.equal(d.lotto_alternativo, '677020600');
  assert.ok(d.problemi.includes('lotto_diverso_dal_codice'));
  assert.equal(d.letto_da, 'gs1_telefono');
  assert.equal(d.affidabilita, 'media');
});

test('se l’IA ha già segnalato il lotto del codice non si duplica', () => {
  const gs1 = leggiGS1('(01)05905009022174(15)280411(10)677020600');
  const d = unisciRisultati(ia({ lotto: 'L6284F84', lotto_alternativo: '677020600', scadenza: '2028-04-11', problemi: ['lotto_diverso_dal_codice'] }), gs1);
  assert.deepEqual(d.problemi, ['lotto_diverso_dal_codice']);
});

test('lotto e scadenza mancanti vengono presi dal codice', () => {
  const gs1 = leggiGS1('(01)08005000301029(17)281106(10)26310');
  const d = unisciRisultati(ia({ problemi: ['lotto_mancante', 'scadenza_mancante'], affidabilita: 'media' }), gs1);
  assert.equal(d.lotto, '26310');
  assert.equal(d.scadenza, '2028-11-06');
  assert.deepEqual(d.problemi, []);
});

test('data stampata letta male: vince quella del codice', () => {
  const gs1 = leggiGS1('(02)08021066330407(15)290918(10)L6261MDQ(92)10');
  const d = unisciRisultati(ia({ lotto: 'L6261MDQ', scadenza: '2029-08-18', scadenza_testo: '18/08/2029' }), gs1);
  assert.equal(d.scadenza, '2029-09-18');
  assert.match(d.note, /diversa da quella del codice/);
  assert.equal(d.affidabilita, 'media');
});

test('senza codice: dati mancanti segnalati e data non valida scartata', () => {
  const d = unisciRisultati(ia({ prodotto: null, lotto: 'ABC', scadenza: '2027-02-30' }), null);
  assert.equal(d.scadenza, null);
  assert.ok(d.problemi.includes('nome_mancante'));
  assert.ok(d.problemi.includes('scadenza_mancante'));
  assert.equal(d.affidabilita, 'media');
});
