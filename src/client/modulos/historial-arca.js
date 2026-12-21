/** modulos/historial-arca: las facturas A y B emitidas por ARCA, con lo facturado y el IVA. */
import { contextoApp } from '../core/estado.js';
import { on } from '../../shared/seguridad.js';
import { filtrarComprobantes, mesDe, totalesDeComprobantes } from '../../shared/historial-facturas.js';
import { esc } from '../core/interfaz.js';
import { htmlComprobante } from './arca.js';

// Con centavos: son los importes que declara ARCA, no un aproximado.
const pesos = n => (n < 0 ? '-' : '') + '$ ' + Math.abs(Number(n) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numero = c => `${String(c.ptoVta).padStart(4, '0')}-${String(c.cbteNro).padStart(8, '0')}`;
const fecha = f => f ? `${f.slice(6, 8)}/${f.slice(4, 6)}/${f.slice(0, 4)}` : '—';

/** Los períodos que se pueden elegir: este mes siempre, y los meses y años con comprobantes. */
function pintarPeriodos() {
  const sel = document.getElementById('fah-periodo');
  const esteMes = contextoApp.today().slice(0, 7);
  const elegido = sel.options.length ? sel.value : esteMes;
  const meses = [...new Set([esteMes, ...contextoApp.comprobantes.filter(c => c.estado === 'emitida').map(mesDe).filter(Boolean)])].sort().reverse();
  const anios = [...new Set(meses.map(m => m.slice(0, 4)))];
  const opcion = (valor, texto) => `<option value="${esc(valor)}">${esc(texto)}</option>`;
  sel.innerHTML = meses.map(m => opcion(m, contextoApp.fmtMes(m) + (m === esteMes ? ' (este mes)' : ''))).join('')
    + anios.map(a => opcion(a, 'Todo ' + a)).join('') + opcion('', 'Todo el historial');
  sel.value = elegido;
  if (sel.selectedIndex < 0) sel.value = esteMes;
}

export function renderHistorialArca() {
  pintarPeriodos();
  const lista = filtrarComprobantes(contextoApp.comprobantes, {
    periodo: document.getElementById('fah-periodo').value,
    letra: document.getElementById('fah-letra').value
  });
  const t = totalesDeComprobantes(lista);
  const cuantas = x => `${x.facturas} factura${x.facturas === 1 ? '' : 's'}${x.notas ? ` · ${x.notas} nota${x.notas === 1 ? '' : 's'} de crédito` : ''}`;
  const caja = (id, etiqueta, valor, abajo) => `<div class="gf-summary-item" id="${id}"><div class="label">${etiqueta}</div><div class="val">${valor}</div><div class="label" style="margin:4px 0 0;">${abajo}</div></div>`;
  document.getElementById('fah-totales').innerHTML =
    caja('fah-total', 'Total facturado (con IVA)', pesos(t.total), cuantas(t))
    + caja('fah-iva', 'IVA facturado', pesos(t.iva), 'Sobre un neto de ' + pesos(t.neto))
    + caja('fah-a', 'Facturas A', pesos(t.A.total), `IVA ${pesos(t.A.iva)} · ${cuantas(t.A)}`)
    + caja('fah-b', 'Facturas B', pesos(t.B.total), `IVA ${pesos(t.B.iva)} · ${cuantas(t.B)}`);
  document.getElementById('fah-pruebas').innerHTML = t.pruebas ? `<div class="proveedor-alerta alerta-atencion" style="margin-bottom:12px;">🧪 Hay ${t.pruebas} comprobante${t.pruebas === 1 ? '' : 's'} de prueba en la lista: no tienen validez fiscal y no suman.</div>` : '';
  document.getElementById('fah-lista').innerHTML = lista.length ? `<div style="overflow-x:auto;"><table class="tkh-table">
    <thead><tr><th>Fecha</th><th>Comprobante</th><th>Cliente</th><th style="text-align:right;">Neto</th><th style="text-align:right;">IVA</th><th style="text-align:right;">Total</th><th></th></tr></thead>
    <tbody>${lista.map(c => {
    const signo = c.esNotaCredito ? -1 : 1;
    const importe = n => `<td style="text-align:right;white-space:nowrap;font-family:'DM Mono',monospace;">${pesos(signo * (n || 0))}</td>`;
    return `<tr>
      <td style="white-space:nowrap;">${esc(fecha(c.cbteFch))}</td>
      <td style="white-space:nowrap;"><b>${c.esNotaCredito ? 'Nota de crédito' : 'Factura'} ${esc(c.letra)}</b> ${esc(numero(c))}${c.entorno !== 'prod' ? ' · 🧪 prueba' : ''}${c.notaCredito ? '<div style="font-size:11px;color:var(--text3);">↩️ Revertida con nota de crédito</div>' : ''}</td>
      <td>${esc(c.cliente?.nombre || 'Consumidor Final')}</td>
      ${importe(c.impNeto)}${importe(c.impIVA)}${importe(c.impTotal)}
      <td><button class="btn-secondary" ${on('click', 'verComprobanteArca', c.id)}>Ver</button></td>
    </tr>`;
  }).join('')}</tbody></table></div>` : '<div class="home-empty">No hay facturas emitidas en este período.</div>';
}

export function inicializarHistorialArca() {
  window.renderHistorialArca = renderHistorialArca;
  window.facVista = function (vista) {
    const historial = vista === 'historial';
    document.getElementById('fac-vista-emitir').style.display = historial ? 'none' : '';
    document.getElementById('fac-vista-historial').style.display = historial ? '' : 'none';
    document.getElementById('fac-tab-emitir').classList.toggle('active', !historial);
    document.getElementById('fac-tab-historial').classList.toggle('active', historial);
    if (historial) renderHistorialArca();
  };
  /** El detalle, en el mismo modal de la factura de una venta. Desde acá solo se mira y se baja el PDF. */
  window.verComprobanteArca = function (id) {
    const c = contextoApp.comprobantes.find(x => x.id === id);
    if (!c) return;
    document.getElementById('fea-title').textContent = `${c.esNotaCredito ? 'Nota de crédito' : 'Factura'} ${c.letra} ${numero(c)}`;
    document.getElementById('fea-form').style.display = 'none';
    document.getElementById('fea-entorno').innerHTML = '';
    document.getElementById('fea-venta').innerHTML = `
      <div class="profit-row"><span class="profit-label">Fecha</span><span class="profit-val">${esc(fecha(c.cbteFch))}</span></div>
      ${(c.items || []).map(i => `<div class="profit-row"><span class="profit-label">${esc(i.descripcion || '')}</span><span class="profit-val">${esc(i.cantidad)} × ${pesos(i.precioUnitario)}</span></div>`).join('')}`;
    document.getElementById('fea-resultado').innerHTML = htmlComprobante(c, { conNotaCredito: false });
    document.getElementById('fea-modal').classList.add('open');
  };
}
