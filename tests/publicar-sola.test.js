import test from 'node:test';
import assert from 'node:assert/strict';
import { decidirPublicacionSola, esperaDe, selloDe, huellaDe, ESPERA_SEG, MAX_REPETIDAS, MAX_POR_HORA } from '../src/shared/publicar-sola.js';

const AHORA = Date.UTC(2026, 11, 4, 15, 0, 0);
// Todo en orden para publicar: activada, con cambios, datos confirmados y una tienda de 40 productos.
const base = { activa: true, esDuenio: true, hayPublicado: true, hayCambios: true, ocupada: false, confirmado: true, selloPropio: 'v2026.12.04-C', selloPublicado: 'v2026.12.04-C', productosAhora: 40, productosAntes: 40, propias: [], huella: 'a.1', ahora: AHORA };
const decide = cambios => { const d = decidirPublicacionSola({ ...base, ...cambios }); return [d.accion, d.motivo]; };

test('publica sola cuando hay cambios confirmados, y no cuando está apagada o al día', () => {
  assert.deepEqual(decide({}), ['publicar', '']);
  assert.deepEqual(decide({ activa: false }), ['nada', 'apagada']);
  assert.deepEqual(decide({ esDuenio: false }), ['nada', 'apagada']);
  assert.deepEqual(decide({ hayCambios: false }), ['nada', 'al-dia']);
  assert.deepEqual(decidirPublicacionSola(), { accion: 'nada', motivo: 'apagada', mensaje: '' });
  // La primera publicación es siempre a mano.
  assert.deepEqual(decide({ hayPublicado: false }), ['frenar', 'nunca-publicada']);
});

test('con datos sin confirmar por el servidor, o con otra publicación en curso, espera', () => {
  // Lo que hay en pantalla puede ser el caché de ayer, o un guardado que todavía no llegó.
  assert.deepEqual(decide({ confirmado: false }), ['esperar', 'sin-confirmar']);
  assert.deepEqual(decide({ ocupada: true }), ['esperar', 'publicando']);
  // Esperar va antes que frenar: con datos a medio cargar la tienda "vacía" no es un hecho.
  assert.deepEqual(decide({ confirmado: false, productosAhora: 0 }), ['esperar', 'sin-confirmar']);
  assert.equal(decidirPublicacionSola({ ...base, confirmado: false }).mensaje, '');
});

test('una tienda vacía o que pierde más de la mitad de los productos no se publica sola', () => {
  const vacia = decidirPublicacionSola({ ...base, productosAhora: 0 });
  assert.deepEqual([vacia.accion, vacia.motivo], ['frenar', 'vacia']);
  assert.match(vacia.mensaje, /quedaría vacía.*tocá Publicar/);
  const achique = decidirPublicacionSola({ ...base, productosAntes: 180, productosAhora: 31 });
  assert.deepEqual([achique.accion, achique.motivo], ['frenar', 'achique']);
  assert.match(achique.mensaje, /de 180 a 31 productos/);
  // Perder menos de la mitad es un cambio normal: se vendió algo, venció una lista chica.
  assert.deepEqual(decide({ productosAntes: 180, productosAhora: 95 }), ['publicar', '']);
  assert.deepEqual(decide({ productosAntes: 180, productosAhora: 89 }), ['frenar', 'achique']);
  // Con una tienda chica no hay "mitad" que valga: de 6 a 2 es vender cuatro equipos.
  assert.deepEqual(decide({ productosAntes: 6, productosAhora: 2 }), ['publicar', '']);
  // Crecer nunca frena.
  assert.deepEqual(decide({ productosAntes: 40, productosAhora: 400 }), ['publicar', '']);
});

test('un dispositivo con una versión más vieja que la que publicó último no publica encima', () => {
  const vieja = decidirPublicacionSola({ ...base, selloPropio: 'v2026.12.04-B', selloPublicado: 'v2026.12.04-C' });
  assert.deepEqual([vieja.accion, vieja.motivo], ['frenar', 'version-vieja']);
  assert.match(vieja.mensaje, /recargá la página/);
  assert.deepEqual(decide({ selloPropio: 'v2026.12.05-A', selloPublicado: 'v2026.12.04-C' }), ['publicar', '']);
  assert.deepEqual(decide({ selloPropio: 'v2027.01.02-A', selloPublicado: 'v2026.12.31-Z' }), ['publicar', '']);
  // Lo publicado antes de que existiera el sello (o con el botón de una versión anterior) no frena.
  assert.deepEqual(decide({ selloPublicado: '' }), ['publicar', '']);
  assert.deepEqual(decide({ selloPropio: '' }), ['publicar', '']);
});

test('si el mismo contenido se publica una y otra vez, hay otro dispositivo pisando: se frena', () => {
  const hace = min => AHORA - min * 60_000;
  const tres = Array.from({ length: MAX_REPETIDAS }, (_, i) => ({ cuando: hace(i + 1), huella: 'a.1' }));
  const d = decidirPublicacionSola({ ...base, propias: tres });
  assert.deepEqual([d.accion, d.motivo], ['frenar', 'repetida']);
  assert.match(d.mensaje, /Otro dispositivo/);
  // Publicar seguido contenidos distintos es trabajar: no frena.
  assert.deepEqual(decide({ propias: tres, huella: 'b.2' }), ['publicar', '']);
  assert.deepEqual(decide({ propias: tres.slice(1) }), ['publicar', '']);
  // Lo de hace más de diez minutos no cuenta.
  assert.deepEqual(decide({ propias: tres.map(p => ({ ...p, cuando: hace(11) })) }), ['publicar', '']);
  // Y un tope por hora, por si todo lo demás falla.
  const muchas = Array.from({ length: MAX_POR_HORA }, (_, i) => ({ cuando: hace(i * 0.9), huella: 'h' + i }));
  assert.deepEqual(decide({ propias: muchas }), ['frenar', 'demasiadas']);
  assert.deepEqual(decide({ propias: muchas.map(p => ({ ...p, cuando: hace(61) })) }), ['publicar', '']);
});

test('la espera, el sello y la huella', () => {
  assert.equal(esperaDe({}), ESPERA_SEG * 1000);
  assert.equal(esperaDe(null), ESPERA_SEG * 1000);
  assert.equal(esperaDe({ catalogoAutoEsperaSeg: 30 }), 30_000);
  assert.equal(esperaDe({ catalogoAutoEsperaSeg: '5' }), 5000);
  // Nunca menos de un segundo ni más de cinco minutos; lo que no es un número, la de siempre.
  assert.equal(esperaDe({ catalogoAutoEsperaSeg: 0.2 }), 1000);
  assert.equal(esperaDe({ catalogoAutoEsperaSeg: 99999 }), 300_000);
  assert.equal(esperaDe({ catalogoAutoEsperaSeg: 'ya' }), ESPERA_SEG * 1000);
  assert.equal(esperaDe({ catalogoAutoEsperaSeg: -4 }), ESPERA_SEG * 1000);

  assert.equal(selloDe('v2026.12.04-B · Node.js'), 'v2026.12.04-B');
  assert.equal(selloDe('MarplaCity'), '');
  assert.equal(selloDe(null), '');

  assert.equal(huellaDe('[{"id":"a"}]'), huellaDe('[{"id":"a"}]'));
  assert.notEqual(huellaDe('[{"id":"a"}]'), huellaDe('[{"id":"b"}]'));
  assert.notEqual(huellaDe('ab'), huellaDe('ba'));
  assert.match(huellaDe(''), /^[0-9a-f]+\.0$/);
});
