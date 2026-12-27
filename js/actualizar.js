// Aviso "Nueva versión disponible": compara la versión que está abierta con la publicada.
import { h } from './comun.js';
import { VERSION } from './version.js';

export function vigilarVersion() {
  let visto = false;
  const revisar = async () => {
    if (visto || document.visibilityState !== 'visible') return;
    try {
      const r = await fetch('version.json', { cache: 'no-store' });
      if (!r.ok) return;
      const { version } = await r.json();
      if (visto || !version || version === VERSION) return;
      visto = true;
      mostrar();
    } catch { /* sin internet: se revisa después */ }
  };
  addEventListener('focus', revisar);
  document.addEventListener('visibilitychange', revisar);
  setInterval(revisar, 5 * 60000);
  revisar();
}

function mostrar() {
  const boton = h('button', { type: 'button', onclick: async () => {
    boton.disabled = true;
    boton.textContent = 'Actualizando…';
    // Se traen de nuevo los archivos antes de recargar, para no quedarse con los guardados.
    const archivos = [location.pathname, 'css/estilos.css', ...performance.getEntriesByType('resource')
      .map(r => r.name).filter(n => n.startsWith(location.origin) && n.endsWith('.js'))];
    await Promise.allSettled(archivos.map(a => fetch(a, { cache: 'reload' })));
    location.reload();
  } }, 'Actualizar');
  document.body.append(h('div', { id: 'nueva-version', role: 'status' }, h('strong', {}, 'Nueva versión disponible'), boton));
}
