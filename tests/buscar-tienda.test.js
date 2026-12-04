import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizar, indiceDeBusqueda, palabrasBuscadas, coincideBusqueda } from '../src/shared/buscar-tienda.js';
import { rubroDe } from '../src/shared/catalogo.js';

// Productos como los que hay publicados, con los nombres tal cual los escribe cada lista.
const TIENDA = [
  { id: 's26u', nombre: 'Samsung S26 Ultra', gb: '256GB', color: 'Sky Blue', categoria: 'Celulares Samsung', condicion: 'nuevo' },
  { id: 's26', nombre: 'Samsung S26', gb: '128GB', color: 'Black', categoria: 'Celulares Samsung', condicion: 'nuevo' },
  { id: 'i18', nombre: 'iPhone 18 Pro Max', titulo: 'Apple iPhone 18 Pro Max 256GB Black', gb: '256GB', color: 'Black', categoria: 'iPhone nuevos', condicion: 'nuevo' },
  { id: 'i18b', nombre: 'iPhone 18 Pro Max', gb: '512GB', color: 'Burgundy', categoria: 'iPhone nuevos', condicion: 'nuevo' },
  { id: 'i16', nombre: 'iPhone 16', gb: '128GB', color: 'Pink', categoria: 'iPhone nuevos', condicion: 'nuevo' },
  { id: 'i13', nombre: 'iPhone 13 Pro Max', gb: '128GB', color: 'Graphite', categoria: 'iPhone usados', condicion: 'usado', keywords: 'iphone 13 pro max, iphone usado, 128gb, grafito, apple, mar del plata' },
  { id: 'ipad', nombre: 'iPad A16 11"', gb: '128GB', color: 'Silver', categoria: 'iPad nuevos', condicion: 'nuevo' },
  { id: 'mba', nombre: 'MacBook Air M5 13"', gb: '512GB', color: 'Midnight', categoria: 'MacBook nuevas', condicion: 'nuevo' },
  { id: 'hp', nombre: 'HP 16-BC1052WM AMD Ryzen 5 8540U 8GB RAM 16" 2K Windows 11', gb: '512GB', color: 'Silver', categoria: 'Notebooks', condicion: 'nuevo' },
  { id: 'acer', nombre: 'Acer A15-51M-987E Intel Core i9-13900H 16GB RAM 15.6" FHD Windows 11', gb: '512GB', color: 'Gray', categoria: 'Notebooks', condicion: 'nuevo' },
  { id: 'pods', nombre: 'Airpods Pro 3', categoria: 'AirPods', condicion: 'nuevo' },
  { id: 'jbl', nombre: 'JBL Party Box 720 Bivolt', categoria: 'Parlantes', condicion: 'nuevo' },
  { id: 'watch', nombre: 'Apple Watch Series 12', gb: '46mm', color: 'Black Sport Band', categoria: 'Apple Watch nuevos', condicion: 'nuevo' },
  { id: 'carga', nombre: '20W Power Adapter', categoria: 'Accesorios de carga', condicion: 'nuevo' },
  { id: 'cable', nombre: 'Genuine Apple‎ USB-C to C Cable', categoria: 'Accesorios de carga', condicion: 'nuevo' },
  { id: 'funda', nombre: 'Genuine Apple Clear Case with MagSafe for iPhone 16 - Open-Box', categoria: 'Accesorios iPhone', condicion: 'nuevo' },
  { id: 'pencil', nombre: 'Apple Pencil Pro', categoria: 'Accesorios iPad', condicion: 'nuevo' },
  { id: 'ps5', nombre: 'PS5 Slim Fisica Core', titulo: 'PlayStation PS5 Fisica con lectora 1TB', gb: '1TB', categoria: 'Consolas', condicion: 'nuevo' },
  { id: 'joy', nombre: 'Joystick PS5 Ed. Wolverine', categoria: 'Consolas', condicion: 'nuevo' },
  { id: 'xbox', nombre: 'Xbox Series S Digital', gb: '512GB', categoria: 'Consolas', condicion: 'nuevo' },
  { id: 'propia', nombre: 'Galaxy Tab S10', gb: '256GB', categoria: 'Tablets Samsung', condicion: 'nuevo' },   // una categoría creada a mano
];
const INDICES = TIENDA.map(p => [p.id, indiceDeBusqueda(p, { categoria: p.categoria, rubro: rubroDe(p.categoria) })]);
const buscar = consulta => { const palabras = palabrasBuscadas(consulta); return INDICES.filter(([, indice]) => coincideBusqueda(indice, palabras)).map(([id]) => id); };

test('las palabras se buscan una por una, en cualquier orden', () => {
  // Las tres volvían vacías cuando se buscaba la frase entera.
  assert.deepEqual(buscar('samsung ultra'), ['s26u']);
  assert.deepEqual(buscar('iphone 18 256'), ['i18']);
  assert.deepEqual(buscar('macbook air 13'), ['mba']);
  assert.deepEqual(buscar('notebook hp'), ['hp']);
  assert.deepEqual(buscar('ultra samsung'), ['s26u']);
  assert.deepEqual(buscar('pro max 512'), ['i18b']);
  assert.deepEqual(buscar('  SAMSUNG   s26 '), ['s26u', 's26']);
  assert.deepEqual(buscar(''), TIENDA.map(p => p.id), 'sin nada escrito no se filtra');
  assert.deepEqual(buscar('heladera'), []);
});

test('no importan los acentos, el plural ni cómo se separe la capacidad', () => {
  assert.equal(normalizar('  Batería  256 GB · Sky-Blue 15.6" '), 'bateria 256gb sky blue 15 6');
  assert.deepEqual(buscar('iphóne 16'), ['i16', 'funda']);
  assert.deepEqual(buscar('iphone 256 gb'), ['i18']);
  assert.deepEqual(buscar('notebooks'), ['mba', 'hp', 'acer']);
  assert.deepEqual(buscar('relojes'), ['watch']);
  assert.deepEqual(buscar('parlantes jbl'), ['jbl']);
  // Escrito sin el espacio.
  assert.deepEqual(buscar('iphone18'), ['i18', 'i18b']);
  assert.deepEqual(buscar('s26ultra'), ['s26u']);
  assert.deepEqual(buscar('promax'), ['i18', 'i18b', 'i13']);
  // A medio escribir ya encuentra.
  assert.deepEqual(buscar('sams'), ['s26u', 's26', 'propia']);
  assert.deepEqual(buscar('pods'), ['pods']);
});

test('un número tiene que ser ese número', () => {
  assert.deepEqual(buscar('iphone 16'), ['i16', 'funda'], 'no trae el iPhone 18 ni el 13');
  assert.deepEqual(buscar('16'), ['i16', 'hp', 'acer', 'funda'], 'iPhone 16, pantalla de 16" y 16GB de RAM; no el chip A16');
  assert.deepEqual(buscar('iphone 1'), [], 'el 1 no es el 13, el 16 ni el 128');
  assert.deepEqual(buscar('1tb'), ['ps5']);
  assert.deepEqual(buscar('15.6'), ['acer']);
});

test('se encuentra por cómo lo llama la gente', () => {
  assert.deepEqual(buscar('auriculares'), ['pods'], 'no los parlantes, aunque la sección sea "Parlantes y auriculares"');
  assert.deepEqual(buscar('reloj'), ['watch']);
  assert.deepEqual(buscar('cargador'), ['carga', 'cable']);
  assert.deepEqual(buscar('celular samsung'), ['s26u', 's26']);
  assert.deepEqual(buscar('celulares usados'), ['i13']);
  assert.deepEqual(buscar('compu'), ['mba', 'hp', 'acer']);
  assert.deepEqual(buscar('tablet'), ['ipad', 'propia'], 'la categoría creada a mano toma las palabras de su sección');
  assert.deepEqual(buscar('funda para iphone'), ['funda']);
  assert.deepEqual(buscar('lapiz'), ['pencil']);
  assert.deepEqual(buscar('play'), ['ps5', 'joy']);
  assert.deepEqual(buscar('consola'), ['ps5', 'joy', 'xbox']);
  assert.deepEqual(buscar('parlante'), ['jbl']);
  // Los colores, en castellano; y las etiquetas que le puso la IA.
  assert.deepEqual(buscar('iphone negro'), ['i18']);
  assert.deepEqual(buscar('samsung azul'), ['s26u']);
  assert.deepEqual(buscar('grafito'), ['i13']);
  assert.deepEqual(buscar('rosa'), ['i16']);
});
