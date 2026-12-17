/**
 * shared/modelos-apple: los equipos de Apple con su nombre bien escrito, para elegirlos de
 * una lista al cargar stock en lugar de tipearlos cada vez de una forma distinta.
 *
 * Cuando sale un modelo se agrega acá, en su familia y en orden (del más viejo al más
 * nuevo). Solo van equipos que ya salieron: el 17/12/2026 el iPhone 18 común, el 18e y el
 * iPad 12 todavía no existían. Sin capacidad ni color, que tienen su propio campo.
 *
 * Los nombres siguen los de Apple, escritos como los entiende la tienda: las pulgadas al
 * final (MacBook Air M5 13") y los relojes con el tamaño de la caja (separarReloj). Nada
 * entre paréntesis: slugFoto lo saca, y dos modelos distintos compartirían las fotos.
 */
import { normalizar } from './buscar-tienda.js';

const pulgadas = (modelo, ...medidas) => medidas.map(m => `${modelo} ${m}"`);
const mm = (modelo, ...medidas) => medidas.map(m => `${modelo} ${m}mm`);

// `tambien`: otras palabras con las que se busca esa familia.
export const MODELOS_APPLE = [
  { familia: 'iPhone', modelos: [
    'iPhone 11', 'iPhone 11 Pro', 'iPhone 11 Pro Max', 'iPhone SE 2020',
    'iPhone 12', 'iPhone 12 mini', 'iPhone 12 Pro', 'iPhone 12 Pro Max',
    'iPhone 13', 'iPhone 13 mini', 'iPhone 13 Pro', 'iPhone 13 Pro Max', 'iPhone SE 2022',
    'iPhone 14', 'iPhone 14 Plus', 'iPhone 14 Pro', 'iPhone 14 Pro Max',
    'iPhone 15', 'iPhone 15 Plus', 'iPhone 15 Pro', 'iPhone 15 Pro Max',
    'iPhone 16', 'iPhone 16e', 'iPhone 16 Plus', 'iPhone 16 Pro', 'iPhone 16 Pro Max',
    'iPhone 17', 'iPhone 17e', 'iPhone Air', 'iPhone 17 Pro', 'iPhone 17 Pro Max',
    'iPhone 18 Pro', 'iPhone 18 Pro Max', 'iPhone Duo',
  ] },
  { familia: 'MacBook', tambien: 'notebook laptop computadora', modelos: [
    ...pulgadas('MacBook Neo', 13),
    ...pulgadas('MacBook Air M1', 13), ...pulgadas('MacBook Air M2', 13, 15), ...pulgadas('MacBook Air M3', 13, 15),
    ...pulgadas('MacBook Air M4', 13, 15), ...pulgadas('MacBook Air M5', 13, 15),
    ...pulgadas('MacBook Pro M1', 13), ...pulgadas('MacBook Pro M1 Pro', 14, 16), ...pulgadas('MacBook Pro M1 Max', 14, 16),
    ...pulgadas('MacBook Pro M2', 13), ...pulgadas('MacBook Pro M2 Pro', 14, 16), ...pulgadas('MacBook Pro M2 Max', 14, 16),
    ...pulgadas('MacBook Pro M3', 14), ...pulgadas('MacBook Pro M3 Pro', 14, 16), ...pulgadas('MacBook Pro M3 Max', 14, 16),
    ...pulgadas('MacBook Pro M4', 14), ...pulgadas('MacBook Pro M4 Pro', 14, 16), ...pulgadas('MacBook Pro M4 Max', 14, 16),
    ...pulgadas('MacBook Pro M5', 14), ...pulgadas('MacBook Pro M5 Pro', 14, 16), ...pulgadas('MacBook Pro M5 Max', 14, 16),
    ...pulgadas('MacBook Pro M6', 14),
  ] },
  { familia: 'iPad', tambien: 'tablet', modelos: [
    'iPad 8', 'iPad 9', 'iPad 10', 'iPad A16',
    'iPad mini 5', 'iPad mini 6', 'iPad mini A17 Pro', 'iPad mini A20 Pro',
    'iPad Air 4', 'iPad Air M1', ...pulgadas('iPad Air M2', 11, 13), ...pulgadas('iPad Air M3', 11, 13), ...pulgadas('iPad Air M4', 11, 13),
    ...pulgadas('iPad Pro M1', 11, 12.9), ...pulgadas('iPad Pro M2', 11, 12.9), ...pulgadas('iPad Pro M4', 11, 13), ...pulgadas('iPad Pro M5', 11, 13),
  ] },
  { familia: 'Apple Watch', tambien: 'reloj smartwatch', modelos: [
    ...mm('Apple Watch Series 6', 40, 44), ...mm('Apple Watch Series 7', 41, 45), ...mm('Apple Watch Series 8', 41, 45),
    ...mm('Apple Watch Series 9', 41, 45), ...mm('Apple Watch Series 10', 42, 46), ...mm('Apple Watch Series 11', 42, 46),
    ...mm('Apple Watch Series 12', 42, 46),
    ...mm('Apple Watch SE', 40, 44), ...mm('Apple Watch SE 2', 40, 44), ...mm('Apple Watch SE 3', 40, 44),
    ...mm('Apple Watch Ultra', 49), ...mm('Apple Watch Ultra 2', 49), ...mm('Apple Watch Ultra 3', 49), ...mm('Apple Watch Ultra 4', 49),
  ] },
  { familia: 'AirPods', tambien: 'auriculares', modelos: [
    'AirPods 2', 'AirPods 3', 'AirPods 4', 'AirPods 4 con ANC', 'AirPods 5', 'AirPods 5 con carga inalámbrica',
    'AirPods Pro', 'AirPods Pro 2', 'AirPods Pro 2 USB-C', 'AirPods Pro 3',
    'AirPods Max', 'AirPods Max USB-C', 'AirPods Max 2',
  ] },
  { familia: 'Mac de escritorio', tambien: 'computadora', modelos: [
    'Mac mini M1', 'Mac mini M2', 'Mac mini M2 Pro', 'Mac mini M4', 'Mac mini M4 Pro', 'Mac mini M5 Pro', 'Mac mini M6',
    ...pulgadas('iMac M1', 24), ...pulgadas('iMac M3', 24), ...pulgadas('iMac M4', 24), ...pulgadas('iMac M6', 24),
    'Mac Studio M1 Max', 'Mac Studio M1 Ultra', 'Mac Studio M2 Max', 'Mac Studio M2 Ultra', 'Mac Studio M4 Max', 'Mac Studio M3 Ultra',
    'Mac Studio M5 Max', 'Mac Studio M5 Ultra',
  ] },
  { familia: 'Otros de Apple', modelos: [
    'Apple Pencil 1', 'Apple Pencil 2', 'Apple Pencil USB-C', 'Apple Pencil Pro',
    'AirTag', 'AirTag 2', 'HomePod', 'HomePod mini', 'HomePod mini 2', 'Apple TV 4K', 'Apple Vision Pro M2', 'Apple Vision Pro M5',
  ] },
];

// "18pro", "iphone18" y "promax" se tipean pegados. "m5" y "a16" son el chip: quedan juntos.
const separar = texto => normalizar(texto).replace(/promax/g, 'pro max')
  .replace(/([a-z]{3,})(\d)/g, '$1 $2').replace(/(\d)([a-z]{3,})/g, '$1 $2');

const INDICE = MODELOS_APPLE.map(({ familia, modelos, tambien = '' }) => ({
  familia,
  modelos: modelos.map(nombre => {
    const propio = separar(nombre), serie = /\bseries (\d+)/.exec(propio);
    // "s12" es como escriben las listas al Series 12
    return { nombre, palabras: `${propio} ${separar(tambien)}${serie ? ' s' + serie[1] : ''}`.split(' '), compacto: propio.replace(/ /g, '') };
  }),
}));

/**
 * Los modelos que coinciden con lo escrito, por familia y en orden: "18" → iPhone 18 Pro y
 * 18 Pro Max. Cada palabra tiene que ser el comienzo de alguna del nombre, en cualquier
 * orden. Sin nada escrito, todos.
 */
export function sugerirModelos(escrito) {
  const buscadas = separar(escrito).split(' ').filter(Boolean);
  const coincide = m => buscadas.every(b => m.palabras.some(p => p.startsWith(b)) || b.length >= 5 && m.compacto.includes(b));
  return INDICE.map(f => ({ grupo: f.familia, opciones: f.modelos.filter(coincide).map(m => m.nombre) })).filter(g => g.opciones.length);
}
