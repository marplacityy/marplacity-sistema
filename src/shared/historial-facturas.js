/**
 * El historial de comprobantes de ARCA y sus totales. Puro: no toca pantalla ni base.
 *
 * Suma solo lo que tiene valor fiscal: autorizado por ARCA y en producción. Una nota de
 * crédito RESTA, en el período de su propia fecha, que es como se declara. El período
 * sale de `cbteFch` (AAAAMMDD, la fecha del comprobante) y no de `emitidoEn`, que está en
 * UTC y a la noche ya es del día siguiente.
 */
const centavos = n => Math.round((Number(n) || 0) * 100);

export const mesDe = c => /^\d{8}$/.test(c.cbteFch || '') ? `${c.cbteFch.slice(0, 4)}-${c.cbteFch.slice(4, 6)}` : '';

/** `periodo` es '' (todo), 'AAAA' o 'AAAA-MM'; `letra`, '' (las dos), 'A' o 'B'. */
export function filtrarComprobantes(comprobantes, { periodo = '', letra = '' } = {}) {
  return (comprobantes || [])
    .filter(c => c.estado === 'emitida' && mesDe(c).startsWith(periodo) && (!letra || c.letra === letra))
    .sort((a, b) => (b.cbteFch || '').localeCompare(a.cbteFch || '') || (b.emitidoEn || '').localeCompare(a.emitidoEn || ''));
}

export function totalesDeComprobantes(comprobantes) {
  const cero = () => ({ facturas: 0, notas: 0, neto: 0, iva: 0, total: 0 });
  const r = { ...cero(), A: cero(), B: cero(), pruebas: 0 };
  for (const c of comprobantes || []) {
    if (c.estado !== 'emitida') continue;
    if (c.entorno !== 'prod') { r.pruebas++; continue; }
    const signo = c.esNotaCredito ? -1 : 1;
    for (const t of [r, r[c.letra]]) {
      if (!t) continue;
      t[c.esNotaCredito ? 'notas' : 'facturas']++;
      t.neto += signo * centavos(c.impNeto);
      t.iva += signo * centavos(c.impIVA);
      t.total += signo * centavos(c.impTotal);
    }
  }
  for (const t of [r, r.A, r.B]) for (const k of ['neto', 'iva', 'total']) t[k] /= 100;
  return r;
}
