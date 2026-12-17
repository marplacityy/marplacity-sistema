import { test, expect } from '@playwright/test';
import { preparar, entrar, ir } from './ayudas.js';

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
    return lista.top - caja('#st-nombre').bottom < 8 && lista.bottom <= caja('.mobile-bar').top;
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
