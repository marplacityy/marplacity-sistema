import { CATEGORIAS_CATALOGO, esUsado, slugFoto, armarMapaFotos, categoriaDe, rubroDe, borradorDescripcion, capacidadPareja, separarColor } from '../../shared/catalogo.js';
import { idDeItemLista, migrarIdsDeLista, gruposDuplicados, precioUnificado, ofertaMasBarata, REGLAS_PRECIO } from '../../shared/duplicados.js';
import { cajaDeFoto, ajusteDeMiniatura } from '../../shared/calidad-foto.js';
import { fotosGuardadasPara, buscarEntreGuardadas, indiceDeFotos, fotosCompartidas } from '../../shared/fotos-guardadas.js';
import { on } from '../../shared/seguridad.js';
import { configuracion } from '../core/config-publica.js';
/** modulos/catalogo: lógica preservada de la aplicación original. */
import { contextoApp } from '../core/estado.js';
import { esc, showToast, requiereDuenoDelLocal } from '../core/interfaz.js';
import { setSyncDot } from '../core/datos.js';
import { listarFotos, subirFoto } from '../core/fotos.js';
import { FOTOS_BASE } from '../../shared/sitio.js';
import { selloDe } from '../../shared/publicar-sola.js';
import { updateDoc, doc, setDoc, getDocFromServer, getDocsFromServer } from 'firebase/firestore';
import { kbUltimaLista, kbFecha, PROVEEDORES_BASE } from './conocimiento.js';
import { msDe } from './instagram.js';
import { workerHeaders, textoDeIA } from './reportes.js';
export function pintarBadgePedidos() {
  const n = contextoApp.pedidosItems.filter(contextoApp.pedidoAbierto).length;
  const el = document.getElementById('nav-pedidos');
  if (!el) return;
  el.textContent = n;
  el.style.display = n ? 'inline-block' : 'none';
}
export function renderPedidos() {
  ['abiertos', 'todos'].forEach(f => document.getElementById('ped-f-' + f).className = f === contextoApp.pedidosFiltro ? 'btn-save' : 'btn-secondary');
  const lista = contextoApp.pedidosFiltro === 'abiertos' ? contextoApp.pedidosItems.filter(contextoApp.pedidoAbierto) : contextoApp.pedidosItems;
  const cuando = iso => {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  };
  const monto = p => p.pago === 'mp' ? contextoApp.fmtARS(p.montoARS || 0) : contextoApp.fmtUSD(p.montoUSD || 0);
  // A quién pedírselo: la lista que hoy lo tiene más barato. Sale de las listas vigentes,
  // así que acompaña los cambios de precio aunque el pedido sea de ayer.
  const porId = new Map(catalogoCandidatos().filter(c => c._ofertas?.length).map(c => [c.id, c]));
  const pedirA = (l, abierto) => {
    const c = porId.get(l.id);
    if (!c) return abierto && String(l.id || '').startsWith('lista_') ? '<div class="ped-prov sin">Ya no está en ninguna lista vigente</div>' : '';
    const ofertas = [...c._ofertas].sort((a, b) => (a.precioUSD || Infinity) - (b.precioUSD || Infinity));
    const barata = ofertaMasBarata(ofertas);
    const otras = ofertas.filter(o => o !== barata).map(o => `${esc(o.proveedor)} ${o.precioUSD ? contextoApp.fmtUSD(o.precioUSD) : '—'}`);
    return `<div class="ped-prov">📦 Pedíselo a <b>${esc(barata.proveedor)}</b> · ${barata.precioUSD ? contextoApp.fmtUSD(barata.precioUSD) : '—'} en su lista${otras.length ? ` <span class="otras">(${otras.join(' · ')})</span>` : ''}</div>`;
  };
  document.getElementById('ped-body').innerHTML = lista.map(p => {
    const [txt, cls] = contextoApp.PED_ESTADOS[p.estado] || [p.estado, ''];
    const prod = p.producto || {},
      cli = p.cliente || {};
    // Un pedido del carrito trae `items`; los de antes, un solo `producto`.
    const lineas = p.items?.length ? p.items : [{ ...prod, cantidad: 1 }];
    const wa = (cli.whatsapp || '').replace(/\D/g, '');
    const msg = encodeURIComponent(`Hola ${cli.nombre || ''}! Te escribo por tu pedido ${lineas.length > 1 ? `de ${lineas.length} productos` : `del ${prod.nombre || ''}`} en el catálogo de MarplaCity.`);
    return `<tr style="${contextoApp.pedidoAbierto(p) ? '' : 'opacity:.6;'}">
      <td style="font-family:'DM Mono',monospace;font-size:11.5px;">${esc(cuando(p.creado))}<div class="sub" style="font-size:10px;color:var(--text3);">${esc(p.id.slice(0, 8))}</div></td>
      <td>${esc(cli.nombre || '—')}<div class="sub" style="font-size:11px;">${wa ? `<a href="https://wa.me/${wa}?text=${msg}" target="_blank" rel="noopener">📱 ${esc(cli.whatsapp)}</a>` : ''}${cli.email ? ' · ' + esc(cli.email) : ''}</div></td>
      <td>${lineas.map(l => `${l.cantidad > 1 ? `<strong>${esc(l.cantidad)} ×</strong> ` : ''}${esc(l.nombre || '')}<div class="sub" style="font-size:11px;color:var(--text3);">${esc([l.gb, l.color, l.tipo === 'pedido' ? 'a pedido' : ''].filter(Boolean).join(' · '))}</div>${pedirA(l, contextoApp.pedidoAbierto(p))}`).join('')}</td>
      <td>${esc(contextoApp.PED_PAGOS[p.pago] || p.pago)}<div class="sub" style="font-family:'DM Mono',monospace;font-size:11.5px;">${monto(p)}</div></td>
      <td>${p.entrega === 'envio' ? 'Envío' : 'Retira'}${p.direccion ? `<div class="sub" style="font-size:11px;color:var(--text3);">${esc(p.direccion)}</div>` : ''}</td>
      <td><span class="badge ${cls}">${esc(txt)}</span></td>
      <td style="white-space:nowrap;">${contextoApp.pedidoAbierto(p) ? `
        <button class="btn-secondary" style="padding:5px 9px;font-size:11.5px;" ${on('click', 'cerrarPedido', p.id, 'entregado')}>✓ Entregado</button>
        <button class="btn-secondary" style="padding:5px 9px;font-size:11.5px;" ${on('click', 'cerrarPedido', p.id, 'cancelado')}>✕</button>` : ''}</td>
    </tr>`;
  }).join('') || `<tr><td colspan="7" style="color:var(--text3);">${contextoApp.pedidosFiltro === 'abiertos' ? 'No hay pedidos por atender.' : 'Todavía no hubo pedidos.'}</td></tr>`;
}

/** Cerrar un pedido: entregado o cancelado. Un pagado que se cancela hay que devolverlo desde Mercado Pago, eso no lo hace el sistema. */
export
/**
 * Las fotos de un equipo.
 *
 * Si el equipo TIENE color cargado, solo vale la foto de ese color. Nada de caer a una
 * genérica: hay tres iPhone 13 en stock —Blue, Red y Midnight— y mostrarle al que
 * compra un teléfono azul con el cartel "Red" al lado es peor que no mostrarle nada.
 *
 * La genérica queda para los equipos sin color cargado, donde no hay con qué
 * contradecirse.
 *
 * Si no tiene fotos propias, usa las de otro artículo que SE VE igual —mismo modelo y
 * mismo color—: el 18 Pro Max con SIM y sin SIM, la MacBook con Ñ y sin Ñ, los AirPods 4
 * con y sin cancelación (`fotosPrestadas`). La regla del color vale igual: nunca toma las
 * de otro color.
 */
function fotosDe(nombre, color) {
  const modelo = slugFoto(nombre);
  const clave = color ? `${modelo}-${slugFoto(color)}` : modelo;
  const propias = contextoApp.FOTOS[clave] || [];
  const archivos = propias.length ? propias : fotosPrestadas(nombre, color, clave)?.archivos || [];
  return archivos.map(f => contextoApp.FOTOS_BASE + f);
}

// Las fotos guardadas, ordenadas por cómo se ve lo que muestran, y lo ya resuelto para
// cada producto. Se rehacen cuando cambia el mapa de fotos (cada snapshot trae uno nuevo):
// esto se consulta por cada producto en cada dibujo de la pantalla.
let FOTOS_INDIZADAS = null, INDICE_FOTOS = new Map(), PRESTADAS = new Map();

/** Las fotos de otro artículo que se ve igual: `{ clave, archivos }`, o null si no hay. */
function fotosPrestadas(nombre, color, clave) {
  if (FOTOS_INDIZADAS !== contextoApp.FOTOS) {
    FOTOS_INDIZADAS = contextoApp.FOTOS;
    INDICE_FOTOS = indiceDeFotos(contextoApp.FOTOS);
    PRESTADAS = new Map();
  }
  const k = `${nombre}\u0000${color || ''}`;
  if (!PRESTADAS.has(k)) PRESTADAS.set(k, fotosCompartidas({ nombre, color }, clave, INDICE_FOTOS));
  return PRESTADAS.get(k);
}

/** Un equipo, con lo justo para mostrarlo. Es el único lugar que decide qué es público. */
export /** El orden de las categorías: el editado si existe, completado con las que falten. */
function ordenCategorias() {
  const todas = contextoApp.todasLasCategorias();
  const propio = Array.isArray(contextoApp.cfg.catalogoCategorias) ? contextoApp.cfg.catalogoCategorias.filter(c => todas.includes(c)) : [];
  return [...propio, ...todas.filter(c => !propio.includes(c))];
}
export function renderCategoriasCatalogo() {
  const items = catalogoCandidatos().filter(p => p._sale);
  const orden = ordenCategorias();
  document.getElementById('cat-categorias').innerHTML = orden.map((c, i) => {
    const n = items.filter(p => p.categoria === c).length;
    return `<div class="cat-fila-cat" style="${n ? '' : 'opacity:.55;'}">
      <span class="n">${i + 1}</span>
      <span class="nombre">${esc(c)} <span style="color:var(--text3);font-size:11px;font-weight:400;">· ${esc(rubroDe(c))}</span></span>
      <span class="cnt">${n ? n + ' producto' + (n === 1 ? '' : 's') : 'vacía, no se muestra'}</span>
      <button class="btn-secondary" ${i === 0 ? 'disabled' : ''} ${on('click', 'moverCategoria', c, -1)}>▲</button>
      <button class="btn-secondary" ${i === orden.length - 1 ? 'disabled' : ''} ${on('click', 'moverCategoria', c, 1)}>▼</button>
      ${CATEGORIAS_CATALOGO.includes(c) ? '<span style="width:34px;"></span>' : `<button class="btn-secondary" title="Borrar esta categoría" ${on('click', 'borrarCategoria', c)}>✕</button>`}
      ${n ? `<button class="btn-secondary" ${on('click', 'verCategoriaCatalogo', c)}>Ver</button>` : ''}
    </div>`;
  }).join('');
}
/**
 * Lo que ofrecen las listas vigentes, un renglón por oferta: qué producto es, de qué
 * proveedor y a cuánto. Es la materia prima de las fuentes, de los duplicados y de "a
 * quién se lo pido".
 */
export function ofertasDeListas() {
  const ofertas = [];
  for (const origen of Object.keys(contextoApp.KB_ORIGENES)) {
    const lista = kbUltimaLista(origen);
    for (const it of lista && Array.isArray(lista.items) ? lista.items : []) {
      const p = contextoApp.pedidoPublico(it, lista);
      if (!p.nombre) continue;
      ofertas.push({
        id: p.id, origen, proveedor: contextoApp.KB_ORIGENES[origen],
        producto: p.nombre, gb: p.gb, color: p.color, condicion: it.condicion || '', precioUSD: p.precioUSD, _p: p,
      });
    }
  }
  return ofertas;
}

/**
 * Los productos repetidos entre listas que todavía no se unificaron: los que nunca se
 * tocaron y los unificados a los que después se les sumó otra lista.
 */
export function duplicadosPendientes() {
  const unificados = contextoApp.cfg.catalogoUnificados || {};
  const principalDe = new Map();
  for (const [principal, g] of Object.entries(unificados)) for (const id of g?.ids || []) principalDe.set(id, principal);
  return gruposDuplicados(ofertasDeListas()).filter(g => {
    const principales = new Set(g.ids.map(id => principalDe.get(id) || ''));
    return principales.size > 1 || principales.has('');
  });
}

/** ¿El producto sale de esta fuente? Uno unificado sale de todas las listas que lo ofrecen. */
export const esDeFuente = (p, fuente) => (p._fuentes || [p._origen]).includes(fuente);

/**
 * Todo lo que califica: equipos en stock, artículos del inventario con cantidad, y los
 * ítems de la última lista de cada proveedor. Un producto que está en varias listas entra
 * una sola vez, con todas sus ofertas en `_ofertas` (campos de trabajo: no se publican).
 */
export function catalogoCandidatos() {
  // A la tienda va solo lo que Juni mandó (cfg.catalogoIncluidos): elegir en Fuentes y
  // tocar "Mandar a la tienda". Antes era al revés, todo con precio salvo lo excluido;
  // `asegurarIncluidos` convierte lo que estaba publicado al pasar a este esquema.
  const incluidos = new Set(contextoApp.cfg.catalogoIncluidos || []);
  const notas = contextoApp.cfg.catalogoNotas || {};
  const items = [...contextoApp.stockItems.filter(p => p.status === 'en_stock').map(p => ({
    ...contextoApp.productoPublico(p, 'stock'),
    _origen: 'Propio'
  })), ...contextoApp.consigItems.filter(p => p.status === 'en_stock').map(p => ({
    ...contextoApp.productoPublico(p, 'consig'),
    _origen: 'Consignación'
  })), ...contextoApp.invItems.filter(p => (Number(p.qty) || 0) > 0).map(p => ({
    ...contextoApp.accesorioPublico(p),
    _origen: 'Inventario'
  }))];
  // Las listas: un producto puede estar en varias (una oferta por proveedor). Mientras no
  // se unifica vale el precio de la primera, como siempre; unificado ("Buscar
  // duplicados"), el precio sale de la regla elegida y la fuente es la más barata.
  const unificados = contextoApp.cfg.catalogoUnificados || {};
  const principalDe = new Map();
  for (const [principal, g] of Object.entries(unificados)) for (const id of g?.ids || []) principalDe.set(id, principal);
  const porProducto = new Map();
  for (const o of ofertasDeListas()) {
    const id = principalDe.get(o.id) || o.id;
    (porProducto.get(id) || porProducto.set(id, []).get(id)).push(o);
  }
  for (const [id, ofertas] of porProducto) {
    const g = unificados[id];
    const referente = g ? ofertaMasBarata(ofertas) : ofertas[0];
    const base = g
      ? { ...contextoApp.pedidoPublico({ producto: g.nombre, gb: g.gb, color: g.color, condicion: g.condicion }, { moneda: 'USD' }), id }
      : referente._p;
    items.push({
      ...base,
      precioUSD: g ? precioUnificado(ofertas.map(o => o.precioUSD), g.regla) : referente.precioUSD,
      _origen: 'Lista ' + referente.proveedor,
      _fuentes: [...new Set(ofertas.map(o => 'Lista ' + o.proveedor))],
      _ofertas: ofertas.map(({ _p, ...o }) => o),
      _unificado: !!g,
    });
  }
  const ajustes = contextoApp.cfg.catalogoAjustes || {};
  const todas = contextoApp.todasLasCategorias();
  const metas = contextoApp.cfg.catalogoMeta || {};
  const cajas = contextoApp.FOTOS_CAJAS || {};
  return items.map(p => {
    const aj = ajustes[p.id] || {};
    const meta = metas[p.id] || {};
    // Dónde está el producto dentro de su foto principal: la tienda lo usa para que todas
    // las miniaturas se vean del mismo tamaño. Solo va si hay algo que ajustar.
    const caja = p.fotos.length ? cajas[fotoPrincipalDe(p)] : null;
    // La entrega: "pedido" o "inmediato". Por defecto sale de dónde está cargado (las
    // listas son a pedido, el resto inmediato); lo que se tocó a mano manda.
    const entregaBase = p.tipo === 'pedido' ? 'pedido' : 'inmediato';
    const entrega = aj.entrega === 'pedido' || aj.entrega === 'inmediato' ? aj.entrega : entregaBase;
    const tipo = entrega === 'pedido' ? 'pedido' : p.tipo === 'pedido' ? 'equipo' : p.tipo;
    // El precio propio de la tienda, si Juni lo cambió desde la ficha: pisa al de la
    // fuente (Stock, Inventario o la lista) solo en la tienda, sin tocar la fuente.
    const precioPropio = Number(aj.precioUSD) > 0 ? Number(aj.precioUSD) : 0;
    return {
      ...p,
      tipo,
      precioUSD: precioPropio || p.precioUSD,
      _precioOrigen: p.precioUSD,
      _precioPropio: precioPropio,
      // Nuevo o usado. La página agrupa los nuevos de un mismo modelo en una tarjeta
      // con variantes (capacidad y color); los usados van uno por uno, cada unidad es única.
      condicion: esUsado(p) ? 'usado' : 'nuevo',
      categoria: aj.categoria && todas.includes(aj.categoria) ? aj.categoria : categoriaDe(p),
      descripcion: String(notas[p.id] || '').trim(),
      ...(caja && ajusteDeMiniatura(caja) ? { fotoCaja: caja } : {}),
      // Lo que Juni escribió para la tienda: título propio, meta description y palabras clave.
      ...(meta.titulo ? {
        titulo: meta.titulo
      } : {}),
      ...(meta.seoDescripcion ? {
        seoDescripcion: meta.seoDescripcion
      } : {}),
      ...(meta.keywords ? {
        keywords: meta.keywords
      } : {}),
      _entrega: entrega,
      _entregaBase: entregaBase,
      _catAuto: categoriaDe(p),
      _sale: p.precioUSD > 0 && incluidos.has(p.id)
    };
  });
}

/**
 * La primera vez con el esquema nuevo: lo que estaba en la tienda queda como incluido,
 * así nada desaparece. Espera a saber qué hay publicado y a que la cuenta sea la dueña.
 */
function asegurarIncluidos() {
  if (Array.isArray(contextoApp.cfg.catalogoIncluidos) || !contextoApp.catPublicadoCargado || !contextoApp.puedeAdministrarLocal) return;
  contextoApp.cfg.catalogoIncluidos = productosEnTienda().map(x => x.id);
  setDoc(contextoApp.cfgDoc, contextoApp.withUser({
    catalogoIncluidos: contextoApp.cfg.catalogoIncluidos
  }), {
    merge: true
  }).catch(() => {});
}

/**
 * Una sola vez: pasa lo guardado por el identificador viejo de los productos de lista
 * (que ignoraba la capacidad) al nuevo. Solo agrega claves; lo viejo queda donde estaba.
 *
 * Lee del SERVIDOR la configuración, los proveedores y las listas: lo que hay en pantalla
 * puede venir del caché del navegador y estar viejo (Firestore no avisa cuando el caché
 * queda confirmado), y pasar con listas viejas dejaría productos afuera para siempre. Sin
 * conexión no pasa nada: se vuelve a intentar en el próximo render.
 */
let pasandoIds = false, proximoIntento = 0;
const idsDeListaAlDia = () => !!contextoApp.cfg.catalogoIdsV2;
function asegurarIdsDeLista() {
  if (pasandoIds || idsDeListaAlDia() || !contextoApp.puedeAdministrarLocal || Date.now() < proximoIntento) return;
  pasandoIds = true;
  (async () => {
    const [cfgSnap, conocSnap, listasSnap] = await Promise.all([
      getDocFromServer(contextoApp.cfgDoc), getDocFromServer(contextoApp.conocDoc), getDocsFromServer(contextoApp.myQ(contextoApp.listasCol)),
    ]);
    if (!cfgSnap.exists()) return;
    const cfg = cfgSnap.data();
    if (cfg.catalogoIdsV2) { contextoApp.cfg.catalogoIdsV2 = true; return; }   // ya lo hizo otra pestaña
    // Los renglones de la última lista de cada proveedor, en el orden en que se leen.
    const guardados = conocSnap.exists() ? conocSnap.data().proveedores : null;
    const proveedores = Array.isArray(guardados) && guardados.length ? guardados.filter(p => p && p.id) : PROVEEDORES_BASE;
    const listas = listasSnap.docs.map(d => d.data()).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || msDe(b.createdAt) - msDe(a.createdAt));
    const items = proveedores.flatMap(p => { const l = listas.find(x => x.origen === String(p.id)); return l && Array.isArray(l.items) ? l.items : []; });
    const paso = migrarIdsDeLista(cfg, items);
    const cambios = { catalogoIdsV2: true };
    if (paso) Object.assign(cambios, { catalogoIncluidos: paso.catalogoIncluidos, catalogoAjustes: paso.catalogoAjustes, catalogoNotas: paso.catalogoNotas, catalogoMeta: paso.catalogoMeta });
    await setDoc(contextoApp.cfgDoc, contextoApp.withUser(cambios), { merge: true });
    Object.assign(contextoApp.cfg, cambios);
    if (paso?.separados) showToast(`Las listas ahora muestran cada capacidad por separado: ${paso.separados} producto${paso.separados === 1 ? '' : 's'} más. ${avisoDePublicar('Revisá y publicá.', 'La tienda se actualiza sola.')}`);
  })()
    .catch(e => { console.warn('ids de lista sin pasar:', e.message); proximoIntento = Date.now() + 15_000; })
    .finally(() => { pasandoIds = false; if (idsDeListaAlDia() && contextoApp.currentPage === 'catalogo') renderCatalogo(); });
}

/**
 * El doc de fotos tiene que apuntar a donde viven las fotos ahora (Firebase Storage).
 * Si quedó con una base vieja (GitHub Pages, el VPS), se vuelve a guardar una vez: las
 * tiendas y el bot leen de ahí.
 */
let baseCorregida = false;
function asegurarBaseFotos() {
  if (baseCorregida || !contextoApp.fotosDocBase || contextoApp.fotosDocBase === contextoApp.FOTOS_BASE || !contextoApp.puedeAdministrarLocal) return;
  baseCorregida = true;
  guardarFotos([...archivosConocidos()]).catch(() => { baseCorregida = false; });
}

/** Mandar a la tienda (o sacar) una lista de productos. Guarda la lista de incluidos; publicar es aparte. */
function cambiarIncluidos(ids, incluir) {
  const set = new Set(contextoApp.cfg.catalogoIncluidos || []);
  ids.forEach(id => incluir ? set.add(id) : set.delete(id));
  contextoApp.cfg.catalogoIncluidos = [...set];
  return setDoc(contextoApp.cfgDoc, contextoApp.withUser({
    catalogoIncluidos: contextoApp.cfg.catalogoIncluidos
  }), {
    merge: true
  });
}

// Los productos seleccionados en la tabla (ids). No se guarda: es para las acciones en bloque.
export /** Los candidatos que pasan los filtros de la barra. */
function catalogoFiltrados() {
  const q = (document.getElementById('cat-q')?.value || '').trim().toLowerCase();
  const fc = document.getElementById('cat-f-cat')?.value || '';
  const ft = document.getElementById('cat-f-tipo')?.value || '';
  // En la pestaña "En la tienda" solo lo que la tienda muestra hoy; en "Fuentes", la fuente elegida.
  const fuente = contextoApp.catVista === 'tienda' ? '' : contextoApp.catFuente || '';
  const soloTienda = contextoApp.catVista === 'tienda';
  return catalogoCandidatos().filter(p => (!fuente || esDeFuente(p, fuente)) && (!soloTienda || EN_TIENDA.includes(estadoPublicacion(p))) && (!q || `${p.nombre} ${p.gb} ${p.color} ${p.estado} ${(p._fuentes || [p._origen]).join(' ')}`.toLowerCase().includes(q)) && (!fc || p.categoria === fc) && (!ft || ft === 'tienda' && estadoPublicacion(p) === 'tienda' || ft === 'porpublicar' && PENDIENTES.includes(estadoPublicacion(p)) || ft === 'inmediato' && p._sale && p._entrega === 'inmediato' || ft === 'pedido' && p._sale && p._entrega === 'pedido' || ft === 'sinprecio' && !p.precioUSD || ft === 'fuera' && p.precioUSD > 0 && !p._sale || ft === 'sinfoto' && p._sale && !p.fotos.length));
}

/** JSON con las claves ordenadas: Firestore devuelve los mapas ordenados y acá no. */
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}'
  : JSON.stringify(v);
/**
 * El producto como va al documento publicado: sin los campos de trabajo (los que empiezan
 * con guion bajo). Se aplica también a lo leído del documento, porque las publicaciones
 * viejas llevaban `_entrega` y compararlas tal cual decía "cambios" para siempre.
 */
const productoPublicado = p => Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith('_')));
/** Lo que hay hoy en la tienda, si el catálogo publicado es de esta cuenta. */
/**
 * Las reglas de cobro de la tienda, como viajan en lo publicado (`cobro`). El dólar es el
 * tipo de cambio habitual de Configuración. Los recargos y el tope de Mercado Pago se
 * cambian en Catálogo web → Cobro (`cfg.cobroMpPct`, `cfg.cobroTarjetaPct`,
 * `cfg.cobroMpMaxUSD`); mientras nadie los toque valen los de siempre (RECARGO_*).
 */
export function reglasDeCobro() {
  const cfg = contextoApp.cfg || {};
  const o = (valor, base) => { const n = parseFloat(valor); return Number.isFinite(n) && n >= 0 ? n : base; };
  return {
    tc: parseFloat(cfg.tc) || 0,
    recargoTarjetaPct: o(cfg.cobroTarjetaPct, contextoApp.RECARGO_TARJETA_PCT),
    recargoMpPct: o(cfg.cobroMpPct, contextoApp.RECARGO_MP_PCT),
    mpMaxUSD: o(cfg.cobroMpMaxUSD, contextoApp.MP_MAX_USD),
  };
}

/**
 * Lleva las reglas de cobro a la tienda ya publicada, sin volver a publicar el catálogo:
 * la página y el Worker que cobra leen `cobro` de ese documento. Devuelve false si
 * todavía no hay nada publicado (ahí viajan con la primera publicación).
 */
export async function publicarCobro() {
  if (!contextoApp.catPublicado || !contextoApp.puedeAdministrarLocal) return false;
  await updateDoc(contextoApp.catalogoDoc, { cobro: reglasDeCobro() });
  return true;
}

const productosEnTienda = () => contextoApp.puedeAdministrarLocal && Array.isArray(contextoApp.catPublicado?.productos) ? contextoApp.catPublicado.productos.filter(Boolean) : [];

/** Los datos del local que viajan en lo publicado: la tienda arma con ellos el pie y el WhatsApp. */
const localPublico = () => ({
  nombre: contextoApp.cfg.localNombre || 'MarplaCity',
  direccion: contextoApp.cfg.direccion || contextoApp.conoc.direccion || '',
  horarios: contextoApp.conoc.horarios || '',
  whatsapp: (contextoApp.cfg.localTel || '').replace(/\D/g, ''),
});

/**
 * Lo que iría hoy a la tienda comparado con lo publicado: `{ salen, ahora, antes, alDia,
 * publicados }`. `ahora` y `antes` son textos que solo sirven para comparar (productos,
 * orden de las categorías y datos del local; las reglas de cobro viajan aparte, con
 * `publicarCobro`). Lo usan el cartel de "hay cambios sin publicar" y Publicar sola.
 */
export function estadoDeLaTienda() {
  const salen = catalogoCandidatos().filter(p => p._sale).map(productoPublicado);
  const ahora = canon(salen) + canon(ordenCategorias()) + canon(localPublico());
  const pub = contextoApp.catPublicado;
  const yaEstan = pub ? (pub.productos || []).filter(Boolean) : [];
  const antes = pub ? canon(yaEstan.map(productoPublicado)) + canon(pub.categorias || []) + canon(pub.local || {}) : '';
  return { salen, ahora, antes, alDia: !!pub && ahora === antes, publicados: yaEstan.length };
}

/**
 * Cómo termina un aviso de "guardado": con Publicar sola activada no hay que tocar nada,
 * y decirle al dueño que publique sería mandarlo a hacer lo que ya se hace solo.
 */
export const avisoDePublicar = (aMano, sola = 'se publica sola en unos segundos') => (contextoApp.estadoPublicarSola?.().activa ? sola : aMano);

/** Si las listas de proveedores ya se confirmaron con el servidor (o no hay ninguna): sin eso no se publica. */
export const listasConfirmadas = () => idsDeListaAlDia() || !ofertasDeListas().length;

// Una publicación por vez, la pida el botón o Publicar sola.
let PUBLICANDO = false;
export const publicando = () => PUBLICANDO;
/** Corre `tarea` con la publicación tomada; si ya hay una en curso no hace nada y devuelve false. */
export async function conLaPublicacionTomada(tarea) {
  if (PUBLICANDO) return false;
  PUBLICANDO = true;
  try { await tarea(); } finally { PUBLICANDO = false; }
  return true;
}

/**
 * Las miniaturas de la tienda se ven todas del mismo tamaño: mide la foto principal de lo
 * que todavía no se midió. Si no se puede, se publica igual.
 */
export async function medirMiniaturas() {
  try { await asegurarCajasDeFotos(); } catch (e) { console.warn('miniaturas sin medir:', e.message); }
}

/**
 * Escribe la tienda con lo que hay en este momento. Devuelve cuántos productos salieron;
 * lanza si Firestore rechaza la escritura. No pregunta ni avisa nada: eso es de quien llama.
 */
export async function escribirTienda() {
  const salen = catalogoCandidatos().filter(p => p._sale).map(productoPublicado);
  await setDoc(contextoApp.catalogoDoc, contextoApp.withUser({
    productos: salen,
    actualizado: new Date().toISOString(),
    // Con qué versión del sistema se publicó: un dispositivo con una más vieja no publica solo encima.
    version: selloDe(document.querySelector('.logo-version')?.textContent),
    local: localPublico(),
    // Lo que la página necesita para armar el pedido. El dólar y los recargos también
    // se actualizan solos al guardarlos (publicarCobro), sin volver a publicar.
    categorias: ordenCategorias(),
    cobro: reglasDeCobro()
  }), {
    merge: false
  });
  return salen.length;
}
/**
 * Qué pasa con un producto en la tienda, comparando con lo último publicado:
 *   tienda     está en la tienda, al día
 *   nuevo      califica pero todavía no se publicó
 *   cambio     está en la tienda con datos viejos
 *   sacar      está en la tienda pero ya no califica: se va al publicar
 *   sinprecio  no califica (no tiene precio) y no está en la tienda
 *   eliminado  lo sacó Juni a mano y no está en la tienda
 */
export function estadoPublicacion(p) {
  const enTienda = productosEnTienda().find(x => x.id === p.id);
  if (!p.precioUSD) return enTienda ? 'sacar' : 'sinprecio';
  if (!p._sale) return enTienda ? 'sacar' : 'eliminado';
  if (!enTienda) return 'nuevo';
  return canon(productoPublicado(p)) === canon(productoPublicado(enTienda)) ? 'tienda' : 'cambio';
}
const ESTADOS_PUB = {
  tienda: ['ok', 'En la tienda'],
  nuevo: ['pend', 'Sin publicar'],
  cambio: ['pend', 'Cambió · republicar'],
  sacar: ['no', 'Se saca al publicar'],
  sinprecio: ['no', 'Sin precio'],
  eliminado: ['', 'No publicado'],
};
const PENDIENTES = ['nuevo', 'cambio', 'sacar'];
const EN_TIENDA = ['tienda', 'cambio', 'sacar'];   // lo que la tienda muestra en este momento
const estadoCatalogo = p => ESTADOS_PUB[estadoPublicacion(p)];
const inicialCatalogo = p => (String(p.nombre).match(/\d+/) || [String(p.nombre).slice(0, 1)])[0].slice(0, 2);
const subCatalogo = p => [p.gb, p.color, p.condicion === 'usado' ? 'usado' : '', p._entrega === 'pedido' ? 'a pedido' : ''].filter(Boolean).join(' · ');

/**
 * De dónde sale un producto. Si está en varias listas: unificado, la más barata (a esa se
 * le pide) y cuántas más lo tienen; sin unificar, el aviso de que está repetido.
 */
function fuenteDe(p) {
  const otras = (p._fuentes || []).filter(f => f !== p._origen).map(f => f.replace(/^Lista /, ''));
  if (!otras.length) return { texto: p._origen, sub: '', detalle: '', repetido: false };
  const detalle = (p._ofertas || []).map(o => `${o.proveedor}: ${contextoApp.fmtUSD(o.precioUSD)}`).join(' · ');
  return p._unificado
    ? { texto: p._origen, sub: `la más barata · también ${otras.join(', ')}`, detalle, repetido: false }
    : { texto: p._origen, sub: `repetido en ${otras.join(', ')}`, detalle, repetido: true };
}

/** La tarjeta de un producto en la grilla: foto, nombre, de dónde sale, precio y estado. */
function tarjetaCatalogo(p) {
  const foto = p.fotos[0];
  const [cls, txt] = estadoCatalogo(p);
  return `<div class="cat-prod${p._sale ? '' : ' off'}${contextoApp.catSeleccion.has(p.id) ? ' sel' : ''}" ${on('click', 'abrirFichaCatalogo', p.id)}>
    <input type="checkbox" class="sel-box" ${contextoApp.catSeleccion.has(p.id) ? 'checked' : ''} data-stop ${on('change', 'seleccionarCatalogo', p.id, '$checked')}>
    <div class="foto">${foto ? `<img src="${esc(foto)}" loading="lazy" alt="">` : `<span>${esc(inicialCatalogo(p))}</span><span class="sinfoto">sin foto</span>`}</div>
    <div class="cuerpo">
      <div class="nombre">${esc(p.nombre)}</div>
      <div class="sub">${esc(subCatalogo(p) || ' ')}</div>
      <div class="sub origen" title="${esc(fuenteDe(p).detalle)}">${esc(p._origen)}${(p._fuentes || []).length > 1 ? ` <span class="${p._unificado ? 'mas' : 'falta'}">+${p._fuentes.length - 1}</span>` : ''}</div>
      <div class="pie"><span class="precio">${p.precioUSD ? contextoApp.fmtUSD(p.precioUSD) : '—'}</span><span class="estado ${cls}">${txt}</span></div>
    </div>
  </div>`;
}

/** La fila del modo lista: lo mismo que la tarjeta, en una línea. */
function filaCatalogo(p) {
  const foto = p.fotos[0];
  const [cls, txt] = estadoCatalogo(p);
  return `<div class="cat-fila${p._sale ? '' : ' off'}${contextoApp.catSeleccion.has(p.id) ? ' sel' : ''}" ${on('click', 'abrirFichaCatalogo', p.id)}>
    <input type="checkbox" class="sel-box" ${contextoApp.catSeleccion.has(p.id) ? 'checked' : ''} data-stop ${on('change', 'seleccionarCatalogo', p.id, '$checked')}>
    <div class="foto">${foto ? `<img src="${esc(foto)}" loading="lazy" alt="">` : '—'}</div>
    <div class="nombre">${esc(p.nombre)}<div class="sub">${esc(subCatalogo(p))}</div></div>
    <div class="col fuente" title="${esc(fuenteDe(p).detalle)}">${esc(fuenteDe(p).texto)}${fuenteDe(p).sub ? `<div class="sub${fuenteDe(p).repetido ? ' rep' : ''}">${esc(fuenteDe(p).sub)}</div>` : ''}</div>
    <div class="col precio">${p.precioUSD ? contextoApp.fmtUSD(p.precioUSD) : '—'}</div>
    <div class="col">${p.fotos.length ? `📷 ${p.fotos.length}` : '<span class="falta">sin foto</span>'}</div>
    <span class="estado ${cls}">${txt}</span>
  </div>`;
}

/** La descripción que escribe Juni para un producto. Vive en la config, por id. */
export function renderCatalogo() {
  document.getElementById('cat-link').value = contextoApp.LINK_CATALOGO;
  asegurarIdsDeLista();
  asegurarIncluidos();
  asegurarBaseFotos();
  const items = catalogoCandidatos();
  const salen = items.filter(p => p._sale);

  // ¿Lo que se ve en la página coincide con lo que hay ahora?
  const el = document.getElementById('cat-estado');
  // Publicar sola (modulos/publicar-sola.js): si está activada y si algo la frena.
  const sola = contextoApp.estadoPublicarSola ? contextoApp.estadoPublicarSola() : { activa: false, freno: '' };
  document.getElementById('cat-auto').checked = sola.activa;
  document.getElementById('cat-bajada').textContent = sola.activa
    ? 'Tu tienda online. Lo que cambiás acá se publica solo a los pocos segundos.'
    : 'Tu tienda online. Lo que cambiás acá se publica cuando tocás el botón.';
  if (!contextoApp.puedeAdministrarLocal) {
    el.innerHTML = '<div class="proveedor-alerta alerta-atencion">Esta cuenta administra sus propios productos. El catálogo publicado pertenece a otra cuenta.</div>';
  } else if (!contextoApp.catPublicado) {
    el.innerHTML = '<div class="proveedor-alerta alerta-atencion">Todavía no publicaste nunca. La tienda no muestra nada hasta que lo hagas.</div>';
  } else {
    const tienda = estadoDeLaTienda();
    const cuando = contextoApp.catPublicado.actualizado ? new Date(contextoApp.catPublicado.actualizado).toLocaleString('es-AR') : '';
    el.innerHTML = tienda.alDia ? `<div class="proveedor-alerta">✅ La tienda está al día · ${salen.length} producto${salen.length === 1 ? '' : 's'} publicado${salen.length === 1 ? '' : 's'} · ${esc(cuando)}${sola.activa ? ' · se publica sola' : ''}</div>`
      : !sola.activa ? `<div class="proveedor-alerta alerta-atencion">🔔 <b>Hay cambios sin publicar.</b>${cuando ? ` La tienda muestra lo de ${esc(cuando)}.` : ''} Tocá Publicar para actualizarla.</div>`
      : sola.freno ? `<div class="proveedor-alerta alerta-atencion">🔔 <b>Hay cambios sin publicar.</b> ${esc(sola.freno)}</div>`
      : `<div class="proveedor-alerta alerta-atencion">⏳ <b>Hay cambios sin publicar:</b> se publican solos en unos segundos.${cuando ? ` La tienda muestra lo de ${esc(cuando)}.` : ''}</div>`;
  }
  if (contextoApp.catVista === 'categorias') {
    renderCategoriasCatalogo();
    return;
  }
  if (contextoApp.catVista === 'fotos') {
    renderFotosCatalogo();
    return;
  }

  // El filtro de categoría, con las que hay; conserva lo elegido.
  const selCat = document.getElementById('cat-f-cat');
  const catElegida = selCat.value;
  selCat.innerHTML = '<option value="">Todas las categorías</option>' + ordenCategorias().map(c => {
    const n = items.filter(p => p.categoria === c).length;
    return n ? `<option value="${esc(c)}" ${c === catElegida ? 'selected' : ''}>${esc(c)} (${n})</option>` : '';
  }).join('');
  const visibles = catalogoFiltrados();
  const existentes = new Set(items.map(p => p.id));
  contextoApp.catSeleccion = new Set([...contextoApp.catSeleccion].filter(id => existentes.has(id)));

  const ft = document.getElementById('cat-f-tipo').value;
  const estados = new Map(items.map(p => [p.id, estadoPublicacion(p)]));
  const estadoDe = p => estados.get(p.id);
  const enTienda = lista => lista.filter(p => EN_TIENDA.includes(estadoDe(p))).length;
  const fuentes = document.getElementById('cat-fuentes');
  const resumen = document.getElementById('cat-resumen');

  if (contextoApp.catVista === 'tienda') {
    // Lo que la tienda muestra hoy, y qué queda por publicar.
    fuentes.style.display = 'none';
    const ids = new Set(items.map(p => p.id));
    const idos = productosEnTienda().filter(x => !ids.has(x.id)).length;   // vendidos o fuera de la lista: se van al publicar
    const porPublicar = items.filter(p => PENDIENTES.includes(estadoDe(p))).length + idos;
    const sinFoto = salen.filter(p => !p.fotos.length).length;
    resumen.textContent = `${enTienda(items)} en la tienda` + (porPublicar ? ` · ${porPublicar} por publicar` : ' · todo al día') + (sinFoto ? ` · ${sinFoto} sin foto` : '') + ' · tocá uno para editar título, fotos y SEO';
  } else {
    // Las fuentes: de dónde sale cada producto. Tocar una muestra lo suyo.
    fuentes.style.display = '';
    const listas = Object.entries(contextoApp.KB_ORIGENES || {}).map(([k, n]) => {
      const l = kbUltimaLista(k);
      return ['Lista ' + n, 'Lista ' + n, l ? 'lista del ' + kbFecha(l.fecha) : 'sin lista cargada'];
    });
    const FUENTES = [['Propio', 'Stock equipos', 'equipos con IMEI'], ['Consignación', 'Consignación', 'equipos de proveedores'], ['Inventario', 'Inventario', 'accesorios y repuestos'], ...listas];
    fuentes.innerHTML = FUENTES.map(([origen, titulo, sub]) => {
      const lista = items.filter(p => esDeFuente(p, origen));
      const sinPrecio = lista.filter(p => !p.precioUSD).length;
      return `<div class="metric cat-metric${contextoApp.catFuente === origen ? ' on' : ''}" ${on('click', 'filtrarFuente', origen)}>
        <div class="m-label">${esc(titulo)}</div>
        <div class="m-val" style="color:${lista.length ? 'var(--text)' : 'var(--text3)'};">${lista.length}</div>
        <div class="m-sub">${lista.length ? `${enTienda(lista)} en la tienda${sinPrecio ? ` · ${sinPrecio} sin precio` : ''}` : esc(sub)}</div>
      </div>`;
    }).join('') + `<div class="metric cat-metric cat-importar" ${on('click', 'abrirImportarLista')}>
        <div class="mas">＋</div>
        <div class="m-label">Importar nueva lista</div>
        <div class="m-sub">pegás la lista y se arma sola</div>
      </div>`;
    resumen.textContent = (contextoApp.catFuente ? `${visibles.length} de ${FUENTES.find(f => f[0] === contextoApp.catFuente)?.[1] || contextoApp.catFuente}` : `${visibles.length} producto${visibles.length === 1 ? '' : 's'} de todas las fuentes`) + (ft ? ' con este filtro' : '') + ' · marcá los que quieras y tocá "Mandar a la tienda"';
  }
  // Las dos tareas de la barra: cuántos repetidos quedan por unificar y cuántos sin foto.
  const repetidos = duplicadosPendientes().filter(g => g.tipo === 'seguro').length;
  const btnDup = document.getElementById('btn-cat-duplicados');
  if (btnDup) btnDup.textContent = repetidos ? `🔎 Buscar duplicados (${repetidos})` : '🔎 Buscar duplicados';
  const sinFotos = salen.filter(p => !p.fotos.length).length;
  const btnFotos = document.getElementById('btn-cat-fotos-faltan');
  if (btnFotos) btnFotos.textContent = sinFotos ? `📷 Buscar fotos que faltan (${sinFotos})` : '📷 Buscar fotos que faltan';
  document.getElementById('cat-sel-todos-btn').textContent = contextoApp.catSeleccion.size && contextoApp.catSeleccion.size >= visibles.length ? 'Deseleccionar' : 'Seleccionar todo';
  document.getElementById('cat-bulk').style.display = contextoApp.catSeleccion.size ? 'flex' : 'none';
  document.getElementById('cat-bulk-n').textContent = `${contextoApp.catSeleccion.size} seleccionado${contextoApp.catSeleccion.size === 1 ? '' : 's'}`;
  document.getElementById('cat-bulk-cat').innerHTML = '<option value="">Mover a categoría…</option>' + ordenCategorias().map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');

  // Tarjetas o lista, agrupadas por categoría en el orden de la tienda.
  const modo = contextoApp.cfg.catalogoModo === 'lista' ? 'lista' : 'tarjetas';
  document.getElementById('cat-modo-btn').textContent = modo === 'lista' ? '▦ Tarjetas' : '☰ Lista';
  const grid = document.getElementById('cat-grid');
  grid.className = modo === 'lista' ? 'cat-lista' : 'cat-grid';
  const porCat = new Map();
  for (const p of visibles) (porCat.get(p.categoria) || porCat.set(p.categoria, []).get(p.categoria)).push(p);
  const orden = ordenCategorias();
  const cabecera = modo === 'lista' && visibles.length
    ? '<div class="cat-fila cat-fila-cab"><span></span><span></span><span>Producto</span><span class="col">Fuente</span><span class="col precio">Precio</span><span class="col">Fotos</span><span class="col-estado">Estado</span></div>'
    : '';
  grid.innerHTML = cabecera + [...porCat.keys()].sort((a, b) => orden.indexOf(a) - orden.indexOf(b)).map(c => {
    const lista = porCat.get(c);
    const sinFoto = lista.filter(p => p._sale && !p.fotos.length).length;
    return `<div class="cat-grupo-cab"><span class="rubro">${esc(rubroDe(c))}</span><b>${esc(c)}</b><span class="cnt">${lista.length}</span>${sinFoto ? `<span class="falta">${sinFoto} sin foto</span>` : ''}</div>` +
      lista.map(p => modo === 'lista' ? filaCatalogo(p) : tarjetaCatalogo(p)).join('');
  }).join('') || `<div class="empty" style="grid-column:1/-1;">${contextoApp.catVista === 'tienda' && !ft && !document.getElementById('cat-q').value ? 'Todavía no hay nada en la tienda. Elegí productos en Fuentes y tocá Publicar.' : items.length ? 'Nada coincide con el filtro.' : 'No hay productos para publicar.'}</div>`;
}

// ── La ficha de un producto ──────────────────────────────────
export function renderFichaCatalogo() {
  const lista = catalogoFiltrados();
  const p = catalogoCandidatos().find(x => x.id === contextoApp.catFichaId);
  if (!p) {
    window.cerrarFichaCatalogo();
    return;
  }
  const i = lista.findIndex(x => x.id === p.id);
  document.getElementById('cat-panel-anterior').disabled = i <= 0;
  document.getElementById('cat-panel-siguiente').disabled = i < 0 || i >= lista.length - 1;
  document.getElementById('cat-panel-titulo').textContent = p.nombre;
  const meta = (contextoApp.cfg.catalogoMeta || {})[p.id] || {};
  const clave = contextoApp.claveFotoDe(p);
  const archivos = contextoApp.FOTOS[clave] || [];
  // Sin fotos propias puede estar usando las de otro artículo que se ve igual.
  const prestadas = archivos.length ? null : fotosPrestadas(p.nombre, p.color, clave);
  // Cuántas de las fotos ya guardadas parecen de este producto: se avisa en el botón.
  const guardadasIguales = fotosGuardadasDe(p).filter(x => x.parecido === 'igual').length;
  const tituloSeo = meta.titulo || [p.nombre, p.gb, p.color].filter(Boolean).join(' ');
  const descSeo = meta.seoDescripcion || p.descripcion || `${p.nombre}${p.gb ? ' ' + p.gb : ''}${p.color ? ' ' + p.color : ''} a ${contextoApp.fmtUSD(p.precioUSD)} en MarplaCity, Mar del Plata.`;
  const urlProd = contextoApp.LINK_CATALOGO + '#p=' + encodeURIComponent(p.id);
  const ep = estadoPublicacion(p);
  const [clsPub, txtPub] = ESTADOS_PUB[ep];
  document.getElementById('cat-panel-sub').textContent = [p._origen, p.precioUSD ? contextoApp.fmtUSD(p.precioUSD) : 'sin precio', subCatalogo(p)].filter(Boolean).join(' · ');
  const TEXTO_PUB = {
    tienda: '✅ Está en la tienda, al día.',
    nuevo: '🔔 Marcado para la tienda, pero todavía no publicado: ' + avisoDePublicar('tocá Publicar ahora.', 'sale solo en unos segundos.'),
    cambio: '🔔 Está en la tienda con datos viejos: ' + avisoDePublicar('tocá Publicar ahora para actualizarla.', 'se actualiza sola en unos segundos.'),
    sacar: '⚠️ Está en la tienda pero ya no califica: se saca al publicar.',
    sinprecio: 'Sin precio de venta, no se puede publicar. Cargalo donde está el producto.',
    eliminado: 'No está en la tienda.',
  };
  const estiloPill = clsPub === 'no' ? 'color:var(--neg);' : clsPub === 'pend' ? 'color:#854F0B;border-color:#F2D399;background:#FFF6E5;' : '';
  const srcFoto = a => esc(contextoApp.FOTOS_BASE + encodeURIComponent(a));
  const chips = [p.gb, p.color, p.bateria != null ? `Batería ${p.bateria}%` : '', p.estado].filter(Boolean);

  document.getElementById('cat-panel-cuerpo').innerHTML = `
    <div class="cat-sec">
      <div class="cat-sec-t">Así se ve en la tienda</div>
      <div class="cat-prev">
        <div class="cat-prev-card">
          <div class="foto">${p._entrega === 'pedido' ? '<span class="sello">A pedido</span>' : ''}${archivos.length ? `<img src="${srcFoto(archivos[0])}" alt="">` : esc(inicialCatalogo(p))}</div>
          <div class="nombre">${esc(meta.titulo || p.nombre)}</div>
          <div class="chips">${chips.map(c => `<span class="chip">${esc(c)}</span>`).join('')}</div>
          <div class="precio">${p.precioUSD ? contextoApp.fmtUSD(p.precioUSD) : '—'}</div>
          <div class="nota">${p._entrega === 'pedido' ? 'Se trae a pedido' : 'Disponible en el local'}</div>
          <div class="btn">Comprar</div>
        </div>
        <div class="cat-prev-datos">
          <div><span class="cat-pill${ep === 'tienda' ? ' on' : ''}" style="${estiloPill}">${txtPub}</span></div>
          <div style="font-size:13px;color:var(--text2);line-height:1.45;">${TEXTO_PUB[ep]}</div>
          <div class="acciones">
            ${ep === 'eliminado' || ep === 'sacar' && p.precioUSD ? `<button class="btn-add" ${on('click', 'restaurarEnCatalogo', p.id)}>🌐 Mandar a la tienda</button>` : ''}
            ${ep === 'nuevo' || ep === 'cambio' ? `<button class="btn-add" ${on('click', 'publicarCatalogo')}>🌐 Publicar ahora</button>` : ''}
            ${p._sale ? `<button class="btn-danger" ${on('click', 'eliminarDelCatalogo', p.id)}>Sacar de la tienda</button>` : ''}
            ${EN_TIENDA.includes(ep) ? `<a class="btn-secondary" style="text-decoration:none;text-align:center;" href="${esc(urlProd)}" target="_blank" rel="noopener">↗ Ver en la tienda</a>` : ''}
            ${ep === 'sinprecio' && /^(stock|inv)_/.test(p.id) ? `<button class="btn-secondary" ${on('click', 'editarOrigenCatalogo', p.id)}>✏️ Cargar el precio</button>` : ''}
          </div>
        </div>
      </div>
    </div>

    <div class="cat-sec">
      <div class="cat-sec-t">Fotos <span class="n">· ${archivos.length ? archivos.length + ' foto' + (archivos.length === 1 ? '' : 's') + ' · la primera es la principal' : prestadas ? `usa ${prestadas.archivos.length === 1 ? 'la foto' : 'las ' + prestadas.archivos.length + ' fotos'} de otro artículo que se ve igual` : 'sin foto: en la tienda sale el recuadro con el modelo'}</span></div>
      ${prestadas ? `<div class="cat-prestadas">
        <div class="cat-imgs">${prestadas.archivos.map(a => `<div class="cat-img"><img src="${srcFoto(a)}" loading="lazy" alt=""></div>`).join('')}</div>
        <div class="nota">Son las de <code>${esc(prestadas.clave)}</code>: mismo modelo y mismo color, así que la foto es la misma. Si a este le subís fotos propias, pasa a usar las suyas.</div>
      </div>` : ''}
      ${archivos.length ? `<div class="cat-imgs">${archivos.map((a, k) => {
    const c = contextoApp.FOTOS_CLAS[a] || {};
    return `
        <div class="cat-img${k === 0 ? ' principal' : ''}">
          <img src="${srcFoto(a)}" loading="lazy" alt="">
          ${k === 0 ? '<span class="tag">Principal</span>' : `<button class="estrella" title="Que sea la primera foto" ${on('click', 'hacerPrincipalFoto', a, clave)}>★ Hacer principal</button>`}
          <button class="quitar" title="Sacar esta foto del producto" ${on('click', 'quitarFotoCatalogo', a)}>✕</button>
          <select ${on('change', 'vistaFoto', a, '$value')} title="Qué muestra la foto">
            <option value="">¿qué muestra?</option>
            ${Object.entries(contextoApp.VISTAS).map(([v, t]) => `<option value="${esc(v)}" ${v === c.vista ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>`;
  }).join('')}</div>` : ''}
      <div class="cat-drop" id="cat-drop" ${on('click', 'subirFotoCatalogo', p.id)}>
        <b>📷 Subir fotos</b>Tocá acá para elegirlas en tu PC o celular, o arrastralas hasta este recuadro. JPG, PNG o WebP; se achican solas.
      </div>
      <div class="cat-foto-acciones">
        <button class="btn-secondary" id="btn-cat-buscar-fotos" title="Busca en Amazon, MercadoLibre y BestBuy, y marca solas las de fondo blanco y mejor resolución" ${on('click', 'buscarFotosProducto', p.id)}>🔎 Buscar fotos</button>
        <button class="btn-secondary" id="btn-cat-guardadas" title="Las fotos que ya subiste: te propone las de este mismo modelo y color, o las buscás a mano" ${on('click', 'abrirFotosGuardadas', p.id)}>🖼️ Elegir de las guardadas${guardadasIguales ? ` (${guardadasIguales})` : ''}</button>
        <span style="font-size:11.5px;color:var(--text3);align-self:center;">Te muestra lo que encuentra y elegís cuáles quedan. Archivo: <code>${esc(clave)}.jpg</code></span>
      </div>
      <div class="cat-link-foto">
        <input type="url" id="cat-link-foto" placeholder="🔗 O pegá el link de una foto (clic derecho → Copiar dirección de imagen) y tocá Traer" ${on('enter', 'traerFotoPorLink', p.id)}>
        <button class="btn-secondary" id="btn-cat-link-foto" ${on('click', 'traerFotoPorLink', p.id)}>⬇️ Traer</button>
      </div>
      ${contextoApp.catCandidatos?.id === p.id ? candidatasHTML(p) : ''}
      ${contextoApp.catGuardadas?.id === p.id ? guardadasHTML(p) : ''}
    </div>

    <div class="cat-sec">
      <div class="cat-sec-t">Textos <span class="n">· se guardan solos al salir del campo</span></div>
      <div class="field"><label>Título en la tienda <span style="color:var(--text3);font-weight:400;">(vacío = el nombre del producto)</span></label>
        <input type="text" value="${esc(meta.titulo || '')}" placeholder="${esc(tituloSeo)}" ${on('change', 'metaCatalogo', p.id, 'titulo', '$value')}></div>
      <div class="field"><label>Descripción</label>
        <textarea rows="4" id="cat-desc" placeholder="Lo que quieras contar: estado, qué incluye, garantía…" ${on('change', 'notaCatalogo', p.id, '$value')}>${esc(p.descripcion)}</textarea></div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <button class="btn-secondary" id="btn-cat-describir" style="width:auto;padding:7px 12px;font-size:12.5px;" ${on('click', 'generarDescripcionCatalogo', p.id)}>✨ ${p.descripcion ? 'Volver a escribir' : 'Escribir'} con los datos del producto</button>
        <span style="font-size:11.5px;color:var(--text3);">Usa batería, ciclos, estado, capacidad y color; la IA la pule. Después la podés retocar.</span>
      </div>
    </div>

    <div class="cat-sec">
      <div class="cat-sec-t">Organización</div>
      <div class="cat-dos">
        <div class="field"><label>Categoría</label>
          <select ${on('change', 'ajusteCatalogoFicha', p.id, 'categoria', '$value')}>
            ${ordenCategorias().map(c => `<option value="${esc(c)}" ${c === p.categoria ? 'selected' : ''}>${esc(c)}${c === p._catAuto ? ' (automática)' : ''}</option>`).join('')}
          </select></div>
        <div class="field"><label>Entrega</label>
          <select ${on('change', 'ajusteCatalogoFicha', p.id, 'entrega', '$value')}>
            <option value="inmediato" ${p._entrega === 'inmediato' ? 'selected' : ''}>Inmediata · está en el local</option>
            <option value="pedido" ${p._entrega === 'pedido' ? 'selected' : ''}>A pedido · se trae</option>
          </select></div>
      </div>
    </div>

    <div class="cat-sec">
      <div class="cat-sec-t">Datos del producto <span class="n">· vienen de ${esc(p._origen)}</span></div>
      <dl class="cat-kv">
        <dt>Precio en la tienda</dt><dd>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span style="font-size:12px;color:var(--text3);">u$s</span>
            <input type="number" min="0" step="1" value="${p.precioUSD || ''}" placeholder="${p._precioOrigen ? p._precioOrigen : 'sin precio'}" ${on('change', 'precioCatalogo', p.id, '$value')}
                   style="width:110px;font-family:'DM Mono',monospace;font-weight:600;font-size:14px;padding:6px 8px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text);">
            ${p._precioPropio
    ? `<span class="cat-pill" style="color:#854F0B;border-color:#F2D399;background:#FFF6E5;font-size:11.5px;padding:3px 9px;">propio · en ${esc(p._origen)} dice ${p._precioOrigen ? contextoApp.fmtUSD(p._precioOrigen) : '—'}</span>
               <button class="btn-secondary" style="width:auto;padding:5px 9px;font-size:12px;" ${on('click', 'precioCatalogo', p.id, '')}>Volver al de ${esc(p._origen)}</button>`
    : `<span style="font-size:11.5px;color:var(--text3);">el de ${esc(p._origen)} · escribí otro para cambiarlo solo en la tienda</span>`}
          </div></dd>
        ${p.gb ? `<dt>Capacidad</dt><dd>${esc(p.gb)}</dd>` : ''}
        ${p.color ? `<dt>Color</dt><dd>${esc(p.color)}</dd>` : ''}
        ${p.bateria != null ? `<dt>Batería</dt><dd>${p.bateria}%</dd>` : ''}
        ${p.estado ? `<dt>Estado</dt><dd>${esc(p.estado)}</dd>` : ''}
        <dt>Condición</dt><dd>${p.condicion === 'usado' ? 'Usado' : 'Nuevo'}</dd>
      </dl>
      ${/^(stock|inv)_/.test(p.id)
    ? `<button class="btn-secondary" style="width:auto;padding:7px 10px;font-size:12.5px;margin-top:10px;" ${on('click', 'editarOrigenCatalogo', p.id)}>✏️ ${p.precioUSD ? 'Editar' : 'Cargar el precio'} en ${p.id.startsWith('stock_') ? 'Stock equipos' : 'Inventario'}</button>`
    : `<div style="font-size:11.5px;color:var(--text3);margin-top:8px;">Precio y datos se editan en ${p.id.startsWith('consig_') ? 'Consignación' : 'la lista de precios (Base de conocimiento)'}.</div>`}
    </div>

    ${proveedoresHTML(p)}

    <details class="cat-sec">
      <summary><div class="cat-sec-t">SEO: cómo sale en Google</div></summary>
      <div class="field"><label>Descripción para buscadores <span style="color:var(--text3);font-weight:400;">(hasta 160 letras)</span></label>
        <textarea rows="2" maxlength="160" placeholder="${esc(descSeo)}" ${on('change', 'metaCatalogo', p.id, 'seoDescripcion', '$value')}>${esc(meta.seoDescripcion || '')}</textarea></div>
      <div class="field"><label>Palabras clave <span style="color:var(--text3);font-weight:400;">(separadas por coma)</span></label>
        <input type="text" value="${esc(meta.keywords || '')}" placeholder="iphone 13, usado, mar del plata" ${on('change', 'metaCatalogo', p.id, 'keywords', '$value')}></div>
      <div class="cat-seo-prev">
        <div class="t">${esc(tituloSeo)} — MarplaCity</div>
        <div class="u">${esc(urlProd)}</div>
        <div class="d">${esc(descSeo.slice(0, 160))}</div>
      </div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
        <button class="btn-secondary" style="width:auto;padding:7px 10px;font-size:12.5px;" ${on('click', 'copiarLink', urlProd)}>📋 Copiar link del producto</button>
        <span style="font-family:'DM Mono',monospace;font-size:11px;color:var(--text3);align-self:center;">${esc(p.id)}</span>
      </div>
    </details>`;

  // Arrastrar fotos al recuadro. Son listeners del elemento, no atributos: la CSP los permite.
  const zona = document.getElementById('cat-drop');
  zona.addEventListener('dragover', e => { e.preventDefault(); zona.classList.add('sobre'); });
  zona.addEventListener('dragleave', () => zona.classList.remove('sobre'));
  zona.addEventListener('drop', e => {
    e.preventDefault();
    zona.classList.remove('sobre');
    const archivos = [...(e.dataTransfer?.files || [])].filter(f => /^image\//.test(f.type));
    if (archivos.length) window.subirFotosDe(p.id, archivos);
  });
}

/**
 * Qué proveedores tienen el producto y a cuánto: a quién pedírselo cuando se venda. Solo
 * para productos de lista. Nada de esto se publica.
 */
function proveedoresHTML(p) {
  const ofertas = [...(p._ofertas || [])].sort((a, b) => (a.precioUSD || Infinity) - (b.precioUSD || Infinity));
  if (!ofertas.length) return '';
  const barata = ofertaMasBarata(ofertas);
  const regla = (contextoApp.cfg.catalogoUnificados || {})[p.id]?.regla || 'promedio';
  const varias = ofertas.length > 1;
  return `<div class="cat-sec">
      <div class="cat-sec-t">Proveedores <span class="n">· ${varias ? `está en ${ofertas.length} listas · no se publica` : 'a quién se lo pedís · no se publica'}</span></div>
      <div class="cat-provs">${ofertas.map(o => `
        <div class="cat-prov${o === barata && varias ? ' mejor' : ''}">
          <b>${esc(o.proveedor)}</b>
          <span class="como">${esc([o.producto, o.gb, o.color].filter(Boolean).join(' · '))}</span>
          <span class="precio">${o.precioUSD ? contextoApp.fmtUSD(o.precioUSD) : '—'}</span>
          ${o === barata && varias ? '<span class="cat-pill on">el más barato: pedíselo a este</span>' : ''}
        </div>`).join('')}</div>
      ${!varias ? '' : p._unificado ? `
      <div class="cat-prov-pie">
        <span>Unificado. Precio en la tienda:</span>
        <select ${on('change', 'reglaUnificado', p.id, '$value')}>${Object.entries(REGLAS_PRECIO).map(([k, t]) => `<option value="${k}"${k === regla ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <button class="btn-secondary" style="width:auto;padding:6px 10px;font-size:12.5px;" ${on('click', 'separarUnificado', p.id)}>Separar</button>
      </div>` : `
      <div class="cat-prov-pie"><span>Está repetido y vale el precio de ${esc(p._origen)}. Unificalo con <b>Buscar duplicados</b> para que el precio salga de todas las listas.</span></div>`}
    </div>`;
}

/** Las fotos encontradas en internet para elegir: miniatura, tamaño, fuente y una casilla. */
function candidatasHTML(p) {
  const c = contextoApp.catCandidatos;
  if (!c.lista.length) return `<div class="proveedor-alerta alerta-atencion" style="margin-top:10px;">No encontré fotos de este modelo en Amazon, MercadoLibre ni BestBuy. Probá subiendo una o pegando el link.${c.detalle ? `<div style="font-size:11px;opacity:.8;margin-top:4px;">${esc(c.detalle)}</div>` : ''}</div>`;
  const elegidas = c.lista.filter(x => x.elegida).length;
  return `<div class="cat-cands-cab">
      <b>${c.lista.length} foto${c.lista.length === 1 ? '' : 's'} encontrada${c.lista.length === 1 ? '' : 's'}</b> para "${esc(c.consulta)}" · ya vienen marcadas las de fondo blanco y mejor resolución; cambiá lo que quieras
    </div>
    <div class="cat-cands">${c.lista.map((x, i) => `
      <label class="cat-cand${x.elegida ? ' on' : ''}">
        <input type="checkbox" ${x.elegida ? 'checked' : ''} ${on('change', 'elegirCandidata', i, '$checked')}>
        <img src="${esc(x.thumb || x.url)}" loading="lazy" alt="" referrerpolicy="no-referrer" ${on('error', 'quitarImagen', '$this')}>
        <div class="d">${x.ancho ? `${x.ancho}×${x.alto}` : ''}${x.nota ? ` · <span style="color:#854F0B;">${esc(x.nota)}</span>` : ''}${x.fuente ? ` · ${esc(x.fuente)}` : ''}</div>
      </label>`).join('')}</div>
    <div class="cat-foto-acciones">
      <button class="btn-add" id="btn-cat-traer" style="width:auto;padding:8px 14px;font-size:13px;" ${on('click', 'guardarFotosElegidas', p.id)} ${elegidas ? '' : 'disabled'}>⬇️ Guardar ${elegidas || ''} elegida${elegidas === 1 ? '' : 's'}</button>
      <button class="btn-secondary" ${on('click', 'cancelarCandidatas')}>Cancelar</button>
    </div>`;
}

// ── Elegir de las guardadas ──────────────────────────────────
//
// Las fotos que ya están en Storage, para ponérselas a un producto sin volver a buscarlas:
// arriba las que son de su mismo modelo y color (ya marcadas), después las del mismo modelo
// en otro color, y abajo todas las demás con un buscador (shared/fotos-guardadas.js).

/** Las fotos sin producto: la IA o el dueño las miraron y no las asignaron a ninguno. */
const fotosSueltas = () => Object.keys(contextoApp.FOTOS_CLAS).filter(a => !contextoApp.FOTOS_CLAS[a]?.clave);
const fotosGuardadasDe = p => fotosGuardadasPara(p, contextoApp.claveFotoDe(p), contextoApp.FOTOS, fotosSueltas());

const MAX_GUARDADAS_A_LA_VISTA = 36;
const fotoGuardadaHTML = (x, elegidas) => `
      <label class="cat-cand${elegidas.has(x.archivo) ? ' on' : ''}" title="${esc(x.archivo)}">
        <input type="checkbox" ${elegidas.has(x.archivo) ? 'checked' : ''} ${on('change', 'marcarFotoGuardada', x.archivo, '$checked')}>
        <img src="${esc(contextoApp.FOTOS_BASE + encodeURIComponent(x.archivo))}" loading="lazy" alt="">
        <div class="d">${esc(x.clave || 'sin producto')}</div>
      </label>`;

/** La grilla de "todas las demás", según lo que se escribió en el buscador. */
function restoDeGuardadasHTML() {
  const g = contextoApp.catGuardadas;
  const resto = buscarEntreGuardadas(g.lista.filter(x => !x.parecido), g.q);
  if (!resto.length) return `<div class="cat-guardadas-nada">${g.q ? 'Ninguna foto guardada coincide con esa búsqueda.' : 'No hay más fotos guardadas.'}</div>`;
  const aLaVista = resto.slice(0, MAX_GUARDADAS_A_LA_VISTA);
  return aLaVista.map(x => fotoGuardadaHTML(x, g.elegidas)).join('')
    + (resto.length > aLaVista.length ? `<div class="cat-guardadas-nada">Hay ${resto.length - aLaVista.length} más: escribí el modelo o el color para encontrarlas.</div>` : '');
}

function guardadasHTML(p) {
  const g = contextoApp.catGuardadas;
  const iguales = g.lista.filter(x => x.parecido === 'igual'), delModelo = g.lista.filter(x => x.parecido === 'modelo');
  const n = g.elegidas.size;
  const grupo = (titulo, lista) => lista.length ? `<div class="cat-guardadas-t">${titulo}</div><div class="cat-cands">${lista.map(x => fotoGuardadaHTML(x, g.elegidas)).join('')}</div>` : '';
  const queEncontro = iguales.length ? `encontré <b>${iguales.length}</b> de este mismo modelo y color: ${iguales.length === 1 ? 'ya está marcada' : 'ya están marcadas'}`
    : delModelo.length ? 'no hay de este color; te muestro las del mismo modelo'
      : g.lista.length ? 'no encontré ninguna de este modelo: buscala abajo entre todas' : 'todavía no hay otras fotos guardadas';
  return `<div class="cat-cands-cab" id="cat-guardadas"><b>Fotos guardadas</b> · ${queEncontro}</div>
    ${grupo('De este modelo y color', iguales)}
    ${grupo('Del mismo modelo, en otro color', delModelo)}
    <div class="cat-guardadas-t">Todas las demás</div>
    <input type="search" id="cat-guardadas-q" class="cat-guardadas-q" placeholder="Buscar por modelo o color: iphone 16, pink…" value="${esc(g.q)}" ${on('input', 'filtrarFotosGuardadas', '$value')}>
    <div class="cat-cands" id="cat-guardadas-resto">${restoDeGuardadasHTML()}</div>
    <div class="cat-foto-acciones">
      <button class="btn-add" id="btn-cat-usar-guardadas" style="width:auto;padding:8px 14px;font-size:13px;" ${on('click', 'usarFotosGuardadas', p.id)} ${n ? '' : 'disabled'}>✓ Usar ${n || ''} foto${n === 1 ? '' : 's'}</button>
      <button class="btn-secondary" ${on('click', 'cerrarFotosGuardadas')}>Cancelar</button>
      <span style="font-size:11.5px;color:var(--text3);align-self:center;">Si otro producto ya usa esa foto, se le hace una copia: no la pierde.</span>
    </div>`;
}

/**
 * Lo que hay hoy en la base de fotos. Se dibuja para poder mirarlo: es el unico lugar
 * donde se ve, porque el archivo de imagen esta en el repositorio y el mapa en Firestore.
 */
/** Las claves de foto de todo lo que se puede publicar, para los selects de asignación. */
export function clavesDeProductos() {
  const claves = new Set();
  for (const p of catalogoCandidatos()) {
    const m = slugFoto(p.nombre);
    if (m) claves.add(p.color ? `${m}-${slugFoto(p.color)}` : m);
  }
  return [...claves].sort();
}

// Qué muestra la foto, en el orden en que van dentro de un producto: la de frente y dorso
// juntos es la principal en todo el catálogo; después el frente solo, y el resto.
export function renderFotosCatalogo() {
  const claves = Object.keys(contextoApp.FOTOS).sort();
  const total = claves.reduce((a, k) => a + contextoApp.FOTOS[k].length, 0);
  // Las que la IA miró y no pudo ubicar en ningún producto: se listan para asignarlas a mano.
  const sueltas = Object.keys(contextoApp.FOTOS_CLAS).filter(a => !contextoApp.FOTOS_CLAS[a]?.clave).sort();
  const detalle = k => contextoApp.fotoAbierta !== k ? '' : `
    <div style="grid-column:1/-1;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px;display:flex;flex-wrap:wrap;gap:10px;">
      ${contextoApp.FOTOS[k].map(a => {
    const c = contextoApp.FOTOS_CLAS[a] || {};
    return `
        <div style="width:150px;">
          <img src="${esc(contextoApp.FOTOS_BASE + a)}" loading="lazy" style="width:150px;height:110px;object-fit:contain;background:#fff;border:1px solid var(--border);border-radius:var(--radius-sm);">
          <div style="font-family:'DM Mono',monospace;font-size:9.5px;color:var(--text3);margin:4px 0;word-break:break-all;">${esc(a)}${c.manual ? ' · a mano' : c.clave ? ' · IA' : ''}</div>
          ${contextoApp.selectClave(a, k)}
          ${contextoApp.selectVista(a, c.vista)}
        </div>`;
  }).join('')}
    </div>`;
  const faltan = [...new Set(catalogoCandidatos().filter(p => p._sale && !p.fotos.length).map(contextoApp.claveFotoDe))];
  const btnAmz = document.getElementById('btn-cat-amazon');
  if (btnAmz && !btnAmz.disabled) btnAmz.textContent = faltan.length ? `🛒 Buscar en Amazon (${faltan.length} sin foto)` : '🛒 Buscar en Amazon';
  document.getElementById('cat-fotos').innerHTML = !claves.length && !sueltas.length ? '<div class="proveedor-alerta alerta-atencion">La base de fotos está vacía. Subí archivos a <code>fotos/</code> y tocá Clasificar.</div>' : `<div class="proveedor-alerta" style="margin-bottom:10px;"><b>${total}</b> imagen${total === 1 ? '' : 'es'} de <b>${claves.length}</b> modelo${claves.length === 1 ? '' : 's'}${faltan.length ? ` · <b>${faltan.length}</b> producto${faltan.length === 1 ? '' : 's'} sin foto` : ''}. Tocá una para ver sus fotos y moverlas.</div>
       <div style="display:grid;grid-template-columns:repeat(auto-fill,82px);gap:10px;">${claves.map(k => `
         <div style="width:82px;text-align:center;cursor:pointer;" ${on('click', 'abrirFotoCat', k)}>
           <img src="${esc(contextoApp.FOTOS_BASE + contextoApp.FOTOS[k][0])}" loading="lazy"
                style="width:82px;height:82px;object-fit:contain;background:#fff;border:1px solid ${contextoApp.fotoAbierta === k ? 'var(--text)' : 'var(--border)'};border-radius:var(--radius-sm);">
           <div style="font-family:'DM Mono',monospace;font-size:9.5px;color:var(--text3);margin-top:4px;word-break:break-all;line-height:1.25;">${esc(k)}${contextoApp.FOTOS[k].length > 1 ? ` ·${contextoApp.FOTOS[k].length}` : ''}</div>
         </div>${detalle(k)}`).join('')}</div>
       ${sueltas.length ? `
       <div class="proveedor-alerta alerta-atencion" style="margin-top:14px;">📷 <b>${sueltas.length} foto${sueltas.length === 1 ? '' : 's'} sin identificar.</b> La IA no supo de qué producto son: asignalas vos.</div>
       <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;">${sueltas.map(a => `
         <div style="width:150px;">
           <img src="${esc(contextoApp.FOTOS_BASE + a)}" loading="lazy" style="width:150px;height:110px;object-fit:contain;background:#fff;border:1px solid var(--border);border-radius:var(--radius-sm);">
           <div style="font-family:'DM Mono',monospace;font-size:9.5px;color:var(--text3);margin:4px 0;word-break:break-all;">${esc(a)}${contextoApp.FOTOS_CLAS[a]?.nota ? ` · ${esc(contextoApp.FOTOS_CLAS[a].nota)}` : ''}</div>
           ${contextoApp.selectClave(a, '')}
         </div>`).join('')}</div>` : ''}`;
}
/** El archivo de la foto principal de un producto (la primera de su modelo y color). */
const fotoPrincipalDe = p => {
  const clave = contextoApp.claveFotoDe(p);
  return (contextoApp.FOTOS[clave] || [])[0] || fotosPrestadas(p.nombre, p.color, clave)?.archivos[0] || '';
};

/**
 * Mide dónde está el producto dentro de cada foto: `{ archivo: [x0, y0, x1, y1, proporción] }`.
 *
 * Las fotos se piden al Worker tienda (`/fotos/leer`) y no a Storage, porque el bucket no
 * deja que una página lea los píxeles de sus imágenes. Si el Worker no contesta o todavía
 * no tiene esa ruta, se corta sin más: la tienda muestra las miniaturas como siempre.
 */
async function medirCajas(archivos) {
  const cajas = {};
  const base = (configuracion.api.tiendaRemota || contextoApp.TIENDA_URL) + '/fotos/leer?archivo=';
  const headers = await workerHeaders();
  let cortar = false;
  const medir = async archivo => {
    if (cortar) return;
    try {
      const r = await fetch(base + encodeURIComponent(archivo), { headers });
      if (!r.ok) {
        // "No encontré esa foto" es de este archivo; cualquier otra falla es del servicio.
        const d = await r.json().catch(() => ({}));
        if (!/esa foto/.test(String(d.error || ''))) cortar = true;
        return;
      }
      const bmp = await createImageBitmap(await r.blob());
      const k = Math.min(1, 96 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k));
      c.height = Math.max(1, Math.round(bmp.height * k));
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      cajas[archivo] = [...cajaDeFoto(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height), Math.round(bmp.width / bmp.height * 1000) / 1000];
    } catch (e) {
      if (/Failed to fetch|NetworkError|Load failed/i.test(String(e.message))) cortar = true;
    }
  };
  // De a seis: son fotos chicas y el Worker las entrega rápido.
  for (let i = 0; i < archivos.length && !cortar; i += 6) await Promise.all(archivos.slice(i, i + 6).map(medir));
  return cajas;
}

/**
 * Antes de publicar: mide la foto principal de los productos que van a la tienda y todavía
 * no se midieron, y guarda el resultado en el doc de fotos. Cada foto se mide una sola vez.
 */
async function asegurarCajasDeFotos() {
  const medidas = contextoApp.FOTOS_CAJAS || {};
  const faltan = [...new Set(catalogoCandidatos().filter(p => p._sale && p.fotos.length).map(fotoPrincipalDe).filter(a => a && !(a in medidas)))];
  if (!faltan.length) return 0;
  const nuevas = await medirCajas(faltan);
  const n = Object.keys(nuevas).length;
  if (!n) return 0;
  contextoApp.FOTOS_CAJAS = { ...medidas, ...nuevas };
  await setDoc(contextoApp.fotosDoc, contextoApp.withUser({ cajas: nuevas }), { merge: true });
  return n;
}

/** Los archivos de imagen que hay de verdad en `fotos/` de Firebase Storage. */
export async function archivosDeFotos() {
  return listarFotos();
}

/** Guarda el mapa y las decisiones. Solo se conservan decisiones de archivos que existen. */
export async function guardarFotos(archivos) {
  if (!requiereDuenoDelLocal()) return;
  const vivos = new Set(archivos);
  const clasificacion = Object.fromEntries(Object.entries(contextoApp.FOTOS_CLAS).filter(([a]) => vivos.has(a)));
  const mapa = armarMapaFotos(archivos, clasificacion);
  setSyncDot('syncing');
  await setDoc(contextoApp.fotosDoc, contextoApp.withUser({
    mapa,
    clasificacion,
    cajas: Object.fromEntries(Object.entries(contextoApp.FOTOS_CAJAS || {}).filter(([a]) => vivos.has(a))),
    base: contextoApp.FOTOS_BASE,
    actualizado: new Date().toISOString()
  }), {
    merge: false
  });
  return mapa;
}

/**
 * Una foto achicada a 1024 px y en JPEG, en base64, para mandarla a la IA.
 * Las fotos del celular pesan 3 o 4 MB; así van a 150 KB y la clasificación sale igual.
 */
export async function fotoParaIA(archivo) {
  const r = await fetch(contextoApp.FOTOS_BASE + encodeURIComponent(archivo));
  if (!r.ok) throw new Error(`no pude leer ${archivo} (${r.status})`);
  return imagenJpegBase64(await r.blob(), 1024);
}

/** Una imagen decodificada, respetando la orientación de la cámara. Si el navegador no puede (HEIC), avisa claro. */
async function decodificarImagen(blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    // Algunos navegadores no aceptan la opción; otros no decodifican el formato.
    try {
      return await createImageBitmap(blob);
    } catch {
      throw new Error(`no pude leer la imagen${blob.name ? ' ' + blob.name : ''}. Si es HEIC (foto de iPhone), convertila a JPG o PNG`);
    }
  }
}

/** Una imagen achicada a `max` px de lado, dibujada sobre blanco en un canvas. */
async function imagenEnCanvas(blob, max) {
  const bmp = await decodificarImagen(blob);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height); // los PNG con transparencia, sobre blanco
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

/** Una imagen achicada a `max` px de lado y pasada a JPEG, en base64 sin el prefijo. */
export async function imagenJpegBase64(blob, max) {
  return (await imagenEnCanvas(blob, max)).toDataURL('image/jpeg', 0.85).split(',')[1];
}

/** Una imagen achicada a `max` px de lado y pasada a JPEG, como archivo para subir. */
async function imagenJpegBlob(blob, max) {
  const c = await imagenEnCanvas(blob, max);
  return new Promise((resolver, rechazar) => c.toBlob(b => b ? resolver(b) : rechazar(new Error('no pude convertir la imagen')), 'image/jpeg', 0.85));
}

// ── La descripción, escrita a partir de los datos ────────────
//
// Lo que el cliente lee en la ficha de la tienda. Sale de lo que está cargado (batería,
// ciclos, estado, cosmética, capacidad, color, entrega) y la IA la pule; sin IA queda el
// borrador, que ya es correcto. Nunca inventa datos ni mete el precio: el precio cambia.

/** Los datos del producto para la descripción. De Stock se toman también estado y cosmética. */
function datosParaDescripcion(p) {
  const m = /^stock_(.+)$/.exec(p.id);
  const s = m ? contextoApp.stockItems.find(x => x.id === m[1]) : null;
  return {
    producto: p.nombre,
    capacidad: p.gb || '',
    color: p.color || '',
    condicion: p.condicion === 'usado' ? 'usado' : 'nuevo',
    estado: s?.estadoProducto || p.estado || '',
    cosmetica: s?.cosmetica || '',
    bateria: p.bateria != null ? Number(p.bateria) : null,
    ciclos: p.ciclos != null ? Number(p.ciclos) : s?.ciclos != null && s.ciclos !== '' ? Number(s.ciclos) : null,
    entrega: p._entrega === 'pedido' ? 'se trae a pedido' : 'está en el local, se puede ver y llevar en el momento',
    categoria: p.categoria || '',
  };
}

/** Todos los archivos de foto conocidos: los del mapa más los que tienen decisión. */
const archivosConocidos = () => new Set([...Object.values(contextoApp.FOTOS).flat(), ...Object.keys(contextoApp.FOTOS_CLAS)]);

/**
 * Le muestra a la IA las fotos que todavía no tienen producto y le pide que diga de cuál
 * son. Una foto "nueva" es la que no tiene decisión guardada y cuyo nombre tampoco
 * coincide con un producto: las que ya se nombraron bien a mano no se vuelven a mirar.
 */
/**
 * Busca en Amazon (vía el Worker tienda, que tiene la clave de SerpApi) las fotos de
 * los productos publicados que no tienen ninguna, y las sube a fotos/ del repo. Va de a
 * uno, con el progreso a la vista: cada producto es una búsqueda paga. Al terminar se
 * rearma el mapa con la IA para confirmar modelo y color.
 */
export function inicializarCatalogo() {
  // ══ Catálogo web ═════════════════════════════════════════════
  //
  // Una página pública con los equipos que hay. Lo importante no es la página: es QUÉ SE
  // ESCRIBE en el documento que la alimenta.
  //
  // La regla de Firestore deja que ese doc lo lea cualquiera, sin estar logueado, porque
  // es para clientes. O sea que no hay forma de "mostrar solo algunos campos" del lado del
  // que lee: lo que esté adentro, se ve. Por eso el filtrado pasa acá, al escribir, y hay
  // una sola función que arma el producto público. Si algún día hay que sumar un dato, se
  // agrega ahí y en ningún otro lado.
  //
  // NUNCA entran: el costo (`valorUSD` en stock, `precioUSD` en consignación, que es lo
  // que se le debe al proveedor), el IMEI, el proveedor, las notas internas, ni los
  // chequeos de FMI y blacklist.
  // ══ Pedidos del catálogo web ═════════════════════════════════
  //
  // Los escribe el Worker `tienda`; acá solo se miran y se cierran. Un pedido está
  // "abierto" mientras haya alguien esperando algo: pagó o reservó y todavía no se le
  // entregó. Lo demás (creado sin pagar, rechazado, entregado, cancelado) es historial.
  contextoApp.PED_ESTADOS = {
    creado: ['Sin pagar', 'badge-per'],
    pendiente: ['Pago en proceso', 'badge-per'],
    pagado: ['Pagado', 'badge-inc'],
    reservado: ['Reservado', 'badge-inc'],
    rechazado: ['Rechazado', 'badge-neg'],
    devuelto: ['Devuelto', 'badge-neg'],
    entregado: ['Entregado', ''],
    cancelado: ['Cancelado', '']
  };
  contextoApp.PED_PAGOS = {
    mp: 'Mercado Pago',
    tarjeta: 'Tarjeta (USD)',
    efectivo: 'Efectivo en el local'
  };
  contextoApp.pedidoAbierto = p => p.estado === 'pagado' || p.estado === 'reservado' || p.estado === 'pendiente';
  window.filtrarPedidos = f => {
    contextoApp.pedidosFiltro = f;
    renderPedidos();
  };
  window.cerrarPedido = async function (id, estado) {
    const p = contextoApp.pedidosItems.find(x => x.id === id);
    if (!p) return;
    if (estado === 'cancelado' && !confirm(`¿Cancelar el pedido de ${p.cliente?.nombre || 'este cliente'}?\n\n${p.estado === 'pagado' ? 'OJO: ya está pagado. La devolución del dinero la tenés que hacer desde Mercado Pago, esto solo lo saca de la lista.' : 'Solo lo saca de la lista de pedidos por atender.'}`)) return;
    setSyncDot('syncing');
    try {
      await updateDoc(doc(contextoApp.db, 'pedidos', id), {
        estado,
        actualizado: new Date().toISOString(),
        cerradoPor: contextoApp.currentUser && contextoApp.currentUser.email || contextoApp.uid
      });
      showToast(estado === 'entregado' ? 'Pedido entregado ✓' : 'Pedido cancelado');
    } catch (e) {
      showToast('No se pudo: ' + e.message, true);
      setSyncDot('error');
    }
  };

  // El catálogo de fotos vive en Firestore (`catalogo/fotos`), no acá.
  //
  // Estaba escrito en el código, y eso significaba que solo lo veía el sistema. Ahora es
  // un dato: lo lee esta pantalla para publicar, y lo puede leer el bot de Instagram para
  // saber de qué equipos hay imagen y dónde está cada una. Una sola fuente para los dos.
  //
  // La clave es `modelo-color` cuando la foto es de ese color, y `modelo` a secas cuando
  // sirve para cualquiera. Importa porque hay dos iPhone 15 en stock, uno negro y uno
  // rosa: con una sola foto por modelo, al rosa le saldría la del negro.
  contextoApp.FOTOS = {}; // { 'iphone-15-black': ['iphone-15-black.jpg'], ... }
  // Las fotos viven en Firebase Storage (core/fotos.js): de ahí las leen la tienda, el bot
  // y esta pantalla, y ahí se suben.
  contextoApp.FOTOS_BASE = configuracion.fotosBase || FOTOS_BASE;
  // Qué decidió la IA (o Juni a mano) de cada archivo: { 'IMG_0412.jpg': { clave, vista, confianza, manual } }.
  // `clave` en null es "mirada y no identificada". Manda sobre el nombre del archivo.
  contextoApp.FOTOS_CLAS = {};
  contextoApp.FOTOS_CAJAS = {};   // { 'iphone-15-black.jpg': [x0, y0, x1, y1, proporción] }: dónde está el producto en la foto
  contextoApp.fotoAbierta = null; // la clave cuyo detalle está desplegado en la grilla
  contextoApp.fotosDoc = doc(contextoApp.db, 'catalogo', 'fotos');
  contextoApp.catalogoDoc = doc(contextoApp.db, 'catalogo', 'publico');
  contextoApp.catPublicado = null; // lo último que se publicó, para comparar
  // La tienda pública: la misma dirección que TIENDA_PUBLICA (shared/sitio.js).
  contextoApp.LINK_CATALOGO = configuracion.basePublica + 'tienda'; // Reglas de cobro de la tienda. Pagar con tarjeta en dólares (Stripe) lleva recargo, y
  // Mercado Pago se ofrece solo para productos baratos: cobrar un teléfono por ahí dispara
  // impuestos que se comen el margen. Decidido por Juni el 06/09/2026.
  contextoApp.RECARGO_TARJETA_PCT = 5; // Mercado Pago cobra 8% con acreditación inmediata (visto en el primer pago real, 06/09/2026).
  contextoApp.RECARGO_MP_PCT = 8;
  contextoApp.MP_MAX_USD = 200;
  /**
   * El nombre del archivo de foto que le corresponde a un modelo.
   *
   * No hay una tabla que asocie producto con imagen: el nombre ES la asociación. "iPhone
   * 14 Pro" busca `fotos/iphone-14-pro.png`. Si el archivo no está, la página se cae sola
   * al recuadro con el modelo en grande, así que sumar una foto es dejarla en esa carpeta
   * con el nombre correcto y nada más — sin tocar código ni volver a publicar.
   *
   * Se le saca la capacidad porque la foto es del MODELO: un 128GB y un 256GB son la
   * misma foto.
   */

  contextoApp.productoPublico = (p, origen) => ({
    id: `${origen}_${p.id}`,
    tipo: 'equipo',
    nombre: String(p.nombre || p.producto || '').trim(),
    gb: String(p.gb || '').trim(),
    color: String(p.color || '').trim(),
    bateria: p.bateria != null && p.bateria !== '' ? Number(p.bateria) : null,
    ciclos: p.ciclos != null && p.ciclos !== '' ? Number(p.ciclos) : null,
    estado: String(p.estadoProducto || p.cosmetica || '').trim(),
    precioUSD: Number(origen === 'consig' ? p.precioVenta : p.precioVentaUSD) || 0,
    fotos: fotosDe(p.nombre || p.producto, p.color)
  }); // Un precio en la moneda que sea, pasado a dólares con el tipo de cambio de Configuración.
  contextoApp.enUSD = (precio, moneda) => {
    const n = Number(precio) || 0;
    if (moneda !== 'ARS') return n;
    const tc = parseFloat(contextoApp.cfg.tc) || 0;
    return tc ? Math.round(n / tc) : 0;
  };
  /** Un artículo del inventario (accesorios, cargadores, fundas): sin color ni batería. */
  contextoApp.accesorioPublico = p => ({
    id: `inv_${p.id}`,
    tipo: 'accesorio',
    nombre: String(p.nombre || '').trim(),
    gb: '',
    color: '',
    bateria: null,
    ciclos: null,
    estado: '',
    precioUSD: contextoApp.enUSD(p.sugerido, p.moneda),
    fotos: fotosDe(p.nombre, '')
  });
  /**
   * Un ítem de una lista de precios: NO está en el local, se trae a pedido. El id sale del
   * nombre y no de un doc, porque cada guardado de la lista es un doc nuevo y el cliente
   * que compartió el link ayer tiene que seguir cayendo en el mismo producto hoy.
   */
  contextoApp.pedidoPublico = (it, lista) => {
    // El color va en su campo aunque el proveedor lo haya escrito en el nombre: así la
    // tienda junta todos los colores de un modelo en una sola tarjeta. El id no cambia:
    // sale de la lista tal cual vino.
    const { nombre, color } = separarColor(it.producto, it.color);
    return {
      id: idDeItemLista(it),
      tipo: 'pedido',
      nombre,
      gb: capacidadPareja(it.gb),
      color,
      bateria: null,
      ciclos: null,
      estado: it.condicion === 'nuevo' ? 'Nuevo' : it.condicion === 'usado' ? 'Usado' : '',
      precioUSD: contextoApp.enUSD(it.precioPublico, lista.moneda),
      fotos: fotosDe(nombre, color)
    };
  };
  /**
   * La categoría de la página, deducida del nombre y del estado. Las categorías las pidió
   * Juni el 06/09/2026; el orden de las secciones de la portada es este por defecto y se
   * edita desde la pantalla Catálogo (cfg.catalogoCategorias). Las reglas se prueban de
   * arriba a abajo y gana la primera: los accesorios van antes que los equipos porque
   * "funda iPhone 15" tiene "iPhone" adentro.
   */

  /** Todas las categorías: las fijas más las que creó Juni (cfg.catalogoCategoriasExtra). */
  contextoApp.todasLasCategorias = () => [...CATEGORIAS_CATALOGO, ...(Array.isArray(contextoApp.cfg.catalogoCategoriasExtra) ? contextoApp.cfg.catalogoCategoriasExtra : [])];
  window.nuevaCategoria = function () {
    const nombre = String(prompt('Nombre de la categoría nueva (por ejemplo "Parlantes"):') || '').trim();
    if (!nombre) return;
    if (contextoApp.todasLasCategorias().some(c => c.toLowerCase() === nombre.toLowerCase())) {
      showToast('Esa categoría ya existe', true);
      return;
    }
    contextoApp.cfg.catalogoCategoriasExtra = [...(contextoApp.cfg.catalogoCategoriasExtra || []), nombre];
    setDoc(contextoApp.cfgDoc, contextoApp.withUser({
      catalogoCategoriasExtra: contextoApp.cfg.catalogoCategoriasExtra
    }), {
      merge: true
    }).catch(() => {});
    showToast(`Categoría "${nombre}" creada — asignale productos desde la tabla`);
    renderCatalogo();
  };

  /** Borrar una categoría propia. Los productos que la tenían vuelven a la automática. */
  window.borrarCategoria = function (nombre) {
    if (CATEGORIAS_CATALOGO.includes(nombre)) return;
    if (!confirm(`¿Borrar la categoría "${nombre}"?\n\nLos productos que la tenían vuelven a su categoría automática. No se borra ningún producto.`)) return;
    const ajustes = {
      ...(contextoApp.cfg.catalogoAjustes || {})
    };
    for (const id in ajustes) if (ajustes[id]?.categoria === nombre) {
      delete ajustes[id].categoria;
      if (!Object.keys(ajustes[id]).length) delete ajustes[id];
    }
    contextoApp.cfg.catalogoAjustes = ajustes;
    contextoApp.cfg.catalogoCategoriasExtra = (contextoApp.cfg.catalogoCategoriasExtra || []).filter(c => c !== nombre);
    contextoApp.cfg.catalogoCategorias = (contextoApp.cfg.catalogoCategorias || []).filter(c => c !== nombre);
    setDoc(contextoApp.cfgDoc, contextoApp.withUser({
      catalogoAjustes: ajustes,
      catalogoCategoriasExtra: contextoApp.cfg.catalogoCategoriasExtra,
      catalogoCategorias: contextoApp.cfg.catalogoCategorias
    }), {
      merge: true
    }).catch(() => {});
    renderCatalogo();
  };

  /** Lo que Juni decidió a mano de un producto: categoría y/o entrega. Vive en cfg.catalogoAjustes[id]. */
  window.ajusteCatalogo = function (id, campo, valor) {
    const ajustes = {
      ...(contextoApp.cfg.catalogoAjustes || {})
    };
    const aj = {
      ...(ajustes[id] || {})
    };
    if (valor) aj[campo] = valor;else delete aj[campo];
    if (Object.keys(aj).length) ajustes[id] = aj;else delete ajustes[id];
    contextoApp.cfg.catalogoAjustes = ajustes;
    setDoc(contextoApp.cfgDoc, contextoApp.withUser({
      catalogoAjustes: ajustes
    }), {
      merge: true
    }).catch(() => {});
    renderCatalogo();
  };
  window.moverCategoria = function (nombre, delta) {
    const orden = ordenCategorias();
    const i = orden.indexOf(nombre),
      j = i + delta;
    if (i < 0 || j < 0 || j >= orden.length) return;
    [orden[i], orden[j]] = [orden[j], orden[i]];
    contextoApp.cfg.catalogoCategorias = orden;
    setDoc(contextoApp.cfgDoc, contextoApp.withUser({
      catalogoCategorias: orden
    }), {
      merge: true
    }).catch(() => {});
    renderCatalogo();
  };
  contextoApp.catSeleccion = new Set();
  /** Seleccionar un producto (id) o todos los visibles (id null). */
  window.seleccionarTodoCatalogo = () => window.seleccionarCatalogo(null, contextoApp.catSeleccion.size === 0 || contextoApp.catSeleccion.size < catalogoFiltrados().length);
  window.moverSeleccionACategoria = el => { if (!el.value) return; window.accionCatalogo('categoria', el.value); el.value = ''; };
  window.seleccionarCatalogo = function (id, on) {
    if (id) on ? contextoApp.catSeleccion.add(id) : contextoApp.catSeleccion.delete(id);else if (on) catalogoFiltrados().forEach(p => contextoApp.catSeleccion.add(p.id));else contextoApp.catSeleccion.clear();
    renderCatalogo();
  };

  /**
   * Una acción sobre todos los seleccionados: mover de categoría, cambiar la entrega,
   * sacar o incluir en el catálogo. Un solo guardado por acción.
   */
  window.accionCatalogo = async function (campo, valor) {
    const ids = [...contextoApp.catSeleccion];
    if (!ids.length) return;
    if (campo === 'sale') {
      // Mandar a la tienda o sacar: se guarda la lista y se publica en el acto.
      if (!requiereDuenoDelLocal()) return;
      const items = catalogoCandidatos();
      const sinPrecio = valor ? ids.filter(id => !items.find(p => p.id === id)?.precioUSD).length : 0;
      if (!valor && !confirm(`¿Sacar de la tienda ${ids.length === 1 ? 'el producto seleccionado' : 'los ' + ids.length + ' seleccionados'}?\n\nDejan de verse en la tienda ya mismo. No se borra nada del sistema: siguen en Stock, Inventario o la lista, y los podés volver a mandar.`)) return;
      try {
        await cambiarIncluidos(ids, valor);
      } catch (e) {
        showToast('No se pudo guardar: ' + e.message, true);
        return;
      }
      contextoApp.catSeleccion.clear();
      renderCatalogo();
      await window.publicarCatalogo();
      if (sinPrecio) showToast(`${sinPrecio} de los elegidos no tiene${sinPrecio === 1 ? '' : 'n'} precio: quedan afuera hasta que lo cargues`, true);
      return;
    } else {
      const ajustes = {
        ...(contextoApp.cfg.catalogoAjustes || {})
      };
      ids.forEach(id => {
        ajustes[id] = {
          ...(ajustes[id] || {}),
          [campo]: valor
        };
      });
      contextoApp.cfg.catalogoAjustes = ajustes;
      setDoc(contextoApp.cfgDoc, contextoApp.withUser({
        catalogoAjustes: ajustes
      }), {
        merge: true
      }).catch(() => {});
      showToast(campo === 'categoria' ? `${ids.length} movidos a "${valor}"` : `${ids.length} marcados como ${valor === 'pedido' ? 'a pedido' : 'inmediato'}`);
    }
    contextoApp.catSeleccion.clear();
    renderCatalogo();
  };

  /** Eliminar del catálogo desde la ficha: pasa al siguiente producto, o cierra si era el último. */
  window.eliminarDelCatalogo = function (id) {
    if (!confirm('¿Sacar este producto de la tienda?\n\nDeja de verse ya mismo. No se borra del sistema y lo podés volver a mandar.')) return;
    const lista = catalogoFiltrados();
    const i = lista.findIndex(p => p.id === id);
    const vecino = lista[i + 1] || lista[i - 1];
    window.toggleCatalogo(id, false);
    if (vecino) {
      contextoApp.catFichaId = vecino.id;
      renderFichaCatalogo();
    } else window.cerrarFichaCatalogo();
  };
  window.filtrarCatalogo = () => renderCatalogo();
  /** Tarjetas o lista. Queda guardado en la config, como el resto de las preferencias. */
  window.modoCatalogo = () => {
    contextoApp.cfg.catalogoModo = contextoApp.cfg.catalogoModo === 'lista' ? 'tarjetas' : 'lista';
    setDoc(contextoApp.cfgDoc, contextoApp.withUser({
      catalogoModo: contextoApp.cfg.catalogoModo
    }), {
      merge: true
    }).catch(() => {});
    renderCatalogo();
  };
  window.notaCatalogo = function (id, texto) {
    const notas = {
      ...(contextoApp.cfg.catalogoNotas || {})
    };
    texto = String(texto || '').trim();
    if (texto) notas[id] = texto;else delete notas[id];
    contextoApp.cfg.catalogoNotas = notas;
    setDoc(contextoApp.cfgDoc, contextoApp.withUser({
      catalogoNotas: notas
    }), {
      merge: true
    }).then(() => {
      const p = catalogoCandidatos().find(x => x.id === id);
      showToast(p && estadoPublicacion(p) === 'tienda' ? `Guardado ✓ — ${avisoDePublicar('publicá para que se vea en la tienda', 'llega a la tienda en unos segundos')}` : 'Guardado ✓');
    }).catch(e => showToast('No se guardó: ' + e.message, true));
  };

  // Qué pestaña del catálogo está abierta: productos (las fuentes), tienda, categorias, fotos.
  // Fuentes y En la tienda comparten la grilla y la ficha; cambia qué se lista.
  contextoApp.catVista = 'productos';
  contextoApp.catFuente = '';   // la fuente elegida en Fuentes, o todas
  window.catTab = function (v) {
    contextoApp.catVista = v;
    ['productos', 'categorias', 'fotos', 'cobro'].forEach(t => {
      document.getElementById('cat-vista-' + t).style.display = t === v || t === 'productos' && v === 'tienda' ? '' : 'none';
    });
    ['productos', 'tienda', 'categorias', 'fotos', 'cobro'].forEach(t => document.getElementById('cat-tab-' + t).classList.toggle('on', t === v));
    contextoApp.catSeleccion.clear();
    if (v === 'cobro') pintarCobro();
    renderCatalogo();
  };

  // ── Cobro: el dólar y los recargos con los que cobra la tienda ──
  const campoCobro = id => document.getElementById('cat-cobro-' + id);
  const numeroCobro = id => { const n = parseFloat(campoCobro(id).value); return Number.isFinite(n) ? n : null; };
  function pintarCobro() {
    const c = reglasDeCobro();
    campoCobro('tc').value = c.tc || '';
    campoCobro('mp').value = c.recargoMpPct;
    campoCobro('mpmax').value = c.mpMaxUSD;
    campoCobro('tarjeta').value = c.recargoTarjetaPct;
    window.vistaPreviaCobro();
  }
  /** El ejemplo de abajo del formulario: cuánto paga un cliente por un producto de u$s 100. */
  window.vistaPreviaCobro = function () {
    const tc = numeroCobro('tc') || 0, mp = numeroCobro('mp') || 0, tarjeta = numeroCobro('tarjeta') || 0, max = numeroCobro('mpmax') || 0;
    const pesos = v => '$ ' + Math.round(v).toLocaleString('es-AR');
    campoCobro('ejemplo').textContent = !tc ? 'Falta el dólar: sin él la tienda no puede cobrar en pesos.'
      : `Ejemplo: un producto de u$s 100 se paga ${max >= 100 ? `${pesos(100 * tc * (1 + mp / 100))} con Mercado Pago` : 'solo en dólares o en el local (supera el tope de Mercado Pago)'}`
        + ` y u$s ${(100 * (1 + tarjeta / 100)).toLocaleString('es-AR')} con tarjeta en dólares.`;
  };
  window.guardarCobro = async function () {
    if (!requiereDuenoDelLocal()) return;
    const tc = numeroCobro('tc'), mp = numeroCobro('mp'), tarjeta = numeroCobro('tarjeta'), max = numeroCobro('mpmax');
    if (!(tc > 0)) return showToast('Poné el valor del dólar, en pesos.', true);
    if ([mp, tarjeta].some(n => n == null || n < 0 || n > 100)) return showToast('Los recargos van de 0 a 100 %.', true);
    if (max == null || max < 0) return showToast('El tope de Mercado Pago es un monto en dólares (0 para no ofrecerlo).', true);
    // El dólar es el mismo "Tipo de cambio habitual" de Configuración: un solo valor.
    const cambios = { tc: String(tc), cobroMpPct: mp, cobroTarjetaPct: tarjeta, cobroMpMaxUSD: max };
    contextoApp.cfg = { ...contextoApp.cfg, ...cambios };
    setSyncDot('syncing');
    try {
      await setDoc(contextoApp.cfgDoc, contextoApp.withUser(cambios), { merge: true });
      const enLaTienda = await publicarCobro();
      const campoConfig = document.getElementById('cfg-tc');
      if (campoConfig) campoConfig.value = cambios.tc;
      setSyncDot('ok');
      showToast(enLaTienda ? 'Guardado ✓ — la tienda ya cobra con estos valores' : 'Guardado ✓ — se aplica cuando publiques la tienda');
    } catch (e) {
      setSyncDot('error');
      showToast('No se pudo guardar: ' + e.message, true);
    }
  };
  /** Tocar una fuente muestra solo lo suyo; tocarla de nuevo vuelve a todas. */
  window.filtrarFuente = origen => {
    contextoApp.catFuente = contextoApp.catFuente === origen ? '' : origen;
    contextoApp.catSeleccion.clear();
    renderCatalogo();
  };
  window.LINK_CATALOGO_PUBLICO = () => contextoApp.LINK_CATALOGO;
  window.verCategoriaCatalogo = c => { window.catTab('productos'); document.getElementById('cat-f-cat').value = c; renderCatalogo(); };
  window.restaurarEnCatalogo = id => { window.toggleCatalogo(id, true); renderFichaCatalogo(); };
  /** Ir a editar el producto donde está cargado: el precio de venta se pone ahí, no en el catálogo. */
  window.editarOrigenCatalogo = id => {
    const m = /^(stock|inv)_(.+)$/.exec(id);
    if (!m) return;
    window.cerrarFichaCatalogo();
    if (m[1] === 'stock') { window.goTo('stock'); window.editarStock(m[2]); }
    else { window.goTo('inv'); window.abrirInv(m[2]); }
  };
  window.ajusteCatalogoFicha = (id, campo, valor) => { window.ajusteCatalogo(id, campo, valor); renderFichaCatalogo(); };
  /** El precio propio de la tienda: un número lo fija, vacío vuelve al de la fuente. */
  window.precioCatalogo = (id, valor) => {
    const n = Number(String(valor ?? '').replace(',', '.'));
    const p = catalogoCandidatos().find(x => x.id === id);
    // Escribir el mismo precio que la fuente no es un precio propio.
    const propio = Number.isFinite(n) && n > 0 && !(p && n === p._precioOrigen) ? Math.round(n) : '';
    window.ajusteCatalogo(id, 'precioUSD', propio);
    renderFichaCatalogo();
    showToast(propio ? `Precio en la tienda: ${contextoApp.fmtUSD(propio)} ✓ — ${avisoDePublicar('publicá para que se vea', 'llega en unos segundos')}` : 'Vuelve el precio de la fuente');
  };
  window.abrirTiendaPublica = () => window.open(contextoApp.LINK_CATALOGO, '_blank');

  /** La regla de precio de un producto unificado: promedio entre extremos, el más barato o el más caro. */
  window.reglaUnificado = async function (id, regla) {
    const g = (contextoApp.cfg.catalogoUnificados || {})[id];
    if (!g || !REGLAS_PRECIO[regla] || !requiereDuenoDelLocal()) return;
    const unificados = { ...contextoApp.cfg.catalogoUnificados, [id]: { ...g, regla } };
    contextoApp.cfg.catalogoUnificados = unificados;
    try {
      await updateDoc(contextoApp.cfgDoc, { catalogoUnificados: unificados });
      showToast(`Precio actualizado ✓ — ${avisoDePublicar('publicá para que se vea en la tienda', 'llega a la tienda en unos segundos')}`);
    } catch (e) { showToast('No se guardó: ' + e.message, true); }
    renderCatalogo();
    renderFichaCatalogo();
  };

  /** Deshacer una unificación: cada lista vuelve a mostrar su producto. En la tienda queda el que estaba. */
  window.separarUnificado = async function (id) {
    const g = (contextoApp.cfg.catalogoUnificados || {})[id];
    if (!g || !requiereDuenoDelLocal()) return;
    if (!confirm('¿Separar este producto?\n\nCada lista vuelve a mostrar el suyo, con su precio. En la tienda queda uno solo, el de la primera lista; los demás quedan en Fuentes sin publicar.')) return;
    const unificados = { ...contextoApp.cfg.catalogoUnificados };
    delete unificados[id];
    contextoApp.cfg.catalogoUnificados = unificados;
    try {
      // updateDoc reemplaza el mapa entero: con setDoc y merge la clave borrada volvería.
      await updateDoc(contextoApp.cfgDoc, { catalogoUnificados: unificados });
      showToast('Separado ✓');
    } catch (e) { showToast('No se guardó: ' + e.message, true); }
    renderCatalogo();
    if (catalogoCandidatos().some(p => p.id === id)) renderFichaCatalogo(); else window.cerrarFichaCatalogo();
  };

  /** La clave de foto de un producto (modelo + color), la misma que usa la página. */
  contextoApp.claveFotoDe = p => slugFoto(p.nombre) + (p.color ? '-' + slugFoto(p.color) : '');
  contextoApp.catFichaId = null;
  window.abrirFichaCatalogo = function (id) {
    if (contextoApp.catGuardadas?.id !== id) contextoApp.catGuardadas = null;
    contextoApp.catFichaId = id;
    renderFichaCatalogo();
    document.getElementById('cat-panel-fondo').classList.add('open');
    document.getElementById('cat-panel').classList.add('open');
  };
  window.cerrarFichaCatalogo = function () {
    contextoApp.catFichaId = null;
    document.getElementById('cat-panel-fondo').classList.remove('open');
    document.getElementById('cat-panel').classList.remove('open');
  };
  /** Pasar al producto anterior o siguiente de la grilla, sin cerrar la ficha. */
  window.fichaCatalogoVecina = function (delta) {
    const lista = catalogoFiltrados();
    const i = lista.findIndex(p => p.id === contextoApp.catFichaId);
    const j = i + delta;
    if (j < 0 || j >= lista.length) return;
    contextoApp.catFichaId = lista[j].id;
    renderFichaCatalogo();
  };

  /** Lo que Juni escribió a mano de un producto: descripción, título SEO, etc. Vive en cfg.catalogoNotas[id] (texto) y cfg.catalogoMeta[id] (objeto). */
  window.metaCatalogo = function (id, campo, valor) {
    const meta = {
      ...(contextoApp.cfg.catalogoMeta || {})
    };
    const m = {
      ...(meta[id] || {})
    };
    valor = String(valor || '').trim();
    if (valor) m[campo] = valor;else delete m[campo];
    if (Object.keys(m).length) meta[id] = m;else delete meta[id];
    contextoApp.cfg.catalogoMeta = meta;
    setDoc(contextoApp.cfgDoc, contextoApp.withUser({
      catalogoMeta: meta
    }), {
      merge: true
    }).then(() => showToast('Guardado ✓')).catch(e => showToast('No se guardó: ' + e.message, true));
    if (campo === 'titulo' || campo === 'seoDescripcion') renderFichaCatalogo(); // para la vista previa
  };
  contextoApp.VISTAS = {
    ambos: 'frente y dorso',
    frente: 'frente',
    dorso: 'dorso',
    lateral: 'lateral',
    caja: 'caja',
    otro: 'otro'
  };
  contextoApp.selectVista = (archivo, actual) => `<select ${on('change', 'vistaFoto', archivo, '$value')}
      style="width:100%;font-size:11px;padding:4px 6px;margin-top:4px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text);">
    <option value="">vista: ?</option>
    ${Object.entries(contextoApp.VISTAS).map(([k, v]) => `<option value="${esc(k)}" ${k === actual ? 'selected' : ''}>vista: ${v}</option>`).join('')}
  </select>`;
  contextoApp.selectClave = (archivo, actual) => {
    const opciones = [...new Set([...clavesDeProductos(), ...Object.keys(contextoApp.FOTOS)])].sort();
    return `<select ${on('change', 'asignarFoto', archivo, '$value')}
      style="width:100%;font-size:11px;padding:4px 6px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text);">
    <option value="">— sin asignar —</option>
    ${opciones.map(k => `<option value="${esc(k)}" ${k === actual ? 'selected' : ''}>${esc(k)}</option>`).join('')}
  </select>`;
  };
  window.abrirFotoCat = k => {
    contextoApp.fotoAbierta = contextoApp.fotoAbierta === k ? null : k;
    renderFotosCatalogo();
  };

  // ── Fotos desde la ficha del producto ──────────────────────
  //
  // Las fotos viven en Firebase Storage (core/fotos.js). Desde acá se suben, se traen de
  // un link o de Amazon (el Worker tienda las baja y las sube con el token del dueño), o
  // se sacan de un producto. Se ven al instante: no hay que esperar ningún deploy.

  /**
   * Elegir una o varias imágenes de la PC o el celular. El input va al documento antes
   * del click: suelto, en Safari del iPhone no abre el selector.
   */
  window.subirFotoCatalogo = function (id) {
    if (!requiereDuenoDelLocal()) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const elegidas = [...input.files];
      input.remove();
      if (elegidas.length) window.subirFotosDe(id, elegidas);
    });
    document.body.appendChild(input);
    input.click();
  };

  /** Sube las imágenes al producto, una por una y con el progreso a la vista. */
  window.subirFotosDe = async function (id, elegidas) {
    if (!requiereDuenoDelLocal()) return;
    const p = catalogoCandidatos().find(x => x.id === id);
    if (!p) return;
    const zona = document.getElementById('cat-drop');
    if (zona?.classList.contains('ocupado')) return;   // ya hay una subida andando
    const progreso = texto => { if (zona) { zona.classList.add('ocupado'); zona.innerHTML = `<b>${esc(texto)}</b>no cierres la ficha`; } };
    const clave = contextoApp.claveFotoDe(p);
    if (!clave) { showToast('Este producto no tiene un nombre con el que guardar la foto', true); return; }
    const conocidos = archivosConocidos();
    let n = (contextoApp.FOTOS[clave] || []).length;
    let subidas = 0;
    try {
      for (const f of elegidas) {
        progreso(`Subiendo ${subidas + 1} de ${elegidas.length}…`);
        const imagen = await imagenJpegBlob(f, 1600);
        // El nombre es el del producto: iphone-15-black.jpg, y -2, -3 para las siguientes.
        let archivo;
        do { n++; archivo = `${clave}${n > 1 ? '-' + n : ''}.jpg`; } while (conocidos.has(archivo));
        try {
          await subirFoto(archivo, imagen);
        } catch (e) {
          console.error('subida de foto', archivo, e.code, e.message);
          throw new Error(e.code === 'storage/unauthorized' || e.code === 'storage/unauthenticated' ? 'no autorizado: entrá con la cuenta del dueño del local' : e.code === 'storage/retry-limit-exceeded' ? 'no hay conexión con Firebase Storage, probá de nuevo' : e.code === 'storage/quota-exceeded' ? 'se llenó el espacio de Storage' : e.message);
        }
        conocidos.add(archivo);
        contextoApp.FOTOS_CLAS = { ...contextoApp.FOTOS_CLAS, [archivo]: { clave, vista: n === 1 ? 'frente' : '', manual: true } };
        subidas++;
      }
      await guardarFotos([...conocidos]);
      showToast(`${subidas} foto${subidas === 1 ? '' : 's'} subida${subidas === 1 ? '' : 's'} ✓`);
    } catch (e) {
      if (subidas) await guardarFotos([...conocidos]).catch(() => {});
      showToast('No pude subir: ' + e.message, true);
      setSyncDot('error');
    }
    renderFichaCatalogo();
  };

  /** Que una foto pase a ser la primera: es la única "frente y dorso"; la que lo era pasa a "frente". */
  window.hacerPrincipalFoto = async function (archivo, clave) {
    if (!requiereDuenoDelLocal()) return;
    const clas = { ...contextoApp.FOTOS_CLAS };
    for (const a of contextoApp.FOTOS[clave] || []) {
      const c = clas[a] || {};
      if (a !== archivo && c.vista === 'ambos') clas[a] = { ...c, clave: 'clave' in c ? c.clave : clave, vista: 'frente', manual: true };
    }
    const c = clas[archivo] || {};
    clas[archivo] = { ...c, clave: 'clave' in c ? c.clave : clave, vista: 'ambos', manual: true };
    contextoApp.FOTOS_CLAS = clas;
    await guardarFotos([...archivosConocidos()]);
    renderFichaCatalogo();
  };

  // ── Fotos de internet, a elección ──────────────────────────
  //
  // El Worker busca en Amazon y en Google Imágenes (dos búsquedas de SerpApi) y devuelve
  // candidatas con tamaño y fuente, sin bajar nada. Acá se muestran, Juni marca las que
  // quiere y recién ahí el Worker las baja y las sube a Firebase Storage.
  const urlTiendaRemota = () => configuracion.api.tiendaRemota || contextoApp.TIENDA_URL;
  contextoApp.catCandidatos = null;   // { id, consulta, lista: [{url, thumb, ancho, alto, fuente, color, elegida}] }

  window.buscarFotosProducto = async function (id) {
    if (!requiereDuenoDelLocal()) return;
    const p = catalogoCandidatos().find(x => x.id === id);
    if (!p) return;
    const btn = document.getElementById('btn-cat-buscar-fotos');
    if (btn) { btn.disabled = true; btn.textContent = 'Buscando en Amazon, MercadoLibre y BestBuy…'; }
    try {
      // La misma búsqueda de "Buscar fotos que faltan": sale del título del producto, y cada
      // candidata se mide (fondo blanco, resolución, repetidas) antes de marcarla. Hasta el
      // 24/11/2026 este botón marcaba las dos primeras sin mirarlas, y así entraron
      // publicidades como foto principal.
      const meta = (contextoApp.cfg.catalogoMeta || {})[id] || {};
      const r = await contextoApp.candidatasParaLaFicha(p, meta.titulo || '');
      const lista = r.candidatas.map(c => ({ url: c.url, thumb: c.url, ancho: c.ancho, alto: c.alto, fuente: c.fuente, elegida: !!c.elegida, nota: c.nota || (c.aproximada ? 'parecida: revisala' : '') }));
      contextoApp.catGuardadas = null;
      contextoApp.catCandidatos = { id, consulta: r.consulta || meta.titulo || [p.nombre, p.color].filter(Boolean).join(' '), lista, detalle: r.detalle || '' };
      if (!lista.length) showToast('No encontré fotos de este modelo', true);
    } catch (e) {
      showToast('No pude buscar: ' + e.message, true);
      setSyncDot('error');
    }
    renderFichaCatalogo();
  };

  window.elegirCandidata = (i, marcada) => {
    const c = contextoApp.catCandidatos;
    if (!c || !c.lista[i]) return;
    c.lista[i].elegida = !!marcada;
    renderFichaCatalogo();
  };
  window.cancelarCandidatas = () => { contextoApp.catCandidatos = null; renderFichaCatalogo(); };

  /** Bajar y subir las elegidas, y dejarlas asignadas al producto. */
  window.guardarFotosElegidas = async function (id) {
    const c = contextoApp.catCandidatos;
    if (!c || c.id !== id) return;
    const urls = c.lista.filter(x => x.elegida).map(x => x.url).slice(0, 6);
    if (!urls.length) return;
    const btn = document.getElementById('btn-cat-traer');
    if (btn) { btn.disabled = true; btn.textContent = `Trayendo ${urls.length}…`; }
    await traerFotosDeUrls(id, urls);
  };

  // ── Elegir de las guardadas ──
  contextoApp.catGuardadas = null;   // { id, lista: [{archivo, clave, parecido}], elegidas: Set(archivos), q }

  /** Abre el panel con las guardadas ordenadas para este producto y las de su modelo y color ya marcadas. */
  window.abrirFotosGuardadas = function (id) {
    const p = catalogoCandidatos().find(x => x.id === id);
    if (!p) return;
    const lista = fotosGuardadasDe(p);
    contextoApp.catCandidatos = null;
    contextoApp.catGuardadas = { id, lista, elegidas: new Set(lista.filter(x => x.parecido === 'igual').slice(0, 6).map(x => x.archivo)), q: '' };
    renderFichaCatalogo();
    document.getElementById('cat-guardadas')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  window.cerrarFotosGuardadas = () => { contextoApp.catGuardadas = null; renderFichaCatalogo(); };
  window.marcarFotoGuardada = (archivo, marcada) => {
    const g = contextoApp.catGuardadas;
    if (!g) return;
    if (marcada) g.elegidas.add(archivo); else g.elegidas.delete(archivo);
    renderFichaCatalogo();
  };
  /** Mientras se escribe solo se redibuja la grilla de abajo: el buscador no pierde el foco. */
  window.filtrarFotosGuardadas = texto => {
    const g = contextoApp.catGuardadas;
    if (!g) return;
    g.q = String(texto || '');
    const caja = document.getElementById('cat-guardadas-resto');
    if (caja) caja.innerHTML = restoDeGuardadasHTML();
  };

  /**
   * Le pone al producto las fotos elegidas. Una foto es de un solo producto: si la que se
   * eligió no la usa nadie más (quedó de un nombre viejo, o estaba sin asignar) se mueve; si
   * otro producto la está usando, el Worker tienda hace una copia y ese no la pierde.
   */
  window.usarFotosGuardadas = async function (id) {
    if (!requiereDuenoDelLocal()) return;
    const g = contextoApp.catGuardadas;
    const p = catalogoCandidatos().find(x => x.id === id);
    if (!g || g.id !== id || !p || !g.elegidas.size) return;
    const clave = contextoApp.claveFotoDe(p);
    const enUso = new Set(catalogoCandidatos().map(contextoApp.claveFotoDe));
    const claveDe = Object.fromEntries(g.lista.map(x => [x.archivo, x.clave]));
    const elegidas = [...g.elegidas].filter(a => a in claveDe);
    const copiar = elegidas.filter(a => claveDe[a] && enUso.has(claveDe[a])).slice(0, 6);   // lo que acepta /fotos/traer
    const mover = elegidas.filter(a => !claveDe[a] || !enUso.has(claveDe[a]));
    const btn = document.getElementById('btn-cat-usar-guardadas');
    if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
    setSyncDot('syncing');
    let clasificacion = { ...contextoApp.FOTOS_CLAS };
    for (const a of mover) clasificacion = { ...clasificacion, [a]: { ...(clasificacion[a] || {}), clave, manual: true } };
    const conocidos = archivosConocidos();
    let copiadas = 0, error = '';
    if (copiar.length) {
      // El número desde el que nombrar las copias: después de las que tiene, de las que se mueven y de cualquier archivo con ese nombre.
      let desde = (contextoApp.FOTOS[clave] || []).length + mover.length + 1;
      while ([...conocidos].some(a => a.startsWith(`${clave}${desde > 1 ? '-' + desde : ''}.`))) desde++;
      try {
        const r = await fetch(urlTiendaRemota() + '/fotos/traer', {
          method: 'POST',
          headers: await workerHeaders(),
          body: JSON.stringify({ base: clave, desde, urls: copiar.map(a => contextoApp.FOTOS_BASE + encodeURIComponent(a)) })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `el Worker respondió ${r.status}`);
        for (const a of d.subidos || []) {
          conocidos.add(a);
          clasificacion = { ...clasificacion, [a]: { clave, vista: '', manual: true } };
        }
        copiadas = d.subidos?.length || 0;
      } catch (e) {
        error = e.message;
      }
    }
    try {
      contextoApp.FOTOS_CLAS = clasificacion;
      if (mover.length || copiadas) await guardarFotos([...conocidos]);
      const n = mover.length + copiadas;
      const faltaron = copiar.length - copiadas;
      contextoApp.catGuardadas = null;
      setSyncDot(error ? 'error' : 'ok');
      showToast(n ? `${n} foto${n === 1 ? '' : 's'} en el producto ✓${faltaron ? ` · ${faltaron} no se ${faltaron === 1 ? 'pudo' : 'pudieron'} copiar${error ? ': ' + error : ''}` : ''}` : `No se pudieron copiar: ${error || 'el servicio no las entregó'}`, !n);
    } catch (e) {
      setSyncDot('error');
      showToast('No pude guardar: ' + e.message, true);
    }
    renderFichaCatalogo();
  };

  /** Un link de foto pegado a mano: la baja en su tamaño original y la asigna al producto. */
  window.traerFotoPorLink = async function (id) {
    const caja = document.getElementById('cat-link-foto');
    const url = String(caja?.value || '').trim();
    if (!url) { showToast('Pegá primero el link de la foto', true); return; }
    if (!/^https:\/\/[^\s/]+\.[^\s/]+\/\S+/.test(url)) { showToast('Eso no parece un link de imagen (tiene que empezar con https://)', true); return; }
    const btn = document.getElementById('btn-cat-link-foto');
    if (btn) { btn.disabled = true; btn.textContent = 'Trayendo…'; }
    await traerFotosDeUrls(id, [url]);
  };

  /** Lo común: el Worker baja las URLs y las sube a Firebase Storage con el nombre del producto. */
  async function traerFotosDeUrls(id, urls) {
    if (!requiereDuenoDelLocal()) return;
    const p = catalogoCandidatos().find(x => x.id === id);
    if (!p) return;
    const clave = contextoApp.claveFotoDe(p);
    const conocidos = archivosConocidos();
    // El número desde el que nombrar: después de las que ya tiene y de cualquier archivo con ese nombre.
    let desde = (contextoApp.FOTOS[clave] || []).length + 1;
    while ([...conocidos].some(a => a.startsWith(`${clave}${desde > 1 ? '-' + desde : ''}.`))) desde++;
    try {
      const r = await fetch(urlTiendaRemota() + '/fotos/traer', {
        method: 'POST',
        headers: await workerHeaders(),
        body: JSON.stringify({ base: clave, desde, urls })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `el Worker respondió ${r.status}`);
      for (const a of d.subidos || []) {
        conocidos.add(a);
        contextoApp.FOTOS_CLAS = { ...contextoApp.FOTOS_CLAS, [a]: { clave, vista: '', manual: true } };
      }
      if (d.subidos?.length) await guardarFotos([...conocidos]);
      contextoApp.catCandidatos = null;
      const n = d.subidos?.length || 0;
      showToast(n ? `${n} foto${n === 1 ? '' : 's'} guardada${n === 1 ? '' : 's'} ✓${d.fallidas?.length ? ` · ${d.fallidas.length} no se pudo bajar` : ''}` : 'No se pudo bajar esa foto: el sitio no la entrega o no es una imagen', !n);
    } catch (e) {
      showToast('No pude traerlas: ' + e.message, true);
      setSyncDot('error');
    }
    renderFichaCatalogo();
  }

  /**
   * La descripción pulida por la IA. Devuelve el borrador si la IA no está o falla: el
   * borrador ya dice la verdad, solo que más seco.
   */
  async function describirConIA(p) {
    const datos = datosParaDescripcion(p);
    const borrador = borradorDescripcion(datos);
    try {
      const resp = await fetch(contextoApp.WORKER_URL, {
        method: 'POST',
        headers: await workerHeaders(),
        body: JSON.stringify({
          model: 'claude-sonnet-5',
          max_tokens: 200,
          output_config: { effort: 'low' },
          system: 'Escribís las descripciones de productos de la tienda online de MarplaCity, un local de celulares de Mar del Plata. Castellano rioplatense (voseo), directo y concreto: datos, no relleno. Nada de "ideal para", "perfecto para", "no te lo pierdas" ni adjetivos de venta. Devolvés SOLO el texto, sin título, sin comillas, sin emojis, sin listas, sin precio. Máximo 2 oraciones cortas (unas 30 palabras en total). Usás únicamente los datos que te dan: no inventás especificaciones, garantías, accesorios ni promociones. Si un dato no está, no lo mencionás.',
          messages: [{ role: 'user', content: `Datos del producto (JSON):\n${JSON.stringify(datos)}\n\nBorrador a mejorar:\n${borrador}` }]
        })
      });
      const texto = textoDeIA(await resp.json()).replace(/^["“]|["”]$/g, '').trim();
      return { texto: texto.length > 20 ? texto : borrador, conIA: texto.length > 20 };
    } catch (e) {
      console.warn('descripción sin IA:', e.message);
      return { texto: borrador, conIA: false };
    }
  }

  contextoApp.describirConIA = describirConIA;   // la usa también "Importar nueva lista"
  /** La descripción base de un producto, sin IA: la usa "Buscar fotos que faltan" cuando la IA no contesta. */
  contextoApp.borradorDe = p => borradorDescripcion(datosParaDescripcion(p));

  /** Escribir la descripción de un producto desde su ficha y guardarla. */
  window.generarDescripcionCatalogo = async function (id) {
    const p = catalogoCandidatos().find(x => x.id === id);
    if (!p) return;
    const btn = document.getElementById('btn-cat-describir');
    if (btn) { btn.disabled = true; btn.textContent = 'Escribiendo…'; }
    const { texto, conIA } = await describirConIA(p);
    const area = document.getElementById('cat-desc');
    if (area) area.value = texto;
    window.notaCatalogo(id, texto);
    if (!conIA) showToast('La escribí sin la IA (no respondió): revisala', true);
    renderFichaCatalogo();
  };

  /** Lo mismo para todos los seleccionados que no tienen descripción, uno por uno. */
  window.describirSeleccionados = async function () {
    const ids = [...contextoApp.catSeleccion];
    const lista = catalogoCandidatos().filter(p => ids.includes(p.id) && !p.descripcion);
    if (!lista.length) { showToast('Los seleccionados ya tienen descripción'); return; }
    if (!confirm(`¿Escribir la descripción de ${lista.length} producto${lista.length === 1 ? '' : 's'} con la IA?\n\nSolo los que no tienen; después las podés retocar una por una.`)) return;
    let hechas = 0;
    for (const p of lista) {
      showToast(`Escribiendo ${hechas + 1} de ${lista.length}: ${p.nombre}…`);
      const { texto } = await describirConIA(p);
      window.notaCatalogo(p.id, texto);
      hechas++;
    }
    contextoApp.catSeleccion.clear();
    renderCatalogo();
    showToast(`${hechas} descripción${hechas === 1 ? '' : 'es'} escrita${hechas === 1 ? '' : 's'} ✓ — ${avisoDePublicar('publicá para que salgan en la tienda', 'salen en la tienda en unos segundos')}`);
  };

  /** Sacar una foto de un producto. El archivo queda en la carpeta, sin asignar (pestaña Fotos). */
  window.quitarFotoCatalogo = async function (archivo) {
    if (!confirm('¿Sacar esta foto del producto?\n\nNo se borra el archivo: queda sin asignar en la pestaña Fotos, por si era de otro producto.')) return;
    await window.asignarFoto(archivo, '');
    renderFichaCatalogo();
  };

  /** Corregir qué muestra una foto. Cambia el orden dentro del producto: "ambos" pasa a ser la principal. */
  window.vistaFoto = async function (archivo, vista) {
    if (!requiereDuenoDelLocal()) return;
    const previa = contextoApp.FOTOS_CLAS[archivo] || {};
    // Si el archivo no tenía decisión, la clave sigue saliendo del nombre: se conserva la que tiene hoy.
    const clave = 'clave' in previa ? previa.clave : Object.keys(contextoApp.FOTOS).find(k => contextoApp.FOTOS[k].includes(archivo)) || null;
    contextoApp.FOTOS_CLAS = {
      ...contextoApp.FOTOS_CLAS,
      [archivo]: {
        ...previa,
        clave,
        vista: vista || '',
        manual: true
      }
    };
    const archivos = [...new Set([...Object.values(contextoApp.FOTOS).flat(), ...Object.keys(contextoApp.FOTOS_CLAS)])];
    await guardarFotos(archivos);
  };

  /** Mover una foto a un producto (o sacarla). Lo que se decide a mano pisa a la IA y al nombre. */
  window.asignarFoto = async function (archivo, clave) {
    if (!requiereDuenoDelLocal()) return;
    contextoApp.FOTOS_CLAS = {
      ...contextoApp.FOTOS_CLAS,
      [archivo]: {
        ...(contextoApp.FOTOS_CLAS[archivo] || {}),
        clave: clave || null,
        manual: true
      }
    };
    const archivos = [...new Set([...Object.values(contextoApp.FOTOS).flat(), ...Object.keys(contextoApp.FOTOS_CLAS)])];
    await guardarFotos(archivos);
  };
  window.buscarFotosAmazon = async function () {
    if (!requiereDuenoDelLocal()) return;
    const btn = document.getElementById('btn-cat-amazon');
    if (!btn) return;
    const salen = catalogoCandidatos().filter(p => p._sale && !p.fotos.length);
    // Un producto por modelo+color: las variantes de capacidad comparten la foto.
    const vistos = new Set(),
      lista = [];
    for (const p of salen) {
      const k = slugFoto(p.nombre) + (p.color ? '-' + slugFoto(p.color) : '');
      if (vistos.has(k)) continue;
      vistos.add(k);
      lista.push(p);
    }
    if (!lista.length) return;
    // De a 20: cada producto es una búsqueda paga (250 gratis por mes). Una tanda de
    // 181 se comió el mes entero de un click el 07/09/2026.
    const TANDA = 20;
    const tanda = lista.slice(0, TANDA);
    if (!confirm(`Buscar fotos en Amazon para ${tanda.length} producto${tanda.length === 1 ? '' : 's'}${lista.length > TANDA ? ` (de ${lista.length} sin foto: van de a ${TANDA} por vez)` : ''}?\n\nCada uno es una búsqueda (hay 250 gratis por mes). Las fotos que encuentre se suben a fotos/ del repositorio y después la IA las revisa.`)) return;
    btn.disabled = true;
    let ok = 0,
      sin = 0,
      fallo = 0;
    const detalle = [];
    for (let i = 0; i < tanda.length; i++) {
      const p = tanda[i];
      btn.textContent = `Buscando ${i + 1} de ${tanda.length}: ${p.nombre}…`;
      try {
        const r = await fetch(contextoApp.TIENDA_URL + '/fotos', {
          method: 'POST',
          headers: await workerHeaders(),
          body: JSON.stringify({
            nombre: p.nombre,
            gb: p.gb,
            color: p.color,
            tipo: p.tipo
          })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `el Worker respondió ${r.status}`);
        if (d.subidos?.length) {
          ok++;
          detalle.push(`✓ ${p.nombre}${p.color ? ' ' + p.color : ''}: ${d.subidos.length} foto${d.subidos.length === 1 ? '' : 's'}`);
        } else {
          sin++;
          detalle.push(`– ${p.nombre}${p.color ? ' ' + p.color : ''}: nada parecido en Amazon`);
        }
      } catch (e) {
        fallo++;
        detalle.push(`✕ ${p.nombre}: ${e.message}`);
        if (/SERPAPI|GITHUB|no autorizado/i.test(e.message)) break;
      }
    }
    btn.disabled = false;
    console.log('Fotos desde Amazon:\n' + detalle.join('\n'));
    showToast(`Amazon: ${ok} con foto, ${sin} sin resultado${fallo ? `, ${fallo} con error` : ''}${lista.length > TANDA ? ` · quedan ${lista.length - tanda.length} sin foto para otra tanda` : ''}. Ahora tocá "Clasificar fotos nuevas" para que la IA las confirme.`);
    renderCatalogo();
  };
  window.clasificarFotos = async function () {
    if (!requiereDuenoDelLocal()) return;
    const btn = document.getElementById('btn-cat-ia');
    btn.disabled = true;
    btn.textContent = 'Leyendo la carpeta…';
    try {
      const archivos = await archivosDeFotos();
      const conocidas = new Set(clavesDeProductos());
      const stems = new Set(archivos.map(n => n.replace(/\.[^.]+$/, '')));
      const nuevas = archivos.filter(a => {
        if (contextoApp.FOTOS_CLAS[a]) return false;
        const stem = a.replace(/\.[^.]+$/, '');
        const m = /^(.+)-[2-9]$/.exec(stem);
        return !conocidas.has(m && stems.has(m[1]) ? m[1] : stem);
      });
      if (!nuevas.length) {
        await guardarFotos(archivos);
        showToast('No hay fotos nuevas para clasificar — mapa sincronizado ✓');
        return;
      }

      // Los productos entre los que tiene que elegir: nombre y color, sin capacidad.
      const productos = [...new Set(catalogoCandidatos().map(p => JSON.stringify({
        producto: p.nombre,
        color: p.color || ''
      })))].map(x => JSON.parse(x));
      const LOTE = 6;
      let hechas = 0;
      for (let i = 0; i < nuevas.length; i += LOTE) {
        const lote = nuevas.slice(i, i + LOTE);
        btn.textContent = `Mirando ${Math.min(i + LOTE, nuevas.length)} de ${nuevas.length}…`;
        const contenido = [];
        for (const a of lote) {
          contenido.push({
            type: 'text',
            text: `Archivo: ${a}`
          });
          contenido.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/jpeg',
              data: await fotoParaIA(a)
            }
          });
        }
        contenido.push({
          type: 'text',
          text: `Sos el que ordena las fotos de productos de un local de celulares. Para CADA archivo de arriba decí de qué producto es.

Productos que se venden (elegí "producto" y "color" EXACTAMENTE de esta lista; si la foto es de un producto que no está, poné null en producto):
${JSON.stringify(productos)}

Reglas:
- Mirá el equipo de la foto: modelo (por cámaras, botones, isla, notch, tamaño), color, si es un accesorio.
- vista: si la foto muestra el FRENTE Y EL DORSO JUNTOS (dos teléfonos lado a lado, uno de pantalla y otro de espalda), vista = "ambos": esa es la foto principal. Solo el frente (pantalla), "frente". Solo el dorso, "dorso". De costado, "lateral". La caja o los accesorios, "caja". Otra cosa, "otro".
- Si dudás entre dos modelos parecidos (13 vs 14, Pro vs no Pro), poné confianza "baja".
- No inventes colores que no están en la lista para ese producto.

Devolvé SOLO un JSON array, sin texto ni backticks, un objeto por archivo:
[{"archivo":"...","producto":"iPhone 13"|null,"color":"Red"|"","vista":"ambos|frente|dorso|lateral|caja|otro","confianza":"alta|baja","nota":"qué viste, en 5 palabras"}]`
        });
        const resp = await fetch(contextoApp.WORKER_URL, {
          method: 'POST',
          headers: await workerHeaders(),
          body: JSON.stringify({
            model: 'claude-sonnet-5',
            max_tokens: 3000,
            output_config: {
              effort: 'low'
            },
            messages: [{
              role: 'user',
              content: contenido
            }]
          })
        });
        const txt = textoDeIA(await resp.json()).replace(/^```(?:json)?\s*|\s*```$/g, '');
        const lista = JSON.parse(txt);
        if (!Array.isArray(lista)) throw new Error('la IA no devolvió una lista');
        for (const r of lista) {
          if (!lote.includes(r.archivo)) continue;
          const clave = r.producto ? slugFoto(r.producto) + (r.color ? '-' + slugFoto(r.color) : '') : null;
          contextoApp.FOTOS_CLAS = {
            ...contextoApp.FOTOS_CLAS,
            [r.archivo]: {
              clave,
              vista: String(r.vista || 'otro'),
              confianza: String(r.confianza || ''),
              nota: String(r.nota || '').slice(0, 80),
              manual: false
            }
          };
          hechas++;
        }
        // Lo que la IA no nombró queda como "sin identificar", para que no se vuelva a pagar.
        for (const a of lote) if (!contextoApp.FOTOS_CLAS[a]) contextoApp.FOTOS_CLAS = {
          ...contextoApp.FOTOS_CLAS,
          [a]: {
            clave: null,
            vista: 'otro',
            nota: 'la IA no la mencionó',
            manual: false
          }
        };
      }
      const mapa = await guardarFotos(archivos);
      const sinDueno = nuevas.filter(a => !contextoApp.FOTOS_CLAS[a]?.clave).length;
      const bajas = nuevas.filter(a => contextoApp.FOTOS_CLAS[a]?.confianza === 'baja').length;
      showToast(`Clasificadas ${hechas} foto${hechas === 1 ? '' : 's'} ✓ — ${Object.keys(mapa).length} modelos con imagen` + (sinDueno ? ` · ${sinDueno} sin identificar` : '') + (bajas ? ` · ${bajas} con duda, revisalas` : ''));
    } catch (e) {
      showToast('No pude clasificar: ' + e.message, true);
      setSyncDot('error');
    }
    btn.disabled = false;
    btn.textContent = '🤖 Clasificar fotos nuevas';
  };

  /**
   * Rearma el mapa leyendo qué archivos hay realmente en `fotos/` de Firebase Storage:
   * si un archivo aparece en la lista, la URL de la foto anda seguro.
   *
   * La clave sale del nombre del archivo sin extensión. Las fotos extra del mismo equipo
   * terminan en `-2`, `-3`: ese sufijo se saca SOLO si existe el archivo base sin él, para
   * no romper un modelo que de verdad termine en número.
   */
  window.sincronizarFotos = async function () {
    if (!requiereDuenoDelLocal()) return;
    const btn = document.getElementById('btn-cat-fotos');
    btn.disabled = true;
    btn.textContent = 'Leyendo la carpeta…';
    try {
      const archivos = await archivosDeFotos();
      const mapa = await guardarFotos(archivos);
      showToast(`Fotos sincronizadas ✓ — ${archivos.length} imagen${archivos.length === 1 ? '' : 'es'}, ${Object.keys(mapa).length} modelos`);
    } catch (e) {
      showToast('No pude sincronizar: ' + e.message, true);
      setSyncDot('error');
    }
    btn.disabled = false;
    btn.textContent = '🔄 Sincronizar con la carpeta';
  };
  /** Mandar a la tienda (o sacar) un producto desde su ficha, y publicar en el acto. */
  window.toggleCatalogo = async function (id, sale) {
    if (!requiereDuenoDelLocal()) return;
    try {
      await cambiarIncluidos([id], sale);
    } catch (e) {
      showToast('No se pudo guardar: ' + e.message, true);
      return;
    }
    renderCatalogo();
    await window.publicarCatalogo();
  };
  window.copiarLinkCatalogo = function () {
    navigator.clipboard.writeText(contextoApp.LINK_CATALOGO).then(() => showToast('Link copiado ✓')).catch(() => showToast('No pude copiar — seleccionalo a mano', true));
  };
  window.publicarCatalogo = async function () {
    if (!requiereDuenoDelLocal()) return;
    if (!listasConfirmadas()) {
      showToast('Todavía no pude confirmar las listas con el servidor (¿sin conexión?): probá de nuevo en unos segundos', true);
      return;
    }
    const btn = document.getElementById('btn-cat-publicar');
    // Si ya hay una publicación en curso (del botón o de Publicar sola), no se pisa.
    await conLaPublicacionTomada(async () => {
      btn.disabled = true;
      btn.textContent = 'Midiendo fotos…';
      try {
        await medirMiniaturas();
        if (!catalogoCandidatos().some(p => p._sale) && !confirm('No hay ningún equipo para publicar.\n\nLa página va a quedar vacía. ¿Seguro?')) return;
        btn.textContent = 'Publicando…';
        setSyncDot('syncing');
        try {
          const n = await escribirTienda();
          showToast(`Catálogo publicado ✓ — ${n} producto${n === 1 ? '' : 's'}`);
        } catch (e) {
          showToast('Error al publicar: ' + e.message, true);
          setSyncDot('error');
        }
      } finally {
        btn.disabled = false;
        btn.textContent = '🌐 Publicar';
      }
    });
  };

  // ══ Asistente ════════════════════════════════════════════════
  //
  // Un chat que entiende lo que le contás y prepara el trabajo. La regla de oro está en el
  // diseño y no en el prompt: LAS HERRAMIENTAS QUE ESCRIBEN NO EXISTEN. El modelo solo
  // puede buscar, resumir y PROPONER; lo que propone se dibuja como una ficha que hay que
  // confirmar a mano. Aunque el modelo se equivoque o alguien le meta una instrucción rara
  // en el texto de una conversación, no hay forma de que un dato entre solo.
  //
  // Las herramientas corren en este navegador, con los permisos que ya tenés: el asistente
  // no accede a nada a lo que vos no accedas.
}
