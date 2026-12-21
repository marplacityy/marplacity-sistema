# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

MarplaCity — sistema de gestión para un local de celulares (gastos, ventas/POS, stock por IMEI, consignación, reparaciones, inventario, caja, clientes, catálogo web, pedidos, bot de Instagram, facturación electrónica). Todo el código, la UI y los comentarios están en español (es-AR); mantené ese idioma al escribir código nuevo.

Node.js 24 + Express 5 en `server/`, frontend en módulos ES compilado con Vite, Firestore como única base de datos. Hasta septiembre de 2026 era un solo `index.html` de 9.600 líneas; `docs/mapa-modulos.json` registra cómo se repartió. `AGENTS.md` es la versión de este archivo para Codex y `docs/ARQUITECTURA.md` amplía la migración.

## Comandos

```bash
npm ci                    # instalar (versiones fijadas; Node 24.12+ dentro de la rama 24)
npm run dev               # servidor con Vite en http://127.0.0.1:3000
npm run abrir / detener   # arrancar o parar en segundo plano (logs en .runtime/servidor.log)
npm run lint              # eslint sobre src, server, scripts y tests
npm test                  # node --test tests/*.test.js (HTTP, estructura, seguridad, facturador)
npm run test:dominio      # tests puros sin red: catálogo, tienda, parseo del bot
npm run test:browser      # Playwright: levanta tres servidores solo (ver playwright.config.js)
npm run check             # lint + test + test:dominio + build + test:browser: lo mismo que corre CI
npm run test:reglas       # reglas de Firestore y de Storage en el emulador (necesita Java 21)
npm run build:pages       # interfaz estática en dist-pages/ con base /marplacity-sistema/
```

Los tests de navegador compilan una variante con `--mode prueba`, que reemplaza `firebase/*` por `tests/fixtures/firebase.js`: no tocan datos reales. `tests/estructura.test.js` falla si una vista pierde un `id`, si dos vistas repiten uno, o si un módulo copia `contextoApp` a una variable local.

## Deploy

**Todo push a `main` publica a producción**: `.github/workflows/verificar.yml` corre `npm run check`, `test:reglas` y `npm audit`, y si todo pasa sube `dist-pages/` a GitHub Pages (source = GitHub Actions). Si un test falla, no se publica. URL:

**https://marplacityy.github.io/marplacity-sistema/**

**Antes de cada push hay que subir el sello de versión del sidebar**, en `index.html` dentro del `<div class="logo">`:

```html
<div class="logo-version">v2026.09.10-D · Node.js</div>
```

Formato `vAAAA.MM.DD-<letra>`: fecha del deploy y una letra que incrementa con cada publicación del mismo día. Es la única forma de confirmar, desde el browser del local, que el deploy llegó y no se está viendo caché.

Después de pushear, verificar:

```bash
gh run list --limit 1                                    # el workflow tiene que terminar en success
curl -s 'https://marplacityy.github.io/marplacity-sistema/' | grep -o 'v20[0-9.]*-[A-Z]'
```

El workflow tarda unos minutos (instala Playwright y Java). Si el browser sigue mostrando el sello anterior, es caché local (`Cmd+Shift+R`). No hay service worker a propósito, para que esto siga siendo así.

**El push no despliega nada más.** Reglas e índices de Firestore, los Workers de Cloudflare y los secretos tienen cada uno su deploy propio (ver más abajo).

## Layout del repo

| Ruta | Contenido |
|---|---|
| `index.html` | Cascarón del sistema: `<head>`, sidebar, modales y 23 marcas `<!-- @vista src/client/vistas/X.html -->` |
| `src/client/vistas/*.html` | Una plantilla por pantalla (`page-cargar`, `listado`, `reportes`, `amort`, `config`, `ingresos`, `facturas`, `stock`, `consig`, `fijos`, `rep`, `inv`, `clientes`, `home`, `caja`, `encargues`, `repuestos`, `bandeja`, `conocimiento`, `listas`, `pedidos`, `catalogo`, `asistente`, `facturador`) |
| `src/client/core/` | `firebase.js` (config inline, caché persistente), `datos.js` (snapshots, `applySnap`, `deb`, `withUser`, `myQ`, ventana de datos), `interfaz.js` (`goTo`, `esc`, `today`, formato), `sesion.js`, `estado.js` (`contextoApp`), `config-publica.js`, `documentos.js` |
| `src/client/modulos/` | Un módulo por dominio, cada uno exporta `inicializarX()` |
| `src/client/main.js` | Llama a cada `inicializarX()` en orden y al final `inicializarSesion()` |
| `src/client/styles/` | CSS del sistema, del catálogo y del visor de documentos |
| `src/client/catalogo-publico.js`, `documento-publico.js` | Lógica de `catalogo.html` y `ver.html` (páginas sin login) |
| `src/shared/` | Funciones puras compartidas entre browser, server y Workers (`catalogo.js`, `seguridad.js`) y `sitio.js`: la dirección pública, la tienda y la base de las fotos, en un solo lugar |
| `server/app.js` | Express: helmet, rate limit, `/api/config`, `/api/salud`, adaptador `/api/<servicio>`, estáticos de `dist/` |
| `server/services/` | Implementación real de `tienda`, `ig-bot`, `facturador`, `ia`, `asistente` |
| `workers/*/` | Entradas de Cloudflare: reexportan `server/services/*` más su `wrangler.toml` y README |
| `firestore.rules`, `firestore.indexes.json`, `storage.rules` | Fuente versionada de reglas e índices (Firestore) y de las reglas de Storage (fotos) |
| `fotos/` | Archivo histórico de las fotos de antes de Storage; ya no entra en el build |
| `docs/` | `ARQUITECTURA.md`, `LANZAMIENTO.md`, `SEGURIDAD-OWASP.md` (pendientes de seguridad), `mapa-modulos.json` |

Vite inserta las vistas en `index.html` en build y en dev (`transformIndexHtml` en `vite.config.js`). Las vistas tienen que estar bajo `src/client/vistas/` o el build falla. Las entradas compiladas son `index`, `catalogo`, `ver`, `privacidad`, `condiciones` y `eliminacion-datos`.

## Arquitectura

### Handlers sin JS inline: `data-click` + `window`

No hay `onclick="..."` en el HTML (la CSP lo prohíbe: `script-src-attr 'none'`). Los controles declaran el handler por nombre y `core/eventos.js` lo despacha por delegación desde `document`:

```html
<button data-click="guardar">                              <!-- window.guardar() -->
<a data-click="goTo" data-args='["stock"]'>                <!-- window.goTo('stock') -->
<input data-change="setTab" data-args='["x","$this"]'>     <!-- window.setTab('x', el) -->
<input data-enter="agregarMedio">                          <!-- Enter sin Shift -->
```

Eventos: `data-click`, `data-change`, `data-input`, `data-submit`, `data-error`, `data-enter`. Comodines en `data-args`: `"$this"`, `"$value"`, `"$checked"`, `"$event"`, `"$fn:nombre"`. `data-stop` en un elemento sin handler corta el click (el viejo `event.stopPropagation()`). Se atiende solo el elemento más cercano: un handler anidado no dispara el del contenedor.

En HTML generado desde JS usá el helper `on()` de `shared/seguridad.js`, que arma los dos atributos y escapa los argumentos como JSON: `` `<button ${on('click', 'eliminarStock', s.id)}>` ``. No hace falta `escJs()` para los argumentos; `esc()` sigue siendo obligatorio para el texto.

**El handler tiene que existir en `window`**: cada módulo hace `window.nombre = ...` o un `Object.assign(window, {...})`. Si no está, el despachador loguea `Handler X no expuesto en window` en la consola. Un handler que hacía dos cosas (`cerrar(); abrir(id)`) pasa a ser un wrapper con nombre en el módulo.

`tests/estructura.test.js` falla si vuelve a aparecer un `on*=` inline en vistas, `index.html`, `catalogo.html` o en los módulos.

### Estado compartido: `contextoApp`

Los arrays de datos (`gastos`, `ingresos`, `stockItems`, `consigItems`, `reps`, `invItems`, …), `db`, `uid`, `cfg` y `currentPage` viven en `contextoApp` (`core/estado.js`). Se lee siempre como `contextoApp.gastos`, **nunca** `const { gastos } = contextoApp`: la copia deja de ver los snapshots nuevos, y `tests/estructura.test.js` lo rechaza.

### Firestore como única fuente de datos

- Config de Firebase inline en `core/firebase.js` (proyecto `mis-gastos-21e7b`). No hay backend de datos propio; Node solo sirve la interfaz y adapta integraciones.
- `initializeFirestore(app, { localCache: persistentLocalCache() })`: el caché persistente sostiene la app cuando se agota la cuota diaria de lecturas; `snapErr()` detecta `resource-exhausted` y avisa.
- **No se usa `localStorage`**. Estado de UI que deba sobrevivir va al doc `config/{uid}`.

### Multi-tenancy: `withUser` / `myQ`

Cada documento lleva `userId`. Toda escritura pasa por `withUser(obj)` y toda lectura por `myQ(col)`. Consultar sin `myQ` filtra mal y viola las reglas.

Colecciones: `gastos`, `ingresos`, `stock`, `consig`, `pagos_consig`, `gastos_fijos`, `pagos_fijos`, `reparaciones`, `inventario`, `repuestos`, `precios_repuestos`, `listas_precios`, `clientes`, `cierres`, `encargues`, `amorts`, `cola_impresion`, `conversaciones` (las escribe el bot de Instagram), `pedidos` (las crea la tienda, el dueño solo las cierra), `comprobantes` (las escribe el facturador, nadie borra), `docs_publicos`, `conocimiento/{uid}`, más los docs singulares `config/{uid}`, `config/mensajes`, `config/prompt`, `config/bot`, `catalogo/publico` y `catalogo/fotos`.

**Las reglas son la única barrera real**, porque la config de Firebase está en un repo público. `firestore.rules` es la fuente; si agregás una colección hay que sumarla ahí y a `tests/reglas/`. Las reglas identifican al "dueño del local" como el `userId` de `catalogo/publico`: los usuarios de servicio (bot, tienda, facturador) solo pueden leer y escribir documentos con ese `userId`, y sus Workers lo toman de la variable `OWNER_UID` del panel de Cloudflare.

```bash
firebase deploy --only firestore:rules --dry-run   # compila sin publicar
firebase deploy --only firestore:rules             # publica (firebase-tools está logueado en esta PC)
firebase deploy --only firestore:indexes
firebase deploy --only storage --interactive --force   # storage.rules: las fotos
```

`storage.rules` usa `firestore.get()`, y para eso Storage necesita un rol sobre Firestore que el CLI solo revisa y otorga en modo interactivo: desde una sesión de agente o sin terminal lo saltea sin avisar. `--interactive --force` hace que lo revise y lo otorgue sin preguntar. Las reglas de Storage también tienen pruebas (`tests/reglas/storage.test.js`): del 12/10 al 17/11/2026 nadie pudo subir una foto porque la regla llamaba a `matches()` sobre un comodín `{archivo=**}`, que es una ruta y no un texto.

### Ciclo de datos: snapshot → contextoApp → render debounced

```
onSnapshot(myQ(col))  →  applySnap('nombre', snap)  →  contextoApp.X  →  deb('render', renderX)
```

- `applySnap` mantiene un `Map` por colección y aplica solo los `docChanges()`. Devuelve `null` si nada cambió: `const _g = applySnap(...); if(_g){ contextoApp.gastos = _g; ... }`.
- `deb(name, fn)` colapsa ráfagas de snapshots (150 ms). `medir(name, fn)` instrumenta en `_perf`.
- Agregar una colección: `collection(db, ...)` → campo en `contextoApp` → `onSnapshot` en `core/datos.js` → `renderX()` en su módulo, llamada vía `deb`.

### Ventana de datos (colecciones acotadas por fecha)

`gastos`, `ingresos`, `cierres` y `reparaciones` se acotan con `where('fecha','>=', ventanaDesde)` (default 12 meses, `cfg.ventanaMeses`). Sin esto el arranque lee todo el histórico y agota la cuota. Sus listeners viven en `attachListenersVentana()` y se re-arman desde `setVentanaDatos(meses)`.

- **Las escrituras a esas colecciones siempre ponen `fecha`, nunca `''`.** Un doc sin fecha queda fuera de toda consulta. `verificarFechasVacias()` detecta los que ya existían.
- **Al re-suscribir hay que limpiar `_stores`**: el listener nuevo no emite `removed` de lo que quedó afuera.
- **Toda vista con totales de esas colecciones llama `avisoVentana()`**.

**El número de ticket no sale del array.** `nextRepNum()` usa `cfg.repUltimoNum` (y el mayor entre eso y memoria) y lo persiste. Nunca recalcularlo desde `reps`.

**`clientes` no se suscribe al arrancar** (~9.000 docs). `cargarClientes()` la suscribe una vez por sesión cuando hace falta. Toda función que use `clientesItems` hace `await cargarClientes()` antes, o crea duplicados.

`consig`/`pagos_consig` no se acotan porque el FIFO de deuda de `proveedorAging()` necesita el historial completo. Las acotadas necesitan índices compuestos `userId` + `fecha` en `firestore.indexes.json`; `subVentana()` cae a la consulta sin acotar si el índice falta.

### Arranque y routing

`main.js` → `cargarConfiguracion()` (`/api/config` en Node; en modo `pages` las URLs de los Workers están fijas en `config-publica.js`) → `inicializarFirebase()` → cada `inicializarX()` → `inicializarSesion()`, que engancha `onAuthStateChanged` → `init()` → `goTo('home')`.

`window.goTo(page)` togglea `.page.active` y hace la init perezosa. **El resaltado del nav matchea el texto del onclick** (`nav a[onclick*="'${page}'"]`), así que sidebar y tabs mobile tienen que contener literalmente `goTo('x')`.

### Dinero y fechas

- Bimonetario ARS/USD. Cada registro guarda su `tc`; el default es `cfg.tc`. Helpers `fmtARS`, `fmtUSD`, `fmtDual`.
- Costos congelados en la venta (`ci.costo`), pero `gananciaVentaUSD()` (`modulos/costos.js`) prefiere el costo actual del producto; en inventario usa `costoHist`.
- **Corregir la ganancia después de vender**: en "Editar factura" (`abrirFE`, `modulos/facturas.js`) cada renglón muestra costo y ganancia, y escribir uno despeja el otro. El costo corregido queda en el renglón (`costo` + `costoMoneda` + `costoManual: true`, y `costoAuto` con el costo anterior para poder volver vaciando el campo) y manda sobre el del producto. La cuenta es pura y está en `src/shared/ganancia.js` (`tests/ganancia.test.js`); `gananciaVentaUSD()` solo le pasa el TC y los costos actuales. No toca el costo del producto ni el stock. Los cobros de reparación (`tipo: 'rep'`) no llevan costo en la venta.
- **Fechas: siempre `today()` / `isoLocal(d)`**, nunca `toISOString()`. Sin eso, después de las 21:00 (AR) las operaciones se fechan al día siguiente. Playwright corre en zona horaria de Buenos Aires por lo mismo.

### Flujos de dominio que cruzan pantallas

- **Venta → stock (`handleStockFromIngreso`, `modulos/stock.js`)**: `permuta` mete el equipo en `stock` (matcheando IMEI); `imei` pasa el item a `status:'vendido'`.
- **POS** (`modulos/pos.js`): la página `ingresos` es el carrito. Items con `tipo` (`eq`, `consig`, `inv`, `rep`, `imp`) + `refId` hacia la colección de origen.
- **Modelos de Apple para elegir** (`shared/modelos-apple.js`): la lista que se despliega en "Descripción del item" de Stock, en "Producto" de Consignación y en la ventana de editar un equipo (la misma para los dos), con el campo armado por `conSugerencias()` (`core/sugerencias.js`, sirve para cualquier input, también adentro de un `.modal`). Cuando Apple saca un equipo se agrega ahí, en orden y escrito como lo entiende la tienda.
- **3uTools**: `import3uTools` / `parse3uReport` en `modulos/stock.js`.

### Impresión (tres caminos)

1. **PDF A4**: jsPDF + autotable desde npm (`core/documentos.js`).
2. **Documento HTML autónomo + `window.print()`**: etiquetas (JsBarcode y QRious se inyectan por `?url`) y tickets 80 mm.
3. **Cola remota**: con `cfg.printMode === 'local'`, `printTicket80` encola en `cola_impresion` y un agente en el local imprime. Si falla, cae a `window.print()`.

### Catálogo web, tienda y bot

- La tienda pública es **https://marplacityy.github.io/marplacity-sistema/tienda** (`TIENDA_PUBLICA` en `src/shared/sitio.js`; el build de Pages copia `catalogo.html` a `tienda.html` y Pages lo sirve sin la extensión, `catalogo.html` sigue andando para links viejos); `LINK_CATALOGO`, `CATALOGO_URL` del Worker y el link del bot apuntan a esa dirección. No hay VPS ni dominio propio; para volver a tener uno, ver "Dominio propio" en `docs/LANZAMIENTO.md`. `catalogo.html` lee solo `catalogo/publico` (y `catalogo/fotos`); el dueño lo publica desde la pantalla Catálogo (`publicarCatalogo`). A la tienda va solo lo que el dueño mandó (`cfg.catalogoIncluidos`, botón "Mandar a la tienda"); `catalogoCandidatos()` arma los candidatos. Las reglas de cobro viajan en `cobro` dentro del doc publicado (`reglasDeCobro()`): el dólar es `cfg.tc` (el "Tipo de cambio habitual") y los recargos de Mercado Pago y tarjeta y el tope de MP se cambian en Catálogo web → Cobro (`cfg.cobroMpPct`, `cfg.cobroTarjetaPct`, `cfg.cobroMpMaxUSD`; sin tocar valen 8, 5 y u$s 200). Al guardarlos ahí o en Configuración, `publicarCobro()` actualiza solo ese campo de lo publicado: la tienda y el Worker que cobra los toman sin republicar. Mapa de fotos en `catalogo/fotos`, clave `slugFoto(nombre)-slugFoto(color)`; `node test-catalogo.mjs` lo chequea.
- **Publicar sola** (interruptor en Catálogo web, `cfg.catalogoAutoPublicar`; `modulos/publicar-sola.js` y la decisión, pura, en `shared/publicar-sola.js`): con eso activado la tienda se publica sola 15 segundos después del último cambio (`cfg.catalogoAutoEsperaSeg`), desde cualquier pantalla —vender un equipo lo saca de la tienda— y mientras el sistema esté abierto en algún dispositivo del dueño; no hay nada del lado del servidor. El módulo escucha las ocho fuentes de la tienda (stock, consignación, inventario, listas, configuración, conocimiento, fotos y lo publicado) con `includeMetadataChanges`: son las mismas consultas de `core/datos.js`, Firestore las comparte y no cuestan lecturas, y dicen si lo que hay en pantalla está confirmado por el servidor. **Nunca publica solo** con datos del caché o con un guardado que todavía no llegó (publicar el caché de ayer volvería a ofrecer un equipo vendido), una tienda vacía, una que pierde más de la mitad de sus productos de golpe, desde un dispositivo con versión más vieja que la que publicó último (lo publicado lleva `version`, el sello), ni el mismo contenido más de tres veces en diez minutos (dos dispositivos pisándose): en esos casos el cartel de Catálogo web dice por qué y se publica a mano. El botón y Publicar sola escriben con la misma función (`escribirTienda`) y nunca a la vez (`conLaPublicacionTomada`). Qué es "hay cambios" lo dice `estadoDeLaTienda()`: productos, orden de categorías y datos del local. Los avisos de "guardado — publicá" pasan por `avisoDePublicar()` para no mandar al dueño a hacer lo que ya se hace solo. Ojo al sumar un campo a lo publicado: una prueba revisa que no aparezcan nombres de proveedores con una expresión que incluye "ema" (por eso el sello se llama `version` y no "sistema").
- **Fotos**: viven en Firebase Storage, `fotos/` del bucket `mis-gastos-21e7b.firebasestorage.app`, y se ven en `FOTOS_BASE + archivo` (`src/shared/sitio.js`, bucket con lectura pública por IAM). El sistema sube y lista directo con el SDK (`core/fotos.js`); el Worker tienda sube las que trae de un link o de Amazon por la API REST con el token del dueño (`subirAStorage`). Quién escribe lo deciden `storage.rules` (solo el dueño, solo imágenes). `catalogo/fotos.base` guarda la base y las dos tiendas y el bot la usan.
- **La tienda pública tiene carrito** (`catalogo-publico.js`): portada con filtros, página de producto (`#p=id`), `#carrito` y `#checkout`, con la estética de Ecommodo (`tema-ecommodo.css` hace lo mismo en el sistema). El carrito vive en `localStorage` del cliente, solo ids y cantidades. Los equipos nuevos de un mismo modelo van en una sola tarjeta (`claveGrupo`: categoría + nombre), con la capacidad y el color para elegir adentro; por eso el color se saca del nombre (`separarColor`, `shared/catalogo.js`: "iPhone 15 Black // SIM + eSIM" → "iPhone 15 (SIM + eSIM)" y color Black) al armar el producto de una lista y otra vez al leer lo publicado, así no depende de que se vuelva a publicar. Qué es "el mismo modelo" lo decide `shared/modelos-tienda.js` (`agruparModelos`, también al leer): no importa cómo lo escriba cada proveedor ("iPhone 17" y "iPhone 17 (SIM + eSIM)"; la RAM cargada en el campo de la capacidad), y si la misma variante está publicada dos veces —la ofrecen dos listas, o está en una lista y además en el stock— se muestra una sola: la que está en el local; entre iguales, la más barata; y a igual precio, la unidad del stock. La otra sigue publicada y su link abre la que quedó (`repetidos`). Hasta el 4/12/2026 lo del stock nunca sobraba y adentro de una tarjeta quedaban dos ofertas de la misma variante con una sola a la vista: el Apple Pencil Pro decía "desde u$s 160" y al abrirlo costaba 180. La tarjeta de un modelo abre la variante de su "desde" (la más barata que tenga foto). La regla de Juni (22/11/2026): con precio parecido es el mismo producto; si uno es considerablemente más caro (más de 10% para la misma capacidad: el 18 Pro Max "con SIM") es otro y va aparte. MacBooks y Notebooks son secciones distintas (`RUBROS_CATALOGO`); las notebooks se ordenan por marca. Los relojes también van por modelo: `separarReloj` (`shared/catalogo.js`) saca del nombre de la lista el modelo, el tamaño de la caja y el color con su malla ("Watch S12 46mm Dark Bronze - Olive SB M/L - MJEL4LS" → Apple Watch Series 12, 46mm, Dark Bronze - Olive Sport Band), y el tamaño ocupa el lugar de la capacidad en la tarjeta y en los selectores; el Cellular se queda en el nombre porque es otro producto.
- **Tienda: buscar, volver y comprar desde el celular** (`catalogo-publico.js`, pruebas en `tests/browser/tienda.spec.js`, proyecto `tienda` de Playwright, con un catálogo de prueba en lugar de Firestore). El buscador va por palabras (`shared/buscar-tienda.js`): cada una tiene que estar, en cualquier orden, sin acentos ni plural, y también por cómo lo llama la gente ("reloj" para un Apple Watch, "cargador" para un Power Adapter, "negro" para Black); un número tiene que ser ese número ("16" no es el chip A16). Hasta el 4/12/2026 buscaba la frase entera y "samsung ultra" volvía vacío. Entrar a una sección deja de buscar. **Volver deja el listado donde estaba**: cada entrada del historial lleva su número en `history.state.paso` y al salir de un listado se guarda la altura, cada fila deslizada, la página y lo buscado (`guardarLugar`, `alNavegar`); si la entrada a la que se llega ya tiene número se está volviendo y se restaura, si no es una vista nueva y arranca arriba. "Volver a la tienda" desde un producto abierto del listado es `history.back()`. Elegir otra capacidad o color (`cambiarVariante`) reemplaza la entrada con `replaceState` y no mueve la página: atrás vuelve al listado, no a cada color mirado. No pasar una URL vacía a `replaceState`: borra el `#`. **La barra de compra** (`#barra-compra`, solo en el celular): el precio, la variante y "Agregar al carrito" fijos al pie mientras los botones del producto no están a la vista (`IntersectionObserver`); con `body.con-barra` el WhatsApp flotante y los avisos suben. El logo de WhatsApp está dibujado una sola vez en `catalogo.html` (`<symbol id="i-wa">`) y se usa con `<use>`. En el CSS, `--text3` tiene que dar 4,5:1 sobre blanco y sobre el gris de las fotos, y lo que se toca mide unos 40px de alto.
- **Tienda** (`server/services/tienda`, deploy en `workers/tienda`): `POST /pedido` recibe el carrito (`items`), lee el precio del catálogo publicado, guarda en `pedidos` y devuelve Mercado Pago (ARS) o Stripe (USD). Webhooks de respaldo; `GET /pedido/:id` consulta la pasarela si sigue `creado`.
- **Importar nueva lista** (`modulos/importar-lista.js`, tarjeta en Catálogo web → Fuentes): se pega una lista, se interpreta con `interpretarTextoLista()` (la IA y, si no responde, el lector de Ecommodo en `shared/lista-ecommodo.js`), se revisa en una vista previa editable y al confirmar guarda la lista del proveedor, manda los productos a la tienda con su categoría, les busca fotos (`/fotos` del Worker) y les escribe la descripción. No publica. `shared/lista-ecommodo.js` es copia del backend de Ecommodo (repo marplacityy/ecommodo): las mejoras al lector se hacen allá y se traen.
- **Productos de lista: ids, ofertas y duplicados.** Cada renglón de una lista vigente es una *oferta* (`ofertasDeListas()`, `modulos/catalogo.js`). El id sale del texto (`idDeItemLista`, `shared/duplicados.js`) e incluye modelo, capacidad, color y si es usado; hasta el 22/11/2026 se armaba con `slugFoto`, que ignora la capacidad, y un iPhone de 256, 512 y 1TB salía como un solo producto. `asegurarIdsDeLista()` pasa una sola vez lo guardado por el id viejo al nuevo (`cfg.catalogoIdsV2`; solo agrega claves y solo con datos confirmados por el servidor). El id entero tiene que entrar en 120 letras: el Worker tienda corta ahí.
- **Buscar duplicados** (`modulos/duplicados.js`, botón en Catálogo web): `gruposDuplicados()` reconoce el mismo producto escrito distinto por cada proveedor (el orden de las palabras y el campo no importan; pulgadas, RAM, año, USB-C y WiFi pueden faltar de un lado; SIM/eSIM lo deja como "parecido", sin marcar; dos renglones de un mismo proveedor nunca se juntan). Al confirmar queda `cfg.catalogoUnificados[idPrincipal] = { ids, regla, nombre, gb, color, condicion }`: un solo producto en la tienda, con el precio según la regla (`precioUnificado`: "promedio" es el punto medio entre el más bajo y el más alto) recalculado en cada render desde las listas vigentes. `_origen` pasa a ser la lista más barata, `_fuentes` todas las que lo tienen y `_ofertas` el detalle; son campos de trabajo (`_`), **nunca se publican**. Se ve en la columna Fuente, en la ficha (sección Proveedores, con "Separar") y en Pedidos ("Pedíselo a…"); el asistente lo contesta con `proveedores_de_producto`.
- **Buscar fotos que faltan** (`modulos/fotos-faltantes.js`): para los productos de la tienda sin foto (o los seleccionados), primero la IA arma la ficha de la tanda (`shared/mejorar-producto.js`: título, categoría, descripción, etiquetas SEO y descripción para Google; primero la IA del sistema, después `/ia/mejorar` del Worker, y si ninguna contesta la ficha base) y después pide candidatas al Worker (`/fotos/buscar`) con ese título, que es como lo titula una tienda —así lo hace Ecommodo—. El Worker (`fotos-ecommodo.js`) consulta Bing Imágenes, una vez por tienda, y se queda solo con fotos alojadas en Amazon, MercadoLibre o BestBuy (`fotoDeTienda`, que además pide la versión grande de cada una) y del modelo pedido (`candidatasDeResultados`); DuckDuckGo y la página de Amazon quedan de segundo intento, porque rechazan pedidos seguidos (por eso no traía nada hasta el 22/11/2026), y la respuesta lleva `fuentes` con lo que contestó cada uno, que la pantalla muestra cuando un producto queda sin fotos. MercadoLibre y BestBuy no dejan entrar a su buscador a un programa: a sus fotos se llega por el buscador de imágenes. El buscador corta los títulos ("…Aluminum Case with Olive ..."), así que lo que falta —el color, el código de una notebook— se lee en la dirección de la página donde está la foto (`pagina` en cada resultado, `textoDePagina`), y lo que dice la dirección más completa de un producto vale para todos sus resultados (`productoDePagina`: el SKU de BestBuy, el ASIN, la publicación de ML); la dirección sirve para encontrar y confirmar, nunca para descartar. La foto que sale de un listado (`esPaginaDeListado`) puede ser de cualquier producto de esa página: viaja con `listado` y no se elige sola. El navegador mide las candidatas en un canvas de 128 px (`shared/calidad-foto.js`: fondo blanco, infografías, resolución, repetidas por huella; con color cargado solo se eligen solas las que nombran ese color, en inglés o en castellano); BestBuy no manda cabeceras CORS, así que sus fotos se miden pidiéndolas al Worker (`/fotos/leer?url=`). El fondo blanco se reconoce por el borde o, en las fotos recortadas al ras del producto —las principales de BestBuy y muchas de Amazon—, por las esquinas o porque el blanco asoma en los cuatro lados (`fondoBlanco`). Una infografía también tiene fondo blanco: se reconoce porque son muchas piezas sueltas en vez de un producto (`piezasDeFoto`, `esInfografia`) y queda a la vista sin marcar. La primera elegida es la foto principal: el canto de una notebook y "el equipo en todos sus colores" van detrás (`elegirFotos`). El botón "🔎 Buscar fotos" de la ficha de un producto usa esta misma búsqueda y estas mismas medidas (`candidatasParaLaFicha`). Una notebook se reconoce aparte (`fichaDeNotebook`, `fotos.js`): su nombre en la lista es la ficha técnica entera y ninguna tienda lo repite, así que vale la familia de su código ("A14-52M" de A14-52M-72FH, "E1504FA", "DC15250") o, sin código en el título, la marca con el mismo procesador y la misma pantalla; estas últimas viajan con `aproximada` y la revisión las señala. Su color no se exige (ninguna tienda lo pone en el título) salvo que la página nombre otro; gris y plateado valen como el mismo (el "Gray" de una lista es el "Meteor Silver" de BestBuy), y una "2 en 1" solo se parece a otra 2 en 1. **Una notebook no se busca con el título de la IA** (`consultasDeFoto`): ese título es para el cliente y saca justo el código y el número del procesador, así que la búsqueda traía cualquier equipo de la marca y el filtro no dejaba pasar ninguno (lo vio Juni el 5/12/2026: la tanda encontraba casi todo menos las notebooks). Lleva dos consultas, las dos del nombre de la lista: primero la marca con el código ("Acer AG15-21PT-R0E2"), que cuando las tiendas lo publican trae el doble de fotos, y si no alcanzan cuatro fotos que nombren el código, la ficha entera, que encuentra las de la misma línea (las HP y las Lenovo, cuyo código no está en ninguna tienda); `candidatosDeFotos` junta lo de las dos. Hasta el 24/11/2026 las 14 notebooks de la tienda volvían sin candidatas. Cuando un producto queda sin fotos la pantalla dice qué se buscó y qué contestó cada buscador ("Busqué: … — Bing: 12 fotos"): con eso se distingue una búsqueda mal armada de un producto que las tiendas no tienen. **Un reloj de una lista** trae la caja y la malla en el nombre y el campo del color vacío: `colorDeFoto` las saca del nombre (`separarReloj`) para buscar y confirmar con ellas, y el Worker devuelve ese `color` al sistema, que sin él marcaba solas fotos de cualquier malla; el color tampoco se repite en la consulta cuando el título ya lo trae al final. El filtro del modelo descarta además la funda del equipo ("S25 Ultra Silicone Case"), lo que dice ser PARA el equipo y los paquetes, y de las palabras del nombre solo puede faltar la marca o una de relleno (`DE_RELLENO`): "Party Box 710" no es el "Party Box Ultimate". Bing contesta a la misma consulta con una cantidad distinta cada vez: si no llegan cuatro fotos que se puedan elegir solas se le pide la página siguiente. Medido el 4/12/2026 sobre las 40 tarjetas sin foto de la tienda (un script corre el Worker acá, mide en un navegador y arma hojas de contacto): de 19 con alguna foto ya marcada se pasó a 33; quedan dos tablets Xiaomi que las tres tiendas no tienen. Todo se muestra para revisar. Nada se guarda hasta confirmar: ahí baja las fotos (`/fotos/traer`), guarda los textos y publica si se pidió. Lo que el dueño ya había escrito no se pisa. Con productos seleccionados (botón "📷 Buscar fotos" de la barra de seleccionados) trabaja sobre la selección: a los que ya tienen foto no les busca salvo que se marque "buscarles más", y ahí suma hasta completar las de siempre sin repetir las que hay (compara la huella de las guardadas, leídas por `/fotos/leer`). Si la selección supera la tanda, lo que falta queda seleccionado para seguir.
- **Fotos compartidas**: dos artículos que SE VEN igual usan las mismas fotos sin cargarlas dos veces —el 18 Pro Max con SIM y sin SIM, la MacBook con Ñ y sin Ñ, los AirPods 4 con y sin cancelación, WiFi o Cellular— siempre que sean del mismo color (`identidad` en `shared/fotos-guardadas.js`: el modelo sin lo que no cambia la foto). El sistema lo resuelve al armar cada producto (`fotosDe` → `fotosPrestadas`, con un índice que se rehace cuando cambia el mapa de fotos) y la ficha lo avisa; la tienda hace lo mismo entre los productos publicados al leerlos (`prestarFotos`). Las fotos propias de un producto mandan siempre.
- **Elegir de las guardadas** (ficha de un producto, sección Fotos; `shared/fotos-guardadas.js`): ofrece las fotos que ya están en Storage. Propone solas —ya marcadas— las del mismo modelo y color aunque se hayan guardado con otro nombre (`parecidoDeFoto`: "iphone-16-rosa" o "iphone-16-pink-sim-esim" para un iPhone 16 Pink), después las del mismo modelo en otro color, y abajo todas las demás con un buscador. Una foto es de una sola clave: al confirmar, la que no usa ningún otro producto se mueve (`clasificacion[archivo].clave`), y la que sí, se copia con `/fotos/traer` para que ese producto no la pierda.
- **Miniaturas parejas**: cada foto trae su propio margen blanco, así que en la tienda unos equipos se veían grandes y otros chicos. Al publicar, `asegurarCajasDeFotos()` mide la foto principal de lo que todavía no se midió (`cajaDeFoto`, `shared/calidad-foto.js`) y guarda `catalogo/fotos.cajas[archivo] = [x0, y0, x1, y1, proporción]`; el producto publicado lleva `fotoCaja` y la tienda agranda y centra solo la miniatura de la tarjeta (`ajusteDeMiniatura` → `--k`, `--dx`, `--dy` en el CSS). La página del producto muestra la foto entera. El bucket de Storage no manda cabeceras CORS, así que para medir el sistema pide la foto al Worker tienda (`GET /fotos/leer`, solo el dueño); si no contesta, se publica sin medir.
- **Quitar claves de un mapa de `config/{uid}`** (`catalogoAjustes`, `catalogoNotas`, `catalogoUnificados`…): con `updateDoc(cfgDoc, { campo: mapaEntero })`. `setDoc(..., { merge: true })` fusiona los mapas y la clave borrada vuelve.
- **Listas de precios** (`modulos/listas.js`, pantalla `listas`): un proveedor por pestaña, configurables en `conocimiento/{uid}.proveedores` (`{id, nombre, tipo: publico|costo, vence}`; sin eso, los tres de siempre `mdp`/`caba`/`prov`). Cada lista es un doc de `listas_precios` con `origen` = id del proveedor (más `proveedor` y `tipo`). La lógica de interpretar/editar/guardar sigue en `conocimiento.js`, parametrizada por `origen`, con ids `kb-<origen>-*`. Alimentan el catálogo (una fuente por proveedor); el bot ya no las lee: ve lo publicado en la tienda.
- **Bot de Instagram** (`server/services/ig-bot`, deploy en `workers/ig-bot`): prompt en `prompt.js`, guarda en `conversaciones`, cron de seguimiento cada hora. Ventana de 24 h de Meta: no cambiar. **Lo único que sabe de productos y precios es lo publicado en la tienda** (`catalogo/publico`, `bloqueCatalogo` en `prompt.js`; desde el 22/11/2026 no lee stock, inventario ni listas): un producto sin publicar no existe para el bot. Los apodos con que los clientes piden algo que en el catálogo tiene otro nombre ("cubito" o "base" = el Power Adapter) van en `bloqueComoLeDicen`, pegados al catálogo para que valgan también con el prompt editado desde el sistema. El link de un producto lo manda con la marca `[[LINK:n]]` (n = su lugar en `productosParaElBot`), que el Worker cambia por `…/tienda#p=id`; nunca en la primera respuesta de la charla (`expandirCanal` lo frena) y uno por respuesta. `prompt-bot.md` se regenera desde `SYSTEM_PROMPT`. **Cuando el dueño contesta a mano, el bot se corre de ese chat** (`anotarEco` lo deja en pausa con el motivo `PAUSA_EN_MANO`; `shared/pausa-bot.js`): esa pausa vence sola a las 12 h de su último mensaje —se mide contra el historial, sin campo propio, porque el bot solo puede escribir lo que le permite `firestore.rules`— y la del semáforo o la de "el bot prometió algo" siguen hasta que él las saque. Si contesta mientras la IA piensa, lo redactado se tira. Por eso todo lo que manda el bot (respuestas, retomar un chat, seguimientos del cron) se anota en el historial ANTES de salir: su eco tiene que reconocerse como propio (`esEcoPropio`) o pausaría el chat. **Valor de permutas** (tarjeta de la Base de conocimiento, `conocimiento.valorPermutas`): con esa lista cargada, `bloquePermutas` reemplaza la sección PERMUTAS del prompt y el bot pasa el aproximado aclarando que puede variar y que el valor final se define en el local; si el equipo no está en la lista o tiene una falla, manda a escribir al WhatsApp del local con fotos o a pasar. Sin lista sigue la regla de siempre (no dice números y deriva). La lista vive en la base y no en el código: el repositorio es público.
- **Facturador ARCA** (`server/services/facturador`): certificados cifrados con `CERT_MASTER_KEY`; leer `workers/facturador/README.md` antes de tocar. El historial (pestaña de la pantalla Facturador, `modulos/historial-arca.js`; la cuenta, pura, en `shared/historial-facturas.js`) lee `comprobantes`: suma solo lo autorizado en producción, por la fecha del comprobante, y las notas de crédito restan.

Cada Worker se despliega con `wrangler deploy` desde su carpeta. Sus `wrangler.toml` llevan `keep_vars = true` porque las variables viven en el panel; sin eso un deploy las borra. **No hagas `wrangler deploy` sin avisar.**

### Servicios externos

- **IA**: el browser llama a `configuracion.api.ia` (Worker `anthropic-proxy`, o `/api/ia` en Node) con `X-Firebase-Token` vía `workerHeaders()`. El proxy es transparente: modelo y parámetros se definen acá. **Leer la respuesta con `textoDeIA(data)`** (`modulos/reportes.js`), nunca `data.content[0].text`: el primer bloque suele ser `thinking`.
- **IA con otro proveedor**: `server/services/tienda/ia.js` (Worker tienda, `/ia/mejorar` y `/ia/texto`) usa la clave que esté cargada —DeepSeek, OpenAI, Gemini o Claude— y prueba una tras otra. Hoy es el respaldo de la IA del sistema; es la base para que cada local trabaje con su propia IA cuando el sistema se use en otros locales.
- `cfg.imeiWorker`: URL configurable para chequeo de IMEI (service IDs `0`, `81`, `4`, `55`).
- Sin red no arranca Firebase; las fuentes de Google son lo único que sigue viniendo por CDN.

## Otras notas

- `window.borrarTodo()` borra **todas** las colecciones del usuario. No lo llames ni lo uses de referencia para operaciones masivas.
- Al editar, preferí `Edit` con contexto único: hay muchos fragmentos repetidos entre vistas.
- Antes de un push, corré `npm run check` en local: es lo mismo que CI, y CI bloqueando el deploy es la única red de seguridad.
- Nunca subir `.env`, contraseñas ni certificados. `.env.example` documenta las variables.
