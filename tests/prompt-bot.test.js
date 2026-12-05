// El prompt del bot de Instagram: lo que se le anexa con el catálogo publicado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { construirSystem } from '../server/services/ig-bot/prompt.js';

const catalogoCon = productos => ({ userId: 'u', categorias: ['Accesorios de carga', 'iPhone nuevos'], productos });
const textoDe = (catalogo, base) => construirSystem({ base, catalogo, urlCatalogo: 'https://tienda.test/' }).map(b => b.text).join('\n\n');

test('el bot sabe que "cubito" o "base" es el Power Adapter, y que el publicado es original', () => {
  const adaptador = { id: 'inv_1', tipo: 'accesorio', nombre: '20W Power Adapter', precioUSD: 40, condicion: 'nuevo', categoria: 'Accesorios de carga', descripcion: 'Cargador 20W Power Adapter, nuevo.' };
  const iphone = { id: 'stock_1', tipo: 'equipo', nombre: 'iPhone 17', gb: '256GB', color: 'Black', precioUSD: 900, condicion: 'nuevo', categoria: 'iPhone nuevos' };
  const texto = textoDe(catalogoCon([adaptador, iphone]));
  const renglon = texto.split('\n').find(l => l.startsWith('- "cubito"'));
  assert.ok(renglon, 'falta el renglón de cómo le dicen al cargador');
  assert.match(renglon, /"cubito", "base"/);
  assert.match(renglon, /Power Adapter/);
  assert.match(renglon, /Lo tenés publicado: 20W Power Adapter\. Es el original de Apple/);
  // Va con el catálogo, antes de la lista de productos, y el producto sigue en su renglón.
  assert.ok(texto.indexOf('CÓMO LE DICEN LOS CLIENTES') < texto.indexOf('### Accesorios de carga'));
  assert.match(texto, /1 \| 20W Power Adapter \| nuevo \| 40 usd \| en el local/);

  // Vale igual con el prompt editado desde el sistema: no depende del texto de las reglas.
  assert.match(textoDe(catalogoCon([adaptador]), 'Reglas escritas por el dueño.'), /Lo tenés publicado: 20W Power Adapter/);

  // Sin ningún Power Adapter publicado se explica qué es, pero no se promete nada.
  const sinAdaptador = textoDe(catalogoCon([iphone]));
  assert.match(sinAdaptador, /"cubito", "base"/);
  assert.doesNotMatch(sinAdaptador, /Lo tenés publicado|original de Apple/);
  // Y sin catálogo no hay nada que explicar.
  assert.doesNotMatch(textoDe(catalogoCon([])), /CÓMO LE DICEN/);
});
