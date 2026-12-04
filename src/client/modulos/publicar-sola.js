/**
 * modulos/publicar-sola: la tienda se publica sola unos segundos después de cada cambio.
 *
 * Se activa con el interruptor "Publicar sola" de Catálogo web (`cfg.catalogoAutoPublicar`)
 * y trabaja desde cualquier pantalla: vender un equipo en el punto de venta lo saca de la
 * tienda, cambiar un precio en Stock lo actualiza. Funciona mientras el sistema esté
 * abierto en algún dispositivo del dueño; no hay nada del lado del servidor.
 *
 * Cómo:
 *   1. escucha las ocho fuentes de las que sale la tienda (stock, consignación,
 *      inventario, listas, configuración, base de conocimiento, fotos y lo publicado) con
 *      `includeMetadataChanges`, para saber de cada una si lo que hay en pantalla está
 *      confirmado por el servidor. Son las mismas consultas que ya escucha `core/datos.js`:
 *      Firestore las comparte, no se leen de nuevo;
 *   2. cada novedad de cualquiera reinicia una espera (`esperaDe`, 15 segundos): así una
 *      seguidilla de cambios sale en una sola publicación;
 *   3. al terminar la espera mide las miniaturas que falten y decide
 *      (`decidirPublicacionSola`, en `shared/`, con los motivos para no publicar);
 *   4. publica con la misma escritura que el botón (`escribirTienda`).
 *
 * Lo que no se publica solo (tienda vacía, una que pierde la mitad de los productos, un
 * dispositivo con versión vieja) queda explicado en el cartel de Catálogo web y se avisa
 * una vez con un cartel, porque puede pasar mientras se está en otra pantalla.
 */
import { onSnapshot, setDoc } from 'firebase/firestore';
import { decidirPublicacionSola, esperaDe, selloDe, huellaDe } from '../../shared/publicar-sola.js';
import { contextoApp } from '../core/estado.js';
import { showToast, requiereDuenoDelLocal } from '../core/interfaz.js';
import { setSyncDot } from '../core/datos.js';
import { estadoDeLaTienda, listasConfirmadas, publicando, conLaPublicacionTomada, medirMiniaturas, escribirTienda, renderCatalogo } from './catalogo.js';

const REINTENTO_MS = 20_000;   // cada cuánto se vuelve a mirar mientras no se puede publicar

let escuchas = [];             // cómo dejar de escuchar cada fuente
let CONFIRMADA = {};           // fuente → su último estado vino del servidor y no tiene guardados pendientes
let reloj = null;
let freno = '';                // por qué los cambios que hay no se publican solos, para mostrarlo
let avisado = '';              // el último freno que se avisó con un cartel
const PROPIAS = [];            // { cuando, huella } de lo que este dispositivo publicó solo

const activa = () => !!contextoApp.uid && !!contextoApp.cfg?.catalogoAutoPublicar && !!contextoApp.puedeAdministrarLocal;

/** De dónde sale la tienda: cada fuente con su consulta o su documento. */
const fuentes = () => ({
  stock: contextoApp.myQ(contextoApp.stockCol),
  consignacion: contextoApp.myQ(contextoApp.consigCol),
  inventario: contextoApp.myQ(contextoApp.invCol),
  listas: contextoApp.myQ(contextoApp.listasCol),
  configuracion: contextoApp.cfgDoc,
  conocimiento: contextoApp.conocDoc,
  fotos: contextoApp.fotosDoc,
  publicado: contextoApp.catalogoDoc,
});

function repintar() {
  if (contextoApp.currentPage === 'catalogo') renderCatalogo();
}

function dejarDeEscuchar() {
  escuchas.forEach(baja => baja());
  escuchas = [];
  CONFIRMADA = {};
  clearTimeout(reloj);
  reloj = null;
  freno = '';
}

function escuchar() {
  for (const [nombre, ref] of Object.entries(fuentes())) {
    escuchas.push(onSnapshot(ref, { includeMetadataChanges: true }, snap => {
      CONFIRMADA[nombre] = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
      programar();
    }, e => {
      // Firestore cierra la escucha que falla (sin permiso, sesión cerrada): se sueltan
      // todas, y la próxima revisión las vuelve a enganchar si corresponde.
      console.warn('Publicar sola dejó de escuchar', nombre, e?.code || e?.message);
      dejarDeEscuchar();
    }));
  }
}

/** Empieza (o reinicia) la espera: se publica cuando pasa ese tiempo sin novedades. */
function programar(ms) {
  clearTimeout(reloj);
  reloj = setTimeout(mirar, ms ?? esperaDe(contextoApp.cfg));
}

function decidir(tienda) {
  return decidirPublicacionSola({
    activa: activa(),
    esDuenio: !!contextoApp.puedeAdministrarLocal,
    hayPublicado: !!contextoApp.catPublicado,
    hayCambios: !tienda.alDia,
    ocupada: publicando(),
    confirmado: Object.keys(fuentes()).every(nombre => CONFIRMADA[nombre]) && listasConfirmadas(),
    selloPropio: selloDe(document.querySelector('.logo-version')?.textContent),
    selloPublicado: contextoApp.catPublicado?.version || '',
    productosAhora: tienda.salen.length,
    productosAntes: tienda.publicados,
    propias: PROPIAS,
    huella: huellaDe(tienda.ahora),
    ahora: Date.now(),
  });
}

/** Terminó la espera: mira cómo está la tienda y publica si corresponde. De a una por vez. */
let mirando = false;
async function mirar() {
  reloj = null;
  if (!activa()) return;
  // Medir miniaturas o escribir puede tardar más que la espera: la que llega mientras
  // tanto no se superpone, vuelve a esperar.
  if (mirando) { programar(); return; }
  mirando = true;
  try { await mirarYPublicar(); } finally { mirando = false; }
}

async function mirarYPublicar() {
  let tienda = estadoDeLaTienda();
  let d = decidir(tienda);
  if (d.accion === 'publicar') {
    // Medir las miniaturas cambia lo que se publica (cada producto lleva su recuadro) y
    // tarda: se hace antes, y se decide de nuevo con lo que haya al terminar.
    await medirMiniaturas();
    if (!activa()) return;
    tienda = estadoDeLaTienda();
    d = decidir(tienda);
  }
  const frenoAntes = freno;
  freno = d.accion === 'frenar' ? d.mensaje : '';
  if (d.accion === 'esperar') programar(REINTENTO_MS);
  if (d.accion === 'frenar' && avisado !== d.motivo) {
    avisado = d.motivo;
    showToast('La tienda no se publicó sola. ' + d.mensaje, true);
  }
  if (d.accion !== 'frenar') avisado = '';
  if (d.accion === 'publicar') {
    const huella = huellaDe(tienda.ahora);
    await conLaPublicacionTomada(async () => {
      setSyncDot('syncing');
      try {
        const n = await escribirTienda();
        PROPIAS.push({ cuando: Date.now(), huella });
        while (PROPIAS.length > 200) PROPIAS.shift();
        showToast(`Tienda actualizada sola ✓ — ${n} producto${n === 1 ? '' : 's'}`);
      } catch (e) {
        showToast('No pude publicar la tienda sola: ' + e.message, true);
        setSyncDot('error');
        programar(REINTENTO_MS);
      }
    });
  }
  if (freno !== frenoAntes) repintar();
}

/**
 * Se llama cuando cambia algo que decide si Publicar sola trabaja: la configuración (el
 * interruptor) o lo publicado (de quién es la tienda). Engancha o suelta las escuchas.
 */
export function revisarPublicarSola() {
  const debe = activa();
  if (debe && !escuchas.length) escuchar();
  if (!debe && escuchas.length) dejarDeEscuchar();
  const llave = document.getElementById('cat-auto');
  if (llave) llave.checked = debe;
}

export function inicializarPublicarSola() {
  /** Para el cartel de Catálogo web: si está activada y, si hay cambios que no publica, por qué. */
  contextoApp.estadoPublicarSola = () => ({ activa: activa(), freno });

  /** El interruptor de Catálogo web. */
  window.catPublicarSola = async function (activar) {
    const llave = document.getElementById('cat-auto');
    if (!requiereDuenoDelLocal()) { llave.checked = false; return; }
    const valor = !!activar;
    try {
      contextoApp.cfg.catalogoAutoPublicar = valor;
      await setDoc(contextoApp.cfgDoc, contextoApp.withUser({ catalogoAutoPublicar: valor }), { merge: true });
      showToast(valor ? 'Publicar sola activado: los cambios llegan a la tienda a los pocos segundos ✓' : 'Publicar sola apagado: la tienda se publica cuando tocás el botón');
    } catch (e) {
      contextoApp.cfg.catalogoAutoPublicar = !valor;
      showToast('No se pudo guardar: ' + e.message, true);
    }
    revisarPublicarSola();
    if (activa()) programar();
    repintar();
  };
}
