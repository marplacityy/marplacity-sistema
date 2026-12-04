/**
 * shared/buscar-tienda: el buscador de la tienda.
 *
 * Quien busca escribe palabras, no la frase exacta del producto: "samsung ultra", "iphone
 * 18 256", "notebook hp". Hasta el 4/12/2026 se buscaba la frase entera tal cual, y esas
 * tres volvían vacías teniendo los productos publicados. Acá cada palabra tiene que
 * estar, en cualquier orden; no importan los acentos, las mayúsculas ni el plural, y un
 * producto también se encuentra por cómo lo llama la gente aunque la tienda lo nombre
 * distinto: "reloj" para un Apple Watch, "cargador" para un Power Adapter, "negro" para
 * un Black, "auriculares" para unos AirPods.
 *
 * Son funciones puras: la tienda arma una vez el índice de cada producto y después solo
 * compara palabras.
 */

/** Minúsculas, sin acentos ni signos, y la capacidad pegada a su número ("256 GB" → "256gb"). */
export const normalizar = texto => String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/(\d)\s+(gb|tb|mm)\b/g, '$1$2').replace(/[^a-z0-9]+/g, ' ').trim();

// Las palabras que no dicen nada del producto: "funda para iphone" busca funda e iphone.
const DE_RELLENO = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'y', 'en', 'un', 'una', 'por', 'al']);

// Cómo le dice la gente a lo que hay en cada categoría. Una categoría creada a mano desde
// el sistema toma las palabras de su sección.
const POR_CATEGORIA = {
  'iphone nuevos': 'celular telefono smartphone', 'iphone usados': 'celular telefono smartphone',
  'celulares samsung': 'celular telefono smartphone', 'celulares xiaomi': 'celular telefono smartphone',
  'celulares motorola': 'celular telefono smartphone', 'otros celulares': 'celular telefono smartphone',
  'ipad nuevos': 'tablet tableta', 'tablets': 'tablet tableta',
  'macbook nuevas': 'notebook laptop computadora compu portatil', 'macbooks': 'notebook laptop computadora compu portatil',
  'notebooks': 'notebook laptop computadora compu portatil',
  'airpods': 'auricular audifono', 'auriculares': 'auricular audifono',
  'parlantes': 'parlante altavoz bocina speaker',
  'apple watch nuevos': 'reloj smartwatch', 'otros smartwatch': 'reloj smartwatch', 'smartwatch': 'reloj smartwatch',
  'accesorios de carga': 'cargador carga accesorio',
  'accesorios iphone': 'accesorio', 'accesorios ipad': 'accesorio', 'accesorios apple': 'accesorio',
  'fundas y protectores': 'funda protector vidrio accesorio', 'otros accesorios': 'accesorio',
  'consolas': 'consola videojuego juego gaming',
  'smart tv': 'tele televisor television',
  'monitores': 'monitor pantalla',
};

// Lo que dice el nombre, casi siempre en inglés, y cómo se lo busca.
const POR_NOMBRE = [
  [/\bpencil\b/, 'lapiz'],
  [/\bkeyboard\b/, 'teclado'],
  [/\bcase\b|\bcover\b|\bfolio\b/, 'funda'],
  [/\badapter\b|\bcharger\b/, 'cargador'],
  [/\bjoystick\b|\bdualsense\b|\bcontroller\b/, 'joystick mando control'],
  [/\bplaystation\b|\bps[345]\b/, 'playstation play'],
  [/\bwatch\b/, 'reloj'],
  [/\bairpods\b|\bbuds\b|\bearpods\b/, 'auricular'],
  [/\bjbl\b|\bboombox\b|party ?box/, 'parlante'],
  [/\btv\b/, 'tele televisor'],
  [/\bbundle\b/, 'combo'],
];

// Los colores vienen como los nombra el fabricante; se buscan en castellano.
const COLOR_EN_CASTELLANO = {
  black: 'negro', white: 'blanco', blue: 'azul', pink: 'rosa', silver: 'plateado plata', gold: 'dorado', gray: 'gris', grey: 'gris',
  green: 'verde', red: 'rojo', purple: 'violeta', violet: 'violeta', yellow: 'amarillo', orange: 'naranja', titanium: 'titanio',
  graphite: 'grafito', lavender: 'lavanda', lavander: 'lavanda',
};

/**
 * Todo lo que se puede buscar de un producto: su título y su nombre, la capacidad, el
 * color, el estado, la categoría, las etiquetas que le puso la IA y las palabras con las
 * que la gente lo llama. El nombre de la sección no entra: "Parlantes y auriculares"
 * haría aparecer un parlante al buscar auriculares.
 *
 *   palabras  cada palabra, suelta
 *   texto     todas juntas, separadas por un espacio
 *   compacto  todas pegadas: para "iphone18" o "promax", escritos sin el espacio
 */
export function indiceDeBusqueda(p, { categoria = p?.categoria || '', rubro = '' } = {}) {
  const propio = normalizar([p?.titulo, p?.nombre, p?.gb, p?.color, p?.estado].filter(Boolean).join(' '));
  const cat = normalizar(categoria), seccion = normalizar(rubro);
  const extra = [
    cat, normalizar(p?.keywords),
    POR_CATEGORIA[cat] || POR_CATEGORIA[seccion] || '',
    ...POR_NOMBRE.filter(([re]) => re.test(propio)).map(([, palabras]) => palabras),
    ...propio.split(' ').map(w => COLOR_EN_CASTELLANO[w] || ''),
    (p?.condicion || 'nuevo') === 'usado' ? 'usado' : 'nuevo',
  ].filter(Boolean).join(' ');
  const texto = `${propio} ${extra}`.trim();
  return { palabras: [...new Set(texto.split(' '))], texto, compacto: propio.replace(/ /g, '') };
}

/** Las palabras de lo que se escribió en el buscador, sin las de relleno. */
export function palabrasBuscadas(consulta) {
  const todas = normalizar(consulta).split(' ').filter(Boolean);
  const utiles = todas.filter(w => !DE_RELLENO.has(w));
  return utiles.length ? utiles : todas;
}

// "auriculares" también es "auricular", y "relojes", "reloj".
const formasDe = palabra => {
  const formas = [palabra];
  if (palabra.length > 3 && palabra.endsWith('s')) formas.push(palabra.slice(0, -1));
  if (palabra.length > 4 && palabra.endsWith('es')) formas.push(palabra.slice(0, -2));
  return formas;
};

function estaLaPalabra(indice, palabra) {
  // Un número tiene que ser ese número: "16" es el iPhone 16 o los 16GB, no el chip A16
  // ni los 160 dólares.
  if (/^\d+$/.test(palabra)) return indice.palabras.some(w => w.startsWith(palabra) && !/\d/.test(w.charAt(palabra.length)));
  return formasDe(palabra).some(f => indice.palabras.some(w => w.startsWith(f)) || f.length >= 4 && indice.texto.includes(f))
    || palabra.length >= 5 && indice.compacto.includes(palabra);
}

/** Si un producto (su índice) tiene todas las palabras buscadas. Sin palabras, coincide todo. */
export const coincideBusqueda = (indice, palabras) => palabras.every(palabra => estaLaPalabra(indice, palabra));
