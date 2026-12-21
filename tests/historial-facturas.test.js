import test from 'node:test';
import assert from 'node:assert/strict';
import { filtrarComprobantes, totalesDeComprobantes } from '../src/shared/historial-facturas.js';

const c = (letra, cbteFch, impNeto, impIVA, extra = {}) => ({ estado: 'emitida', entorno: 'prod', letra, cbteFch, impNeto, impIVA, impTotal: Math.round((impNeto + impIVA) * 100) / 100, ...extra });

test('los totales separan A y B, restan las notas de crédito y no arrastran decimales', () => {
  const t = totalesDeComprobantes([
    c('A', '20261201', 100.1, 21.02), c('A', '20261202', 200.2, 42.04),
    c('B', '20261203', 1000, 210), c('B', '20261204', 1000, 210, { esNotaCredito: true }),
  ]);
  assert.deepEqual(t.A, { facturas: 2, notas: 0, neto: 300.3, iva: 63.06, total: 363.36 });
  assert.deepEqual(t.B, { facturas: 1, notas: 1, neto: 0, iva: 0, total: 0 });
  assert.equal(t.total, 363.36);
});

test('lo rechazado y las pruebas de homologación no suman', () => {
  const t = totalesDeComprobantes([c('A', '20261201', 100, 21, { estado: 'rechazada' }), c('B', '20261201', 100, 21, { entorno: 'homo' })]);
  assert.equal(t.total, 0);
  assert.equal(t.pruebas, 1);
});

test('filtra por mes, por año y por letra, con lo más nuevo arriba', () => {
  const todos = [c('A', '20251231', 1, 0), c('B', '20261101', 2, 0), c('A', '20261201', 3, 0), c('B', '20261215', 4, 0), c('B', '20261216', 5, 0, { estado: 'rechazada' })];
  const netos = f => filtrarComprobantes(todos, f).map(x => x.impNeto);
  assert.deepEqual(netos({}), [4, 3, 2, 1]);
  assert.deepEqual(netos({ periodo: '2026' }), [4, 3, 2]);
  assert.deepEqual(netos({ periodo: '2026-12' }), [4, 3]);
  assert.deepEqual(netos({ periodo: '2026-12', letra: 'B' }), [4]);
});
