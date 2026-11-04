// =====================================================================
//  JORNAL · pantalla de marcación con rostro (tablet o PC con cámara)
//  Inicio con dos opciones:
//   · Marcar: mirar al frente (3 tomas) y girar la cabeza a un lado y al otro
//     (prueba de vida). Jornal reconoce a la persona y guarda entrada o salida
//     con la hora, la ubicación y el área.
//   · Agregar persona: elegir a alguien de la empresa (o crear uno nuevo),
//     confirmar la autorización y tomar 5 muestras del rostro.
//  Funciona con la sesión del usuario de la empresa (lo normal) o con la llave
//  de una tablet fija.
// =====================================================================
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const R = window.JornalRostro;
  const cfg = window.JORNAL_CONFIG || {};
  const URL_FN = (cfg.SUPABASE_URL || '') + '/functions/v1/marcar-rostro';
  const LS_LLAVE = 'jornal-tablet-llave', LS_EMPRESA = 'jornal-marcar-empresa';
  const sb = window.supabase && cfg.SUPABASE_URL ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

  // Ajustes del reconocimiento (ver RECONOCIMIENTO.md)
  const MUESTRAS_FRENTE = 3, GIRO_MIN = 0.28, FRENTE_MAX = 0.18, MISMA_PERSONA = 0.6;
  const TIEMPO_GIRO = 12000, PAUSA_RESULTADO = 4200, CUADROS_MS = 110, INACTIVO_MS = 25000;

  const ls = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* */ } } };
  let modo = null, empresaId = '', llave = '', sede = null, ubic = null, errorUbic = null;
  let fase = 'pausa', muestras = [], giro = { min: 0, max: 0 }, inicioGiro = 0, ultimaCara = 0, vida = { real: [], live: [] };
  let registro = null;  // { empleado | nuevo, tomas: [], lados }
  let ocupado = false, camaraLista = false, wakeLock = null;

  // ---------------- Utilidades
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hoyLocal = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const plano = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function vista(id) { document.querySelectorAll('.vista-k').forEach((v) => { v.hidden = v.id !== id; }); }
  function leerLlaveUrl() {
    const h = new URLSearchParams(location.hash.slice(1)).get('llave');
    if (h && /^jrn_[0-9a-f]{48}$/.test(h)) { ls.set(LS_LLAVE, h); history.replaceState(null, '', location.pathname + location.search); }
    return ls.get(LS_LLAVE);
  }
  async function llamar(cuerpo) {
    const headers = { 'Content-Type': 'application/json' };
    if (modo === 'sesion') {
      const { data } = await sb.auth.getSession();
      if (!data.session) throw new Error('La sesión se cerró. Vuelve a iniciar sesión.');
      headers.Authorization = 'Bearer ' + data.session.access_token; headers.apikey = cfg.SUPABASE_ANON_KEY;
      cuerpo = { ...cuerpo, empresa_id: empresaId };
    } else headers['x-llave-dispositivo'] = llave;
    const r = await fetch(URL_FN, { method: 'POST', headers, body: JSON.stringify(cuerpo) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
    return d;
  }

  // ---------------- Reloj, red y ubicación
  function tic() {
    const a = new Date();
    $('#hora').textContent = a.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
    const f = a.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
    $('#fecha').textContent = f.charAt(0).toUpperCase() + f.slice(1);
  }
  setInterval(tic, 1000); tic();
  function red(ok, txt) { $('#punto-red').className = 'punto ' + (ok ? 'ok' : 'mal'); $('#txt-red').textContent = txt; }
  function metros(a, b, c, d) { const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(x)); }
  function pintarUbic() {
    const p = $('#punto-gps'), t = $('#txt-gps');
    if (errorUbic) { p.className = 'punto mal'; t.textContent = errorUbic; return; }
    if (!ubic) { p.className = 'punto aviso'; t.textContent = 'Buscando ubicación…'; return; }
    if (!sede) { p.className = 'punto aviso'; t.textContent = `Ubicación lista (±${Math.round(ubic.precision)} m) · sede sin fijar`; return; }
    const dist = Math.round(metros(ubic.lat, ubic.lon, sede.lat, sede.lon));
    const dentro = dist <= sede.radio + Math.min(ubic.precision, 100);
    p.className = 'punto ' + (dentro ? 'ok' : 'mal');
    t.textContent = dentro ? `En la sede · a ${dist} m` : `Fuera de la sede · a ${dist} m`;
  }
  if ('geolocation' in navigator) {
    navigator.geolocation.watchPosition((pos) => { ubic = { lat: pos.coords.latitude, lon: pos.coords.longitude, precision: pos.coords.accuracy || 0 }; errorUbic = null; pintarUbic(); },
      (e) => { errorUbic = e.code === 1 ? 'Ubicación bloqueada: permítela en el navegador' : 'Sin señal de ubicación'; pintarUbic(); },
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 30000 });
  } else errorUbic = 'Este equipo no da ubicación';

  async function mantenerEncendida() { try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* */ } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) mantenerEncendida(); });

  // ---------------- Interfaz de la cámara
  const CIRC = 301.6;
  function progreso(p, clase = '') { $('#anillo').style.strokeDashoffset = String(CIRC * (1 - Math.max(0, Math.min(1, p)))); $('#visor').className = 'visor ' + clase; }
  function decir(t, d = '') { if ($('#titulo').textContent !== t) $('#titulo').textContent = t; $('#detalle').textContent = d; }
  function pasos(lista, n) { $('#pasos').innerHTML = lista.map((t, i) => `<li class="${i + 1 < n ? 'hecho' : i + 1 === n ? 'actual' : ''}">${i + 1} · ${esc(t)}</li>`).join(''); }
  const PASOS_MARCAR = ['Mira al frente', 'Gira a un lado', 'Gira al otro'];
  const PASOS_REG = ['Frente', 'Un lado', 'Otro lado'];

  async function prepararCamara() {
    if (camaraLista) return;
    decir('Preparando la cámara…', 'La primera vez tarda unos segundos mientras se cargan los modelos.'); progreso(0);
    await R.camara($('#video'));
    await R.cargar();
    camaraLista = true; mantenerEncendida();
    bucle();
  }
  function inicio() {
    fase = 'pausa'; registro = null; $('#visor').classList.remove('girando');
    vista('v-inicio');
  }
  async function empezarMarcar() {
    vista('v-camara'); $('#btn-cancelar').hidden = false;
    try { await prepararCamara(); } catch (e) { return errorCamara(e); }
    fase = 'frente'; muestras = []; giro = { min: 0, max: 0 }; vida = { real: [], live: [] }; ultimaCara = Date.now();
    progreso(0); pasos(PASOS_MARCAR, 1); decir('Mira la cámara', 'Pon la cara dentro del círculo.');
  }
  function errorCamara(e) {
    console.error(e);
    decir('No se pudo usar la cámara', e && e.name === 'NotAllowedError' ? 'Permite la cámara en el navegador y vuelve a intentar.' : (e.message || 'Revisa la cámara y recarga la página.'));
    progreso(1, 'mal');
  }
  $('#btn-cancelar').addEventListener('click', inicio);

  // ---------------- Resultado
  const ICONO_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const ICONO_MAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  function tarjeta({ ok, tipo, titulo, hora, datos }) {
    $('#tarjeta').className = 'tarjeta' + (ok ? '' : ' mal');
    $('#icono').innerHTML = ok ? ICONO_OK : ICONO_MAL;
    $('#r-tipo').textContent = tipo; $('#r-nombre').textContent = titulo; $('#r-hora').textContent = hora || '';
    $('#r-datos').innerHTML = (datos || []).filter(Boolean).join('');
    $('#resultado').hidden = false;
    if (navigator.vibrate) navigator.vibrate(ok ? 80 : [60, 60, 60]);
    return new Promise((fin) => setTimeout(() => { $('#resultado').hidden = true; fin(); }, PAUSA_RESULTADO));
  }
  async function mostrarMarcacion(d) {
    if (d.ok) {
      const nom = (d.nombre || '').split(' ')[0];
      await tarjeta({
        ok: true, tipo: d.repetida ? 'Ya estaba registrada' : d.tipo === 'salida' ? 'Salida registrada' : 'Entrada registrada',
        titulo: d.tipo === 'salida' ? `Hasta luego, ${nom}` : `Hola, ${nom}`, hora: d.hora,
        datos: [`<span class="dato">${esc(d.nombre)}</span>`,
          d.area && `<span class="dato">Área: ${esc(d.area)}${d.funcion ? ' · ' + esc(d.funcion) : ''}</span>`,
          d.distancia != null ? `<span class="dato ${d.fuera_zona ? 'mal' : ''}">${d.fuera_zona ? 'Fuera de la sede' : 'En la sede'} · ${d.distancia} m</span>` : '<span class="dato">Sin ubicación</span>'],
      });
    } else {
      await tarjeta({ ok: false, tipo: 'No se registró', titulo: d.mensaje || 'Intenta de nuevo', datos: [(d.motivo === 'no_reconocido' || d.motivo === 'sin_registros') && '<span class="dato">Si no estás registrado, toca «Agregar persona».</span>'] });
    }
  }

  async function enviarMarcacion() {
    fase = 'enviando'; $('#visor').classList.remove('girando'); progreso(1, 'ok'); pasos(PASOS_MARCAR, 4);
    decir('Verificando…', 'Un momento.');
    const media = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
    let d;
    try {
      d = await llamar({ accion: 'marcar', embeddings: muestras.map(R.compacto), lat: ubic ? ubic.lat : null, lon: ubic ? ubic.lon : null, precision: ubic ? ubic.precision : null, vida: { giro: true, real: media(vida.real), live: media(vida.live) } });
      red(true, 'Conectado');
    } catch (e) { d = { ok: false, mensaje: e.message.includes('sesión') ? e.message : 'Sin conexión con Jornal. Intenta de nuevo.' }; red(false, 'Sin conexión'); }
    await mostrarMarcacion(d);
    inicio();
  }

  // ---------------- Bucle de análisis
  async function bucle() {
    const video = $('#video');
    if (!ocupado && (fase === 'frente' || fase === 'girar' || fase === 'reg') && video.readyState >= 2 && $('#resultado').hidden) {
      ocupado = true;
      try { paso(R.evaluar(await R.analizar(video), video.videoWidth, video.videoHeight)); } catch (e) { console.error(e); }
      ocupado = false;
    }
    setTimeout(() => requestAnimationFrame(bucle), CUADROS_MS);
  }
  function anotarVida(ev) { if (ev.real != null) vida.real.push(ev.real); if (ev.live != null) vida.live.push(ev.live); }
  function paso(ev) {
    if (ev.cara) ultimaCara = Date.now();
    if (fase === 'reg') return pasoRegistro(ev);
    if (fase === 'frente') {
      if (Date.now() - ultimaCara > INACTIVO_MS) { inicio(); return; }
      if (!ev.listo) { if (muestras.length && ev.codigo === 'nadie') { muestras = []; } decir(ev.codigo === 'nadie' ? 'Mira la cámara' : ev.mensaje, ev.codigo === 'nadie' ? 'Pon la cara dentro del círculo.' : ''); progreso(muestras.length / MUESTRAS_FRENTE * 0.34); return; }
      if (Math.abs(ev.yaw) > FRENTE_MAX || Math.abs(ev.pitch) > 0.3) { decir('Mira directo a la cámara', 'Con la cabeza derecha.'); return; }
      if (!ev.embedding) return;
      if (muestras.length && R.similitud(ev.embedding, muestras[0]) < MISMA_PERSONA) { muestras = []; decir('Solo una persona a la vez', 'Vamos de nuevo.'); return; }
      muestras.push(ev.embedding); anotarVida(ev);
      progreso(muestras.length / MUESTRAS_FRENTE * 0.34); decir('Quieto un momento…', 'Tomando tu rostro.');
      if (muestras.length >= MUESTRAS_FRENTE) { fase = 'girar'; inicioGiro = Date.now(); giro = { min: 0, max: 0 }; pasos(PASOS_MARCAR, 2); $('#visor').classList.add('girando'); decir('Ahora gira la cabeza despacio', 'Hacia un lado y luego hacia el otro.'); }
      return;
    }
    if (fase === 'girar') {
      if (Date.now() - inicioGiro > TIEMPO_GIRO) { $('#visor').classList.remove('girando'); fase = 'frente'; muestras = []; pasos(PASOS_MARCAR, 1); decir('No alcancé a ver el giro', 'Mira la cámara y vuelve a intentarlo.'); progreso(0); return; }
      if (!ev.cara) { decir('No te veo', 'Vuelve frente a la cámara.'); return; }
      if (ev.embedding && R.similitud(ev.embedding, muestras[0]) < 0.5) { fase = 'frente'; muestras = []; $('#visor').classList.remove('girando'); decir('Solo una persona a la vez', 'Vamos de nuevo.'); return; }
      const y = ev.cara.rotation && ev.cara.rotation.angle ? ev.cara.rotation.angle.yaw : (ev.yaw || 0);
      giro.min = Math.min(giro.min, y); giro.max = Math.max(giro.max, y); anotarVida(ev);
      const a = Math.min(1, giro.max / GIRO_MIN), b = Math.min(1, -giro.min / GIRO_MIN);
      progreso(0.34 + 0.33 * Math.max(a, b) + 0.33 * Math.min(a, b));
      if (Math.max(a, b) >= 1) { pasos(PASOS_MARCAR, 3); decir('Muy bien, ahora al otro lado', ''); }
      if (a >= 1 && b >= 1) enviarMarcacion();
    }
  }

  // ---------------- Agregar persona
  let personas = [], conRostro = new Set(), elegido = null;
  async function abrirAgregar() {
    if (modo !== 'sesion') {
      await tarjeta({ ok: false, tipo: 'Se necesita una sesión', titulo: 'Para agregar personas inicia sesión en este equipo', datos: ['<a class="dato" href="index.html?volver=marcar">Iniciar sesión</a>'] });
      return inicio();
    }
    vista('v-agregar'); $('#ag-error').hidden = true; $('#ag-autoriza').checked = false; elegido = null; $('#ag-elegido').hidden = true;
    ['#ag-nombres', '#ag-apellidos', '#ag-cedula'].forEach((s) => { $(s).value = ''; }); $('#ag-area').value = ''; $('#ag-buscar').value = ''; $('#ag-nueva').open = false;
    $('#ag-lista').innerHTML = '<p class="nota">Cargando personas…</p>';
    try {
      const [{ data: ps, error: e1 }, { data: rs, error: e2 }] = await Promise.all([
        sb.from('empleados').select('id, nombres, apellidos, documento, codigo_biometrico, area, activo').eq('empresa_id', empresaId).neq('activo', false).order('nombres'),
        sb.from('rostros').select('empleado_id').eq('empresa_id', empresaId),
      ]);
      if (e1 || e2) throw e1 || e2;
      personas = ps || []; conRostro = new Set((rs || []).map((r) => r.empleado_id));
      pintarPersonas();
    } catch (e) { $('#ag-lista').innerHTML = `<p class="error">No se pudo cargar la lista: ${esc(e.message)}</p>`; }
    prepararCamara().catch(() => {});
  }
  const nombreDe = (p) => `${p.nombres} ${p.apellidos || ''}`.trim();
  function pintarPersonas() {
    const q = plano($('#ag-buscar').value.trim());
    const lista = personas.filter((p) => !q || plano(`${nombreDe(p)} ${p.documento} ${p.codigo_biometrico || ''}`).includes(q))
      .sort((a, b) => (conRostro.has(a.id) - conRostro.has(b.id)) || nombreDe(a).localeCompare(nombreDe(b))).slice(0, 60);
    $('#ag-lista').innerHTML = lista.map((p) => `<button type="button" class="persona ${elegido && elegido.id === p.id ? 'sel' : ''}" data-id="${p.id}"><span>${esc(nombreDe(p))}<br><small>${esc(String(p.documento).startsWith('ZK-') ? 'Código ' + (p.codigo_biometrico || '') : 'C.C. ' + p.documento)}${p.area ? ' · ' + esc(p.area) : ''}</small></span>${conRostro.has(p.id) ? '<span class="chip-k">Ya registrado</span>' : ''}</button>`).join('')
      || '<p class="nota">Nadie coincide. Si es nueva, ábrela abajo en «Es una persona nueva».</p>';
    $('#ag-lista').querySelectorAll('.persona').forEach((b) => b.addEventListener('click', () => {
      elegido = personas.find((p) => p.id === b.dataset.id); $('#ag-nueva').open = false;
      $('#ag-elegido').hidden = false; $('#ag-elegido').textContent = `Vas a registrar a ${nombreDe(elegido)}${conRostro.has(elegido.id) ? ' (reemplaza el rostro anterior)' : ''}.`;
      pintarPersonas();
    }));
  }
  $('#ag-buscar').addEventListener('input', pintarPersonas);
  $('#ag-nueva').addEventListener('toggle', () => { if ($('#ag-nueva').open) { elegido = null; $('#ag-elegido').hidden = true; pintarPersonas(); } });
  $('#ag-volver').addEventListener('click', inicio);
  $('#ag-seguir').addEventListener('click', () => {
    const err = (t) => { $('#ag-error').textContent = t; $('#ag-error').hidden = false; };
    let nuevo = null;
    if (!elegido) {
      const n = $('#ag-nombres').value.trim();
      if (!n) return err('Elige a una persona de la lista o escribe los nombres de la persona nueva.');
      nuevo = { nombres: n, apellidos: $('#ag-apellidos').value.trim(), cedula: $('#ag-cedula').value.replace(/\D/g, ''), area: $('#ag-area').value || null };
    }
    if (!$('#ag-autoriza').checked) return err('Confirma que la persona autorizó el uso de su rostro.');
    $('#ag-error').hidden = true;
    registro = { empleado: elegido, nuevo, tomas: [], lados: { a: false, b: false } };
    empezarRegistro();
  });
  async function empezarRegistro() {
    vista('v-camara'); $('#btn-cancelar').hidden = false;
    try { await prepararCamara(); } catch (e) { return errorCamara(e); }
    fase = 'reg'; registro.inicio = Date.now(); progreso(0); pasos(PASOS_REG, 1);
    decir('Mira la cámara', `Registrando a ${registro.empleado ? nombreDe(registro.empleado) : registro.nuevo.nombres}.`);
  }
  function pasoRegistro(ev) {
    const g = registro; if (!g) return;
    if (Date.now() - g.inicio > 60000) { fase = 'pausa'; decir('Se acabó el tiempo', 'Revisa la luz y vuelve a intentarlo.'); progreso(1, 'mal'); return; }
    if (!ev.listo || !ev.embedding) { decir(ev.mensaje || 'Mira la cámara', ''); return; }
    if (g.tomas.length && R.similitud(ev.embedding, g.tomas[0].e) < 0.5) { decir('Solo la persona que se registra frente a la cámara', ''); return; }
    const y = ev.yaw, q = ev.cara.faceScore || ev.cara.score || 0;
    if (g.tomas.length < 3) {
      if (Math.abs(y) > 0.15) { decir('Mira directo a la cámara', ''); return; }
      g.tomas.push({ e: ev.embedding, pose: 'frente', q }); decir('Bien, quieto…', '');
    } else {
      pasos(PASOS_REG, 2 + (g.lados.a || g.lados.b ? 1 : 0)); $('#visor').classList.add('girando');
      decir(!g.lados.a && !g.lados.b ? 'Gira un poco la cabeza hacia un lado' : 'Ahora un poco hacia el otro lado', '');
      if (y > 0.18 && y < 0.6 && !g.lados.a) { g.lados.a = true; g.tomas.push({ e: ev.embedding, pose: 'lado_a', q }); }
      else if (y < -0.18 && y > -0.6 && !g.lados.b) { g.lados.b = true; g.tomas.push({ e: ev.embedding, pose: 'lado_b', q }); }
    }
    progreso(g.tomas.length / 5);
    if (g.tomas.length >= 5) guardarRegistro();
  }
  async function guardarRegistro() {
    const g = registro; fase = 'enviando'; $('#visor').classList.remove('girando'); progreso(1, 'ok'); pasos(PASOS_REG, 4);
    decir('Guardando…', '');
    try {
      // ¿Ya está registrado con otro nombre?
      const { data: otros } = await sb.from('rostros').select('empleado_id, embedding').eq('empresa_id', empresaId);
      const propio = g.empleado ? g.empleado.id : null;
      let max = 0, quien = null;
      for (const o of (otros || []).filter((x) => x.empleado_id !== propio)) for (const t of g.tomas.filter((x) => x.pose === 'frente')) { const s = R.similitud(t.e, o.embedding); if (s > max) { max = s; quien = o.empleado_id; } }
      if (max >= 0.6) {
        const p = personas.find((x) => x.id === quien);
        await tarjeta({ ok: false, tipo: 'No se guardó', titulo: `Este rostro ya está registrado${p ? ' como ' + nombreDe(p) : ''}`, datos: ['<span class="dato">Si es la misma persona, borra uno de los registros en Jornal → Empleados.</span>'] });
        return inicio();
      }
      let emp = g.empleado;
      if (!emp) {
        const { data: par } = await sb.from('parametros_legales').select('smmlv').lte('vigente_desde', hoyLocal()).order('vigente_desde', { ascending: false }).limit(1).maybeSingle();
        const fila = { empresa_id: empresaId, nombres: g.nuevo.nombres, apellidos: g.nuevo.apellidos || '', documento: g.nuevo.cedula || 'R-' + Date.now(), area: g.nuevo.area, salario: par ? par.smmlv : 0, fecha_ingreso: hoyLocal() };
        const { data, error } = await sb.from('empleados').insert(fila).select('id, nombres, apellidos').single();
        if (error) throw new Error(/duplicate/i.test(error.message) ? 'Ya existe una persona con esa cédula en la empresa. Búscala en la lista.' : error.message);
        emp = data;
      }
      await sb.from('rostros').delete().eq('empleado_id', emp.id);
      const { error: e2 } = await sb.from('rostros').insert(g.tomas.map((t) => ({ empresa_id: empresaId, empleado_id: emp.id, embedding: R.compacto(t.e), pose: t.pose, calidad: Math.round(t.q * 100) / 100 })));
      if (e2) throw e2;
      await sb.from('empleados').update({ autoriza_biometria: hoyLocal() }).eq('id', emp.id);
      await tarjeta({ ok: true, tipo: 'Persona registrada', titulo: `${nombreDe(emp)} ya puede marcar`, datos: ['<span class="dato">5 tomas guardadas</span>'] });
    } catch (e) {
      await tarjeta({ ok: false, tipo: 'No se guardó', titulo: e.message || 'Intenta de nuevo' });
    }
    inicio();
  }

  // ---------------- Configuración (logo 5 veces): sede y llave de tablet
  let toques = 0, tToques = 0;
  $('#logo').addEventListener('click', () => { const t = Date.now(); toques = t - tToques < 1500 ? toques + 1 : 1; tToques = t; if (toques >= 5) { toques = 0; abrirConfig(); } });
  function abrirConfig(msg, soloLlave) {
    $('#config').hidden = false; $('#cfg-llave').value = llave || '';
    $('#cfg-llave-bloque').hidden = modo === 'sesion';
    $('#cfg-error').hidden = !msg; $('#cfg-error').textContent = msg || '';
    $('#cfg-sede-bloque').hidden = !!soloLlave || !modo;
    $('#cfg-sede-txt').textContent = sede ? `Sede fijada (radio ${sede.radio} m). Puedes cambiarla parado en la sede.` : 'La sede aún no tiene ubicación. Párate en el sitio de trabajo y fíjala.';
  }
  $('#btn-tengo-llave').addEventListener('click', () => abrirConfig('', true));
  $('#cfg-cancelar').addEventListener('click', () => { $('#config').hidden = true; });
  $('#cfg-sede').addEventListener('click', async () => {
    if (!ubic) { $('#cfg-error').hidden = false; $('#cfg-error').textContent = 'Todavía no hay ubicación. Permítela y espera unos segundos.'; return; }
    try { await llamar({ accion: 'sede', lat: ubic.lat, lon: ubic.lon, radio: +$('#cfg-radio').value }); sede = { lat: ubic.lat, lon: ubic.lon, radio: +$('#cfg-radio').value }; pintarUbic(); $('#cfg-sede-txt').textContent = `Sede guardada aquí (±${Math.round(ubic.precision)} m), radio ${sede.radio} m.`; }
    catch (e) { $('#cfg-error').hidden = false; $('#cfg-error').textContent = e.message; }
  });
  $('#form-config').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (modo === 'sesion') { $('#config').hidden = true; return; }
    const k = $('#cfg-llave').value.trim();
    if (!/^jrn_[0-9a-f]{48}$/.test(k)) { $('#cfg-error').hidden = false; $('#cfg-error').textContent = 'La llave empieza por jrn_ y tiene 52 caracteres.'; return; }
    const antes = { modo, llave }; modo = 'llave'; llave = k;
    try { aplicarConfig(await llamar({ accion: 'config' })); ls.set(LS_LLAVE, k); $('#config').hidden = true; inicio(); }
    catch (e) { modo = antes.modo; llave = antes.llave; $('#cfg-error').hidden = false; $('#cfg-error').textContent = e.message; }
  });
  function aplicarConfig(c) {
    $('#empresa').textContent = c.empresa || 'Jornal';
    $('#sede').textContent = c.ubicacion || c.dispositivo || 'Marcación con rostro';
    sede = c.sede; pintarUbic();
    red(true, c.registros ? `Conectado · ${c.registros} rostros registrados` : 'Conectado · aún no hay personas registradas');
    $('#inicio-nota').textContent = c.registros ? 'Toca una opción.' : 'Primero registra a las personas con «Agregar persona».';
  }

  // ---------------- Empresa (modo sesión)
  async function elegirEmpresa() {
    const { data: emps, error } = await sb.from('empresas').select('id, nombre').order('nombre');
    if (error) throw error;
    if (!emps || !emps.length) throw new Error('Tu usuario no tiene empresas asignadas.');
    const pedida = new URLSearchParams(location.search).get('empresa');
    const guardada = ls.get(LS_EMPRESA);
    const e = emps.find((x) => x.id === pedida) || emps.find((x) => x.id === guardada) || (emps.length === 1 ? emps[0] : null);
    if (e) return e.id;
    vista('v-empresas');
    $('#lista-empresas').innerHTML = emps.map((x) => `<button type="button" class="opcion" data-id="${x.id}"><b>${esc(x.nombre)}</b></button>`).join('');
    return new Promise((ok) => $('#lista-empresas').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => ok(b.dataset.id))));
  }

  // ---------------- Inicio
  $('#btn-marcar').addEventListener('click', empezarMarcar);
  $('#btn-agregar').addEventListener('click', abrirAgregar);
  (async function iniciar() {
    llave = leerLlaveUrl();
    let sesion = null;
    try { if (sb) sesion = (await sb.auth.getSession()).data.session; } catch (e) { /* sin sesión */ }
    try {
      if (sesion) {
        modo = 'sesion';
        empresaId = await elegirEmpresa(); ls.set(LS_EMPRESA, empresaId);
        aplicarConfig(await llamar({ accion: 'config' }));
      } else if (llave) {
        modo = 'llave';
        aplicarConfig(await llamar({ accion: 'config' }));
      } else { vista('v-acceso'); red(false, 'Sin sesión'); return; }
      inicio();
      R.cargar().catch(() => {});   // se adelanta la carga de los modelos
    } catch (e) {
      red(false, 'Sin conexión');
      if (modo === 'llave') abrirConfig(e.message, true); else { vista('v-acceso'); $('#v-acceso p').textContent = e.message; }
    }
  })();
  window.addEventListener('pagehide', () => R.detener());
})();
