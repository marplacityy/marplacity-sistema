/** core/sugerencias: un campo de texto con una lista desplegable para elegir.
 *
 *   conSugerencias('st-nombre', texto => [{ grupo: 'iPhone', opciones: ['iPhone 11', …] }])
 *
 * No es un <datalist>: en el celular casi no se ve, y no deja ordenar ni agrupar. Elegir es
 * opcional: lo que se escribe a mano queda como está. */
import { esc } from './interfaz.js';

export function conSugerencias(inputId, buscar) {
  const input = document.getElementById(inputId);
  const lista = document.createElement('div');
  lista.className = 'sugerencias';
  lista.id = inputId + '-sugerencias';
  lista.setAttribute('role', 'listbox');
  lista.setAttribute('aria-label', 'Sugerencias');
  lista.hidden = true;
  input.after(lista);
  input.parentElement.classList.add('con-sugerencias');
  input.autocomplete = 'off';
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': lista.id, 'aria-expanded': 'false' })) input.setAttribute(k, v);

  const opciones = () => [...lista.querySelectorAll('[role=option]')];
  let activa = -1;

  function marcar(i) {
    const ops = opciones();
    ops[activa]?.setAttribute('aria-selected', 'false');
    activa = i;
    if (!ops[i]) { input.removeAttribute('aria-activedescendant'); return; }
    ops[i].setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', ops[i].id);
    ops[i].scrollIntoView({ block: 'nearest' });
  }
  function cerrar() {
    lista.hidden = true;
    marcar(-1);
    input.setAttribute('aria-expanded', 'false');
  }
  function abrir() {
    let n = 0;
    const grupos = buscar(input.value);
    if (!grupos.length) { cerrar(); return; }
    lista.innerHTML = grupos.map(g => `<div role="group" aria-label="${esc(g.grupo)}"><div class="sug-grupo" aria-hidden="true">${esc(g.grupo)}</div>${
      g.opciones.map(o => `<div class="sug-op" role="option" id="${lista.id}-${n++}" aria-selected="false">${esc(o)}</div>`).join('')}</div>`).join('');
    activa = -1;
    input.removeAttribute('aria-activedescendant');
    // pegada al campo: en una fila de la grilla, su celda puede ser más alta que él
    lista.style.top = input.offsetTop + input.offsetHeight + 4 + 'px';
    lista.hidden = false;
    lista.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
    acomodar();
  }
  // Que la lista no quede tapada por el borde de la pantalla ni, en el celular, por el
  // teclado o la barra de abajo
  function acomodar() {
    if (lista.hidden) return;
    const v = window.visualViewport;
    const barra = document.querySelector('.mobile-bar')?.getBoundingClientRect();
    const piso = Math.min(v ? v.offsetTop + v.height : innerHeight, barra?.height ? barra.top : Infinity);
    const sobra = lista.getBoundingClientRect().bottom + 8 - piso;
    if (sobra > 0) window.scrollBy(0, Math.min(sobra, Math.max(0, input.getBoundingClientRect().top - 8)));
  }
  function elegir(op) {
    input.value = op.textContent;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    cerrar();
  }

  input.addEventListener('focus', abrir);
  input.addEventListener('click', () => { if (lista.hidden) abrir(); });
  input.addEventListener('input', abrir);
  input.addEventListener('blur', cerrar);
  window.visualViewport?.addEventListener('resize', acomodar);
  // Sin esto, tocar la lista o su barra le saca el foco al campo y la cierra antes de elegir
  lista.addEventListener('mousedown', e => e.preventDefault());
  lista.addEventListener('click', e => {
    const op = e.target.closest('[role=option]');
    if (op) elegir(op);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (lista.hidden) { abrir(); return; }
      const total = opciones().length;
      marcar(e.key === 'ArrowDown' ? (activa + 1) % total : activa <= 0 ? total - 1 : activa - 1);
    } else if (e.key === 'Enter' && !lista.hidden && activa >= 0) {
      e.preventDefault();
      elegir(opciones()[activa]);
    } else if (e.key === 'Escape') cerrar();
  });
}
