/**
 * shared/buscar-ventas: el buscador de operaciones de Reportes.
 *
 * Busca por palabras, como el de la tienda (buscar-tienda.js): todas tienen que estar, en
 * cualquier orden, sin acentos ni mayúsculas. Se compara renglón por renglón: una venta con
 * un iPhone 14 y una funda de 13 Pro no es una venta de un 14 Pro.
 */
import { coincideBusqueda, normalizar, palabrasBuscadas } from './buscar-tienda.js';

// "14pro" y "promax" se escriben pegados tanto al cargar como al buscar.
const separar = texto => normalizar(texto)
  .replace(/promax/g, 'pro max').replace(/(\d)(pro|plus|max|mini)\b/g, '$1 $2');

/**
 * Si una operación coincide con lo buscado. Sin nada escrito, coinciden todas.
 *   op.num        ticket: "#V-120" se encuentra por "120", "v-120" o "#V-120", y solo entero
 *   op.cliente    se suma a cada renglón: "juan 14 pro"
 *   op.renglones  un texto por producto vendido o trabajo hecho
 */
export function coincideOperacion(op, consulta) {
  const palabras = palabrasBuscadas(separar(consulta));
  if (!palabras.length) return true;
  const ticket = normalizar(op.num), buscado = normalizar(consulta);
  if (ticket && (ticket === buscado || ticket.replace(/^v /, '') === buscado)) return true;
  return (op.renglones || []).some(renglon => {
    const texto = separar(`${renglon} ${op.cliente || ''}`);
    const indice = { palabras: texto.split(' '), texto, compacto: texto.replace(/ /g, '') };
    // "pro" es el modelo, no el principio de "protector"
    return palabras.every(p => p === 'pro' ? indice.palabras.includes(p) : coincideBusqueda(indice, [p]));
  });
}
