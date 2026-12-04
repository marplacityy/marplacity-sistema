import { test, expect } from '@playwright/test';

// La tienda pública, en un celular, con un catálogo de prueba: la página lee un solo
// documento de Firestore y acá se le contesta ese. Nada sale a la red ni se confirma
// ningún pedido.

const P = (id, nombre, categoria, precioUSD, extra = {}) => ({ id, tipo: 'pedido', condicion: 'nuevo', nombre, categoria, precioUSD, gb: '', color: '', estado: '', fotos: [], descripcion: '', ...extra });
const PRODUCTOS = [
  P('lista_i18-256-black', 'iPhone 18 Pro Max', 'iPhone nuevos', 1545, { gb: '256GB', color: 'Black' }),
  P('lista_i18-256-silver', 'iPhone 18 Pro Max', 'iPhone nuevos', 1540, { gb: '256GB', color: 'Silver' }),
  P('lista_i18-512-black', 'iPhone 18 Pro Max', 'iPhone nuevos', 1760, { gb: '512GB', color: 'Black' }),
  P('lista_i17', 'iPhone 17', 'iPhone nuevos', 1020, { gb: '256GB', color: 'Black' }),
  P('stock_u1', 'iPhone 13 Pro Max', 'iPhone usados', 500, { tipo: 'equipo', condicion: 'usado', gb: '128GB', color: 'Graphite', bateria: 100 }),
  // El mismo Pencil en el stock y en una lista, los dos en el local, con precios distintos.
  P('stock_pencil', 'Apple Pencil Pro', 'Accesorios iPad', 180, { tipo: 'equipo' }),
  P('lista_pencil', 'Apple Pencil Pro', 'Accesorios iPad', 160, { tipo: 'equipo' }),
  P('lista_ipad', 'iPad A16 11"', 'iPad nuevos', 550, { gb: '128GB', color: 'Blue' }),
  P('lista_mba', 'MacBook Air M5 13"', 'MacBook nuevas', 1380, { gb: '512GB', color: 'Midnight' }),
  P('lista_ps5', 'PS5 Slim Fisica Core', 'Consolas', 990, { gb: '1TB' }),
  P('lista_hp', 'HP 16-BC1052WM AMD Ryzen 5 8540U 8GB RAM 16" 2K Windows 11', 'Notebooks', 785, { gb: '512GB', color: 'Silver' }),
  P('lista_s26u', 'Samsung S26 Ultra', 'Celulares Samsung', 1090, { gb: '256GB', color: 'Sky Blue' }),
  P('lista_s26', 'Samsung S26', 'Celulares Samsung', 750, { gb: '128GB', color: 'Black' }),
  ...['Clip 5', 'Flip 7', 'Boombox 3', 'Boombox 4', 'Party Box 720', 'Party Box Ultimate'].map((modelo, i) => P('lista_jbl-' + i, 'JBL ' + modelo, 'Parlantes', 100 + i * 50)),
  P('lista_pods', 'Airpods Pro 3', 'AirPods', 295),
  P('lista_watch', 'Apple Watch Series 12', 'Apple Watch nuevos', 485, { gb: '42mm', color: 'Black Sport Band' }),
];
const CATALOGO = {
  userId: 'usuario-prueba', actualizado: new Date().toISOString(), productos: PRODUCTOS,
  local: { nombre: 'MarplaCity', direccion: 'Calle de prueba 123', horarios: 'Lunes a sábados', whatsapp: '5492230000000' },
  cobro: { tc: 1500, recargoTarjetaPct: 5, recargoMpPct: 8, mpMaxUSD: 200 },
  categorias: [...new Set(PRODUCTOS.map(p => p.categoria))],
};

/** Un valor como lo devuelve la API REST de Firestore: envuelto por tipo. */
const aFirestore = v => v == null ? { nullValue: null }
  : typeof v === 'string' ? { stringValue: v }
  : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(aFirestore) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, aFirestore(x)])) } };

let errores;
test.beforeEach(async ({ page }) => {
  errores = [];
  page.on('pageerror', error => errores.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname === 'firestore.googleapis.com') return route.fulfill({ json: aFirestore(CATALOGO).mapValue });
    return route.abort();
  });
  await page.goto('tienda');
  await expect(page.locator('.seccion .prod').first()).toBeVisible();
});
test.afterEach(() => { expect(errores).toEqual([]); });

const buscar = async (page, texto) => {
  await page.locator('#q').fill(texto);
  return page.locator('#salida .prod-nombre').allTextContents();
};

test('el buscador encuentra por palabras sueltas, sin importar el orden ni cómo lo llame la tienda', async ({ page }) => {
  // Las tres primeras volvían vacías cuando se buscaba la frase entera.
  expect(await buscar(page, 'samsung ultra')).toEqual(['Samsung S26 Ultra']);
  expect(await buscar(page, 'iphone 18 512')).toEqual(['iPhone 18 Pro Max']);
  expect(await buscar(page, 'notebook hp')).toEqual([expect.stringContaining('HP 16-BC1052WM')]);
  expect(await buscar(page, 'auriculares')).toEqual(['Airpods Pro 3']);
  expect(await buscar(page, 'reloj')).toEqual(['Apple Watch Series 12']);
  expect((await buscar(page, 'celular negro')).sort()).toEqual(['Samsung S26', 'iPhone 17', 'iPhone 18 Pro Max']);
  await expect(page.locator('#conteo')).toHaveText('3 productos para “celular negro”');

  // Sin resultados se ofrece preguntarlo por WhatsApp, con lo buscado ya escrito.
  expect(await buscar(page, 'heladera')).toEqual([]);
  await expect(page.locator('#salida .vacio')).toContainText('No se encontraron productos');
  const wa = await page.locator('#salida .vacio a').getAttribute('href');
  expect(decodeURIComponent(wa)).toBe('https://wa.me/5492230000000?text=Hola! Busco heladera, ¿lo tienen?');

  // Elegir una sección deja de buscar: se ve la sección, no lo que había escrito.
  await page.locator('#q').fill('jbl');
  await page.locator('#nav-rubros a', { hasText: 'iPhone nuevos' }).click();
  await expect(page.locator('#q')).toHaveValue('');
  await expect(page.locator('.listado-titulo')).toHaveText('iPhone nuevos');
  await expect(page.locator('#salida .prod')).toHaveCount(2);
});

test('la misma variante en el stock y en una lista muestra un solo precio', async ({ page }) => {
  await page.goto('tienda#r=ipad');
  const pencil = page.locator('.grilla .prod', { hasText: 'Apple Pencil Pro' });
  await expect(pencil).toHaveCount(1);
  await expect(pencil.locator('.precio')).toHaveText('u$s 160');
  await pencil.click();
  await expect(page.locator('.producto-precio')).toHaveText('u$s 160');
  // El link del que no se muestra abre el que quedó.
  await page.goto('tienda#p=stock_pencil');
  await expect(page.locator('.producto-precio')).toHaveText('u$s 160');

  // Una tarjeta "desde" abre la variante de ese precio.
  await page.goto('tienda#r=iphone-nuevos');
  const iphone = page.locator('.grilla .prod', { hasText: 'iPhone 18 Pro Max' });
  await expect(iphone.locator('.precio')).toHaveText('desdeu$s 1.540');
  await iphone.click();
  await expect(page.locator('.producto-precio')).toHaveText('u$s 1.540');
  await expect(page.locator('.variantes .opc.on')).toHaveText(['256GB', 'Silver']);
});

test('al volver de un producto la tienda queda donde se la dejó', async ({ page }) => {
  const seccion = page.locator('.seccion', { has: page.locator('.seccion-titulo', { hasText: 'Parlantes y auriculares' }) });
  // Se desliza la página hasta la sección y la fila hasta una tarjeta del fondo.
  const tarjeta = seccion.locator('.prod', { hasText: 'JBL Boombox 3' });
  await tarjeta.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);   // la fila se acomoda sola contra el borde de una tarjeta
  const lugar = () => page.evaluate(() => ({ alto: Math.round(scrollY), fila: Math.round([...document.querySelectorAll('.seccion')].find(s => s.textContent.includes('Parlantes y auriculares')).querySelector('.fila').scrollLeft) }));
  const antes = await lugar();
  expect(antes.alto).toBeGreaterThan(300);
  expect(antes.fila).toBeGreaterThan(50);
  // "El mismo lugar" es la misma fila deslizada igual y la página a la misma altura, con
  // unos píxeles de margen: cuando termina de cargar una letra o una foto más arriba, el
  // navegador corrige la altura para que lo que se mira no se mueva (en CI fueron 3 px, y
  // comparar al píxel frenó dos publicaciones). Volver arriba de todo son más de mil.
  const dondeEstaba = async desde => {
    await expect.poll(async () => (await lugar()).fila).toBe(desde.fila);
    await expect.poll(async () => Math.abs((await lugar()).alto - desde.alto)).toBeLessThanOrEqual(12);
  };

  // Con "atrás" del celular.
  await tarjeta.click();
  await expect(page.locator('.producto-nombre')).toHaveText('JBL Boombox 3');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect(page.locator('.seccion').first()).toBeVisible();
  await dondeEstaba(antes);

  // Con el link "Volver a la tienda": es lo mismo que atrás, no una entrada más del historial.
  await tarjeta.click();
  await expect(page.locator('#ficha')).toBeVisible();
  const largo = await page.evaluate(() => history.length);
  await page.locator('.volver').click();
  await expect(page.locator('.seccion').first()).toBeVisible();
  await dondeEstaba(antes);
  expect(await page.evaluate(() => history.length)).toBe(largo);

  // Lo buscado también vuelve.
  await page.locator('#q').fill('jbl party');
  await page.locator('#salida .prod').first().click();
  await expect(page.locator('#ficha')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#q')).toHaveValue('jbl party');
  await expect(page.locator('#salida .prod')).toHaveCount(2);

  // Una sección que se abre por primera vez arranca arriba.
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.locator('#pie a', { hasText: 'Celulares Samsung' }).click();
  await expect(page.locator('.listado-titulo')).toHaveText('Celulares Samsung');
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('en el producto, el precio y "Agregar al carrito" están a la vista, y cambiar de variante no suma pasos', async ({ page }) => {
  await page.goto('tienda#r=iphone-nuevos');
  await page.locator('.grilla .prod', { hasText: 'iPhone 18 Pro Max' }).click();
  await expect(page.locator('#ficha')).toBeVisible();

  // Los botones de la página quedan debajo de la foto: la barra del pie los reemplaza.
  const barra = page.locator('#barra-compra');
  await expect(page.locator('.producto-acciones .btn-primario')).not.toBeInViewport();
  await expect(barra).toBeVisible();
  await expect(barra).toContainText('u$s 1.540');
  await expect(barra).toContainText('256GB · Silver');
  await barra.locator('button').click();
  await expect(page.locator('.carrito-globo')).toHaveText('1');
  // El aviso y el WhatsApp flotante no quedan tapados por la barra.
  const tope = (await barra.boundingBox()).y;
  for (const id of ['#aviso-flotante', '#wa-flotante']) { const caja = await page.locator(id).boundingBox(); expect(caja.y + caja.height).toBeLessThanOrEqual(tope); }

  // Elegir otra capacidad: mismo lugar de la página, misma entrada del historial.
  await page.locator('.variantes').scrollIntoViewIfNeeded();
  const antes = await page.evaluate(() => ({ alto: Math.round(scrollY), largo: history.length }));
  await page.locator('.variantes .opc', { hasText: '512GB' }).click();
  await expect(page.locator('.producto-precio')).toHaveText('u$s 1.760');
  expect(await page.evaluate(() => ({ alto: Math.round(scrollY), largo: history.length }))).toEqual(antes);
  expect(await page.evaluate(() => location.hash)).toBe('#p=lista_i18-512-black');

  // Con los botones de la página a la vista, la barra se va: nunca dos iguales en pantalla.
  await page.locator('.producto-acciones').scrollIntoViewIfNeeded();
  await expect(page.locator('.producto-acciones .btn-primario')).toBeInViewport();
  await expect(barra).toBeHidden();

  // "Atrás" vuelve al listado, no a la variante anterior.
  await page.goBack();
  await expect(page.locator('.listado-titulo')).toHaveText('iPhone nuevos');
});

test('la tienda se lee y se toca en un celular', async ({ page }) => {
  const medidas = await page.evaluate(() => {
    const alto = sel => Math.round(document.querySelector(sel).getBoundingClientRect().height);
    return {
      desborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sello: parseFloat(getComputedStyle(document.querySelector('.fila .sello')).fontSize),
      verTodos: alto('.vertodos'), filtros: alto('.filtros-boton'),
      whatsapp: document.querySelector('#wa-flotante use').getAttribute('href'),
      logo: !!document.querySelector('symbol#i-wa path'),
    };
  });
  expect(medidas.desborde).toBeLessThanOrEqual(1);
  expect(medidas.sello).toBeGreaterThanOrEqual(10);
  expect(medidas.verTodos).toBeGreaterThanOrEqual(38);
  expect(medidas.filtros).toBeGreaterThanOrEqual(40);
  expect(medidas).toMatchObject({ whatsapp: '#i-wa', logo: true });
  await expect(page.locator('#wa-flotante')).toHaveAttribute('href', 'https://wa.me/5492230000000');

  // #contacto es la portada parada en los datos del local (antes quedaba "Cargando…").
  await page.goto('tienda#contacto');
  await expect(page.locator('.seccion .prod').first()).toBeAttached();
  await expect(page.locator('#pie')).toBeInViewport();
});
