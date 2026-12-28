// Calendario por horas (semana o día) con citas que se arrastran, como en Google Calendar.
import { h, fechaDe, fechaLarga, hora, hoy, instante } from './comun.js';

const PASO = 15;          // minutos a los que "salta" una cita al soltarla
const ALTO = 1;           // píxeles por minuto
const ESPERA_DEDO = 350;  // en el celular hay que dejar el dedo para arrastrar; así se puede seguir deslizando

export const sumarDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const diaSemana = f => new Date(f + 'T12:00:00Z').getUTCDay();
export const lunesDe = f => sumarDias(f, -((diaSemana(f) + 6) % 7));
// Colombia siempre es UTC-5.
const minutos = iso => { const d = new Date(Date.parse(iso) - 5 * 36e5); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const enMinutos = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function rejilla({ dias, citas, bloqueos, horarios, cerrados, nombreDe, alTocarCita, alTocarHueco, alMover }) {
  const visibles = citas.filter(c => c.estado !== 'cancelada' && dias.includes(fechaDe(c.inicia)));
  const tramos = [...horarios.map(x => [enMinutos(x.abre), enMinutos(x.cierra)]),
    ...[...visibles, ...bloqueos.filter(b => dias.includes(fechaDe(b.inicia)))].map(x => [minutos(x.inicia), minutos(x.termina) || 1440])];
  const desde = Math.max(0, Math.floor((Math.min(8 * 60, ...tramos.map(t => t[0]))) / 60) * 60);
  const hasta = Math.min(1440, Math.ceil((Math.max(19 * 60, ...tramos.map(t => t[1]))) / 60) * 60);
  const alto = (hasta - desde) * ALTO;
  const caja = (ini, fin) => `top:${(ini - desde) * ALTO}px;height:${Math.max(18, (fin - ini) * ALTO)}px`;

  const columnas = dias.map(f => {
    const abierto = cerrados.includes(f) ? [] : horarios.filter(x => x.dia_semana === diaSemana(f));
    const col = h('div', { className: 'rejilla-dia', 'data-fecha': f, style: `height:${alto}px` },
      abierto.map(x => h('div', { className: 'abierto', style: caja(enMinutos(x.abre), enMinutos(x.cierra)) })),
      bloqueos.filter(b => fechaDe(b.inicia) === f).map(b =>
        h('div', { className: 'bloqueado', style: caja(minutos(b.inicia), minutos(b.termina) || 1440) }, b.motivo || 'Bloqueado')),
      // Las de "No asistió" van primero: si el espacio se volvió a usar, la nueva queda encima.
      visibles.filter(c => fechaDe(c.inicia) === f).sort((a, b) => (b.estado === 'no_asistio') - (a.estado === 'no_asistio')).map(c => evento(c)));
    col.addEventListener('click', ev => {
      if (ev.target.closest('.evento')) return;
      const m = desde + (ev.clientY - col.getBoundingClientRect().top) / ALTO;
      alTocarHueco(f, hhmm(Math.floor(m / 30) * 30));
    });
    return col;
  });

  function evento(c) {
    const ini = minutos(c.inicia), dura = Math.round((Date.parse(c.termina) - Date.parse(c.inicia)) / 6e4);
    const movible = c.estado === 'pendiente' || c.estado === 'confirmada';
    // En la semana las columnas son angostas: hora corta y primer nombre.
    const corta = iso => (dias.length > 1 ? hora(iso).replace(/\s*[ap]\.\s*m\./, '') : hora(iso));
    const cuando = h('b', {}, corta(c.inicia));
    const e = h('button', { type: 'button', className: `evento ${c.estado}${movible ? ' movible' : ''}`, style: caja(ini, ini + dura),
      'aria-label': `${fechaLarga(fechaDe(c.inicia))}, ${hora(c.inicia)}, ${nombreDe(c)}` },
      cuando, h('span', {}, dias.length > 1 ? nombreDe(c).split(' ')[0] : `${nombreDe(c)} · ${[c.servicios.nombre, ...(c.cita_extras ?? []).map(x => x.nombre)].join(' + ')}`));
    let toque = null, arrastrando = false, huboArrastre = false, destino = null, reloj;

    const empezar = () => {
      if (!e.isConnected) return soltar(true);
      arrastrando = huboArrastre = true;
      e.classList.add('arrastrando');
      try { e.setPointerCapture(toque.id); } catch { /* el dedo ya se levantó */ }
      navigator.vibrate?.(20);
    };
    const seguir = ev => {
      // La columna bajo el puntero decide el día; la altura decide la hora.
      const col = columnas.find(x => { const r = x.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; })
        ?? columnas.find(x => x.dataset.fecha === (destino?.fecha ?? fechaDe(c.inicia)));
      const r = col.getBoundingClientRect();
      const m = Math.min(1440 - dura, Math.max(0, Math.round((desde + (ev.clientY - toque.dentro - r.top) / ALTO) / PASO) * PASO));
      destino = { fecha: col.dataset.fecha, min: m };
      if (e.parentElement !== col) { col.append(e); try { e.setPointerCapture(toque.id); } catch { /* el dedo ya se levantó */ } }
      e.style.top = `${(m - desde) * ALTO}px`;
      cuando.textContent = corta(instante(destino.fecha, hhmm(m)));
      // Cerca del borde, la pantalla se desliza sola.
      if (ev.clientY < 130) scrollBy({ top: -12, behavior: 'instant' }); else if (ev.clientY > innerHeight - 110) scrollBy({ top: 12, behavior: 'instant' });
    };
    const mover = ev => {
      // El botón del ratón se soltó donde no nos enteramos.
      if (!toque.dedo && !(ev.buttons & 1)) return soltar(true);
      if (!arrastrando) {
        if (Math.hypot(ev.clientX - toque.x, ev.clientY - toque.y) <= 8) return;
        if (toque.dedo) return soltar(true); // estaba deslizando la pantalla
        empezar();
      }
      if (arrastrando) seguir(ev);
    };
    // Se escucha en toda la ventana desde que se presiona: si el puntero sale de la cita, no queda pegada.
    const propio = f => ev => { if (toque && ev.pointerId === toque.id) f(ev); };
    const enVentana = [['pointermove', propio(mover)], ['pointerup', propio(() => soltar(false))], ['pointercancel', propio(() => soltar(true))]];
    const soltar = async cancelado => {
      clearTimeout(reloj);
      for (const [tipo, f] of enVentana) removeEventListener(tipo, f);
      const fue = arrastrando, a = destino;
      toque = null; arrastrando = false; destino = null;
      e.classList.remove('tocando'); // mientras está presionada, la agenda no se redibuja
      if (!fue) return;
      e.classList.remove('arrastrando');
      const cambio = !cancelado && a && (a.fecha !== fechaDe(c.inicia) || a.min !== ini);
      await alMover(c, cambio ? instante(a.fecha, hhmm(a.min)) : null);
    };

    if (movible) {
      e.addEventListener('pointerdown', ev => {
        if (ev.button) return;
        clearTimeout(reloj);
        huboArrastre = false;
        toque = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, dentro: ev.clientY - e.getBoundingClientRect().top, dedo: ev.pointerType !== 'mouse' };
        e.classList.add('tocando');
        for (const [tipo, f] of enVentana) addEventListener(tipo, f);
        if (toque.dedo) reloj = setTimeout(() => toque && empezar(), ESPERA_DEDO);
      });
      // Mientras se arrastra con el dedo, la pantalla no se desliza.
      e.addEventListener('touchmove', ev => { if (arrastrando) ev.preventDefault(); }, { passive: false });
      e.addEventListener('contextmenu', ev => ev.preventDefault());
    }
    e.addEventListener('click', () => { if (!huboArrastre) alTocarCita(c); huboArrastre = false; });
    return e;
  }

  const horas = [];
  for (let m = desde; m < hasta; m += 60) horas.push(h('span', { style: `top:${(m - desde) * ALTO}px` }, `${(m / 60) % 12 || 12}${m < 720 ? 'a' : 'p'}`));
  const estilo = `grid-template-columns:28px repeat(${dias.length},minmax(0,1fr))`;
  return h('div', { className: `rejilla${dias.length > 1 ? ' semana' : ''}` },
    h('div', { className: 'rejilla-titulos', style: estilo }, h('span'), dias.map(f => h('span', { className: f === hoy() ? 'hoy' : '' },
      new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'short' }).format(new Date(f + 'T12:00:00Z')).replace('.', ''),
      h('b', {}, String(Number(f.slice(8))))))),
    h('div', { className: 'rejilla-cuerpo', style: estilo },
      h('div', { className: 'rejilla-horas', style: `height:${alto}px` }, horas), columnas));
}
