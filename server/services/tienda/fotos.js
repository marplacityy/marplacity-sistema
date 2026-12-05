/**
 * Fotos de productos: de Amazon, MercadoLibre y BestBuy.
 * ------------------------------------------------
 * Busca con el script de Ecommodo (fotos-ecommodo.js): un buscador de imágenes y la
 * página de Amazon, sin claves ni cupo de nadie. SerpApi queda de respaldo, solo para
 * cuando el script no trae nada (y si hay clave).
 *
 * Para un producto sin foto busca "nombre capacidad color" y se queda con las fotos de
 * esas tiendas que son del modelo pedido (`candidatasDeResultados`). Qué fotos van —fondo
 * blanco, la mejor resolución, sin repetir— lo decide el sistema, que las mide en el
 * navegador y se las muestra al dueño antes de guardar nada ("Buscar fotos que faltan").
 * `fotosParaProducto` es el camino sin revisión, para el importador de listas: más
 * estricto, exige el color en el título.
 *
 * Por qué acá y no en el browser: una página no puede leer los resultados de un buscador
 * ni de Amazon (CORS), y la clave de SerpApi no puede viajar en un HTML público.
 *
 * La subida a Storage va con el token de Firebase del dueño que vino en la solicitud:
 * las reglas de Storage (storage.rules) son las que deciden, igual que si subiera él
 * desde el sistema. El Worker no tiene credenciales propias para escribir fotos.
 *
 * Variables:
 *   SERPAPI_KEY    (Secret)  clave de serpapi.com (250 búsquedas gratis por mes). Opcional:
 *                            es el respaldo del script de Ecommodo, no el buscador principal
 *   FOTOS_BUCKET   (Text)    el bucket de Storage; si falta, el de src/shared/sitio.js
 */

import { FOTOS_BUCKET, FOTOS_CARPETA } from '../../../src/shared/sitio.js';
import { esPalabraDeColor, separarReloj } from '../../../src/shared/catalogo.js';
import { buscarComoEcommodo, fotoDeTienda } from './fotos-ecommodo.js';

const SERP = 'https://serpapi.com/search.json';
const MAX_IMAGEN = 8 * 1024 * 1024;

/**
 * Lo que viene de un buscador es externo: no autoriza a consultar la red interna. El
 * Worker baja por su cuenta solo fotos de producto de las tres tiendas (`fotoDeTienda`).
 */
export const urlImagenPermitida = valor => !!fotoDeTienda(valor);

// Los colores como los escribe una lista de acá, y como los titula Amazon.
const COLORES_EN = { negro: 'Black', blanco: 'White', azul: 'Blue', rojo: 'Red', verde: 'Green', rosa: 'Pink', gris: 'Gray', plata: 'Silver', plateado: 'Silver', dorado: 'Gold', oro: 'Gold', violeta: 'Purple', lila: 'Purple', amarillo: 'Yellow', naranja: 'Orange', celeste: 'Blue', grafito: 'Graphite', titanio: 'Titanium', desierto: 'Desert', medianoche: 'Midnight' };
const COLOR_ES = new RegExp(`\\b(${Object.keys(COLORES_EN).join('|')})\\b`, 'gi');

/** Igual que slugFoto() del sistema: "iPhone 13" + "Red" → iphone-13-red. Exportado para el test. */
export const slugFoto = nombre => String(nombre || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/\([^)]*\)/g, ' ')
  .replace(/\b(usado|usada|nuevo|nueva|sellado|sellada|grado\s*[a-c]|refurb\w*|reacondicionad\w*|ampsentrix|\d{2,3}\s?%)\b/g, ' ')
  .replace(/\b\d+\s?(gb|tb)\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim().replace(/\s+/g, '-');

/**
 * El nombre tal como lo entiende Amazon. Las listas de precios vienen con palabras que
 * Amazon no usa en sus títulos y que hacían fallar la búsqueda y el filtro: "Genuine",
 * "Serie" (Amazon dice "Series"), tallas de malla ("M/L"), "GPS", separadores "·", el
 * color de la malla después del punto. Exportado para el test.
 */
export function nombreParaAmazon(nombre) {
  return String(nombre || '')
    .split('·')[0]                                   // "Silver Aluminio · Denim SB" → "Silver Aluminio"
    .replace(/\s*\/\/.*$/, ' ')                       // "iPhone 16 Black // SIM + eSIM": lo de atrás es una aclaración
    .replace(/\([^)]*\)/g, ' ')                      // "(Usado Grado A, 100% Ampsentrix)" no es parte del modelo
    .replace(/^\s*accesorios?\s+/i, '')              // "Accesorio Magic Keyboard…"
    .replace(/(^|\s)c\/\s*\S+/gi, ' ')                // "c/Micrófono": con micrófono, no es parte del modelo
    .replace(/\s+-\s+(?=[A-Z0-9]*\d)[A-Z0-9]{5,}\s*$/, ' ')   // " - MJEL4LS": el código del proveedor
    .replace(/\b\d{1,2}\s?\+\s?(?=\d{2,4}\s?(?:gb|tb)\b)/gi, ' ')   // "12+256GB": los 12 son de RAM
    .replace(/(^|\s)\d{1,2}\+(?=\s|$)/g, ' ')         // "S26 Ultra 12+": lo mismo, suelto
    .replace(/\b\d{1,2}\/(?=\d{2,4}\s?(?:gb|tb)\b)/gi, ' ')         // "8/512GB": RAM y disco
    .replace(/\b(con|with)\s+e?sim\b|\be?sim\b/gi, ' ') // "con SIM", "SIM + eSIM": la foto es la misma
    .replace(/(?<!galaxy\s)\bwatch\s+s(\d{1,2})\b/gi, 'Apple Watch Series $1')   // "Watch S12", como lo escriben las listas
    .replace(/\bSB\b/g, 'Sport Band')
    .replace(/\bsportband\b/gi, 'Sport Band')         // pegado, como lo escriben otras listas
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')            // caracteres invisibles que traen las listas
    .replace(/\b(genuine|original|nuevo|nueva|sellado|sellada|caja cerrada)\b/gi, ' ')
    .replace(/\bserie\b/gi, 'Series')
    .replace(/\b(gps|cellular|celular|wifi|wi-fi)\b/gi, ' ')
    .replace(/\b[SML]\/[SML]\b/g, ' ')                // tallas de malla M/L, S/M
    .replace(/\b\d+\s?gb\s+ram\b/gi, ' ')             // "8GB RAM" no ayuda a encontrar la foto
    .replace(/\bram\b/gi, ' ')                        // ni "RAM 512gb", como lo escriben otras listas
    .replace(/\balumini(?:o|um)\b/gi, 'Aluminum')     // "Aluminio" y el "Aluminium" inglés: BestBuy y Amazon escriben "Aluminum"
    .replace(COLOR_ES, c => COLORES_EN[c.toLowerCase()])   // Amazon titula en inglés: "Azul" → "Blue"
    .replace(/\blavander\b/gi, 'Lavender')            // como lo escribe Amazon
    .replace(/\(\s*usb\s*-?\s*c\s*\)/gi, ' USB-C ')    // "( USB - C )" → "USB-C"
    .replace(/\s[+-](?=\s|$)/g, ' ')                  // un "+" o un guion que quedó suelto
    .replace(/\b(\w+)\s+\1\b/gi, '$1')               // "Black Black" → "Black"
    .replace(/\s+/g, ' ').trim();
}

/**
 * Elige, entre los resultados de Amazon, los que parecen ser el producto pedido.
 * Exportado para el test.
 *
 * Amazon devuelve mucha basura alrededor (fundas, cables, "compatible con"): se filtra
 * por título. Tiene que contener el modelo (todas las palabras del nombre, salvo
 * "apple") y, si se pidió color, el color; y no tener palabras de accesorio cuando lo
 * que se busca es un equipo. Se devuelven hasta `max` imágenes distintas.
 */
export function elegirImagenes(resultados, { nombre, color, esAccesorio = false, max = 3 } = {}) {
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const palabras = norm(nombreParaAmazon(nombre)).split(/[^a-z0-9]+/).filter(w => w && w !== 'apple' && !/^\d+(gb|tb|mm)$/.test(w));
  // El color también puede venir con "· malla": se compara solo la primera palabra útil.
  const colorN = norm(nombreParaAmazon(color)).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').pop() || '';
  // Un equipo tiene que tener TODAS las palabras del modelo; para lo demás (relojes con
  // medidas, cables con nombres largos) alcanza con la mayoría.
  const minimo = esAccesorio || /watch|cable|charger|cargador/i.test(nombre) ? Math.ceil(palabras.length * 0.6) : palabras.length;
  const ACCESORIO = /\b(case|cover|funda|cable|charger|cargador|screen protector|glass|protector|holder|mount|stand|adapter|sleeve|skin|strap|band)\b/;
  const vistas = new Set(), out = [];
  for (const r of Array.isArray(resultados) ? resultados : []) {
    const t = norm(r.title);
    if (palabras.filter(w => t.includes(w)).length < minimo) continue;
    if (colorN && !t.includes(colorN)) continue;
    // Un reloj se vende con "case" y "band" en el título: ahí ese filtro no aplica.
    if (!esAccesorio && !/watch/i.test(nombre) && ACCESORIO.test(t)) continue;
    // La versión grande: Amazon sirve miniaturas con sufijo de tamaño (._AC_UY218_.).
    const foto = fotoDeTienda(r.thumbnail || r.image);
    if (!foto || vistas.has(foto.url)) continue;
    vistas.add(foto.url);
    out.push(foto.url);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Una URL de imagen que eligió el dueño a mano (de Google Imágenes). No se limita a
 * Amazon, pero sí a hosts públicos con nombre: nada de IPs, localhost, puertos ni
 * credenciales. Exportado para el test.
 */
export function urlPublicaSegura(valor) {
  try {
    const url = new URL(valor);
    const h = url.hostname;
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    if (!h.includes('.') || /^[\d.]+$/.test(h) || /^\[/.test(h) || /\.(local|localhost|internal|lan|home|arpa)$/i.test(h) || /^localhost$/i.test(h)) return false;
    return true;
  } catch { return false; }
}

/**
 * Google Imágenes, vía SerpApi: devuelve la imagen original de cada resultado con su
 * tamaño, así se puede ofrecer la grande sin bajarla. `tbs=isz:l` pide solo grandes.
 */
export async function buscarEnGoogleImagenes(env, q) {
  if (!env.SERPAPI_KEY) throw new Error('falta SERPAPI_KEY');
  const u = `${SERP}?engine=google_images&q=${encodeURIComponent(q)}&tbs=isz:l&hl=es&gl=ar&api_key=${env.SERPAPI_KEY}`;
  const r = await fetch(u);
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(`SerpApi: ${d.error || r.status}`);
  return d.images_results || [];
}

/**
 * Los candidatos de Google Imágenes para un producto: grandes (lado mayor ≥ 800), de un
 * host público, sin accesorios cuando se busca un equipo, con el modelo en el título.
 * Exportado para el test.
 */
export function candidatosDeGoogle(resultados, { nombre, color, esAccesorio = false, max = 12 } = {}) {
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const palabras = norm(nombreParaAmazon(nombre)).split(/[^a-z0-9]+/).filter(w => w && w !== 'apple' && !/^\d+(gb|tb|mm)$/.test(w));
  const colorN = norm(nombreParaAmazon(color)).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').pop() || '';
  const minimo = Math.max(1, Math.ceil(palabras.length * 0.6));
  const ACCESORIO = /\b(case|cover|funda|cable|charger|cargador|screen protector|glass|protector|holder|mount|stand|adapter|sleeve|skin|strap|band)\b/;
  const vistas = new Set(), out = [];
  for (const r of Array.isArray(resultados) ? resultados : []) {
    const t = norm(`${r.title || ''} ${r.source || ''}`);
    const ancho = Number(r.original_width) || 0, alto = Number(r.original_height) || 0;
    if (Math.max(ancho, alto) < 800) continue;
    if (palabras.filter(w => t.includes(w)).length < minimo) continue;
    if (!esAccesorio && !/watch/i.test(nombre) && ACCESORIO.test(t)) continue;
    const url = String(r.original || '');
    if (!urlPublicaSegura(url) || vistas.has(url)) continue;
    vistas.add(url);
    out.push({ url, thumb: String(r.thumbnail || ''), ancho, alto, fuente: String(r.source || ''), titulo: String(r.title || '').slice(0, 120), color: !!(colorN && t.includes(colorN)) });
    if (out.length >= max) break;
  }
  // Primero las del color pedido, después las más grandes.
  return out.sort((a, b) => (b.color - a.color) || (b.ancho * b.alto - a.ancho * a.alto));
}

// Lo que cambia el producto si aparece en el título y no en lo que se busca: "iPhone 16"
// no es "iPhone 16 Pro Max" ni "iPhone 16e".
const VARIANTES = ['pro', 'max', 'plus', 'ultra', 'mini', 'air', 'lite', 'fe', 'se', 'neo', 'slim'];

// Un color como lo titula una tienda de afuera, y como lo titula MercadoLibre.
const COLOR_EN_CASTELLANO = {
  black: ['negro', 'negra'], white: ['blanco', 'blanca'], blue: ['azul'], red: ['rojo', 'roja'], green: ['verde'], pink: ['rosa', 'rosado'],
  gray: ['gris', 'grey'], grey: ['gris', 'gray'], silver: ['plata', 'plateado'], gold: ['dorado', 'oro'], purple: ['violeta', 'lila', 'morado', 'purpura'],
  yellow: ['amarillo'], orange: ['naranja'], midnight: ['medianoche'], starlight: ['estelar'], titanium: ['titanio'], desert: ['desierto'],
  graphite: ['grafito'], lavender: ['lavanda'], sage: ['salvia'], teal: ['azulado', 'turquesa'], ultramarine: ['ultramar', 'ultramarino'],
  deep: ['profundo', 'oscuro'], dark: ['oscuro'], light: ['claro'], sky: ['cielo', 'celeste'], space: ['espacial'],
  aluminum: ['aluminium', 'aluminio'],   // la caja de un reloj: Amazon de Inglaterra y MercadoLibre la escriben a su manera
};

const sinAcentos = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Palabras del nombre de un equipo que una tienda puede no escribir sin que sea otro modelo.
const DE_RELLENO = new Set(['galaxy', 'the', 'on', 'go', 'de', 'con', 'y', 'with', 'and', 'new', 'nuevo', 'nueva', 'edition', 'version', 'bivolt', 'portable', 'portatil', 'bluetooth', 'wireless', 'inalambrico',
  'parlante', 'speaker', 'tablet', 'tableta', 'celular', 'smartphone', 'telefono', 'notebook', 'laptop', 'consola', 'console', 'auriculares', 'headphones', 'earbuds']);
// "3rd", "3nd" (así lo escribe Amazon a veces) son el 3, y "15in" o "15inch" son 15.
const palabrasDe = s => sinAcentos(s).split(/[^a-z0-9]+/).filter(Boolean).map(w => w.replace(/^(\d+)(st|nd|rd|th|in|inch)$/, '$1'));
// Un número con su unidad ("2k", "5g", "120hz") no es otro modelo: "Pad 2" no es "2K".
const esMedida = w => /^\d+(k|g|w|v|hz|mm|cm|kg|mp|ft|gb|tb|mb|mah|wh|nits)$/.test(w);
const esCapacidad = w => /^\d+(gb|tb)$/.test(w);

/**
 * Lo que se le escribe al buscador para un producto. Exportado para el test.
 *
 * Como en Ecommodo, la búsqueda sale del nombre que armó la IA ("Apple iPhone 16 128GB
 * Black"): es como lo titula una tienda. Si el producto todavía no tiene título, del
 * nombre de la lista con su color. La capacidad no va: la foto de un equipo es la misma
 * en 128 que en 256, y con ella el buscador devuelve menos. Hasta diez palabras.
 *
 * El color se suma si el nombre no lo dice ya, y sin repetir lo que el nombre trae al
 * final: la IA titula un reloj con la malla entre paréntesis ("Apple Watch Ultra 4 49mm
 * Black Titanium (Burgundy Alpine Loop)"), que acá se saca, y su color es "Black Titanium
 * Burgundy Alpine Loop". Pegados enteros daban "…Black Titanium Black Titanium Burgundy":
 * la caja dos veces y la malla cortada por el tope de palabras.
 */
export function consultaDeFoto({ nombre, titulo, color } = {}) {
  const base = nombreParaAmazon(titulo || nombre).split(' ').filter(w => w && !esCapacidad(w.toLowerCase()));
  const delColor = nombreParaAmazon(color).split(' ').filter(Boolean);
  const dichas = palabrasDe(base.join(' '));
  const yaLoDice = palabrasDe(delColor.join(' ')).every(w => dichas.includes(w));
  const iguales = (a, b) => a.every((w, i) => sinAcentos(w) === sinAcentos(b[i]));
  let repite = Math.min(base.length, delColor.length);
  while (repite > 0 && !iguales(base.slice(-repite), delColor.slice(0, repite))) repite--;
  return [...base, ...(yaLoDice ? [] : delColor.slice(repite))].slice(0, 10).join(' ');
}

/**
 * El color con el que se busca y se confirma la foto de un producto. Exportado para el test.
 *
 * Casi siempre es el de su campo. Un reloj de una lista trae la caja y la malla en el
 * nombre ("Watch Ultra 4 49mm Black - Translucent Black Ocean Band - MJAY4") y el campo
 * vacío: sin color no había nada que confirmar, así que se marcaban solas fotos de
 * cualquier malla, y la búsqueda salía sin la malla porque la IA la titula entre
 * paréntesis (lo vio Juni el 5/12/2026: los Ultra 4 quedaron sin foto). Para ese reloj el
 * color es lo que la tienda muestra para elegir: la caja y la malla (`separarReloj`).
 */
export function colorDeFoto({ nombre, color } = {}) {
  const delCampo = String(color || '').trim();
  return delCampo || separarReloj(nombre, '')?.color || '';
}

/**
 * Las consultas de un producto, en el orden en que se prueban. Exportado para el test.
 *
 * Casi siempre es una sola, la de `consultaDeFoto`. Una notebook lleva dos y ninguna sale
 * del título de la IA: ese título es para el cliente ("Notebook Acer Ryzen 5 16GB 1TB
 * 15.6" Steam Blue") y deja afuera justo lo que la identifica, el código y el número del
 * procesador; buscando con él las tiendas devuelven cualquier notebook de la marca y el
 * filtro, que sí mira el código, no deja pasar ninguna (lo vio Juni el 5/12/2026: la
 * tanda encontraba casi todo menos las notebooks). Primero la marca con el código
 * ("Acer AG15-21PT-R0E2"): cuando las tiendas lo publican trae el doble de fotos que
 * cualquier otra consulta. Después la ficha de la lista, que encuentra las de la misma
 * línea cuando el código no está en ninguna tienda (las HP y las Lenovo).
 */
export function consultasDeFoto({ nombre, titulo, color } = {}) {
  const deLista = fichaDeNotebook(nombreParaAmazon(nombre));
  const ficha = deLista || fichaDeNotebook(nombreParaAmazon(titulo));
  if (!ficha) return [consultaDeFoto({ nombre, titulo, color })].filter(Boolean);
  return [...new Set([ficha.busqueda, consultaDeFoto({ nombre: deLista ? nombre : titulo, color })])];
}

const miniaturaDe = ({ tienda, url }) => tienda === 'Amazon' ? url.replace(/\.(jpg|jpeg|png|webp)$/i, '._AC_UL320_.$1')
  : tienda === 'MercadoLibre' ? url.replace('/D_NQ_NP_2X_', '/D_NQ_NP_').replace(/-F\.webp$/, '-O.webp')
  : url.replace(/;maxHeight=\d+;maxWidth=\d+$/, ';maxHeight=320;maxWidth=320');

// Lo que se vende para acompañar a otro producto, y cómo se reconoce en un título que es
// de un accesorio PARA el producto buscado ("Case for iPad", "Pulsera Ocean para Apple
// Watch", "Bands 49mm Compatible") y no del producto mismo, que puede traer su estuche:
// los AirPods se titulan "with MagSafe Charging Case".
const DE_ACCESORIO = 'case|cover|funda|carcasa|estuche|shell|skin|sleeve|protector|holder|mount|soporte|stand|strap|band|correa|pulsera|malla|cable|charger|cargador|adapter|adaptador|keyboard|teclado|pencil|folio';
const PIDE_ACCESORIO = new RegExp(`\\b(${DE_ACCESORIO})s?\\b`);
// Un reloj se nombra con su caja y su malla ("Titanium Case", "Ocean Band"): no por eso es un accesorio.
const PIDE_ACCESORIO_DE_RELOJ = new RegExp(`\\b(${DE_ACCESORIO.split('|').filter(w => !['case', 'strap', 'band', 'correa', 'pulsera', 'malla'].includes(w)).join('|')})s?\\b`);
const ES_RELOJ = /\bwatch\b.*(\b(series|ultra|se)\b|\d{2}\s?mm\b)/;
const ES_PARA_OTRO = new RegExp(`\\b(${DE_ACCESORIO})s?\\s+(?:\\S+\\s+){0,2}(for|para|compatible)\\b|\\bcompatible (with|con)\\b|\\bscreen protector\\b|\\btempered glass\\b|\\bvidrio templado\\b`);
// "Samsung Galaxy S25 Ultra Silicone Case Gray" es la funda del equipo, no el equipo. El
// estuche de unos auriculares sí es parte del producto ("with MagSafe Charging Case").
const ES_FUNDA = /\b(case|cover|funda|carcasa|sleeve|skin)s?\b/;
const ESTUCHE_PROPIO = /\b(charging|smart|carrying|travel)\s+case\b/g;
// Un equipo vendido junto con otras cosas: la foto muestra todo el paquete.
const ES_PAQUETE = /\b(bundle|combo)\b/;

/**
 * Si un título dice ser PARA el equipo buscado ("TALLYOO for MacBook Air 15 inch Case",
 * "Batería para Acer Aspire", "elkson for 49mm Apple Watch Ultra Bumper Case"): es un
 * accesorio suyo, se llame como se llame. `marca` es la primera palabra del modelo.
 */
const esParaElEquipo = (titulo, marca) => /^[a-z0-9]+$/.test(marca || '') && new RegExp(`\\b(for|para|fits|compatible with|compatible con)\\s+(?:(?:the|new|apple|el|la|los|las|nuevo|nueva|\\d{2}\\s?mm)\\s+)*${marca}\\b`).test(titulo);

// ── La página donde está la foto ─────────────────────────────
//
// El buscador corta los títulos ("…46mm Aluminum Case with Olive ..."), y lo que falta —el
// color, el código de una notebook— suele estar entero en la dirección de la página
// ("…-aluminum-case-with-olive-sport-band-s-m-dark-bronze-2026/6597812"). Hasta el
// 4/12/2026 solo se miraba el título: de 62 búsquedas, 35 volvían sin ninguna foto marcada
// porque el color no se podía confirmar.

/**
 * Si la página es un listado (un buscador, una categoría) y no la de un producto: su foto
 * puede ser de cualquiera de los que lista y su dirección es lo que alguien buscó, así
 * que no confirma nada. Exportado para el test.
 */
export function esPaginaDeListado(pagina) {
  let u;
  try { u = new URL(String(pagina || '')); } catch { return false; }
  const h = u.hostname, ruta = u.pathname;
  if (/(^|\.)mercadoli[bv]re\./.test(h)) return /^listado\./.test(h) || /^\/(c|ofertas|tienda)(\/|$)/.test(ruta);
  if (/(^|\.)amazon\./.test(h)) return !/\/(dp|gp\/product|gp\/aw\/d|product-reviews)\//.test(ruta);
  if (/(^|\.)bestbuy\./.test(h)) return /^\/site\//.test(ruta) && !/^\/site\/(reviews|questions)\//.test(ruta) && !/\.p$/.test(ruta);
  return false;
}

/**
 * Lo que dice la dirección de la página de un producto, como texto: "apple watch series
 * 12 gps 46mm aluminum case with olive sport band s m dark bronze 2026 6597812". Vacío si
 * es un listado. Exportado para el test.
 */
export function textoDePagina(pagina) {
  if (!pagina || esPaginaDeListado(pagina)) return '';
  try {
    return decodeURIComponent(new URL(String(pagina)).pathname).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  } catch { return ''; }
}

/**
 * El número de producto que trae la dirección de una página (el SKU de BestBuy, el ASIN de
 * Amazon, la publicación de MercadoLibre), o '' si no se reconoce. El mismo producto
 * aparece en varios resultados y no todas sus direcciones dicen el nombre
 * ("/product/x/JJGCQLK6JZ" y "/product/apple-macbook-air-…-starlight/JJGCQLK6JZ"): con
 * este número, lo que dice una vale para todas. Exportado para el test.
 */
export function productoDePagina(pagina) {
  let u;
  try { u = new URL(String(pagina || '')); } catch { return ''; }
  if (esPaginaDeListado(pagina)) return '';
  const h = u.hostname, ruta = u.pathname;
  if (/(^|\.)amazon\./.test(h)) return (/\/(?:dp|gp\/product|gp\/aw\/d|product-reviews)\/([A-Z0-9]{10})(?:[/?]|$)/.exec(ruta) || [])[1] || '';
  if (/(^|\.)mercadoli[bv]re\./.test(h)) return (/\b(ML[A-Z]{1,2})-?(\d{6,})\b/.exec(ruta) || []).slice(1).join('') || '';
  if (/(^|\.)bestbuy\./.test(h)) return (/\/((?=[A-Za-z0-9]*\d)[A-Za-z0-9]{6,12})(?:\.p)?\/?$/.exec(ruta) || [])[1] || '';
  return '';
}

// Colores que cada marca llama a su manera: el verde militar de JBL es "Squad".
const ALIAS_DE_COLOR = [{ si: /militar|camufla|camo\b/, vale: ['squad', 'camo', 'camouflage', 'camuflaje', 'camuflado', 'militar'] }];

// En una notebook el gris de una lista y el plateado de una tienda son el mismo acabado: la
// HP que el proveedor llama "Gray" es la "Meteor Silver" de BestBuy.
const MISMO_ACABADO = [['gray', 'grey', 'silver', 'gris', 'plata', 'plateado']];
// Cómo dice un nombre que la notebook se da vuelta y queda de tablet.
const DOS_EN_UNO = /\b2[\s-]?(?:en|in)[\s-]?1\b|\bx360\b|\bflip\b|\bconvertible\b/;

// Los colores que una tienda pone en el nombre de una notebook.
const COLORES_BASICOS = ['black', 'white', 'blue', 'red', 'green', 'pink', 'gray', 'grey', 'silver', 'gold', 'purple', 'negro', 'negra', 'blanco', 'blanca', 'azul', 'rojo', 'verde', 'rosa', 'gris', 'plata', 'plateado', 'dorado'];

// ── Notebooks: el nombre es una ficha técnica ────────────────
//
// "Acer A14-52M-72FH Intel Core Ultra 7 256V 16GB RAM 14" WUXGA IPS Windows 11". Ninguna
// tienda titula así: ponen la línea ("Aspire 14 AI"), a veces la familia del código
// ("A14-52M", "E1504FA", "DC15250") y casi nunca el código entero, que termina en la
// configuración. Pedirle al título cada número de la ficha no dejaba pasar ninguna foto:
// las 14 notebooks de la tienda volvían vacías (lo vio Juni el 24/11/2026).

const CODIGO_DE_EQUIPO = /^(?=.*\d)(?=.*[a-z])[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const soloLetrasYNumeros = t => sinAcentos(t).replace(/[^a-z0-9]/g, '');

/**
 * Lo que identifica a una notebook cuyo nombre es su ficha técnica, o null si el nombre
 * no es de esos. Exportado para el test.
 *
 *   marca     la primera palabra
 *   busqueda  la marca y el código como los trae la lista ("Acer A14-52M-72FH"): lo que se
 *             le escribe al buscador para encontrarla por su código
 *   familias  cómo puede aparecer su código en un título, sin guiones: el principio que
 *             nombra al modelo ("a1452m" de A14-52M-72FH), el tramo más largo, y en los
 *             códigos de una pieza ("83JT0047US") también sus cuatro primeras letras
 *   pantalla  las pulgadas ("15.6")
 *   procesador  los números que nombran al procesador ("256v", "13900h", "220")
 */
export function fichaDeNotebook(nombre) {
  const texto = String(nombre || '').replace(/\s+/g, ' ').trim();
  if (!/\b(intel|amd|ryzen|snapdragon|celeron|pentium|core\s+(?:i\d|ultra|\d)|windows)\b/i.test(texto)) return null;
  const palabras = texto.split(' ');
  // El código viene enseguida de la marca (a lo sumo después de la línea: "Dell 15 DC15250").
  const codigo = palabras.slice(1, 4).find(w => CODIGO_DE_EQUIPO.test(w) && soloLetrasYNumeros(w).length >= 7);
  if (!codigo) return null;
  const tramos = codigo.split('-').map(soloLetrasYNumeros);
  let principio = '';
  for (const t of tramos) { principio += t; if (principio.length >= 6) break; }
  const largo = [...tramos].sort((a, b) => b.length - a.length)[0];
  const familias = [...new Set([principio, largo.length >= 6 ? largo : '', tramos.length === 1 && principio.length >= 9 ? principio.slice(0, 4) : ''].filter(Boolean))];
  const resto = texto.slice(texto.indexOf(codigo) + codigo.length);
  const pantalla = /(\d{2}(?:[.,]\d)?)\s*(?:''|"|”|″|pulgadas|inch)/i.exec(resto)?.[1].replace(',', '.') || '';
  // El procesador: tres a cinco cifras con hasta dos letras ("256V", "13900H", "1355U", "220").
  // Los Snapdragon se nombran con guiones ("X1-26-100"): ese va entero, pegado.
  const conGuiones = (/\bx\d-\d{2}-\d{3}\b/i.exec(resto) || [])[0] || '';
  const procesador = conGuiones ? [soloLetrasYNumeros(conGuiones)]
    : [...new Set(palabrasDe(resto.replace(/\b\d+\s?(?:gb|tb|hz|mm)\b/gi, ' ')).filter(w => /^\d{3,5}[a-z]{0,2}$/.test(w)))];
  return { marca: sinAcentos(palabras[0]), busqueda: `${palabras[0]} ${codigo}`, codigo: soloLetrasYNumeros(codigo), familias, pantalla, procesador };
}

/**
 * Si un título es de la notebook de `ficha`: 'codigo' cuando nombra su código o la
 * familia del código (es ese equipo, quizás con otra memoria o disco: se ve igual),
 * 'parecida' cuando es de la misma marca, con el mismo procesador y la misma pantalla
 * pero sin código a la vista (casi seguro la misma línea: queda para revisar), o ''.
 */
function esLaNotebook(ficha, titulo) {
  const pegado = soloLetrasYNumeros(titulo);
  if (ficha.familias.some(f => pegado.includes(f))) return 'codigo';
  const enTitulo = new Set(palabrasDe(titulo));
  if (!enTitulo.has(ficha.marca) || !ficha.procesador.length || !ficha.procesador.every(w => enTitulo.has(w) || pegado.includes(w))) return '';
  // Las pulgadas, no los "16GB" de memoria: el número suelto, sin GB ni más cifras detrás.
  // En la dirección de una página el punto se pierde: "15-6-fhd".
  if (ficha.pantalla && !new RegExp(`(^|[^\\d.,])${ficha.pantalla.replace('.', '[., -]')}(?!\\d|\\s?(?:gb|tb|g\\b)|[.,]\\d)`, 'i').test(String(titulo))) return '';
  return 'parecida';
}

/**
 * Las candidatas para revisar a mano, a partir de los resultados de una búsqueda
 * ({title, thumbnail, pagina}). Exportado para el test.
 *
 * Solo fotos de producto de las tres tiendas, y solo del modelo pedido. Para un equipo el
 * título tiene que traer todo lo que lleva número ("17", "s26", "m4": ahí está el modelo),
 * las variantes pedidas ("pro", "max") y casi todas las demás palabras; no puede ser de
 * otra variante ("16" no es "16e" ni "16 Pro"), ni un accesorio para ese equipo, ni su
 * funda, ni un paquete con otras cosas. Para lo demás (relojes, accesorios, cables,
 * parlantes), que se titulan con la malla, el color y las medidas, alcanza con la mitad de
 * las palabras; en un reloj o un parlante, además, los números sueltos ("Ultra 4" no es
 * "Ultra 2").
 *
 * Una notebook se reconoce de otra manera (`fichaDeNotebook`): por la familia de su
 * código o, sin código a la vista, por la marca con el procesador y la pantalla. Estas
 * últimas llevan `aproximada`: el sistema las muestra con un aviso.
 *
 * Dos palabras que una tienda escribe pegadas valen igual ("Party Box" y "PartyBox").
 *
 * Lo que el título no alcanza a decir porque llega cortado se busca en la dirección de la
 * página (`textoDePagina`): sirve para encontrar el modelo y para confirmar el color, no
 * para descartar.
 *
 * El color no se exige, pero se anota si aparece (`color`), en inglés o en castellano
 * (MercadoLibre): con color cargado, el sistema solo elige solas las que lo nombran. En
 * una notebook casi ninguna tienda lo nombra y el código ya dice cuál es: vale salvo que
 * la página nombre OTRO color (gris y plateado son el mismo: `MISMO_ACABADO`). Y una
 * notebook "2 en 1" solo se parece a otra que también lo sea. La foto que sale de un listado lleva `listado` y nunca
 * confirma el color: puede ser de cualquiera de los productos de esa página. Es más
 * permisivo que `elegirImagenes` porque nada se guarda sin que el dueño lo vea.
 */
export function candidatasDeResultados(resultados, { nombre, titulo, color, esAccesorio = false, max = 16 } = {}) {
  // "Starlight Al Sand Sport Band": "Al" es aluminio, y ninguna tienda lo abrevia así.
  const colores = palabrasDe(nombreParaAmazon(color)).filter(w => w !== 'al');
  // El modelo se reconoce por el título que armó la IA o por el nombre de la lista, el que
  // coincida: la IA a veces suma palabras que ninguna tienda escribe ("con Micrófono").
  const modelos = [...new Set([nombreParaAmazon(titulo || nombre), nombreParaAmazon(nombre)].filter(Boolean))].map(base => reglasDelModelo(base, colores, esAccesorio)).filter(Boolean);
  const notebook = fichaDeNotebook(nombreParaAmazon(nombre)) || fichaDeNotebook(nombreParaAmazon(titulo));
  if (!modelos.length && !notebook) return [];
  const esDosEnUno = !!notebook && DOS_EN_UNO.test(sinAcentos(`${nombre} ${titulo}`));
  // Cada palabra y cada par de palabras seguidas pegadas: "party box" vale por "partybox" y al revés.
  const conPegadas = lista => [...lista, ...lista.slice(1).map((w, i) => lista[i] + w)];
  const esDelColor = (c, enTitulo) => enTitulo.has(c) || (COLOR_EN_CASTELLANO[c] || []).some(e => enTitulo.has(e));
  const alias = ALIAS_DE_COLOR.filter(a => a.si.test(sinAcentos(color)));
  const lista = Array.isArray(resultados) ? resultados.filter(Boolean) : [];
  // Lo más completo que diga alguna de las direcciones de cada producto.
  const dichoDe = new Map();
  for (const r of lista) {
    const producto = productoDePagina(r.pagina), texto = textoDePagina(r.pagina);
    if (producto && texto.length > (dichoDe.get(producto) || '').length) dichoDe.set(producto, texto);
  }
  const vistas = new Set(), out = [];
  for (const r of lista) {
    const tituloLimpio = sinAcentos(r.title);
    // Una página que compara dos equipos ("X vs Y") muestra los dos: no sirve de foto de ninguno.
    if (/\bvs\.?\s/.test(tituloLimpio)) continue;
    const listado = esPaginaDeListado(r.pagina);
    const dePagina = dichoDe.get(productoDePagina(r.pagina)) || textoDePagina(r.pagina);
    const palabras = palabrasDe(r.title);
    const enTitulo = new Set([...conPegadas(palabras), ...conPegadas(palabrasDe(dePagina))]);
    let nombraElColor = !listado && colores.length > 0 && (colores.every(c => esDelColor(c, enTitulo)) || alias.some(a => a.vale.some(w => enTitulo.has(w))));
    let aproximada = false;
    if (notebook) {
      if (ES_PARA_OTRO.test(tituloLimpio) || esParaElEquipo(tituloLimpio, notebook.marca) || ES_PAQUETE.test(tituloLimpio)) continue;
      const como = esLaNotebook(notebook, `${r.title} ${dePagina}`);
      if (!como) continue;
      aproximada = como === 'parecida';
      // Sin el código a la vista, una "2 en 1" solo se parece a otra 2 en 1: con el mismo
      // procesador y la misma pantalla HP vende también una notebook común.
      if (aproximada && esDosEnUno && !DOS_EN_UNO.test(sinAcentos(`${r.title} ${dePagina}`))) continue;
      const mismoColor = (pedido, c) => pedido === c || (COLOR_EN_CASTELLANO[pedido] || []).includes(c) || MISMO_ACABADO.some(g => g.includes(pedido) && g.includes(c));
      const nombraOtro = COLORES_BASICOS.some(c => enTitulo.has(c) && !colores.some(p => mismoColor(p, c)));
      nombraElColor = !listado && (nombraElColor || !nombraOtro);
    } else if (!modelos.some(m => m.esDe(tituloLimpio, palabras, enTitulo))) continue;
    const foto = fotoDeTienda(r.thumbnail || r.image);
    if (!foto || vistas.has(foto.url)) continue;
    vistas.add(foto.url);
    out.push({ url: foto.url, thumb: miniaturaDe(foto), ancho: 0, alto: 0, fuente: foto.tienda, titulo: String(r.title || '').slice(0, 120), color: nombraElColor, ...(aproximada ? { aproximada: true } : {}), ...(listado ? { listado: true } : {}) });
  }
  // Primero las de la página de un producto, las que son seguro del equipo y las que nombran
  // el color pedido; dentro de cada grupo, el orden de la búsqueda.
  const orden = c => (c.listado ? 4 : 0) + (c.aproximada ? 2 : 0) + (c.color ? 0 : 1);
  return out.sort((a, b) => orden(a) - orden(b)).slice(0, max);
}

/**
 * Cómo se reconoce en un título el modelo que nombra `base` (el título de la IA o el
 * nombre de la lista, ya limpio): devuelve `{ esDe(tituloLimpio, palabras, enTitulo) }`, o
 * null si `base` no dice nada. `palabras` son las del título, en orden; `enTitulo`, las
 * del título y las de la dirección de su página, que solo sirven para encontrar.
 */
function reglasDelModelo(base, colores, esAccesorio) {
  const enMinuscula = sinAcentos(base);
  const buscaAccesorio = esAccesorio || (ES_RELOJ.test(enMinuscula) ? PIDE_ACCESORIO_DE_RELOJ : PIDE_ACCESORIO).test(enMinuscula);
  const suelto = buscaAccesorio || /watch|parlante|speaker/i.test(base);
  const pidePaquete = ES_PAQUETE.test(enMinuscula);
  const pedidas = [...new Set(palabrasDe(base))].filter(w => w !== 'apple' && !/^\d+(gb|tb|mm)$/.test(w) && !/^[45]g$/.test(w) && !colores.includes(w) && !(suelto && esPalabraDeColor(w)));
  if (!pedidas.length) return null;
  const conNumero = pedidas.filter(w => /\d/.test(w));
  const deVariante = pedidas.filter(w => VARIANTES.includes(w));
  const resto = pedidas.filter(w => !/\d/.test(w) && !VARIANTES.includes(w));
  // De las palabras sin número puede faltar alguna, según cuántas son: la marca o una de
  // relleno ("galaxy", "the", "bivolt"), nunca la que nombra al modelo. "JBL Party Box 710"
  // no es el "JBL Party Box Ultimate", aunque solo le falte una palabra.
  const puedenFaltar = resto.length <= 2 ? 0 : resto.length <= 4 ? 1 : 2;
  const faltanBien = enTitulo => { const faltan = resto.filter(w => !enTitulo.has(w)); return faltan.length <= puedenFaltar && faltan.every(w => w === resto[0] || DE_RELLENO.has(w)); };
  const esElModelo = enTitulo => suelto
    ? (buscaAccesorio || pedidas.filter(w => /^\d+$/.test(w)).every(w => enTitulo.has(w))) && pedidas.filter(w => enTitulo.has(w)).length >= Math.max(1, Math.ceil(pedidas.length / 2))
    : conNumero.every(w => enTitulo.has(w)) && deVariante.every(w => enTitulo.has(w)) && faltanBien(enTitulo);
  return {
    esDe(tituloLimpio, palabras, enTitulo) {
      if (!buscaAccesorio && (ES_PARA_OTRO.test(tituloLimpio) || esParaElEquipo(tituloLimpio, resto[0]))) return false;
      if (!pidePaquete && ES_PAQUETE.test(tituloLimpio)) return false;
      // Dos palabras pedidas que el título trae pegadas ("partybox") valen por las dos.
      const con = new Set(enTitulo);
      for (let i = 0; i + 1 < pedidas.length; i++) if (con.has(pedidas[i] + pedidas[i + 1])) { con.add(pedidas[i]); con.add(pedidas[i + 1]); }
      if (!esElModelo(con)) return false;
      if (suelto) return true;
      // "Pro" o "Max" detrás del chip ("A18 Pro", "M4 Max") es el nombre del chip, no otra variante.
      const variantesDelTitulo = palabras.filter((w, i) => VARIANTES.includes(w) && !/^[am]\d{1,2}$/.test(palabras[i - 1] || ''));
      if (variantesDelTitulo.some(v => !pedidas.includes(v))) return false;
      // "16e", "s25fe": el número pedido seguido de letras es otro modelo.
      if (pedidas.some(w => /^[a-z]?\d+$/.test(w) && palabras.some(p => p !== w && !esMedida(p) && new RegExp(`^${w}[a-z]{1,2}$`).test(p)))) return false;
      return !ES_FUNDA.test(tituloLimpio.replace(ESTUCHE_PROPIO, ' '));
    },
  };
}

// Con cuántas fotos del modelo no hace falta seguir preguntando: las que el sistema puede
// elegir solo, o sea del color pedido (si hay) y de la página de un producto.
const FOTOS_QUE_ALCANZAN = 4;

/**
 * Las candidatas para elegir a mano, sin bajar nada: la elección es del dueño. Primero el
 * script de Ecommodo, una vez por cada consulta del producto (`consultasDeFoto`) hasta
 * juntar las fotos que alcanzan; SerpApi solo si no trajo ninguna que sirva. `consulta`
 * es lo que se buscó, `motor` quién contestó y `fuentes` qué pasó con cada fuente
 * consultada (cuántas fotos trajo, o por qué no contestó), para mostrarlo cuando un
 * producto queda sin fotos. `color` es el que se buscó y se pidió confirmar (`colorDeFoto`):
 * puede salir del nombre aunque el campo venga vacío, y el sistema lo necesita para no
 * marcar solas las fotos que no lo nombran.
 */
export async function candidatosDeFotos(env, { nombre, titulo, color: delCampo, esAccesorio }) {
  const color = colorDeFoto({ nombre, color: delCampo });
  const consultas = consultasDeFoto({ nombre, titulo, color });
  const opciones = { nombre, titulo, color, esAccesorio };
  // Las que el sistema puede elegir solo; `seguras`, sin contar las notebooks "parecidas".
  const elegibles = (lista, seguras) => candidatasDeResultados(lista, { ...opciones, max: 99 }).filter(c => !c.listado && (c.color || !color) && !(seguras && c.aproximada)).length;
  const resultados = [], fuentes = {}, hechas = [];
  for (const [i, q] of consultas.entries()) {
    // Si después hay otra consulta (una notebook buscada por su código), esta solo alcanza
    // con fotos que nombren el código: las parecidas las encuentra mejor la que sigue.
    const quedaOtra = i < consultas.length - 1;
    const propio = await buscarComoEcommodo(q, { alcanza: lista => elegibles([...resultados, ...lista], quedaOtra) >= FOTOS_QUE_ALCANZAN });
    hechas.push(q);
    resultados.push(...propio.resultados);
    sumarFuentes(fuentes, propio.fuentes);
    if (elegibles(resultados, true) >= FOTOS_QUE_ALCANZAN) break;
  }
  let candidatos = candidatasDeResultados(resultados, opciones), motor = 'ecommodo';
  if (!candidatos.length && env.SERPAPI_KEY && consultas.length) {
    const pagos = await buscarEnSerpApi(env, consultas[0]).then(r => { fuentes.serpapi = r.length; return r; }, e => { fuentes.serpapi = e.message; return []; });
    candidatos = candidatasDeResultados(pagos, opciones);
    motor = 'serpapi';
  }
  const consulta = hechas.join(' · ');
  if (!candidatos.length) console.log('fotos sin candidatas', consulta, JSON.stringify(fuentes));
  // Google Imágenes trae mucha basura para esto (lo vio Juni el 12/10/2026): queda apagado
  // salvo que FOTOS_GOOGLE sea "si". Lo manual de verdad es pegar el link de la foto.
  const google = env.FOTOS_GOOGLE === 'si' && consultas.length ? await buscarEnGoogleImagenes(env, consultas[0]).catch(e => { console.log('google imágenes', e.message); return []; }) : [];
  return { consulta, motor: candidatos.length ? motor : '', fuentes, color, candidatos: [...candidatos, ...candidatosDeGoogle(google, opciones)] };
}

/**
 * Suma a `fuentes` lo que contestó cada buscador en otra consulta del mismo producto: las
 * cantidades se suman, y un motivo de falla queda solo si esa fuente no trajo nada.
 */
function sumarFuentes(fuentes, otras) {
  for (const [k, v] of Object.entries(otras || {})) {
    const antes = fuentes[k];
    if (typeof v === 'number') fuentes[k] = (typeof antes === 'number' ? antes : 0) + v;
    else if (typeof antes !== 'number' || !antes) fuentes[k] = v;
  }
  return fuentes;
}

/**
 * Baja y sube las fotos que el dueño eligió. Los nombres salen de `base` y `desde`
 * (base-3, base-4…), con la extensión real de cada imagen.
 */
export async function traerFotos(env, { base, desde, urls }, token) {
  const subidos = [], fallidas = [];
  let n = Math.max(1, Number(desde) || 1);
  for (const url of urls) {
    const img = await bajarImagen(url, { externa: true });
    if (!img) { fallidas.push(url); continue; }
    const archivo = `${base}${n > 1 ? '-' + n : ''}.${img.ext}`;
    await subirAStorage(env, archivo, img, token);
    subidos.push(archivo);
    n++;
  }
  return { subidos, fallidas };
}

/** Los resultados de Amazon vía SerpApi. Gasta una consulta del cupo. */
async function buscarEnSerpApi(env, q) {
  const u = `${SERP}?engine=amazon&amazon_domain=amazon.com&k=${encodeURIComponent(q)}&api_key=${env.SERPAPI_KEY}`;
  const r = await fetch(u);
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(`SerpApi: ${d.error || r.status}`);
  return d.organic_results || [];
}

/**
 * Los resultados de una búsqueda: primero el script de Ecommodo, que no usa ninguna
 * clave; si no trae nada, SerpApi (cuando hay clave).
 */
export async function buscarEnAmazon(env, q) {
  const { resultados, fuentes } = await buscarComoEcommodo(q);
  if (resultados.length) return resultados;
  console.log('el script de fotos no trajo nada', q, JSON.stringify(fuentes));
  if (!env.SERPAPI_KEY) return [];
  return buscarEnSerpApi(env, q);
}

/** Baja una imagen. Devuelve {bytes, ext} o null si no es una imagen. `externa`: una URL que eligió el dueño, de cualquier host público. */
export async function bajarImagen(url, { externa = false } = {}) {
  if (!(externa ? urlPublicaSegura(url) : urlImagenPermitida(url))) return null;
  // Sin seguir redirecciones: una imagen de Amazon no debería redirigir a otro host, y
  // Cloudflare no acepta redirect "error" (solo "follow" o "manual"), así que se corta a mano.
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return null;   // un 3xx también es "no ok"
  const tipo = r.headers.get('content-type') || '';
  const ext = tipo.includes('png') ? 'png' : tipo.includes('webp') ? 'webp' : tipo.includes('jpeg') || tipo.includes('jpg') ? 'jpg' : null;
  if (!ext) return null;
  if (Number(r.headers.get('content-length')) > MAX_IMAGEN) { await r.body?.cancel(); return null; }
  if (!r.body) return null;
  const lector = r.body.getReader();
  const partes = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.length;
      if (total > MAX_IMAGEN) { await lector.cancel(); return null; }
      partes.push(value);
    }
  } finally { lector.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const parte of partes) { bytes.set(parte, offset); offset += parte.length; }
  if (bytes.length < 5000) return null;   // un placeholder, no una foto
  return { bytes, ext };
}

const TIPOS = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** El nombre de un archivo de `fotos/`, como los arma el sistema (el mismo patrón que storage.rules). */
export const esArchivoDeFoto = nombre => /^[a-z0-9][a-z0-9-]{0,118}[.](jpe?g|png|webp)$/.test(String(nombre || ''));

/**
 * Una foto de `fotos/`, tal cual está en Storage. El bucket no deja que una página lea los
 * píxeles de sus imágenes (no manda cabeceras CORS); el sistema las pide por acá para
 * medir el recuadro del producto. Devuelve `{ bytes, tipo }` o null si no existe.
 */
export async function leerFoto(env, archivo) {
  if (!esArchivoDeFoto(archivo)) return null;
  const r = await fetch(`https://storage.googleapis.com/${env.FOTOS_BUCKET || FOTOS_BUCKET}/${FOTOS_CARPETA}/${archivo}`, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return null;
  const tipo = r.headers.get('content-type') || '';
  if (!tipo.startsWith('image/') || Number(r.headers.get('content-length')) > MAX_IMAGEN) { await r.body?.cancel(); return null; }
  return { bytes: await r.arrayBuffer(), tipo };
}

/**
 * Una foto de una de las tiendas, para medirla: BestBuy no deja que una página lea los
 * píxeles de sus imágenes, así que el sistema la pide por acá. Solo las tres tiendas
 * (`urlImagenPermitida`). Devuelve `{ bytes, tipo }` o null.
 */
export async function leerFotoDeTienda(url) {
  const img = await bajarImagen(url);
  return img && { bytes: img.bytes, tipo: TIPOS[img.ext] };
}

/** La URL de subida de la API REST de Storage para un archivo de `fotos/`. Exportado para el test. */
export function urlSubidaStorage(bucket, archivo) {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o?uploadType=media&name=${encodeURIComponent(`${FOTOS_CARPETA}/${archivo}`)}`;
}

/**
 * Sube (o pisa) un archivo en `fotos/` de Firebase Storage con el token del dueño. Si el
 * token no es del dueño o no es una imagen, las reglas de Storage lo rechazan (403).
 */
export async function subirAStorage(env, nombre, { bytes, ext }, token) {
  if (!token) throw new Error('falta el token del dueño');
  const r = await fetch(urlSubidaStorage(env.FOTOS_BUCKET || FOTOS_BUCKET, nombre), {
    method: 'POST',
    headers: { Authorization: `Firebase ${token}`, 'Content-Type': TIPOS[ext] || 'image/jpeg' },
    body: bytes,
  });
  if (!r.ok) throw new Error(`Storage respondió ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return nombre;
}

/**
 * El trabajo completo para un producto: buscar, elegir, bajar y subir. Devuelve los
 * nombres de archivo subidos (vacío si no encontró nada usable).
 */
export async function fotosParaProducto(env, { nombre, gb, color, esAccesorio }, token) {
  const q = [nombreParaAmazon(nombre), gb, nombreParaAmazon(color)].filter(Boolean).join(' ');
  const resultados = await buscarEnAmazon(env, q);
  const urls = elegirImagenes(resultados, { nombre, color, esAccesorio });
  const base = slugFoto(nombre) + (color ? '-' + slugFoto(color) : '');
  const subidos = [];
  for (let i = 0; i < urls.length; i++) {
    const img = await bajarImagen(urls[i]);
    if (!img) continue;
    const archivo = `${base}${subidos.length ? '-' + (subidos.length + 1) : ''}.${img.ext}`;
    await subirAStorage(env, archivo, img, token);
    subidos.push(archivo);
  }
  return { consulta: q, candidatos: resultados.length, subidos };
}
