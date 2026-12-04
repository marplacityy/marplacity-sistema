import { defineConfig, devices } from '@playwright/test';
import { SITIO_PUBLICO } from './src/shared/sitio.js';

// La copia de GitHub Pages se prueba bajo la misma ruta que tiene publicada.
const pages = 'http://127.0.0.1:3103' + new URL(SITIO_PUBLICO).pathname;

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  timeout: 30_000,
  retries: 0,
  reporter: 'list',
  // El navegador de prueba corre en la zona horaria del local. Sin esto, en el runner de
  // GitHub (UTC) las pruebas fallan entre las 21:00 y las 00:00 de Argentina: los datos
  // de prueba se fechan en Argentina y la app toma "hoy" del reloj del navegador.
  // En Windows usa el Chrome instalado; NAVEGADOR=msedge sirve en una PC que no lo tiene.
  use: { channel: process.platform === 'win32' ? process.env.NAVEGADOR || 'chrome' : undefined, timezoneId: 'America/Argentina/Buenos_Aires', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: [
    { command: 'npm run build:pages && node scripts/servidor-pages-pruebas.mjs', url: pages, timeout: 60_000, reuseExistingServer: false },
    { command: 'node server/index.js', url: 'http://127.0.0.1:3101/api/salud', env: { PORT: '3101', LOG_LEVEL: 'silent' }, reuseExistingServer: false },
    { command: 'npx vite build --mode prueba --outDir .runtime/pruebas && node scripts/servidor-pruebas.mjs', url: 'http://127.0.0.1:3102/api/salud', timeout: 60_000, reuseExistingServer: false },
  ],
  projects: [
    { name: 'pages', testMatch: 'pages.spec.js', use: { baseURL: pages } },
    // La tienda pública, como la ve un cliente desde el celular, sobre la copia de Pages.
    { name: 'tienda', testMatch: 'tienda.spec.js', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', baseURL: pages } },
    { name: 'produccion', testMatch: 'produccion.spec.js', use: { baseURL: 'http://127.0.0.1:3101' } },
    { name: 'escritorio', testMatch: 'flujos.spec.js', use: { baseURL: 'http://127.0.0.1:3102', viewport: { width: 1440, height: 1000 } } },
    { name: 'celular', testMatch: 'movil.spec.js', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', baseURL: 'http://127.0.0.1:3102' } },
  ],
});
