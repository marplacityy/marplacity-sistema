import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELOS_APPLE, sugerirModelos } from '../src/shared/modelos-apple.js';
import { categoriaDe, separarColor, separarReloj, slugFoto } from '../src/shared/catalogo.js';

const todos = MODELOS_APPLE.flatMap(f => f.modelos);
const sugeridos = q => sugerirModelos(q).flatMap(g => g.opciones);

test('sin escribir nada se ven todos, y los iPhone van en orden del 11 al 18 Pro Max', () => {
  assert.deepEqual(sugeridos(''), todos);
  const iphones = MODELOS_APPLE[0].modelos;
  assert.equal(iphones[0], 'iPhone 11');
  const numeros = iphones.map(m => /^iPhone (\d+)/.exec(m)?.[1]).filter(Boolean).map(Number);
  assert.deepEqual(numeros, [...numeros].sort((a, b) => a - b));
  assert.ok(iphones.indexOf('iPhone 18 Pro Max') > iphones.indexOf('iPhone 17 Pro Max'));
});

test('con unas letras alcanza', () => {
  for (const q of ['18', 'iphone18', '18pro', 'IPHONE 18 PRO', 'pro 18']) assert.deepEqual(sugeridos(q), ['iPhone 18 Pro', 'iPhone 18 Pro Max'], q);
  assert.deepEqual(sugeridos('13promax'), ['iPhone 13 Pro Max']);
  assert.deepEqual(sugeridos('14'), ['iPhone 14', 'iPhone 14 Plus', 'iPhone 14 Pro', 'iPhone 14 Pro Max', ...todos.filter(m => m.endsWith(' 14"'))]);
  assert.deepEqual(sugeridos('macbook air m5'), ['MacBook Air M5 13"', 'MacBook Air M5 15"']);
  assert.deepEqual(sugeridos('watch s12'), ['Apple Watch Series 12 42mm', 'Apple Watch Series 12 46mm']);
  assert.deepEqual(sugeridos('airpods pro 3'), ['AirPods Pro 3']);
  assert.equal(sugeridos('reloj').length, sugeridos('apple watch').length);
  assert.deepEqual(sugeridos('samsung'), []);
});

test('la tienda entiende cada nombre: su categoría, sin color ni fotos mezcladas', () => {
  const categorias = { 'iPhone': 'iPhone nuevos', 'MacBook': 'MacBook nuevas', 'iPad': 'iPad nuevos', 'Apple Watch': 'Apple Watch nuevos', 'AirPods': 'AirPods', 'Mac de escritorio': 'MacBook nuevas' };
  for (const { familia, modelos } of MODELOS_APPLE) for (const m of modelos) {
    if (categorias[familia]) assert.equal(categoriaDe({ nombre: m }), categorias[familia], m);
    assert.equal(separarColor(m, '').nombre, m);
    if (familia === 'Apple Watch') assert.equal(`${separarReloj(m, '').nombre} ${separarReloj(m, '').tamano}`, m);
  }
  assert.equal(new Set(todos.map(slugFoto)).size, todos.length);
});
