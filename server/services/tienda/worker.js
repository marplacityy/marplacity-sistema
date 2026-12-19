/**
 * MarplaCity — Worker de la tienda (cobros del catálogo web)
 * -----------------------------------------------------------
 * La página pública (catalogo.html) no puede cobrar sola: las credenciales de Mercado
 * Pago viven acá. La página manda el pedido, este Worker lo guarda en `pedidos`, arma
 * el link de pago y recibe el aviso de Mercado Pago cuando el pago se aprueba.
 *
 * Es un Worker aparte del bot, del facturador y del asistente, por lo mismo que ellos:
 * un deploy de uno no tiene por qué poder romper a los otros, y el token de este no
 * puede tocar facturas ni conversaciones.
 *
 * Rutas:
 *   GET  /               diagnóstico: qué variables están cargadas
 *   POST /pedido         crea el pedido; devuelve {id, url} (url = a dónde ir a pagar)
 *   GET  /pedido/:id     el estado del pedido, para la pantalla de vuelta del pago
 *   POST /mp/webhook     Mercado Pago avisa que un pago cambió
 *   POST /stripe/webhook Stripe avisa que un pago cambió
 *   POST /fotos          busca y sube a Storage las imágenes de un producto (solo el dueño)
 *   POST /fotos/buscar   candidatos de foto de Amazon, MercadoLibre y BestBuy para elegir a mano, sin bajar nada (solo el dueño)
 *   POST /fotos/traer    baja las URLs elegidas o pegadas y las sube a Storage (solo el dueño)
 *   GET  /fotos/leer     una foto de Storage (?archivo=) o de una de las tiendas (?url=), para que el sistema la mida (solo el dueño)
 *   POST /ia/mejorar     título, categoría, descripción y etiquetas SEO de una tanda de productos (solo el dueño)
 *   POST /ia/texto       un texto de la IA que esté cargada, para lo que el sistema necesite (solo el dueño)
 *
 * Variables (Settings → Variables del panel de Cloudflare, o `wrangler secret put`):
 *   FIREBASE_PROJECT   (Text)    mis-gastos-21e7b
 *   FIREBASE_KEY       (Secret)  API key web de Firebase
 *   OWNER_UID          (Text)    el uid del dueño: los pedidos son suyos
 *   TIENDA_EMAIL       (Text)    tienda@marplacity.com (usuario de servicio en Firebase Auth)
 *   TIENDA_PASSWORD    (Secret)  su contraseña
 *   MP_ACCESS_TOKEN    (Secret)  Access Token de Mercado Pago (el de prueba o el de producción)
 *   MP_WEBHOOK_SECRET  (Secret)  la "clave secreta" de Webhooks de la app de MP (opcional, pero conviene)
 *   STRIPE_SECRET_KEY  (Secret)  clave secreta de Stripe (sk_test_... primero, sk_live_... después)
 *   STRIPE_WEBHOOK_SECRET (Secret) el "signing secret" del endpoint de webhook en Stripe (whsec_...)
 *   SERPAPI_KEY, FOTOS_BUCKET  ver fotos.js
 *   DEEPSEEK_KEY, OPENAI_KEY, GEMINI_KEY, ANTHROPIC_KEY, IA_PROVEEDOR  ver ia.js (alcanza con una clave)
 *   CATALOGO_URL       (Text)    a dónde vuelve el cliente después de pagar (si falta, TIENDA_PUBLICA)
 *
 * Los precios NUNCA vienen de la página: se leen de `catalogo/publico`, que es lo que
 * publicó el dueño. Un cliente que edite el HTML no puede pagar menos.
 */

import { leerDoc, escribirDoc, crearSiNoExiste } from '../facturador/firestore.js';
import { fotosParaProducto, candidatosDeFotos, traerFotos, urlPublicaSegura, leerFoto, leerFotoDeTienda } from './fotos.js';
import { mejorarProductos, textoConIA, proveedoresCargados, PROVEEDORES_IA } from './ia.js';
import { TIENDA_PUBLICA } from '../../../src/shared/sitio.js';
import { cantidadMaxima, MAX_CANTIDAD_PEDIDO } from '../../../src/shared/catalogo.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Firebase-Token',
};

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    if (request.method === 'GET' && url.pathname === '/') {
      return json({
        ok: true,
        vars: {
          FIREBASE_PROJECT: !!env.FIREBASE_PROJECT, FIREBASE_KEY: !!env.FIREBASE_KEY, OWNER_UID: !!env.OWNER_UID,
          TIENDA_EMAIL: !!env.TIENDA_EMAIL, TIENDA_PASSWORD: !!env.TIENDA_PASSWORD,
          MP_ACCESS_TOKEN: !!env.MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET: !!env.MP_WEBHOOK_SECRET,
          STRIPE_SECRET_KEY: !!env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: !!env.STRIPE_WEBHOOK_SECRET,
          SERPAPI_KEY: !!env.SERPAPI_KEY, FOTOS_BUCKET: !!env.FOTOS_BUCKET,
          CATALOGO_URL: !!env.CATALOGO_URL,
        },
        // Qué IA hay cargada, en el orden en que se prueban (solo los nombres).
        ia: proveedoresCargados(env),
      });
    }

    try {
      if (request.method === 'POST' && url.pathname === '/pedido') return await crearPedido(request, env, url);

      const m = /^\/pedido\/([A-Za-z0-9-]{8,64})$/.exec(url.pathname);
      if (request.method === 'GET' && m) return await verPedido(m[1], env);

      if (request.method === 'POST' && url.pathname === '/mp/webhook') return await webhookMP(request, env, ctx, url);
      if (request.method === 'POST' && url.pathname === '/stripe/webhook') return await webhookStripe(request, env, ctx);
      if (request.method === 'POST' && url.pathname === '/fotos') return await buscarFotos(request, env);
      if (request.method === 'POST' && url.pathname === '/fotos/buscar') return await buscarCandidatos(request, env);
      if (request.method === 'POST' && url.pathname === '/fotos/traer') return await traerElegidas(request, env);
      if (request.method === 'GET' && url.pathname === '/fotos/leer') return await leerUnaFoto(request, env, url);
      if (request.method === 'POST' && url.pathname === '/ia/mejorar') return await iaMejorar(request, env);
      if (request.method === 'POST' && url.pathname === '/ia/texto') return await iaTexto(request, env);
    } catch (e) {
      console.log('error en tienda', url.pathname, e.name);
      return json({ error: 'No se pudo completar la operación de la tienda.' }, 500);
    }

    return json({ error: 'no existe' }, 404);
  },
};

// ── El pedido ────────────────────────────────────────────────

const PAGOS = ['mp', 'tarjeta', 'efectivo'];
const ENTREGAS = ['retiro', 'envio'];
const MAX_ITEMS = 20;
const MAX_CANTIDAD = MAX_CANTIDAD_PEDIDO;

/**
 * Las líneas del pedido con el precio de lo publicado, o {error}. `productos` es el
 * catálogo publicado; `items` viene validado. Exportado para el test.
 */
export function lineasDelPedido(items, productos) {
  const lineas = [];
  for (const it of items) {
    const producto = (productos || []).find(x => x && x.id === it.id);
    if (!producto) return { error: 'un producto del carrito ya no está en el catálogo', estado: 404 };
    if (it.cantidad > cantidadMaxima(producto)) return { error: `de "${producto.nombre}" hay una sola unidad`, estado: 400 };
    const precioUSD = Number(producto.precioUSD) || 0;
    if (precioUSD <= 0) return { error: 'el producto no tiene precio válido', estado: 400 };
    lineas.push({
      id: producto.id, nombre: producto.nombre || '', gb: producto.gb || '', color: producto.color || '',
      tipo: producto.tipo || 'equipo', precioUSD, cantidad: it.cantidad,
    });
  }
  return { lineas, totalUSD: lineas.reduce((s, l) => s + l.precioUSD * l.cantidad, 0) };
}

/** El renglón que ven Mercado Pago y Stripe: el producto, o cuántos son si hay varios. */
const tituloDelPedido = pedido => {
  const items = pedido.items?.length ? pedido.items : [{ ...pedido.producto, cantidad: 1 }];
  const nombre = l => [l.nombre, l.gb, l.color].filter(Boolean).join(' ') + (l.cantidad > 1 ? ` x${l.cantidad}` : '');
  const unidades = items.reduce((s, l) => s + (l.cantidad || 1), 0);
  return (items.length === 1 ? nombre(items[0]) : `${unidades} productos: ${items.map(nombre).join(', ')}`).slice(0, 250);
};

/**
 * Lo que manda la página, limpio y validado. Devuelve {error} si algo no sirve.
 * Exportado para el test.
 */
export function validarPedido(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'pedido inválido' };
  const t = (v, max) => String(v ?? '').trim().slice(0, max);
  // El carrito manda `items`; la tienda vieja mandaba un solo `productoId`.
  const crudos = Array.isArray(body.items) ? body.items : [{ id: body.productoId, cantidad: 1 }];
  if (crudos.length > MAX_ITEMS) return { error: `el carrito admite hasta ${MAX_ITEMS} productos distintos` };
  const items = [];
  for (const it of crudos) {
    const id = t(it?.id, 120);
    const cantidad = it?.cantidad == null ? 1 : Number(it.cantidad);
    if (!id) return { error: 'falta el producto' };
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_CANTIDAD) return { error: 'cantidad inválida' };
    const repetido = items.find(x => x.id === id);
    if (repetido) repetido.cantidad += cantidad; else items.push({ id, cantidad });
  }
  if (items.some(x => x.cantidad > MAX_CANTIDAD)) return { error: 'cantidad inválida' };
  const p = {
    items,
    productoId: items[0]?.id || '',
    pago: t(body.pago, 20),
    entrega: t(body.entrega, 20),
    direccion: t(body.direccion, 300),
    nombre: t(body.nombre, 80),
    whatsapp: t(body.whatsapp, 30).replace(/[^\d+]/g, ''),
    email: t(body.email, 120).toLowerCase(),
  };
  if (!p.productoId) return { error: 'falta el producto' };
  if (!PAGOS.includes(p.pago)) return { error: 'forma de pago inválida' };
  if (!ENTREGAS.includes(p.entrega)) return { error: 'forma de entrega inválida' };
  if (p.entrega === 'envio' && p.direccion.length < 5) return { error: 'falta la dirección de entrega' };
  if (p.nombre.length < 2) return { error: 'falta el nombre' };
  if (p.whatsapp.replace(/\D/g, '').length < 8) return { error: 'el WhatsApp no parece un número' };
  if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return { error: 'el email no parece válido' };
  return p;
}

/**
 * Cuánto se cobra, según la forma de pago y las reglas publicadas con el catálogo.
 * Exportado para el test.
 */
export function montoDelPedido(producto, pago, cobro) {
  const usd = Number(producto.precioUSD) || 0;
  const tc = Number(cobro?.tc) || 0;
  const rec = Number(cobro?.recargoTarjetaPct) || 0;
  const recMp = Number(cobro?.recargoMpPct) || 0;
  const mpMax = Number(cobro?.mpMaxUSD) || 0;
  if (!Number.isFinite(usd) || usd <= 0) return { error: 'el producto no tiene precio válido' };
  if (![tc, rec, recMp, mpMax].every(Number.isFinite) || tc < 0 || rec < 0 || recMp < 0 || rec > 100 || recMp > 100) return { error: 'configuración de cobro inválida' };
  if (pago === 'mp') {
    if (!tc) return { error: 'el catálogo no tiene tipo de cambio: hay que volver a publicarlo' };
    if (mpMax && usd > mpMax) return { error: `Mercado Pago solo para productos de hasta u$s ${mpMax}` };
    // El recargo cubre la comisión de MP: el cliente paga el precio más ese porcentaje.
    return { montoUSD: usd, montoARS: Math.round(usd * tc * (1 + recMp / 100)), tc };
  }
  if (pago === 'tarjeta') return { montoUSD: Math.round(usd * (1 + rec / 100)), montoARS: null, tc };
  return { montoUSD: usd, montoARS: null, tc };
}

// ── Reserva de las unidades únicas ───────────────────────────
//
// Un equipo usado es una sola unidad. Sin reserva, dos clientes que lo compraban casi a
// la vez pagaban los dos. Cada unidad única del carrito toma un candado en
// `reservas/{hash del id}` que apunta al pedido; otro pedido solo puede tomarlo cuando
// el anterior se cayó: rechazado, cancelado, devuelto, o sin pagar pasado su plazo.

const MIN_PARA_PAGAR = 35;           // el link de pago vence a los 30 (Stripe pide 30 o más)
const DIAS_PAGO_PENDIENTE = 3;       // pago en efectivo de MP (Rapipago, Pago Fácil)

/** ¿La reserva de este pedido ya no vale? Exportado para el test. */
export function reservaLiberada(pedido, ahora = Date.now()) {
  if (!pedido) return true;
  if (['rechazado', 'cancelado', 'devuelto'].includes(pedido.estado)) return true;
  const desde = Date.parse(pedido.actualizado || pedido.creado || '') || 0;
  const min = (ahora - desde) / 60000;
  if (pedido.estado === 'creado') return min > MIN_PARA_PAGAR;
  if (pedido.estado === 'pendiente') return min > DIAS_PAGO_PENDIENTE * 1440;
  return false; // reservado (efectivo en el local), pagado, entregado
}

async function idDeReserva(productoId) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(productoId)));
  return [...new Uint8Array(h)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Toma la reserva de cada unidad única del carrito, o devuelve el nombre de la ocupada. */
async function reservarUnicos(env, idToken, lineas, productos, pedidoId) {
  for (const l of lineas) {
    const producto = (productos || []).find(x => x && x.id === l.id);
    if (cantidadMaxima(producto) !== 1) continue;
    const path = `reservas/${await idDeReserva(l.id)}`;
    const reserva = { userId: env.OWNER_UID, productoId: l.id, pedidoId, creado: new Date().toISOString() };
    if (await crearSiNoExiste(env, idToken, path, reserva)) continue;
    const vieja = await leerDoc(env, idToken, path);
    if (vieja?.pedidoId === pedidoId) continue;
    const suPedido = vieja?.pedidoId ? await leerDoc(env, idToken, `pedidos/${vieja.pedidoId}`) : null;
    if (!reservaLiberada(suPedido)) return l.nombre || 'ese equipo';
    await escribirDoc(env, idToken, path, reserva);
  }
  return null;
}

async function crearPedido(request, env, url) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'json inválido' }, 400); }
  const p = validarPedido(body);
  if (p.error) return json({ error: p.error }, 400);

  const idToken = await tokenDeLaTienda(env);
  if (!idToken) return json({ error: 'la tienda no se pudo loguear a Firebase' }, 503);

  // El producto y el precio salen de lo publicado, nunca del pedido.
  const catalogo = await leerDoc(env, idToken, 'catalogo/publico');
  const carrito = lineasDelPedido(p.items, catalogo?.productos);
  if (carrito.error) return json({ error: carrito.error }, carrito.estado);

  // Las reglas de cobro (tope de MP, recargos) se aplican al total del carrito.
  const monto = montoDelPedido({ precioUSD: carrito.totalUSD }, p.pago, catalogo.cobro);
  if (monto.error) return json({ error: monto.error }, 400);

  const id = crypto.randomUUID();
  const ocupado = await reservarUnicos(env, idToken, carrito.lineas, catalogo?.productos, id);
  if (ocupado) return json({ error: `"${ocupado}" lo acaba de reservar otra persona. Si su pago no se completa vuelve a estar disponible en un rato.` }, 409);
  const ahora = new Date().toISOString();
  const pedido = {
    userId: env.OWNER_UID,
    estado: p.pago === 'efectivo' ? 'reservado' : 'creado',
    // `producto` es la primera línea: lo leen las pantallas de antes del carrito.
    producto: (({ cantidad: _c, ...l }) => l)(carrito.lineas[0]),
    items: carrito.lineas,
    pago: p.pago,
    entrega: p.entrega,
    direccion: p.direccion,
    cliente: { nombre: p.nombre, whatsapp: p.whatsapp, email: p.email },
    montoUSD: monto.montoUSD,
    montoARS: monto.montoARS,
    tc: monto.tc,
    creado: ahora,
    fecha: ahora.slice(0, 10),
    actualizado: ahora,
  };

  let pagoUrl = null;
  if (p.pago === 'mp') {
    const pref = await preferenciaMP(env, id, pedido, url.origin);
    pedido.mp = { preferenceId: pref.id };
    pagoUrl = pref.init_point;
  }
  if (p.pago === 'tarjeta') {
    const ses = await sesionStripe(env, id, pedido);
    pedido.stripe = { sessionId: ses.id };
    pagoUrl = ses.url;
  }

  await escribirDoc(env, idToken, `pedidos/${id}`, pedido);
  console.log('pedido creado', id, pedido.estado, pedido.producto.nombre, pedido.pago, pedido.montoARS ?? pedido.montoUSD);
  return json({ id, estado: pedido.estado, url: pagoUrl });
}

/**
 * Lo que la página puede mostrar de un pedido. Quien tiene el id (largo y al azar) ve
 * esto y nada más.
 *
 * Si el pedido sigue "creado", antes de contestar se le pregunta a la pasarela por el
 * pago. La página llama acá justo cuando el cliente vuelve de pagar, y el webhook puede
 * no haber llegado todavía (o no estar configurado): sin esto, el cliente veía "pago
 * aprobado" y el sistema "sin pagar". Pasó el 06/09/2026 con el primer pago real de Stripe.
 */
async function verPedido(id, env) {
  const idToken = await tokenDeLaTienda(env);
  if (!idToken) return json({ error: 'la tienda no se pudo loguear a Firebase' }, 503);
  let d = await leerDoc(env, idToken, `pedidos/${id}`);
  if (!d) return json({ error: 'no existe' }, 404);
  // También si quedó pendiente o rechazado: el cliente puede haber reintentado y pagado.
  if (['creado', 'pendiente', 'rechazado'].includes(d.estado)) {
    try {
      if (d.pago === 'tarjeta' && d.stripe?.sessionId) await actualizarSesionStripe(env, d.stripe.sessionId);
      if (d.pago === 'mp') await buscarPagoMP(env, id);
      d = (await leerDoc(env, idToken, `pedidos/${id}`)) || d;
    } catch (e) { console.log('no se pudo consultar el pago de', id, e.message); }
  }
  return json({
    id, estado: d.estado, pago: d.pago, entrega: d.entrega,
    producto: d.producto?.nombre || '', montoUSD: d.montoUSD, montoARS: d.montoARS,
    items: (d.items || []).map(l => ({ nombre: l.nombre, gb: l.gb, color: l.color, cantidad: l.cantidad, precioUSD: l.precioUSD })),
  });
}

// ── Fotos desde Amazon ───────────────────────────────────────

/**
 * Lo llama el sistema (solo el dueño, con su token de Firebase) para un producto sin
 * foto. Cada llamada es una búsqueda en SerpApi: el sistema las hace de a una, con el
 * progreso a la vista, para que el dueño pueda frenar.
 */
async function buscarFotos(request, env) {
  const token = request.headers.get('X-Firebase-Token');
  const uid = await uidDelToken(token, env);
  if (!uid || uid !== env.OWNER_UID) return json({ error: 'no autorizado' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'json inválido' }, 400); }
  const nombre = String(body.nombre || '').trim().slice(0, 120);
  if (!nombre) return json({ error: 'falta el nombre' }, 400);
  try {
    const r = await fotosParaProducto(env, {
      nombre, gb: String(body.gb || '').trim(), color: String(body.color || '').trim(), esAccesorio: body.tipo === 'accesorio',
    }, token);
    console.log('fotos', r.consulta, '->', r.subidos.length, 'subidas de', r.candidatos, 'resultados');
    return json(r);
  } catch (e) {
    console.log('fotos error', nombre, e.message);
    return json({ error: e.message }, 502);
  }
}

/**
 * Los candidatos de foto para elegir a mano: Amazon y Google Imágenes, con tamaño y
 * fuente, sin bajar nada. Dos búsquedas de SerpApi por click.
 */
async function buscarCandidatos(request, env) {
  const uid = await uidDelToken(request.headers.get('X-Firebase-Token'), env);
  if (!uid || uid !== env.OWNER_UID) return json({ error: 'no autorizado' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'json inválido' }, 400); }
  const nombre = String(body.nombre || '').trim().slice(0, 120);
  if (!nombre) return json({ error: 'falta el nombre' }, 400);
  try {
    // `titulo` es el nombre que armó la IA: si viene, la búsqueda sale de ahí (como en Ecommodo).
    const r = await candidatosDeFotos(env, { nombre, titulo: String(body.titulo || '').trim().slice(0, 160), color: String(body.color || '').trim().slice(0, 60), esAccesorio: body.tipo === 'accesorio' });
    console.log('candidatos', r.consulta, '->', r.candidatos.length, JSON.stringify(r.fuentes));
    return json(r);
  } catch (e) {
    console.log('candidatos error', nombre, e.message);
    return json({ error: e.message }, 502);
  }
}

/** Una foto de `fotos/`, con permiso para que la página del sistema lea sus píxeles. */
async function leerUnaFoto(request, env, url) {
  const uid = await uidDelToken(request.headers.get('X-Firebase-Token'), env);
  if (!uid || uid !== env.OWNER_UID) return json({ error: 'no autorizado' }, 401);
  // Una foto propia (de Storage) o una candidata de las tiendas que no deja leerla desde otra página.
  const externa = url.searchParams.get('url');
  const foto = await (externa ? leerFotoDeTienda(externa) : leerFoto(env, url.searchParams.get('archivo'))).catch(() => null);
  if (!foto) return json({ error: 'no encontré esa foto' }, 404);
  return new Response(foto.bytes, { headers: { ...CORS, 'Content-Type': foto.tipo, 'Cache-Control': 'private, max-age=300' } });
}

/** Lo común de los pedidos a la IA: solo el dueño, y el cuerpo en JSON. */
async function pedidoDelDueno(request, env) {
  const uid = await uidDelToken(request.headers.get('X-Firebase-Token'), env);
  if (!uid || uid !== env.OWNER_UID) return { respuesta: json({ error: 'no autorizado' }, 401) };
  try { return { body: await request.json() }; } catch { return { respuesta: json({ error: 'json inválido' }, 400) }; }
}

/** Un error de la IA, con qué proveedor falló y por qué: 503 si no hay ninguna clave cargada. */
const errorDeIA = e => json({ error: e.message, intentos: e.intentos || [], sinIA: !!e.sinIA }, e.sinIA ? 503 : 502);

/**
 * La ficha de una tanda de productos: título, categoría, descripción y etiquetas SEO,
 * con la IA que esté cargada. No guarda nada: el sistema lo muestra para revisar.
 */
async function iaMejorar(request, env) {
  const { body, respuesta } = await pedidoDelDueno(request, env);
  if (respuesta) return respuesta;
  if (!Array.isArray(body?.productos) || !body.productos.length) return json({ error: 'faltan los productos' }, 400);
  try {
    const r = await mejorarProductos(env, { productos: body.productos, categorias: body.categorias });
    console.log('ia mejorar', r.proveedor, '->', r.productos.length, 'de', body.productos.length);
    return json({ ...r, nombre: PROVEEDORES_IA[r.proveedor]?.nombre || '' });
  } catch (e) {
    console.log('ia mejorar error', e.message);
    return errorDeIA(e);
  }
}

/** Un texto de la IA que esté cargada: `{ sistema, mensaje, json, maxTokens }` → `{ texto, proveedor }`. */
async function iaTexto(request, env) {
  const { body, respuesta } = await pedidoDelDueno(request, env);
  if (respuesta) return respuesta;
  const mensaje = String(body?.mensaje || '').slice(0, 60_000);
  if (!mensaje.trim()) return json({ error: 'falta el mensaje' }, 400);
  try {
    const r = await textoConIA(env, { sistema: String(body.sistema || '').slice(0, 20_000), mensaje, json: !!body.json, maxTokens: Math.min(Math.max(Number(body.maxTokens) || 2000, 100), 8000) });
    return json({ ...r, nombre: PROVEEDORES_IA[r.proveedor].nombre });
  } catch (e) {
    console.log('ia texto error', e.message);
    return errorDeIA(e);
  }
}

/** Baja y sube las fotos elegidas (hasta 6 URLs públicas) con el nombre del producto. */
async function traerElegidas(request, env) {
  const token = request.headers.get('X-Firebase-Token');
  const uid = await uidDelToken(token, env);
  if (!uid || uid !== env.OWNER_UID) return json({ error: 'no autorizado' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'json inválido' }, 400); }
  const base = String(body.base || '').trim();
  if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(base)) return json({ error: 'nombre inválido' }, 400);
  const urls = (Array.isArray(body.urls) ? body.urls : []).map(String).filter(urlPublicaSegura).slice(0, 6);
  if (!urls.length) return json({ error: 'no hay fotos para traer' }, 400);
  try {
    const r = await traerFotos(env, { base, desde: Number(body.desde) || 1, urls }, token);
    console.log('traer', base, '->', r.subidos.length, 'subidas,', r.fallidas.length, 'fallidas');
    return json(r);
  } catch (e) {
    console.log('traer error', base, e.message);
    return json({ error: e.message }, 502);
  }
}

/** El uid de un ID token de Firebase, validado contra Google. Null si no vale. */
async function uidDelToken(idToken, env) {
  if (!idToken) return null;
  try {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_KEY}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
    });
    if (!r.ok) return null;
    return (await r.json()).users?.[0]?.localId || null;
  } catch { return null; }
}

// ── Mercado Pago ─────────────────────────────────────────────

const MP = 'https://api.mercadopago.com';
const mpHeaders = env => ({ Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' });

/**
 * La "preferencia" es el link de pago de Checkout Pro: un pedido, un ítem, un monto en
 * pesos. `external_reference` lleva el id del pedido, y con eso el webhook sabe cuál
 * actualizar. Meta también las back_urls: a dónde vuelve el cliente al terminar.
 */
async function preferenciaMP(env, pedidoId, pedido, origin) {
  if (!env.MP_ACCESS_TOKEN) throw new Error('falta MP_ACCESS_TOKEN');
  if (env.RUNTIME_NODE && !env.TIENDA_WEBHOOK_URL) throw new Error('Configurá TIENDA_WEBHOOK_URL con la URL pública del webhook de Node.js.');
  const vuelta = `${env.CATALOGO_URL || TIENDA_PUBLICA}?pedido=${pedidoId}`;
  const titulo = tituloDelPedido(pedido);
  const r = await fetch(`${MP}/checkout/preferences`, {
    method: 'POST',
    headers: { ...mpHeaders(env), 'X-Idempotency-Key': pedidoId },
    body: JSON.stringify({
      items: [{ id: pedido.producto.id, title: titulo, quantity: 1, unit_price: pedido.montoARS, currency_id: 'ARS' }],
      payer: { name: pedido.cliente.nombre, email: pedido.cliente.email || undefined },
      external_reference: pedidoId,
      back_urls: { success: vuelta, pending: vuelta, failure: vuelta },
      auto_return: 'approved',
      notification_url: env.TIENDA_WEBHOOK_URL || `${origin}/mp/webhook`,
      statement_descriptor: 'MARPLACITY',
      metadata: { pedido: pedidoId },
      // Vence con la reserva del equipo (`reservaLiberada`): pasado el plazo ya no se paga.
      expires: true,
      expiration_date_to: new Date(Date.now() + 30 * 60000).toISOString(),
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.log('MP preferencia', r.status, JSON.stringify(d).slice(0, 300));
    throw new Error(`Mercado Pago rechazó el pedido (${r.status})`);
  }
  return d;
}

/**
 * ¿La notificación la mandó Mercado Pago? Firma HMAC-SHA256 sobre
 * "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" con la clave secreta de la app.
 * Exportado para el test.
 */
export async function firmaMPValida(secret, xSignature, xRequestId, dataId) {
  if (!secret) return false;
  const partes = Object.fromEntries(String(xSignature || '').split(',').map(s => s.trim().split('=')));
  const ts = partes.ts, v1 = partes.v1;
  if (!/^\d+$/.test(ts || '') || !/^[a-f0-9]{64}$/i.test(v1 || '') || !xRequestId) return false;
  const id = /^[a-zA-Z0-9]+$/.test(dataId || '') ? String(dataId).toLowerCase() : String(dataId || '');
  const manifest = `id:${id};request-id:${xRequestId || ''};ts:${ts};`;
  const firma = Uint8Array.from(v1.match(/../g), par => parseInt(par, 16));
  const claveVerificar = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', claveVerificar, firma, new TextEncoder().encode(manifest));
}

const ESTADO_MP = { approved: 'pagado', pending: 'pendiente', in_process: 'pendiente', authorized: 'pendiente',
                    rejected: 'rechazado', cancelled: 'rechazado', refunded: 'devuelto', charged_back: 'devuelto' };

/**
 * Mercado Pago avisa por acá cada vez que un pago cambia. Se contesta 200 enseguida y se
 * consulta el pago a la API de MP: lo que dice el aviso no se toma por bueno, lo que
 * vale es lo que devuelve MP al preguntarle por ese id.
 */
async function webhookMP(request, env, ctx, url) {
  let body = {};
  try { body = await request.json(); } catch { /* MP a veces manda solo query params */ }
  const tipo = body.type || url.searchParams.get('type') || url.searchParams.get('topic') || '';
  const dataId = body.data?.id || url.searchParams.get('data.id') || url.searchParams.get('id') || '';
  console.log('webhook MP', tipo, dataId);

  // Rechazar antes de consultar APIs o encolar trabajo. Nunca registrar firmas.
  if (!env.MP_WEBHOOK_SECRET) return json({ error: 'Webhook sin configurar.' }, 503);
  const firmaOk = await firmaMPValida(env.MP_WEBHOOK_SECRET, request.headers.get('x-signature'), request.headers.get('x-request-id'), dataId);
  if (!firmaOk) {
    console.log('webhook MP: firma inválida');
    return json({ error: 'firma inválida' }, 401);
  }
  if (tipo !== 'payment' || !/^\d+$/.test(String(dataId))) return json({ ok: true, ignorado: true });

  ctx.waitUntil(actualizarPago(env, dataId).catch(e => console.log('webhook MP falló:', e.message)));
  return json({ ok: true });
}

/** Busca en MP el último pago de un pedido (por external_reference) y lo aplica. */
async function buscarPagoMP(env, pedidoId) {
  const r = await fetch(`${MP}/v1/payments/search?external_reference=${encodeURIComponent(pedidoId)}&sort=date_created&criteria=desc&limit=1`, { headers: mpHeaders(env) });
  if (!r.ok) throw new Error(`MP no devolvió la búsqueda (${r.status})`);
  const pago = (await r.json()).results?.[0];
  if (pago?.id) await actualizarPago(env, pago.id);
}

async function actualizarPago(env, paymentId) {
  const r = await fetch(`${MP}/v1/payments/${encodeURIComponent(paymentId)}`, { headers: mpHeaders(env) });
  if (!r.ok) throw new Error(`MP no devolvió el pago ${paymentId} (${r.status})`);
  const pago = await r.json();
  const pedidoId = pago.external_reference || pago.metadata?.pedido;
  if (!/^[A-Za-z0-9-]{8,64}$/.test(pedidoId || '')) return;

  const idToken = await tokenDeLaTienda(env);
  if (!idToken) throw new Error('la tienda no se pudo loguear a Firebase');
  const pedido = await leerDoc(env, idToken, `pedidos/${pedidoId}`);
  if (!pedido) { console.log('pedido no existe', pedidoId); return; }
  if (!pagoCorresponde(pedido, pago, 'mp', env.OWNER_UID)) throw new Error('El pago no coincide con el pedido.');

  const estado = ESTADO_MP[pago.status] || 'pendiente';
  // Un pago aprobado no vuelve a "pendiente" por un aviso viejo que llegue después.
  if (['pagado', 'entregado', 'cancelado', 'devuelto'].includes(pedido.estado) && estado !== 'devuelto') return;
  // Nada nuevo que anotar (la página del pedido vuelve a preguntar cada vez que se abre).
  if (pedido.estado === estado && pedido.mp?.paymentId === String(pago.id) && pedido.mp?.status === pago.status) return;

  await escribirDoc(env, idToken, `pedidos/${pedidoId}`, {
    estado,
    actualizado: new Date().toISOString(),
    ...(estado === 'pagado' ? { pagadoEn: pago.date_approved || new Date().toISOString() } : {}),
    mp: {
      ...(pedido.mp || {}),
      paymentId: String(pago.id), status: pago.status, statusDetail: pago.status_detail || '',
      monto: pago.transaction_amount ?? null, medio: pago.payment_method_id || '',
    },
  });
  console.log('pedido', pedidoId, '->', estado, `(MP ${pago.status})`);
}

// ── Stripe ───────────────────────────────────────────────────

const STRIPE = 'https://api.stripe.com/v1';

/** Stripe habla form-urlencoded, con claves anidadas entre corchetes. */
const formStripe = obj => {
  const out = new URLSearchParams();
  const meter = (k, v) => {
    if (v === undefined || v === null) return;
    if (typeof v === 'object') Object.entries(v).forEach(([k2, v2]) => meter(`${k}[${k2}]`, v2));
    else out.append(k, String(v));
  };
  Object.entries(obj).forEach(([k, v]) => meter(k, v));
  return out;
};

/**
 * La sesión de Checkout: un pedido, un ítem, el monto en dólares con el recargo ya
 * sumado. `client_reference_id` lleva el id del pedido, y con eso el webhook sabe cuál
 * actualizar. Stripe cobra en centavos.
 */
async function sesionStripe(env, pedidoId, pedido) {
  if (!env.STRIPE_SECRET_KEY) throw new Error('falta STRIPE_SECRET_KEY');
  const vuelta = `${env.CATALOGO_URL || TIENDA_PUBLICA}?pedido=${pedidoId}`;
  const titulo = tituloDelPedido(pedido);
  const r = await fetch(`${STRIPE}/checkout/sessions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': pedidoId },
    body: formStripe({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: Math.round(pedido.montoUSD * 100), product_data: { name: titulo } } }],
      client_reference_id: pedidoId,
      metadata: { pedido: pedidoId },
      customer_email: pedido.cliente.email || undefined,
      success_url: `${vuelta}&status=approved`,
      cancel_url: `${vuelta}&status=cancelled`,
      // Vence con la reserva del equipo; Stripe no acepta menos de 30 minutos.
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.log('Stripe sesion', r.status, JSON.stringify(d).slice(0, 300));
    throw new Error(`Stripe rechazó el pedido (${r.status})`);
  }
  return d;
}

/**
 * ¿La notificación la mandó Stripe? Header "Stripe-Signature: t=<ts>,v1=<hmac>", firma
 * HMAC-SHA256 de "<ts>.<cuerpo crudo>" con el signing secret del endpoint.
 * Exportado para el test.
 */
export async function firmaStripeValida(secret, header, cuerpo, ahora = Date.now()) {
  if (!secret) return false;
  const partes = {};
  for (const s of String(header || '').split(',')) { const [k, v] = s.trim().split('='); if (k && v) (partes[k] ||= []).push(v); }
  const t = partes.t?.[0];
  if (!/^\d+$/.test(t || '') || !partes.v1?.length) return false;
  if (Math.abs(ahora / 1000 - Number(t)) > 300) return false;   // 5 minutos de tolerancia
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const hex of partes.v1) {
    if (!/^[a-f0-9]{64}$/i.test(hex)) continue;
    const firma = Uint8Array.from(hex.match(/../g), par => parseInt(par, 16));
    if (await crypto.subtle.verify('HMAC', key, firma, new TextEncoder().encode(`${t}.${cuerpo}`))) return true;
  }
  return false;
}

/**
 * Stripe avisa por acá. A diferencia de MP, acá la firma sí es confiable y se exige.
 * Igual el estado se toma de la sesión consultada a la API, no del cuerpo del aviso.
 */
async function webhookStripe(request, env, ctx) {
  const cuerpo = await request.text();
  if (!(await firmaStripeValida(env.STRIPE_WEBHOOK_SECRET, request.headers.get('stripe-signature'), cuerpo))) {
    console.log('webhook Stripe: firma inválida');
    return json({ error: 'firma inválida' }, 401);
  }
  let ev = {};
  try { ev = JSON.parse(cuerpo); } catch { return json({ error: 'json inválido' }, 400); }
  console.log('webhook Stripe', ev.type, ev.data?.object?.id);

  const obj = ev.data?.object || {};
  if (String(ev.type || '').startsWith('checkout.session.')) {
    ctx.waitUntil(actualizarSesionStripe(env, obj.id).catch(e => console.log('webhook Stripe falló:', e.message)));
  } else if (ev.type === 'charge.refunded' && obj.payment_intent) {
    ctx.waitUntil(marcarDevueltoStripe(env, obj.payment_intent).catch(e => console.log('webhook Stripe falló:', e.message)));
  }
  return json({ ok: true });
}

const ESTADO_STRIPE = { paid: 'pagado', unpaid: 'pendiente', no_payment_required: 'pagado' };

async function actualizarSesionStripe(env, sessionId) {
  const r = await fetch(`${STRIPE}/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
  if (!r.ok) throw new Error(`Stripe no devolvió la sesión ${sessionId} (${r.status})`);
  const ses = await r.json();
  const pedidoId = ses.client_reference_id || ses.metadata?.pedido;
  if (!/^[A-Za-z0-9-]{8,64}$/.test(pedidoId || '')) return;

  const idToken = await tokenDeLaTienda(env);
  if (!idToken) throw new Error('la tienda no se pudo loguear a Firebase');
  const pedido = await leerDoc(env, idToken, `pedidos/${pedidoId}`);
  if (!pedido) { console.log('pedido no existe', pedidoId); return; }
  if (!pagoCorresponde(pedido, ses, 'tarjeta', env.OWNER_UID)) throw new Error('La sesión de pago no coincide con el pedido.');

  // Una sesión que venció o se canceló sin pagar: el pedido vuelve a "rechazado" solo si nunca se pagó.
  let estado = ESTADO_STRIPE[ses.payment_status] || 'pendiente';
  if (ses.status === 'expired' && estado !== 'pagado') estado = 'rechazado';
  if (['pagado', 'entregado', 'cancelado', 'devuelto'].includes(pedido.estado)) return;

  await escribirDoc(env, idToken, `pedidos/${pedidoId}`, {
    estado,
    actualizado: new Date().toISOString(),
    ...(estado === 'pagado' ? { pagadoEn: new Date().toISOString() } : {}),
    stripe: {
      ...(pedido.stripe || {}),
      sessionId: ses.id, paymentIntent: ses.payment_intent || '', paymentStatus: ses.payment_status || '',
      monto: ses.amount_total != null ? ses.amount_total / 100 : null, moneda: ses.currency || 'usd',
    },
  });
  console.log('pedido', pedidoId, '->', estado, `(Stripe ${ses.payment_status})`);
}

/** Un reembolso: se busca el pedido por el payment_intent guardado en la sesión. */
async function marcarDevueltoStripe(env, paymentIntent) {
  const r = await fetch(`${STRIPE}/checkout/sessions?payment_intent=${encodeURIComponent(paymentIntent)}&limit=1`, { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
  if (!r.ok) throw new Error(`Stripe no devolvió la sesión del pago ${paymentIntent} (${r.status})`);
  const ses = (await r.json()).data?.[0];
  const pedidoId = ses?.client_reference_id || ses?.metadata?.pedido;
  if (!/^[A-Za-z0-9-]{8,64}$/.test(pedidoId || '')) return;
  const idToken = await tokenDeLaTienda(env);
  if (!idToken) throw new Error('la tienda no se pudo loguear a Firebase');
  const pedido = await leerDoc(env, idToken, `pedidos/${pedidoId}`);
  if (!pagoCorresponde(pedido, ses, 'tarjeta', env.OWNER_UID) || pedido.stripe?.paymentIntent !== paymentIntent) return;
  await escribirDoc(env, idToken, `pedidos/${pedidoId}`, { estado: 'devuelto', actualizado: new Date().toISOString() });
  console.log('pedido', pedidoId, '-> devuelto (Stripe)');
}

// ── Firebase ─────────────────────────────────────────────────

/** Los estados de un pago de Mercado Pago que todavía no cobraron nada. */
const PAGO_MP_SIN_COBRAR = ['rejected', 'cancelled', 'pending', 'in_process', 'authorized'];

/** Un pago auténtico también debe pertenecer a este pedido y cubrir su importe. */
export function pagoCorresponde(pedido, pago, metodo, ownerUid) {
  if (!pedido || !ownerUid || pedido.userId !== ownerUid || pedido.pago !== metodo) return false;
  const centavos = valor => Math.round(Number(valor) * 100);
  const esperado = centavos(metodo === 'mp' ? pedido.montoARS : pedido.montoUSD);
  const recibido = metodo === 'mp' ? centavos(pago.transaction_amount) : pago.amount_total;
  if (!Number.isSafeInteger(esperado) || esperado <= 0 || recibido !== esperado) return false;
  // El pedido queda atado a UN pago recién cuando ese pago movió plata. Si el que está
  // anotado fue un intento rechazado o sigue pendiente, el cliente puede haber reintentado
  // con otra tarjeta en el mismo checkout: ese pago es otro id, y sin esto el pedido
  // quedaba "rechazado" para siempre aunque estuviera cobrado.
  if (metodo === 'mp') {
    const anotado = pedido.mp?.paymentId;
    const mismoPago = !anotado || anotado === String(pago.id) || PAGO_MP_SIN_COBRAR.includes(pedido.mp.status);
    return pago.currency_id === 'ARS' && mismoPago;
  }
  return pago.currency === 'usd' && !!pedido.stripe?.sessionId && pedido.stripe.sessionId === pago.id;
}

let tokenCache = { idToken: null, vence: 0 };

async function tokenDeLaTienda(env) {
  const ahora = Date.now();
  if (tokenCache.idToken && ahora < tokenCache.vence) return tokenCache.idToken;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.FIREBASE_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env.TIENDA_EMAIL, password: env.TIENDA_PASSWORD, returnSecureToken: true }),
  });
  if (!r.ok) { console.log('login de la tienda FALLO', r.status, await r.text()); return null; }
  const d = await r.json();
  tokenCache = { idToken: d.idToken, vence: ahora + 50 * 60 * 1000 };   // duran 1 h
  return d.idToken;
}
