/**
 * shared/publicar-sola: cuándo la tienda se puede publicar sola.
 *
 * Con "Publicar sola" activado (Catálogo web), el sistema publica la tienda unos segundos
 * después del último cambio, sin que nadie toque el botón. Publicar es escribir el
 * documento que lee la tienda, el bot y el Worker que cobra: hacerlo solo exige estar
 * seguro de que lo que se va a escribir es cierto. Acá está esa decisión, sin Firebase ni
 * pantalla, para poder probarla. Lo que la rodea (escuchar los datos, esperar, escribir)
 * está en `modulos/publicar-sola.js`.
 *
 * Nunca se publica sola:
 *   - con datos sin confirmar por el servidor. Al abrir, Firestore muestra primero lo que
 *     quedó en el caché del navegador, que puede ser de ayer: publicar eso volvería a
 *     ofrecer un equipo vendido. Tampoco con un guardado propio que todavía no llegó;
 *   - una tienda vacía, ni una que pierde más de la mitad de sus productos de un saque:
 *     casi siempre es una carga a medias o una lista borrada sin querer. Eso se publica a
 *     mano, mirando;
 *   - desde un dispositivo con una versión del sistema más vieja que la que publicó
 *     último: arma los productos distinto y los dos se pisarían sin parar;
 *   - el mismo contenido una y otra vez: si lo que este dispositivo publica vuelve a
 *     quedar "viejo" enseguida, otro está publicando algo distinto. Se frena y se avisa.
 */

/** Cuánto se espera después del último cambio antes de publicar, en segundos. */
export const ESPERA_SEG = 15;
/** Cuántas veces puede este dispositivo publicar el mismo contenido en diez minutos. */
export const MAX_REPETIDAS = 3;
export const VENTANA_REPETIDAS_MS = 10 * 60_000;
/** Tope de publicaciones solas por hora y por dispositivo, por si todo lo demás falla. */
export const MAX_POR_HORA = 60;
/** Desde cuántos productos publicados se mira si la tienda se achica de golpe. */
const MINIMO_PARA_ACHIQUE = 20;

/** La espera configurada (`cfg.catalogoAutoEsperaSeg`), en milisegundos: entre 1 segundo y 5 minutos. */
export function esperaDe(cfg) {
  const seg = Number(cfg?.catalogoAutoEsperaSeg);
  return Math.round(Math.min(300, Math.max(1, Number.isFinite(seg) && seg > 0 ? seg : ESPERA_SEG)) * 1000);
}

/** El sello de versión que hay en un texto ("v2026.12.04-B · Node.js" → "v2026.12.04-B"), o ''. */
export const selloDe = texto => (/v\d{4}\.\d{2}\.\d{2}-[A-Z]/.exec(String(texto || '')) || [''])[0];

/** Una huella corta de un texto largo (FNV-1a), para reconocer el mismo contenido sin guardarlo. */
export function huellaDe(texto) {
  let h = 0x811c9dc5;
  const s = String(texto || '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + '.' + s.length;
}

const MENSAJES = {
  'nunca-publicada': () => 'La primera publicación se hace a mano: tocá Publicar.',
  'version-vieja': () => 'Este dispositivo tiene una versión vieja del sistema: recargá la página para que vuelva a publicar sola.',
  vacia: () => 'La tienda quedaría vacía, así que no la publico sola. Si está bien, tocá Publicar.',
  achique: e => `La tienda pasaría de ${e.productosAntes} a ${e.productosAhora} productos, así que no la publico sola. Si está bien, tocá Publicar.`,
  repetida: () => 'Otro dispositivo está publicando algo distinto a lo de este. Recargá la página en los dos; mientras tanto no publico sola.',
  demasiadas: () => 'Se publicó muchísimas veces en la última hora: por las dudas dejé de publicar sola. Tocá Publicar.',
};

/**
 * Qué hacer con la tienda en este momento.
 *
 * `e`: {
 *   activa            el interruptor "Publicar sola"
 *   esDuenio          la cuenta es la dueña de lo publicado
 *   hayPublicado      ya hay una publicación (la primera es siempre a mano)
 *   hayCambios        lo que se publicaría ahora difiere de lo publicado
 *   ocupada           hay otra publicación en curso
 *   confirmado        todas las fuentes vienen del servidor y no hay guardados pendientes
 *   selloPropio, selloPublicado   la versión de este sistema y la del que publicó último
 *   productosAhora, productosAntes
 *   propias           [{ cuando, huella }] lo que este dispositivo ya publicó solo
 *   huella            la del contenido que se publicaría
 *   ahora             Date.now()
 * }
 *
 * Devuelve `{ accion, motivo, mensaje }`. `accion`:
 *   'nada'      no hay nada que publicar (o está apagada)
 *   'esperar'   todavía no se puede; se vuelve a mirar después
 *   'frenar'    hay cambios que no se publican solos: `mensaje` dice por qué, para mostrarlo
 *   'publicar'  se publica
 */
export function decidirPublicacionSola(e = {}) {
  const r = (accion, motivo) => ({ accion, motivo, mensaje: accion === 'frenar' ? MENSAJES[motivo](e) : '' });
  if (!e.activa || !e.esDuenio) return r('nada', 'apagada');
  if (!e.hayPublicado) return r('frenar', 'nunca-publicada');
  if (!e.hayCambios) return r('nada', 'al-dia');
  if (e.ocupada) return r('esperar', 'publicando');
  if (!e.confirmado) return r('esperar', 'sin-confirmar');
  if (e.selloPropio && e.selloPublicado && e.selloPublicado > e.selloPropio) return r('frenar', 'version-vieja');
  const ahora = Number(e.productosAhora) || 0, antes = Number(e.productosAntes) || 0;
  if (!ahora) return r('frenar', 'vacia');
  if (antes >= MINIMO_PARA_ACHIQUE && ahora < antes / 2) return r('frenar', 'achique');
  const propias = Array.isArray(e.propias) ? e.propias : [];
  const hace = ms => propias.filter(p => e.ahora - p.cuando < ms);
  if (hace(VENTANA_REPETIDAS_MS).filter(p => p.huella === e.huella).length >= MAX_REPETIDAS) return r('frenar', 'repetida');
  if (hace(3_600_000).length >= MAX_POR_HORA) return r('frenar', 'demasiadas');
  return r('publicar', '');
}
