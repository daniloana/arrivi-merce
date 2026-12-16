// Test del lettore GS1 con i codici veri letti dalle foto di prova.
// Esegui con:  node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leggiGS1, gtinValido, dataGS1 } from '../web/js/gs1.js';

test('bastoncini Schär: etichetta bancale con (02), lotto, TMC e peso', () => {
  const d = leggiGS1('(02)08008698006795(10)023223233(15)280222(3102)004000(91)M');
  assert.equal(d.gtin, '08008698006795');
  assert.equal(d.lotto, '023223233');
  assert.equal(d.scadenza, '2028-02-22');
  assert.equal(d.tipoScadenza, 'tmc');
  assert.equal(d.pesoKg, 40);
});

test('broccoli: scadenza con AI (17)', () => {
  const d = leggiGS1('(01)08005000301029(17)281106(10)26310');
  assert.equal(d.scadenza, '2028-11-06');
  assert.equal(d.tipoScadenza, 'scadenza');
  assert.equal(d.lotto, '26310');
});

test('lotto con barre e peso a 3 decimali', () => {
  assert.equal(leggiGS1('(01)05903738107254(15)280307(10)26/257/257').lotto, '26/257/257');
  assert.equal(leggiGS1('(01)98004673800269(3103)005330(15)270709(10)006285').pesoKg, 5.33);
});

test('ricottina: codice grezzo senza parentesi', () => {
  const d = leggiGS1('01080004309197211526112510L26C295');
  assert.equal(d.gtin, '08000430919721');
  assert.equal(d.scadenza, '2026-11-25');
  assert.equal(d.lotto, 'L26C295');
});

test('codici che non sono GS1 vengono scartati', () => {
  assert.equal(leggiGS1('0101000053309072700628500011000'), null); // GTIN non valido
  assert.equal(leggiGS1('8033772287098'), null); // EAN-13 semplice
  assert.equal(leggiGS1('http://www.atlas-maritime.com'), null);
  assert.equal(leggiGS1('(00)080210660007173328'), null); // solo SSCC del bancale
  assert.equal(leggiGS1(''), null);
});

test('separatore GS tra campi variabili', () => {
  const d = leggiGS1('0108000430919721' + '10ABC12' + '\u001d' + '15261125');
  assert.equal(d.lotto, 'ABC12');
  assert.equal(d.scadenza, '2026-11-25');
});

test('cifra di controllo GTIN e date GS1', () => {
  assert.ok(gtinValido('8033772287098'));
  assert.ok(!gtinValido('8033772287099'));
  assert.equal(dataGS1('280200'), '2028-02-29'); // giorno 00 = fine mese, anno bisestile
  assert.equal(dataGS1('261332'), null);
});
