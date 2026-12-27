import { sb, h, pintar, pedir, aviso, arrancar, chip, campo, selectorDeHora, fechaDe, fechaLarga, hora, hoy, duracion, enlaceWhatsApp, selectorPais, telefonoCompleto } from './comun.js';

let clienta, ajustes, servicios, tiempos, hasta, esAdmin, atencion;
const estados = { pendiente: 'Pendiente de confirmación', confirmada: 'Confirmada', cancelada: 'Cancelada', atendida: 'Atendida' };
const minutosDe = s => tiempos.get(s.id) ?? s.minutos_base;

async function inicio(user) {
  clienta = await pedir(sb.from('clientas').select('*').eq('user_id', user.id).maybeSingle());
  if (!clienta) return pintar(h('p', {}, 'No encontramos tu ficha. Escríbele a Alejandra.'));
  let filas;
  [ajustes, servicios, filas, esAdmin, atencion] = await Promise.all([
    pedir(sb.from('ajustes').select('*').single()),
    pedir(sb.from('servicios').select('*').eq('activo', true).order('minutos_base')),
    pedir(sb.from('tiempos_clienta').select('*').eq('clienta_id', clienta.id)),
    pedir(sb.rpc('soy_admin')),
    pedir(sb.rpc('calendario_atencion')),
  ]);
  tiempos = new Map(filas.map(t => [t.servicio_id, t.minutos]));
  const limite = new Date(Date.now() + ajustes.dias_anticipacion * 864e5);
  hasta = fechaDe(limite);
  await portada();
}

const fecha = c => `${fechaLarga(fechaDe(c.inicia))}, ${hora(c.inicia)} a ${hora(c.termina)}`;
const enlaceAdmin = () => esAdmin && h('a', { href: 'admin.html' }, 'Ir a mi panel de administración');
const cerrado = f => !atencion.dias_semana.includes(new Date(f + 'T12:00:00Z').getUTCDay()) || atencion.cerrados.includes(f);
const botonWhatsApp = () => ajustes.whatsapp && h('a', { className: 'boton', target: '_blank', rel: 'noopener',
  href: enlaceWhatsApp(ajustes.whatsapp, `Hola, soy ${clienta.nombre}. `) }, 'Escribir a Alejandra por WhatsApp');
const puedeCambiar = c => ['pendiente', 'confirmada'].includes(c.estado) && new Date(c.inicia) - Date.now() >= ajustes.horas_cancelacion * 36e5;

async function portada() {
  if (!clienta.activa) {
    return pintar(h('h1', {}, `Hola, ${clienta.nombre.split(' ')[0]}`),
      h('div', { className: 'tarjeta' }, 'Tu cuenta está inactiva. Escríbele a Alejandra para volver a reservar.'),
      botonWhatsApp(), enlaceAdmin());
  }
  if (!clienta.perfilada) {
    return pintar(
      h('h1', {}, '¡Gracias por registrarte!'),
      h('div', { className: 'tarjeta' }, 'Alejandra va a revisar tu perfil para calcular el tiempo de tus citas. Apenas lo haga podrás reservar aquí.'),
      h('button', { onclick: () => location.reload() }, 'Revisar de nuevo'),
      botonWhatsApp(), misDatos(), enlaceAdmin());
  }
  const citas = await pedir(sb.from('citas').select('*, servicios(nombre)').eq('clienta_id', clienta.id)
    .gte('termina', new Date().toISOString()).in('estado', ['pendiente', 'confirmada']).order('inicia'));
  pintar(
    h('h1', {}, `Hola, ${clienta.nombre.split(' ')[0]}`),
    h('button', { className: 'principal', onclick: reservar }, 'Agendar una cita'),
    h('h2', {}, 'Mis próximas citas'),
    !citas.length && h('p', { className: 'suave' }, 'Todavía no tienes citas.'),
    citas.map(c => h('div', { className: 'tarjeta' },
      h('strong', {}, c.servicios.nombre),
      h('span', {}, fecha(c)),
      h('span', { className: 'suave' }, estados[c.estado]),
      puedeCambiar(c)
        ? h('div', { className: 'fila' },
            h('button', { className: 'crece', onclick: () => reprogramar(c) }, 'Cambiar hora'),
            h('button', { className: 'crece', onclick: () => cancelar(c) }, 'Cancelar'))
        : h('span', { className: 'suave' }, `Para cambios con menos de ${ajustes.horas_cancelacion} horas, escríbele a Alejandra.`))),
    botonWhatsApp(), misDatos(), enlaceAdmin());
}

function misDatos() {
  const [ln, nombre] = campo('Nombre completo', { value: clienta.nombre, required: true, maxLength: 120 });
  const [lt, tel] = campo('WhatsApp', { value: clienta.telefono, type: 'tel', maxLength: 30 });
  const [lp, pais] = selectorPais(clienta.pais);
  return h('details', {}, h('summary', {}, 'Mis datos'),
    h('form', { className: 'tarjeta', onsubmit: async ev => {
      ev.preventDefault();
      const datos = { nombre: nombre.value.trim(), telefono: telefonoCompleto(pais.value, tel.value), pais: pais.value };
      await pedir(sb.rpc('actualizar_mis_datos', { p_nombre: datos.nombre, p_telefono: datos.telefono, p_pais: datos.pais }));
      Object.assign(clienta, datos);
      tel.value = datos.telefono;
      aviso('Datos guardados.');
    } }, lp, ln, lt, h('button', {}, 'Guardar')));
}

async function cancelar(c) {
  if (!confirm(`¿Cancelar tu cita del ${fecha(c)}?`)) return;
  await pedir(sb.rpc('cancelar_cita', { p_cita: c.id }));
  aviso('Cita cancelada.');
  await portada();
}

// Pantalla común para elegir hora, confirmar y guardar.
function elegirHora({ titulo, servicioId, ignorar, textoBoton, guardar }) {
  let elegida = null;
  const resumen = h('span', {});
  const boton = h('button', { className: 'principal', disabled: true, onclick: async () => {
    boton.disabled = true;
    try { await guardar(elegida); aviso('Listo. Alejandra la confirmará.'); await portada(); }
    catch { boton.disabled = false; }
  } }, textoBoton);
  return [
    h('h2', {}, titulo),
    selectorDeHora({ servicioId, ignorar, hasta, cerrado, alElegir: iso => {
      elegida = iso;
      boton.disabled = !iso;
      resumen.textContent = iso ? `${fechaLarga(fechaDe(iso))} a las ${hora(iso)}` : '';
    } }),
    h('div', { className: 'tarjeta' }, resumen, boton),
  ];
}

function reprogramar(c) {
  pintar(
    h('h1', {}, 'Cambiar hora'),
    h('p', {}, `${c.servicios.nombre}, hoy programada para el ${fecha(c)}.`),
    elegirHora({ titulo: 'Nueva fecha y hora', servicioId: c.servicio_id, ignorar: c.id, textoBoton: 'Guardar cambio',
      guardar: iso => pedir(sb.rpc('reprogramar_cita', { p_cita: c.id, p_inicia: iso })) }),
    h('button', { onclick: portada }, 'Volver'));
}

function reservar(servicio = null) {
  if (servicio instanceof Event) servicio = null;
  pintar(
    h('h1', {}, 'Agendar cita'),
    h('h2', {}, '1. Servicio'),
    h('div', { className: 'fila' }, servicios.map(s =>
      chip(`${s.nombre} · ${duracion(minutosDe(s))}`, s.id === servicio?.id, () => reservar(s)))),
    servicio && elegirHora({ titulo: '2. Día y hora', servicioId: servicio.id, textoBoton: 'Reservar',
      guardar: iso => pedir(sb.rpc('reservar_cita', { p_servicio: servicio.id, p_inicia: iso })) }),
    h('button', { onclick: portada }, 'Volver'));
}

arrancar({ permitirRegistro: true, alEntrar: inicio });
