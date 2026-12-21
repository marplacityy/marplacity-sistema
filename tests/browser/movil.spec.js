import { test, expect } from '@playwright/test';
import { preparar, entrar, ir, cargarComprobantes } from './ayudas.js';

test('inicio y ventas se pueden usar desde una pantalla de celular', async ({ page }) => {
  const errores = await preparar(page);
  await entrar(page);
  await expect(page.locator('#home-saludo')).toBeVisible();
  await page.screenshot({ path: '.runtime/home-celular.png', fullPage: true });
  await ir(page, 'ingresos');
  await expect(page.locator('#page-ingresos h1')).toBeVisible();
  const medidas = await page.evaluate(() => ({ ancho: window.innerWidth, contenido: document.documentElement.scrollWidth }));
  expect(medidas.contenido).toBeLessThanOrEqual(medidas.ancho + 2);
  expect(errores).toEqual([]);
});

test('la lista de modelos de Stock se puede tocar y deslizar en el celular', async ({ page }) => {
  const errores = await preparar(page);
  await entrar(page);
  await ir(page, 'stock');
  await page.locator('#st-nombre').tap();
  const lista = page.locator('#st-nombre-sugerencias');
  await expect(lista).toBeVisible();
  // pegada al campo y entera por encima de la barra de abajo
  await expect.poll(() => page.evaluate(() => {
    const caja = s => document.querySelector(s).getBoundingClientRect();
    const lista = caja('#st-nombre-sugerencias');
    return lista.top - caja('#st-nombre').bottom < 8 && lista.bottom <= caja('.mobile-bar').top && lista.height > 200;
  })).toBe(true);
  await page.screenshot({ path: '.runtime/stock-celular.png' });
  expect(await lista.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  expect(await lista.locator('[role=option]').first().evaluate(el => el.offsetHeight)).toBeGreaterThanOrEqual(38);
  await page.locator('#st-nombre').pressSequentially('18');
  await lista.locator('[role=option]', { hasText: 'iPhone 18 Pro Max' }).tap();
  await expect(page.locator('#st-nombre')).toHaveValue('iPhone 18 Pro Max');
  await expect(lista).toBeHidden();
  expect(errores).toEqual([]);
});

test('Reportes se lee en el celular sin deslizar de costado', async ({ page }) => {
  const errores = await preparar(page);
  await entrar(page);
  await page.evaluate(async () => {
    const d = window.__datosPrueba;
    const dia = n => { const f = new Date(d.fecha + 'T12:00:00Z'); f.setUTCDate(f.getUTCDate() - n); return f.toISOString().slice(0, 10); };
    await d.cargar('ingresos/v1', { fecha: d.fecha, numVenta: 1041, nombre: 'iPhone 14 Pro Max 256GB Morado Oscuro + Funda MagSafe', clienteNombre: 'María Fernanda Rodríguez', totalUSD: 890, totalARS: 1246000, tc: 1400, gananciaUSD: 120 });
    await d.cargar('ingresos/v2', { fecha: d.fecha, numVenta: 1042, nombre: 'AirPods Pro 3', clienteNombre: 'Beto', totalUSD: 260, totalARS: 364000, tc: 1400, gananciaUSD: 45 });
    await d.cargar('ingresos/v3', { fecha: d.fecha, numVenta: 1043, nombre: 'Cargador 20W', totalUSD: 25, totalARS: 35000, tc: 1400, gananciaUSD: -3 });
    await d.cargar('ingresos/v4', { fecha: dia(35), numVenta: 1001, nombre: 'iPhone 13 128GB', clienteNombre: 'Caro', totalUSD: 480, totalARS: 672000, tc: 1400, gananciaUSD: 60 });
    await d.cargar('gastos/g2', { fecha: d.fecha, tipo: 'negocio', concepto: 'Honorarios del contador', categoria: 'Honorarios profesionales', monto: 140000, usd: 100, moneda: 'ARS' });
    await d.cargar('gastos/g3', { fecha: d.fecha, tipo: 'personal', concepto: 'Supermercado', categoria: 'Extraordinarios', monto: 70000, usd: 50, moneda: 'ARS' });
    await d.cargar('gastos/g4', { fecha: dia(35), tipo: 'negocio', concepto: 'Alquiler del local', categoria: 'Servicios', monto: 420000, usd: 300, moneda: 'ARS' });
    await d.cargar('reparaciones/r9', { num: 9, fecha: d.fecha, fechaRetiro: d.fecha, cliente: 'Juan Pérez', equipo: 'iPhone 12 Pro', trabajo: 'Cambio de batería', precio: 60, moneda: 'USD', tc: 1400, estado: 'retirado', repuestos: [], historial: [] });
  });
  await ir(page, 'reportes');
  const fila = page.locator('#reporte-content tbody tr').filter({ hasText: 'iPhone 14 Pro Max' });
  // lo que antes quedaba escondido o corrido a la derecha: el producto y los tres montos
  for (const celda of ['.op-desc', '.op-venta', '.op-costo', '.op-gan']) await expect(fila.locator(celda)).toBeVisible();
  await expect(fila.locator('.op-meta')).toHaveText(/^#V-1041 · \d\d\/\d\d\/\d\d · María Fernanda Rodríguez$/);
  await expect(fila.locator('.op-venta')).toHaveText('u$s 890');
  await expect(page.locator('#reporte-content tfoot .op-gan')).toHaveText('u$s 222');
  const medidas = () => page.evaluate(() => {
    const cajas = s => [...document.querySelectorAll(s)].map(el => el.getBoundingClientRect());
    return {
      ancho: window.innerWidth,
      contenido: document.documentElement.scrollWidth,
      // nada de una operación se sale de la pantalla ni obliga a deslizar la tarjeta
      derecha: Math.max(...cajas('#reporte-content .rep-ops td').filter(c => c.width).map(c => c.right)),
      desliza: [...document.querySelectorAll('#reporte-content div')].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => `${el.className || el.getAttribute('style')} ${el.scrollWidth}>${el.clientWidth}`),
      renglonesDePeriodos: new Set(cajas('#page-reportes .ptab').map(c => Math.round(c.top))).size,
      totalArriba: cajas('#reporte-content tfoot')[0].top < cajas('#reporte-content tbody')[0].top,
    };
  });
  await page.locator('#page-reportes').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  let m = await medidas();
  expect(m.contenido).toBeLessThanOrEqual(m.ancho + 2);
  expect(m.derecha).toBeLessThanOrEqual(m.ancho);
  expect(m.desliza).toEqual([]);
  expect(m.renglonesDePeriodos).toBe(1);
  expect(m.totalArriba).toBe(true);
  await page.screenshot({ path: '.runtime/reportes-celular.png', fullPage: true });

  // el último período está fuera de la fila: se llega deslizando y al tocarlo queda a la vista
  await page.locator('#page-reportes .ptab', { hasText: 'Este año' }).tap();
  await expect(page.locator('#reporte-content')).toContainText('Ingresos vs Gastos por mes');
  await expect(page.locator('#reporte-content tbody tr')).toHaveCount(5);
  await expect(page.locator('#page-reportes .ptab.active')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: '.runtime/reportes-celular-anio.png', fullPage: true });

  // el lápiz de la tarjeta se puede tocar y abre la venta para corregirla
  expect(await fila.locator('.ei-btn').evaluate(el => Math.min(el.offsetWidth, el.offsetHeight))).toBeGreaterThanOrEqual(40);
  await fila.locator('.ei-btn').tap();
  await expect(page.locator('#im-nombre')).toHaveValue(/iPhone 14 Pro Max/);
  await page.evaluate(() => window.closeIncModal?.());

  // buscando, las tarjetas son las mismas
  await page.locator('#rep-buscar').fill('pro');
  await expect(page.locator('#reporte-content tbody tr')).toHaveCount(3);
  m = await medidas();
  expect(m.contenido).toBeLessThanOrEqual(m.ancho + 2);
  expect(m.derecha).toBeLessThanOrEqual(m.ancho);
  await page.screenshot({ path: '.runtime/reportes-celular-buscar.png', fullPage: true });
  expect(errores).toEqual([]);
});

test('en el celular la lista de modelos entra en la ventana de editar y en Consignación', async ({ page }) => {
  const errores = await preparar(page);
  await entrar(page);
  await ir(page, 'stock');
  await page.evaluate(() => window.editarStock('equipo-1'));
  const ventana = page.locator('#stock-edit-modal .modal'), lista = page.locator('#sm-nombre-sugerencias');
  await ventana.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  await page.locator('#sm-nombre').tap();
  await page.locator('#sm-nombre').fill('');
  await expect(lista.locator('[role=option]').first()).toHaveText('iPhone 11');
  // entera a la vista: adentro de la ventana y de la pantalla, y se desliza
  await expect.poll(() => page.evaluate(() => {
    const caja = s => document.querySelector(s).getBoundingClientRect();
    const l = caja('#sm-nombre-sugerencias'), v = caja('#stock-edit-modal .modal');
    return l.height > 200 && l.width >= 240 && l.top >= v.top && l.bottom <= v.bottom && l.bottom <= innerHeight && l.right <= v.right;
  })).toBe(true);
  expect(await lista.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await page.screenshot({ path: '.runtime/editar-celular.png' });
  await page.locator('#sm-nombre').pressSequentially('17 pro');
  await lista.locator('[role=option]', { hasText: 'iPhone 17 Pro Max' }).tap();
  await expect(page.locator('#sm-nombre')).toHaveValue('iPhone 17 Pro Max');
  await expect(lista).toBeHidden();
  await page.evaluate(() => window.closeStockModal());

  await ir(page, 'consig');
  await page.locator('#cp-producto').tap();
  const listaC = page.locator('#cp-producto-sugerencias');
  await expect(listaC).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const caja = s => document.querySelector(s).getBoundingClientRect();
    const l = caja('#cp-producto-sugerencias');
    // pegada al campo, por encima de la barra y sin achicarse cuando hay lugar
    return l.top - caja('#cp-producto').bottom < 8 && l.bottom <= caja('.mobile-bar').top && l.height > 200;
  })).toBe(true);
  await page.screenshot({ path: '.runtime/consig-celular.png' });
  await page.locator('#cp-producto').pressSequentially('air m5');
  await listaC.locator('[role=option]').first().tap();
  await expect(page.locator('#cp-producto')).toHaveValue(/^MacBook Air M5/);
  expect(errores).toEqual([]);
});

test('el historial del facturador entra en el celular', async ({ page }) => {
  const errores = await preparar(page);
  await entrar(page);
  await cargarComprobantes(page);
  await ir(page, 'facturador');
  await page.locator('#fac-tab-historial').tap();
  await expect(page.locator('#fah-lista tbody tr')).toHaveCount(4);
  await page.screenshot({ path: '.runtime/historial-arca-celular.png', fullPage: true });
  const medidas = await page.evaluate(() => ({ ancho: window.innerWidth, contenido: document.documentElement.scrollWidth }));
  expect(medidas.contenido).toBeLessThanOrEqual(medidas.ancho + 2);
  expect(errores).toEqual([]);
});
