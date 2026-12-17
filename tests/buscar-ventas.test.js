import test from 'node:test';
import assert from 'node:assert/strict';
import { coincideOperacion } from '../src/shared/buscar-ventas.js';

const venta = (renglones, extra = {}) => ({ num: '#V-120', cliente: 'Juan Pérez', renglones: [].concat(renglones), ...extra });

test('encuentra el modelo en cualquier orden, sin importar cómo se escribió', () => {
  const v = venta('iPhone 14 Pro 128 GB Black');
  for (const q of ['14 pro', '14 PRO', 'pro 14', '14pro', 'iphone 14 pro 128gb', 'juan 14 pro', 'perez', '']) assert.equal(coincideOperacion(v, q), true, q);
  assert.equal(coincideOperacion(venta('iPhone 14ProMax'), '14 pro max'), true);
});

test('no trae otros modelos', () => {
  for (const r of ['iPhone 13 Pro', 'iPhone 14', 'iPhone 14 Plus', 'Vidrio protector iPhone 14', 'iPhone 13 Pro 140']) assert.equal(coincideOperacion(venta(r), '14 pro'), false, r);
});

test('compara renglón por renglón', () => {
  assert.equal(coincideOperacion(venta(['iPhone 14', 'Funda iPhone 13 Pro']), '14 pro'), false);
  assert.equal(coincideOperacion(venta(['Funda', 'iPhone 14 Pro']), '14 pro'), true);
});

test('el ticket se busca entero y no se mezcla con el modelo', () => {
  const v = venta('iPhone 13 Pro', { num: '#V-14' });
  for (const q of ['14', 'V-14', '#v-14']) assert.equal(coincideOperacion(v, q), true, q);
  assert.equal(coincideOperacion(v, '14 pro'), false);
  assert.equal(coincideOperacion(v, '1'), false);
});
