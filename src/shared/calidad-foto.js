/**
 * shared/calidad-foto: cuáles de las fotos encontradas valen para la tienda.
 *
 * La búsqueda trae lo que las tiendas muestran para el producto: la foto principal (fondo
 * blanco), pero también fotos de uso, infografías y la misma imagen repetida en varias
 * publicaciones. Acá se decide con los píxeles, no con el título:
 *
 *   - fondo blanco: el borde de la imagen es blanco, o la foto viene recortada al ras del
 *     producto y el blanco asoma en las esquinas o en los cuatro lados (`fondoBlanco`);
 *   - infografías: fondo blanco, pero con títulos, medidas o varios productos sueltos en
 *     vez de uno (`piezasDeFoto`, `esInfografia`);
 *   - resolución: el lado mayor, que se sabe al cargarla;
 *   - repetidas: dos imágenes casi iguales dejan una sola (`huellaDeFoto`).
 *
 * Las funciones reciben los píxeles ya achicados (el navegador los saca de un canvas de
 * `LADO_MEDICION` de lado): no dependen del DOM y se prueban con arreglos. Las medidas
 * son proporcionales al tamaño, así que valen igual con otro lado.
 */

/**
 * El lado del canvas al que se achica cada foto para medirla. Con 32 alcanzaba para el
 * borde; para contar las piezas de una infografía y ver las puntas redondeadas de un
 * equipo hace falta más detalle.
 */
export const LADO_MEDICION = 128;

const BLANCO = 236;   // por canal: el blanco de un JPG nunca es 255 parejo

const esBlancoEn = (rgba, p) => rgba[p * 4] >= BLANCO && rgba[p * 4 + 1] >= BLANCO && rgba[p * 4 + 2] >= BLANCO;

/**
 * Qué tan de fondo blanco es la imagen, de 0 a 1.
 *
 * Lo normal es mirar el borde (un píxel de marco): en una foto de catálogo es blanco. Pero
 * las tiendas recortan muchas de sus fotos principales AL RAS del producto —el frente y el
 * dorso de un teléfono, una notebook abierta— y ahí el borde tiene poco blanco aunque el
 * fondo lo sea. Hasta el 24/11/2026 esas se descartaban como "otro fondo", y eran justo
 * las mejores. Se reconocen de dos maneras, y cualquiera vale como fondo blanco:
 *
 *   - por las esquinas: un equipo tiene las puntas redondeadas y las deja blancas (tres de
 *     las cuatro alcanzan); una foto de uso o una publicidad, no;
 *   - por los lados: el blanco asoma en los cuatro y suma al menos un quinto del borde
 *     (una notebook de frente: blanco a los costados de la pantalla y en las puntas de la
 *     base). Una foto con una franja blanca arriba no pasa: abajo no tiene nada.
 */
export function fondoBlanco(rgba, ancho, alto) {
  if (!(ancho > 0) || !(alto > 0)) return 0;
  const esBlanco = (x, y) => esBlancoEn(rgba, y * ancho + x);
  // Cada lado por separado: arriba, abajo, izquierda y derecha.
  const lados = [0, 0, 0, 0];
  for (let x = 0; x < ancho; x++) { if (esBlanco(x, 0)) lados[0]++; if (esBlanco(x, alto - 1)) lados[1]++; }
  for (let y = 0; y < alto; y++) { if (esBlanco(0, y)) lados[2]++; if (esBlanco(ancho - 1, y)) lados[3]++; }
  // El marco entero, con cada esquina contada una sola vez.
  let blancos = lados[0] + lados[1] + lados[2] + lados[3];
  for (const [x, y] of [[0, 0], [ancho - 1, 0], [0, alto - 1], [ancho - 1, alto - 1]]) if (esBlanco(x, y)) blancos--;
  const total = 2 * (ancho + alto) - 4;
  const borde = total > 0 ? Math.min(1, blancos / total) : (esBlanco(0, 0) ? 1 : 0);
  // Cada esquina: un cuadradito de 1/43 del lado (tres píxeles en la medición de 128).
  const n = Math.max(1, Math.round(Math.min(ancho, alto) / 43));
  const esquinaBlanca = (x0, y0) => {
    let b = 0;
    for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) if (esBlanco(x, y)) b++;
    return b / (n * n) >= 0.85;
  };
  const esquinas = [[0, 0], [ancho - n, 0], [0, alto - n], [ancho - n, alto - n]].filter(([x, y]) => esquinaBlanca(x, y)).length;
  const asoma = (cuantos, largo) => cuantos >= Math.max(1, Math.round(largo * 0.015));
  const enLosCuatroLados = asoma(lados[0], ancho) && asoma(lados[1], ancho) && asoma(lados[2], alto) && asoma(lados[3], alto);
  return esquinas >= 3 || (enLosCuatroLados && borde >= 0.2) ? Math.max(borde, 0.95) : borde;
}

/**
 * De cuántas piezas sueltas está hecha la imagen: los manchones que no son blanco y no se
 * tocan entre sí (los muy chicos —un punto, una letra suelta— no cuentan). Devuelve
 * `{ piezas, principales }`: cuántas son y qué parte de todo lo que no es blanco ocupan
 * las dos más grandes.
 *
 * La foto de un producto es una pieza, o unas pocas (el frente y el dorso, el lápiz, los
 * dos auriculares y su estuche; un equipo blanco se parte en varias porque su cuerpo se
 * confunde con el fondo). Una infografía son muchas: el título, cada renglón, cada ícono.
 */
export function piezasDeFoto(rgba, ancho, alto) {
  const total = Math.max(0, ancho * alto);
  const libre = new Uint8Array(total);   // 1: no es blanco y todavía no se contó
  let noBlanco = 0;
  for (let p = 0; p < total; p++) if (!esBlancoEn(rgba, p)) { libre[p] = 1; noBlanco++; }
  const minimo = Math.max(2, Math.round(total / 800));
  const areas = [], pila = [];
  for (let inicio = 0; inicio < total; inicio++) {
    if (!libre[inicio]) continue;
    libre[inicio] = 0;
    pila.push(inicio);
    let area = 0;
    while (pila.length) {
      const p = pila.pop();
      area++;
      const x = p % ancho, y = (p - x) / ancho;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= ancho || ny >= alto) continue;
          const q = ny * ancho + nx;
          if (libre[q]) { libre[q] = 0; pila.push(q); }
        }
      }
    }
    if (area >= minimo) areas.push(area);
  }
  areas.sort((a, b) => b - a);
  return { piezas: areas.length, principales: noBlanco ? ((areas[0] || 0) + (areas[1] || 0)) / noBlanco : 0 };
}

/**
 * Si esas piezas son las de una infografía y no las de un producto: muchas piezas, o
 * varias sin que una o dos se lleven casi todo ("Qué hay en la caja": el equipo, el
 * cable, el folleto y sus carteles). Medido el 4/12/2026 sobre las candidatas de la
 * tienda: las fotos de producto dieron de 1 a 7 piezas (7 un equipo blanco) y las
 * infografías, de 9 a 26. Entre medio queda "el equipo en todos sus colores" con su
 * título, que dio 8: no se descarta, pero `elegirFotos` no lo pone de foto principal.
 */
export const esInfografia = ({ piezas = 0, principales = 1 } = {}) => piezas >= 9 || (piezas >= 5 && principales < 0.75);

/**
 * La huella de una imagen: 64 bits que dicen, en una grilla de 9 × 8, si cada zona es más
 * clara que la de su derecha. Dos fotos iguales con otro tamaño o compresión dan casi la
 * misma huella; dos ángulos distintos del producto, no.
 */
export function huellaDeFoto(rgba, ancho, alto) {
  const COLS = 9, FILAS = 8;
  const gris = [];
  for (let f = 0; f < FILAS; f++) {
    for (let c = 0; c < COLS; c++) {
      const x0 = Math.floor(c * ancho / COLS), x1 = Math.max(x0 + 1, Math.floor((c + 1) * ancho / COLS));
      const y0 = Math.floor(f * alto / FILAS), y1 = Math.max(y0 + 1, Math.floor((f + 1) * alto / FILAS));
      let suma = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * ancho + x) * 4;
        suma += rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
        n++;
      }
      gris.push(n ? suma / n : 0);
    }
  }
  let bits = '';
  // Con un margen de dos niveles de gris: en una zona pareja (el fondo blanco) el ruido del
  // JPG no tiene que cambiar ningún bit.
  for (let f = 0; f < FILAS; f++) for (let c = 0; c < COLS - 1; c++) bits += gris[f * COLS + c] > gris[f * COLS + c + 1] + 2 ? '1' : '0';
  return bits;
}

/** En cuántos bits difieren dos huellas. */
export function distanciaDeHuellas(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

export const FOTOS_POR_PRODUCTO = 5;

/**
 * Ordena las candidatas y marca las que quedan elegidas.
 *
 * `candidatas`: [{ url, ancho, alto, blanco (0..1 o null si no se pudo medir), huella,
 * infografia, piezas }]. Se eligen hasta `max`, solo de fondo blanco, que no sean
 * infografías y con el lado mayor de al menos `minLado`, primero las de más resolución
 * (de 1500 px para arriba valen igual: ahí manda el orden en que las devolvió la búsqueda,
 * que es por parecido). La primera es la foto principal, así que van detrás las que
 * sirven pero no para eso: las muy alargadas —el canto de una notebook, el costado de un
 * teléfono— y las de muchas piezas, que sin llegar a infografía suelen ser el equipo en
 * todos sus colores con un título encima. Las demás quedan a la vista, sin marcar y con
 * el motivo en `nota`, por si el dueño quiere sumarlas a mano.
 */
export function elegirFotos(candidatas, { max = FOTOS_POR_PRODUCTO, minLado = 500, minBlanco = 0.9 } = {}) {
  const lista = (Array.isArray(candidatas) ? candidatas : []).map((c, orden) => ({ ...c, orden, elegida: false, nota: '' }));
  const lado = c => Math.max(Number(c.ancho) || 0, Number(c.alto) || 0);
  const alargada = c => { const p = (Number(c.ancho) || 0) / (Number(c.alto) || 1); return p > 2.5 || (p > 0 && p < 0.3); };
  const noDePortada = c => (alargada(c) || (Number(c.piezas) || 0) >= 6 ? 1 : 0);
  for (const c of lista) {
    if (c.blanco == null) c.nota = 'no se pudo medir';
    else if (c.blanco < minBlanco) c.nota = 'otro fondo';
    else if (c.infografia) c.nota = 'infografía';
    else if (lado(c) < minLado) c.nota = 'chica';
  }
  const aptas = lista.filter(c => !c.nota).sort((a, b) => noDePortada(a) - noDePortada(b) || Math.min(lado(b), 1500) - Math.min(lado(a), 1500) || a.orden - b.orden);
  const elegidas = [];
  for (const c of aptas) {
    if (elegidas.some(e => distanciaDeHuellas(e.huella, c.huella) <= 4)) { c.nota = 'repetida'; continue; }
    if (elegidas.length < max) { c.elegida = true; elegidas.push(c); }
  }
  const puesto = new Map(elegidas.map((c, i) => [c, i]));
  const peso = c => c.elegida ? 0 : !c.nota ? 1 : c.nota === 'repetida' ? 3 : 2;
  return lista.sort((a, b) => peso(a) - peso(b) || (puesto.get(a) ?? 0) - (puesto.get(b) ?? 0) || Math.min(lado(b), 1500) - Math.min(lado(a), 1500) || a.orden - b.orden)
    .map(({ orden, ...c }) => c);
}

// ── Miniaturas parejas ───────────────────────────────────────
//
// Cada foto trae su propio margen blanco: en una el teléfono ocupa casi todo el cuadro y
// en otra la mitad, y en la tienda quedan unos grandes y otros chicos. El sistema mide
// una vez dónde está el producto dentro de la foto (`cajaDeFoto`) y la tienda agranda la
// miniatura lo justo para que todos ocupen lo mismo (`ajusteDeMiniatura`). La foto no se
// toca: en la página del producto se ve entera, como es.

/**
 * Dónde está el producto dentro de la foto: `[x0, y0, x1, y1]` de 0 a 1, el recuadro de
 * todo lo que no es fondo blanco. Una fila o columna cuenta si tiene algo más que un par
 * de puntos sueltos (el ruido del JPG). Si la foto no tiene fondo blanco devuelve el
 * cuadro entero.
 */
export function cajaDeFoto(rgba, ancho, alto) {
  const filas = new Uint16Array(alto), columnas = new Uint16Array(ancho);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4;
      if (rgba[i] < BLANCO || rgba[i + 1] < BLANCO || rgba[i + 2] < BLANCO) { filas[y]++; columnas[x]++; }
    }
  }
  const extremos = (cuentas, minimo) => {
    let desde = 0, hasta = cuentas.length - 1;
    while (desde < cuentas.length && cuentas[desde] < minimo) desde++;
    while (hasta > desde && cuentas[hasta] < minimo) hasta--;
    return desde >= cuentas.length ? null : [desde, hasta + 1];
  };
  const fx = extremos(columnas, Math.max(2, Math.round(alto * 0.02)));
  const fy = extremos(filas, Math.max(2, Math.round(ancho * 0.02)));
  if (!fx || !fy) return [0, 0, 1, 1];
  const r = n => Math.round(n * 1000) / 1000;
  return [r(fx[0] / ancho), r(fy[0] / alto), r(fx[1] / ancho), r(fy[1] / alto)];
}

/**
 * Cuánto agrandar y correr la miniatura para que el producto ocupe todo el espacio de la
 * tarjeta, a partir de `[x0, y0, x1, y1, proporción]` (proporción = ancho / alto de la
 * foto). Devuelve `{ k, dx, dy }`: la escala y el corrimiento del centro, en fracciones
 * del espacio de la foto; o null si no hay nada que ajustar (ya lo ocupa, o el dato no
 * sirve). `max` evita agrandar de más una foto donde el producto es un punto.
 */
export function ajusteDeMiniatura(caja, { max = 2.5 } = {}) {
  if (!Array.isArray(caja) || caja.length < 5 || !caja.every(n => Number.isFinite(Number(n)))) return null;
  const [x0, y0, x1, y1, a] = caja.map(Number);
  if (!(a > 0) || !(x1 > x0) || !(y1 > y0) || x0 < 0 || y0 < 0 || x1 > 1 || y1 > 1) return null;
  // La foto se muestra entera dentro de un cuadrado: qué parte de su lado ocupa cada dimensión.
  const ladoX = a >= 1 ? 1 : a, ladoY = a >= 1 ? 1 / a : 1;
  const k = Math.min(1 / ((x1 - x0) * ladoX), 1 / ((y1 - y0) * ladoY), max);
  if (!(k >= 1.04)) return null;
  const r = (n, d) => Math.round(n * d) / d;
  return { k: r(k, 100), dx: r(-((x0 + x1) / 2 - 0.5) * ladoX, 1000), dy: r(-((y0 + y1) / 2 - 0.5) * ladoY, 1000) };
}
