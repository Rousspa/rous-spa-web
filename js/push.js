// Notificaciones en el celular: pide permiso y guarda a dónde avisarle a esta persona.
import { sb, h, pedir, aviso, unaVez } from './comun.js';

const hayPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const aBytes = b64 => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const guardar = s => {
  const { endpoint, keys } = s.toJSON();
  return pedir(sb.rpc('guardar_suscripcion', { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth }));
};

async function activar() {
  // El permiso se pide primero: iPhone solo lo acepta justo después del toque.
  if (await Notification.requestPermission() !== 'granted') return;
  const llave = await pedir(sb.rpc('llave_push'));
  const registro = await navigator.serviceWorker.ready;
  await guardar(await registro.pushManager.getSubscription()
    ?? await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(llave) }));
}

// Tarjeta para activar; si ya está, solo lo dice.
export function tarjetaAvisos(texto) {
  const zona = h('div', {});
  const dibujar = async () => {
    const nota = t => zona.replaceChildren(h('p', { className: 'suave' }, t));
    if (!hayPush()) {
      const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
      return iphone ? nota('Para recibir notificaciones en iPhone: toca Compartir, "Agregar a pantalla de inicio" y abre la app desde ese ícono.') : null;
    }
    if (Notification.permission === 'denied') return nota('Las notificaciones están bloqueadas. Actívalas en los ajustes del celular para esta app.');
    if (Notification.permission === 'granted') {
      const registro = await navigator.serviceWorker.ready;
      const s = await registro.pushManager.getSubscription();
      if (s) { await guardar(s); return nota('🔔 Notificaciones activadas en este equipo.'); }
    }
    zona.replaceChildren(h('div', { className: 'tarjeta' }, h('span', {}, texto),
      h('button', { type: 'button', className: 'principal', onclick: unaVez(async () => {
        try { await activar(); } catch { aviso('No se pudieron activar. Intenta de nuevo.'); }
        await dibujar();
      }) }, 'Activar notificaciones')));
  };
  dibujar().catch(() => {});
  return zona;
}

// Al salir de la cuenta, este equipo deja de recibir sus avisos.
export async function olvidarAvisos() {
  if (!hayPush()) return;
  const registro = await navigator.serviceWorker.getRegistration();
  const s = await registro?.pushManager.getSubscription();
  if (!s) return;
  await sb.rpc('quitar_suscripcion', { p_endpoint: s.endpoint });
  await s.unsubscribe();
}
