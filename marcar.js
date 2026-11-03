// =====================================================================
//  JORNAL · tablet de marcación con reconocimiento facial
//  1. La persona se pone frente a la cámara y mira al frente (se toman 3 muestras).
//  2. Gira la cabeza hacia un lado y hacia el otro (prueba de que es una persona
//     real y no una foto). Se verifica que sea el mismo rostro todo el tiempo.
//  3. Se envía la huella del rostro y la ubicación; Jornal reconoce a la persona,
//     decide si es entrada o salida y guarda la marcación.
// =====================================================================
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const R = window.JornalRostro;
  const cfg = window.JORNAL_CONFIG || {};
  const URL_FN = (cfg.SUPABASE_URL || '') + '/functions/v1/marcar-rostro';
  const CLAVE_LS = 'jornal-tablet-llave';

  // Ajustes del flujo (afinados para tablets en recepción con luz normal)
  const MUESTRAS_FRENTE = 3;      // tomas de frente que se envían
  const GIRO_MIN = 0.28;          // radianes (~16°) que debe girar hacia cada lado
  const FRENTE_MAX = 0.18;        // radianes: se considera "de frente"
  const MISMA_PERSONA = 0.6;      // similitud mínima entre las tomas de frente (durante el giro se exige 0,5)
  const TIEMPO_GIRO = 12000;      // ms para completar el giro
  const PAUSA_RESULTADO = 4200;   // ms que se muestra el resultado
  const CUADROS_MS = 110;         // pausa entre análisis

  let llave = leerLlave();
  let ubic = null, errorUbic = null, sede = null;
  let fase = 'cargando', muestras = [], giro = { min: 0, max: 0 }, inicioGiro = 0, vida = { real: [], live: [] };
  let ocupado = false, wakeLock = null;

  function leerLlave() {
    const h = new URLSearchParams(location.hash.slice(1)).get('llave');
    if (h && /^jrn_[0-9a-f]{48}$/.test(h)) { try { localStorage.setItem(CLAVE_LS, h); } catch (e) { /* sin almacenamiento */ } history.replaceState(null, '', location.pathname); return h; }
    try { return localStorage.getItem(CLAVE_LS) || ''; } catch (e) { return ''; }
  }
  async function llamar(cuerpo, k = llave) {
    const r = await fetch(URL_FN, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-llave-dispositivo': k }, body: JSON.stringify(cuerpo) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
    return d;
  }

  // ---------------- Reloj y estado
  function tic() {
    const ahora = new Date();
    $('#hora').textContent = ahora.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
    const f = ahora.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
    $('#fecha').textContent = f.charAt(0).toUpperCase() + f.slice(1);
  }
  setInterval(tic, 1000); tic();
  function red(ok, txt) { $('#punto-red').className = 'punto ' + (ok ? 'ok' : 'mal'); $('#txt-red').textContent = txt; }

  // ---------------- Ubicación
  function metros(a, b, c, d) { const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(x)); }
  function pintarUbic() {
    const p = $('#punto-gps'), t = $('#txt-gps');
    if (errorUbic) { p.className = 'punto mal'; t.textContent = errorUbic; return; }
    if (!ubic) { p.className = 'punto aviso'; t.textContent = 'Buscando ubicación…'; return; }
    if (!sede) { p.className = 'punto aviso'; t.textContent = `Ubicación lista (±${Math.round(ubic.precision)} m) · sede sin configurar`; return; }
    const dist = Math.round(metros(ubic.lat, ubic.lon, sede.lat, sede.lon));
    const dentro = dist <= sede.radio + Math.min(ubic.precision, 100);
    p.className = 'punto ' + (dentro ? 'ok' : 'mal');
    t.textContent = dentro ? `En la sede · a ${dist} m` : `Fuera de la sede · a ${dist} m`;
  }
  if ('geolocation' in navigator) {
    navigator.geolocation.watchPosition((pos) => {
      ubic = { lat: pos.coords.latitude, lon: pos.coords.longitude, precision: pos.coords.accuracy || 0 }; errorUbic = null; pintarUbic();
    }, (e) => { errorUbic = e.code === 1 ? 'Ubicación bloqueada: permítela en el navegador' : 'Sin señal de ubicación'; pintarUbic(); },
    { enableHighAccuracy: true, maximumAge: 60000, timeout: 30000 });
  } else { errorUbic = 'Este equipo no da ubicación'; }

  // ---------------- Pantalla encendida
  async function mantenerEncendida() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* no disponible */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) mantenerEncendida(); });
  document.addEventListener('click', () => {
    mantenerEncendida();
    if (!document.fullscreenElement && document.documentElement.requestFullscreen && $('#config').hidden) document.documentElement.requestFullscreen().catch(() => {});
  });

  // ---------------- Interfaz del flujo
  const CIRC = 301.6;
  function progreso(p, clase = '') {
    $('#anillo').style.strokeDashoffset = String(CIRC * (1 - Math.max(0, Math.min(1, p))));
    $('#visor').className = 'visor ' + clase;
  }
  function decir(t, d = '') { if ($('#titulo').textContent !== t) $('#titulo').textContent = t; $('#detalle').textContent = d; }
  function pasos(n) { document.querySelectorAll('#pasos li').forEach((li) => { const k = +li.dataset.paso; li.className = k < n ? 'hecho' : k === n ? 'actual' : ''; }); }
  function reiniciar(msg) {
    fase = 'frente'; muestras = []; giro = { min: 0, max: 0 }; vida = { real: [], live: [] };
    $('#visor').classList.remove('girando'); progreso(0); pasos(1);
    decir(msg || 'Mira la cámara para marcar', msg ? 'Vamos de nuevo.' : 'Ponte frente a la tablet, con la cara dentro del círculo.');
  }

  const ICONO_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const ICONO_MAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function mostrarResultado(d) {
    const ok = d.ok;
    $('#tarjeta').className = 'tarjeta' + (ok ? '' : ' mal');
    $('#icono').innerHTML = ok ? ICONO_OK : ICONO_MAL;
    if (ok) {
      $('#r-tipo').textContent = d.repetida ? 'Ya estaba registrada' : d.tipo === 'salida' ? 'Salida registrada' : 'Entrada registrada';
      $('#r-nombre').textContent = d.tipo === 'salida' ? `Hasta luego, ${d.nombre.split(' ')[0]}` : `Hola, ${d.nombre.split(' ')[0]}`;
      $('#r-hora').textContent = d.hora || '';
      const datos = [
        `<span class="dato">${esc(d.nombre)}</span>`,
        d.area && `<span class="dato">Área: ${esc(d.area)}${d.funcion ? ' · ' + esc(d.funcion) : ''}</span>`,
        d.distancia != null ? `<span class="dato ${d.fuera_zona ? 'mal' : ''}">${d.fuera_zona ? 'Fuera de la sede' : 'En la sede'} · ${d.distancia} m</span>` : '<span class="dato">Sin ubicación</span>',
      ];
      $('#r-datos').innerHTML = datos.filter(Boolean).join('');
    } else {
      $('#r-tipo').textContent = 'No se registró';
      $('#r-nombre').textContent = d.mensaje || 'Intenta de nuevo';
      $('#r-hora').textContent = '';
      $('#r-datos').innerHTML = '<span class="dato">Si no estás registrado, pide a tu jefe que registre tu rostro en Jornal.</span>';
    }
    $('#resultado').hidden = false;
    if (navigator.vibrate) navigator.vibrate(ok ? 80 : [60, 60, 60]);
    return new Promise((ok2) => setTimeout(() => { $('#resultado').hidden = true; ok2(); }, PAUSA_RESULTADO));
  }

  async function enviar() {
    fase = 'enviando'; $('#visor').classList.remove('girando'); progreso(1, 'ok'); pasos(4);
    decir('Verificando…', 'Un momento.');
    const media = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
    let d;
    try {
      d = await llamar({
        accion: 'marcar', embeddings: muestras.map(R.compacto),
        lat: ubic ? ubic.lat : null, lon: ubic ? ubic.lon : null, precision: ubic ? ubic.precision : null,
        vida: { giro: true, real: media(vida.real), live: media(vida.live) },
      });
      red(true, 'Conectado');
    } catch (e) { d = { ok: false, mensaje: 'Sin conexión con Jornal. Intenta de nuevo.' }; red(false, 'Sin conexión'); }
    await mostrarResultado(d);
    reiniciar();
  }

  // ---------------- Bucle de análisis
  async function bucle() {
    const video = $('#video');
    if (!ocupado && fase !== 'enviando' && fase !== 'pausa' && video.readyState >= 2 && $('#resultado').hidden) {
      ocupado = true;
      try {
        const res = await R.analizar(video);
        paso(R.evaluar(res, video.videoWidth, video.videoHeight));
      } catch (e) { console.error(e); }
      ocupado = false;
    }
    setTimeout(() => requestAnimationFrame(bucle), CUADROS_MS);
  }

  function paso(ev) {
    if (fase === 'frente') {
      if (!ev.listo) { if (muestras.length && ev.codigo === 'nadie') reiniciar(); else decir(ev.codigo === 'nadie' ? 'Mira la cámara para marcar' : ev.mensaje, ev.codigo === 'nadie' ? 'Ponte frente a la tablet, con la cara dentro del círculo.' : ''); progreso(muestras.length / MUESTRAS_FRENTE * 0.34); return; }
      if (Math.abs(ev.yaw) > FRENTE_MAX || Math.abs(ev.pitch) > 0.3) { decir('Mira directo a la cámara', 'Con la cabeza derecha.'); return; }
      if (!ev.embedding) return;
      if (muestras.length && R.similitud(ev.embedding, muestras[0]) < MISMA_PERSONA) { reiniciar('Solo una persona a la vez'); return; }
      muestras.push(ev.embedding); anotarVida(ev);
      progreso(muestras.length / MUESTRAS_FRENTE * 0.34);
      decir('Quieto un momento…', 'Tomando tu rostro.');
      if (muestras.length >= MUESTRAS_FRENTE) { fase = 'girar'; inicioGiro = Date.now(); giro = { min: 0, max: 0 }; pasos(2); $('#visor').classList.add('girando'); decir('Ahora gira la cabeza despacio', 'Hacia un lado y luego hacia el otro.'); }
      return;
    }
    if (fase === 'girar') {
      if (Date.now() - inicioGiro > TIEMPO_GIRO) { reiniciar('No alcancé a ver el giro'); return; }
      if (!ev.cara) { decir('No te veo', 'Vuelve frente a la cámara.'); return; }
      if (ev.embedding && R.similitud(ev.embedding, muestras[0]) < 0.5) { reiniciar('Solo una persona a la vez'); return; }
      const ang = ev.cara.rotation && ev.cara.rotation.angle ? ev.cara.rotation.angle.yaw : ev.yaw || 0;
      giro.min = Math.min(giro.min, ang); giro.max = Math.max(giro.max, ang); anotarVida(ev);
      const ladoA = Math.min(1, giro.max / GIRO_MIN), ladoB = Math.min(1, -giro.min / GIRO_MIN);
      progreso(0.34 + 0.33 * Math.max(ladoA, ladoB) + 0.33 * Math.min(ladoA, ladoB));
      if (Math.max(ladoA, ladoB) >= 1) { pasos(3); decir('Muy bien, ahora al otro lado', ''); }
      if (ladoA >= 1 && ladoB >= 1) enviar();
    }
  }
  function anotarVida(ev) { if (ev.real != null) vida.real.push(ev.real); if (ev.live != null) vida.live.push(ev.live); }

  // ---------------- Configuración (toca el logo 5 veces)
  let toques = 0, tToques = 0;
  $('#logo').addEventListener('click', () => {
    const t = Date.now(); toques = t - tToques < 1500 ? toques + 1 : 1; tToques = t;
    if (toques >= 5) { toques = 0; abrirConfig(); }
  });
  function abrirConfig(msg) {
    fase = 'pausa';
    $('#config').hidden = false; $('#cfg-llave').value = llave || '';
    $('#cfg-error').hidden = !msg; $('#cfg-error').textContent = msg || '';
    $('#cfg-sede-bloque').hidden = !llave;
    $('#cfg-sede-txt').textContent = sede ? `Sede configurada (radio ${sede.radio} m). Puedes cambiarla parado en la sede.` : 'La sede aún no tiene ubicación. Párate en el sitio de trabajo y fíjala.';
  }
  $('#cfg-cancelar').addEventListener('click', () => { if (!llave) return; $('#config').hidden = true; reiniciar(); });
  $('#cfg-sede').addEventListener('click', async () => {
    if (!ubic) { $('#cfg-error').hidden = false; $('#cfg-error').textContent = 'Todavía no hay ubicación. Permite la ubicación y espera unos segundos.'; return; }
    try {
      await llamar({ accion: 'sede', lat: ubic.lat, lon: ubic.lon, radio: +$('#cfg-radio').value });
      sede = { lat: ubic.lat, lon: ubic.lon, radio: +$('#cfg-radio').value }; pintarUbic();
      $('#cfg-sede-txt').textContent = `Sede guardada aquí (±${Math.round(ubic.precision)} m), radio ${sede.radio} m.`;
    } catch (e) { $('#cfg-error').hidden = false; $('#cfg-error').textContent = e.message; }
  });
  $('#form-config').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const k = $('#cfg-llave').value.trim();
    if (!/^jrn_[0-9a-f]{48}$/.test(k)) { $('#cfg-error').hidden = false; $('#cfg-error').textContent = 'La llave empieza por jrn_ y tiene 52 caracteres.'; return; }
    try { const c = await llamar({ accion: 'config' }, k); llave = k; try { localStorage.setItem(CLAVE_LS, k); } catch (e) { /* */ } aplicarConfig(c); $('#config').hidden = true; reiniciar(); }
    catch (e) { $('#cfg-error').hidden = false; $('#cfg-error').textContent = e.message; }
  });
  function aplicarConfig(c) {
    $('#empresa').textContent = c.empresa || 'Jornal';
    $('#sede').textContent = c.ubicacion || c.dispositivo || 'Marcación con rostro';
    sede = c.sede; pintarUbic();
    red(true, c.registros ? `Conectado · ${c.registros} rostros registrados` : 'Conectado · aún no hay rostros registrados');
  }

  // ---------------- Inicio
  (async function iniciar() {
    if (!llave) { abrirConfig(); }
    else {
      try { aplicarConfig(await llamar({ accion: 'config' })); }
      catch (e) { red(false, 'Sin conexión'); if (/inválida|desactivada/i.test(e.message)) abrirConfig(e.message); }
    }
    try {
      await R.camara($('#video'));
      decir('Preparando el reconocimiento…', 'La primera vez tarda unos segundos.');
      await R.cargar();
      if ($('#config').hidden) reiniciar(); else fase = 'pausa';
      mantenerEncendida();
      bucle();
    } catch (e) {
      console.error(e);
      decir('No se pudo usar la cámara', e && e.name === 'NotAllowedError' ? 'Permite la cámara en el navegador y recarga la página.' : (e.message || 'Revisa la cámara y recarga la página.'));
      progreso(1, 'mal');
    }
  })();
  // Al cerrar la configuración con una llave nueva, el bucle sigue corriendo
  window.addEventListener('pagehide', () => R.detener());
})();
