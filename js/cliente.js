import { sb, h, pintar, pedir, aviso, arrancar, chip, campo, selectorDeHora, fechaDe, fechaLarga, hora, hoy, duracion, enlaceWhatsApp, selectorPais, telefonoCompleto, menuManosPies, desglose, unaVez, descargarEvento, pesos, pantallaNuevaClave, enVivo } from './comun.js';
import { tarjetaAvisos } from './push.js';

let cuenta, clienta, ajustes, servicios, extras, precios, tiempos, hasta, esAdmin, atencion;
const estados = { pendiente: 'Pendiente de confirmación', confirmada: 'Confirmada', cancelada: 'Cancelada', atendida: 'Atendida', no_asistio: 'No asististe' };
const minutosDe = s => tiempos.get(s.id) ?? s.minutos_base;
const precioDe = s => precios.get(s.id) ?? s.precio;

async function inicio(user, sigue = () => true) {
  cuenta = user;
  clienta = await pedir(sb.from('clientas').select('*').eq('user_id', user.id).maybeSingle());
  if (!clienta) return pintar(h('p', {}, 'No encontramos tu ficha. Escríbele a Alejandra.'), h('button', { onclick: () => sb.auth.signOut() }, 'Salir'));
  if (clienta.clave_temporal) {
    return pantallaNuevaClave('Alejandra te dio una contraseña temporal. Cámbiala por una tuya.', () => inicio(user));
  }
  let filas;
  let propios;
  [ajustes, servicios, filas, esAdmin, atencion, extras, propios] = await Promise.all([
    pedir(sb.from('ajustes').select('*').single()),
    pedir(sb.from('servicios').select('*').eq('activo', true).order('orden').order('nombre')),
    pedir(sb.from('tiempos_clienta').select('*').eq('clienta_id', clienta.id)),
    pedir(sb.rpc('soy_admin')),
    pedir(sb.rpc('calendario_atencion')),
    pedir(sb.from('extras').select('*').eq('activo', true).order('nombre')),
    pedir(sb.from('precios_clienta').select('*').eq('clienta_id', clienta.id)),
  ]);
  precios = new Map(propios.map(p => [p.servicio_id, p.precio]));
  tiempos = new Map(filas.map(t => [t.servicio_id, t.minutos]));
  const limite = new Date(Date.now() + ajustes.dias_anticipacion * 864e5);
  hasta = fechaDe(limite);
  await portada(sigue);
}

const detalle = c => [c.servicios.nombre, ...(c.cita_extras ?? []).map(x => x.nombre)].join(' + ');
const fecha = c => `${fechaLarga(fechaDe(c.inicia))}, ${hora(c.inicia)} a ${hora(c.termina)}`;
const enlaceAdmin = () => esAdmin && h('a', { href: 'admin.html' }, 'Ir a mi panel de administración');
const cerrado = f => !atencion.dias_semana.includes(new Date(f + 'T12:00:00Z').getUTCDay()) || atencion.cerrados.includes(f);
const botonWhatsApp = () => ajustes.whatsapp && h('a', { className: 'boton', target: '_blank', rel: 'noopener',
  href: enlaceWhatsApp(ajustes.whatsapp, `Hola, soy ${clienta.nombre}. `) }, 'Escribir a Alejandra por WhatsApp');
// Los servicios los cambia la administradora: la clienta solo se lo pide por WhatsApp.
const pedirCambio = c => ajustes.whatsapp && h('a', { className: 'boton', target: '_blank', rel: 'noopener',
  href: enlaceWhatsApp(ajustes.whatsapp, `Hola, soy ${clienta.nombre}. Deseo cambiar los servicios de mi cita del ${fechaLarga(fechaDe(c.inicia))} a las ${hora(c.inicia)} (${detalle(c)}).`) },
  'Cambiar servicios por WhatsApp');
const puedeCambiar = c => ['pendiente', 'confirmada'].includes(c.estado) && new Date(c.inicia) - Date.now() >= ajustes.horas_cancelacion * 36e5;

const claseEstado = { confirmada: 'ok', pendiente: 'pendiente', cancelada: 'cancelada', atendida: 'atendida' };

const citasProximas = () => pedir(sb.from('citas').select('*, servicios(nombre), cita_extras(nombre)').eq('clienta_id', clienta.id)
  .gte('termina', new Date().toISOString()).in('estado', ['pendiente', 'confirmada']).order('inicia'));

// Vuelve a pedir todo (tiempos, precios, citas) cuando algo cambia.
const alDia = () => enVivo(sigue => inicio(cuenta, sigue));

async function portada(sigue) {
  if (typeof sigue !== 'function') sigue = () => true; // los botones pasan el evento
  if (!clienta.activa) {
    const citas = await citasProximas();
    if (!sigue()) return;
    pintar(
      h('div', { className: 'tarjeta estado-vacio' },
        h('span', { className: 'marca-flor', 'aria-hidden': 'true' }, '✿'),
        h('h1', {}, `Hola, ${clienta.nombre.split(' ')[0]}`),
        h('p', { className: 'suave' }, 'Tu cuenta está inactiva. Escríbele a Alejandra para volver a reservar.')),
      citas.map(c => h('div', { className: 'tarjeta' },
        h('strong', {}, detalle(c)), h('span', {}, fecha(c)),
        puedeCambiar(c) && h('button', { className: 'peligro-suave', onclick: () => cancelar(c) }, 'Cancelar'))),
      botonWhatsApp(), enlaceAdmin());
    return alDia();
  }
  if (!clienta.perfilada) {
    if (!sigue()) return;
    pintar(
      h('div', { className: 'tarjeta estado-vacio' },
        h('span', { className: 'marca-flor', 'aria-hidden': 'true' }, '✿'),
        h('h1', {}, '¡Gracias por registrarte!'),
        h('p', { className: 'suave' }, 'Alejandra va a revisar tu perfil para calcular el tiempo de tus citas. Apenas lo haga podrás reservar aquí.'),
        h('button', { className: 'principal', onclick: () => location.reload() }, 'Revisar de nuevo')),
      tarjetaAvisos('Activa las notificaciones y te avisamos cuando ya puedas reservar.'),
      botonWhatsApp(), misDatos(), enlaceAdmin());
    return alDia();
  }
  const citas = await citasProximas();
  // Último servicio hecho, para ofrecer el retoque.
  const [ultima] = await pedir(sb.from('citas').select('inicia, servicio_id, cita_extras(nombre)').eq('clienta_id', clienta.id)
    .lt('termina', new Date().toISOString()).in('estado', ['confirmada', 'atendida']).order('inicia', { ascending: false }).limit(1));
  const retoque = ultima && !citas.length && servicios.find(s => s.id === ultima.servicio_id);
  if (!sigue()) return;
  pintar(
    tarjetaAvisos('Recibe un aviso cuando confirmen o cambien tu cita, y un recordatorio el día antes.'),
    h('section', { className: 'hero-bienvenida' },
      h('h1', {}, `Hola, ${clienta.nombre.split(' ')[0]}`),
      h('p', { className: 'suave' }, 'Agenda y administra tus citas en segundos.'),
      h('button', { className: 'principal', onclick: reservar }, 'Agendar una cita'),
      retoque && h('button', { onclick: () => reservar([retoque.id, ...servicios.filter(s => ultima.cita_extras?.some(x => x.nombre === s.nombre)).map(s => s.id)], fechaDe(Date.parse(ultima.inicia) + 15 * 864e5)) },
        `Agendar mi retoque de ${retoque.nombre}`)),
    h('h2', {}, 'Mis próximas citas'),
    !citas.length && h('div', { className: 'tarjeta estado-vacio' },
      h('p', { className: 'suave' }, 'Todavía no tienes citas programadas.')),
    citas.map(c => h('div', { className: `tarjeta tarjeta-cita estado-${c.estado}` },
      h('div', { className: 'cita-cabecera' },
        h('strong', { className: 'cita-hora' }, detalle(c)),
        h('span', { className: `insignia ${claseEstado[c.estado] || ''}` }, estados[c.estado])),
      h('span', { className: 'cita-detalle' }, fecha(c)),
      c.precio > 0 && h('span', { className: 'suave' }, `Valor aproximado: ${pesos(c.precio)}`),
      h('button', { onclick: () => descargarEvento({ id: c.id, inicia: c.inicia, termina: c.termina,
        titulo: `Rous Spa: ${detalle(c)}` }) }, 'Guardar en mi calendario'),
      pedirCambio(c),
      puedeCambiar(c)
        ? h('div', { className: 'fila' },
            h('button', { className: 'crece', onclick: () => reprogramar(c) }, 'Cambiar hora'),
            h('button', { className: 'crece peligro-suave', onclick: () => cancelar(c) }, 'Cancelar'))
        : h('span', { className: 'suave' }, `Para cambios con menos de ${ajustes.horas_cancelacion} horas, escríbele a Alejandra.`))),
    botonWhatsApp(), misDatos(), enlaceAdmin());
  alDia();
}

function misDatos() {
  const [ln, nombre] = campo('Nombre completo', { value: clienta.nombre, required: true, maxLength: 120 });
  const [lt, tel] = campo('WhatsApp', { value: clienta.telefono, type: 'tel', required: true, maxLength: 24 });
  const [lp, pais] = selectorPais(clienta.pais);
  return h('details', {}, h('summary', {}, 'Mis datos'),
    h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
      const datos = { nombre: nombre.value.trim(), telefono: telefonoCompleto(pais.value, tel.value), pais: pais.value };
      await pedir(sb.rpc('actualizar_mis_datos', { p_nombre: datos.nombre, p_telefono: datos.telefono, p_pais: datos.pais }));
      Object.assign(clienta, datos);
      aviso('Datos guardados.');
      await portada();
    }) }, lp, ln, lt, h('button', {}, 'Guardar')),
    h('button', { type: 'button', onclick: () => pantallaNuevaClave('Escribe la contraseña que quieras usar.', portada, { correo: cuenta.email, volver: portada }) }, 'Cambiar mi contraseña'));
}

async function cancelar(c) {
  if (!confirm(`¿Cancelar tu cita del ${fecha(c)}?`)) return;
  await pedir(sb.rpc('cancelar_cita', { p_cita: c.id }));
  aviso('Cita cancelada.');
  await portada();
}

// Pantalla común para elegir hora, confirmar y guardar.
function elegirHora({ titulo, paso = null, extrasElegidos = [], inicial, servicioId, ignorar, textoBoton, guardar, alCambiarDia }) {
  let elegida = null;
  const resumen = h('span', { className: 'resumen-fecha' });
  const boton = h('button', { className: 'principal', disabled: true, onclick: async () => {
    boton.disabled = true;
    try { await guardar(elegida); }
    catch { boton.disabled = false; return; }
    aviso('Listo. Alejandra la confirmará.');
    await portada();
  } }, textoBoton);
  return [
    paso
      ? h('div', { className: 'pasos' }, h('span', { className: 'paso-num' }, String(paso)), h('h2', {}, titulo))
      : h('h2', {}, titulo),
    selectorDeHora({ servicioId, extras: extrasElegidos, ...(inicial ? { inicial: inicial > hasta ? hasta : inicial } : {}), ignorar, hasta, cerrado, alCambiarDia, alElegir: iso => {
      elegida = iso;
      boton.disabled = !iso;
      resumen.textContent = iso ? `${fechaLarga(fechaDe(iso))} · ${hora(iso)}` : '';
    } }),
    h('div', { className: 'tarjeta resumen-reserva' }, resumen, boton),
  ];
}

function reprogramar(c) {
  pintar(
    h('h1', {}, 'Cambiar hora'),
    h('p', {}, `${detalle(c)}, hoy programada para el ${fecha(c)}.`),
    elegirHora({ titulo: 'Nueva fecha y hora', servicioId: c.servicio_id, ignorar: c.id, textoBoton: 'Guardar cambio',
      guardar: iso => pedir(sb.rpc('reprogramar_cita', { p_cita: c.id, p_inicia: iso })) }),
    h('button', { onclick: portada }, 'Volver'));
}

// iniciales: ids de servicios ya marcados (retoque).
function reservar(iniciales = [], inicial) {
  if (iniciales instanceof Event) iniciales = [];
  let elegidos = iniciales.filter(id => servicios.some(s => s.id === id));
  let con = [];
  const resto = h('div', { className: 'lista' });
  // Todo lo que depende de lo escogido: adicionales, resumen y hora.
  const dibujar = () => {
    const suyos = elegidos.map(id => servicios.find(s => s.id === id));
    if (!suyos.length) return resto.replaceChildren();
    const mas = extras.filter(x => con.includes(x.id));
    const minutos = suyos.reduce((t, s) => t + minutosDe(s), 0) + mas.reduce((t, x) => t + x.minutos, 0);
    // El primer servicio va como principal; los demás viajan junto con los extras.
    const adicionales = [...elegidos.slice(1), ...con];
    resto.replaceChildren(...[
      extras.length > 0 && h('span', { className: 'suave' }, '¿Algo adicional? (opcional)'),
      extras.length > 0 && h('div', { className: 'fila' }, extras.map(x =>
        chip(`${x.nombre}${x.precio ? ` · ${pesos(x.precio)}` : ''}`, con.includes(x.id), () => {
          con = con.includes(x.id) ? con.filter(id => id !== x.id) : [...con, x.id];
          const y = scrollY; dibujar(); scrollTo(0, y);
        }))),
      desglose([...suyos.map(s => [s.nombre, precioDe(s)]), ...mas.map(x => [x.nombre, x.precio])]),
      h('p', { className: 'suave' }, `Tu cita dura ${duracion(minutos)}. El valor es aproximado.`),
      ...elegirHora({ paso: 2, titulo: 'Elige día y hora', servicioId: elegidos[0], extrasElegidos: adicionales, inicial, textoBoton: 'Reservar cita', alCambiarDia: d => { inicial = d; },
        guardar: iso => pedir(sb.rpc('reservar_cita', { p_servicio: elegidos[0], p_inicia: iso, ...(adicionales.length ? { p_extras: adicionales } : {}) })) }),
    ].filter(Boolean));
  };
  pintar(
    h('h1', {}, 'Agendar cita'),
    h('div', { className: 'pasos' }, h('span', { className: 'paso-num' }, '1'), h('h2', {}, '¿Manos, pies o los dos?')),
    menuManosPies({ servicios, elegidos, alCambiar: ids => { elegidos = ids; dibujar(); }, detalle: s => [
      h('span', { className: 'duracion' }, duracion(minutosDe(s))),
      precioDe(s) > 0 && h('span', { className: 'suave' }, pesos(precioDe(s)))] }),
    resto,
    h('button', { onclick: portada }, 'Volver'));
  dibujar();
}

arrancar({ permitirRegistro: true, alEntrar: inicio });
