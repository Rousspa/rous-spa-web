// Informes: servicios prestados, dinero, cancelaciones y clientas, por periodo.
import { sb, h, pintar, pedir, campo, fechaDe, fechaLarga, hora, hoy, instante, pesos, enVivo } from './comun.js';
import { sumarDias, lunesDe, diaSemana } from './rejilla.js';

const ESTADOS = { pendiente: 'Pendiente', confirmada: 'Confirmada', atendida: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No asistió' };
const PERIODOS = [['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes'], ['anio', 'Año'], ['rango', 'Fechas']];
let periodo = 'mes', ancla = hoy(), desde = hoy().slice(0, 8) + '01', hasta = hoy(), turno = 0;

const sumar = (lista, f) => lista.reduce((t, x) => t + f(x), 0);
const sumarMeses = (f, n) => { const d = new Date(f.slice(0, 7) + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7) + '-01'; };
// Primer día incluido y primer día que ya no entra.
function limites(p, a) {
  if (p === 'dia') return [a, sumarDias(a, 1)];
  if (p === 'semana') return [lunesDe(a), sumarDias(lunesDe(a), 7)];
  if (p === 'mes') return [sumarMeses(a, 0), sumarMeses(a, 1)];
  if (p === 'anio') return [`${a.slice(0, 4)}-01-01`, `${Number(a.slice(0, 4)) + 1}-01-01`];
  return [desde, sumarDias(hasta, 1)];
}
function anterior() {
  const [a, b] = limites(periodo, ancla);
  // Un mes, semana o año que va corriendo se compara con el mismo tramo del anterior.
  if (periodo !== 'rango' && a <= hoy() && hoy() < b) {
    const [pa, pb] = limites(periodo, sumarDias(a, -1));
    const fin = sumarDias(pa, Math.round((Date.parse(hoy()) - Date.parse(a)) / 864e5) + 1);
    return [pa, fin < pb ? fin : pb];
  }
  if (periodo === 'rango') {
    const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 864e5) + 1;
    return [sumarDias(desde, -dias), desde];
  }
  return limites(periodo, sumarDias(limites(periodo, ancla)[0], -1));
}

// Supabase entrega máximo 1000 filas por consulta.
export async function traerCitas(de, hastaSin) {
  const todas = [];
  for (;;) {
    let q = sb.from('citas').select('*, clientas(nombre, telefono), servicios(nombre), cita_extras(nombre, precio)');
    if (de) q = q.gte('inicia', instante(de, '00:00')).lt('inicia', instante(hastaSin, '00:00'));
    const parte = await pedir(q.order('inicia').order('id').range(todas.length, todas.length + 999));
    todas.push(...parte);
    if (parte.length < 1000) return todas;
  }
}

// Cada cita puede traer varios servicios: el principal vale el total menos los demás.
export const lineas = c => {
  const otros = (c.cita_extras ?? []).map(x => [x.nombre, x.precio ?? 0]);
  const extras = sumar(otros, x => x[1]);
  // Sin precio guardado, el servicio principal vale lo que se cobró.
  const principal = (c.precio ?? 0) - extras;
  return [[c.servicios.nombre, Math.max(0, principal > 0 ? principal : (c.cobrado ?? 0) - extras)], ...otros];
};

export function resumir(citas) {
  const de = e => citas.filter(c => c.estado === e);
  const atendidas = de('atendida'), canceladas = de('cancelada'), ausentes = de('no_asistio');
  const pagadas = atendidas.filter(c => c.cobrado != null);
  const servicios = new Map(), clientas = new Map();
  for (const c of citas) {
    const campo = { atendida: 'hechos', cancelada: 'cancelados', no_asistio: 'ausentes' }[c.estado] ?? 'agendados';
    for (const [nombre, precio] of lineas(c)) {
      const s = servicios.get(nombre) ?? { nombre, hechos: 0, valor: 0, cancelados: 0, ausentes: 0, agendados: 0 };
      s[campo]++;
      if (campo === 'hechos') s.valor += precio;
      servicios.set(nombre, s);
    }
    const q = clientas.get(c.clienta_id) ?? { nombre: c.clientas.nombre, visitas: 0, pagado: 0, fallas: 0 };
    if (c.estado === 'atendida') { q.visitas++; q.pagado += c.cobrado ?? 0; }
    if (c.estado === 'cancelada' || c.estado === 'no_asistio') q.fallas++;
    clientas.set(c.clienta_id, q);
  }
  return {
    total: citas.length,
    atendidas: atendidas.length, canceladas: canceladas.length, ausentes: ausentes.length,
    programadas: citas.length - atendidas.length - canceladas.length - ausentes.length,
    recibido: sumar(pagadas, c => c.cobrado),
    promedio: pagadas.length ? Math.round(sumar(pagadas, c => c.cobrado) / pagadas.length) : 0,
    sinPago: atendidas.length - pagadas.length,
    sinPrecio: atendidas.filter(c => c.cobrado == null && !c.precio).length,
    porCobrar: sumar(atendidas.filter(c => c.cobrado == null), c => c.precio ?? 0),
    perdido: sumar([...canceladas, ...ausentes], c => c.precio ?? 0),
    horas: Math.round(sumar(atendidas, c => Date.parse(c.termina) - Date.parse(c.inicia)) / 36e5 * 10) / 10,
    servicios: [...servicios.values()].sort((a, b) => b.valor - a.valor || b.hechos - a.hechos || a.nombre.localeCompare(b.nombre)),
    clientas: [...clientas.values()].filter(q => q.visitas).sort((a, b) => b.pagado - a.pagado || b.visitas - a.visitas),
    metodos: [...pagadas.reduce((m, c) => m.set(c.metodo_pago, (m.get(c.metodo_pago) ?? 0) + c.cobrado), new Map())].sort((a, b) => b[1] - a[1]),
    semana: [1, 2, 3, 4, 5, 6, 0].map(d => [d, atendidas.filter(c => diaSemana(fechaDe(c.inicia)) === d).length]),
  };
}

// Una fila por cita, para abrir en Excel. El apóstrofo evita que un texto se lea como fórmula.
export function descargarCsv(citas, nombre) {
  const celda = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; return `"${t.replaceAll('"', '""')}"`; };
  const filas = [['Fecha', 'Hora', 'Clienta', 'WhatsApp', 'Servicios', 'Estado', 'Valor', 'Pagado', 'Forma de pago'],
    ...citas.map(c => [fechaDe(c.inicia), hora(c.inicia), c.clientas.nombre, c.clientas.telefono, lineas(c).map(x => x[0]).join(' + '),
      ESTADOS[c.estado] ?? c.estado, c.precio, c.cobrado, c.metodo_pago])];
  const url = URL.createObjectURL(new Blob(['\uFEFF' + filas.map(f => f.map(celda).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: `${nombre}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const corta = f => new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(f + 'T12:00:00Z'));
function titulo([a, b]) {
  if (periodo === 'dia') return fechaLarga(a);
  if (periodo === 'mes') return new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(a + 'T12:00:00Z'));
  if (periodo === 'anio') return a.slice(0, 4);
  return `${corta(a)} a ${corta(sumarDias(b, -1))}`;
}
function cambio(ahora, antes) {
  if (!antes) return h('span', { className: 'suave' }, ahora ? 'Antes no hubo' : ' ');
  const p = Math.round((ahora - antes) / antes * 100);
  return h('span', { className: p < 0 ? 'baja' : 'sube' }, `${p < 0 ? '▼' : '▲'} ${Math.abs(p)}% vs. anterior`);
}
const dato = (etiqueta, valor, extra) => h('div', { className: 'tarjeta dato' }, h('span', { className: 'suave' }, etiqueta), h('strong', {}, valor), extra);
const barra = (parte, mayor) => { const b = h('div', { className: 'barra' }, h('i')); b.firstChild.style.width = `${mayor ? Math.round(parte / mayor * 100) : 0}%`; return b; };

export async function informes(metodos, sigueAbierta, sigue = () => true) {
  const pedido = ++turno;
  const rango = limites(periodo, ancla);
  const [citas, previas] = await Promise.all([traerCitas(...rango), traerCitas(...anterior())]);
  if (!sigueAbierta() || pedido !== turno || !sigue()) return; // llegó tarde
  const r = resumir(citas), antes = resumir(previas);
  const otra = () => informes(metodos, sigueAbierta);
  const ir = n => {
    const [a, b] = limites(periodo, ancla);
    ancla = n > 0 ? b : sumarDias(a, -1);
    otra();
  };
  const [ld, inDesde] = campo('Desde', { type: 'date', value: desde });
  const [lh, inHasta] = campo('Hasta', { type: 'date', value: hasta });
  const alCambiar = () => {
    if (!inDesde.value || !inHasta.value) return;
    [desde, hasta] = [inDesde.value, inHasta.value].sort();
    otra();
  };
  inDesde.onchange = inHasta.onchange = alCambiar;
  const mayor = Math.max(0, ...r.servicios.map(s => s.valor));
  const masDias = Math.max(0, ...r.semana.map(x => x[1]));
  const fallidas = citas.filter(c => c.estado === 'cancelada' || c.estado === 'no_asistio').reverse();
  const nombresDia = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

  pintar(h('h1', {}, 'Informes'),
    h('p', { className: 'solo-imprimir' }, `Periodo: ${titulo(rango)}`),
    h('div', { className: 'segmento cinco' }, PERIODOS.map(([v, t]) =>
      h('button', { type: 'button', 'aria-pressed': String(v === periodo), onclick: () => { periodo = v; ancla = hoy(); otra(); } }, t))),
    periodo === 'rango'
      ? h('div', { className: 'grid-horario' }, ld, lh)
      : h('div', { className: 'fila navegar' },
        h('button', { type: 'button', 'aria-label': 'Anterior', onclick: () => ir(-1) }, '‹'),
        h('strong', { className: 'crece' }, titulo(rango)),
        h('button', { type: 'button', 'aria-label': 'Siguiente', onclick: () => ir(1) }, '›')),
    h('div', { className: 'datos' },
      dato('Dinero recibido', pesos(r.recibido), cambio(r.recibido, antes.recibido)),
      dato('Citas atendidas', String(r.atendidas), cambio(r.atendidas, antes.atendidas)),
      dato('Promedio por cita', pesos(r.promedio), h('span', { className: 'suave' }, `${r.horas} horas trabajadas`)),
      dato('Por cobrar', pesos(r.porCobrar), h('span', { className: 'suave' }, `${r.sinPago} sin pago${r.sinPrecio ? `, ${r.sinPrecio} sin precio` : ''}`)),
      dato('Canceladas', String(r.canceladas), h('span', { className: 'suave' }, `de ${r.total} citas`)),
      dato('No asistieron', String(r.ausentes), h('span', { className: 'suave' }, `${pesos(r.perdido)} perdidos con canceladas`)),
      r.programadas > 0 && dato('Aún agendadas', String(r.programadas))),

    h('h2', {}, 'Por servicio'),
    r.servicios.length ? r.servicios.map(s => h('div', { className: 'tarjeta servicio-informe' },
      h('div', { className: 'cita-cabecera' }, h('strong', {}, s.nombre), h('strong', {}, pesos(s.valor))),
      barra(s.valor, mayor),
      h('span', { className: 'suave' }, [`Prestados: ${s.hechos}`, `Cancelados: ${s.cancelados}`,
        s.ausentes && `No asistieron: ${s.ausentes}`, s.agendados && `Agendados: ${s.agendados}`].filter(Boolean).join(' · '))))
      : h('p', { className: 'suave' }, 'No hay citas en este periodo.'),
    r.servicios.length > 0 && h('p', { className: 'suave' }, 'El valor por servicio es el precio de lo atendido. "Dinero recibido" es lo que anotaste al cobrar.'),

    r.metodos.length > 0 && [h('h2', {}, 'Formas de pago'), h('div', { className: 'tarjeta desglose' },
      r.metodos.map(([m, v]) => h('div', {}, h('span', {}, metodos[m] ?? m), h('span', {}, pesos(v)))))],

    r.clientas.length > 0 && [h('h2', {}, 'Mejores clientas'), h('div', { className: 'tarjeta desglose' },
      r.clientas.slice(0, 10).map(q => h('div', {},
        h('span', {}, `${q.nombre} (${q.visitas} visita${q.visitas === 1 ? '' : 's'}${q.fallas ? `, ${q.fallas} fallida${q.fallas === 1 ? '' : 's'}` : ''})`),
        h('span', {}, pesos(q.pagado)))))],

    r.atendidas > 0 && [h('h2', {}, 'Días más ocupados'), h('div', { className: 'tarjeta' },
      r.semana.map(([d, n]) => h('div', { className: 'fila-dia' }, h('span', {}, nombresDia[d]), barra(n, masDias), h('span', {}, String(n)))))],

    fallidas.length > 0 && h('details', {}, h('summary', {}, `Ver canceladas y no asistidas (${fallidas.length})`),
      h('div', { className: 'lista' }, fallidas.map(c => h('div', { className: 'tarjeta' },
        h('strong', {}, c.clientas.nombre),
        h('span', {}, `${fechaLarga(fechaDe(c.inicia))}, ${hora(c.inicia)} · ${lineas(c).map(x => x[0]).join(' + ')}`),
        h('span', { className: 'suave' }, ESTADOS[c.estado]))))),

    h('div', { className: 'fila no-imprimir' },
      h('button', { type: 'button', className: 'principal crece', disabled: !citas.length, onclick: () => descargarCsv(citas, `rous-spa-${rango[0]}-a-${sumarDias(rango[1], -1)}`) }, 'Descargar para Excel'),
      h('button', { type: 'button', className: 'crece', onclick: () => window.print() }, 'Imprimir o PDF')));
  enVivo(s => informes(metodos, sigueAbierta, s));
}
