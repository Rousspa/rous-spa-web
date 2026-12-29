import { sb, h, app, pintar, pedir, aviso, arrancar, chip, campo, campoDinero, dinero, menuManosPies, desglose, calendario, selectorDeHora, fechaDe, fechaLarga, hora, hoy, instante, duracion, unaVez, enlaceWhatsApp, selectorPais, nombrePais, telefonoCompleto, pesos, enVivo } from './comun.js';
import { informes, traerCitas, descargarCsv } from './informes.js';
import { tarjetaAvisos } from './push.js';
import { rejilla, sumarDias, lunesDe, diaSemana } from './rejilla.js';

// El identificador es privado: se ve en el panel, nunca en mensajes a la clienta.
const identificador = c => c?.notas_clienta?.identificador ?? '';
const nombreAdmin = c => identificador(c) ? `${c.nombre} · ${identificador(c)}` : c.nombre;
// Búsqueda sin tildes ni mayúsculas, con las palabras en cualquier orden.
const plano = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const coincide = (c, q) => {
  const donde = plano(`${c.nombre} ${identificador(c)} ${c.correo ?? ''} ${c.telefono ?? ''} ${c.pais ? nombrePais(c.pais) : ''}`);
  return plano(q).split(/\s+/).every(p => donde.includes(p));
};
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
let dia = hoy();
let barra;
let navegacion = 0; // cambia con cada toque de pestaña, para descartar pantallas que llegan tarde
let citaAbierta = null, recordarAbierto = false; // lo que se conserva al actualizarse sola la agenda
let vista = 'dia';
try { vista = localStorage.getItem('vista') || 'dia'; } catch { /* sin almacenamiento */ }

async function inicio() {
  if (!(await pedir(sb.rpc('soy_admin')))) {
    quitarBarra();
    return pintar(h('div', { className: 'tarjeta' }, 'Esta cuenta no tiene permiso de administración.'),
      h('a', { href: 'index.html' }, 'Ir a la agenda de clientas'));
  }
  if (!barra?.isConnected) {
    barra = h('nav', { className: 'pestanas' }, Object.entries({ Agenda: agenda, Clientas: clientas, Caja: () => caja(), Informes: () => verInformes(), Ajustes: ajustes })
      .map(([t, f]) => h('button', { 'data-t': t, onclick: () => { enVivo(null); f(); } }, t)));
    document.body.append(barra);
    document.body.classList.add('con-pestanas');
  }
  await agenda();
}
const marcar = t => { navegacion++; for (const b of barra.children) b.setAttribute('aria-pressed', String(b.dataset.t === t)); };
const enPestana = t => barra?.isConnected && barra.querySelector(`[data-t="${t}"]`).getAttribute('aria-pressed') === 'true';
const quitarBarra = () => { barra?.remove(); document.body.classList.remove('con-pestanas'); };

const verInformes = () => { enVivo(null); marcar('Informes'); return informes(METODOS, () => enPestana('Informes')); };

// Para citas anotadas por error. Cancelar, en cambio, las deja contadas en los informes.
function botonEliminarCita(c, volver) {
  return h('button', { type: 'button', className: 'enlace-borrar', onclick: unaVez(async () => {
    const dinero = c.cobrado ? ` También salen ${pesos(c.cobrado)} de la Caja.` : '';
    if (!confirm(`¿Eliminar para siempre la cita de ${nombreAdmin(c.clientas)} del ${fechaLarga(fechaDe(c.inicia))}?${dinero} Úsalo solo si la anotaste por error.`)) return;
    await pedir(sb.rpc('borrar_citas', { p_cita: c.id }));
    aviso('Cita eliminada.');
    await volver();
  }) }, 'Eliminar esta cita');
}

async function agenda(sigue) {
  if (typeof sigue !== 'function') { sigue = () => true; citaAbierta = null; recordarAbierto = false; } // los botones pasan el evento
  marcar('Agenda');
  // 2 meses atrás y todo lo que viene.
  const [citas, bloqueos, horarios, cerrados] = await Promise.all([
    pedir(sb.from('citas').select(CAMPOS_CITA)
      .gte('inicia', new Date(Date.now() - 62 * 864e5).toISOString()).order('inicia')),
    pedir(sb.from('bloqueos').select('*').gte('termina', new Date(Date.now() - 62 * 864e5).toISOString()).order('inicia')),
    pedir(sb.from('horarios').select('*')),
    pedir(sb.from('dias_cerrados').select('fecha')),
  ]);
  if (!enPestana('Agenda') || !sigue()) return;
  const porConfirmar = citas.filter(c => c.estado === 'pendiente' && new Date(c.inicia) > new Date());
  const manana = fechaDe(Date.now() + 864e5);
  const porRecordar = citas.filter(c => ['pendiente', 'confirmada'].includes(c.estado) && fechaDe(c.inicia) === manana && !c.recordatorio_enviado_en);
  const zona = h('div', { className: 'lista' });
  const detalle = h('div', { className: 'lista' });
  const selector = h('div', { className: 'segmento tres' });
  const datos = { citas, bloqueos, horarios, cerrados: cerrados.map(x => x.fecha) };
  const dibujar = () => {
    selector.replaceChildren(...[['mes', 'Mes'], ['semana', 'Semana'], ['dia', 'Día']].map(([v, t]) =>
      h('button', { type: 'button', 'aria-pressed': String(v === vista), onclick: () => cambiarVista(v) }, t)));
    const abierta = vista !== 'mes' && citas.find(c => c.id === citaAbierta);
    detalle.replaceChildren(...(abierta ? [tarjetaCita(abierta, true)] : []));
    zona.replaceChildren(...(vista === 'mes' ? vistaMes() : vistaHoras()));
  };
  const cambiarVista = v => { vista = v; citaAbierta = null; try { localStorage.setItem('vista', v); } catch { /* da igual */ } dibujar(); };

  const delDia = () => {
    const suyas = citas.filter(c => fechaDe(c.inicia) === dia);
    return [h('h2', {}, fechaLarga(dia)),
      ...bloqueos.filter(b => fechaDe(b.inicia) === dia).map(b =>
        h('p', { className: 'suave' }, `Bloqueado de ${hora(b.inicia)} a ${hora(b.termina)}. ${b.motivo}`)),
      ...(suyas.length ? suyas.map(c => tarjetaCita(c)) : [h('p', { className: 'suave' }, 'Sin citas este día.')])];
  };

  function vistaMes() {
    const lista = h('div', { className: 'lista' }, delDia());
    const cuenta = new Map();
    for (const c of citas) if (c.estado !== 'cancelada') cuenta.set(fechaDe(c.inicia), (cuenta.get(fechaDe(c.inicia)) ?? 0) + 1);
    return [calendario({ elegido: dia, marcados: new Set(cuenta.keys()), cuenta,
      alElegir: f => { dia = f; lista.replaceChildren(...delDia()); } }), lista];
  }

  function vistaHoras() {
    const semana = vista === 'semana';
    const primero = semana ? lunesDe(dia) : dia;
    const dias = semana ? [0, 1, 2, 3, 4, 5, 6].map(n => sumarDias(primero, n)) : [dia];
    const corta = f => new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(f + 'T12:00:00Z'));
    const ir = n => { dia = sumarDias(dia, n); citaAbierta = null; dibujar(); };
    return [
      h('div', { className: 'fila navegar' },
        h('button', { type: 'button', 'aria-label': 'Anterior', onclick: () => ir(semana ? -7 : -1) }, '‹'),
        h('strong', { className: 'crece' }, semana ? `${corta(dias[0])} a ${corta(dias[6])}` : fechaLarga(dia)),
        h('button', { type: 'button', onclick: () => { dia = hoy(); dibujar(); } }, 'Hoy'),
        h('button', { type: 'button', 'aria-label': 'Siguiente', onclick: () => ir(semana ? 7 : 1) }, '›')),
      h('p', { className: 'suave' }, 'Toca una cita para verla. Para moverla, déjale el dedo encima y arrástrala. Toca un espacio libre para agendar.'),
      rejilla({ dias, ...datos, nombreDe: c => nombreAdmin(c.clientas),
        alTocarCita: c => { citaAbierta = c.id; detalle.replaceChildren(tarjetaCita(c, true)); detalle.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
        alTocarHueco: (f, t) => {
          if (confirm(`¿Agendar una cita el ${fechaLarga(f)} a las ${hora(instante(f, t))}?`)) { dia = f; nuevaCita({ horaFija: t }); }
        },
        alMover: moverArrastrando }),
    ];
  }

  async function moverArrastrando(c, iso) {
    if (!iso) return dibujar();
    const f = fechaDe(iso), t = new Date(Date.parse(iso) - 5 * 36e5).toISOString().slice(11, 16);
    const fin = Date.parse(iso) + (Date.parse(c.termina) - Date.parse(c.inicia));
    const tFin = new Date(fin - 5 * 36e5).toISOString().slice(11, 16);
    const enHorario = fechaDe(fin) === f && !datos.cerrados.includes(f) && horarios.some(x => x.dia_semana === diaSemana(f) && t >= x.abre.slice(0, 5) && tFin <= x.cierra.slice(0, 5))
      && !bloqueos.some(b => Date.parse(b.inicia) < fin && Date.parse(b.termina) > Date.parse(iso));
    if (!confirm(`¿Mover la cita de ${nombreAdmin(c.clientas)} al ${fechaLarga(f)} a las ${hora(iso)}?${c.estado === 'pendiente' ? ' Quedará confirmada.' : ''}${enHorario ? '' : ' Ojo: queda fuera de tu horario o en horas bloqueadas.'}`)) return dibujar();
    try { await pedir(sb.rpc('reprogramar_cita', { p_cita: c.id, p_inicia: iso })); }
    catch { return dibujar(); }
    aviso('Cita movida. Avísale a la clienta.');
    await agenda();
  }

  dibujar();
  pintar(
    h('div', { className: 'cabecera-seccion' },
      h('h1', {}, 'Agenda'),
      h('button', { className: 'principal', onclick: () => nuevaCita() }, '+ Nueva cita')),
    tarjetaAvisos('Recibe un aviso cuando alguien se registre o agende una cita.'),
    porConfirmar.length && h('details', { className: 'alerta-pendientes', open: true },
      h('summary', {}, `Por confirmar (${porConfirmar.length})`),
      h('div', { className: 'lista' }, porConfirmar.map(c => tarjetaCita(c, true)))),
    porRecordar.length && h('details', { className: 'alerta-pendientes', open: recordarAbierto, ontoggle: ev => { recordarAbierto = ev.target.open; } },
      h('summary', {}, `Recordar las de mañana (${porRecordar.length})`),
      h('div', { className: 'lista' }, porRecordar.map(c => tarjetaCita(c, true)))),
    selector, zona, detalle);
  enVivo(agenda);
}

const CAMPOS_CITA = '*, clientas(nombre, telefono, notas_clienta(identificador)), servicios(nombre), cita_extras(nombre)';
const CAMBIO = 'Esa cita cambió: puede que la clienta la haya cancelado. Revisa la agenda.';
const METODOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', nequi: 'Nequi', daviplata: 'Daviplata', 'bre-b': 'Bre-B', otro: 'Otro' };

// Precio de hoy para una cita que se guardó sin valor: el de la clienta o el estándar, más los extras.
async function precioDeHoy(c) {
  const [propio, servicio, extras] = await Promise.all([
    pedir(sb.from('precios_clienta').select('precio').eq('clienta_id', c.clienta_id).eq('servicio_id', c.servicio_id).maybeSingle()),
    pedir(sb.from('servicios').select('precio').eq('id', c.servicio_id).single()),
    pedir(sb.from('cita_extras').select('precio').eq('cita_id', c.id)),
  ]);
  return (propio?.precio ?? servicio.precio) + extras.reduce((t, x) => t + x.precio, 0);
}
const detalleServicio = c => [c.servicios.nombre, ...(c.cita_extras ?? []).map(x => x.nombre)].join(' + ');

// Marcar como atendida y anotar lo que pagó. Sirve también para corregir un pago.
async function cobrar(c, volver = agenda) {
  turnoCaja++;
  enVivo(null);
  const mia = ++navegacion;
  const sugerido = c.cobrado ?? (c.precio || await precioDeHoy(c));
  if (mia !== navegacion) return;
  const [lv, valor] = campoDinero('¿Cuánto pagó?', { value: sugerido === 0 && c.cobrado == null ? '' : sugerido });
  let metodo = c.metodo_pago ?? '';
  const opciones = h('div', { className: METODOS[metodo] && !['efectivo', 'transferencia', ''].includes(metodo) ? 'segmento tres' : 'segmento' });
  const dibujar = () => opciones.replaceChildren(...[...new Set(['efectivo', 'transferencia', c.metodo_pago].filter(Boolean))].map(v =>
    h('button', { type: 'button', 'aria-pressed': String(v === metodo), onclick: () => { metodo = v; dibujar(); } }, METODOS[v])));
  dibujar();
  let guardando = false; // un solo guardado a la vez entre los dos botones
  const guardarPago = async (cobrado, como) => {
    if (guardando) return;
    guardando = true;
    const antes = navegacion;
    // Si algo falla por la red, los botones vuelven a responder.
    try {
      const hechas = await pedir(sb.from('citas').update({ estado: 'atendida', cobrado, metodo_pago: como }).eq('id', c.id).neq('estado', 'cancelada').select('id'));
      aviso(!hechas.length ? CAMBIO : cobrado === null ? 'Cita terminada, sin pago todavía.' : 'Pago guardado en la caja.');
      if (antes !== navegacion) return; // ya se fue a otra pantalla mientras guardaba
      if (!hechas.length) await volver();
      else await ofrecerRetoque(c, volver);
    } finally { guardando = false; }
  };
  pintar(h('h1', {}, 'Terminar y cobrar'), h('p', {}, `${nombreAdmin(c.clientas)} · ${detalleServicio(c)}`),
    h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
      if (valor.value === '') return aviso('Escribe cuánto pagó.');
      if (!metodo) return aviso('Elige efectivo o transferencia.');
      await guardarPago(dinero(valor), metodo);
    }) }, lv, h('span', { className: 'suave' }, '¿Cómo pagó?'), opciones,
      h('button', { className: 'principal' }, 'Guardar en la caja'),
      h('button', { type: 'button', onclick: unaVez(() => guardarPago(null, null)) }, 'Todavía no ha pagado')),
    h('button', { onclick: volver }, 'Volver'));
}

async function ofrecerRetoque(c, volver) {
  enVivo(null);
  const mia = ++navegacion;
  const [ss, xs, horarios, cerrados] = await Promise.all([
    pedir(sb.from('servicios').select('id, nombre').eq('activo', true)),
    pedir(sb.from('extras').select('id, nombre').eq('activo', true)),
    pedir(sb.from('horarios').select('dia_semana')),
    pedir(sb.from('dias_cerrados').select('fecha')),
  ]);
  if (mia !== navegacion) return;
  const base = fechaDe(c.inicia);
  const nombres = (c.cita_extras ?? []).map(x => x.nombre);
  const extras = [...ss, ...xs].filter(x => nombres.includes(x.nombre)).map(x => x.id);
  const faltan = nombres.filter(n => ![...ss, ...xs].some(x => x.nombre === n));
  const sigueActivo = ss.some(x => x.id === c.servicio_id);
  const cerrado = f => cerrados.some(x => x.fecha === f) || !horarios.some(x => x.dia_semana === diaSemana(f));
  const caja = h('div', { className: 'lista' });
  const queda = h('p', { className: 'suave' });
  // El calendario de siempre, con las horas que de verdad están libres ese día.
  let elegido = dia; // la Agenda no cambia de día si se sale sin agendar
  const verDia = fecha => {
    elegido = fecha < hoy() ? hoy() : fecha;
    const contar = d => {
      const n = Math.round((Date.parse(d) - Date.parse(base)) / 864e5);
      queda.textContent = `${fechaLarga(d)}: ${n} días después de la cita del ${fechaLarga(base)}.`;
    };
    contar(elegido);
    caja.replaceChildren(formularioHora({ servicioId: c.servicio_id, extras, clientaId: c.clienta_id, textoBoton: 'Agendar retoque',
      inicial: elegido, cerrado, alElegirDia: d => { if (d) { elegido = d; contar(d); } },
      guardar: iso => pedir(sb.rpc('reservar_cita', { p_servicio: c.servicio_id, p_inicia: iso, p_clienta: c.clienta_id, ...(extras.length ? { p_extras: extras } : {}) })) }));
  };
  const en = (n, texto) => h('button', { type: 'button', className: 'crece', onclick: () => verDia(sumarDias(base, n)) }, texto);
  const [ld, dias] = campo('Otra cantidad de días', { type: 'number', inputMode: 'numeric', min: 1, max: 365, placeholder: 'Ej.: 25' });
  if (sigueActivo) verDia(sumarDias(base, 15));
  const otroServicio = () => { dia = elegido; nuevaCita({ clientaId: c.clienta_id, servicioId: c.servicio_id, ademas: nombres }); };
  if (!sigueActivo) return pintar(h('h1', {}, '¿Agendamos el retoque?'), h('p', {}, `${nombreAdmin(c.clientas)} · ${detalleServicio(c)}`),
    h('p', { className: 'tarjeta' }, `${c.servicios.nombre} ya no está disponible en Ajustes. Escoge otro servicio.`),
    h('button', { className: 'principal', onclick: () => { dia = sumarDias(base, 15); nuevaCita({ clientaId: c.clienta_id }); } }, 'Escoger servicio'),
    h('button', { onclick: volver }, 'Ahora no'));
  pintar(h('h1', {}, '¿Agendamos el retoque?'), h('p', {}, `${nombreAdmin(c.clientas)} · ${detalleServicio(c)}`),
    faltan.length && h('p', { className: 'tarjeta' }, `Ya no está disponible: ${faltan.join(', ')}. El retoque se agenda sin eso.`),
    h('div', { className: 'fila' }, en(15, 'En 15 días'), en(21, 'En 21 días'), en(30, 'En 1 mes')),
    h('form', { className: 'fila', noValidate: true, onsubmit: ev => {
      ev.preventDefault();
      const n = Math.round(Number(dias.value));
      if (!(n >= 1 && n <= 365)) return aviso('Escribe cuántos días.');
      dias.blur();
      verDia(sumarDias(base, n));
    } }, h('div', { className: 'crece' }, ld), h('button', { style: 'align-self:flex-end' }, 'Ver ese día')),
    queda, caja,
    h('button', { type: 'button', onclick: otroServicio }, 'Cambiar el servicio'),
    h('button', { onclick: volver }, 'Ahora no'));
}

const ESTADOS_ADMIN = { pendiente: ['Pendiente', 'pendiente'], confirmada: ['Confirmada', 'ok'], cancelada: ['Cancelada', 'cancelada'], atendida: ['Atendida', 'atendida'], no_asistio: ['No asistió', 'cancelada'] };

// Abre WhatsApp con el mensaje escrito y deja anotado que ya se recordó.
function enlaceRecordatorio(c) {
  const texto = `Hola ${c.clientas.nombre}, te recordamos tu cita en Rous Spa: ${fechaLarga(fechaDe(c.inicia))} a las ${hora(c.inicia)} (${detalleServicio(c)}). Si necesitas cambiarla, avísanos.`;
  const url = enlaceWhatsApp(c.clientas.telefono, texto);
  return url && h('a', { className: 'link-wa', href: url, target: '_blank', rel: 'noopener', onclick: async () => {
    await pedir(sb.from('citas').update({ recordatorio_enviado_en: new Date().toISOString() }).eq('id', c.id));
    await agenda();
  } }, c.recordatorio_enviado_en ? 'Recordar otra vez' : 'Recordar por WhatsApp');
}

function tarjetaCita(c, conFecha = false) {
  const estado = async e => {
    const hechas = await pedir(sb.from('citas').update({ estado: e }).eq('id', c.id).in('estado', ['pendiente', 'confirmada']).select('id'));
    if (!hechas.length) aviso(CAMBIO);
    await agenda();
  };
  const activa = c.estado === 'pendiente' || c.estado === 'confirmada';
  const wa = enlaceWhatsApp(c.clientas.telefono);
  const [etiqueta, clase] = ESTADOS_ADMIN[c.estado] || [c.estado, ''];
  const futura = activa && new Date(c.inicia) > new Date();
  return h('div', { className: `tarjeta tarjeta-cita estado-${c.estado}` },
    h('div', { className: 'cita-cabecera' },
      h('strong', { className: 'cita-hora' }, `${conFecha ? fechaLarga(fechaDe(c.inicia)) + ', ' : ''}${hora(c.inicia)} a ${hora(c.termina)}`),
      h('span', { className: `insignia ${clase}` }, etiqueta)),
    h('span', { className: 'cita-detalle' }, `${nombreAdmin(c.clientas)} · ${detalleServicio(c)}`),
    c.estado === 'atendida' && h('span', { className: 'suave' }, c.cobrado != null ? `Pagó ${pesos(c.cobrado)} (${METODOS[c.metodo_pago]})` : 'Sin pago registrado'),
    c.estado === 'atendida' && h('div', { className: 'fila' },
      h('button', { className: 'crece', onclick: () => cobrar(c) }, c.cobrado != null ? 'Cambiar pago' : 'Registrar pago'),
      h('button', { className: 'crece', onclick: () => ofrecerRetoque(c, agenda) }, 'Agendar retoque')),
    futura ? enlaceRecordatorio(c) : wa && h('a', { className: 'link-wa', href: wa, target: '_blank', rel: 'noopener' }, 'WhatsApp'),
    futura && c.recordatorio_enviado_en && h('span', { className: 'suave' }, 'Ya le abriste el recordatorio.'),
    activa && h('div', { className: 'fila' },
      c.estado === 'pendiente' && h('button', { className: 'principal crece', onclick: unaVez(() => estado('confirmada')) }, 'Confirmar'),
      fechaDe(c.inicia) <= hoy() && h('button', { className: 'crece', onclick: () => cobrar(c) }, 'Terminar y cobrar'),
      !futura && h('button', { className: 'crece', onclick: unaVez(async () => {
        if (confirm(`¿Marcar que ${nombreAdmin(c.clientas)} no asistió?`)) await estado('no_asistio');
      }) }, 'No asistió'),
      h('button', { className: 'crece', onclick: () => cambiarServicios(c) }, 'Cambiar servicios'),
      h('button', { className: 'crece', onclick: () => mover(c) }, 'Reprogramar'),
      h('button', { className: 'crece peligro-suave', onclick: unaVez(async () => {
        if (!confirm(`¿Cancelar la cita de ${nombreAdmin(c.clientas)}?`)) return;
        await pedir(sb.rpc('cancelar_cita', { p_cita: c.id })); await agenda();
      }) }, 'Cancelar')),
    botonEliminarCita(c, agenda));
}

// Hora sugerida (según horarios) u hora manual, para excepciones.
function formularioHora({ servicioId, extras, clientaId, ignorar, textoBoton, guardar, inicial = dia, horaFija = '', alElegirDia, cerrado }) {
  let elegida = null;
  const [lf, f] = campo('Fecha', { type: 'date', value: inicial });
  let primeraCarga = !!horaFija; // no cambiar la fecha que se tocó en el calendario
  const [lh, t] = campo('Hora', { type: 'time', step: 300, value: horaFija });
  const otra = h('details', { open: !!horaFija }, h('summary', {}, 'Poner cualquier otra hora (solo tú)'), h('div', { className: 'tarjeta' }, lf, lh));
  const sugeridas =
    selectorDeHora({ servicioId, extras, clientaId, ignorar, inicial, cerrado,
      alCambiarDia: d => { if (!primeraCarga) { f.value = d; t.value = ''; alElegirDia?.(d, ''); } primeraCarga = false; },
      alElegir: iso => { elegida = iso; if (iso) { f.value = fechaDe(iso); t.value = ''; otra.open = false; alElegirDia?.(f.value, ''); } } });
  t.addEventListener('change', () => alElegirDia?.(f.value, t.value));
  f.addEventListener('change', () => {
    elegida = null; // la hora sugerida era de otro día
    for (const b of sugeridas.querySelectorAll('.chip')) b.setAttribute('aria-pressed', 'false');
    alElegirDia?.(f.value, t.value);
  });
  // Si se tocó un espacio libre, la fecha y la hora van arriba, listas para agendar.
  return h('div', { className: 'lista' },
    horaFija ? [otra, sugeridas] : [sugeridas, otra],
    h('button', { className: 'principal', onclick: async ev => {
      const iso = t.value && f.value ? instante(f.value, t.value) : elegida;
      if (!iso) return aviso('Elige una hora.');
      const boton = ev.currentTarget;
      boton.disabled = true;
      const mia = navegacion;
      try {
        await guardar(iso);
        aviso('Cita guardada.');
        if (mia !== navegacion) return; // ya se fue a otra pantalla mientras guardaba
        dia = fechaDe(iso);
        await agenda();
      }
      finally { boton.disabled = false; }
    } }, textoBoton));
}

// Cambia los servicios de una cita ya agendada: recalcula tiempo y valor, y revisa que quepa.
async function cambiarServicios(c) {
  enVivo(null);
  const mia = ++navegacion;
  const de = tabla => pedir(sb.from(tabla).select('*').eq('clienta_id', c.clienta_id));
  const [ss, xs, propios, tiempos, horarios, cerrados] = await Promise.all([
    pedir(sb.from('servicios').select('*').eq('activo', true).order('orden').order('nombre')),
    pedir(sb.from('extras').select('*').eq('activo', true).order('nombre')),
    de('precios_clienta'), de('tiempos_clienta'),
    pedir(sb.from('horarios').select('*')),
    pedir(sb.from('dias_cerrados').select('fecha')),
  ]);
  if (mia !== navegacion) return;
  const minutosDe = s => tiempos.find(t => t.servicio_id === s.id)?.minutos ?? s.minutos_base;
  const precioDe = s => propios.find(p => p.servicio_id === s.id)?.precio ?? s.precio;
  const antes = (c.cita_extras ?? []).map(x => x.nombre);
  const faltan = antes.filter(n => ![...ss, ...xs].some(x => x.nombre === n));
  if (!ss.some(s => s.id === c.servicio_id)) faltan.unshift(c.servicios.nombre);
  let elegidos = [...ss.filter(s => s.id === c.servicio_id), ...ss.filter(s => antes.includes(s.nombre) && s.id !== c.servicio_id)].map(s => s.id);
  const con = new Set(xs.filter(x => antes.includes(x.nombre)).map(x => x.id));
  const original = [...elegidos, ...con].sort().join();

  const [lf, fecha] = campo('Fecha', { type: 'date', value: fechaDe(c.inicia) });
  const [lh, t] = campo('Hora', { type: 'time', step: 300, value: new Date(Date.parse(c.inicia) - 5 * 36e5).toISOString().slice(11, 16) });
  const resumen = h('div', { className: 'lista' });
  const avisos = h('div', { className: 'lista' });
  const guardar = h('button', { type: 'button', className: 'principal' }, 'Guardar cambios');
  const minutos = () => ss.filter(s => elegidos.includes(s.id)).reduce((n, s) => n + minutosDe(s), 0)
    + xs.filter(x => con.has(x.id)).reduce((n, x) => n + x.minutos, 0);

  // Las citas y bloqueos del día escogido, para saber si el nuevo tiempo cabe.
  let delDia = { fecha: '', citas: [], bloqueos: [] }, turno = 0;
  let choque = false, fuera = false;
  const revisar = async () => {
    const mio = ++turno, f = fecha.value, dura = minutos();
    guardar.disabled = true;
    avisos.replaceChildren();
    if (!f || !t.value || !elegidos.length) return;
    if (delDia.fecha !== f) {
      const desde = instante(f, '00:00'), hasta = instante(sumarDias(f, 1), '00:00');
      const entre = (tabla, campos) => pedir(sb.from(tabla).select(campos).lt('inicia', hasta).gt('termina', desde));
      const [citas, bloqueos] = await Promise.all([entre('citas', 'id, inicia, termina, estado, clientas(nombre)'), entre('bloqueos', '*')]);
      if (mio !== turno) return;
      delDia = { fecha: f, citas: citas.filter(x => x.id !== c.id && !['cancelada', 'no_asistio'].includes(x.estado)), bloqueos };
    }
    const cruza = (x, ini, fin) => Date.parse(x.inicia) < fin && Date.parse(x.termina) > ini;
    const turnos = cerrados.some(x => x.fecha === f) ? [] : horarios.filter(x => x.dia_semana === diaSemana(f));
    const enTurno = ini => turnos.some(x => ini >= Date.parse(instante(f, x.abre)) && ini + dura * 6e4 <= Date.parse(instante(f, x.cierra)));
    const libre = ini => !delDia.citas.some(x => cruza(x, ini, ini + dura * 6e4));
    const sinBloqueo = ini => !delDia.bloqueos.some(x => cruza(x, ini, ini + dura * 6e4));
    const ini = Date.parse(instante(f, t.value)), fin = ini + dura * 6e4;
    const otra = delDia.citas.find(x => cruza(x, ini, fin));
    choque = !!otra;
    fuera = !enTurno(ini) || !sinBloqueo(ini);
    guardar.disabled = choque;
    if (!choque && !fuera) return avisos.replaceChildren(h('p', { className: 'suave' }, `Cabe bien: de ${hora(new Date(ini))} a ${hora(new Date(fin))}.`));
    // Horas de ese día en las que sí cabe: apertura de cada turno y horas en punto.
    const opciones = [...new Set(turnos.flatMap(x => {
      const abre = Date.parse(instante(f, x.abre)), lista = [abre];
      for (let h24 = Number(x.abre.slice(0, 2)) + 1; h24 < 24; h24++) lista.push(Date.parse(instante(f, `${String(h24).padStart(2, '0')}:00`)));
      return lista;
    }))].filter(o => o > Date.now() && enTurno(o) && libre(o) && sinBloqueo(o)).sort((a, b) => a - b);
    avisos.replaceChildren(
      h('p', { className: 'tarjeta' }, choque
        ? `Con ${duracion(dura)} se cruza con la cita de ${otra.clientas?.nombre ?? 'otra clienta'} (${hora(otra.inicia)} a ${hora(otra.termina)}). Cambia la hora.`
        : `Ojo: de ${hora(new Date(ini))} a ${hora(new Date(fin))} queda fuera de tu horario o en horas bloqueadas. Puedes guardarla así o moverla.`),
      h('span', { className: 'suave' }, opciones.length ? 'Horas de ese día en las que sí cabe:' : 'Ese día no hay un espacio libre para ese tiempo. Prueba otra fecha.'),
      h('div', { className: 'grid-horas' }, opciones.map(o => chip(hora(new Date(o)), false, () => {
        t.value = new Date(o - 5 * 36e5).toISOString().slice(11, 16); revisar();
      }))));
  };
  const cambiar = () => {
    const lineas = [...ss.filter(s => elegidos.includes(s.id)).map(s => [s.nombre, precioDe(s)]), ...xs.filter(x => con.has(x.id)).map(x => [x.nombre, x.precio])];
    resumen.replaceChildren(...(elegidos.length
      ? [desglose(lineas), h('p', { className: 'suave' }, `La cita pasa a durar ${duracion(minutos())}.`)]
      : [h('p', { className: 'suave' }, 'Toca Manos o Pies y escoge al menos un servicio.')]));
    revisar();
  };
  const extras = h('div', { className: 'fila' });
  const pintarExtras = () => extras.replaceChildren(...xs.map(x => chip(`+ ${x.nombre}`, con.has(x.id), () => {
    if (!con.delete(x.id)) con.add(x.id);
    pintarExtras();
    cambiar();
  })));
  for (const e of [fecha, t]) e.addEventListener('change', revisar);

  guardar.addEventListener('click', unaVez(async () => {
    const iso = instante(fecha.value, t.value), movida = Date.parse(iso) !== Date.parse(c.inicia);
    if (!movida && !faltan.length && [...elegidos, ...con].sort().join() === original) return aviso('No has cambiado nada.');
    if (fuera && !confirm('La cita queda fuera de tu horario o en horas bloqueadas. ¿Guardar así?')) return;
    const [principal, ...otros] = elegidos;
    const antesDe = navegacion;
    guardar.disabled = true;
    const r = await pedir(sb.rpc('cambiar_servicios_cita', { p_cita: c.id, p_servicio: principal, p_extras: [...otros, ...con], p_inicia: iso }));
    aviso('Cita actualizada.');
    if (antesDe !== navegacion) return;
    dia = fecha.value;
    // Sin notificaciones activadas, se le puede contar por WhatsApp.
    const nombres = [...ss.filter(s => elegidos.includes(s.id)), ...xs.filter(x => con.has(x.id))].map(x => x.nombre).join(' + ');
    const wa = !r?.push && enlaceWhatsApp(c.clientas.telefono,
      `Hola ${c.clientas.nombre}, actualizamos tu cita: ${fechaLarga(fecha.value)} a las ${hora(iso)} (${nombres})${r?.precio ? `. Valor aproximado ${pesos(r.precio)}` : ''}.`);
    if (!wa || Date.parse(iso) < Date.now()) return agenda();
    pintar(h('h1', {}, 'Cita actualizada'), h('p', {}, `${nombreAdmin(c.clientas)} no tiene las notificaciones activadas.`),
      h('a', { className: 'boton', href: wa, target: '_blank', rel: 'noopener' }, 'Avisarle por WhatsApp'),
      h('button', { className: 'principal', onclick: agenda }, 'Listo'));
  }));

  pintarExtras();
  pintar(h('h1', {}, 'Cambiar servicios'), h('p', {}, `${nombreAdmin(c.clientas)} · ${fechaLarga(fechaDe(c.inicia))}, ${hora(c.inicia)}`),
    h('p', { className: 'suave' }, `Ahora: ${detalleServicio(c)}${c.precio ? ` · ${pesos(c.precio)}` : ''} · ${duracion(Math.round((Date.parse(c.termina) - Date.parse(c.inicia)) / 6e4))}`),
    faltan.length && h('p', { className: 'tarjeta' }, `Ya no está disponible: ${faltan.join(', ')}. Escoge de nuevo.`),
    menuManosPies({ servicios: ss, elegidos, alCambiar: ids => { elegidos = ids; cambiar(); },
      detalle: s => h('span', { className: 'duracion' }, duracion(minutosDe(s))) }),
    extras, resumen, h('div', { className: 'tarjeta' }, lf, lh), avisos,
    h('p', { className: 'suave' }, 'Al guardar queda confirmada y a la clienta le llega un aviso.'),
    guardar, h('button', { onclick: agenda }, 'Volver'));
  cambiar();
}

function mover(c) {
  navegacion++;
  pintar(h('h1', {}, 'Reprogramar'), h('p', {}, `${nombreAdmin(c.clientas)} · ${detalleServicio(c)}`),
    formularioHora({ servicioId: c.servicio_id, clientaId: c.clienta_id, ignorar: c.id, textoBoton: 'Guardar cambio', inicial: fechaDe(c.inicia),
      guardar: iso => pedir(sb.rpc('reprogramar_cita', { p_cita: c.id, p_inicia: iso })) }),
    h('button', { onclick: agenda }, 'Volver'));
}

async function nuevaCita({ horaFija = '', clientaId = null, servicioId = null, ademas = [] } = {}) {
  marcar('Agenda');
  enVivo(null);
  const mia = navegacion;
  const [cs, ss, xs, recientes] = await Promise.all([
    pedir(sb.from('clientas').select('id, nombre, telefono, notas_clienta(identificador)').eq('activa', true).order('nombre')),
    pedir(sb.from('servicios').select('*').eq('activo', true).order('orden').order('nombre')),
    pedir(sb.from('extras').select('*').eq('activo', true).order('nombre')),
    pedir(sb.from('citas').select('clienta_id, servicio_id').order('inicia', { ascending: false }).limit(60)),
  ]);
  if (mia !== navegacion) return; // ya se fue a otra pestaña
  if (!ss.length) return aviso('No hay servicios disponibles. Actívalos en Ajustes.');
  let elegida = null;
  let suyos = new Map(); // lo que se demora ESA clienta, para el menú
  const [lc, buscar] = campo('Clienta', { type: 'search', placeholder: 'Escribe el nombre o identificador' });
  const resultados = h('div', { className: 'lista' });
  const buscarClienta = () => {
    const q = buscar.value.trim();
    if (elegida) {
      return resultados.replaceChildren(h('div', { className: 'tarjeta fila-tarjeta' },
        h('strong', { className: 'crece' }, nombreAdmin(elegida)),
        h('button', { type: 'button', onclick: () => elegir(null) }, 'Cambiar')));
    }
    // Sin escribir nada, se ofrecen las últimas clientas atendidas.
    const ultimas = [...new Set(recientes.map(r => r.clienta_id))].map(id => cs.find(x => x.id === id)).filter(Boolean).slice(0, 6);
    const halladas = q ? cs.filter(x => coincide(x, q)) : ultimas;
    resultados.replaceChildren(...halladas.slice(0, 8).map(x =>
      h('button', { type: 'button', className: 'tarjeta opcion-clienta', onclick: () => elegir(x) },
        h('strong', {}, nombreAdmin(x)), h('span', { className: 'suave' }, x.telefono))),
      ...(q && !halladas.length ? [h('p', { className: 'suave' }, 'No hay clientas con ese nombre.')] : []),
      ...(halladas.length > 8 ? [h('p', { className: 'suave' }, `Hay ${halladas.length}. Escribe más para afinar.`)] : []),
      h('button', { type: 'button', onclick: () => clientaRapida(q) }, '+ Clienta nueva'));
  };
  const elegir = async x => {
    if (elegida && elegida !== x) { elegidos = []; con.clear(); } // otra clienta: no hereda lo escogido
    elegida = x;
    lc.hidden = !!x;
    if (!x) buscar.value = '';
    // Se propone el último servicio de esa clienta.
    const ultimo = x && recientes.find(r => r.clienta_id === x.id)?.servicio_id;
    if (ultimo && !elegidos.length && ss.some(v => v.id === ultimo)) elegidos = [ultimo];
    buscarClienta();
    // Primero sus tiempos, para que el menú no cambie ni se cierre mientras se está escogiendo.
    menu.replaceChildren(h('p', { className: 'suave' }, 'Cargando sus tiempos…'));
    zona.replaceChildren();
    let filas = [];
    if (x) try { filas = await pedir(sb.from('tiempos_clienta').select('*').eq('clienta_id', x.id)); } catch { /* pedir ya avisó */ }
    if (elegida !== x) return;
    suyos = new Map(filas.map(t => [t.servicio_id, t.minutos]));
    pintarServicios();
    cambiar();
  };
  function clientaRapida(sugerido) {
    const [ln, n] = campo('Nombre', { value: sugerido, required: true, maxLength: 120 });
    const [lt, t] = campo('WhatsApp', { type: 'tel', maxLength: 24 });
    const [li, i] = campo('Identificador (solo tú lo ves)', { maxLength: 60 });
    let nueva; // si falla el identificador, al reintentar no se crea otra
    resultados.replaceChildren(h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
      if (!n.value.trim()) return aviso('Escribe el nombre.');
      const datos = { nombre: n.value.trim(), telefono: telefonoCompleto('CO', t.value), perfilada: true };
      const creada = !nueva;
      nueva = await pedir((creada ? sb.from('clientas').insert(datos) : sb.from('clientas').update(datos).eq('id', nueva.id)).select('id, nombre, telefono').single());
      if (creada) cs.push(nueva);
      if (i.value.trim()) {
        await pedir(sb.from('notas_clienta').upsert({ clienta_id: nueva.id, identificador: i.value.trim() }));
        nueva.notas_clienta = { identificador: i.value.trim() };
      }
      elegir(nueva);
    }) }, ln, lt, li, h('button', { className: 'principal' }, 'Crear y seguir'),
      h('button', { type: 'button', onclick: buscarClienta }, 'Volver a buscar')));
  }
  buscar.addEventListener('input', buscarClienta);
  const zona = h('div');
  let elegidos = ss.some(x => x.id === servicioId) ? [servicioId, ...ss.filter(x => ademas.includes(x.nombre)).map(x => x.id)] : [];
  const con = new Set();
  const menu = h('div');
  const chipsExtras = h('div', { className: 'fila' });
  const pintarServicios = () => {
    menu.replaceChildren(menuManosPies({ servicios: ss, elegidos, alCambiar: ids => { elegidos = ids; cambiar(); },
      detalle: x => h('span', { className: 'duracion' }, duracion(suyos.get(x.id) ?? x.minutos_base)) }));
    pintarExtras();
  };
  const pintarExtras = () => chipsExtras.replaceChildren(...xs.map(x => chip(`+ ${x.nombre}`, con.has(x.id), () => {
    if (!con.delete(x.id)) con.add(x.id);
    pintarExtras();
    cambiar();
  })));
  let horaManual = horaFija;
  const cambiar = () => {
    const [principal, ...otros] = elegidos;
    const mas = [...otros, ...con];
    zona.replaceChildren(...(elegida && principal ? [formularioHora({ servicioId: principal, extras: mas, clientaId: elegida.id, textoBoton: 'Agendar', horaFija: horaManual, alElegirDia: (d, t) => { if (d) dia = d; horaManual = t; },
      guardar: iso => pedir(sb.rpc('reservar_cita', { p_servicio: principal, p_inicia: iso, p_clienta: elegida.id, ...(mas.length ? { p_extras: mas } : {}) })) })]
      : elegida ? [h('p', { className: 'suave' }, 'Toca Manos o Pies y escoge el servicio.')] : []));
    total();
  };
  // Suma con los precios propios de la clienta, si los tiene.
  let turnoTotal = 0;
  const suma = h('div');
  const total = async () => {
    const mio = ++turnoTotal;
    const [propios, tiempos] = elegida && elegidos.length ? await Promise.all(['precios_clienta', 'tiempos_clienta'].map(
      tabla => pedir(sb.from(tabla).select('*').eq('clienta_id', elegida.id)))) : [[], []];
    if (mio !== turnoTotal) return;
    const minutos = elegidos.reduce((t, id) => t + (tiempos.find(x => x.servicio_id === id)?.minutos ?? ss.find(s => s.id === id).minutos_base), 0)
      + xs.filter(x => con.has(x.id)).reduce((t, x) => t + x.minutos, 0);
    const lineas = [...elegidos.map(id => ss.find(s => s.id === id)).map(s => [s.nombre, propios.find(p => p.servicio_id === s.id)?.precio ?? s.precio]),
      ...xs.filter(x => con.has(x.id)).map(x => [x.nombre, x.precio])];
    suma.replaceChildren(...(lineas.length ? [desglose(lineas), h('p', { className: 'suave' }, `La cita dura ${duracion(minutos)}.`)] : []));
  };
  elegir(cs.find(x => x.id === clientaId) ?? null);
  pintar(h('h1', {}, 'Nueva cita'), lc, resultados, menu, chipsExtras, suma, zona, h('button', { onclick: agenda }, 'Volver'));
}

const FILTROS = {
  Todas: () => true,
  'Sin perfilar': c => c.activa && !c.perfilada,
  Activas: c => c.activa && c.perfilada,
  Inactivas: c => !c.activa,
};
let filtro = 'Todas';
const estadoDe = c => !c.activa ? 'Inactiva' : c.perfilada ? c.tipo : 'Sin perfilar (no puede reservar todavía)';

const iniciales = n => n.trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?';
const insigniaClienta = c => !c.activa ? ['Inactiva', 'cancelada'] : c.perfilada ? [c.tipo, 'ok'] : ['Sin perfilar', 'pendiente'];

async function clientas(sigue) {
  if (typeof sigue !== 'function') sigue = () => true;
  marcar('Clientas');
  const todas = await pedir(sb.from('clientas').select('*, notas_clienta(identificador)').order('perfilada').order('nombre'));
  if (!enPestana('Clientas') || !sigue()) return;
  const [lb, buscar] = campo('Buscar', { type: 'search', placeholder: 'Nombre, identificador o teléfono' });
  const chips = h('div', { className: 'chips-scroll' });
  const lista = h('div', { className: 'lista' });
  const dibujar = () => {
    const q = buscar.value.trim();
    chips.replaceChildren(...Object.entries(FILTROS).map(([t, f]) =>
      chip(`${t} (${todas.filter(f).length})`, t === filtro, () => { filtro = t; dibujar(); })));
    // Al escribir se busca en todas, sin importar el filtro marcado.
    const halladas = q ? todas.filter(c => coincide(c, q)) : todas.filter(FILTROS[filtro]);
    const vistas = halladas.slice(0, 50);
    lista.replaceChildren(...(vistas.length ? vistas.map(c => {
      const [etiqueta, clase] = insigniaClienta(c);
      return h('div', { className: 'bloque-clienta' }, h('button', { className: 'tarjeta tarjeta-clienta', onclick: () => ficha(c, todas) },
        h('span', { className: 'avatar', 'aria-hidden': 'true' }, iniciales(c.nombre)),
        h('div', { className: 'clienta-cuerpo' },
          h('div', { className: 'clienta-top' },
            h('strong', {}, c.nombre),
            h('span', { className: `insignia ${clase}` }, etiqueta)),
          identificador(c) && h('span', { className: 'identificador' }, identificador(c)),
          h('span', { className: 'suave' }, [c.telefono || c.correo, nombrePais(c.pais), !c.user_id && 'sin cuenta'].filter(Boolean).join(' · '))),
        h('span', { className: 'chevron', 'aria-hidden': 'true' }, '›')),
        atajos(c));
    }) : [h('div', { className: 'tarjeta estado-vacio' }, h('p', { className: 'suave' }, 'No hay clientas aquí.'))]),
      ...(halladas.length > vistas.length ? [h('p', { className: 'suave' }, `Mostrando ${vistas.length} de ${halladas.length}. Busca por nombre para encontrar las demás.`)] : []));
  };
  buscar.addEventListener('input', dibujar);
  dibujar();
  pintar(
    h('div', { className: 'cabecera-seccion' },
      h('h1', {}, 'Clientas'),
      h('button', { className: 'principal', onclick: () => ficha(null, todas) }, '+ Nueva')),
    lb, chips, lista);
  enVivo(clientas);
}

// Agendar o escribirle sin abrir la ficha.
function atajos(c) {
  const wa = enlaceWhatsApp(c.telefono);
  return c.activa && h('div', { className: 'atajos' },
    h('button', { type: 'button', onclick: () => nuevaCita({ clientaId: c.id }) }, 'Agendar'),
    wa && h('a', { className: 'link-wa', href: wa, target: '_blank', rel: 'noopener' }, 'WhatsApp'));
}

// Contraseña temporal para quien olvidó la suya. Se muestra una sola vez.
async function claveTemporal(c) {
  if (!confirm(`¿Darle una contraseña temporal a ${nombreAdmin(c)}? Hazlo solo si ella te la pidió. La anterior deja de servir.`)) return;
  const { clave, correo } = await pedir(sb.rpc('restablecer_clave', { p_clienta: c.id }));
  const mensaje = `Hola ${c.nombre}, tu contraseña temporal para Rous Spa es: ${clave}\nTu correo es ${correo}. Al entrar te pedirá cambiarla: ${new URL('./', location.href).href}`;
  const wa = enlaceWhatsApp(c.telefono, mensaje);
  pintar(h('h1', {}, 'Contraseña temporal'), h('p', {}, nombreAdmin(c)),
    h('div', { className: 'tarjeta' }, h('strong', { className: 'total' }, clave),
      h('span', { className: 'suave' }, 'Cópiala o envíala ahora: no se vuelve a mostrar.'),
      wa && h('a', { className: 'boton boton-wa', href: wa, target: '_blank', rel: 'noopener' }, 'Enviar por WhatsApp')),
    h('button', { onclick: clientas }, 'Listo'));
}

// Inactivar conserva el historial; eliminar lo borra todo, incluida su cuenta.
function accionesClienta(c, citas) {
  const proximas = citas.filter(x => ['pendiente', 'confirmada'].includes(x.estado) && new Date(x.inicia) > new Date());
  const alternar = unaVez(async () => {
    if (c.activa) {
      if (!confirm(`¿Inactivar a ${nombreAdmin(c)}? No podrá reservar. Su historial se conserva.`)) return;
      await pedir(sb.from('clientas').update({ activa: false }).eq('id', c.id));
      if (proximas.length && confirm(`Tiene ${proximas.length} cita(s) próxima(s). ¿Cancelarlas también?`)) {
        for (const x of proximas) await pedir(sb.rpc('cancelar_cita', { p_cita: x.id }));
      }
      aviso('Clienta inactivada.');
    } else {
      await pedir(sb.from('clientas').update({ activa: true }).eq('id', c.id));
      aviso('Clienta activada.');
    }
    await clientas();
  });
  const eliminar = unaVez(async () => {
    const pagado = citas.reduce((t, x) => t + (x.cobrado ?? 0), 0);
    if (!confirm(`¿Eliminar a ${nombreAdmin(c)}? Se borran sus ${citas.length} cita(s), sus notas y su cuenta.${pagado ? ` Ojo: también salen de la Caja ${pesos(pagado)} que ya pagó. Para conservarlos, mejor inactívala.` : ''} No se puede deshacer.`)) return;
    await pedir(sb.rpc('eliminar_clienta', { p_clienta: c.id }));
    aviso('Clienta eliminada.');
    await clientas();
  });
  const borrarCitas = unaVez(async () => {
    const pagado = citas.reduce((t, x) => t + (x.cobrado ?? 0), 0);
    if (!confirm(`¿Eliminar las ${citas.length} cita(s) de ${nombreAdmin(c)}? La clienta se conserva.${pagado ? ` También salen ${pesos(pagado)} de la Caja.` : ''} No se puede deshacer.`)) return;
    await pedir(sb.rpc('borrar_citas', { p_clienta: c.id }));
    aviso('Citas eliminadas.');
    await clientas();
  });
  return h('section', { className: 'zona-peligro' },
    h('span', { className: 'suave' }, 'Inactivar conserva el historial. Eliminar borra citas, notas y cuenta para siempre.'),
    h('div', { className: 'fila' },
      h('button', { type: 'button', className: 'crece', onclick: alternar }, c.activa ? 'Inactivar' : 'Activar'),
      h('button', { type: 'button', className: 'crece peligro', onclick: eliminar }, 'Eliminar clienta')),
    citas.length > 0 && h('button', { type: 'button', onclick: borrarCitas }, `Eliminar solo sus citas (${citas.length})`));
}

async function ficha(c, todas) {
  marcar('Clientas');
  enVivo(null);
  const mia = navegacion;
  const [servicios, tiempos, nota, citas, precios] = await Promise.all([
    pedir(sb.from('servicios').select('*').eq('activo', true).order('orden').order('nombre')),
    c ? pedir(sb.from('tiempos_clienta').select('*').eq('clienta_id', c.id)) : [],
    c ? pedir(sb.from('notas_clienta').select('texto, identificador').eq('clienta_id', c.id).maybeSingle()) : null,
    c ? pedir(sb.from('citas').select('*, servicios(nombre), cita_extras(nombre)').eq('clienta_id', c.id).order('inicia', { ascending: false })) : [],
    c ? pedir(sb.from('precios_clienta').select('*').eq('clienta_id', c.id)) : [],
  ]);
  if (mia !== navegacion) return; // ya se fue a otra pestaña
  const propios = new Map(tiempos.map(t => [t.servicio_id, t.minutos]));
  const [ln, nombre] = campo('Nombre completo', { value: c?.nombre ?? '', required: true, maxLength: 120 });
  const [lpa, pais] = selectorPais(c?.pais);
  const [li, ident] = campo('Identificador (solo tú lo ves)', { value: nota?.identificador ?? '', maxLength: 60, placeholder: 'Ej.: Loma Linda' });
  const [lt, tel] = campo('WhatsApp', { type: 'tel', value: c?.telefono ?? '', maxLength: 24 });
  const [lc, correo] = campo('Correo', { type: 'email', value: c?.correo ?? '', maxLength: 200 });
  const [lo, notas] = campo('Notas (solo tú las ves en el panel)', { tag: 'textarea', value: nota?.texto ?? '' });
  const [lti, tipo] = campo('Tipo de clienta (ella puede verlo)', { value: c?.tipo ?? 'Estándar', maxLength: 40 });
  const habilitada = h('input', { type: 'checkbox', checked: c ? c.perfilada : true });
  const duraciones = servicios.map(s => {
    const [l, e] = campo(`${s.nombre} (normal: ${duracion(s.minutos_base)})`,
      { type: 'number', inputMode: 'numeric', min: 5, max: 480, step: 5, value: propios.get(s.id) ?? '', placeholder: s.minutos_base });
    return { s, l, e };
  });

  const suyos = new Map(precios.map(p => [p.servicio_id, p.precio]));
  const valores = servicios.map(s => {
    const [l, e] = campoDinero(`${s.nombre} (estándar: ${pesos(s.precio)})`, { value: suyos.get(s.id) ?? '', placeholder: s.precio });
    return { s, l, e };
  });

  let vincular = null;
  const sinCuenta = todas.filter(x => !x.user_id && x.activa);
  if (c?.user_id && !c.perfilada && sinCuenta.length) {
    const [lv, v] = campo('¿Ya la tenías registrada? Únela con su ficha', { tag: 'select' });
    v.append(h('option', { value: '' }, 'No, es nueva'), ...sinCuenta.map(x => h('option', { value: x.id }, `${nombreAdmin(x)} ${x.telefono}`)));
    vincular = h('div', { className: 'tarjeta' }, lv, h('button', { type: 'button', onclick: unaVez(async () => {
      if (!v.value) return aviso('Elige primero la ficha.');
      if (!confirm('¿Unir esta cuenta con la ficha elegida?')) return;
      await pedir(sb.rpc('vincular_cuenta', { p_ficha_nueva: c.id, p_ficha_existente: v.value }));
      aviso('Cuenta unida.'); await clientas();
    }) }, 'Unir'));
  }

  pintar(
    h('h1', {}, c ? c.nombre : 'Nueva clienta'),
    nota?.identificador && h('span', { className: 'identificador' }, nota.identificador),
    c && h('p', { className: 'suave' }, `${estadoDe(c)} · registrada el ${fechaLarga(fechaDe(c.creada_en))}`),
    citas.some(x => x.estado === 'no_asistio') && h('p', { className: 'insignia cancelada' },
      `No asistió ${citas.filter(x => x.estado === 'no_asistio').length} vez/veces`),
    c && atajos(c),
    c?.user_id && h('button', { type: 'button', onclick: unaVez(() => claveTemporal(c)) }, 'Olvidó su contraseña: darle una temporal'),
    vincular,
    h('form', { className: 'lista', onsubmit: unaVez(async () => {
      const datos = { nombre: nombre.value.trim(), pais: pais.value, telefono: telefonoCompleto(pais.value, tel.value), correo: correo.value.trim(),
        tipo: tipo.value.trim() || 'Estándar', perfilada: habilitada.checked };
      // Se habilita de última: así no puede reservar antes de tener sus tiempos y precios.
      const habilitar = datos.perfilada && !c?.perfilada;
      if (habilitar) datos.perfilada = false;
      const guardada = await pedir(c
        ? sb.from('clientas').update(datos).eq('id', c.id).select().single()
        : sb.from('clientas').insert(datos).select().single());
      c = guardada; // si algo falla abajo, reintentar no duplica la ficha
      await pedir(sb.from('notas_clienta').upsert({ clienta_id: c.id, texto: notas.value, identificador: ident.value.trim() }));
      const con = duraciones.filter(d => d.e.value !== '');
      const sin = duraciones.filter(d => d.e.value === '').map(d => d.s.id);
      if (con.length) await pedir(sb.from('tiempos_clienta').upsert(con.map(d => ({ clienta_id: c.id, servicio_id: d.s.id, minutos: Number(d.e.value) }))));
      if (sin.length) await pedir(sb.from('tiempos_clienta').delete().eq('clienta_id', c.id).in('servicio_id', sin));
      const pon = valores.filter(v => v.e.value !== '');
      const quita = valores.filter(v => v.e.value === '').map(v => v.s.id);
      if (pon.length) await pedir(sb.from('precios_clienta').upsert(pon.map(v => ({ clienta_id: c.id, servicio_id: v.s.id, precio: dinero(v.e) }))));
      if (quita.length) await pedir(sb.from('precios_clienta').delete().eq('clienta_id', c.id).in('servicio_id', quita));
      if (habilitar) await pedir(sb.from('clientas').update({ perfilada: true }).eq('id', c.id));
      aviso('Perfil guardado.'); await clientas();
    }) },
      lpa, ln, li, lt, lc,
      c?.user_id && h('p', { className: 'suave' }, 'Cambiar este correo no cambia el que usa para entrar a la app.'),
      lti,
      h('label', { className: 'fila', style: 'flex-direction:row' }, habilitada, 'Puede reservar en línea'),
      h('h2', {}, 'Duración de sus citas'),
      h('p', { className: 'suave' }, 'En minutos. Vacío usa el tiempo normal.'),
      h('div', { className: 'grid-campos' }, duraciones.map(d => d.l)),
      h('h2', {}, 'Precios para esta clienta'),
      h('p', { className: 'suave' }, 'Solo si le cobras distinto. Vacío usa el precio estándar.'),
      h('div', { className: 'grid-campos' }, valores.map(v => v.l)),
      lo,
      h('button', { className: 'principal' }, 'Guardar perfil')),
    citas.length > 0 && h('details', {}, h('summary', {}, `Historial de citas (${citas.length})`),
      h('div', { className: 'lista' }, citas.map(x => h('div', { className: 'tarjeta' },
        h('strong', {}, detalleServicio(x)),
        h('span', {}, `${fechaLarga(fechaDe(x.inicia))}, ${hora(x.inicia)}`),
        h('span', { className: 'suave' }, ESTADOS_ADMIN[x.estado][0]),
        botonEliminarCita({ ...x, clientas: { ...c, notas_clienta: nota } }, async () => ficha(c, todas)))))),
    c && accionesClienta({ ...c, notas_clienta: nota }, citas),
    h('button', { onclick: clientas }, 'Volver'));
}

// Marca los días, escribe las horas y guarda. Las clientas solo pueden reservar dentro de este horario.
function editorHorario(horarios, guardar) {
  const semana = [1, 2, 3, 4, 5, 6, 0];
  const de = d => horarios.filter(x => x.dia_semana === d);
  const corta = t => t.slice(0, 5);
  const enHoras = t => hora(instante(hoy(), t));
  const resumen = d => de(d).map(x => `${enHoras(x.abre)} a ${enHoras(x.cierra)}`).join(' y ') || 'No atiendo';

  const marcas = new Map(semana.map(d => [d, h('input', { type: 'checkbox', onchange: () => cargar() })]));
  const [l1, desde] = campo('Desde', { type: 'time', step: 300 });
  const [l2, hasta] = campo('Hasta', { type: 'time', step: 300 });
  const [l3, desde2] = campo('Desde', { type: 'time', step: 300 });
  const [l4, hasta2] = campo('Hasta', { type: 'time', step: 300 });
  const marcados = () => semana.filter(d => marcas.get(d).checked);
  // Se muestran las horas del primer día marcado, para solo ajustarlas.
  function cargar() {
    const [d] = marcados();
    if (d === undefined) return;
    const [a, b] = de(d);
    [desde.value, hasta.value] = a ? [corta(a.abre), corta(a.cierra)] : ['', ''];
    [desde2.value, hasta2.value] = b ? [corta(b.abre), corta(b.cierra)] : ['', ''];
  }
  const elegir = dias => { for (const [d, m] of marcas) m.checked = dias.includes(d); cargar(); };

  const enviar = async tramos => {
    const dias = marcados();
    if (!dias.length) return aviso('Marca al menos un día.');
    await guardar(sb.rpc('guardar_horario', { p_dias: dias, p_tramos: tramos }));
  };
  const aplicar = unaVez(async () => {
    const tramos = [[desde, hasta], [desde2, hasta2]].filter(([a, b]) => a.value || b.value)
      .map(([a, b]) => ({ abre: a.value, cierra: b.value }));
    if (!tramos.length) return aviso('Escribe desde qué hora y hasta qué hora atiendes.');
    if (tramos.some(t => !t.abre || !t.cierra || t.cierra <= t.abre)) return aviso('Revisa las horas: cada jornada necesita inicio y fin, en orden.');
    if (tramos.length === 2 && tramos[0].abre < tramos[1].cierra && tramos[1].abre < tramos[0].cierra) return aviso('Las dos jornadas se cruzan.');
    // Dos jornadas pegadas son una sola: así una cita puede cruzar esa hora.
    tramos.sort((a, b) => a.abre.localeCompare(b.abre));
    if (tramos.length === 2 && tramos[0].cierra === tramos[1].abre) tramos.splice(0, 2, { abre: tramos[0].abre, cierra: tramos[1].cierra });
    await enviar(tramos);
  });
  const cerrar = unaVez(async () => {
    if (marcados().length && !confirm('¿Dejar de atender los días marcados?')) return;
    await enviar([]);
  });

  return h('div', { className: 'tarjeta' },
    h('span', { className: 'suave' }, '1. Marca uno o varios días'),
    h('div', { className: 'fila' },
      chip('Lunes a viernes', false, () => elegir([1, 2, 3, 4, 5])),
      chip('Lunes a sábado', false, () => elegir([1, 2, 3, 4, 5, 6])),
      chip('Todos', false, () => elegir(semana))),
    semana.map(d => h('label', { className: 'dia-horario' }, marcas.get(d),
      h('strong', {}, DIAS[d]), h('span', { className: 'suave' }, resumen(d)))),
    h('span', { className: 'suave' }, '2. Escribe el horario de esos días'),
    h('div', { className: 'grid-horario' }, l1, l2),
    h('span', { className: 'suave' }, 'Segunda jornada (opcional, por ejemplo después del almuerzo)'),
    h('div', { className: 'grid-horario' }, l3, l4),
    h('button', { type: 'button', className: 'principal', onclick: aplicar }, 'Guardar horario'),
    h('button', { type: 'button', onclick: cerrar }, 'No atiendo los días marcados'),
    h('span', { className: 'suave' }, 'Las clientas solo pueden reservar dentro de este horario. Tú puedes agendar a cualquier hora. Las citas ya agendadas no cambian.'));
}

let mes = hoy().slice(0, 7), turnoCaja = 0;
async function caja(sigue) {
  if (typeof sigue !== 'function') sigue = () => true;
  marcar('Caja');
  const otroMes = n => { const d = new Date(Date.parse(mes + '-15T12:00:00Z') + n * 30 * 864e5); return d.toISOString().slice(0, 7); };
  const pedido = ++turnoCaja;
  const citas = await pedir(sb.from('citas').select(CAMPOS_CITA).eq('estado', 'atendida')
    .gte('inicia', instante(mes + '-01', '00:00')).lt('inicia', instante(otroMes(1) + '-01', '00:00')).order('inicia', { ascending: false }));
  if (!enPestana('Caja') || pedido !== turnoCaja || !sigue()) return; // llegó tarde: ya se está viendo otra cosa
  const suma = lista => lista.reduce((t, c) => t + (c.cobrado ?? 0), 0);
  const titulo = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(mes + '-15T12:00:00Z'));
  const sinPago = citas.filter(c => c.cobrado == null);
  const ir = n => { mes = otroMes(n); caja(); };
  pintar(h('h1', {}, 'Caja'),
    h('button', { onclick: ajustes }, 'Mis servicios y precios'),
    h('div', { className: 'fila navegar' },
      h('button', { type: 'button', 'aria-label': 'Mes anterior', onclick: () => ir(-1) }, '‹'),
      h('strong', { className: 'crece' }, titulo),
      h('button', { type: 'button', 'aria-label': 'Mes siguiente', onclick: () => ir(1) }, '›')),
    h('div', { className: 'tarjeta' },
      h('span', { className: 'suave' }, 'Recibido en el mes'), h('strong', { className: 'total' }, pesos(suma(citas))),
      h('span', {}, `${mes === hoy().slice(0, 7) ? `Hoy: ${pesos(suma(citas.filter(c => fechaDe(c.inicia) === hoy())))} · ` : ''}${citas.length} cita(s) atendida(s)`),
      Object.entries(METODOS).map(([v, t]) => [t, suma(citas.filter(c => c.metodo_pago === v))])
        .filter(([, total]) => total).map(([t, total]) => h('span', { className: 'suave' }, `${t}: ${pesos(total)}`))),
    sinPago.length > 0 && h('p', { className: 'insignia pendiente' }, `${sinPago.length} sin pago registrado`),
    citas.map(c => h('button', { className: 'tarjeta', onclick: () => cobrar(c, caja) },
      h('strong', {}, nombreAdmin(c.clientas)),
      h('span', {}, `${fechaLarga(fechaDe(c.inicia))} · ${detalleServicio(c)}`),
      h('span', { className: 'suave' }, c.cobrado != null ? `${pesos(c.cobrado)} · ${METODOS[c.metodo_pago]}` : 'Sin pago registrado'))));
  enVivo(caja);
}

async function ajustes() {
  enVivo(null); // que una actualización pendiente de otra pantalla no la quite
  marcar('Ajustes');
  const [reglas, servicios, horarios, cerrados, bloqueos, extras] = await Promise.all([
    pedir(sb.from('ajustes').select('*').single()),
    pedir(sb.from('servicios').select('*').order('orden').order('nombre')),
    pedir(sb.from('horarios').select('*').order('dia_semana').order('abre')),
    pedir(sb.from('dias_cerrados').select('*').gte('fecha', hoy()).order('fecha')),
    pedir(sb.from('bloqueos').select('*').gte('termina', new Date().toISOString()).order('inicia')),
    pedir(sb.from('extras').select('*').order('nombre')),
  ]);
  if (!enPestana('Ajustes')) return;
  const guardar = async consulta => { await pedir(consulta); aviso('Guardado.'); await ajustes(); };

  const numero = (texto, valor, min, max) => campo(texto, { type: 'number', inputMode: 'numeric', value: valor, min, max, required: true });
  const [r1, hCancel] = numero('Horas antes para que la clienta cambie o cancele', reglas.horas_cancelacion, 0, 720);
  const [r2, minAnt] = numero('Anticipación mínima para reservar (minutos)', reglas.anticipacion_minutos, 0, 20160);
  const [r3, maxCitas] = numero('Citas programadas máximas por clienta', reglas.max_citas_activas, 1, 50);
  const [r4, dias] = numero('Con cuántos días de adelanto se puede reservar', reglas.dias_anticipacion, 1, 365);
  const [r6, wsp] = campo('WhatsApp del spa (botón para clientas)', { type: 'tel', value: reglas.whatsapp, maxLength: 20 });
  const formReglas = h('form', { className: 'tarjeta', onsubmit: unaVez(() => guardar(sb.from('ajustes').update({
    horas_cancelacion: Number(hCancel.value), anticipacion_minutos: Number(minAnt.value), max_citas_activas: Number(maxCitas.value),
    dias_anticipacion: Number(dias.value), whatsapp: wsp.value.replace(/\D/g, ''),
  }).eq('id', true))) }, r1, r2, r3, r4, r6, h('button', { className: 'principal' }, 'Guardar reglas'));

  const filaServicio = s => {
    const [ln, n] = campo('Nombre', { value: s?.nombre ?? '', required: true });
    const [lm, m] = campo('Minutos', { type: 'number', min: 5, max: 480, step: 5, value: s?.minutos_base ?? 60, required: true });
    const [lp, p] = campoDinero('Precio (0 = no mostrar)', { value: s?.precio ?? 0 });
    const [lz, z] = campo('Sale en el menú de', { tag: 'select' });
    z.append(...[['manos', '🖐 Manos'], ['pies', '🦶 Pies']].map(([v, t]) => h('option', { value: v }, t)));
    z.value = s?.zona ?? 'manos';
    const activo = h('input', { type: 'checkbox', checked: s?.activo ?? true });
    const formulario = h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
      const datos = { nombre: n.value.trim(), minutos_base: Number(m.value), precio: dinero(p), zona: z.value, activo: activo.checked };
      await guardar(s ? sb.from('servicios').update(datos).eq('id', s.id) : sb.from('servicios').insert(datos));
    }) }, ln, lm, lp, lz, h('label', { className: 'fila', style: 'flex-direction:row' }, activo, 'Disponible'),
      h('button', { className: 'principal' }, s ? 'Guardar' : 'Agregar servicio'));
    return s ? h('details', { className: 'servicio' }, h('summary', {},
      h('span', { className: 'crece' }, `${s.nombre}${s.activo ? '' : ' (no disponible)'}`),
      h('strong', {}, `${duracion(s.minutos_base)} · ${s.precio ? pesos(s.precio) : 'Sin precio'}`)), formulario) : formulario;
  };

  const filaExtra = x => {
    const [ln, n] = campo('Nombre', { value: x?.nombre ?? '', required: true, maxLength: 60, placeholder: 'Retiro, diseño…' });
    const [lm, m] = campo('Minutos que suma', { type: 'number', min: 0, max: 240, step: 5, value: x?.minutos ?? 15, required: true });
    const [lp, p] = campoDinero('Precio', { value: x?.precio ?? 0 });
    const activo = h('input', { type: 'checkbox', checked: x?.activo ?? true });
    return h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
      const datos = { nombre: n.value.trim(), minutos: Number(m.value), precio: dinero(p), activo: activo.checked };
      await guardar(x ? sb.from('extras').update(datos).eq('id', x.id) : sb.from('extras').insert(datos));
    }) }, ln, lm, lp, h('label', { className: 'fila', style: 'flex-direction:row' }, activo, 'Disponible'),
      h('button', {}, x ? 'Guardar' : 'Agregar extra'));
  };

  const [lf, f] = campo('Fecha', { type: 'date', required: true, min: hoy() });
  const [lm, motivo] = campo('Motivo', { placeholder: 'Festivo, viaje…' });

  const [lbf, bFecha] = campo('Fecha', { type: 'date', required: true, min: hoy() });
  const [lbd, bDesde] = campo('Desde', { type: 'time', required: true });
  const [lbh, bHasta] = campo('Hasta', { type: 'time', required: true });
  const [lbm, bMotivo] = campo('Motivo (solo tú lo ves)', { maxLength: 120 });
  const formBloqueo = h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
    if (bHasta.value <= bDesde.value) return aviso('La hora final debe ser después de la inicial.');
    await guardar(sb.from('bloqueos').insert({ inicia: instante(bFecha.value, bDesde.value),
      termina: instante(bFecha.value, bHasta.value), motivo: bMotivo.value.trim() }));
  }) }, lbf, lbd, lbh, lbm, h('button', {}, 'Bloquear esas horas'));

  pintar(
    h('h1', {}, 'Ajustes'),
    h('h2', {}, 'Servicios y precios'),
    h('p', { className: 'suave' }, 'Toca un servicio para cambiar su tiempo estándar (en minutos) y su precio.'),
    servicios.map(filaServicio),
    h('details', { className: 'servicio' }, h('summary', {}, '+ Crear un servicio nuevo'), filaServicio(null)),
    h('h2', {}, 'Reglas de reserva'),
    formReglas,
    h('h2', {}, 'Extras'),
    extras.map(filaExtra),
    h('details', {}, h('summary', {}, 'Nuevo extra'), filaExtra(null)),
    h('h2', {}, 'Mi horario de atención'),
    editorHorario(horarios, guardar),
    h('h2', {}, 'Horas bloqueadas'),
    bloqueos.map(b => h('div', { className: 'tarjeta fila-tarjeta' },
      h('span', { className: 'crece' }, `${fechaLarga(fechaDe(b.inicia))}, ${hora(b.inicia)} a ${hora(b.termina)} ${b.motivo}`),
      h('button', { onclick: () => confirm('¿Quitar este bloqueo?') && guardar(sb.from('bloqueos').delete().eq('id', b.id)) }, 'Quitar'))),
    formBloqueo,
    h('h2', {}, 'Días cerrados'),
    cerrados.map(x => h('div', { className: 'tarjeta fila-tarjeta' },
      h('span', { className: 'crece' }, `${fechaLarga(x.fecha)} ${x.motivo}`),
      h('button', { onclick: () => confirm('¿Volver a abrir ese día?') && guardar(sb.from('dias_cerrados').delete().eq('fecha', x.fecha)) }, 'Quitar'))),
    h('form', { className: 'tarjeta', onsubmit: unaVez(() => guardar(sb.from('dias_cerrados').upsert({ fecha: f.value, motivo: motivo.value.trim() }))) }, lf, lm, h('button', {}, 'Cerrar ese día')),
    h('p', { className: 'suave' }, 'Cerrar un día no cancela las citas ya agendadas.'),
    borrarTodas());
}

// Exige escribir BORRAR y primero descarga una copia para Excel.
function borrarTodas() {
  const [l, palabra] = campo('2. Escribe BORRAR para confirmar', { autocomplete: 'off', autocapitalize: 'characters' });
  let copia = null; // las citas que ya salieron en el archivo
  const boton = h('button', { className: 'peligro', disabled: true }, '3. Eliminar todas');
  const descargar = unaVez(async () => {
    const citas = await traerCitas();
    if (!citas.length) return aviso('No hay citas.');
    descargarCsv(citas, `rous-spa-copia-${hoy()}`);
    copia = citas;
    boton.disabled = false;
    aviso('Revisa que el archivo haya quedado guardado antes de eliminar.');
  });
  return h('details', { className: 'zona-peligro' }, h('summary', {}, 'Eliminar todas las citas'),
    h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
      if (palabra.value.trim().toUpperCase() !== 'BORRAR') return aviso('Escribe BORRAR para confirmar.');
      if (!copia) return aviso('Primero descarga la copia.');
      if (!confirm(`Se borran ${copia.length} cita(s), pasadas y futuras, y la Caja queda en cero. Las clientas se conservan. No se puede deshacer. ¿Ya guardaste la copia y quieres seguir?`)) return;
      const hasta = copia.map(c => c.creada_en).filter(Boolean).sort().at(-1) ?? null;
      const n = await pedir(sb.rpc('borrar_citas', { p_todas: true, p_hasta: hasta }));
      aviso(`Se eliminaron ${n} cita(s).`);
      await ajustes();
    }) }, h('span', { className: 'suave' }, 'Sirve para limpiar las pruebas. Primero descarga una copia para Excel.'),
      h('button', { type: 'button', onclick: descargar }, '1. Descargar copia'), l, boton));
}

arrancar({ permitirRegistro: false, alEntrar: inicio, alSalir: quitarBarra });
