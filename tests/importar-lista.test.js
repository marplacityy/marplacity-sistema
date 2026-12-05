import test from 'node:test';
import assert from 'node:assert/strict';
import { itemsDeListaEcommodo, parseProductsDeterministic } from '../src/shared/lista-ecommodo.js';
import { resultadosDeDuckDuckGo, resultadosDeBing, fotoDeTienda, primerAsin, fotosDePaginaAmazon } from '../server/services/tienda/fotos-ecommodo.js';
import { elegirImagenes, nombreParaAmazon, consultaDeFoto, consultasDeFoto, colorDeFoto, candidatasDeResultados, candidatosDeFotos, fichaDeNotebook, textoDePagina, esPaginaDeListado, productoDePagina } from '../server/services/tienda/fotos.js';

test('el lector de Ecommodo lee una lista de WhatsApp sin IA', () => {
  const items = itemsDeListaEcommodo(`🍎 IPHONE SELLADOS 🍎
iPhone 16 128gb negro - u$s 850
*USADOS*
- iPhone 13 128gb 87% azul $ 380
AirPods Pro 2 usd 210
Samsung S24 Ultra 256 gb 1.050 USD
Consultar por otros modelos`);
  assert.deepEqual(items, [
    { producto: 'iPhone 16', gb: '128GB', color: 'Negro', precioPublico: 850, condicion: null },
    { producto: 'iPhone 13', gb: '128GB', color: 'Azul', precioPublico: 380, condicion: 'usado' },
    { producto: 'AirPods Pro 2', gb: null, color: null, precioPublico: 210, condicion: null },
    { producto: 'Samsung S24 Ultra', gb: '256GB', color: null, precioPublico: 1050, condicion: null },
  ]);
});

test('en una tabla, lo que sigue a la capacidad es el color', () => {
  assert.deepEqual(itemsDeListaEcommodo('IPHONE 17 PRO MAX\t256GB \tCOSMIC ORANGE\t100%\t1,400USD'),
    [{ producto: 'iPhone 17 Pro Max', gb: '256GB', color: 'Cosmic Orange', precioPublico: 1400, condicion: null }]);
});

test('lo que no es un producto con precio no entra, y nada rompe con basura', () => {
  assert.deepEqual(itemsDeListaEcommodo('Hola! Envíos a todo el país\niPhone 15 128GB'), []);
  assert.deepEqual(itemsDeListaEcommodo(''), []);
  assert.deepEqual(parseProductsDeterministic(undefined), []);
});

test('una foto sirve si está en Amazon, MercadoLibre o BestBuy, y se pide su versión más grande', () => {
  // Amazon: solo fotos de producto, sin el sufijo de tamaño ni el prefijo de medición.
  assert.deepEqual(fotoDeTienda('https://m.media-amazon.com/images/I/61I+Ttkp5LL._AC_SX679_.jpg'), { tienda: 'Amazon', url: 'https://m.media-amazon.com/images/I/61I+Ttkp5LL.jpg' });
  assert.deepEqual(fotoDeTienda('https://m.media-amazon.com/images/W/BW_MEDIAX_AVIF_MEASUREMENT_1306696-T4/images/I/31zQqJkmfWL.jpg'), { tienda: 'Amazon', url: 'https://m.media-amazon.com/images/I/31zQqJkmfWL.jpg' });
  assert.deepEqual(fotoDeTienda('https://m.media-amazon.com/images/I/61BcZF6lUpL._AC_AIweblab1392912,T2_SF1358,1358_PQ60_.jpg?aicid=x'), { tienda: 'Amazon', url: 'https://m.media-amazon.com/images/I/61BcZF6lUpL.jpg' });
  assert.equal(fotoDeTienda('https://m.media-amazon.com/images/G/32/apple/iPhone/B0FQHPRVG5.MAIN._CB800730539_.jpg'), null, 'un banner no es una foto de producto');
  // MercadoLibre: la de 500 px pasa a la de 1200, con o sin el título de la publicación detrás.
  assert.deepEqual(fotoDeTienda('https://http2.mlstatic.com/D_NQ_NP_661227-MLA95351616131_102025-O.webp'), { tienda: 'MercadoLibre', url: 'https://http2.mlstatic.com/D_NQ_NP_2X_661227-MLA95351616131_102025-F.webp' });
  assert.deepEqual(fotoDeTienda('https://http2.mlstatic.com/D_NQ_NP_752926-MLC118981636925_102026-O-samsung-galaxy-s26-ultra.webp'), { tienda: 'MercadoLibre', url: 'https://http2.mlstatic.com/D_NQ_NP_2X_752926-MLC118981636925_102026-F.webp' });
  assert.equal(fotoDeTienda('https://http2.mlstatic.com/frontend-assets/ml-web-navigation/logo.svg'), null);
  // BestBuy: la misma foto, hasta 2000 px.
  assert.deepEqual(fotoDeTienda('https://pisces.bbystatic.com/image2/BestBuy_US/images/products/b9c111e7-aaef-46de-96bd-718a2cff011c.jpg;maxHeight=1920;maxWidth=900?format=webp'),
    { tienda: 'BestBuy', url: 'https://pisces.bbystatic.com/image2/BestBuy_US/images/products/b9c111e7-aaef-46de-96bd-718a2cff011c.jpg;maxHeight=2000;maxWidth=2000' });
  // Cualquier otro sitio, y lo que no es https limpio, no.
  for (const mala of ['https://tienda-x.com/images/I/a.jpg', 'http://m.media-amazon.com/images/I/a.jpg', 'https://m.media-amazon.com:8443/images/I/a.jpg', 'https://x@http2.mlstatic.com/D_NQ_NP_661227-MLA95351616131_102025-O.webp', 'https://pisces.bbystatic.com.evil.invalid/image2/BestBuy_US/images/products/a.jpg', '', null]) {
    assert.equal(fotoDeTienda(mala), null, String(mala));
  }
});

test('de Bing y de DuckDuckGo solo sirven las fotos de las tres tiendas, cada una una vez', () => {
  const m = d => ` m="${JSON.stringify(d).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  const html = `<ul><li><a class="iusc" href="/images/search?view=detailV2"${m({ murl: 'https://m.media-amazon.com/images/I/71aaa._AC_SY300_.jpg', t: 'Apple iPhone 17 (256 GB) - Black : Amazon.sg', purl: 'https://www.amazon.sg/dp/B0X' })} h="ID=images">
    <a class="iusc"${m({ murl: 'https://http2.mlstatic.com/D_NQ_NP_661227-MLA95351616131_102025-O.webp', t: 'Apple iPhone 17 256 GB Negro | MercadoLibre' })}>
    <a class="iusc"${m({ murl: 'https://pisces.bbystatic.com/image2/BestBuy_US/images/products/abc-123.jpg;maxHeight=640;maxWidth=550', t: 'Apple iPhone 17 256GB "Black" & more - Best Buy' })}>
    <a class="iusc"${m({ murl: 'https://www.blog-x.com/fotos/iphone-17.jpg', t: 'iPhone 17 review' })}>
    <a class="iusc"${m({ murl: 'https://m.media-amazon.com/images/I/71aaa._AC_SL1500_.jpg', t: 'la misma, en otro tamaño' })}>
    <a class="iusc" m="{roto"></li></ul>`;
  assert.deepEqual(resultadosDeBing(html), [
    // Con la página donde está publicada, cuando el buscador la dice.
    { title: 'Apple iPhone 17 (256 GB) - Black : Amazon.sg', thumbnail: 'https://m.media-amazon.com/images/I/71aaa.jpg', tienda: 'Amazon', pagina: 'https://www.amazon.sg/dp/B0X' },
    { title: 'Apple iPhone 17 256 GB Negro | MercadoLibre', thumbnail: 'https://http2.mlstatic.com/D_NQ_NP_2X_661227-MLA95351616131_102025-F.webp', tienda: 'MercadoLibre' },
    { title: 'Apple iPhone 17 256GB "Black" & more - Best Buy', thumbnail: 'https://pisces.bbystatic.com/image2/BestBuy_US/images/products/abc-123.jpg;maxHeight=2000;maxWidth=2000', tienda: 'BestBuy' },
  ]);
  assert.deepEqual(resultadosDeBing('<html>verificá que no sos un robot</html>'), []);
  assert.deepEqual(resultadosDeBing(null), []);

  const r = resultadosDeDuckDuckGo({ results: [
    { image: 'https://m.media-amazon.com/images/I/a.jpg', title: 'Apple iPhone 16 Black', width: 1500, height: 1500, url: 'https://www.amazon.com/Apple-iPhone-16/dp/B0Y' },
    { image: 'https://tienda-x.com/b.jpg', title: 'iPhone 16', width: 1500, height: 1500 },
    { image: 'https://m.media-amazon.com/images/I/c.jpg', title: 'chica', width: 120, height: 120 },
    { image: 'https://m.media-amazon.com/images/I/a.jpg', title: 'repetida', width: 1500, height: 1500 },
  ] });
  assert.deepEqual(r, [{ title: 'Apple iPhone 16 Black', thumbnail: 'https://m.media-amazon.com/images/I/a.jpg', tienda: 'Amazon', pagina: 'https://www.amazon.com/Apple-iPhone-16/dp/B0Y' }]);
  // Una dirección que no es de una página web no viaja.
  assert.equal('pagina' in resultadosDeDuckDuckGo({ results: [{ image: 'https://m.media-amazon.com/images/I/a.jpg', title: 'x', width: 900, height: 900, url: 'javascript:alert(1)' }] })[0], false);
  assert.deepEqual(resultadosDeDuckDuckGo(null), []);
});

test('la búsqueda sale del título que armó la IA, sin la capacidad ni lo que ensucia una lista', () => {
  // Con título: es como lo titula una tienda. La aclaración entre paréntesis y la capacidad no van.
  assert.equal(consultaDeFoto({ nombre: 'iPhone 17 (SIM + eSIM)', titulo: 'Apple iPhone 17 256GB Black (SIM física + eSIM)', gb: '256GB', color: 'Black' }), 'Apple iPhone 17 Black');
  // Sin título: el nombre de la lista, limpio, más el color.
  assert.equal(consultaDeFoto({ nombre: 'Samsung S26 Ultra 12+', gb: '256GB', color: 'Sky Blue' }), 'Samsung S26 Ultra Sky Blue');
  assert.equal(consultaDeFoto({ nombre: 'iPhone 18 Pro Max con SIM', gb: '256GB', color: 'Glacier' }), 'iPhone 18 Pro Max Glacier');
  assert.equal(consultaDeFoto({ nombre: 'Watch S12 46mm Black SB M/L - MJEL4LS' }), 'Apple Watch Series 12 46mm Black Sport Band');
  assert.equal(consultaDeFoto({ nombre: "MacBook Neo 13'' RAM 256gb", gb: '8GB', color: 'Citrus' }), "MacBook Neo 13'' Citrus");
  assert.equal(consultaDeFoto({ nombre: 'MacBook Neo 13" 8/512GB', color: 'Indigo' }), 'MacBook Neo 13" Indigo');
  assert.equal(consultaDeFoto({ nombre: "Accesorio Magic Keyboard Folio 11'' White (For A16)" }), "Magic Keyboard Folio 11'' White");
  assert.equal(consultaDeFoto({ nombre: 'iPhone 16 Black // SIM + eSIM', gb: '128gb' }), 'iPhone 16 Black');
  assert.equal(consultaDeFoto({}), '');
});

test('un reloj se busca con su caja y su malla, sin repetirlas, y solo se confirma la foto de esa malla', async () => {
  // La IA titula con la malla entre paréntesis (que la búsqueda saca) y el color ya trae la
  // caja: antes salía "…Black Titanium Black Titanium Burgundy", sin "Alpine Loop".
  assert.equal(consultaDeFoto({ nombre: 'Apple Watch Ultra 4 49mm', titulo: 'Apple Watch Ultra 4 49mm Black Titanium (Burgundy Alpine Loop)', color: 'Black Titanium Burgundy Alpine Loop' }),
    'Apple Watch Ultra 4 49mm Black Titanium Burgundy Alpine Loop');
  assert.equal(consultaDeFoto({ nombre: 'Apple Watch Ultra 4 49mm', titulo: 'Apple Watch Ultra 4 49mm Black Titanium (Black Ocean Band)', color: 'Black Titanium Black Ocean Band' }),
    'Apple Watch Ultra 4 49mm Black Titanium Black Ocean Band');
  // Lo que el título ya dice entero no se suma, y un color común se suma como siempre.
  assert.equal(consultaDeFoto({ nombre: 'Watch S12 46mm Dark Bronze - Olive SB M/L', titulo: 'Apple Watch Series 12 46mm Dark Bronze Sport Band Olive (M/L)', color: 'Dark Bronze - Olive Sport Band' }),
    'Apple Watch Series 12 46mm Dark Bronze Sport Band Olive');
  assert.equal(consultaDeFoto({ nombre: 'iPhone 17 Pro', titulo: 'Apple iPhone 17 Pro 256GB', color: 'Blue Titanium' }), 'Apple iPhone 17 Pro Blue Titanium');
  // "Aluminium" y "SportBand", como los escriben algunas listas, van como los titula una tienda.
  assert.equal(nombreParaAmazon('Light Gold Aluminium Sand SportBand S/M'), 'Light Gold Aluminum Sand Sport Band');

  // De una lista el reloj llega con todo en el nombre y el campo del color vacío: el color
  // es la caja y la malla. Con el campo cargado vale el campo; lo que no es un reloj no cambia.
  const ultra = { nombre: 'Watch Ultra 4 49mm Black - Translucent Black Ocean Band - MJAY4', titulo: 'Apple Watch Ultra 4 49mm Black (Translucent Black Ocean Band)', color: '' };
  assert.equal(colorDeFoto(ultra), 'Black - Translucent Black Ocean Band');
  assert.equal(colorDeFoto({ nombre: 'Watch S12 46mm Black SB M/L - MJEL4LS' }), 'Black Sport Band');
  assert.equal(colorDeFoto({ nombre: 'Apple Watch Ultra 4 49mm', color: 'Black Titanium Black Ocean Band' }), 'Black Titanium Black Ocean Band');
  assert.equal(colorDeFoto({ nombre: 'Apple Watch SE 3 Gen 40mm + Cell' }), '');
  assert.equal(colorDeFoto({ nombre: 'JBL Flip 7' }), '');
  assert.equal(colorDeFoto({}), '');
  assert.equal(consultaDeFoto({ ...ultra, color: colorDeFoto(ultra) }), 'Apple Watch Ultra 4 49mm Black Translucent Black Ocean Band');

  // Las tiendas contestan con ese reloj en varias mallas y con una funda para él: se confirma
  // solo la malla pedida, y la funda no es el reloj.
  const foto = n => `https://pisces.bbystatic.com/image2/BestBuy_US/images/products/${n}.jpg;maxHeight=640;maxWidth=550`;
  const deBestBuy = [
    { title: 'Apple Watch Ultra 4 (GPS + Cellular) 49mm Titanium Case with ...', thumbnail: foto('negra'), pagina: 'https://www.bestbuy.com/product/apple-watch-ultra-4-gps-cellular-49mm-black-titanium-case-with-translucent-black-ocean-band-black/JJGCQPR88C' },
    { title: 'Apple Watch Ultra 4 GPS + Cellular 49mm Black Titanium Case with ...', thumbnail: foto('bordo'), pagina: 'https://www.bestbuy.com/product/apple-watch-ultra-4-gps-cellular-49mm-black-titanium-case-with-burgundy-trail-loop-m-l-black/JCQ6HW554G' },
    { title: 'Apple Watch Ultra 4 (GPS + Cellular) 49mm Titanium Case with ...', thumbnail: foto('gris'), pagina: 'https://www.bestbuy.com/product/apple-watch-ultra-4-gps-cellular-49mm-titanium-case-with-translucent-gray-ocean-band-medium/JJGCQPR8CP' },
    { title: 'elkson for 49mm Apple Watch Ultra 4/3/2 Bumper Case with Screen Protector', thumbnail: 'https://m.media-amazon.com/images/I/funda.jpg', pagina: 'https://www.amazon.com/elkson-Bumper/dp/B0CD7F58HY' },
  ];
  const m = d => ` m="${JSON.stringify(d).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  const enBing = r => `<a class="iusc"${m({ murl: r.thumbnail, t: r.title, purl: r.pagina })}>`;
  const fetchReal = globalThis.fetch;
  const pedidos = [];
  globalThis.fetch = async direccion => {
    const u = new URL(String(direccion));
    if (u.hostname !== 'www.bing.com') return { ok: false, status: 403, text: async () => '', json: async () => ({}) };   // DuckDuckGo y Amazon no contestan
    const q = u.searchParams.get('q'), primera = !Number(u.searchParams.get('first'));
    pedidos.push(q);
    const filas = !primera ? [] : / bestbuy$/.test(q) ? deBestBuy.slice(0, 3) : / amazon$/.test(q) ? deBestBuy.slice(3) : [];
    return { ok: true, status: 200, text: async () => `<ul>${filas.map(enBing).join('')}</ul>` };
  };
  try {
    const r = await candidatosDeFotos({}, ultra);
    assert.equal(r.color, 'Black - Translucent Black Ocean Band', 'el sistema recibe el color que se pidió confirmar');
    assert.equal(r.consulta, 'Apple Watch Ultra 4 49mm Black Translucent Black Ocean Band');
    assert.ok(pedidos.length && pedidos.every(q => q.includes('Translucent Black Ocean Band')), 'la malla va en la búsqueda: ' + pedidos[0]);
    const porFoto = Object.fromEntries(r.candidatos.map(c => [c.url.replace(/^.*\/(\w+)\.jpg.*$/, '$1'), c.color]));
    assert.deepEqual(porFoto, { negra: true, bordo: false, gris: false }, 'solo la malla pedida queda confirmada, y la funda no entra');
    // Con el color en su campo da lo mismo.
    const conCampo = await candidatosDeFotos({}, { nombre: 'Apple Watch Ultra 4 49mm', titulo: 'Apple Watch Ultra 4 49mm Black (Translucent Black Ocean Band)', color: 'Black - Translucent Black Ocean Band' });
    assert.deepEqual(conCampo.candidatos.map(c => c.color), r.candidatos.map(c => c.color));
  } finally {
    globalThis.fetch = fetchReal;
  }

  // "Aluminium" en la lista y "Aluminum" en la tienda son la misma caja; y al revés, la
  // página inglesa de Amazon que dice "Aluminium".
  const dorado = [
    { title: 'Apple Watch Series 12 (GPS) 42mm Aluminum Case with Sand S...', thumbnail: foto('dorado'), pagina: 'https://www.bestbuy.com/product/apple-watch-series-12-gps-42mm-aluminum-case-with-sand-sport-band-s-m-light-gold/JJGCQP9FS8' },
    { title: 'Apple Watch Series 12 [GPS 42mm] Light Gold Aluminium Case with Sand Sport Band', thumbnail: 'https://m.media-amazon.com/images/I/ingles.jpg', pagina: 'https://www.amazon.co.uk/Apple-Watch/dp/B0HJB47DM6' },
    { title: 'Apple Watch Series 12 (GPS) 42mm Aluminum Case with Black S...', thumbnail: foto('negro'), pagina: 'https://www.bestbuy.com/product/apple-watch-series-12-gps-42mm-aluminum-case-with-black-sport-band-s-m-jet-black/JJGCQP9FS9' },
  ];
  assert.deepEqual(candidatasDeResultados(dorado, { nombre: 'Apple Watch S12 42mm', titulo: 'Apple Watch Series 12 42mm Light Gold Aluminium Sand SportBand (S/M)', color: 'Light Gold Aluminium Sand SportBand S/M' }).map(c => c.color),
    [true, true, false]);
});

test('las candidatas son del modelo pedido aunque el título venga en castellano, con el chip o cortado', () => {
  const A = n => ({ thumbnail: 'https://m.media-amazon.com/images/I/' + n + '.jpg' });
  const ML = n => ({ thumbnail: `https://http2.mlstatic.com/D_NQ_NP_${n}-MLA95351616131_102025-O.webp` });
  const BB = n => ({ thumbnail: `https://pisces.bbystatic.com/image2/BestBuy_US/images/products/${n}.jpg` });
  const elegidas = (resultados, opciones) => candidatasDeResultados(resultados, opciones).map(c => [c.fuente, c.color]);

  // MercadoLibre titula en castellano: "Negro" confirma el Black. Y cada foto dice de qué tienda es.
  assert.deepEqual(elegidas([
    { title: 'Apple iPhone 17 (256 GB) - Negro - Distribuidor Autorizado', ...ML(111111) },
    { title: 'Apple iPhone 17 256GB Black (Unlocked) - Best Buy', ...BB('bb-1') },
    { title: 'Apple iPhone 17 256GB Lavender', ...A('lavanda') },
    { title: 'Apple iPhone 17 Pro 256GB Black', ...A('pro') },
    { title: 'Apple iPhone 17e 256GB Black', ...A('17e') },
    { title: 'Funda de silicona para iPhone 17 Negro', ...ML(222222) },
  ], { nombre: 'iPhone 17 (SIM + eSIM)', titulo: 'Apple iPhone 17 256GB Black (SIM física + eSIM)', color: 'Black' }),
  [['MercadoLibre', true], ['BestBuy', true], ['Amazon', false]]);

  // "A18 Pro" es el chip, no una MacBook Pro; "12+" y "RAM" no se le piden al título.
  assert.equal(candidatasDeResultados([{ title: 'Apple 2026 MacBook Neo 13-inch Laptop with A18 Pro chip', ...A('neo') }, { title: 'Apple MacBook Pro 13-inch', ...A('mbp') }], { nombre: "MacBook Neo 13'' RAM 256gb", color: 'Citrus' }).length, 1);
  assert.equal(candidatasDeResultados([{ title: 'Samsung Galaxy S26 Ultra 512GB, Sky Blue', ...A('s26') }, { title: 'Samsung Galaxy S26 256GB Sky Blue', ...A('s26base') }], { nombre: 'Samsung S26 Ultra 12+', color: 'Sky Blue' }).length, 1);
  // Otro parlante con el mismo número no es el pedido.
  assert.equal(candidatasDeResultados([{ title: 'JBL Charge 7 Portable Speaker', ...A('charge') }, { title: 'JBL Flip 7 Portable Waterproof Speaker', ...A('flip') }], { nombre: 'JBL Flip 7' }).length, 1);

  // Un reloj se titula con la caja y la malla, y el título llega cortado: alcanza con la
  // mitad de las palabras, pero el número tiene que estar ("Ultra 4" no es "Ultra 2").
  const reloj = { nombre: 'Watch Ultra 4 49mm Black - Translucent Black Ocean Band - MJAY4' };
  assert.deepEqual(candidatasDeResultados([
    { title: 'Apple Watch Ultra 4 (GPS + Cellular) 49mm Titanium Case with ...', ...BB('u4') },
    { title: 'Apple Watch Ultra 2 (GPS+Cellular) 49mm Titanium Case with Black Ocean Band', ...BB('u2') },
    { title: 'Pulsera Ocean para Apple Watch Ultra 4 de 49 mm', ...ML(333333) },
  ], reloj).map(c => c.url), ['https://pisces.bbystatic.com/image2/BestBuy_US/images/products/u4.jpg;maxHeight=2000;maxWidth=2000']);
  // Cuando lo que se busca ES el accesorio, "for iPad" no lo descarta.
  assert.equal(candidatasDeResultados([{ title: 'Apple Magic Keyboard Folio for iPad (A16) - White', ...A('folio') }], { nombre: "Accesorio Magic Keyboard Folio 11'' White (For A16)" }).length, 1);
});

test('una notebook se busca por su código y por su ficha, nunca por el título de la IA', () => {
  // El título de la IA es para el cliente y saca justo lo que identifica a la notebook: con
  // él la búsqueda traía cualquier equipo de la marca y el filtro no dejaba pasar ninguno.
  const acer = { nombre: 'Acer AG15-21PT-R0E2 AMD Ryzen 5 40 16GB RAM 15.6" FHD IPS Touch Windows 11', titulo: 'Notebook Acer Ryzen 5 16GB RAM 1TB 15.6" Touch Steam Blue', color: 'Steam Blue' };
  assert.deepEqual(consultasDeFoto(acer), ['Acer AG15-21PT-R0E2', 'Acer AG15-21PT-R0E2 AMD Ryzen 5 40 15.6" FHD IPS Touch']);
  // Con o sin título da lo mismo.
  assert.deepEqual(consultasDeFoto({ ...acer, titulo: '' }), consultasDeFoto(acer));
  // El código puede venir después de la línea, y lo que está entre paréntesis no se busca.
  assert.deepEqual(consultasDeFoto({ nombre: 'Dell 15 DC15250 Intel Core 3 100U 8GB RAM 15.6" Windows 11 Home', color: 'Black' }),
    ['Dell DC15250', 'Dell 15 DC15250 Intel Core 3 100U 15.6" Windows 11']);
  assert.deepEqual(consultasDeFoto({ nombre: 'HP 16-BE0005CL (2 en 1) AMD Ryzen 5 220 8GB RAM 16" 2K Touch Windows 11', color: 'Gray' })[0], 'HP 16-BE0005CL');
  // Si la ficha técnica vino en el título y no en el nombre, sale de ahí.
  assert.deepEqual(consultasDeFoto({ nombre: 'Notebook Lenovo', titulo: 'Lenovo 83JT0047US Intel Core Ultra 7 256V 14" 2K Touch' }),
    ['Lenovo 83JT0047US', 'Lenovo 83JT0047US Intel Core Ultra 7 256V 14" 2K Touch']);
  // Todo lo demás lleva una sola consulta, la de siempre: el título de la IA si lo hay.
  assert.deepEqual(consultasDeFoto({ nombre: 'iPhone 17 (SIM + eSIM)', titulo: 'Apple iPhone 17 256GB Black (SIM física + eSIM)', color: 'Black' }), ['Apple iPhone 17 Black']);
  assert.deepEqual(consultasDeFoto({ nombre: 'MacBook Air M5 13"', color: 'Midnight' }), ['MacBook Air M5 13" Midnight']);
  assert.deepEqual(consultasDeFoto({}), []);
});

test('la búsqueda de una notebook prueba su código y, si las tiendas no lo publican, su ficha', async () => {
  // Un Bing de mentira: contesta según lo que se le pregunte y anota cada consulta.
  const m = d => ` m="${JSON.stringify(d).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  const foto = (n, t, slug) => `<a class="iusc"${m({ murl: `https://m.media-amazon.com/images/I/${n}.jpg`, t, purl: `https://www.amazon.com/${slug}/dp/B0${String(n).padStart(8, '0').toUpperCase().replace(/[^A-Z0-9]/g, 'X')}` })}>`;
  const preguntas = [];
  const bing = q => {
    // Solo la primera página de la consulta de Amazon trae algo: así cada foto llega una vez.
    if (!/ amazon$/.test(q.texto) || q.desde) return '';
    const consulta = q.texto.replace(/ amazon$/, '');
    if (consulta === 'Acer A14-52M-72FH') return [1, 2, 3, 4, 5].map(i => foto('acer' + i, 'Acer Aspire 14 AI A14-52M-72FH Laptop', 'Acer-Aspire-A14-52M-72FH')).join('');
    if (consulta === 'HP 14-HZ0588DX') return foto('hpotra', 'HP 14 Laptop Intel N150 4GB 128GB', 'HP-14-dq5009nr');   // el código no está en ninguna tienda
    if (/^HP 14-HZ0588DX Snapdragon/.test(consulta)) return [1, 2].map(i => foto('hp' + i, 'HP OmniBook 3 14" 2K OLED Laptop Snapdragon X X1-26-100 16GB', 'HP-OmniBook-3')).join('');
    if (consulta === 'Apple iPhone 17 Black') return foto('iphone', 'Apple iPhone 17 256GB Black', 'Apple-iPhone-17-Black');
    return '';
  };
  const fetchDeVerdad = globalThis.fetch;
  globalThis.fetch = async url => {
    const u = new URL(String(url));
    if (u.hostname !== 'www.bing.com') return { ok: false, status: 403, text: async () => '', json: async () => ({}) };   // DuckDuckGo y Amazon no contestan
    const q = { texto: u.searchParams.get('q'), desde: Number(u.searchParams.get('first')) };
    preguntas.push(q.texto);
    return { ok: true, status: 200, text: async () => `<ul>${bing(q)}</ul>` };
  };
  try {
    // El código está en las tiendas: con la primera consulta alcanza, y el título de la IA no se usa.
    const acer = await candidatosDeFotos({}, { nombre: 'Acer A14-52M-72FH Intel Core Ultra 7 256V 16GB RAM 14" WUXGA IPS Windows 11', titulo: 'Notebook Acer 14" 16GB RAM 1TB Gray', color: 'Gray' });
    assert.equal(acer.consulta, 'Acer A14-52M-72FH');
    assert.equal(acer.candidatos.length, 5);
    assert.ok(acer.candidatos.every(c => !c.aproximada && c.color));
    assert.deepEqual([...new Set(preguntas)], ['Acer A14-52M-72FH amazon', 'Acer A14-52M-72FH mercadolibre', 'Acer A14-52M-72FH bestbuy']);
    assert.deepEqual(acer.fuentes, { bing: 5 });

    // El código no está en ninguna: se busca también por la ficha, y lo que aparece es "parecido".
    preguntas.length = 0;
    const hp = await candidatosDeFotos({}, { nombre: 'HP 14-HZ0588DX Snapdragon X X1-26-100 8GB RAM 14" 2K OLED Windows 11', titulo: 'Notebook HP 14" 8GB RAM 256GB Gray', color: 'Gray' });
    assert.equal(hp.consulta, 'HP 14-HZ0588DX · HP 14-HZ0588DX Snapdragon X X1-26-100 14" 2K OLED Windows 11');
    assert.deepEqual(hp.candidatos.map(c => [c.url.split('/').pop(), !!c.aproximada]), [['hp1.jpg', true], ['hp2.jpg', true]]);
    assert.ok(preguntas.includes('HP 14-HZ0588DX amazon') && preguntas.some(p => /^HP 14-HZ0588DX Snapdragon .* amazon$/.test(p)));
    assert.ok(!preguntas.some(p => /^Notebook HP/.test(p)), 'el título de la IA no se busca');
    // Las fotos de las dos consultas se suman; lo que no contestó queda dicho.
    assert.equal(hp.fuentes.bing, 3);
    assert.match(String(hp.fuentes.duckduckgo), /DuckDuckGo/);

    // Un teléfono sigue con una sola consulta, la del título de la IA.
    preguntas.length = 0;
    const iphone = await candidatosDeFotos({}, { nombre: 'iPhone 17 (SIM + eSIM)', titulo: 'Apple iPhone 17 256GB Black (SIM física + eSIM)', color: 'Black' });
    assert.equal(iphone.consulta, 'Apple iPhone 17 Black');
    assert.equal(iphone.candidatos.length, 1);
    assert.ok(preguntas.every(p => p.startsWith('Apple iPhone 17 Black ')));
  } finally {
    globalThis.fetch = fetchDeVerdad;
  }
});

test('una notebook se reconoce por la familia de su código, o por marca, procesador y pantalla', () => {
  const A = n => ({ thumbnail: 'https://m.media-amazon.com/images/I/' + n + '.jpg' });
  // El nombre de la lista es la ficha técnica entera; ninguna tienda la repite.
  assert.deepEqual(fichaDeNotebook('Acer A14-52M-72FH Intel Core Ultra 7 256V 16GB RAM 14" WUXGA IPS Windows 11'),
    { marca: 'acer', busqueda: 'Acer A14-52M-72FH', codigo: 'a1452m72fh', familias: ['a1452m'], pantalla: '14', procesador: ['256v'] });
  assert.deepEqual(fichaDeNotebook('Lenovo 83JT0047US 2 en 1 Intel Core Ultra 7 256V 16GB RAM 14" 2K Touch Windows 11').familias, ['83jt0047us', '83jt']);
  assert.deepEqual(fichaDeNotebook('HP 14-HZ0588DX Snapdragon X X1-26-100 8GB RAM 14" 2K OLED Windows 11').procesador, ['x126100']);
  assert.deepEqual(fichaDeNotebook('Dell 15 DC15250 Intel Core 3 100U 8GB RAM 15.6" Windows 11 Home'), { marca: 'dell', busqueda: 'Dell DC15250', codigo: 'dc15250', familias: ['dc15250'], pantalla: '15.6', procesador: ['100u'] });
  for (const noEs of ['iPhone 17 Pro Max', 'Samsung S26 Ultra 12+', 'MacBook Air M5 13"', 'JBL Flip 7', '']) assert.equal(fichaDeNotebook(noEs), null, noEs);

  const acer = { nombre: 'Acer A14-52M-72FH Intel Core Ultra 7 256V 16GB RAM 14" WUXGA IPS Windows 11', color: 'Gray' };
  const r = candidatasDeResultados([
    { title: 'Acer Aspire 14 AI 14" Laptop Intel Core Ultra 7 256V 16GB', ...A('sin-codigo') },                // misma marca, procesador y pantalla
    { title: 'Acer Aspire 14 AI A14-52M-59PE, Notebook com Intel Core Ultra 5', ...A('familia') },             // la familia del código: es ese equipo con otra configuración
    { title: 'Acer Aspire 16 AI 16" Laptop Intel Core Ultra 7 256V 16GB', ...A('otra-pantalla') },
    { title: 'Lenovo Yoga 14" Intel Core Ultra 7 256V', ...A('otra-marca') },
    { title: 'Acer Aspire 14 AI (A14-52M-72FH) vs Dell XPS 13 | Laptop vs Laptop', ...A('comparacion') },
    { title: 'Funda para Acer Aspire 14 A14-52M compatible con 14 pulgadas', ...A('funda') },
  ], acer);
  // Primero la que nombra el código; la otra queda marcada como parecida, para revisar.
  assert.deepEqual(r.map(c => [c.url.split('/').pop(), !!c.aproximada]), [['familia.jpg', false], ['sin-codigo.jpg', true]]);
  // Los "16GB" de memoria no son una pantalla de 16 pulgadas.
  const hp = { nombre: 'HP 16-BE0005CL (2 en 1) AMD Ryzen 5 220 8GB RAM 16" 2K Touch Windows 11' };
  assert.equal(candidatasDeResultados([{ title: 'HP ProBook 4 | AMD Ryzen 5-220 | 16GB RAM | 14-inch', ...A('probook') }], hp).length, 0);
  assert.equal(candidatasDeResultados([{ title: 'HP OmniBook 5 Flip 16" 2K Touch AMD Ryzen 5 220 8GB', ...A('omnibook') }], hp).length, 1);
});

test('en una notebook gris y plateado son el mismo color, y una 2 en 1 solo se parece a otra 2 en 1', () => {
  const BB = (n, slug) => ({ thumbnail: `https://pisces.bbystatic.com/image2/BestBuy_US/images/products/${n}.jpg`, pagina: `https://www.bestbuy.com/product/${slug}/JJG${n.toUpperCase().padEnd(7, 'X').slice(0, 7)}` });
  const hp = { nombre: 'HP 16-BE0005CL (2 en 1) AMD Ryzen 5 220 8GB RAM 16" 2K Touch Windows 11', color: 'Gray' };
  const r = candidatasDeResultados([
    // La misma, que BestBuy llama "Meteor Silver": el gris de la lista es ese plateado.
    { title: 'HP OmniBook X Flip 2 in 1 16" 2K Touch Screen Laptop AMD Ryzen 5 220 ...', ...BB('flip', 'hp-omnibook-x-flip-2-in-1-16-2k-touch-screen-laptop-amd-ryzen-5-220-2025-8gb-memory-512gb-ssd-meteor-silver') },
    // Mismo procesador y pantalla, pero no es una 2 en 1.
    { title: 'HP ProBook 4 G1ah 16" Notebook WUXGA 60 Hz AMD Ryzen 5 220 16 GB 512 GB ...', ...BB('probook', 'hp-probook-4-g1ah-16-notebook-wuxga-60-hz-amd-ryzen-5-220-16-gb-512-gb-ssd-pike-silver') },
    // Otro color de verdad: queda a la vista, sin confirmar.
    { title: 'HP OmniBook X Flip 2-in-1 16" 2K Touch Laptop AMD Ryzen 5 220 Blue', ...BB('azul', 'hp-omnibook-x-flip-2-in-1-16-amd-ryzen-5-220-atmospheric-blue') },
  ], hp);
  assert.deepEqual(r.map(c => [c.url.split('/').pop().split('.')[0], c.color, !!c.aproximada]), [['flip', true, true], ['azul', false, true]]);
  // Al revés también: la lista dice Silver y la tienda "gris".
  assert.equal(candidatasDeResultados([{ title: 'Notebook HP 16-bc1052wm Ryzen 5 8540U 16" gris', thumbnail: 'https://m.media-amazon.com/images/I/gris.jpg' }],
    { nombre: 'HP 16-BC1052WM AMD Ryzen 5 8540U 8GB RAM 16" 2K Windows 11', color: 'Silver' })[0].color, true);
  // Con el código a la vista no hace falta que el título diga "2 en 1": es ese equipo.
  assert.equal(candidatasDeResultados([{ title: 'HP 16-be0005cl Touch Laptop Ryzen 5', thumbnail: 'https://m.media-amazon.com/images/I/codigo.jpg' }], hp).length, 1);
  // Y una notebook común acepta las parecidas de siempre.
  assert.equal(candidatasDeResultados([{ title: 'HP ProBook 4 G1ah 16" Notebook AMD Ryzen 5 220', thumbnail: 'https://m.media-amazon.com/images/I/comun.jpg' }],
    { nombre: 'HP 16-BE0005CL AMD Ryzen 5 220 8GB RAM 16" 2K Touch Windows 11', color: 'Gray' }).length, 1);
});

test('dos palabras que la tienda escribe pegadas valen igual, y "c/Micrófono" no es parte del modelo', () => {
  const A = n => ({ thumbnail: 'https://m.media-amazon.com/images/I/' + n + '.jpg' });
  assert.equal(nombreParaAmazon('JBL Party Box On The Go Essential c/Micrófono'), 'JBL Party Box On The Go Essential');
  assert.equal(candidatasDeResultados([
    { title: 'JBL PartyBox On-The-Go Essential - Portable Party Speaker', ...A('pegado') },
    { title: 'JBL PartyBox Encore Essential 2 Portable Speaker', ...A('otro') },
  ], { nombre: 'JBL Party Box On The Go Essential c/Micrófono' }).length, 1);
});

test('lo que el título corta se lee en la dirección de la página: el color, y el código de una notebook', () => {
  const A = n => ({ thumbnail: 'https://m.media-amazon.com/images/I/' + n + '.jpg' });
  const ML = n => ({ thumbnail: `https://http2.mlstatic.com/D_NQ_NP_${n}-MLA95351616131_102025-O.webp` });
  const BB = n => ({ thumbnail: `https://pisces.bbystatic.com/image2/BestBuy_US/images/products/${n}.jpg` });
  const cual = c => /products\/([\w-]+)\.jpg|\/I\/([\w-]+)\.jpg|(MercadoLibre)/.exec(c.url + c.fuente).slice(1).find(Boolean);

  const oliva = 'https://www.bestbuy.com/product/apple-watch-series-12-gps-cellular-46mm-aluminum-case-with-olive-sport-band-s-m-dark-bronze-2026/6597812';
  assert.equal(textoDePagina(oliva), 'product apple watch series 12 gps cellular 46mm aluminum case with olive sport band s m dark bronze 2026 6597812');
  assert.equal(textoDePagina('https://www.amazon.com.mx/JBL-Port%C3%A1til-Bluetooth/dp/B0X'), 'JBL Portátil Bluetooth dp B0X');
  // Un listado no dice nada del producto de la foto: su dirección es lo que alguien buscó.
  for (const listado of ['https://listado.mercadolibre.com.pe/samsung-s26-ultra-white', 'https://www.amazon.com/s?k=jbl+boombox', 'https://www.bestbuy.com/site/samsung-galaxy-s-series/pcmcat1.c?id=1', 'https://www.mercadolibre.com.ar/c/celulares']) {
    assert.equal(esPaginaDeListado(listado), true, listado);
    assert.equal(textoDePagina(listado), '', listado);
  }
  for (const producto of [oliva, 'https://www.bestbuy.com/site/apple-iphone-17/6443.p', 'https://www.bestbuy.com/site/reviews/apple-iphone-17/6443', 'https://www.amazon.com/JBL-Boombox/dp/B0X', 'https://www.mercadolibre.com.ar/jbl-boombox-3-verde/p/MLA1', 'https://otra-tienda.com/jbl', '', null, 'no es una dirección']) {
    assert.equal(esPaginaDeListado(producto), false, String(producto));
  }

  // El título del reloj llega cortado antes del color; la dirección lo dice entero.
  const reloj = { nombre: 'Watch S12 46mm Dark Bronze - Olive SB M/L', color: 'Dark Bronze - Olive Sport Band' };
  assert.deepEqual(candidatasDeResultados([
    { title: 'Apple Watch Series 12 | MercadoLibre', ...ML(444444), pagina: 'https://listado.mercadolibre.com.ar/apple-watch-series-12-dark-bronze-olive-sport-band' },
    { title: 'Apple Watch Series 12 (GPS) 46mm Aluminum Case with Black Sport Band M ...', ...BB('negro'), pagina: 'https://www.bestbuy.com/product/apple-watch-series-12-gps-46mm-aluminum-case-with-black-sport-band-m-l-black-2026/JJGCQP9FRY' },
    { title: 'Apple Watch Series 12 (GPS + Cellular) 46mm Aluminum Case with Olive ...', ...BB('oliva'), pagina: oliva },
    // El reloj con su cargador y otras cosas: la foto muestra el paquete.
    { title: 'Bundle Apple Watch Series 12 (GPS) 46 mm Aluminum Case Sport Band with ...', ...BB('paquete'), pagina: 'https://www.bestbuy.com/product/apple-watch-series-12-gps-46-mm-aluminum-case-sport-band-with-accessories-dark-bronze-olive-2026/J2VJRRCT42' },
  ], reloj).map(c => [cual(c), c.color, !!c.listado]), [['oliva', true, false], ['negro', false, false], ['MercadoLibre', false, true]]);
  // El mismo producto con dos direcciones: la que no dice el nombre toma lo de la otra.
  assert.deepEqual([productoDePagina('https://www.bestbuy.com/product/x/JJGCQLK6JZ'), productoDePagina('https://www.bestbuy.com/site/reviews/apple-macbook-air/6443012'), productoDePagina('https://www.amazon.sa/-/en/Apple-Watch/dp/B0HJB47DM6'),
    productoDePagina('https://articulo.mercadolibre.com.ar/MLA-1234567890-jbl-_JM'), productoDePagina('https://listado.mercadolibre.com.ar/jbl'), productoDePagina('https://www.bestbuy.com/product/fb3f9232-f6ef-44a4-9262-be0bd4f1c6aa'), productoDePagina('')],
  ['JJGCQLK6JZ', '6443012', 'B0HJB47DM6', 'MLA1234567890', '', '', '']);
  assert.deepEqual(candidatasDeResultados([
    { title: 'Apple MacBook Air 15 inch Laptop M5 chip with 10 core CPU and 10 core ...', ...BB('frente'), pagina: 'https://www.bestbuy.com/product/x/JJGCQLK6JZ' },
    { title: 'Apple MacBook Air 15 inch Laptop M5 chip with 10 core CPU and 10 core ...', ...BB('teclado'), pagina: 'https://www.bestbuy.com/product/apple-macbook-air-15-inch-laptop-m5-chip-with-10-core-cpu-and-10-core-gpu-16gb-memory-512gb-ssd-starlight/JJGCQLK6JZ' },
    { title: 'Apple MacBook Air 15 inch Laptop M5 chip with 10 core CPU and 10 core ...', ...BB('otro'), pagina: 'https://www.bestbuy.com/product/x/JJGCQLKKCG' },
  ], { nombre: "MacBook Air 15'' M5 RAM 512gb", color: 'Starlight' }).map(c => [cual(c), c.color]), [['frente', true], ['teclado', true], ['otro', false]]);
  // "Al" es aluminio: no se le pide al título.
  assert.equal(candidatasDeResultados([{ title: 'Apple Watch SE 3 (GPS) 40mm Starlight Aluminum Case with Starlight ...', ...BB('se'), pagina: 'https://www.bestbuy.com/product/apple-watch-se-3-gps-40mm-starlight-aluminum-case-with-sand-sport-band-s-m/J1' }],
    { nombre: 'Apple Watch SE 3 40mm', color: 'Starlight Al Sand Sport Band' })[0].color, true);
  // El verde militar de JBL se llama "Squad".
  assert.deepEqual(candidatasDeResultados([
    { title: 'JBL Boombox 4 Portable Waterproof Speaker', ...BB('squad'), pagina: 'https://www.bestbuy.com/product/jbl-boombox-4-portable-waterproof-speaker-2025-squad/J3' },
    { title: 'JBL Boombox 4 Portable Waterproof Speaker - Black', ...BB('negro') },
  ], { nombre: 'JBL Boombox 4', color: 'Verde Militar' }).map(c => [cual(c), c.color]), [['squad', true], ['negro', false]]);

  // Una notebook: el procesador que el título cortó está en la dirección, y con eso alcanza
  // para reconocerla como parecida.
  const lenovo = { nombre: 'Lenovo 83JT0047US 2 en 1 Intel Core Ultra 7 256V 16GB RAM 14" 2K Touch Windows 11' };
  assert.deepEqual(candidatasDeResultados([
    { title: 'Lenovo Yoga 7i 2 in 1 14" 2K OLED Touchscreen Laptop Core Ultra 7 ...', ...BB('yoga-14'), pagina: 'https://www.bestbuy.com/product/lenovo-yoga-7i-2-in-1-14-2k-oled-touchscreen-laptop-intel-core-ultra-7-256v-16gb-memory-1tb-ssd/J7' },
    { title: 'Lenovo Yoga 7i 2 in 1 16" 2K Touchscreen Laptop Core Ultra 7 Processor ...', ...BB('yoga-16'), pagina: 'https://www.bestbuy.com/product/lenovo-yoga-7i-2-in-1-16-2k-touchscreen-laptop-intel-core-ultra-7-256v-16gb-memory-1tb-ssd/J8' },
  ], lenovo).map(c => [cual(c), !!c.aproximada]), [['yoga-14', true]]);
  // El color de una notebook casi nunca está en el título: vale, salvo que la página nombre otro.
  const acer = { nombre: 'Acer AG15-21PT-R0E2 AMD Ryzen 5 40 16GB RAM 15.6" FHD IPS Touch Windows 11', color: 'Steam Blue' };
  assert.deepEqual(candidatasDeResultados([
    { title: 'Acer Aspire Go 15 AG15-21PT Laptop Pure Silver', ...A('plata') },
    { title: 'Acer Aspire Go 15 AG15 21PT 15.6" Touchscreen Laptop 1920 x 1080 AMD ...', ...BB('azul'), pagina: 'https://www.bestbuy.com/product/acer-aspire-go-15-ag15-21pt-15-6-touchscreen-laptop-amd-ryzen-5-16gb-512gb-ssd-steam-blue/J3' },
    { title: 'Acer Aspire Go 15 AG15-21PT Laptop', ...A('sin-color') },
  ], acer).map(c => [cual(c), c.color]), [['azul', true], ['sin-color', true], ['plata', false]]);
});

test('la funda del equipo y lo que es PARA el equipo no son el equipo; una medida no es otro modelo', () => {
  const A = n => ({ thumbnail: 'https://m.media-amazon.com/images/I/' + n + '.jpg' });
  const quedan = (resultados, producto) => candidatasDeResultados(resultados, producto).map(c => /\/I\/([\w-]+)\.jpg/.exec(c.url)[1]);
  // "X for MacBook Air … Case" es una carcasa aunque no diga "case for"; "15in" son 15 pulgadas.
  assert.deepEqual(quedan([
    { title: 'TALLYOO for MacBook Air 15 inch Case M5 M4 M3 M2 2026-2023', ...A('carcasa') },
    { title: 'Apple MacBook Air 15in Laptop M5 chip', ...A('equipo') },
  ], { nombre: "MacBook Air 15'' M5 RAM 512gb", color: 'Sky Blue' }), ['equipo']);
  assert.deepEqual(quedan([
    { title: 'Samsung Galaxy S25 Ultra Silicone Case Gray EF-PS938CJEGUS', ...A('funda') },
    { title: 'Samsung Galaxy S25 Ultra Standing Grip Case Gray', ...A('con-agarre') },
    { title: 'Samsung Galaxy S25 Ultra 256GB Titanium Gray', ...A('equipo') },
  ], { nombre: 'Samsung S25 Ultra 12+', color: 'Gray' }), ['equipo']);
  // El estuche de carga de unos auriculares es parte del producto.
  assert.deepEqual(quedan([{ title: 'Apple AirPods Pro 3 Wireless Earbuds with MagSafe Charging Case', ...A('airpods') }], { nombre: 'AirPods Pro 3' }), ['airpods']);
  // "2K" es la pantalla, no un "Pad 2K": antes descartaba la única foto de esta tablet.
  const poco = candidatasDeResultados([{ title: 'Tableta Xiaomi Poco Pad X1 11.2 8gb 512gb 3,2k 8850mah Gris | Cuotas', ...A('poco') }], { nombre: 'Xiaomi Poco Pad X1 11.2" 8GB RAM WiFi (BR)', color: 'Grey' });
  assert.deepEqual(poco.map(c => c.color), [true]);
  // Lo que puede faltar es la marca o una palabra de relleno, no la que nombra al modelo.
  const jbl = { nombre: 'JBL Party Box Ultimate Bivolt' };
  assert.deepEqual(quedan([
    { title: 'Customer Reviews: JBL Party Box 710 Portable Party Speaker', ...A('el-710') },
    { title: 'JBL PartyBox Ultimate Wireless Party Speaker Black', ...A('ultimate') },
    { title: 'Parlante PartyBox Ultimate 1100W', ...A('sin-marca') },
  ], jbl), ['ultimate', 'sin-marca']);
  // El título de la IA puede sumar palabras que ninguna tienda escribe ("Dual"): el modelo
  // se reconoce también por el nombre de la lista.
  assert.deepEqual(quedan([
    { title: 'Samsung Galaxy S25 Ultra 512GB Titanium Gray (Unlocked)', ...A('s25') },
    { title: 'Samsung Galaxy S25 512GB Gray', ...A('s25-comun') },
  ], { nombre: 'Samsung S25 Ultra 12+', titulo: 'Samsung Galaxy S25 Ultra 256GB Titanium Gray 12GB RAM Dual SIM', color: 'Gray' }), ['s25']);
  // Pero "17e" sigue siendo otro teléfono.
  assert.deepEqual(quedan([{ title: 'Apple iPhone 17e 256GB Black', ...A('17e') }, { title: 'Apple iPhone 17 256GB Black 5G', ...A('17') }], { nombre: 'iPhone 17', color: 'Black' }), ['17']);
});

test('de la página de Amazon salen el primer producto, su título y sus fotos grandes', () => {
  assert.equal(primerAsin('<div data-asin="B0ABCDE123" data-index="1" data-component-type="s-search-result">'), 'B0ABCDE123');
  assert.equal(primerAsin('<a href="/dp/B0ZZZZZ999/ref=x">'), 'B0ZZZZZ999');
  assert.equal(primerAsin('<html>robot check</html>'), null);
  const html = '<span id="productTitle" class="a"> Apple iPhone 16, 128GB, Black </span>{"hiRes":"https://m.media-amazon.com/images/I/71aaa._AC_SL1500_.jpg"},{"hiRes":"https://m.media-amazon.com/images/I/71aaa._AC_SL1000_.jpg"},{"hiRes":"https://m.media-amazon.com/images/I/61bbb._AC_SL1500_.jpg"}';
  assert.deepEqual(fotosDePaginaAmazon(html), [
    { title: 'Apple iPhone 16, 128GB, Black', thumbnail: 'https://m.media-amazon.com/images/I/71aaa._AC_SL1500_.jpg', tienda: 'Amazon' },
    { title: 'Apple iPhone 16, 128GB, Black', thumbnail: 'https://m.media-amazon.com/images/I/61bbb._AC_SL1500_.jpg', tienda: 'Amazon' },
  ]);
});

test('los resultados de Ecommodo pasan por el mismo filtro de modelo y color', () => {
  const resultados = [
    { title: 'Apple iPhone 16, 128GB, Black', thumbnail: 'https://m.media-amazon.com/images/I/71aaa._AC_SL1500_.jpg' },
    { title: 'Case for iPhone 16 Black silicone', thumbnail: 'https://m.media-amazon.com/images/I/funda.jpg' },
    { title: 'Apple iPhone 15, 128GB, Black', thumbnail: 'https://m.media-amazon.com/images/I/otro.jpg' },
  ];
  assert.deepEqual(elegirImagenes(resultados, { nombre: 'iPhone 16', color: 'Negro' }), ['https://m.media-amazon.com/images/I/71aaa.jpg']);
  assert.equal(nombreParaAmazon('Titanio Desierto'), 'Titanium Desert');
});
