import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm';
import { SUPABASE_URL, SUPABASE_KEY, ZONA } from './config.js';
import { vigilarVersion } from './actualizar.js';
import { olvidarAvisos } from './push.js';

// Se lee antes de crear el cliente, que borra la dirección al usarla.
// Una sola dirección: las antiguas llevan a rousspa.com conservando la página.
if (['rousspa.github.io', 'www.rousspa.com'].includes(location.hostname)) {
  location.replace('https://rousspa.com/' + location.pathname.split('/').pop() + location.search + location.hash);
}

let recuperando = location.hash.includes('type=recovery');
let enlaceVencido = location.hash.includes('error_code=');
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
export const app = document.getElementById('app');

// Crea elementos sin innerHTML: los datos escritos por las personas nunca se interpretan como HTML.
export function h(tag, props = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...hijos.flat().filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
// Cada pantalla nueva olvida cómo se refrescaba la anterior.
let pantalla = 0, refrescar = null, pendiente = false, enCurso = false, espera;
export const pintar = (...hijos) => { pantalla++; refrescar = null; app.replaceChildren(...hijos.flat().filter(Boolean)); window.scrollTo(0, 0); };

// Las pantallas de consulta se anotan aquí para actualizarse solas. `fn` recibe `sigue()`,
// que deja de ser cierto si la persona ya cambió de pantalla o está escribiendo.
export const enVivo = fn => { refrescar = fn; };
const ocupado = () => (app.contains(document.activeElement) && document.activeElement.matches('input, textarea, select'))
  || !!app.querySelector('details[open]:not(.alerta-pendientes), .arrastrando, .tocando')
  || [...app.querySelectorAll('input[type=search]')].some(e => e.value);
function actualizar(ms = 700) {
  pendiente = true;
  clearTimeout(espera);
  espera = setTimeout(async () => {
    if (!refrescar) { pendiente = false; return; }
    if (document.hidden || !navigator.onLine) return; // al volver se hace
    if (ocupado()) return actualizar(3000);
    if (enCurso) return actualizar(); // una a la vez: si no, la vieja pisa a la nueva
    pendiente = false;
    enCurso = true;
    const esta = pantalla, y = scrollY;
    let pinto = false; // solo se devuelve el scroll si de verdad se redibujó esta misma pantalla
    let frenado = false; // se puso a escribir o a arrastrar mientras llegaban los datos
    try { await refrescar(() => (pinto = esta === pantalla && !(frenado = ocupado()))); } catch { return; } finally { enCurso = false; }
    if (pinto) scrollTo(0, y);
    else if (frenado) actualizar(3000);
  }, ms);
}
let canal;
function escuchar(hayCuenta) {
  if (canal) sb.removeChannel(canal);
  canal = hayCuenta && sb.channel?.('cambios').on('postgres_changes', { event: '*', schema: 'public' }, () => actualizar()).subscribe();
}
addEventListener('online', () => actualizar());
document.addEventListener('visibilitychange', () => { if (!document.hidden) actualizar(pendiente ? 100 : 400); });

let reloj;
export function aviso(texto) {
  const a = document.getElementById('aviso');
  a.textContent = texto;
  clearTimeout(reloj);
  reloj = setTimeout(() => (a.textContent = ''), 5000);
}

// Ejecuta una llamada a Supabase y muestra el error en pantalla si falla.
export async function pedir(consulta) {
  const { data, error } = await consulta;
  if (error) { aviso(error.message); throw error; }
  return data;
}

// Evita que dos toques seguidos guarden dos veces.
export const unaVez = fn => {
  let ocupado = false;
  return async ev => {
    ev.preventDefault();
    if (ocupado) return;
    ocupado = true;
    // El botón se ve apagado mientras guarda, para que se note que sí respondió.
    const boton = ev.submitter ?? (ev.currentTarget?.tagName === 'BUTTON' ? ev.currentTarget : null);
    if (boton) boton.disabled = true;
    try { await fn(ev); } finally { ocupado = false; if (boton) boton.disabled = false; }
  };
};

// Las fechas del negocio se manejan como texto AAAA-MM-DD en hora de Colombia.
export const fechaDe = iso => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date(iso));
export const hoy = () => fechaDe(Date.now());
export const hora = iso => new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const fechaLarga = f => new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(f + 'T12:00:00Z'));
export const duracion = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
export const pesos = n => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n);
// Colombia no cambia de hora: siempre UTC-5.
export const instante = (fecha, hhmm) => new Date(`${fecha}T${hhmm.slice(0, 5)}:00-05:00`).toISOString();

export const chip = (texto, activo, alPulsar) =>
  h('button', { type: 'button', className: 'chip', 'aria-pressed': String(activo), onclick: alPulsar }, texto);

export function calendario({ elegido, marcados = new Set(), desde, hasta, cerrado, cuenta, alElegir }) {
  let [anio, mes] = elegido.split('-').map(Number);
  const caja = h('div', { className: 'tarjeta' });
  const dibujar = () => {
    const primero = new Date(Date.UTC(anio, mes - 1, 1));
    const dias = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    const mover = n => { const d = new Date(Date.UTC(anio, mes - 1 + n, 1)); anio = d.getUTCFullYear(); mes = d.getUTCMonth() + 1; dibujar(); };
    const titulo = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(primero);
    const celdas = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => h('span', { className: 'suave' }, d));
    for (let i = 0; i < (primero.getUTCDay() + 6) % 7; i++) celdas.push(h('span'));
    for (let d = 1; d <= dias; d++) {
      const f = `${anio}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      celdas.push(h('button', {
        type: 'button', className: marcados.has(f) ? 'marcado' : '', 'aria-pressed': String(f === elegido),
        'aria-label': fechaLarga(f) + (marcados.has(f) ? ', con citas' : ''),
        disabled: (desde && f < desde) || (hasta && f > hasta) || cerrado?.(f),
        onclick: () => { elegido = f; dibujar(); alElegir(f); },
      }, String(d), cuenta?.get(f) > 1 && h('small', {}, `${cuenta.get(f)}`)));
    }
    caja.replaceChildren(
      h('div', { className: 'fila' },
        h('button', { type: 'button', 'aria-label': 'Mes anterior', disabled: desde && `${anio}-${String(mes).padStart(2, '0')}` <= desde.slice(0, 7), onclick: () => mover(-1) }, '‹'),
        h('strong', { className: 'crece', style: 'text-align:center' }, titulo[0].toUpperCase() + titulo.slice(1)),
        h('button', { type: 'button', 'aria-label': 'Mes siguiente', disabled: hasta && `${anio}-${String(mes).padStart(2, '0')}` >= hasta.slice(0, 7), onclick: () => mover(1) }, '›')),
      h('div', { className: 'calendario' }, celdas));
  };
  dibujar();
  return caja;
}

// Servicio + calendario + horas libres. Sirve para reservar y para reprogramar.
export function selectorDeHora({ servicioId, extras = [], clientaId = null, ignorar = null, hasta, inicial = hoy(), cerrado, alElegir, alCambiarDia }) {
  const horas = h('div', { className: 'grid-horas' });
  let turno = 0;
  const cargar = async fecha => {
    const mio = ++turno;
    alElegir(null);
    horas.replaceChildren(h('span', { className: 'suave' }, 'Buscando horas libres…'));
    alCambiarDia?.(fecha);
    let libres;
    try {
      libres = await pedir(sb.rpc('horas_disponibles', { p_servicio: servicioId, p_fecha: fecha, p_clienta: clientaId, p_ignorar: ignorar, ...(extras.length ? { p_extras: extras } : {}) }));
    } catch {
      if (mio === turno) horas.replaceChildren(h('button', { type: 'button', onclick: () => cargar(fecha) }, 'No se pudo cargar. Reintentar'));
      return;
    }
    if (mio !== turno) return; // llegó tarde: ya se eligió otro día
    horas.replaceChildren(...(libres.length ? libres.map(iso => {
      const b = chip(hora(iso), false, () => {
        for (const o of horas.children) o.setAttribute('aria-pressed', String(o === b));
        alElegir(iso);
      });
      return b;
    }) : [h('span', {}, 'No hay espacio este día. Prueba otro.')]));
  };
  let primero = inicial < hoy() ? hoy() : inicial;
  // Empieza en el primer día con atención.
  for (let i = 0; cerrado?.(primero) && (!hasta || primero < hasta) && i < 366; i++) primero = fechaDe(Date.parse(primero + 'T12:00:00Z') + 864e5);
  const cal = calendario({ elegido: primero, desde: hoy(), hasta, cerrado, alElegir: cargar });
  cargar(primero);
  return h('div', { style: 'display:flex;flex-direction:column;gap:12px' }, cal, horas);
}

// Escoger servicios por Manos y Pies: cada botón abre su menú y se puede uno de cada uno.
export function menuManosPies({ servicios, elegidos = [], detalle, alCambiar }) {
  const ZONAS = [['manos', '🖐', 'Manos'], ['pies', '🦶', 'Pies']];
  const sel = {};
  for (const id of elegidos) {
    const s = servicios.find(x => x.id === id);
    if (s) sel[s.zona === 'pies' || (s.zona === 'ambos' && sel.manos) ? 'pies' : 'manos'] = id;
  }
  let abierto = null;
  const caja = h('div', { className: 'lista' });
  const ids = () => [...new Set([sel.manos, sel.pies].filter(Boolean))];
  const dibujar = () => caja.replaceChildren(
    h('div', { className: 'zonas' }, ZONAS.map(([zona, icono, nombre]) => {
      const s = servicios.find(x => x.id === sel[zona]);
      return h('button', { type: 'button', className: `zona${s ? ' con' : ''}`, 'aria-expanded': String(abierto === zona),
        onclick: () => { abierto = abierto === zona ? null : zona; dibujar(); } },
        h('span', { className: 'icono', 'aria-hidden': 'true' }, icono), h('strong', {}, nombre),
        h('span', { className: 'suave' }, s ? s.nombre : ids().length ? 'Agregar (opcional)' : 'Toca para escoger'));
    })),
    ...(abierto ? [h('div', { className: 'grid-servicios' }, servicios.filter(s => s.zona === abierto || s.zona === 'ambos' || !s.zona).map(s =>
      h('button', { type: 'button', className: 'tarjeta-servicio', 'aria-pressed': String(sel[abierto] === s.id), onclick: () => {
        sel[abierto] = sel[abierto] === s.id ? null : s.id;
        abierto = null;
        dibujar();
        alCambiar(ids());
      } }, h('strong', {}, s.nombre), detalle?.(s))))] : []));
  dibujar();
  return caja;
}

// Lo escogido, renglón por renglón, con la suma. lineas = [[nombre, precio]].
export function desglose(lineas) {
  const total = lineas.reduce((t, [, p]) => t + p, 0);
  const sinPrecio = lineas.some(([, p]) => !p);
  return h('div', { className: 'tarjeta desglose' },
    lineas.map(([n, p]) => h('div', {}, h('span', {}, n), h('span', {}, p ? pesos(p) : 'Por confirmar'))),
    total > 0 && h('div', { className: 'suma' }, h('strong', {}, sinPrecio ? 'Total sin lo pendiente' : 'Total'), h('strong', {}, pesos(total))));
}

export function campo(texto, props) {
  const entrada = h(props.tag || 'input', { ...props, tag: null });
  return [h('label', {}, texto, entrada), entrada];
}

// Campo de dinero: muestra 50.000 y acepta lo que se escriba con o sin puntos.
const conPuntos = v => { const n = String(v ?? '').replace(/\D/g, '').slice(0, 8); return n && Number(n).toLocaleString('es-CO'); };
export function campoDinero(texto, props) {
  const [etiqueta, entrada] = campo(texto, { ...props, type: 'text', inputMode: 'numeric', value: conPuntos(props.value),
    placeholder: conPuntos(props.placeholder), // Se ordena al salir del campo: hacerlo mientras se escribe movía el cursor.
    oninput: ev => ev.target.setCustomValidity(dinero(ev.target) > 10000000 ? 'El máximo es 10.000.000.' : ''),
    onchange: ev => { ev.target.value = conPuntos(dinero(ev.target) || ev.target.value); } });
  return [etiqueta, entrada];
}
// Ignora los centavos ("50.000,00").
export const dinero = entrada => Number(entrada.value.replace(/,\d{0,2}\s*$/, '').replace(/\D/g, ''));

// Países con su indicativo. Los nombres los pone el navegador en español.
const INDICATIVOS = { CO: '57', VE: '58', EC: '593', PE: '51', PA: '507', CR: '506', MX: '52', US: '1', CA: '1', DO: '1', ES: '34',
  CL: '56', AR: '54', BR: '55', BO: '591', PY: '595', UY: '598', GT: '502', HN: '504', SV: '503', NI: '505', CU: '53',
  IT: '39', FR: '33', DE: '49', GB: '44', PT: '351', NL: '31', CH: '41', AU: '61' };
const region = new Intl.DisplayNames(['es'], { type: 'region' });
export const nombrePais = c => (c in INDICATIVOS ? region.of(c) : 'Otro país');
export function selectorPais(valor = 'CO') {
  const [l, e] = campo('País', { tag: 'select' });
  const codigos = Object.keys(INDICATIVOS).sort((a, b) => (b === 'CO') - (a === 'CO') || nombrePais(a).localeCompare(nombrePais(b), 'es'));
  e.append(...codigos.map(c => h('option', { value: c }, `${nombrePais(c)} (+${INDICATIVOS[c]})`)), h('option', { value: 'ZZ' }, 'Otro país'));
  e.value = valor in INDICATIVOS ? valor : 'ZZ';
  return [l, e];
}
// Guarda el número con indicativo para que WhatsApp funcione desde cualquier país.
export function telefonoCompleto(pais, numero) {
  const n = numero.trim().replace(/^00/, '+');
  if (!n || n.startsWith('+')) return n;
  const cifras = n.replace(/\D/g, ''), d = INDICATIVOS[pais];
  // En "otro país", o si ya escribió el indicativo sin "+", no se le antepone nada.
  if (!d || (cifras.startsWith(d) && cifras.length >= d.length + 10)) return `+${cifras}`;
  return `+${d} ${n.replace(/^0+/, '')}`;
}

const ERRORES_ACCESO = {
  'Invalid login credentials': 'Correo o contraseña incorrectos.',
  'User already registered': 'Ese correo ya tiene cuenta. Entra con tu contraseña.',
  'email rate limit exceeded': 'Demasiados intentos. Espera unos minutos.',
};
// Pantalla para poner una contraseña nueva (enlace del correo o clave temporal).
// Con `actual` (cambio voluntario) se pide la contraseña de ahora y se puede volver.
export function pantallaNuevaClave(motivo, alTerminar, actual) {
  const [l0, anterior] = campo('Tu contraseña actual', { type: 'password', required: true, autocomplete: 'current-password' });
  const [l1, clave] = campo('Contraseña nueva (mínimo 8)', { type: 'password', required: true, minLength: 8, autocomplete: 'new-password' });
  const [l2, otra] = campo('Repítela', { type: 'password', required: true, minLength: 8, autocomplete: 'new-password' });
  pintar(h('h1', {}, 'Pon tu contraseña'), h('p', { className: 'suave' }, motivo),
    h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
      if (clave.value !== otra.value) return aviso('Las dos contraseñas no son iguales.');
      if (actual) {
        const { error } = await sb.auth.signInWithPassword({ email: actual.correo, password: anterior.value });
        if (error) return aviso(error.code === 'invalid_credentials' ? 'La contraseña actual no es correcta.' : 'No se pudo comprobar. Revisa tu internet e intenta de nuevo.');
      }
      const { error } = await sb.auth.updateUser({ password: clave.value });
      if (error) return aviso(error.message.includes('different from the old') ? 'Usa una contraseña distinta a la anterior.' : error.message);
      recuperando = false;
      await sb.auth.signOut({ scope: 'others' }); // cierra la sesión en otros equipos
      aviso('Contraseña guardada.');
      await alTerminar();
    }) }, actual && l0, l1, l2, h('button', { className: 'principal' }, 'Guardar contraseña')),
    actual && h('button', { type: 'button', onclick: actual.volver }, 'Volver'));
}

// "Olvidé mi contraseña": enlace al correo si está configurado; si no, por WhatsApp con el spa.
async function olvideClave(correoEscrito, volver, esClienta) {
  const { data, error } = await sb.rpc('contacto_spa');
  if (error) return aviso('No hay conexión. Intenta de nuevo.');
  const wa = esClienta && data?.whatsapp && enlaceWhatsApp(data.whatsapp,
    'Hola, olvidé mi contraseña de la app.' + (correoEscrito ? ' Mi correo es ' + correoEscrito : ''));
  const [l, correo] = campo('Tu correo', { type: 'email', required: true, value: correoEscrito });
  pintar(h('h1', {}, 'Recuperar contraseña'),
    data?.correo && h('form', { className: 'tarjeta', onsubmit: unaVez(async () => {
      const { error } = await sb.auth.resetPasswordForEmail(correo.value.trim(), { redirectTo: location.origin + location.pathname });
      aviso(error ? 'No se pudo enviar. Intenta en unos minutos.' : 'Si ese correo tiene cuenta, te llegará un enlace. Revisa también el correo no deseado.');
    }) }, l, h('button', { className: 'principal' }, 'Enviarme el enlace')),
    !esClienta && !data?.correo && h('p', {}, 'La recuperación por correo todavía no está activada.'),
    esClienta && h('div', { className: 'tarjeta' },
      h('p', {}, 'Escríbele a Alejandra y ella te da una contraseña temporal.'),
      wa && h('a', { className: 'boton boton-wa', href: wa, target: '_blank', rel: 'noopener' }, 'Escribirle por WhatsApp')),
    h('button', { onclick: volver }, 'Volver'));
}

export function formularioDeAcceso({ permitirRegistro }) {
  let registro = false;
  const dibujar = () => {
    const [lNombre, nombre] = campo('Nombre completo', { required: true, maxLength: 120, autocomplete: 'name' });
    const [lPais, pais] = selectorPais();
    const [lTel, tel] = campo('WhatsApp', { type: 'tel', required: true, maxLength: 24, autocomplete: 'tel' });
    const [lCorreo, correo] = campo('Correo', { type: 'email', required: true, autocomplete: 'email' });
    const [lClave, clave] = campo('Contraseña (mínimo 8)', { type: 'password', required: true, minLength: 8, autocomplete: registro ? 'new-password' : 'current-password' });
    const [lOtra, otra] = campo('Repite tu contraseña', { type: 'password', required: registro, minLength: 8, autocomplete: 'new-password' });
    const enviar = h('button', { className: 'principal' }, registro ? 'Crear mi cuenta' : 'Entrar');
    pintar(
      h('div', { className: 'acceso-hero' },
        h('img', { src: 'img/logo.jpeg', alt: 'Logo de Rous Spa' }),
        h('h1', {}, 'Rous Spa'),
        h('span', { className: 'subtitulo' }, permitirRegistro ? 'By Alejandra Arbelaez · Nails Spa' : 'Panel de administración')),
      permitirRegistro && h('div', { className: 'segmento', role: 'tablist' },
        h('button', { type: 'button', 'aria-pressed': String(!registro), onclick: () => { if (registro) { registro = false; dibujar(); } } }, 'Ya tengo cuenta'),
        h('button', { type: 'button', 'aria-pressed': String(registro), onclick: () => { if (!registro) { registro = true; dibujar(); } } }, 'Soy nueva')),
      h('form', {
        className: 'tarjeta',
        onsubmit: async ev => {
          ev.preventDefault();
          if (registro && clave.value !== otra.value) return aviso('Las dos contraseñas no son iguales.');
          enviar.disabled = true;
          try {
            const { data, error } = registro
              ? await sb.auth.signUp({ email: correo.value.trim(), password: clave.value, options: { data: { nombre: nombre.value.trim(), telefono: telefonoCompleto(pais.value, tel.value), pais: pais.value } } })
              : await sb.auth.signInWithPassword({ email: correo.value.trim(), password: clave.value });
            if (error) return aviso(ERRORES_ACCESO[error.message] ?? error.message);
            if (registro && !data.session) aviso('Revisa tu correo para confirmar la cuenta.');
          } catch { aviso('No hay conexión. Intenta de nuevo.'); }
          finally { enviar.disabled = false; }
        },
      }, registro && [lPais, lNombre, lTel], lCorreo, lClave, registro && lOtra, enviar),
      !registro && h('button', { type: 'button', className: 'discreto', onclick: unaVez(() => olvideClave(correo.value.trim(), dibujar, permitirRegistro)) }, 'Olvidé mi contraseña'));
  };
  dibujar();
}

// Muestra el acceso o la aplicación según haya sesión.
export function arrancar({ permitirRegistro, alEntrar, alSalir }) {
  const salir = document.getElementById('salir');
  salir.addEventListener('click', async () => {
    // Sin internet o si tarda, igual se sale.
    await Promise.race([olvidarAvisos().catch(() => {}), new Promise(r => setTimeout(r, 3000))]);
    await sb.auth.signOut();
  });
  let actual;
  sb.auth.onAuthStateChange((_evento, sesion) => {
    const id = sesion?.user.id ?? null;
    if (id === actual) return;
    actual = id;
    escuchar(!!id);
    salir.hidden = !id;
    document.body.classList.toggle('en-acceso', !id);
    // setTimeout: supabase-js no permite consultar dentro de este aviso.
    setTimeout(async () => {
      if (!id) {
        recuperando = false;
        alSalir?.();
        formularioDeAcceso({ permitirRegistro });
        if (enlaceVencido) aviso('Ese enlace ya venció o ya se usó. Pide uno nuevo.');
        enlaceVencido = false;
        return;
      }
      const entrar = async () => {
        try { await alEntrar(sesion.user); }
        catch { pintar(h('p', {}, 'No se pudo cargar.'), h('button', { onclick: () => location.reload() }, 'Reintentar')); }
      };
      enlaceVencido = false; // con sesión abierta no hace falta avisar después
      if (recuperando) return pantallaNuevaClave('Entraste con el enlace del correo.', entrar);
      await entrar();
    }, 0);
  });
  iniciarInstalacion();
  vigilarVersion();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

export const enlaceWhatsApp = (numero, texto) => {
  const n = String(numero).replace(/\D/g, '');
  // Un número de 10 cifras sin "+" se toma como colombiano.
  return n && `https://wa.me/${n.length === 10 && !String(numero).trim().startsWith('+') ? '57' + n : n}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
};

// Archivo de calendario (.ics) con avisos 24 y 2 horas antes. Funciona con Google, Apple y Outlook.
export function descargarEvento({ id, inicia, termina, titulo }) {
  const utc = iso => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const limpio = t => t.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
  const alarma = cuando => ['BEGIN:VALARM', `TRIGGER:${cuando}`, 'ACTION:DISPLAY', `DESCRIPTION:${limpio(titulo)}`, 'END:VALARM'];
  const texto = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Rous Spa//Citas//ES', 'BEGIN:VEVENT', `UID:${id}@rousspa`,
    `DTSTAMP:${utc(Date.now())}`, `DTSTART:${utc(inicia)}`, `DTEND:${utc(termina)}`, `SUMMARY:${limpio(titulo)}`,
    ...alarma('-P1D'), ...alarma('-PT2H'), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/calendar;charset=utf-8' }));
  const enlace = h('a', { href: url, download: 'cita-rous-spa.ics', hidden: true });
  document.body.append(enlace); // en iPhone el enlace debe estar en la página
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Instalar como aplicación (PWA). Android y Chrome ofrecen el botón; en iPhone se hace desde Compartir.
let oferta;
const instalada = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
export function iniciarInstalacion() {
  const caja = h('div', { className: 'instalar' });
  const pintarCaja = () => {
    if (instalada()) return caja.replaceChildren();
    if (oferta) return caja.replaceChildren(h('button', { onclick: async () => { oferta.prompt(); await oferta.userChoice; oferta = null; pintarCaja(); } }, 'Instalar la app en este equipo'));
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return caja.replaceChildren(h('p', { className: 'suave' }, 'Para instalarla en tu iPhone: botón Compartir y luego "Agregar a inicio".'));
    caja.replaceChildren();
  };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); oferta = e; pintarCaja(); });
  addEventListener('appinstalled', () => { oferta = null; caja.replaceChildren(); });
  app.after(caja);
  pintarCaja();
}
