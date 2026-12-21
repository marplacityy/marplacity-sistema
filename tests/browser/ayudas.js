import { expect } from '@playwright/test';

export async function preparar(page) {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  // Impide que una prueba le escriba al negocio o a un servicio externo.
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (/^\/api\/(facturador|tienda|instagram|ia)/.test(url.pathname)) {
      return route.fulfill({ json: { ok: true, entorno: 'HOMOLOGACION', certificado: {}, condiciones: [{ id: 5, desc: 'Consumidor Final' }], documentos: [{ id: 99, desc: 'Sin identificar' }], alicuotas: [{ id: 5, desc: '21%' }] } });
    }
    return route.continue();
  });
  page.on('dialog', dialog => dialog.accept());
  return errores;
}

export async function entrar(page) {
  await page.goto('/');
  await expect(page.locator('#login-screen')).toHaveClass(/show/);
  await page.locator('#login-email').fill('prueba@example.invalid');
  await page.locator('#login-pass').fill('solo-datos-ficticios');
  await page.locator('#login-pass').press('Enter');
  await expect(page.locator('#page-home')).toHaveClass(/active/);
  await expect(page.locator('#home-saludo')).not.toHaveText('Inicio');
}

export async function ir(page, nombre) {
  await page.evaluate(nombre => window.goTo(nombre), nombre);
  await expect(page.locator('#page-' + nombre)).toHaveClass(/active/);
}

export async function cargarComprobantes(page) {
  await page.evaluate(async () => {
    const d = window.__datosPrueba;
    const hoy = d.fecha.replaceAll('-', '');
    const base = { userId: 'usuario-prueba', estado: 'emitida', entorno: 'prod', ptoVta: 3, cbteFch: hoy, cae: '1', caeVto: hoy, cuit: '20000000001', items: [{ descripcion: 'Service', cantidad: 1, precioUnitario: 121000 }] };
    await d.cargar('comprobantes/a1', { ...base, letra: 'A', cbteTipo: 1, cbteNro: 7, cliente: { nombre: 'Empresa <b>SA</b>' }, impNeto: 100000, impIVA: 21000, impTotal: 121000, emitidoEn: '1' });
    await d.cargar('comprobantes/b1', { ...base, letra: 'B', cbteTipo: 6, cbteNro: 20, cliente: { nombre: 'Consumidor Final' }, impNeto: 1000.5, impIVA: 210.11, impTotal: 1210.61, emitidoEn: '2' });
    await d.cargar('comprobantes/b2', { ...base, letra: 'B', cbteTipo: 6, cbteNro: 21, cliente: { nombre: 'Beto' }, impNeto: 1000, impIVA: 210, impTotal: 1210, emitidoEn: '3', notaCredito: { ptoVta: 3, cbteNro: 1 } });
    await d.cargar('comprobantes/nc', { ...base, letra: 'B', cbteTipo: 8, cbteNro: 1, cliente: { nombre: 'Beto' }, esNotaCredito: true, impNeto: 1000, impIVA: 210, impTotal: 1210, emitidoEn: '4' });
    await d.cargar('comprobantes/rechazada', { ...base, letra: 'A', cbteTipo: 1, cbteNro: 8, estado: 'rechazada', impNeto: 5, impIVA: 5, impTotal: 10 });
    await d.cargar('comprobantes/vieja', { ...base, letra: 'A', cbteTipo: 1, cbteNro: 1, cbteFch: '20250110', cliente: { nombre: 'Vieja' }, impNeto: 100, impIVA: 21, impTotal: 121 });
  });
}
