/* =====================================================================
   JORNAL · Interfaz
   ===================================================================== */
(function () {
  'use strict';
  const db = window.JornalDatos;
  const C = window.JornalCalc;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
  const $f = (v) => pesos.format(Math.round(+v || 0));
  const h2 = (v) => (+v || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const fechaLarga = (iso) => { const d = C.aFecha(iso); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()].slice(0, 3)}`; };

  const SLUG = (new URLSearchParams(location.search).get('empresa') || '').trim().toLowerCase();
  const esStaff = () => estado.perfil && (estado.perfil.rol === 'admin' || estado.perfil.rol === 'tecnico');
  const esAdmin = () => estado.perfil && estado.perfil.rol === 'admin';
  // Permisos del usuario en la empresa que está viendo (Soporte TI: todo)
  const permisoEmp = () => esStaff() ? { acceso: 'completo', edita_horarios: true, areas: null } : ((estado.permisos || []).find((p) => p.empresa_id === estado.empresaId) || { acceso: 'completo', edita_horarios: false, areas: null });
  const esLider = () => permisoEmp().acceso === 'lider';
  const gestionaUsuarios = () => esAdmin() || !!permisoEmp().gestiona_usuarios;
  const areasPermitidas = () => { const a = permisoEmp().areas; return a && a.length ? a : null; };
  const puedeEditarHorario = (area) => { const p = permisoEmp(); return !!p.edita_horarios && (!areasPermitidas() || areasPermitidas().includes(area || 'Sin área')); };
  const editaAlgunHorario = () => !!permisoEmp().edita_horarios;
  // Un líder solo ve Horarios; quien tiene acceso completo ve todo lo de su empresa
  function aplicarPermisos() {
    const lider = esLider();
    $$('.pestanas [data-vista]').forEach((b) => { if (['empresas', 'parametros', 'usuarios', 'admin'].includes(b.dataset.vista)) return; b.hidden = lider && b.dataset.vista !== 'horarios'; });
    $$('.pestanas [data-vista="admin"]').forEach((b) => { b.hidden = !(esStaff() || gestionaUsuarios()); });
    $$('#subnav-admin [data-vista="usuarios"]').forEach((b) => { b.hidden = !gestionaUsuarios(); });
    if (!esStaff()) vistaAdmin = 'usuarios';
    $$('.ir-marcar').forEach((a) => { a.hidden = lider; });
    $$('#hor-modos [data-modo="comparar"], #hor-modos [data-modo="areas"]').forEach((b) => { b.hidden = lider; });
    $$('#hor-modos .eyebrow, #hor-modos span').forEach((x) => { if (/laborado/i.test(x.textContent)) x.hidden = lider; });
    if (lider && !['planilla', 'programar'].includes(horModo)) horModo = 'planilla';
  }
  const enlaceEmpresa = (e) => `${location.origin}${location.pathname}?empresa=${encodeURIComponent(e.slug)}`;
  const hacerSlug = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\(.*?\)/g, '').replace(/s\.?a\.?s\.?|ltda\.?/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const claveFuerte = (c) => typeof c === 'string' && c.length >= 10 && /[A-Za-z]/.test(c) && /\d/.test(c);
  const estado = { perfil: null, empresas: [], empresaId: null, empleados: [], parametros: [], liquidacion: null, periodo: null, seleccionado: null };
  const empresaActual = () => estado.empresas.find((e) => e.id === estado.empresaId);
  const nombreEmpleado = (e) => (e ? `${e.nombres} ${e.apellidos || ''}`.trim() : 'Sin asignar');

  // Fecha y hora de Colombia (UTC-5), sin depender de la zona del navegador
  const buscable = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const AREAS_BASE = ['Cocina', 'Servicio', 'Host', 'Mantenimiento', 'Barra café', 'Preproducción', 'Barra bar'];
  const hoyLocal = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  function aviso(texto) {
    const el = $('#aviso'); el.textContent = texto; el.hidden = false;
    clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.hidden = true; }, 3500);
  }
  async function intentar(fn) {
    try { return await fn(); } catch (e) { console.error(e); aviso('No se pudo completar: ' + e.message); return undefined; }
  }

  // ------------------------------------------------------------------
  // Arranque y sesión
  // ------------------------------------------------------------------
  // Tema claro / oscuro / automático (sigue al teléfono o al computador)
  const TEMAS = [['auto', '◐', 'automático'], ['claro', '☀', 'claro'], ['oscuro', '☾', 'oscuro']];
  function aplicarTema(t) {
    if (t === 'auto') document.documentElement.removeAttribute('data-tema'); else document.documentElement.dataset.tema = t;
    const x = TEMAS.find((y) => y[0] === t) || TEMAS[0];
    const b = $('#btn-tema'); if (b) { b.textContent = x[1]; b.title = 'Tema: ' + x[2]; }
  }
  let temaActual = 'auto';
  try { temaActual = localStorage.getItem('jornal-tema') || 'auto'; } catch (e) { /* sin almacenamiento */ }
  aplicarTema(temaActual);
  $('#btn-tema').addEventListener('click', () => {
    temaActual = TEMAS[(TEMAS.findIndex((y) => y[0] === temaActual) + 1) % TEMAS.length][0];
    try { localStorage.setItem('jornal-tema', temaActual); } catch (e) { /* sin almacenamiento */ }
    aplicarTema(temaActual);
  });

  // Llegó desde el correo de "Olvidé mi contraseña": al entrar se pide crear una nueva
  const VIENE_DE_RECUPERAR = /type=recovery/.test(location.hash) || /type=recovery/.test(location.search);
  async function iniciar() {
    const sesion = await db.sesion();
    if (!sesion) {
      $('#pantalla-login').hidden = false; $('#app').hidden = true;
      if (SLUG) {
        try {
          const [e] = (await db.rpc('empresa_por_slug', { p_slug: SLUG })) || [];
          const el = $('#login-empresa');
          el.textContent = e ? e.nombre : 'Este enlace no corresponde a ninguna empresa activa.';
          el.hidden = false;
        } catch (err) { /* sin nombre: el ingreso funciona igual */ }
      }
      return;
    }
    $('#pantalla-login').hidden = true;
    estado.perfil = await db.perfil();
    if (VIENE_DE_RECUPERAR && !estado.claveLista) {
      $('#clave-titulo').textContent = 'Crea tu contraseña nueva';
      $('#clave-explica').textContent = 'Escribe una contraseña nueva de mínimo 10 caracteres, con letras y números. Con ella vas a entrar de ahora en adelante.';
      $('#pantalla-clave').hidden = false; $('#app').hidden = true;
      history.replaceState(null, '', location.pathname + location.search.replace(/[?&]type=recovery/, ''));
      return;
    }
    if (estado.perfil.debeCambiar && !estado.claveLista) {
      // contraseña temporal asignada por el administrador: debe cambiarla antes de seguir
      $('#pantalla-clave').hidden = false; $('#app').hidden = true;
      return;
    }
    $('#pantalla-clave').hidden = true; $('#app').hidden = false;
    const ROLES = { admin: 'Administrador', tecnico: 'Técnico', cliente: 'Empresa' };
    $('#usuario-nombre').textContent = `${estado.perfil.nombre} · ${ROLES[estado.perfil.rol] || estado.perfil.rol}`;
    $('#chip-demo').hidden = !db.demo;
    $('#btn-salir').hidden = db.demo;
    // Las empresas cliente no administran empresas ni parámetros legales
    $$('[data-vista="empresas"], [data-vista="parametros"]').forEach((b) => { b.hidden = !esStaff(); });
    $$('[data-vista="usuarios"]').forEach((b) => { b.hidden = !esAdmin(); });
    $$('[data-vista="admin"]').forEach((b) => { b.hidden = !esStaff(); });
    estado.parametros = await db.listar('parametros_legales', { order: 'vigente_desde' });
    estado.permisos = esStaff() ? [] : ((await db.rpc('mis_permisos', {}).catch(() => null)) || []);
    await cargarEmpresas();
    // Si vino desde la pantalla de marcación, vuelve allá con la empresa del usuario
    if (new URLSearchParams(location.search).get('volver') === 'marcar') {
      location.replace('marcar.html' + (estado.empresaId ? '?empresa=' + estado.empresaId : ''));
      return;
    }
    if (!estado.empresas.length) {
      $('#liq-vacio').innerHTML = esStaff()
        ? '<h2>Agrega tu primera empresa</h2><p>Ve a la pestaña Empresas y crea la empresa cliente. Luego importa el archivo de su biométrico en Asistencia.</p>'
        : '<h2>Tu usuario todavía no tiene una empresa asignada</h2><p>Pídele a Soporte TI que te dé acceso a tu empresa.</p>';
    }
    prepararPeriodo();
    aplicarPermisos();
    mostrarVista(esLider() ? 'horarios' : 'tablero');
  }

  $('#form-login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('#login-error'); err.hidden = true;
    try { await db.entrar($('#login-email').value.trim(), $('#login-clave').value); iniciar(); }
    catch (e) { err.textContent = 'Usuario o contraseña incorrectos.'; err.hidden = false; }
  });
  // Olvidé mi contraseña: con correo real llega un enlace; con usuario sin correo, la restablece el administrador
  $('#btn-enlace-correo').addEventListener('click', async () => {
    const nota = $('#login-nota');
    const u = $('#login-email').value.trim();
    if (!u.includes('@') || /@jornal\.local$/i.test(u)) { nota.textContent = 'Escribe tu correo (el de tu cuenta de Jornal) y vuelve a tocar «Entrar sin contraseña».'; $('#login-email').focus(); return; }
    try {
      await db.enlaceIngreso(u, location.origin + location.pathname);
      nota.textContent = `Listo: si ${u} tiene cuenta en Jornal, te llegó un correo con un botón para entrar. Ábrelo en este mismo equipo.`;
    } catch (e) {
      nota.textContent = /rate|seconds|too many/i.test(e.message) ? 'Ya se envió un correo hace poco. Espera unos minutos.' : /signups|not allowed|not found/i.test(e.message) ? 'Ese correo no tiene cuenta en Jornal.' : 'No se pudo enviar el correo: ' + e.message;
    }
  });
  $('#btn-olvide').addEventListener('click', async () => {
    const nota = $('#login-nota');
    const u = $('#login-email').value.trim();
    if (!u) { nota.textContent = 'Escribe primero tu usuario o tu correo, y vuelve a tocar «¿Olvidaste tu contraseña?».'; $('#login-email').focus(); return; }
    if (!u.includes('@') || /@jornal\.local$/i.test(u)) {
      nota.textContent = 'Tu usuario no tiene correo. Pídele al administrador de Jornal que te ponga una contraseña temporal (Ajustes → Usuarios → Restablecer contraseña). Al entrar con ella, Jornal te pide crear la tuya.';
      return;
    }
    try {
      await db.recuperarClave(u, location.origin + location.pathname);
      nota.textContent = `Si ${u} tiene cuenta en Jornal, te llegó un correo con un enlace para crear una contraseña nueva. Revisa también la carpeta de spam.`;
    } catch (e) {
      nota.textContent = /rate|seconds|too many/i.test(e.message) ? 'Ya se envió un correo hace poco. Espera unos minutos y vuelve a intentar.' : 'No se pudo enviar el correo: ' + e.message;
    }
  });
  $('#btn-salir').addEventListener('click', async () => { await db.salir(); location.reload(); });

  $('#form-clave').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('#clave-error'); err.hidden = true;
    const a = $('#clave-nueva').value, b = $('#clave-repite').value;
    if (!claveFuerte(a)) { err.textContent = 'La contraseña debe tener al menos 10 caracteres, con letras y números.'; err.hidden = false; return; }
    if (a !== b) { err.textContent = 'Las dos contraseñas no coinciden.'; err.hidden = false; return; }
    try {
      await db.cambiarClave(a);
      estado.claveLista = true;
      $('#clave-nueva').value = ''; $('#clave-repite').value = '';
      aviso('Contraseña actualizada'); iniciar();
    } catch (e) {
      const igual = /different from the old|same/i.test(e.message);
      err.textContent = igual ? 'La contraseña nueva debe ser distinta a la temporal.' : /weak|at least|should contain/i.test(e.message) ? 'La contraseña debe tener al menos 10 caracteres, con letras y números.' : 'No se pudo guardar: ' + e.message; err.hidden = false;
    }
  });

  async function cargarEmpresas() {
    estado.empresas = await db.listar('empresas', { order: 'nombre' });
    const sel = $('#sel-empresa');
    sel.innerHTML = estado.empresas.length
      ? estado.empresas.map((e) => `<option value="${e.id}">${esc(e.nombre)}</option>`).join('')
      : '<option value="">Primero agrega una empresa</option>';
    if (SLUG && !estado.empresaId) {
      const porSlug = estado.empresas.find((e) => e.slug === SLUG);
      if (porSlug) estado.empresaId = porSlug.id;
      else if (estado.empresas.length) aviso('Tu usuario no tiene acceso a la empresa de este enlace.');
    }
    if (!estado.empresas.find((e) => e.id === estado.empresaId)) estado.empresaId = estado.empresas[0]?.id || null;
    sel.value = estado.empresaId || '';
    // Un usuario de empresa con una sola empresa no necesita el selector
    sel.disabled = !esStaff() && estado.empresas.length <= 1;
    await cargarEmpleados();
  }
  async function cargarEmpleados() {
    // El líder no ve la tabla de empleados (salarios, documentos): solo nombre, área y cargo de sus áreas
    estado.empleados = !estado.empresaId ? [] : esLider()
      ? ((await db.rpc('personas_horario', { p_empresa: estado.empresaId })) || [])
      : await db.listar('empleados', { eq: { empresa_id: estado.empresaId }, order: 'nombres' });
    const opciones = estado.empleados.filter((e) => e.activo !== false).map((e) => `<option value="${e.id}">${esc(nombreEmpleado(e))}</option>`).join('');
    $('#man-empleado').innerHTML = opciones;
    $('#asis-empleado').innerHTML = '<option value="">Todos</option>' + opciones;
  }
  // El botón Marcar abre la pantalla de marcación con la empresa que se está viendo
  document.querySelectorAll('.ir-marcar').forEach((a) => a.addEventListener('click', () => { if (estado.empresaId) a.href = 'marcar.html?empresa=' + estado.empresaId; }));
  $('#sel-empresa').addEventListener('change', async (ev) => {
    estado.empresaId = ev.target.value; limpiarLiquidacion();
    prepararPeriodo();
    await cargarEmpleados(); aplicarPermisos();
    if (esLider() && vistaActual !== 'horarios') mostrarVista('horarios'); else refrescarVistaActual();
  });

  // ------------------------------------------------------------------
  // Pestañas
  // ------------------------------------------------------------------
  let vistaActual = 'tablero', vistaAdmin = 'empresas';
  const VISTAS_ADMIN = ['empresas', 'usuarios', 'parametros'];
  function mostrarVista(v) {
    if (v === 'admin') v = vistaAdmin;
    const enAdmin = VISTAS_ADMIN.includes(v);
    if (enAdmin) vistaAdmin = v;
    vistaActual = v;
    $$('.pestanas button').forEach((b) => {
      const activa = b.dataset.vista === (enAdmin ? 'admin' : v);
      b.classList.toggle('activa', activa);
      if (activa) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('#subnav-admin').hidden = !enAdmin;
    $$('#subnav-admin button').forEach((b) => b.classList.toggle('activa', b.dataset.vista === v));
    $$('.vista').forEach((sec) => { sec.hidden = sec.id !== 'vista-' + v; });
    window.scrollTo(0, 0);
    refrescarVistaActual();
  }
  function refrescarVistaActual() {
    ({ tablero: pintarTablero, horarios: pintarHorarios, empleados: pintarEmpleados, empresas: pintarEmpresas, novedades: pintarNovedades, parametros: pintarParametros, asistencia: verAsistencia, usuarios: pintarUsuarios, reporte: pintarReporte, humana: pintarHumana }[vistaActual] || (() => {}))();
  }
  $$('.pestanas button, #subnav-admin button').forEach((b) => b.addEventListener('click', () => mostrarVista(b.dataset.vista)));

  // En celular las tablas se muestran como tarjetas: cada celda lleva el nombre de su columna
  const etiquetarTablas = () => $$('table.tabla').forEach((t) => {
    const cab = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!cab.length) return;
    t.querySelectorAll('tbody tr, tfoot tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (!td.hasAttribute('colspan') && !td.dataset.th) td.dataset.th = cab[i] || ''; }));
  });
  let etiquetarPendiente = false;
  new MutationObserver(() => { if (etiquetarPendiente) return; etiquetarPendiente = true; requestAnimationFrame(() => { etiquetarPendiente = false; etiquetarTablas(); }); })
    .observe(document.body, { childList: true, subtree: true });

  // La librería de Excel pesa cerca de 900 KB: se descarga solo al importar o exportar
  let promesaXLSX = null;
  function cargarXLSX() {
    if (window.XLSX) return Promise.resolve();
    if (!promesaXLSX) promesaXLSX = new Promise((ok, mal) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
      sc.onload = ok; sc.onerror = () => { promesaXLSX = null; mal(new Error('No se pudo cargar el lector de Excel. Revisa la conexión a internet.')); };
      document.head.appendChild(sc);
    });
    return promesaXLSX;
  }


  // ------------------------------------------------------------------
  // Periodo de liquidación
  // ------------------------------------------------------------------
  // Cortes de la empresa: sin día de corte, quincenas de calendario (1–15 y 16–fin).
  // Con día de corte (p. ej. 13 en La Rufina): 1er corte del 29 del mes anterior al 13,
  // 2º corte del 14 al 28. Lo que se paga el 15 es el corte que cierra el 13.
  const diaCorte = () => { const d = +(empresaActual() || {}).dia_corte; return d >= 1 && d <= 27 ? d : null; };
  const pad2 = (n) => String(n).padStart(2, '0');
  const isoDe = (a, m, d) => `${a}-${pad2(m)}-${pad2(d)}`;
  const ultimoDia = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
  const finQ2 = (a, m, dc) => Math.min(dc + 15, ultimoDia(a, m));
  const mesAnterior = (a, m) => (m === 1 ? [a - 1, 12] : [a, m - 1]);
  function rangoDe(a, m, t) {
    const dc = diaCorte();
    if (!dc) {
      if (t === 'q1') return { inicio: isoDe(a, m, 1), fin: isoDe(a, m, 15), a, m, t };
      if (t === 'q2') return { inicio: isoDe(a, m, 16), fin: isoDe(a, m, ultimoDia(a, m)), a, m, t };
      return { inicio: isoDe(a, m, 1), fin: isoDe(a, m, ultimoDia(a, m)), a, m, t };
    }
    const [pa, pm] = mesAnterior(a, m);
    const iniQ1 = C.isoDia(C.sumarDias(C.aFecha(isoDe(pa, pm, finQ2(pa, pm, dc))), 1));
    if (t === 'q1') return { inicio: iniQ1, fin: isoDe(a, m, dc), a, m, t };
    if (t === 'q2') return { inicio: isoDe(a, m, dc + 1), fin: isoDe(a, m, finQ2(a, m, dc)), a, m, t };
    return { inicio: iniQ1, fin: isoDe(a, m, finQ2(a, m, dc)), a, m, t };
  }
  const fechaCorta = (iso) => `${+iso.slice(8)} ${MESES[+iso.slice(5, 7) - 1].slice(0, 3)}`;
  // Los nombres de las opciones dicen las fechas reales del corte
  function etiquetarTramos() {
    ['liq', 'tab', 'rep'].forEach((pref) => {
      const [a, m] = ($('#' + pref + '-mes').value || '').split('-').map(Number);
      const sel = $('#' + pref + '-tramo'); if (!sel) return;
      [...sel.options].forEach((o) => {
        const base = { q1: diaCorte() ? '1er corte' : '1ª quincena', q2: diaCorte() ? '2º corte' : '2ª quincena', mes: 'Mes completo' }[o.value];
        if (!a) { o.textContent = base; return; }
        const r = rangoDe(a, m, o.value);
        o.textContent = `${base} · ${fechaCorta(r.inicio)} → ${fechaCorta(r.fin)}`;
      });
    });
  }
  function prepararPeriodo() {
    const hoy = new Date(); const d = hoy.getDate();
    let anio = hoy.getFullYear(), mes = hoy.getMonth() + 1, tramo = 'q1';
    if (diaCorte()) {
      // el corte que está por pagarse: el que contiene la fecha de hace dos días
      const ref = C.isoDia(C.sumarDias(C.aFecha(isoDe(anio, mes, d)), -2));
      const cand = [];
      for (const [a, m] of [[anio, mes], mesSiguiente(anio, mes)]) for (const t of ['q1', 'q2']) cand.push(rangoDe(a, m, t));
      const r = cand.find((x) => x.inicio <= ref && ref <= x.fin) || cand[0];
      anio = r.a; mes = r.m; tramo = r.t;
    } else if (d <= 15) { mes -= 1; tramo = 'q2'; if (mes === 0) { mes = 12; anio -= 1; } }
    $('#liq-mes').value = `${anio}-${pad2(mes)}`;
    $('#liq-tramo').value = tramo;
    if (db.demo) { $('#liq-mes').value = '2026-09'; $('#liq-tramo').value = 'q2'; }
    $('#tab-mes').value = $('#liq-mes').value; $('#tab-tramo').value = $('#liq-tramo').value;
    $('#rep-mes').value = $('#liq-mes').value; $('#rep-tramo').value = $('#liq-tramo').value;
    etiquetarTramos();
    actualizarRango();
  }
  const mesSiguiente = (a, m) => (m === 12 ? [a + 1, 1] : [a, m + 1]);
  function rangoPeriodo(pref = 'liq') {
    const [a, m] = $('#' + pref + '-mes').value.split('-').map(Number);
    if (!a) return null;
    return rangoDe(a, m, $('#' + pref + '-tramo').value);
  }
  function actualizarRango() {
    const r = rangoPeriodo();
    $('#liq-rango').textContent = r ? `${fechaLarga(r.inicio)} → ${fechaLarga(r.fin)} · ${C.dias360(r.inicio, r.fin)} días` : '—';
    limpiarLiquidacion();
  }
  $('#liq-mes').addEventListener('change', () => { etiquetarTramos(); actualizarRango(); });
  $('#liq-tramo').addEventListener('change', actualizarRango);
  ['#tab-mes', '#tab-tramo'].forEach((id) => $(id).addEventListener('change', () => {
    $('#liq-mes').value = $('#tab-mes').value; $('#liq-tramo').value = $('#tab-tramo').value;
    etiquetarTramos(); actualizarRango(); pintarTablero();
  }));

  function limpiarLiquidacion() {
    estado.liquidacion = null; estado.periodo = null; estado.seleccionado = null;
    $('#tabla-liq').hidden = true; $('#detalle').hidden = true; $('#liq-resumen').innerHTML = '';
    $('#liq-vacio').hidden = false; $('#liq-estado').hidden = true;
    $('#btn-excel').disabled = true; $('#btn-cerrar').disabled = true;
  }

  // ------------------------------------------------------------------
  // Calcular
  // ------------------------------------------------------------------
  async function calcular() {
    const r = rangoPeriodo(); const empresa = empresaActual();
    if (!r || !empresa) { aviso('Elige una empresa y un periodo.'); return; }
    await intentar(async () => {
      const res = await obtenerLiquidacion(empresa, r);
      estado.periodo = res.periodo; estado.liquidacion = res.liquidacion;
      pintarLiquidacion();
    });
  }
  // Liquidación de un periodo: la foto guardada si está cerrado, o el cálculo con los datos actuales
  const cacheLiq = new Map();
  function obtenerLiquidacion(empresa, r) {
    const k = `${empresa.id}|${r.inicio}|${r.fin}`;
    if (!cacheLiq.has(k)) cacheLiq.set(k, calcularLiquidacion(empresa, r).catch((e) => { cacheLiq.delete(k); throw e; }));
    return cacheLiq.get(k);
  }
  // Cuando cambian marcaciones, empleados, novedades o parámetros, lo calculado deja de servir
  function invalidarDatos() { cacheLiq.clear(); limpiarLiquidacion(); }
  async function calcularLiquidacion(empresa, r) {
    const periodos = await db.listar('periodos', { eq: { empresa_id: empresa.id, fecha_inicio: r.inicio, fecha_fin: r.fin } });
    const periodo = periodos[0] || null;
    if (periodo && periodo.estado === 'cerrado' && periodo.resultado) return { periodo, liquidacion: periodo.resultado, marcaciones: null };
    const margenIni = C.isoDia(C.sumarDias(C.aFecha(r.inicio), -1));
    const margenFin = C.isoDia(C.sumarDias(C.aFecha(r.fin), 2));
    const [marcaciones, novedades] = await Promise.all([
      db.listar('marcaciones', { eq: { empresa_id: empresa.id, anulada: false }, gte: { fecha_hora: margenIni }, lte: { fecha_hora: margenFin } }),
      db.listar('novedades', { eq: { empresa_id: empresa.id }, gte: { fecha: r.inicio }, lte: { fecha: r.fin } }),
    ]);
    const empleados = estado.empleados.filter((e) => e.en_nomina !== false && (e.activo !== false || (e.fecha_retiro && e.fecha_retiro >= r.inicio)));
    const liquidacion = C.liquidarPeriodo({ empresa, empleados, marcaciones, novedades, parametros: estado.parametros, inicio: r.inicio, fin: r.fin });
    return { periodo, liquidacion, marcaciones };
  }

  // ------------------------------------------------------------------
  // Tablero gerencial de la empresa
  // ------------------------------------------------------------------
  const EXT = ['HED', 'HEN', 'HEDDF', 'HENDF'], REC = ['RN', 'RDF', 'RNDF'];
  const TOPE_EXTRA_DIA = 2, TOPE_EXTRA_SEMANA = 12;      // máximo legal de horas extra (CST art. 22 Ley 50/1990)

  function periodoAnterior(r) {
    if (r.t) {
      if (r.t === 'q2') return rangoDe(r.a, r.m, 'q1');
      const [a, m] = mesAnterior(r.a, r.m);
      return rangoDe(a, m, r.t === 'q1' ? 'q2' : 'mes');
    }
    const ini = C.aFecha(r.inicio);
    const finAnt = C.isoDia(C.sumarDias(ini, -1));
    if (ini.getUTCDate() === 16) return { inicio: r.inicio.slice(0, 8) + '01', fin: finAnt };
    if (C.dias360(r.inicio, r.fin) <= 15) return { inicio: finAnt.slice(0, 8) + '16', fin: finAnt };
    return { inicio: finAnt.slice(0, 8) + '01', fin: finAnt };
  }
  const etiquetaPeriodo = (r) => {
    const mes = MESES[+(r.m ? pad2(r.m) : r.fin.slice(5, 7)) - 1].slice(0, 3);
    const c = diaCorte() ? 'C' : 'Q';
    if (r.t === 'q1') return `1${c} ${mes}`;
    if (r.t === 'q2') return `2${c} ${mes}`;
    return mes;
  };

  function metricas(L, r) {
    const E = L.empleados; const suma = (f) => E.reduce((s, e) => s + f(e), 0);
    const horas = suma((e) => Object.values(e.horas).reduce((a, b) => a + b, 0));
    const hExtra = suma((e) => EXT.reduce((a, c) => a + e.horas[c], 0));
    const vExtra = suma((e) => EXT.reduce((a, c) => a + e.valores[c], 0));
    const vRec = suma((e) => REC.reduce((a, c) => a + e.valores[c], 0));
    // Asistencia estimada: días con marcación frente a los días laborales esperados
    const diasCal = Math.round((C.aFecha(r.fin) - C.aFecha(r.inicio)) / 86400000) + 1;
    const dias360 = C.dias360(r.inicio, r.fin) || 1;
    const fichas = new Map(estado.empleados.map((e) => [e.id, e]));
    let esperados = 0, asistidos = 0;
    // Topes legales de horas extra
    let diasSobreTope = 0; const sobreDia = new Set(), sobreSemana = new Set();
    E.forEach((e) => {
      const dl = +(fichas.get(e.empleado_id) || {}).dias_laborales_semana || 6;
      const esp = diasCal * (dl / 7) * Math.min(1, e.dias / dias360);
      esperados += esp; asistidos += Math.min(e.detalleDias.length, esp);
      const semanas = {};
      e.detalleDias.forEach((d) => {
        const x = EXT.reduce((a, c) => a + (d.horas[c] || 0), 0);
        if (x > TOPE_EXTRA_DIA + 0.01) { diasSobreTope += 1; sobreDia.add(e.nombre); }
        const f = C.aFecha(d.fecha); const lunes = C.isoDia(C.sumarDias(f, -((f.getUTCDay() + 6) % 7)));
        semanas[lunes] = (semanas[lunes] || 0) + x;
      });
      if (Object.values(semanas).some((v) => v > TOPE_EXTRA_SEMANA + 0.01)) sobreSemana.add(e.nombre);
    });
    return {
      diasCal, diasConDatos: new Set(E.flatMap((e) => e.detalleDias.map((x) => x.fecha))).size,
      personas: E.length, conMarcas: E.filter((e) => e.detalleDias.length).length,
      horas, hExtra, vExtra, vRec,
      hOrd: suma((e) => e.horas.ORD), hNoct: suma((e) => e.horas.RN),
      hDom: suma((e) => e.horas.RDF + e.horas.RNDF), hExtDiur: suma((e) => e.horas.HED), hExtNoct: suma((e) => e.horas.HEN),
      hExtDom: suma((e) => e.horas.HEDDF + e.horas.HENDF),
      neto: L.totales.neto, devengado: L.totales.devengado, aportes: L.totales.aportes, provisiones: L.totales.provisiones, costo: L.totales.costo,
      costoHora: horas ? L.totales.costo / horas : 0,
      asistencia: esperados ? asistidos / esperados : 0,
      porRevisar: suma((e) => e.inconsistencias.length),
      diasSobreTope, sobreDia: [...sobreDia], sobreSemana: [...sobreSemana],
    };
  }

  // Variación frente al periodo anterior, con flecha y texto (nunca solo color)
  function delta(actual, anterior, menosEsMejor) {
    if (!anterior || !isFinite(anterior)) return '<small class="tenue">sin periodo anterior para comparar</small>';
    const v = (actual - anterior) / anterior;
    if (Math.abs(v) < 0.005) return '<small class="tenue">igual que el periodo anterior</small>';
    const bien = menosEsMejor ? v < 0 : v > 0;
    return `<small class="delta ${bien ? 'delta-bien' : 'delta-mal'}">${v > 0 ? '▲' : '▼'} ${Math.abs(Math.round(v * 100))} % frente al periodo anterior</small>`;
  }
  const barras = (items, fmt) => {
    const max = Math.max(1, ...items.map((i) => i.valor));
    const total = items.reduce((s, i) => s + i.valor, 0) || 1;
    return items.map((i) => `<div class="fila-barra" title="${esc(i.nombre)}: ${fmt(i.valor)} (${Math.round((i.valor / total) * 100)} %)">
      <span class="fila-nombre">${esc(i.nombre)}</span><span class="fila-pista"><span class="fila-valor" style="width:${(i.valor / max) * 100}%"></span></span>
      <span class="fila-num">${fmt(i.valor)} · ${Math.round((i.valor / total) * 100)} %</span></div>`).join('');
  };

  // Panel "Hoy en vivo": quién está adentro y las últimas marcaciones que mandó el reloj. Se refresca cada minuto.
  const horaLocal = (ms) => new Date(ms - 5 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
  const msLocal = (txt) => Date.parse(String(txt).replace(' ', 'T') + '-05:00');
  let vivoPeticion = 0;
  async function pintarEnVivo() {
    const cont = $('#en-vivo'); const emp = empresaActual();
    if (!cont) return;
    if (!emp || db.demo) { cont.hidden = true; return; }
    const yo = ++vivoPeticion;
    let marcas, relojes;
    try {
      [marcas, relojes] = await Promise.all([
        db.listar('marcaciones', { eq: { empresa_id: emp.id }, gte: { fecha_hora: horaLocal(Date.now() - 16 * 3600e3) }, order: 'fecha_hora' }),
        db.listar('dispositivos', { eq: { empresa_id: emp.id } }),
      ]);
    } catch (e) { return; }
    if (yo !== vivoPeticion) return;
    const conectados = relojes.filter((r) => r.activo && r.token_hash);
    if (!conectados.length) { cont.hidden = true; return; }
    const hoy = hoyLocal();
    const validas = marcas.filter((m) => !m.anulada);
    const porEmp = new Map(estado.empleados.map((e) => [e.id, e]));
    const porCod = new Map(estado.empleados.map((e) => [String(e.codigo_biometrico), e]));
    const quien = (m) => { const e = porEmp.get(m.empleado_id) || porCod.get(String(m.codigo_biometrico)); return e ? nombreEmpleado(e) : `Código ${m.codigo_biometrico}`; };
    const personas = new Map();
    validas.forEach((m) => { const k = m.empleado_id || m.codigo_biometrico; const p = personas.get(k) || { n: 0, ultima: null, primera: m }; p.n += 1; p.ultima = m; personas.set(k, p); });
    const adentro = [...personas.values()].filter((p) => (p.ultima.tipo ? p.ultima.tipo === 'entrada' : p.n % 2 === 1) && Date.now() - msLocal(p.ultima.fecha_hora) < 14 * 3600e3)
      .sort((a, b) => String(a.ultima.fecha_hora).localeCompare(String(b.ultima.fecha_hora)));
    const deHoy = validas.filter((m) => String(m.fecha_hora).slice(0, 10) === hoy);
    const ultimaRecibida = conectados.map((r) => r.ultimo_evento).filter(Boolean).sort().pop();
    const contacto = conectados.map((r) => r.ultimo_contacto).filter(Boolean).sort().pop();
    const minSinContacto = contacto ? (Date.now() - new Date(contacto).getTime()) / 60000 : Infinity;
    const enLinea = minSinContacto < 120;
    const hhmm = (t) => String(t).slice(11, 16);
    cont.hidden = false;
    cont.innerHTML = `<div class="panel en-vivo">
      <div class="vivo-cabeza"><h3><span class="punto ${enLinea ? '' : 'punto-apagado'}" aria-hidden="true"></span>Hoy en vivo</h3>
        <span class="nota">${esc(conectados.map((r) => r.nombre).join(', '))} · ${ultimaRecibida ? `última marcación ${hhmm(ultimaRecibida)} (${haceCuanto(new Date(msLocal(ultimaRecibida)).toISOString())})` : 'sin marcaciones todavía'}${enLinea ? '' : ' · <strong>el reloj no reporta hace rato: revisa el PC de la empresa</strong>'}</span></div>
      <div class="vivo-cifras">
        <div><b>${adentro.length}</b><span>adentro ahora</span></div>
        <div><b>${new Set(deHoy.map((m) => m.empleado_id || m.codigo_biometrico)).size}</b><span>personas marcaron hoy</span></div>
        <div><b>${deHoy.length}</b><span>marcaciones hoy</span></div>
      </div>
      <div class="vivo-listas">
        <div><h4>Adentro ahora</h4>${adentro.length ? `<div class="vivo-personas">${adentro.map((p) => `<span class="chip">${esc(quien(p.ultima))} · desde ${hhmm(p.ultima.fecha_hora)}</span>`).join('')}</div>` : '<p class="nota">Nadie tiene una entrada abierta.</p>'}</div>
        <div><h4>Últimas marcaciones</h4>${validas.length ? `<ol class="vivo-ultimas">${validas.slice(-6).reverse().map((m) => `<li><span class="mono">${hhmm(m.fecha_hora)}</span> ${esc(quien(m))}${m.tipo ? ` <span class="tenue">· ${m.tipo}</span>` : ''}${m.metodo === 'rostro' ? ' <span class="tenue">· rostro</span>' : ''}${m.fuera_zona ? ` <span class="chip chip-critico">fuera de sede${m.distancia_m ? ' · ' + Math.round(m.distancia_m) + ' m' : ''}</span>` : ''}</li>`).join('')}</ol>` : '<p class="nota">Todavía nadie ha marcado.</p>'}</div>
      </div></div>`;
  }
  setInterval(() => { if (vistaActual === 'tablero' && !document.hidden) pintarEnVivo(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && vistaActual === 'tablero') pintarEnVivo(); });

  let tableroPeticion = 0;
  async function pintarTablero() {
    const cont = $('#tablero');
    const r = rangoPeriodo('tab'); const empresa = empresaActual();
    $('#tab-rango').textContent = r ? `${fechaLarga(r.inicio)} → ${fechaLarga(r.fin)}` : '—';
    if (!empresa) { cont.innerHTML = $('#liq-vacio').innerHTML; return; }
    const yo = ++tableroPeticion;
    pintarEnVivo();
    cont.innerHTML = '<p class="nota" role="status">Calculando…</p>';
    const rAnt = periodoAnterior(r);
    const datos = await intentar(() => Promise.all([obtenerLiquidacion(empresa, r), obtenerLiquidacion(empresa, rAnt)]));
    if (yo !== tableroPeticion) return;
    if (!datos) { cont.innerHTML = '<div class="vacio"><h2>No se pudo cargar el tablero</h2><p>Revisa la conexión a internet y vuelve a entrar a esta sección.</p></div>'; return; }
    const [res, resAnt] = datos;
    // Aviso de Talento humano (se calcula aparte, sin frenar el tablero)
    datosHumana(empresa).then((h) => {
      const urg = h.avisos.filter((x) => x.nivel !== 'info');
      const b = $('#badge-humana'); b.hidden = !urg.length; b.textContent = urg.length;
      const prox = h.obligaciones[0];
      const ban = document.getElementById('banner-humana') || Object.assign(document.createElement('div'), { id: 'banner-humana' });
      ban.className = 'th-banner';
      ban.innerHTML = urg.length || (prox && prox.faltan <= 15) ? `<div><b>Talento humano</b> · ${urg.length ? `${urg.length} aviso${urg.length > 1 ? 's' : ''}: ${esc(urg.slice(0, 2).map((x) => x.titulo).join(' · '))}` : ''}${prox && prox.faltan <= 15 ? `${urg.length ? ' · ' : ''}${esc(prox.nombre)} en ${prox.faltan} días` : ''}</div><button class="btn btn-mini btn-primario" type="button">Ver</button>` : '';
      if (ban.innerHTML) { $('#vista-tablero').insertBefore(ban, $('#vista-tablero .controles').nextSibling); ban.querySelector('button').onclick = () => mostrarVista('humana'); } else ban.remove();
    }).catch(() => {});
    const L = res.liquidacion, E = L.empleados;
    const m = metricas(L, r), a = metricas(resAnt.liquidacion, rAnt);
    // Solo se compara si el periodo anterior tiene marcaciones en al menos la mitad de sus días
    const hayAnterior = a.diasConDatos >= a.diasCal / 2;
    const sinComparar = a.diasConDatos ? 'el periodo anterior está incompleto' : 'sin datos del periodo anterior';
    const d = (act, ant, menos) => (hayAnterior ? delta(act, ant, menos) : `<small class="tenue">${sinComparar}</small>`);
    const fichas = estado.empleados.filter((e) => e.en_nomina !== false && e.activo !== false && String(e.documento).startsWith('ZK-')).length;
    const soloAsistencia = estado.empleados.filter((e) => e.en_nomina === false && e.activo !== false).length;
    const sinMarcas = E.filter((e) => !e.detalleDias.length);
    const cerrado = res.periodo && res.periodo.estado === 'cerrado';
    const extras = (e) => EXT.reduce((s, c) => s + e.horas[c], 0);
    const vExtras = (e) => EXT.reduce((s, c) => s + e.valores[c], 0);

    // Horas por día
    const porDia = {};
    E.forEach((e) => e.detalleDias.forEach((dd) => {
      const h = Object.values(dd.horas).reduce((x, y) => x + y, 0);
      porDia[dd.fecha] = porDia[dd.fecha] || { h: 0, personas: 0 }; porDia[dd.fecha].h += h; porDia[dd.fecha].personas += 1;
    }));
    const dias = [];
    for (let f = C.aFecha(r.inicio); C.isoDia(f) <= r.fin; f = C.sumarDias(f, 1)) dias.push(C.isoDia(f));
    const maxDia = Math.max(1, ...dias.map((x) => (porDia[x] || { h: 0 }).h));
    const barrasDia = dias.map((x) => {
      const v = porDia[x] || { h: 0, personas: 0 }; const fest = C.esDominicalOFestivo(x);
      return `<div class="col${fest ? ' col-fest' : ''}" title="${fechaLarga(x)}${C.nombreFestivo(x) ? ' · ' + C.nombreFestivo(x) : ''}: ${h2(v.h)} h · ${v.personas} personas">
        <span class="col-barra" style="height:${Math.max(v.h ? 3 : 0, (v.h / maxDia) * 100)}%"></span><span class="col-dia">${+x.slice(8)}</span></div>`;
    }).join('');

    // Quién concentra las horas extra
    const top = [...E].sort((x, y) => extras(y) - extras(x)).filter((e) => extras(e) > 0).slice(0, 8);
    const maxExt = Math.max(1, ...top.map(extras));
    const barrasExt = top.map((e) => `<div class="fila-barra" title="${esc(e.nombre)}: ${h2(extras(e))} h extra · ${$f(vExtras(e))}">
        <span class="fila-nombre">${esc(e.nombre)}</span><span class="fila-pista"><span class="fila-valor" style="width:${(extras(e) / maxExt) * 100}%"></span></span><span class="fila-num">${h2(extras(e))} h · ${$f(vExtras(e))}</span></div>`).join('')
      || '<p class="nota">Nadie tiene horas extra en este periodo.</p>';
    const top3 = top.slice(0, 3).reduce((s, e) => s + extras(e), 0);

    const composicion = barras([
      { nombre: 'Salarios y auxilios', valor: Math.max(0, m.devengado - m.vRec - m.vExtra) },
      { nombre: 'Recargos nocturnos y dominicales', valor: m.vRec },
      { nombre: empresa.extras_en_tiempo ? 'Recargos de horas extra (la hora se compensa en tiempo)' : 'Horas extra', valor: m.vExtra },
      { nombre: 'Seguridad social y parafiscales', valor: m.aportes },
      { nombre: 'Prestaciones (provisión)', valor: m.provisiones },
    ], $f);
    const tipos = barras([
      { nombre: 'Ordinarias diurnas', valor: m.hOrd }, { nombre: 'Ordinarias nocturnas', valor: m.hNoct },
      { nombre: 'Dominicales y festivas', valor: m.hDom }, { nombre: 'Extra diurnas', valor: m.hExtDiur },
      { nombre: 'Extra nocturnas', valor: m.hExtNoct }, { nombre: 'Extra en dominical o festivo', valor: m.hExtDom },
    ].filter((i) => i.valor > 0), (v) => h2(v) + ' h') || '<p class="nota">Sin horas registradas en este periodo.</p>';

    const lista = (arr) => esc(arr.slice(0, 6).join(', ')) + (arr.length > 6 ? ` y ${arr.length - 6} más` : '');
    const alertas = [
      m.sobreSemana.length && `<div class="alerta alerta-critica"><strong>${m.sobreSemana.length}</strong> ${m.sobreSemana.length === 1 ? 'persona superó' : 'personas superaron'} las ${TOPE_EXTRA_SEMANA} horas extra en una semana, el máximo legal: ${lista(m.sobreSemana)}.</div>`,
      m.diasSobreTope && `<div class="alerta"><strong>${m.diasSobreTope}</strong> jornadas con más de ${TOPE_EXTRA_DIA} horas extra en el día (${m.sobreDia.length} personas): ${lista(m.sobreDia)}.</div>`,
      m.porRevisar && `<div class="alerta"><strong>${m.porRevisar}</strong> marcaciones sin pareja. Mientras no se corrijan, esas horas no se pagan. <button class="btn btn-mini" data-ir="asistencia" type="button">Revisar en Asistencia</button></div>`,
      sinMarcas.length && `<div class="alerta alerta-critica"><strong>${sinMarcas.length}</strong> ${sinMarcas.length === 1 ? 'empleado no marcó' : 'empleados no marcaron'} ni una vez en el periodo, pero se les liquida el salario completo: ${lista(sinMarcas.map((e) => e.nombre))}. Si ya no trabajan, ponles fecha de retiro. <button class="btn btn-mini" data-ir="empleados" type="button">Ir a Empleados</button></div>`,
      soloAsistencia && `<div class="alerta alerta-info"><strong>${soloAsistencia}</strong> personas marcan en el reloj pero no están en la nómina: se ven en Asistencia y no se les liquida salario. <button class="btn btn-mini" data-ir="empleados" type="button">Ver en Empleados</button></div>`,
      fichas && `<div class="alerta"><strong>${fichas}</strong> empleados sin cédula registrada (llegaron del reloj). Su salario se toma como está en la ficha; complétales cédula y fecha de ingreso antes de pagar. <button class="btn btn-mini" data-ir="empleados" type="button">Completar fichas</button></div>`,
    ].filter(Boolean).join('') || '<p class="nota">Sin alertas en este periodo.</p>';

    cont.innerHTML = `
      <div class="tablero-cabecera"><div><span class="eyebrow">${esc(empresa.nombre)}</span>
        <h2>${fechaLarga(r.inicio)} a ${fechaLarga(r.fin)}</h2></div>
        ${cerrado ? '<span class="chip chip-ok">Periodo cerrado</span>' : r.fin < hoyLocal() ? '<span class="chip chip-aviso">Periodo terminado, sin cerrar</span>' : '<span class="chip">Periodo en curso · cifras estimadas</span>'}</div>
      <div class="resumen">
        <div class="cifra destacada"><span class="eyebrow">Costo laboral total</span><b>${$f(m.costo)}</b>${d(m.costo, a.costo, true)}</div>
        <div class="cifra"><span class="eyebrow">Neto a pagar</span><b>${$f(m.neto)}</b><small>${m.personas} empleados</small></div>
        <div class="cifra"><span class="eyebrow">Horas extra${empresa.extras_en_tiempo ? ' · se compensan en tiempo' : ''}</span><b>${h2(m.hExtra)} h</b><small>${empresa.extras_en_tiempo ? `no se pagan en dinero · recargos ${$f(m.vExtra)}` : `${$f(m.vExtra)} · ${m.horas ? Math.round((m.hExtra / m.horas) * 100) : 0} % de las horas`}</small></div>
        <div class="cifra"><span class="eyebrow">Asistencia estimada</span><b>${Math.round(m.asistencia * 100)} %</b><small>${m.conMarcas} de ${m.personas} personas marcaron</small></div>
      </div>
      <div class="panel"><h3>Para revisar</h3><div class="alertas">${alertas}</div></div>
      <div class="tablero-grid">
        <div class="panel"><h3>En qué se va el costo laboral</h3>${composicion}</div>
        <div class="panel"><h3>Horas trabajadas por día</h3>
          <div class="leyenda"><span><i></i>Día normal</span><span><i class="fest"></i>Domingo o festivo</span></div>
          <div class="columnas" role="img" aria-label="Horas trabajadas por día">${barrasDia}</div></div>
        <div class="panel"><h3>Quién concentra las horas extra</h3>${top.length ? `<p class="nota">Las 3 primeras personas hacen el ${Math.round((top3 / (m.hExtra || 1)) * 100)} % de las horas extra.</p>` : ''}${barrasExt}</div>
      </div>
      <details class="mas-detalle" id="mas-detalle"><summary>Ver más detalle</summary>
        <div class="tablero-grid">
          <div class="panel"><h3>Horas trabajadas por tipo</h3><p class="nota">${h2(m.horas)} horas en total.</p>${tipos}</div>
          <div class="panel"><h3>Otros indicadores</h3><div class="lineas">
            <div><span>Costo por hora trabajada</span><span>${$f(m.costoHora)}</span></div>
            <div><span>Recargos nocturnos y dominicales</span><span>${$f(m.vRec)}</span></div>
            <div><span>Extras y recargos sobre lo devengado</span><span>${m.devengado ? Math.round(((m.vExtra + m.vRec) / m.devengado) * 100) : 0} %</span></div>
            <div><span>Aportes y prestaciones</span><span>${$f(m.aportes + m.provisiones)}</span></div></div></div>
          <div class="panel"><h3>Costo laboral de los últimos periodos</h3>
            <div id="tendencia" class="columnas columnas-anchas" role="img" aria-label="Costo laboral por periodo"><p class="nota">Calculando…</p></div></div>
        </div>
      </details>`;
    cont.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.ir === 'asistencia') { $('#asis-desde').value = r.inicio; $('#asis-hasta').value = r.fin; }
      mostrarVista(b.dataset.ir);
    }));

    // La tendencia de 6 periodos solo se calcula si la persona abre "Ver más detalle"
    let tendenciaLista = false;
    $('#mas-detalle').addEventListener('toggle', async (ev) => {
      if (!ev.target.open || tendenciaLista) return;
      tendenciaLista = true;
      const periodos = [r, rAnt]; while (periodos.length < 6) periodos.push(periodoAnterior(periodos[periodos.length - 1]));
      const previos = await intentar(() => Promise.all(periodos.slice(2).map((p) => obtenerLiquidacion(empresa, p))));
      if (yo !== tableroPeticion || !previos || !$('#tendencia')) return;
      const serie = [L, resAnt.liquidacion, ...previos.map((x) => x.liquidacion)].map((liq, i) => ({ r: periodos[i], costo: liq.empleados.some((e) => e.detalleDias.length) ? liq.totales.costo : 0 })).reverse();
      const maxC = Math.max(1, ...serie.map((x) => x.costo));
      $('#tendencia').innerHTML = serie.map((x, i) => `<div class="col${i === serie.length - 1 ? ' col-actual' : ''}" title="${etiquetaPeriodo(x.r)}: ${x.costo ? $f(x.costo) : 'sin marcaciones'}">
        <span class="col-valor">${x.costo ? '$' + (x.costo / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' M' : '—'}</span>
        <span class="col-barra" style="height:${x.costo ? Math.max(3, (x.costo / maxC) * 82) : 0}%"></span><span class="col-dia">${etiquetaPeriodo(x.r)}</span></div>`).join('');
    });
  }

  $('#btn-calcular').addEventListener('click', calcular);

  function pintarLiquidacion() {
    const L = estado.liquidacion; if (!L) return;
    const cerrado = estado.periodo && estado.periodo.estado === 'cerrado';
    $('#liq-vacio').hidden = true;
    $('#btn-excel').disabled = false;
    $('#btn-cerrar').disabled = cerrado || !L.empleados.length;
    const est = $('#liq-estado'); est.hidden = false;
    est.innerHTML = cerrado
      ? `<span class="chip chip-ok">Periodo cerrado</span> <span class="nota">Se muestra la liquidación guardada al cerrar. Los cambios posteriores en marcaciones no la alteran.</span>`
      : `<span class="chip">Borrador</span> <span class="nota">Calculado con las marcaciones y novedades actuales. Ciérralo cuando esté revisado y pagado.</span>`;

    const extras = L.empleados.reduce((s, e) => s + e.horas.HED + e.horas.HEN + e.horas.HEDDF + e.horas.HENDF, 0);
    const inconsist = L.empleados.reduce((s, e) => s + e.inconsistencias.length, 0);
    $('#liq-resumen').innerHTML = [
      ['Neto a pagar', $f(L.totales.neto), `${L.empleados.length} empleados`, 'destacada'],
      ['Total devengado', $f(L.totales.devengado), `deducciones ${$f(L.totales.deducciones)}`],
      ['Aportes empresa', $f(L.totales.aportes), 'seguridad social y parafiscales'],
      ['Provisiones', $f(L.totales.provisiones), 'cesantías, prima, vacaciones'],
      ['Costo total empresa', $f(L.totales.costo), 'devengado + aportes + provisiones'],
      ['Horas extra', h2(extras) + ' h', inconsist ? `${inconsist} marcaciones por revisar` : 'sin marcaciones pendientes'],
    ].map(([t, v, s, c]) => `<div class="cifra ${c || ''}"><span class="eyebrow">${t}</span><b>${v}</b><small>${s}</small></div>`).join('');

    const filas = L.empleados.map((e, i) => {
      const extra = e.horas.HED + e.horas.HEN + e.horas.HEDDF + e.horas.HENDF;
      const recargo = e.horas.RN + e.horas.RDF + e.horas.RNDF;
      const noct = e.horas.RN + e.horas.RNDF + e.horas.HEN + e.horas.HENDF;
      const vRec = e.valores.RN + e.valores.RDF + e.valores.RNDF;
      const vExt = e.valores.HED + e.valores.HEN + e.valores.HEDDF + e.valores.HENDF;
      return `<tr class="clic ${estado.seleccionado === i ? 'sel' : ''}" data-i="${i}">
        <td>${esc(e.nombre)}<span class="sub">${esc(e.cargo)}</span></td>
        <td class="num">${e.dias}</td>
        <td class="num">${h2(e.horas.ORD + recargo + extra)}</td>
        <td class="num">${h2(noct)}</td>
        <td class="num">${h2(e.horasDominicales || 0)}</td>
        <td class="num">${h2(e.horasFestivas || 0)}</td>
        <td class="num">${h2(recargo)}<span class="sub">${$f(vRec)}</span></td>
        <td class="num">${h2(extra)}<span class="sub">${$f(vExt)}</span></td>
        <td class="num">${$f(e.totalDevengado)}</td>
        <td class="num">${$f(e.totalDeducciones)}</td>
        <td class="num"><strong>${$f(e.neto)}</strong></td>
        <td>${!e.detalleDias.length ? '<span class="chip chip-critico">Sin marcaciones</span>' : e.inconsistencias.length ? `<span class="chip chip-aviso">${e.inconsistencias.length} por revisar</span>` : '<span class="chip chip-ok">OK</span>'}</td>
      </tr>`;
    }).join('');
    const t = $('#tabla-liq'); t.hidden = false;
    t.innerHTML = `<thead><tr><th>Empleado</th><th class="num">Días</th><th class="num">Horas</th><th class="num">Nocturnas</th><th class="num">Dominicales</th><th class="num">Festivas</th><th class="num">Recargos en jornada</th><th class="num">Extras${empresaActual()?.extras_en_tiempo ? ' (solo recargo)' : ''}</th><th class="num">Devengado</th><th class="num">Deducciones</th><th class="num">Neto</th><th>Asistencia</th></tr></thead>
      <tbody>${filas || '<tr><td colspan="9" class="tenue">No hay empleados activos en este periodo.</td></tr>'}</tbody>
      <tfoot><tr><td>Total</td><td></td><td></td><td></td><td></td><td class="num">${$f(L.totales.devengado)}</td><td class="num">${$f(L.totales.deducciones)}</td><td class="num">${$f(L.totales.neto)}</td><td></td></tr></tfoot>`;
    t.querySelectorAll('tbody tr.clic').forEach((tr) => tr.addEventListener('click', () => { estado.seleccionado = +tr.dataset.i; pintarLiquidacion(); pintarDetalle(); }));
    if (estado.seleccionado == null) $('#detalle').hidden = true;
  }

  function pintarDetalle() {
    const e = estado.liquidacion.empleados[estado.seleccionado]; if (!e) return;
    const L = estado.liquidacion;
    const lineas = (arr, total, etiqueta) => `<div class="lineas">${arr.map((x) => `<div><span>${esc(x.concepto)}</span><span>${$f(x.valor)}</span></div>`).join('')}<div class="total"><span>${etiqueta}</span><span>${$f(total)}</span></div></div>`;
    const dias = e.detalleDias.map((d) => {
      const marca = d.festivo ? `<span class="chip chip-aviso">${esc(d.festivo)}</span>` : d.dominical ? '<span class="chip chip-aviso">Domingo</span>' : '';
      const conceptos = Object.entries(d.horas).map(([c, v]) => `${C.CONCEPTOS[c].corto} ${h2(v)}`).join(' · ');
      return `<tr class="${d.festivo || d.dominical ? 'domfest' : ''}"><td class="mono">${fechaLarga(d.fecha)} ${marca}</td><td class="mono">${d.turnos.join(', ')}</td><td>${conceptos}</td><td class="num">${$f(d.valor)}</td></tr>`;
    }).join('');
    const avisosReloj = e.detalleDias.flatMap((d) => (d.avisos || []).map((a) => `<div class="alerta">${esc(fechaLarga(d.fecha))} · ${esc(a)}. Se tomó como salida; revísalo si no es así.</div>`)).join('');
    const ficha = String(e.documento).startsWith('ZK-') ? '<div class="alerta">La ficha de este empleado está incompleta (cédula, salario y fecha de ingreso provisionales). Complétala en Empleados antes de pagar.</div>' : '';
    const alertas = ficha + avisosReloj + e.inconsistencias.map((x) => `<div class="alerta">${esc(fechaLarga(x.fecha))} · ${esc(x.hora.slice(11, 16))} — ${esc(x.motivo)}. Corrígela en Asistencia con una marcación manual.</div>`).join('');
    const det = $('#detalle'); det.hidden = false;
    det.innerHTML = `
      <div class="detalle-cabecera">
        <div><span class="eyebrow">Desprendible de pago · ${fechaLarga(L.inicio)} a ${fechaLarga(L.fin)}</span><h2>${esc(e.nombre)}</h2>
          <p>C.C. ${esc(e.documento)} · ${esc(e.cargo)} · Salario ${$f(e.salario)} · IBC ${$f(e.ibc)}</p></div>
        <div class="acciones-fila"><button class="btn btn-mini" type="button" id="btn-desp-wa">Enviar por WhatsApp</button><button class="btn btn-mini" type="button" id="btn-desp-correo">Enviar por correo</button><button class="btn btn-mini" type="button" id="btn-desp-imprimir">Imprimir / PDF</button><button class="btn btn-fantasma" type="button" id="btn-cerrar-detalle">Cerrar</button></div>
      </div>
      ${alertas ? `<div class="alertas">${alertas}</div>` : ''}
      <div class="desprendible">
        <div class="bloque"><h3>Devengos</h3>${lineas(e.devengos, e.totalDevengado, 'Total devengado')}</div>
        <div class="bloque"><h3>Deducciones</h3>${lineas(e.deducciones, e.totalDeducciones, 'Total deducciones')}
          <div class="neto" style="margin-top:14px"><span class="eyebrow">Neto a pagar</span><b>${$f(e.neto)}</b></div></div>
        <div class="bloque"><h3>Aportes del empleador</h3>${lineas(e.aportes, e.totalAportes, 'Total aportes')}</div>
        <div class="bloque"><h3>Provisiones</h3>${lineas(e.provisiones, e.totalProvisiones, 'Total provisiones')}
          <div class="lineas" style="margin-top:8px"><div class="total"><span>Costo total para la empresa</span><span>${$f(e.costoTotal)}</span></div></div></div>
      </div>
      <div><h3 style="margin:0 0 8px">Día a día</h3>
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Día</th><th>Turnos</th><th>Horas por concepto</th><th class="num">Valor adicional</th></tr></thead>
        <tbody>${dias || '<tr><td colspan="4" class="tenue">Sin marcaciones en el periodo.</td></tr>'}</tbody></table></div>
        <p class="nota">Ord. ordinaria diurna · RN recargo nocturno · RDF dominical/festivo · RNDF nocturno dominical/festivo · HED/HEN extra diurna/nocturna · HEDDF/HENDF extras en dominical/festivo.</p>
      </div>`;
    $('#btn-cerrar-detalle').addEventListener('click', () => { estado.seleccionado = null; det.hidden = true; pintarLiquidacion(); });
    // Desprendible para el trabajador: se abre WhatsApp o el correo con el resumen listo; la persona de nómina decide enviarlo
    const ficha2 = estado.empleados.find((x) => x.id === e.empleado_id) || {};
    const textoDesp = () => [`*Desprendible de pago · ${empresaActual()?.nombre || ''}*`, `${e.nombre}`, `Periodo: ${fechaLarga(L.inicio)} a ${fechaLarga(L.fin)}`, '',
      '*Devengos*', ...e.devengos.map((x) => `• ${x.concepto}: ${$f(x.valor)}`), `Total devengado: ${$f(e.totalDevengado)}`, '',
      '*Deducciones*', ...e.deducciones.map((x) => `• ${x.concepto}: ${$f(x.valor)}`), `Total deducciones: ${$f(e.totalDeducciones)}`, '',
      `*Neto a pagar: ${$f(e.neto)}*`].join('\n');
    $('#btn-desp-wa').addEventListener('click', () => {
      const cel = String(ficha2.celular || '').replace(/\D/g, '');
      if (cel.length < 10) { aviso('Pon el celular de esta persona en su ficha (Empleados) para enviarle el desprendible.'); return; }
      window.open(`https://wa.me/${cel.length === 10 ? '57' + cel : cel}?text=${encodeURIComponent(textoDesp())}`, '_blank', 'noopener');
    });
    $('#btn-desp-correo').addEventListener('click', () => {
      if (!ficha2.correo) { aviso('Pon el correo de esta persona en su ficha (Empleados).'); return; }
      location.href = `mailto:${encodeURIComponent(ficha2.correo)}?subject=${encodeURIComponent('Desprendible de pago ' + fechaLarga(L.inicio) + ' a ' + fechaLarga(L.fin))}&body=${encodeURIComponent(textoDesp().replace(/\*/g, ''))}`;
    });
    $('#btn-desp-imprimir').addEventListener('click', () => { document.body.classList.add('imprimiendo-desprendible'); window.print(); setTimeout(() => document.body.classList.remove('imprimiendo-desprendible'), 500); });
    det.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Cerrar periodo (guarda la foto del cálculo)
  $('#btn-cerrar').addEventListener('click', () => {
    const L = estado.liquidacion; if (!L) return;
    abrirDialogo({
      titulo: 'Cerrar periodo',
      campos: [{ tipo: 'texto', html: `<p class="ancho">Se guardará la liquidación de <strong>${esc(empresaActual().nombre)}</strong> del ${fechaLarga(L.inicio)} al ${fechaLarga(L.fin)}: ${L.empleados.length} empleados, neto ${$f(L.totales.neto)}. Después solo un administrador podrá reabrirlo.</p>` }],
      textoGuardar: 'Cerrar periodo',
      alGuardar: async () => {
        const datos = { estado: 'cerrado', resultado: L, cerrado_en: new Date().toISOString() };
        if (estado.periodo) await db.actualizar('periodos', estado.periodo.id, datos);
        else await db.insertar('periodos', [{ empresa_id: estado.empresaId, fecha_inicio: L.inicio, fecha_fin: L.fin, ...datos }]);
        cacheLiq.clear(); aviso('Periodo cerrado'); await calcular();
      },
    });
  });

  // Exportar a Excel
  $('#btn-excel').addEventListener('click', async () => {
    const L = estado.liquidacion; if (!L) return;
    try { await cargarXLSX(); } catch (e) { aviso(e.message); return; }
    const resumen = L.empleados.map((e) => ({
      Documento: e.documento, Empleado: e.nombre, Cargo: e.cargo, Salario: e.salario, Días: e.dias,
      'H. ordinarias': e.horas.ORD,
      'H. NOCTURNAS TOTAL': Math.round((e.horas.RN + e.horas.RNDF + e.horas.HEN + e.horas.HENDF) * 100) / 100,
      'H. DOMINICALES': e.horasDominicales || 0, 'H. FESTIVAS': e.horasFestivas || 0,
      'H. nocturnas dentro de la jornada': e.horas.RN, 'H. dominical/festivo diurna': e.horas.RDF, 'H. nocturna dom/fest': e.horas.RNDF,
      'H. extra diurna': e.horas.HED, 'H. extra nocturna': e.horas.HEN, 'H. extra diurna dom/fest': e.horas.HEDDF, 'H. extra nocturna dom/fest': e.horas.HENDF,
      'Valor recargos y extras': Object.values(e.valores).reduce((s, v) => s + v, 0),
      Devengado: e.totalDevengado, Deducciones: e.totalDeducciones, Neto: e.neto, IBC: e.ibc,
      'Aportes empresa': e.totalAportes, Provisiones: e.totalProvisiones, 'Costo total': e.costoTotal,
    }));
    const conceptos = L.empleados.flatMap((e) => [
      ...e.devengos.map((x) => ({ Empleado: e.nombre, Tipo: 'Devengo', Concepto: x.concepto, Valor: x.valor })),
      ...e.deducciones.map((x) => ({ Empleado: e.nombre, Tipo: 'Deducción', Concepto: x.concepto, Valor: x.valor })),
      ...e.aportes.map((x) => ({ Empleado: e.nombre, Tipo: 'Aporte empleador', Concepto: x.concepto, Valor: x.valor })),
      ...e.provisiones.map((x) => ({ Empleado: e.nombre, Tipo: 'Provisión', Concepto: x.concepto, Valor: x.valor })),
    ]);
    const diario = L.empleados.flatMap((e) => e.detalleDias.map((d) => ({
      Empleado: e.nombre, Fecha: d.fecha, Festivo: d.festivo || (d.dominical ? 'Domingo' : ''), Turnos: d.turnos.join(', '),
      ...Object.fromEntries(Object.keys(C.CONCEPTOS).map((c) => [c, d.horas[c] || 0])), 'Valor adicional': d.valor,
    })));
    const enTiempo = !!empresaActual()?.extras_en_tiempo;
    const reporteExtras = L.empleados.map((e) => {
      const tot = e.horas.HED + e.horas.HEN + e.horas.HEDDF + e.horas.HENDF;
      return {
        Empleado: e.nombre, Código: e.codigo_biometrico || '', 'Extra diurna (h)': e.horas.HED, 'Extra nocturna (h)': e.horas.HEN,
        'Extra diurna dom/fest (h)': e.horas.HEDDF, 'Extra nocturna dom/fest (h)': e.horas.HENDF, 'Total horas extra': Math.round(tot * 100) / 100,
        'Días con más de 2 h extra': e.detalleDias.filter((d) => (d.horas.HED || 0) + (d.horas.HEN || 0) + (d.horas.HEDDF || 0) + (d.horas.HENDF || 0) > 2.01).length,
        [enTiempo ? 'Horas a compensar en tiempo' : 'Horas pagadas']: Math.round(tot * 100) / 100,
        [enTiempo ? 'Recargos pagados de esas horas' : 'Valor pagado']: e.valores.HED + e.valores.HEN + e.valores.HEDDF + e.valores.HENDF,
      };
    }).filter((x) => x['Total horas extra'] > 0).sort((a, b) => b['Total horas extra'] - a['Total horas extra']);
    const empresaPago = empresaActual() || {};
    const MEDIO = Object.fromEntries(MEDIOS_PAGO);
    const pagos = L.empleados.map((e) => {
      const f = estado.empleados.find((x) => x.id === e.empleado_id) || {};
      return {
        Documento: e.documento, Empleado: e.nombre, 'Forma de pago': FORMAS_TXT[e.forma_pago] || '', 'Medio de pago': MEDIO[f.medio_pago || empresaPago.medio_pago || 'transferencia'] || '',
        Banco: f.banco || '', 'Tipo de cuenta': f.tipo_cuenta || '', 'Cuenta o celular': f.numero_cuenta || '', 'Neto a pagar': e.neto,
      };
    });
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(pagos), 'Pagos');
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(reporteExtras.length ? reporteExtras : [{ Empleado: 'Sin horas extra en el periodo' }]), 'Horas extra');
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(resumen), 'Resumen');
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(conceptos), 'Conceptos');
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(diario), 'Día a día');
    const nombre = `Nomina_${(empresaActual()?.nombre || 'empresa').replace(/[^\w]+/g, '_')}_${L.inicio}_${L.fin}.xlsx`;
    try { XLSX.writeFile(libro, nombre); aviso('Archivo generado: ' + nombre); }
    catch (e) { aviso('Este navegador bloqueó la descarga.'); }
  });

  // ------------------------------------------------------------------
  // Talento humano: avisos de la semana (descansos, contratos, fichas, vacaciones),
  // calendario de obligaciones, prima, dotación, vacaciones y banco de horas.
  // ------------------------------------------------------------------
  let thTab = 'avisos', thDatos = null;
  const diaSemana = (iso) => C.aFecha(iso).getUTCDay();
  const sumarIso = (iso, n) => C.isoDia(C.sumarDias(C.aFecha(iso), n));
  const docProvisional = (e) => /^(ZK-|R-|PL-)/i.test(String(e.documento || ''));

  async function datosHumana(empresa) {
    const hoy = hoyLocal();
    const lunesProx = sumarIso(lunesDe(hoy), 7), domProx = sumarIso(lunesProx, 6);
    const desdeBanco = empresa.banco_horas_desde || sumarIso(hoy, -60);
    const desdeMarcas = [sumarIso(hoy, -35), desdeBanco].sort()[0];
    const [marcaciones, novedades, horarios] = await Promise.all([
      db.listar('marcaciones', { eq: { empresa_id: empresa.id, anulada: false }, gte: { fecha_hora: sumarIso(desdeMarcas, -1) } }),
      db.listar('novedades', { eq: { empresa_id: empresa.id } }),
      db.listar('horarios', { eq: { empresa_id: empresa.id }, gte: { fecha: sumarIso(hoy, -35) }, lte: { fecha: domProx } }).catch(() => []),
    ]);
    const activos = estado.empleados.filter((e) => e.activo !== false && (!e.fecha_retiro || e.fecha_retiro >= hoy));
    const marcasDe = (e) => marcaciones.filter((m) => (m.empleado_id ? m.empleado_id === e.id : String(m.codigo_biometrico) === String(e.codigo_biometrico)));
    const avisos = [];
    const lista = (arr, f) => arr.map(f);

    // 1. Descansos de la próxima semana sin programar (de quienes marcaron en el último mes)
    const marcan = activos.filter((e) => marcasDe(e).some((m) => m.fecha_hora.slice(0, 10) >= sumarIso(hoy, -30)));
    const sinDescanso = marcan.filter((e) => !horarios.some((h) => h.empleado_id === e.id && h.fecha >= lunesProx && h.fecha <= domProx && h.estado === 'descanso'));
    if (sinDescanso.length) {
      const urgente = [4, 5, 6, 0].includes(diaSemana(hoy));
      avisos.push({ nivel: urgente ? 'aviso' : 'info', titulo: `Programa los descansos de la semana ${fechaLarga(lunesProx)} → ${fechaLarga(domProx)}`,
        detalle: `${sinDescanso.length} de ${marcan.length} personas no tienen día de descanso asignado.`, nombres: lista(sinDescanso, nombreEmpleado),
        accion: { texto: 'Programar descansos', fn: () => { $('#hor-semana').value = lunesProx; mostrarVista('horarios'); } } });
    }
    // 2. Días seguidos sin descanso y compensatorios por domingo/festivo
    const racha = [], compensa = [];
    for (const e of marcan) {
      const fechas = [...new Set(C.emparejarMarcaciones(marcasDe(e)).turnos.map((t) => t.fecha))];
      const n = C.rachaSinDescanso(fechas, hoy);
      if (n >= 6) racha.push({ e, n });
      // semanas completas recientes trabajadas 7 de 7 que incluyen domingo o festivo
      for (let k = 1; k <= 4; k++) {
        const ini = sumarIso(lunesDe(hoy), -7 * k);
        const dias = Array.from({ length: 7 }, (_, i) => sumarIso(ini, i));
        if (dias.every((d) => fechas.includes(d))) { compensa.push({ e, semana: ini }); break; }
      }
    }
    if (racha.length) avisos.push({ nivel: 'critico', titulo: 'Personas sin día de descanso', detalle: 'Llevan 6 días o más trabajando seguido. El descanso semanal es obligatorio.',
      nombres: racha.sort((a, b) => b.n - a.n).map((x) => `${nombreEmpleado(x.e)} · ${x.n} días seguidos`) });
    if (compensa.length) avisos.push({ nivel: 'aviso', titulo: 'Descanso compensatorio pendiente', detalle: 'Trabajaron los 7 días de la semana, domingo incluido: se les debe un día compensatorio (o pagarlo si es ocasional).',
      nombres: compensa.map((x) => `${nombreEmpleado(x.e)} · semana del ${fechaLarga(x.semana)}`) });

    // 3. Contratos y periodo de prueba
    const vencen = activos.filter((e) => e.fecha_fin_contrato && e.fecha_fin_contrato >= hoy && e.fecha_fin_contrato <= sumarIso(hoy, 45));
    if (vencen.length) avisos.push({ nivel: 'critico', titulo: 'Contratos a término fijo por vencer', detalle: 'Si no se va a renovar, el aviso por escrito debe darse con 30 días de anticipación; si no, se prorroga solo.',
      nombres: vencen.sort((a, b) => a.fecha_fin_contrato.localeCompare(b.fecha_fin_contrato)).map((e) => `${nombreEmpleado(e)} · vence ${fechaLarga(e.fecha_fin_contrato)}`) });
    const sinFin = activos.filter((e) => e.tipo_contrato === 'fijo' && !e.fecha_fin_contrato);
    if (sinFin.length) avisos.push({ nivel: 'info', titulo: 'Contratos fijos sin fecha de terminación', detalle: 'Ponla en la ficha para que Jornal avise antes de que venzan.', nombres: lista(sinFin, nombreEmpleado) });
    const prueba = activos.filter((e) => { const fin = sumarIso(e.fecha_ingreso, 60); return fin >= hoy && fin <= sumarIso(hoy, 10); });
    if (prueba.length) avisos.push({ nivel: 'info', titulo: 'Termina el periodo de prueba (2 meses)', detalle: 'Decide si continúan antes de esa fecha.', nombres: prueba.map((e) => `${nombreEmpleado(e)} · ${fechaLarga(sumarIso(e.fecha_ingreso, 60))}`) });

    // 4. Fichas incompletas
    const incompletas = activos.filter((e) => e.en_nomina !== false && (docProvisional(e) || !e.eps || !e.afp || !(+e.salario > 0)))
      .map((e) => `${nombreEmpleado(e)} · falta ${[docProvisional(e) && 'cédula', !e.eps && 'EPS', !e.afp && 'pensión', !(+e.salario > 0) && 'salario'].filter(Boolean).join(', ')}`);
    if (incompletas.length) avisos.push({ nivel: 'aviso', titulo: 'Fichas incompletas', detalle: 'Complétalas en Empleados antes de liquidar (cédula, EPS, pensión, salario).', nombres: incompletas, accion: { texto: 'Ir a Empleados', fn: () => mostrarVista('empleados') } });

    // 5. Activos que no marcan hace más de 15 días (¿se retiraron?)
    const sinMarcar = activos.filter((e) => e.en_nomina !== false && e.fecha_ingreso <= sumarIso(hoy, -15) && !marcasDe(e).some((m) => m.fecha_hora.slice(0, 10) >= sumarIso(hoy, -15)));
    if (sinMarcar.length) avisos.push({ nivel: 'aviso', titulo: 'No marcan hace más de 15 días', detalle: 'Si ya no trabajan, ponles fecha de retiro en Empleados para que no salgan en la nómina.', nombres: lista(sinMarcar, nombreEmpleado), accion: { texto: 'Ir a Empleados', fn: () => mostrarVista('empleados') } });

    // 6. Vacaciones acumuladas
    const vac = activos.map((e) => ({ e, ...C.vacacionesAcumuladas({ empleado: e, novedades: novedades.filter((n) => n.empleado_id === e.id), hoy }) }));
    const muchas = vac.filter((v) => v.pendientes >= 15 && v.diasTrabajados >= 360);
    if (muchas.length) avisos.push({ nivel: 'aviso', titulo: 'Vacaciones acumuladas', detalle: 'Tienen un periodo completo (15 días hábiles) o más sin disfrutar. La ley permite acumular hasta 2 periodos.', nombres: muchas.sort((a, b) => b.pendientes - a.pendientes).map((v) => `${nombreEmpleado(v.e)} · ${v.pendientes} días`) });

    // 7. Cumpleaños de los próximos 7 días
    const cumple = activos.filter((e) => e.fecha_nacimiento).filter((e) => { for (let i = 0; i < 7; i++) if (sumarIso(hoy, i).slice(5) === e.fecha_nacimiento.slice(5)) return true; return false; });
    if (cumple.length) avisos.push({ nivel: 'info', titulo: 'Cumpleaños de esta semana', detalle: '', nombres: cumple.map((e) => `${nombreEmpleado(e)} · ${fechaLarga(hoy.slice(0, 4) + e.fecha_nacimiento.slice(4))}`) });

    // Prima y dotación
    const enNomina = activos.filter((e) => e.en_nomina !== false);
    const prima = enNomina.map((e) => ({ e, ...C.primaServicios({ empleado: e, empresa, parametros: estado.parametros, hoy }) }));
    const p = C.parametroVigente(estado.parametros, hoy);
    const dotacion = enNomina.filter((e) => +e.salario <= 2 * p.smmlv && C.dias360(e.fecha_ingreso, hoy) >= 90);

    // Banco de horas acumulado desde la fecha de la empresa
    const banco = marcan.map((e) => {
      const propias = marcasDe(e);
      const liq = C.liquidarEmpleado({ empleado: e, empresa, parametros: estado.parametros, inicio: desdeBanco, fin: hoy, marcaciones: propias, novedades: novedades.filter((n) => n.empleado_id === e.id) });
      const rep = C.reporteAsistencia({ liquidado: liq, empleado: e, empresa, parametros: estado.parametros, inicio: desdeBanco, fin: hoy, hoy });
      return { e, ...rep.totales };
    });
    const obligaciones = C.obligacionesLaborales(hoy, 13);
    return { hoy, avisos, obligaciones, prima, dotacion, vac, banco, desdeBanco };
  }

  async function pintarHumana() {
    const empresa = empresaActual(); if (!empresa) return;
    $('#th-contenido').innerHTML = '<div class="vacio"><h2>Revisando…</h2></div>';
    const d = await intentar(() => datosHumana(empresa));
    if (!d) return;
    thDatos = d;
    const urg = d.avisos.filter((a) => a.nivel !== 'info').length;
    const badge = $('#badge-humana'); badge.hidden = !urg; badge.textContent = urg;
    const prox = d.obligaciones[0];
    const totPrima = d.prima.reduce((t, x) => t + x.valor, 0);
    const deben = d.banco.filter((b) => b.diferencia <= -0.25).length, debemos = d.banco.filter((b) => b.diferencia >= 0.25).length;
    $('#th-resumen').innerHTML = [
      ['Avisos', String(urg), urg ? 'para revisar esta semana' : 'todo en orden'],
      ['Próxima obligación', prox ? (prox.faltan === 0 ? 'Hoy' : `En ${prox.faltan} días`) : '—', prox ? `${prox.nombre} · ${fechaLarga(prox.fecha)}` : ''],
      ['Prima del semestre', $f(totPrima), `${d.prima.length} personas · se paga máx. el ${fechaLarga(d.prima[0]?.pago || d.hoy)}`],
      ['Banco de horas', `${deben} · ${debemos}`, 'nos deben · les debemos'],
    ].map(([t, v, sub], i) => `<div class="cifra${i === 1 && prox && prox.faltan <= 10 ? ' destacada' : ''}"><span class="eyebrow">${t}</span><b>${esc(v)}</b><small>${esc(sub)}</small></div>`).join('');
    pintarTabHumana();
  }

  function pintarTabHumana() {
    const d = thDatos; if (!d) return;
    $$('#th-tabs button').forEach((b) => b.classList.toggle('activa', b.dataset.th === thTab));
    const c = $('#th-contenido');
    if (thTab === 'avisos') {
      const orden = { critico: 0, aviso: 1, info: 2 };
      c.innerHTML = `<div class="th-grid">
        <div class="th-avisos">${d.avisos.length ? d.avisos.sort((a, b) => orden[a.nivel] - orden[b.nivel]).map((a, i) => `
          <div class="th-aviso th-${a.nivel}">
            <div class="th-aviso-cab"><b>${esc(a.titulo)}</b>${a.accion ? `<button class="btn btn-mini btn-primario" type="button" data-th-accion="${i}">${esc(a.accion.texto)}</button>` : ''}</div>
            ${a.detalle ? `<p class="nota">${esc(a.detalle)}</p>` : ''}
            ${a.nombres && a.nombres.length ? `<details ${a.nombres.length <= 6 ? 'open' : ''}><summary>${a.nombres.length} persona${a.nombres.length > 1 ? 's' : ''}</summary><ul>${a.nombres.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}
          </div>`).join('') : '<div class="vacio"><h2>Todo en orden</h2><p>No hay descansos sin programar, contratos por vencer ni fichas incompletas.</p></div>'}</div>
        <div class="th-calendario panel"><h3>Calendario de obligaciones</h3>
          <ul class="th-fechas">${d.obligaciones.slice(0, 8).map((o) => `<li class="${o.faltan <= 10 ? 'pronto' : ''}"><span class="th-dia"><b>${+o.fecha.slice(8)}</b>${MESES[+o.fecha.slice(5, 7) - 1].slice(0, 3)}</span><div><b>${esc(o.nombre)}</b><small>${esc(o.detalle)}</small><small class="th-faltan">${o.faltan === 0 ? 'Hoy' : o.faltan === 1 ? 'Mañana' : `En ${o.faltan} días`}</small></div></li>`).join('')}</ul></div>
      </div>`;
      $$('[data-th-accion]').forEach((b) => b.addEventListener('click', () => d.avisos[+b.dataset.thAccion].accion.fn()));
    } else if (thTab === 'prima') {
      const p0 = d.prima[0];
      c.innerHTML = `<div class="panel"><div class="th-cab"><div><h3>Prima de servicios · ${p0 ? `${fechaLarga(p0.inicio)} → ${fechaLarga(p0.fin)}` : ''}</h3><p class="nota">(Salario + auxilio de transporte) × días trabajados en el semestre ÷ 360. Se paga a más tardar el ${p0 ? fechaLarga(p0.pago) : ''}. Si alguien tuvo recargos o comisiones variables, la base es el promedio del semestre: revísalo antes de pagar.</p></div>
        <button class="btn btn-primario" type="button" id="btn-th-prima">Descargar Excel</button></div>
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Persona</th><th>Desde</th><th class="num">Días</th><th class="num">Salario</th><th class="num">Auxilio</th><th class="num">Prima</th></tr></thead>
        <tbody>${d.prima.sort((a, b) => nombreEmpleado(a.e).localeCompare(nombreEmpleado(b.e))).map((x) => `<tr><td>${esc(nombreEmpleado(x.e))}${docProvisional(x.e) ? '<span class="sub">ficha incompleta</span>' : ''}</td><td>${fechaLarga(x.desde)}</td><td class="num">${x.dias}</td><td class="num">${$f(x.salario)}</td><td class="num">${$f(x.auxilio)}</td><td class="num"><b>${x.integral ? 'Integral' : $f(x.valor)}</b></td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="5">Total</td><td class="num"><b>${$f(d.prima.reduce((t, x) => t + x.valor, 0))}</b></td></tr></tfoot></table></div></div>
        <div class="panel" style="margin-top:14px"><h3>Dotación</h3><p class="nota">Tienen derecho quienes ganan hasta 2 salarios mínimos y llevan 3 meses o más: un par de zapatos y un vestido de labor el 30 de abril, el 31 de agosto y el 20 de diciembre. No se puede pagar en dinero.</p>
        <ul class="th-lista">${d.dotacion.map((e) => `<li>${esc(nombreEmpleado(e))}${e.area ? `<span class="sub">${esc(e.area)}</span>` : ''}</li>`).join('') || '<li class="tenue">Nadie tiene derecho todavía.</li>'}</ul>
        <p class="nota">${d.dotacion.length} personas.</p></div>`;
      $('#btn-th-prima').addEventListener('click', () => exportarHumana('prima'));
    } else if (thTab === 'vacaciones') {
      c.innerHTML = `<div class="panel"><div class="th-cab"><div><h3>Vacaciones</h3><p class="nota">15 días hábiles por cada año trabajado. Los días tomados salen de las novedades tipo «Vacaciones». Para registrar unas vacaciones ve a Novedades.</p></div>
        <button class="btn btn-primario" type="button" id="btn-th-vac">Descargar Excel</button></div>
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Persona</th><th>Ingreso</th><th class="num">Ganados</th><th class="num">Tomados</th><th class="num">Pendientes</th></tr></thead>
        <tbody>${d.vac.sort((a, b) => b.pendientes - a.pendientes).map((v) => `<tr><td>${esc(nombreEmpleado(v.e))}</td><td>${fechaLarga(v.e.fecha_ingreso)}</td><td class="num">${v.ganados}</td><td class="num">${v.tomados}</td><td class="num"><b>${v.pendientes}</b>${v.pendientes >= 15 && v.diasTrabajados >= 360 ? ' <span class="chip chip-aviso">salir pronto</span>' : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
      $('#btn-th-vac').addEventListener('click', () => exportarHumana('vacaciones'));
    } else {
      c.innerHTML = `<div class="panel"><div class="th-cab"><div><h3>Banco de horas · desde ${fechaLarga(d.desdeBanco)}</h3><p class="nota">Horas trabajadas frente a la jornada semanal, sumadas de todos los cortes. <b>Le debemos</b> = trabajó de más (se compensa con tiempo libre). <b>Nos debe</b> = trabajó de menos. La fecha de inicio se cambia en Ajustes → Empresas → Parámetros.</p></div>
        <button class="btn btn-primario" type="button" id="btn-th-banco">Descargar Excel</button></div>
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Persona</th><th class="num">Días</th><th class="num">Horas</th><th class="num">Jornada</th><th class="num">Saldo</th></tr></thead>
        <tbody>${d.banco.sort((a, b) => a.diferencia - b.diferencia).map((b) => `<tr><td>${esc(nombreEmpleado(b.e))}</td><td class="num">${b.trabajados}</td><td class="num">${hh(b.horas)}</td><td class="num">${hh(b.esperado)}</td><td class="num"><span class="chip ${bancoClase(b.diferencia)}">${bancoTxt(b.diferencia)}</span></td></tr>`).join('')}</tbody></table></div></div>`;
      $('#btn-th-banco').addEventListener('click', () => exportarHumana('banco'));
    }
    etiquetarTablas();
  }
  $$('#th-tabs button').forEach((b) => b.addEventListener('click', () => { thTab = b.dataset.th; pintarTabHumana(); }));

  async function exportarHumana(que) {
    const d = thDatos; if (!d) return;
    try { await cargarXLSX(); } catch (e) { aviso(e.message); return; }
    let filas, nombre;
    if (que === 'prima') {
      filas = d.prima.map((x) => ({ Nombre: nombreEmpleado(x.e), Cédula: x.e.documento, Área: x.e.area || '', Desde: x.desde, 'Días del semestre': x.dias, Salario: x.salario, 'Auxilio de transporte': x.auxilio, Base: x.base, Prima: x.valor }));
      filas.push({ Nombre: 'TOTAL', Prima: d.prima.reduce((t, x) => t + x.valor, 0) });
      const dot = d.dotacion.map((e) => ({ Nombre: nombreEmpleado(e), Cédula: e.documento, Área: e.area || '', Salario: +e.salario, Ingreso: e.fecha_ingreso }));
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), 'Prima');
      XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(dot.length ? dot : [{ Nota: 'Sin personas con derecho' }]), 'Dotación');
      nombre = `Prima_y_dotacion_${d.hoy}.xlsx`; XLSX.writeFile(libro, nombre); aviso('Archivo generado: ' + nombre); return;
    }
    if (que === 'vacaciones') { filas = d.vac.map((v) => ({ Nombre: nombreEmpleado(v.e), Cédula: v.e.documento, Ingreso: v.e.fecha_ingreso, 'Días trabajados': v.diasTrabajados, 'Días ganados': v.ganados, 'Días tomados': v.tomados, 'Días pendientes': v.pendientes })); nombre = `Vacaciones_${d.hoy}.xlsx`; }
    else { filas = d.banco.map((b) => ({ Nombre: nombreEmpleado(b.e), Área: b.e.area || '', 'Días trabajados': b.trabajados, 'Horas trabajadas': Math.round(b.horas * 100) / 100, 'Horas de la jornada': Math.round(b.esperado * 100) / 100, 'Saldo (+ le debemos / − nos debe)': Math.round(b.diferencia * 100) / 100 })); nombre = `Banco_de_horas_${d.hoy}.xlsx`; }
    const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), 'Datos');
    XLSX.writeFile(libro, nombre); aviso('Archivo generado: ' + nombre);
  }

  // ------------------------------------------------------------------
  // Reporte de asistencia: por persona y por día, con almuerzo, recargos,
  // faltas y el banco de horas de cada semana. Se descarga en Excel.
  // ------------------------------------------------------------------
  const ESTADO_DIA = {
    trabajo: ['Trabajó', ''], incompleto: ['Vino · incompleto', 'chip-aviso'], falta: ['Falta', 'chip-critico'], sin_marcar: ['Sin marcar', 'chip-tenue'],
    descanso: ['Descanso', 'chip-tenue'], novedad: ['Novedad', 'chip-info'], fuera: ['', ''], futuro: ['', ''],
  };
  const hh = (h) => { const n = Math.round((+h || 0) * 100) / 100; if (!n) return '0 h'; const H = Math.floor(Math.abs(n)), M = Math.round((Math.abs(n) - H) * 60); return `${n < 0 ? '−' : ''}${H} h${M ? ` ${String(M).padStart(2, '0')}` : ''}`; };
  const bancoTxt = (d) => (Math.abs(d) < 0.25 ? 'Al día' : d > 0 ? `Le debemos ${hh(d)}` : `Nos debe ${hh(-d)}`);
  const bancoClase = (d) => (Math.abs(d) < 0.25 ? 'chip-ok' : d > 0 ? 'chip-info' : 'chip-aviso');
  let repDatos = null, repAbrir = null;

  // Corregir un día desde el reporte: la persona vino y no marcó (o le falta una marcación),
  // o el día fue descanso, permiso, incapacidad o vacaciones. Queda como marcación manual
  // (con el motivo) o como horario de ese día, y el reporte se recalcula.
  $('#rep-lista').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-corregir]'); if (!b) return;
    const p = repDatos && repDatos.filas.find((x) => x.empleado_id === b.dataset.emp);
    const e = estado.empleados.find((x) => x.id === b.dataset.emp);
    if (!p || !e) return;
    const fecha = b.dataset.corregir;
    const dia = p.dias.find((x) => x.fecha === fecha) || {};
    const yaMarco = p.marcaciones.filter((m) => m.fecha_hora.slice(0, 10) === fecha).map((m) => m.fecha_hora.slice(11, 16));
    const t = dia.turnos || [];
    abrirDialogo({
      titulo: `${nombreEmpleado(e)} · ${fechaLarga(fecha)}`,
      campos: [
        { tipo: 'texto', html: `<p class="ancho nota">${yaMarco.length ? `Marcaciones de ese día: <b class="mono">${yaMarco.join(' · ')}</b>. Escribe solo las que faltan (las que ya están no se repiten).` : 'Ese día no tiene marcaciones.'}</p>` },
        { nombre: 'que', etiqueta: '¿Qué pasó ese día?', tipo: 'select', ancho: true, opciones: [['vino', 'Vino a trabajar: poner sus horas'], ['descanso', 'Era su día de descanso'], ['permiso', 'Tuvo permiso'], ['incapacidad', 'Estaba incapacitado'], ['vacaciones', 'Estaba de vacaciones']] },
        { nombre: 'entrada', etiqueta: 'Entrada', tipo: 'time', defecto: t[0] ? t[0].e : '' },
        { nombre: 'sale_almuerzo', etiqueta: 'Salió a almorzar', tipo: 'time', defecto: t.length > 1 ? t[0].s : '' },
        { nombre: 'regresa', etiqueta: 'Regresó', tipo: 'time', defecto: t.length > 1 ? t[1].e : '' },
        { nombre: 'salida', etiqueta: 'Salida', tipo: 'time', defecto: t.length ? t[t.length - 1].s : '' },
        { nombre: 'motivo', etiqueta: 'Motivo o quién lo confirmó', ancho: true, ayuda: 'Ej. Olvidó marcar, lo confirma el jefe de cocina' },
      ],
      textoGuardar: 'Guardar corrección',
      alGuardar: async (d) => {
        if (d.que === 'vino') {
          const horas = [['entrada', d.entrada], ['salida', d.sale_almuerzo], ['entrada', d.regresa], ['salida', d.salida]].filter(([, h]) => h);
          if (!horas.length) throw new Error('Escribe al menos una hora.');
          const codigo = String(e.codigo_biometrico || 'M-' + e.id.slice(0, 8));
          let dia2 = fecha, prev = null;
          const filas = [];
          for (const [tipo, h] of horas) {
            if (prev && h < prev) dia2 = C.isoDia(C.sumarDias(C.aFecha(dia2), 1)); // turno que pasa la medianoche
            prev = h;
            if (dia2 === fecha && yaMarco.includes(h)) continue;
            filas.push({ empresa_id: estado.empresaId, empleado_id: e.id, codigo_biometrico: codigo, fecha_hora: `${dia2} ${h}:00`, tipo, origen: 'manual', anulada: false, observacion: d.motivo || 'Corregido desde el reporte' });
          }
          if (filas.length) await db.insertar('marcaciones', filas);
          aviso(filas.length ? `Se agregaron ${filas.length} marcaciones` : 'Esas horas ya estaban marcadas');
        } else {
          const ya = (await db.listar('horarios', { eq: { empleado_id: e.id, fecha } }))[0];
          const fila = { estado: d.que, funcion: d.motivo || null, am_entrada: null, am_salida: null, pm_entrada: null, pm_salida: null };
          if (ya) await db.actualizar('horarios', ya.id, fila);
          else await db.insertar('horarios', [{ ...fila, empresa_id: estado.empresaId, empleado_id: e.id, fecha }]);
          aviso('Día guardado como ' + d.que);
        }
        invalidarDatos(); repAbrir = e.id; pintarReporte();
      },
    });
  });

  async function calcularReporte(empresa, r) {
    const margenIni = C.isoDia(C.sumarDias(C.aFecha(r.inicio), -1));
    const margenFin = C.isoDia(C.sumarDias(C.aFecha(r.fin), 2));
    const [marcaciones, novedades, horarios] = await Promise.all([
      db.listar('marcaciones', { eq: { empresa_id: empresa.id, anulada: false }, gte: { fecha_hora: margenIni }, lte: { fecha_hora: margenFin } }),
      db.listar('novedades', { eq: { empresa_id: empresa.id }, gte: { fecha: r.inicio }, lte: { fecha: r.fin } }),
      db.listar('horarios', { eq: { empresa_id: empresa.id }, gte: { fecha: r.inicio }, lte: { fecha: r.fin } }).catch(() => []),
    ]);
    // Hasta dónde hay datos: si el reloj dejó de enviar (o el archivo llega hasta cierto día),
    // los días siguientes no se cuentan como faltas ni como horas que nos deben.
    const enPeriodo = marcaciones.map((m) => m.fecha_hora.slice(0, 10)).filter((f) => f >= r.inicio && f <= r.fin).sort();
    const hoyCO = hoyLocal();
    const datosHasta = enPeriodo.length ? (enPeriodo[enPeriodo.length - 1] < hoyCO ? enPeriodo[enPeriodo.length - 1] : hoyCO) : null;
    const personas = estado.empleados.filter((e) => e.fecha_ingreso <= r.fin && (e.activo !== false || (e.fecha_retiro && e.fecha_retiro >= r.inicio)));
    const filas = personas.map((e) => {
      const propias = marcaciones.filter((m) => (m.empleado_id ? m.empleado_id === e.id : String(m.codigo_biometrico) === String(e.codigo_biometrico)));
      const liquidado = C.liquidarEmpleado({
        empleado: e, empresa, parametros: estado.parametros, inicio: r.inicio, fin: r.fin, marcaciones: propias,
        novedades: novedades.filter((n) => n.empleado_id === e.id),
      });
      const rep = C.reporteAsistencia({ liquidado, empleado: e, empresa, horarios: horarios.filter((h) => h.empleado_id === e.id), parametros: estado.parametros, inicio: r.inicio, fin: r.fin, hoy: datosHasta || hoyCO });
      rep.marcaciones = propias.filter((m) => m.fecha_hora.slice(0, 10) >= r.inicio && m.fecha_hora.slice(0, 10) <= r.fin).sort((a, b) => a.fecha_hora.localeCompare(b.fecha_hora));
      rep.area = e.area || '';
      return rep;
    }).filter((x) => x.marcaciones.length || x.dias.some((d) => d.programado));
    return { r, filas, datosHasta, hayDatos: enPeriodo.length > 0 };
  }

  async function pintarReporte() {
    const empresa = empresaActual(); const r = rangoPeriodo('rep');
    if (!empresa || !r) return;
    $('#rep-rango').textContent = `${fechaLarga(r.inicio)} → ${fechaLarga(r.fin)}`;
    $('#rep-alertas').innerHTML = ''; $('#rep-resumen').innerHTML = '';
    const areas = areasEmpresa(); const sel = $('#rep-area'); const prev = sel.value;
    sel.innerHTML = `<option value="">Todas</option>${areas.map((a) => `<option ${a === prev ? 'selected' : ''}>${esc(a)}</option>`).join('')}`;
    $('#rep-lista').innerHTML = '<div class="vacio"><h2>Calculando…</h2></div>';
    $('#btn-rep-excel').disabled = true;
    const datos = await intentar(() => calcularReporte(empresa, r));
    if (!datos) return;
    repDatos = datos;
    $('#btn-rep-excel').disabled = !datos.filas.length;
    const corte = datos.datosHasta && datos.datosHasta < r.fin && datos.datosHasta < hoyLocal();
    $('#rep-rango').textContent = `${fechaLarga(r.inicio)} → ${fechaLarga(r.fin)}` + (!datos.hayDatos ? ' · todavía no hay marcaciones en estas fechas'
      : corte ? ` · hay marcaciones hasta el ${fechaLarga(datos.datosHasta)}; los días siguientes no se cuentan` : '');
    pintarListaReporte();
  }

  function pintarListaReporte() {
    if (!repDatos) return;
    const q = ($('#rep-buscar').value || '').trim().toLowerCase();
    const area = $('#rep-area').value; const filtro = $('#rep-filtro').value;
    const base = repDatos.filas.filter((p) => (!area || p.area === area) && (!q || `${p.nombre} ${p.codigo}`.toLowerCase().includes(q)));
    const lista = base.filter((p) => {
      const t = p.totales;
      if (filtro === 'faltas') return t.faltas + t.posiblesFaltas > 0;
      if (filtro === 'incompletas') return t.incompletas > 0;
      if (filtro === 'debe') return t.diferencia <= -0.25;
      if (filtro === 'debemos') return t.diferencia >= 0.25;
      return true;
    }).sort((a, b) => ((b.totales.faltas + b.totales.posiblesFaltas + b.totales.incompletas) - (a.totales.faltas + a.totales.posiblesFaltas + a.totales.incompletas)) || a.nombre.localeCompare(b.nombre, 'es'));

    // Resumen de arriba (sobre las personas visibles por área y búsqueda)
    const suma = (k) => base.reduce((t, p) => t + p.totales[k], 0);
    const deben = base.filter((p) => p.totales.diferencia <= -0.25), debemos = base.filter((p) => p.totales.diferencia >= 0.25);
    $('#rep-resumen').innerHTML = [
      ['Personas', base.length, `${suma('trabajados')} días trabajados`],
      ['Horas trabajadas', hh(suma('horas')), `${hh(suma('nocturnas'))} nocturnas · ${hh(suma('dominicales'))} dominicales · ${hh(suma('festivas'))} festivas`],
      ['Faltas', suma('faltas') + suma('posiblesFaltas'), suma('faltas') ? `${suma('faltas')} con turno programado` : 'días sin marcar de más'],
      ['Les falta marcar', suma('incompletas'), 'entradas o salidas sin pareja'],
      ['Nos deben', hh(-deben.reduce((t, p) => t + p.totales.diferencia, 0)), `${deben.length} personas`],
      ['Les debemos', hh(debemos.reduce((t, p) => t + p.totales.diferencia, 0)), `${debemos.length} personas`],
    ].map(([t, v, s]) => `<div class="cifra"><span class="eyebrow">${t}</span><b>${v}</b><small>${esc(s)}</small></div>`).join('');

    // Alertas: quién faltó y a quién le falta marcar
    const faltas = base.flatMap((p) => p.dias.filter((d) => d.estado === 'falta').map((d) => ({ p, d })));
    const posibles = base.filter((p) => p.totales.posiblesFaltas > 0);
    const incomp = base.flatMap((p) => p.dias.filter((d) => d.incompleta).map((d) => ({ p, d })));
    $('#rep-alertas').innerHTML = (faltas.length || posibles.length || incomp.length) ? `<div class="rep-alertas">
      ${faltas.length ? `<div class="alerta-rep ar-malo"><b>Faltaron con turno programado</b><ul>${faltas.slice(0, 40).map(({ p, d }) => `<li>${esc(p.nombre)} · ${fechaLarga(d.fecha)}</li>`).join('')}${faltas.length > 40 ? `<li>y ${faltas.length - 40} más…</li>` : ''}</ul></div>` : ''}
      ${posibles.length ? `<div class="alerta-rep ar-aviso"><b>Trabajaron menos días de los esperados</b><ul>${posibles.slice(0, 40).map((p) => `<li>${esc(p.nombre)} · ${p.totales.posiblesFaltas} día${p.totales.posiblesFaltas > 1 ? 's' : ''} sin marcar de más</li>`).join('')}${posibles.length > 40 ? `<li>y ${posibles.length - 40} más…</li>` : ''}</ul></div>` : ''}
      ${incomp.length ? `<div class="alerta-rep ar-info"><b>Les falta marcar entrada o salida</b><ul>${incomp.slice(0, 40).map(({ p, d }) => `<li>${esc(p.nombre)} · ${fechaLarga(d.fecha)}</li>`).join('')}${incomp.length > 40 ? `<li>y ${incomp.length - 40} más…</li>` : ''}</ul><small>Corrígelo en Asistencia → Marcación manual.</small></div>` : ''}
    </div>` : '';

    if (!lista.length) { $('#rep-lista').innerHTML = '<div class="vacio"><h2>No hay personas con ese filtro</h2><p>Revisa el periodo o que el reloj esté enviando las marcaciones.</p></div>'; return; }
    $('#rep-lista').innerHTML = lista.map((p) => {
      const t = p.totales;
      const chips = [
        t.faltas + t.posiblesFaltas ? `<span class="chip chip-critico">${t.faltas + t.posiblesFaltas} falta${t.faltas + t.posiblesFaltas > 1 ? 's' : ''}</span>` : '',
        t.incompletas ? `<span class="chip chip-aviso">${t.incompletas} sin marcar salida/entrada</span>` : '',
        t.tardes ? `<span class="chip chip-aviso">${t.tardes} llegada${t.tardes > 1 ? 's' : ''} tarde</span>` : '',
        `<span class="chip ${bancoClase(t.diferencia)}">${bancoTxt(t.diferencia)}</span>`,
      ].join('');
      return `<details class="rep-persona" data-id="${p.empleado_id}">
        <summary>
          <div class="rp-nombre"><b>${esc(p.nombre)}</b><small>${esc([p.area, p.codigo ? 'Código ' + p.codigo : ''].filter(Boolean).join(' · '))}</small></div>
          <div class="rp-cifra"><b>${t.trabajados}</b><small>días</small></div>
          <div class="rp-cifra"><b>${hh(t.horas)}</b><small>de ${hh(t.esperado)}</small></div>
          <div class="rp-cifra"><b>${hh(t.nocturnas)}</b><small>nocturnas</small></div>
          <div class="rp-cifra"><b>${hh(t.dominicales)}</b><small>dominicales</small></div>
          <div class="rp-cifra"><b>${hh(t.festivas)}</b><small>festivas</small></div>
          <div class="rp-chips">${chips}</div>
        </summary>
        <div class="rp-cuerpo"></div>
      </details>`;
    }).join('');
    $$('#rep-lista details').forEach((det) => det.addEventListener('toggle', () => {
      if (!det.open || det.dataset.pintado) return;
      det.dataset.pintado = '1';
      const p = repDatos.filas.find((x) => x.empleado_id === det.dataset.id);
      det.querySelector('.rp-cuerpo').innerHTML = detallePersonaReporte(p);
    }));
    if (repAbrir) { const det = $(`#rep-lista details[data-id="${repAbrir}"]`); if (det) { det.open = true; det.scrollIntoView({ block: 'nearest' }); } repAbrir = null; }
  }

  function detallePersonaReporte(p) {
    const semanaDe = (f) => p.semanas.find((w) => w.desde <= f && f <= w.hasta);
    let html = '<div class="tabla-envoltura"><table class="tabla tabla-rep"><thead><tr><th>Día</th><th>Estado</th><th>Marcaciones</th><th>Almuerzo</th><th>Horas</th><th>Nocturnas</th><th>Dominicales</th><th>Festivas</th><th>Extra</th><th>Programado</th><th>Observaciones</th><th></th></tr></thead><tbody>';
    let semanaActual = null;
    p.dias.forEach((d) => {
      const w = semanaDe(d.fecha);
      if (w && w !== semanaActual) {
        semanaActual = w;
        html += `<tr class="fila-semana"><td colspan="12"><b>Semana ${fechaLarga(w.desde)} → ${fechaLarga(w.hasta)}</b> · ${w.trabajados} días · ${hh(w.horas)} de ${hh(w.esperado)} <span class="chip ${bancoClase(w.diferencia)}">${bancoTxt(w.diferencia)}</span>${w.posiblesFaltas ? ` <span class="chip chip-critico">${w.posiblesFaltas} posible${w.posiblesFaltas > 1 ? 's' : ''} falta${w.posiblesFaltas > 1 ? 's' : ''}</span>` : ''}${w.sinDescanso ? ' <span class="chip chip-critico">Sin día de descanso</span>' : ''}</td></tr>`;
      }
      if (d.estado === 'fuera' || d.estado === 'futuro') return;
      const [txt, cls] = ESTADO_DIA[d.estado] || ['', ''];
      const fest = d.festivo ? `<span class="sub">${esc(d.festivo)}</span>` : '';
      html += `<tr class="${d.estado === 'falta' ? 'fila-falta' : d.estado === 'sin_marcar' || d.estado === 'descanso' ? 'fila-tenue' : ''}">
        <td>${fechaLarga(d.fecha)}${fest}</td>
        <td>${txt ? `<span class="chip ${cls}">${txt}</span>` : ''}${d.incompleta && d.estado !== 'incompleto' ? ' <span class="chip chip-aviso">Falta marcar</span>' : ''}</td>
        <td class="mono">${(d.turnos || []).map((x) => `${x.e}–${x.s}`).join(' · ')}</td>
        <td>${d.almuerzo ? `${d.almuerzo} min` : ''}</td>
        <td class="num">${d.horas ? hh(d.horas) : ''}</td>
        <td class="num">${d.nocturnas ? hh(d.nocturnas) : ''}</td>
        <td class="num">${d.dominicales ? hh(d.dominicales) : ''}</td>
        <td class="num">${d.festivas ? hh(d.festivas) : ''}</td>
        <td class="num">${d.extra ? hh(d.extra) : ''}</td>
        <td>${esc(d.programado || '')}</td>
        <td>${esc(d.obs.join(' · '))}</td>
        <td>${d.estado !== 'trabajo' || d.incompleta ? `<button class="btn btn-mini" type="button" data-corregir="${d.fecha}" data-emp="${p.empleado_id}">Corregir</button>` : `<button class="btn btn-mini btn-fantasma" type="button" data-corregir="${d.fecha}" data-emp="${p.empleado_id}" title="Agregar o ajustar marcaciones de este día">Ajustar</button>`}</td></tr>`;
    });
    html += '</tbody></table></div>';
    return html;
  }

  ['#rep-buscar', '#rep-area', '#rep-filtro'].forEach((id) => $(id).addEventListener(id === '#rep-buscar' ? 'input' : 'change', pintarListaReporte));
  ['#rep-mes', '#rep-tramo'].forEach((id) => $(id).addEventListener('change', () => { etiquetarTramos(); pintarReporte(); }));

  $('#btn-rep-excel').addEventListener('click', async () => {
    if (!repDatos) return;
    try { await cargarXLSX(); } catch (e) { aviso(e.message); return; }
    const { r } = repDatos;
    const area = $('#rep-area').value;
    const filas = repDatos.filas.filter((p) => !area || p.area === area);
    const fechaCO = (fh) => `${fh.slice(8, 10)}/${fh.slice(5, 7)}/${fh.slice(0, 4)} ${fh.slice(11, 16)}`;
    const h2 = (v) => Math.round((+v || 0) * 100) / 100;
    const resumen = filas.map((p) => ({
      Código: p.codigo, Nombre: p.nombre, Área: p.area, 'Días trabajados': p.totales.trabajados,
      Faltas: p.totales.faltas, 'Posibles faltas (días sin marcar de más)': p.totales.posiblesFaltas,
      'Marcaciones incompletas': p.totales.incompletas, 'Llegadas tarde': p.totales.tardes,
      'Horas trabajadas': h2(p.totales.horas), 'Horas de la jornada': h2(p.totales.esperado),
      'Diferencia (+ le debemos / − nos debe)': h2(p.totales.diferencia),
      'Horas nocturnas (todas)': h2(p.totales.nocturnas), 'Nocturnas dentro de la jornada': h2(p.totales.nocturnasJornada), 'Nocturnas en horas extra': h2(p.totales.nocturnasExtra),
      'Horas dominicales': h2(p.totales.dominicales), 'Horas festivas': h2(p.totales.festivas), 'Horas extra': h2(p.totales.extra),
      'Almuerzo promedio (min)': p.totales.almuerzoProm, 'Valor recargos': Math.round(p.totales.valorRecargos),
    }));
    const diario = filas.flatMap((p) => p.dias.filter((d) => d.estado !== 'fuera' && d.estado !== 'futuro').map((d) => ({
      Código: p.codigo, Nombre: p.nombre, Área: p.area, Fecha: `${d.fecha.slice(8)}/${d.fecha.slice(5, 7)}/${d.fecha.slice(0, 4)}`, Día: d.dia,
      Festivo: d.festivo || (d.dominical ? 'Domingo' : ''), Estado: (ESTADO_DIA[d.estado] || [''])[0],
      Entrada: d.entrada || '', 'Salida a almorzar': d.turnos && d.turnos.length > 1 ? d.turnos[0].s : '', 'Regreso': d.turnos && d.turnos.length > 1 ? d.turnos[1].e : '',
      Salida: d.salida || '', 'Turnos': (d.turnos || []).map((x) => `${x.e}-${x.s}`).join(' / '), 'Almuerzo (min)': d.almuerzo || 0,
      'Horas trabajadas': h2(d.horas), 'Horas nocturnas': h2(d.nocturnas), 'Horas dominicales': h2(d.dominicales), 'Horas festivas': h2(d.festivas), 'Horas extra': h2(d.extra),
      Programado: d.programado || '', Observaciones: d.obs.join(' · '),
    })));
    const semanas = filas.flatMap((p) => p.semanas.filter((w) => w.diasCuentan).map((w) => ({
      Nombre: p.nombre, Área: p.area, Desde: w.desde, Hasta: w.hasta, 'Días trabajados': w.trabajados,
      'Horas trabajadas': h2(w.horas), 'Horas de la jornada': h2(w.esperado), 'Diferencia (+ le debemos / − nos debe)': h2(w.diferencia),
      Faltas: w.faltas, 'Posibles faltas': w.posiblesFaltas,
    })));
    const faltas = filas.flatMap((p) => [
      ...p.dias.filter((d) => d.estado === 'falta').map((d) => ({ Nombre: p.nombre, Área: p.area, Fecha: d.fecha, Día: d.dia, Motivo: 'Tenía turno programado y no marcó' })),
      ...p.dias.filter((d) => d.incompleta).map((d) => ({ Nombre: p.nombre, Área: p.area, Fecha: d.fecha, Día: d.dia, Motivo: d.obs.filter((o) => /falta marcar|sin pareja/i.test(o)).join(' · ') || 'Marcación sin pareja' })),
      ...p.semanas.filter((w) => w.posiblesFaltas).map((w) => ({ Nombre: p.nombre, Área: p.area, Fecha: `${w.desde} a ${w.hasta}`, Día: '', Motivo: `Trabajó ${w.trabajados} días; ${w.posiblesFaltas} día(s) sin marcar de más` })),
    ]);
    // Las marcaciones tal cual, en el mismo formato del reporte del reloj (ID, Nombre, Fecha / Hora, Estado)
    const marcas = filas.flatMap((p) => {
      const entradas = new Set(), salidas = new Set();
      p.dias.forEach((d) => (d.turnos || []).forEach((x) => { entradas.add(`${d.fecha} ${x.e}`); }));
      p.dias.forEach((d) => (d.turnos || []).forEach((x) => { salidas.add(x.s); }));
      return p.marcaciones.map((m) => ({
        ID: p.codigo, Nombre: p.nombre, 'Fecha / Hora': fechaCO(m.fecha_hora),
        Estado: m.tipo === 'entrada' ? 'Entrada' : m.tipo === 'salida' ? 'Salida' : entradas.has(m.fecha_hora.slice(0, 16)) ? 'Entrada' : 'Salida',
        'Tipo de Registro': m.origen === 'manual' ? 'Manual' : m.metodo === 'rostro' ? 'Rostro' : 'Normal',
      }));
    });
    const libro = XLSX.utils.book_new();
    const hoja = (rows, nombre, anchos) => { const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Nota: 'Sin datos en el periodo' }]); if (anchos) ws['!cols'] = anchos.map((w) => ({ wch: w })); XLSX.utils.book_append_sheet(libro, ws, nombre); };
    hoja(resumen, 'Resumen', [8, 30, 14, 10, 8, 12, 12, 10, 12, 12, 14, 12, 14, 10, 12, 14]);
    hoja(diario, 'Día a día', [8, 30, 14, 11, 10, 14, 11, 8, 10, 9, 8, 26, 10, 10, 10, 10, 10, 16, 40]);
    hoja(semanas, 'Semanas', [30, 14, 11, 11, 10, 12, 12, 14, 8, 10]);
    hoja(faltas, 'Faltas', [30, 14, 22, 10, 50]);
    hoja(marcas, 'Marcaciones', [8, 30, 18, 10, 14]);
    const nombre = `Asistencia_${(empresaActual()?.nombre || 'empresa').replace(/[^\w]+/g, '_').slice(0, 30)}_${r.inicio}_${r.fin}.xlsx`;
    try { XLSX.writeFile(libro, nombre); aviso('Archivo generado: ' + nombre); }
    catch (e) { aviso('Este navegador bloqueó la descarga.'); }
  });

  // ------------------------------------------------------------------
  // Asistencia: importación del biométrico
  // ------------------------------------------------------------------
  // Nombres del reloj: "JHON JAIRO CARDONA PATIÑO" → nombres "Jhon Jairo", apellidos "Cardona Patiño"
  function separarNombre(completo) {
    const tit = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    const p = String(completo || '').trim().split(/\s+/).filter(Boolean).map(tit);
    if (p.length <= 1) return { nombres: p[0] || 'Sin nombre', apellidos: '' };
    if (p.length === 2) return { nombres: p[0], apellidos: p[1] };
    if (p.length === 3) return { nombres: p[0], apellidos: p.slice(1).join(' ') };
    return { nombres: p.slice(0, p.length - 2).join(' '), apellidos: p.slice(-2).join(' ') };
  }
  const leerBuffer = (archivo) => (archivo.arrayBuffer ? archivo.arrayBuffer() : new Promise((ok, mal) => {
    const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => mal(r.error); r.readAsArrayBuffer(archivo);
  }));
  async function leerArchivo(archivo) {
    const nombre = archivo.name.toLowerCase();
    if (/\.(xls|xlsx|xlsm|ods)$/.test(nombre)) {
      await cargarXLSX();
      const libro = XLSX.read(new Uint8Array(await leerBuffer(archivo)), { type: 'array' });
      const filas = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, raw: false, defval: '' });
      return C.leerFilasBiometrico(filas);
    }
    const texto = await archivo.text();
    // CSV/TXT con encabezados (ID, Nombre, Fecha/Hora, Estado…) o formato crudo attlog.dat
    const filas = texto.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.split(/\t|;|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, '').trim()));
    const tabla = C.leerFilasBiometrico(filas);
    return tabla.columnas ? tabla : C.leerArchivoBiometrico(texto);
  }

  let pendientes = [], nuevosEmpleados = [], renombrar = [];
  // Nombre que llegó vacío o dañado desde el reloj ("123", "Nn-45", "Código 7", símbolos)
  const nombreProvisional = (e) => {
    const t = `${e.nombres || ''} ${e.apellidos || ''}`.trim();
    return !/[A-Za-zÁÉÍÓÚÑÜáéíóúñü]{2,}/.test(t) || /^c[oó]digo\s+\d+$/i.test(t) || /^nn-?\d*/i.test(t);
  };
  $('#archivo-bio').addEventListener('change', async (ev) => {
    const archivo = ev.target.files[0]; if (!archivo) return;
    const previa = $('#import-previa'); previa.hidden = false; previa.textContent = 'Leyendo archivo…';
    let lectura;
    try { lectura = await leerArchivo(archivo); }
    catch (e) { previa.innerHTML = `<div class="alerta">${esc(e.message)}</div>`; return; }
    const { registros, errores } = lectura;
    const porCodigo = new Map(estado.empleados.map((e) => [String(e.codigo_biometrico), e]));
    const sinFicha = new Map();
    registros.forEach((r) => { if (!porCodigo.has(r.codigo) && !sinFicha.has(r.codigo)) sinFicha.set(r.codigo, r.nombre || ''); });
    nuevosEmpleados = [...sinFicha.entries()].map(([codigo, nombre]) => ({ codigo, nombre }));
    const nombreArchivo = new Map();
    registros.forEach((r) => { if (r.nombre && /[A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}/.test(r.nombre) && !nombreArchivo.has(r.codigo)) nombreArchivo.set(r.codigo, r.nombre); });
    renombrar = estado.empleados.filter((e) => nombreProvisional(e) && nombreArchivo.has(String(e.codigo_biometrico)))
      .map((e) => ({ id: e.id, codigo: String(e.codigo_biometrico), nombre: nombreArchivo.get(String(e.codigo_biometrico)) }));
    pendientes = registros.map((r) => ({ codigo: r.codigo, fecha_hora: r.fecha_hora, tipo: r.tipo || null }));
    const fechas = registros.map((r) => r.fecha_hora).sort();
    const conTipo = registros.filter((r) => r.tipo).length;
    previa.innerHTML = `
      <div><strong>${registros.length.toLocaleString('es-CO')}</strong> marcaciones de <strong>${new Set(registros.map((r) => r.codigo)).size}</strong> personas${fechas.length ? `, del ${fechaLarga(fechas[0].slice(0, 10))} al ${fechaLarga(fechas[fechas.length - 1].slice(0, 10))}` : ''}.${conTipo ? ` El archivo trae Entrada/Salida en ${conTipo.toLocaleString('es-CO')} de ellas.` : ''}</div>
      ${renombrar.length ? `<div class="alerta"><label class="check-linea"><input type="checkbox" id="renombrar-empleados" checked> Poner el nombre a ${renombrar.length} empleados que llegaron del reloj sin nombre</label>
        <details><summary>Ver lista</summary>${renombrar.map((n) => `<div class="mono">${esc(n.codigo)} · ${esc(n.nombre)}</div>`).join('')}</details></div>` : ''}
      ${nuevosEmpleados.length ? `<div class="alerta"><label class="check-linea"><input type="checkbox" id="crear-empleados" checked> Crear ${nuevosEmpleados.length} empleados nuevos con el nombre y el código del reloj</label>
        <span class="sub">Quedan con salario mínimo provisional y marcados "Completar ficha" para que pongas cédula, salario y fecha de ingreso antes de liquidar.</span>
        <details><summary>Ver lista</summary>${nuevosEmpleados.map((n) => `<div class="mono">${esc(n.codigo)} · ${esc(n.nombre || 'sin nombre')}</div>`).join('')}</details></div>` : ''}
      ${errores.length ? `<div class="alerta">${errores.length} filas no se pudieron leer (${esc(errores.slice(0, 3).join('; '))}${errores.length > 3 ? '…' : ''}).</div>` : ''}`;
    $('#btn-importar').hidden = !registros.length;
  });
  $('#btn-importar').addEventListener('click', () => intentar(async () => {
    if (!estado.empresaId) { aviso('Elige primero la empresa.'); return; }
    if (!pendientes.length) { aviso('Primero elige el archivo del reloj.'); return; }
    const btn = $('#btn-importar'); btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      const crear = $('#crear-empleados');
      if (nuevosEmpleados.length && crear && crear.checked) {
        const p = C.parametroVigente(estado.parametros, C.isoDia(new Date()));
        const inicio = pendientes.map((m) => m.fecha_hora).sort()[0].slice(0, 10);
        await db.insertar('empleados', nuevosEmpleados.map((n) => ({
          empresa_id: estado.empresaId, ...separarNombre(n.nombre), documento: 'ZK-' + n.codigo,
          codigo_biometrico: n.codigo, salario: p.smmlv, fecha_ingreso: inicio,
        })));
        await cargarEmpleados();
      }
      const ren = $('#renombrar-empleados');
      if (renombrar.length && ren && ren.checked) {
        for (const r of renombrar) await db.actualizar('empleados', r.id, separarNombre(r.nombre));
        await cargarEmpleados();
      }
      const porCodigo = new Map(estado.empleados.map((e) => [String(e.codigo_biometrico), e.id]));
      const filas = pendientes.map((m) => ({
        empresa_id: estado.empresaId, empleado_id: porCodigo.get(m.codigo) || null, codigo_biometrico: m.codigo,
        fecha_hora: m.fecha_hora, tipo: m.tipo, origen: 'archivo', anulada: false,
      }));
      const nuevas = await db.guardarMarcaciones(filas);
      aviso(`${nuevas.toLocaleString('es-CO')} marcaciones nuevas guardadas (${(filas.length - nuevas).toLocaleString('es-CO')} ya existían o eran repetidas)`);
      // dejar la asistencia mostrando el rango del archivo
      const fs = pendientes.map((m) => m.fecha_hora).sort();
      $('#asis-desde').value = fs[0].slice(0, 10); $('#asis-hasta').value = fs[fs.length - 1].slice(0, 10);
      pendientes = []; nuevosEmpleados = []; renombrar = [];
      $('#archivo-bio').value = ''; $('#import-previa').hidden = true; btn.hidden = true;
      invalidarDatos(); verAsistencia();
    } finally { btn.disabled = false; btn.textContent = 'Guardar marcaciones'; }
  }));

  $('#form-manual').addEventListener('submit', (ev) => {
    ev.preventDefault();
    intentar(async () => {
      const e = estado.empleados.find((x) => x.id === $('#man-empleado').value);
      if (!e) return;
      if (!e.codigo_biometrico) { aviso('Ese empleado no tiene código de biométrico en su ficha.'); return; }
      await db.insertar('marcaciones', [{ empresa_id: estado.empresaId, empleado_id: e.id, codigo_biometrico: String(e.codigo_biometrico), fecha_hora: $('#man-fecha').value.replace('T', ' ') + ':00', origen: 'manual', anulada: false, observacion: $('#man-obs').value || null }]);
      aviso('Marcación agregada'); $('#man-obs').value = ''; invalidarDatos(); verAsistencia();
    });
  });

  function rangoAsistenciaPorDefecto() {
    if ($('#asis-desde').value) return;
    const r = rangoPeriodo(); if (!r) return;
    $('#asis-desde').value = r.inicio; $('#asis-hasta').value = r.fin;
  }
  async function verAsistencia() {
    rangoAsistenciaPorDefecto();
    const desde = $('#asis-desde').value, hasta = $('#asis-hasta').value;
    const t = $('#tabla-asis');
    if (!estado.empresaId || !desde || !hasta) { t.innerHTML = ''; return; }
    await intentar(async () => {
      const marc = await db.listar('marcaciones', { eq: { empresa_id: estado.empresaId, anulada: false }, gte: { fecha_hora: desde }, lte: { fecha_hora: C.isoDia(C.sumarDias(C.aFecha(hasta), 1)) + ' 23:59:59' } });
      const filtro = $('#asis-empleado').value;
      const lista = estado.empleados.filter((e) => !filtro || e.id === filtro);
      const filas = [];
      for (const e of lista) {
        const propias = marc.filter((m) => (m.empleado_id ? m.empleado_id === e.id : String(m.codigo_biometrico) === String(e.codigo_biometrico)));
        const { turnos, inconsistencias } = C.emparejarMarcaciones(propias);
        turnos.filter((x) => x.fecha >= desde && x.fecha <= hasta).forEach((x) => filas.push({ e, fecha: x.fecha, texto: `${x.entrada.slice(11, 16)} → ${x.salida.slice(11, 16)}${x.salida.slice(0, 10) !== x.fecha ? ' (+1)' : ''}`, horas: x.minutos / 60, alerta: false }));
        inconsistencias.filter((x) => x.fecha >= desde && x.fecha <= hasta).forEach((x) => filas.push({ e, fecha: x.fecha, texto: `${x.hora.slice(11, 16)} sin pareja`, horas: 0, alerta: true }));
      }
      const sinAsignar = marc.filter((m) => !m.empleado_id && !estado.empleados.some((e) => String(e.codigo_biometrico) === String(m.codigo_biometrico))).length;
      filas.sort((a, b) => a.fecha.localeCompare(b.fecha) || nombreEmpleado(a.e).localeCompare(nombreEmpleado(b.e)));
      t.innerHTML = `<thead><tr><th>Día</th><th>Empleado</th><th>Turno</th><th class="num">Horas</th><th></th></tr></thead><tbody>${
        filas.map((f) => `<tr class="${C.esDominicalOFestivo(f.fecha) ? 'domfest' : ''}"><td class="mono">${fechaLarga(f.fecha)}${C.nombreFestivo(f.fecha) ? ` <span class="chip chip-aviso">${esc(C.nombreFestivo(f.fecha))}</span>` : ''}</td><td>${esc(nombreEmpleado(f.e))}</td><td class="mono">${f.texto}</td><td class="num">${f.horas ? h2(f.horas) : ''}</td><td>${f.alerta ? '<span class="chip chip-aviso">Revisar</span>' : ''}</td></tr>`).join('')
        || '<tr><td colspan="5" class="tenue">No hay marcaciones en estas fechas. Importa el archivo del biométrico arriba.</td></tr>'
      }</tbody>${sinAsignar ? `<tfoot><tr><td colspan="5">${sinAsignar} marcaciones con códigos del reloj que no corresponden a ningún empleado.</td></tr></tfoot>` : ''}`;
    });
  }
  $('#btn-ver-asis').addEventListener('click', verAsistencia);

  // ------------------------------------------------------------------
  // Diálogo genérico de formularios
  // ------------------------------------------------------------------
  let dialogoActual = null;
  function abrirDialogo({ titulo, campos, valores = {}, alGuardar, alEliminar, textoGuardar = 'Guardar' }) {
    dialogoActual = { campos, alGuardar, alEliminar };
    $('#dialogo-titulo').textContent = titulo;
    $('#dialogo-guardar').textContent = textoGuardar;
    $('#dialogo-error').hidden = true;
    $('#dialogo-eliminar').hidden = !alEliminar;
    $('#dialogo-campos').innerHTML = campos.map((c) => {
      if (c.tipo === 'texto') return c.html;
      const id = 'f-' + c.nombre; const v = valores[c.nombre] ?? c.defecto ?? '';
      if (c.tipo === 'check') return `<div class="check ${c.ancho ? 'ancho' : ''}"><input id="${id}" type="checkbox" ${v ? 'checked' : ''}><label for="${id}">${c.etiqueta}</label></div>`;
      if (c.tipo === 'select') return `<div class="${c.ancho ? 'ancho' : ''}"><label for="${id}">${c.etiqueta}</label><select id="${id}">${c.opciones.map(([val, txt]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select></div>`;
      const lista = c.lista && c.lista.length ? `<datalist id="dl-${c.nombre}">${c.lista.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>` : '';
      return `<div class="${c.ancho ? 'ancho' : ''}"><label for="${id}">${c.etiqueta}</label><input id="${id}" type="${c.tipo || 'text'}" value="${esc(v)}" ${c.requerido ? 'required' : ''} ${c.paso ? `step="${c.paso}"` : ''} ${c.min != null ? `min="${c.min}"` : ''} ${c.max != null ? `max="${c.max}"` : ''} ${lista ? `list="dl-${c.nombre}"` : ''} ${c.ayuda ? `placeholder="${esc(c.ayuda)}"` : ''}>${lista}${c.nota ? `<span class="sub">${c.nota}</span>` : ''}</div>`;
    }).join('');
    $('#dialogo').showModal();
  }
  function leerDialogo() {
    const out = {};
    dialogoActual.campos.forEach((c) => {
      if (!c.nombre) return;
      const el = $('#f-' + c.nombre);
      if (c.tipo === 'check') out[c.nombre] = el.checked;
      else if (c.tipo === 'number') out[c.nombre] = el.value === '' ? null : +el.value;
      else out[c.nombre] = el.value.trim() === '' ? null : el.value.trim();
    });
    return out;
  }
  $('#dialogo-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!$('#dialogo-form').reportValidity()) return;
    try { await dialogoActual.alGuardar(leerDialogo()); $('#dialogo').close(); }
    catch (e) { $('#dialogo-error').textContent = e.message; $('#dialogo-error').hidden = false; }
  });
  $('#dialogo-cancelar').addEventListener('click', () => $('#dialogo').close());
  let confirmarEliminar = false;
  $('#dialogo-eliminar').addEventListener('click', async () => {
    const b = $('#dialogo-eliminar');
    if (!confirmarEliminar) { confirmarEliminar = true; b.textContent = '¿Seguro? Toca otra vez'; setTimeout(() => { confirmarEliminar = false; b.textContent = 'Eliminar'; }, 4000); return; }
    confirmarEliminar = false; b.textContent = 'Eliminar';
    try { await dialogoActual.alEliminar(); $('#dialogo').close(); }
    catch (e) { $('#dialogo-error').textContent = e.message; $('#dialogo-error').hidden = false; }
  });

  // ------------------------------------------------------------------
  // Empleados
  // ------------------------------------------------------------------
  const MEDIOS_PAGO = [['transferencia', 'Transferencia bancaria'], ['billetera', 'Nequi / Daviplata'], ['efectivo', 'Efectivo'], ['cheque', 'Cheque']];
  const FORMAS_TXT = { mensual: 'Salario mensual fijo', dia: 'Por día trabajado (jornal)', hora: 'Por hora trabajada' };
  // Campos del empleado con las áreas, cargos y forma de pago de la empresa actual
  function camposEmpleado() {
    const emp = empresaActual() || {};
    return CAMPOS_EMPLEADO.map((c) => {
      if (c.nombre === 'area') return { ...c, opciones: [['', 'Sin área'], ...areasEmpresa().map((a) => [a, a])] };
      if (c.nombre === 'cargo') return { ...c, lista: emp.cargos || [] };
      if (c.nombre === 'forma_pago') return { ...c, opciones: [['', `Como la empresa (${(FORMAS_TXT[emp.forma_pago] || FORMAS_TXT.mensual).toLowerCase()})`], ...c.opciones.slice(1)] };
      if (c.nombre === 'medio_pago') return { ...c, opciones: [['', `Como la empresa (${((MEDIOS_PAGO.find((m) => m[0] === emp.medio_pago) || MEDIOS_PAGO[0])[1]).toLowerCase()})`], ...MEDIOS_PAGO] };
      return c;
    });
  }
  const CAMPOS_EMPLEADO = [
    { nombre: 'nombres', etiqueta: 'Nombres', requerido: true },
    { nombre: 'apellidos', etiqueta: 'Apellidos' },
    { nombre: 'documento', etiqueta: 'Cédula', requerido: true },
    { nombre: 'cargo', etiqueta: 'Cargo' },
    { nombre: 'area', etiqueta: 'Área', tipo: 'select', opciones: [['', 'Sin área'], ...AREAS_BASE.map((a) => [a, a])] },
    { nombre: 'forma_pago', etiqueta: 'Cómo se le paga', tipo: 'select', opciones: [['', 'Como la empresa'], ['mensual', 'Salario mensual fijo'], ['dia', 'Por día trabajado (jornal)'], ['hora', 'Por hora trabajada']] },
    { nombre: 'salario', etiqueta: 'Salario mensual · valor del día · valor de la hora', tipo: 'number', requerido: true, paso: '1', nota: 'Según «Cómo se le paga»' },
    { nombre: 'tipo_salario', etiqueta: 'Tipo de salario', tipo: 'select', opciones: [['ordinario', 'Ordinario'], ['integral', 'Integral']] },
    { nombre: 'tipo_contrato', etiqueta: 'Contrato', tipo: 'select', opciones: [['indefinido', 'Término indefinido'], ['fijo', 'Término fijo'], ['obra_labor', 'Obra o labor'], ['aprendizaje', 'Aprendizaje']] },
    { nombre: 'fecha_ingreso', etiqueta: 'Fecha de ingreso', tipo: 'date', requerido: true },
    { nombre: 'fecha_retiro', etiqueta: 'Fecha de retiro', tipo: 'date' },
    { nombre: 'fecha_fin_contrato', etiqueta: 'Fin del contrato (si es fijo)', tipo: 'date' },
    { nombre: 'fecha_nacimiento', etiqueta: 'Fecha de nacimiento', tipo: 'date' },
    { nombre: 'celular', etiqueta: 'Celular (para enviarle el desprendible)', tipo: 'tel', ayuda: '3001234567' },
    { nombre: 'correo', etiqueta: 'Correo', tipo: 'email' },
    { nombre: 'dias_laborales_semana', etiqueta: 'Días laborales por semana', tipo: 'number', defecto: 6 },
    { nombre: 'codigo_biometrico', etiqueta: 'Código en el biométrico' },
    { nombre: 'arl_riesgo', etiqueta: 'Riesgo ARL', tipo: 'select', opciones: [[1, 'I · 0,522 %'], [2, 'II · 1,044 %'], [3, 'III · 2,436 %'], [4, 'IV · 4,35 %'], [5, 'V · 6,96 %']] },
    { nombre: 'eps', etiqueta: 'EPS' }, { nombre: 'afp', etiqueta: 'Fondo de pensiones' }, { nombre: 'ccf', etiqueta: 'Caja de compensación' },
    { tipo: 'texto', html: '<h4 class="ancho titulo-form">Pago</h4>' },
    { nombre: 'medio_pago', etiqueta: 'Medio de pago', tipo: 'select', opciones: [['', 'Como la empresa'], ...MEDIOS_PAGO] },
    { nombre: 'banco', etiqueta: 'Banco o billetera', lista: ['Bancolombia', 'Davivienda', 'Banco de Bogotá', 'BBVA', 'Banco de Occidente', 'Banco Popular', 'Banco Caja Social', 'AV Villas', 'Banco Agrario', 'Scotiabank Colpatria', 'Itaú', 'Nequi', 'Daviplata', 'Nu', 'Lulo Bank'] },
    { nombre: 'tipo_cuenta', etiqueta: 'Tipo de cuenta', tipo: 'select', opciones: [['', '—'], ['ahorros', 'Ahorros'], ['corriente', 'Corriente'], ['billetera', 'Billetera digital']] },
    { nombre: 'numero_cuenta', etiqueta: 'Número de cuenta o celular' },
    { nombre: 'auxilio_transporte', etiqueta: 'Recibe auxilio de transporte (si gana hasta 2 SMMLV)', tipo: 'check', defecto: true, ancho: true },
    { nombre: 'en_nomina', etiqueta: 'Está en la nómina (se le liquida salario)', tipo: 'check', defecto: true, ancho: true },
    { nombre: 'activo', etiqueta: 'Activo', tipo: 'check', defecto: true },
  ];
  function pintarEmpleados() {
    const t = $('#tabla-empleados');
    if (!estado.empresaId) { t.innerHTML = '<tbody><tr><td class="tenue">Agrega primero una empresa.</td></tr></tbody>'; return; }
    const q = buscable($('#buscar-empleado') ? $('#buscar-empleado').value : '');
    const vista = $('#filtro-empleados') ? $('#filtro-empleados').value : 'nomina';
    const lista = estado.empleados
      .filter((e) => vista === 'todos' || (vista === 'nomina' ? e.en_nomina !== false : e.en_nomina === false))
      .filter((e) => !q || buscable(`${nombreEmpleado(e)} ${e.documento} ${e.codigo_biometrico || ''} ${e.cargo || ''}`).includes(q))
      .sort((a, b) => (nombreProvisional(a) - nombreProvisional(b)) || (a.activo === false) - (b.activo === false)
        || (nombreProvisional(a) ? (+a.codigo_biometrico || 0) - (+b.codigo_biometrico || 0) : nombreEmpleado(a).localeCompare(nombreEmpleado(b))));
    $('#cuenta-empleados').textContent = `${lista.length} de ${estado.empleados.length}`;
    t.innerHTML = `<thead><tr><th>Empleado</th><th>Cédula</th><th class="num">Salario</th><th>Ingreso</th><th>Código reloj</th><th>Estado</th></tr></thead><tbody>${
      lista.map((e) => `<tr class="clic" data-id="${e.id}"><td>${esc(nombreEmpleado(e))}<span class="sub">${esc(e.cargo || '')}</span></td><td class="mono">${esc(e.documento)}</td><td class="num">${$f(e.salario)}${(e.forma_pago || empresaActual()?.forma_pago) === 'dia' ? '<span class="sub">por día</span>' : (e.forma_pago || empresaActual()?.forma_pago) === 'hora' ? '<span class="sub">por hora</span>' : e.tipo_salario === 'integral' ? '<span class="sub">integral</span>' : ''}</td><td class="mono">${esc(e.fecha_ingreso)}</td><td class="mono">${esc(e.codigo_biometrico || '—')}</td><td>${e.activo === false ? '<span class="chip">Retirado</span>' : e.en_nomina === false ? '<span class="chip">Solo asistencia</span>' : nombreProvisional(e) ? '<span class="chip chip-aviso">Sin nombre</span>' : String(e.documento).startsWith('ZK-') ? '<span class="chip chip-aviso">Completar ficha</span>' : '<span class="chip chip-ok">Activo</span>'}</td></tr>`).join('')
      || `<tr><td colspan="6" class="tenue">${q ? 'Nadie coincide con la búsqueda.' : 'Esta empresa no tiene empleados todavía.'}</td></tr>`}</tbody>`;
    t.querySelectorAll('tr.clic').forEach((tr) => tr.addEventListener('click', () => editarEmpleado(estado.empleados.find((e) => e.id === tr.dataset.id))));
  }
  function editarEmpleado(emp) {
    const campoRostro = emp ? [{ tipo: 'texto', html: `<div class="ancho bloque-rostro"><div><b>Rostro para marcar en la tablet</b><span class="sub" id="rostro-estado">Revisando…</span></div><button class="btn btn-mini btn-primario" type="button" id="btn-rostro">Registrar rostro</button></div>` }] : [];
    abrirDialogo({
      titulo: emp ? 'Editar empleado' : 'Nuevo empleado', campos: [...campoRostro, ...camposEmpleado()], valores: emp || {},
      alGuardar: async (d) => {
        if (d.codigo_biometrico) d.codigo_biometrico = String(d.codigo_biometrico).replace(/^0+(?=\d)/, '');
        d.arl_riesgo = +d.arl_riesgo;
        if (emp) await db.actualizar('empleados', emp.id, d);
        else await db.insertar('empleados', [{ ...d, empresa_id: estado.empresaId }]);
        aviso('Empleado guardado'); await cargarEmpleados(); pintarEmpleados(); invalidarDatos();
      },
      alEliminar: emp ? async () => { await db.eliminar('empleados', emp.id); aviso('Empleado eliminado'); await cargarEmpleados(); pintarEmpleados(); invalidarDatos(); } : null,
    });
    if (emp) {
      db.listar('rostros', { eq: { empleado_id: emp.id } }).then((rs) => {
        const el = $('#rostro-estado'); if (!el) return;
        el.textContent = rs.length ? `Registrado (${rs.length} tomas)${emp.autoriza_biometria ? ` · autorizado el ${emp.autoriza_biometria}` : ''}` : 'Sin registrar';
        $('#btn-rostro').textContent = rs.length ? 'Volver a registrar' : 'Registrar rostro';
      }).catch(() => { const el = $('#rostro-estado'); if (el) el.textContent = 'No se pudo consultar'; });
      $('#btn-rostro').addEventListener('click', () => { $('#dialogo').close(); registrarRostro(emp); });
    }
  }

  // ------------------------------------------------------------------
  // Registro del rostro: 3 tomas de frente y 2 con la cabeza girada.
  // Solo se guarda la huella numérica del rostro, no la foto.
  // ------------------------------------------------------------------
  function dialogoRostro() {
    let d = $('#dialogo-rostro');
    if (d) return d;
    d = document.createElement('dialog'); d.id = 'dialogo-rostro'; d.className = 'dialogo dialogo-rostro';
    d.innerHTML = `<div class="rostro-caja">
      <h2 id="ro-titulo">Registrar rostro</h2>
      <div class="ro-visor" id="ro-visor"><video id="ro-video" autoplay muted playsinline></video><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="anillo-fondo" cx="50" cy="50" r="48"/><circle class="anillo" id="ro-anillo" cx="50" cy="50" r="48" stroke-dasharray="301.6" stroke-dashoffset="301.6"/></svg></div>
      <p class="ro-msg" id="ro-msg">Preparando la cámara…</p>
      <ol class="ro-pasos" id="ro-pasos"><li>Frente</li><li>Frente</li><li>Frente</li><li>Un lado</li><li>Otro lado</li></ol>
      <label class="check-linea"><input type="checkbox" id="ro-autoriza"> La persona autorizó por escrito usar su rostro para el control de asistencia (Ley 1581 de 2012).</label>
      <p class="error" id="ro-error" hidden></p>
      <div class="dialogo-acciones"><button class="btn btn-peligro" type="button" id="ro-borrar" hidden>Borrar rostro</button><span class="espacio"></span><button class="btn btn-fantasma" type="button" id="ro-cerrar">Cerrar</button><button class="btn btn-primario" type="button" id="ro-empezar">Empezar</button></div>
    </div>`;
    document.body.appendChild(d);
    return d;
  }
  async function registrarRostro(emp) {
    const R = window.JornalRostro;
    const dlg = dialogoRostro(); const q = (s) => dlg.querySelector(s);
    let activo = true, tomas = [], lados = { a: false, b: false };
    const msg = (t) => { q('#ro-msg').textContent = t; };
    const err = (t) => { q('#ro-error').textContent = t; q('#ro-error').hidden = !t; };
    const prog = () => { q('#ro-anillo').style.strokeDashoffset = String(301.6 * (1 - tomas.length / 5)); q('#ro-pasos').querySelectorAll('li').forEach((li, i) => li.classList.toggle('hecho', i < tomas.length)); };
    q('#ro-titulo').textContent = `Registrar rostro · ${nombreEmpleado(emp)}`;
    q('#ro-autoriza').checked = !!emp.autoriza_biometria; err(''); prog();
    q('#ro-empezar').disabled = false; q('#ro-empezar').hidden = false;
    const previas = await intentar(() => db.listar('rostros', { eq: { empleado_id: emp.id } })) || [];
    q('#ro-borrar').hidden = !previas.length;
    const cerrar = () => { activo = false; R && R.detener(); dlg.close(); };
    q('#ro-cerrar').onclick = cerrar;
    dlg.oncancel = (e) => { e.preventDefault(); cerrar(); };
    q('#ro-borrar').onclick = () => intentar(async () => {
      if (q('#ro-borrar').dataset.seguro !== '1') { q('#ro-borrar').dataset.seguro = '1'; q('#ro-borrar').textContent = '¿Seguro? Toca otra vez'; return; }
      for (const r of previas) await db.eliminar('rostros', r.id);
      await db.actualizar('empleados', emp.id, { autoriza_biometria: null });
      aviso('Rostro borrado'); cerrar(); await cargarEmpleados();
    });
    dlg.showModal();
    if (!R) { err('No se cargó el módulo de reconocimiento. Recarga la página.'); return; }
    try { await R.camara(q('#ro-video')); msg('Cargando el reconocimiento (la primera vez tarda unos segundos)…'); await R.cargar(); }
    catch (e) { err(e && e.name === 'NotAllowedError' ? 'Permite la cámara en el navegador y vuelve a intentar.' : (e.message || 'No se pudo abrir la cámara.')); return; }
    msg('Pide a la persona que mire la cámara y toca Empezar.');
    q('#ro-empezar').onclick = async () => {
      if (!q('#ro-autoriza').checked) { err('Antes de registrar, confirma que la persona autorizó el uso de su rostro.'); return; }
      err(''); q('#ro-empezar').hidden = true; tomas = []; lados = { a: false, b: false }; prog();
      const video = q('#ro-video'); const inicio = Date.now();
      while (activo && tomas.length < 5) {
        if (Date.now() - inicio > 45000) { err('Se acabó el tiempo. Revisa la luz y vuelve a intentar.'); q('#ro-empezar').hidden = false; return; }
        const ev = R.evaluar(await R.analizar(video), video.videoWidth, video.videoHeight);
        if (!ev.listo || !ev.embedding) { msg(ev.mensaje || 'Mira la cámara'); await new Promise((r) => setTimeout(r, 120)); continue; }
        const y = ev.yaw;
        if (tomas.length && R.similitud(ev.embedding, tomas[0].e) < 0.5) { msg('Solo la persona que se está registrando frente a la cámara'); continue; }
        if (tomas.length < 3) {
          if (Math.abs(y) > 0.15) { msg('Mira directo a la cámara'); continue; }
          tomas.push({ e: ev.embedding, pose: 'frente', q: ev.cara.faceScore || ev.cara.score }); prog(); msg('Bien, quieto…');
          await new Promise((r) => setTimeout(r, 350)); continue;
        }
        msg(!lados.a && !lados.b ? 'Ahora gira un poco la cabeza hacia un lado' : 'Ahora un poco hacia el otro lado');
        if (y > 0.18 && y < 0.6 && !lados.a) { lados.a = true; tomas.push({ e: ev.embedding, pose: 'lado_a', q: ev.cara.faceScore || ev.cara.score }); prog(); }
        else if (y < -0.18 && y > -0.6 && !lados.b) { lados.b = true; tomas.push({ e: ev.embedding, pose: 'lado_b', q: ev.cara.faceScore || ev.cara.score }); prog(); }
        await new Promise((r) => setTimeout(r, 120));
      }
      if (!activo) return;
      msg('Revisando que no esté registrado con otro nombre…');
      const otros = (await intentar(() => db.listar('rostros', { eq: { empresa_id: emp.empresa_id } })) || []).filter((r) => r.empleado_id !== emp.id);
      let parecido = null, max = 0;
      for (const o of otros) for (const t of tomas.filter((x) => x.pose === 'frente')) { const sm = R.similitud(t.e, o.embedding); if (sm > max) { max = sm; parecido = o; } }
      if (parecido && max >= 0.6) {
        const otro = estado.empleados.find((e) => e.id === parecido.empleado_id);
        err(`Este rostro se parece mucho al de ${otro ? nombreEmpleado(otro) : 'otra persona registrada'}. Si es la misma persona, borra uno de los dos registros.`);
        q('#ro-empezar').hidden = false; return;
      }
      await intentar(async () => {
        for (const r of previas) await db.eliminar('rostros', r.id);
        await db.insertar('rostros', tomas.map((t) => ({ empresa_id: emp.empresa_id, empleado_id: emp.id, embedding: R.compacto(t.e), pose: t.pose, calidad: Math.round((t.q || 0) * 100) / 100 })));
        await db.actualizar('empleados', emp.id, { autoriza_biometria: hoyLocal() });
        await cargarEmpleados();
        aviso(`Rostro de ${nombreEmpleado(emp)} registrado`);
        msg('Listo. Ya puede marcar en la tablet.');
        setTimeout(cerrar, 1200);
      });
    };
  }
  $('#buscar-empleado').addEventListener('input', () => pintarEmpleados());
  $('#filtro-empleados').addEventListener('change', () => pintarEmpleados());
  $('#btn-nuevo-empleado').addEventListener('click', () => { if (!estado.empresaId) { aviso('Agrega primero una empresa.'); return; } editarEmpleado(null); });

  // ------------------------------------------------------------------
  // Horarios: lo que se programa a cada persona y la comparación con lo que marcó en el reloj
  // ------------------------------------------------------------------
  const areasEmpresa = () => { const propias = empresaActual()?.areas; return [...new Set([...(propias && propias.length ? propias : AREAS_BASE), ...estado.empleados.map((e) => e.area).filter(Boolean)])]; };
  const areaDe = (e, h) => (h && h.area) || e.area || 'Sin área';
  // minutos de gracia para llegada tarde o salida antes (parámetro de la empresa)
  const tolerancia = () => { const t = empresaActual()?.tolerancia_min; return t === null || t === undefined ? 10 : +t; };
  const ESTADOS_HOR = [['trabaja', 'Trabaja'], ['descanso', 'Descanso (OFF)'], ['vacaciones', 'Vacaciones'], ['incapacidad', 'Incapacidad'], ['permiso', 'Permiso']];
  let horModo = 'planilla';
  const lunesDe = (iso) => { const f = C.aFecha(iso); return C.isoDia(C.sumarDias(f, -((f.getUTCDay() + 6) % 7))); };
  const hDec = (t) => (t ? +t.slice(0, 2) + +t.slice(3, 5) / 60 : null);
  const durBloque = (a, b) => { if (!a || !b) return 0; let x = hDec(b) - hDec(a); if (x < 0) x += 24; return x; };
  const horasProg = (h) => (h && h.estado === 'trabaja' ? durBloque(h.am_entrada, h.am_salida) + durBloque(h.pm_entrada, h.pm_salida) : 0);
  const hm = (t) => (t ? t.slice(0, 5) : '');
  const minDe = (txt) => +txt.slice(11, 13) * 60 + +txt.slice(14, 16);
  const DIA_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const etiquetaDia = (iso) => `${DIA_CORTO[C.aFecha(iso).getUTCDay()]} ${+iso.slice(8)}`;

  async function pintarHorarios() {
    if (!$('#hor-semana').value) $('#hor-semana').value = lunesDe(hoyLocal());
    const ini = lunesDe($('#hor-semana').value); $('#hor-semana').value = ini;
    const dias = [...Array(7)].map((_, i) => C.isoDia(C.sumarDias(C.aFecha(ini), i)));
    $('#hor-rango').textContent = `${fechaLarga(dias[0])} → ${fechaLarga(dias[6])}`;
    $$('#hor-modos button').forEach((b) => b.classList.toggle('activa', b.dataset.modo === horModo));
    if (esLider() && !['planilla', 'programar'].includes(horModo)) horModo = 'planilla';
    $$('#hor-modos button').forEach((b) => b.classList.toggle('activa', b.dataset.modo === horModo));
    $('#hor-copiar').hidden = !['programar', 'planilla'].includes(horModo) || !editaAlgunHorario();
    $('#hor-importar').hidden = !editaAlgunHorario();
    $('#hor-enviar').hidden = !['programar', 'planilla'].includes(horModo);
    const cont = $('#horarios');
    if (!estado.empresaId) { cont.innerHTML = '<div class="vacio"><h2>Elige una empresa</h2></div>'; return; }
    const hs = await intentar(() => db.listar('horarios', { eq: { empresa_id: estado.empresaId }, gte: { fecha: dias[0] }, lte: { fecha: dias[6] } }));
    if (!hs) return;
    const mapa = new Map(hs.map((h) => [h.empleado_id + '|' + h.fecha, h]));
    const areas = areasPermitidas() || areasEmpresa();
    const selArea = $('#hor-area'); const areaSel = selArea.value;
    selArea.innerHTML = `<option value="">${areasPermitidas() ? 'Mis áreas' : 'Todas las áreas'}</option>${areas.map((a) => `<option ${a === areaSel ? 'selected' : ''}>${esc(a)}</option>`).join('')}${areasPermitidas() ? '' : `<option value="Sin área" ${areaSel === 'Sin área' ? 'selected' : ''}>Sin área</option>`}`;
    const ordenArea = (a) => { const i = areas.indexOf(a); return i < 0 ? 99 : i; };
    const emps = estado.empleados.filter((e) => e.activo !== false && (!areaSel || (e.area || 'Sin área') === areaSel) && (!areasPermitidas() || areasPermitidas().includes(e.area || 'Sin área')))
      .sort((a, b) => ordenArea(a.area || 'Sin área') - ordenArea(b.area || 'Sin área') || (nombreProvisional(a) - nombreProvisional(b)) || nombreEmpleado(a).localeCompare(nombreEmpleado(b)));
    const filasConGrupo = (lista, fila, cols) => { let g = null; return lista.map((x) => { const e = x.e || x; const a = e.area || 'Sin área'; const head = a !== g ? `<tr class="fila-grupo"><td colspan="${cols}">${esc(a)}</td></tr>` : ''; g = a; return head + fila(x); }).join(''); };
    const cabeza = `<thead><tr><th>Empleado</th>${dias.map((d) => `<th class="${C.esDominicalOFestivo(d) ? 'col-fest' : ''}">${etiquetaDia(d)}${C.nombreFestivo(d) ? ' · festivo' : ''}</th>`).join('')}<th class="num">Semana</th></tr></thead>`;

    if (horModo === 'planilla') { pintarPlanilla(cont, emps, dias, mapa, hs, areas); return; }

    if (horModo === 'programar') {
      const totalSemana = (e) => dias.reduce((s, d) => s + horasProg(mapa.get(e.id + '|' + d)), 0);
      const programados = emps.filter((e) => dias.some((d) => mapa.has(e.id + '|' + d))).length;
      cont.innerHTML = `<p class="nota">Toca una casilla para programar el turno de esa persona ese día. ${programados} de ${emps.length} personas tienen horario esta semana.</p>
        <div class="tabla-envoltura"><table class="tabla tabla-horarios">${cabeza}<tbody>${filasConGrupo(emps, (e) => `<tr><td>${esc(nombreEmpleado(e))}<span class="sub">Código ${esc(e.codigo_biometrico || '—')}</span><button class="btn btn-mini btn-wa" type="button" data-compartir="${e.id}" title="Enviar su horario por WhatsApp">Enviar horario</button><select class="sel-area" data-area-emp="${e.id}" aria-label="Área de ${esc(nombreEmpleado(e))}"><option value="">Sin área</option>${areas.map((a) => `<option ${a === e.area ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></td>${dias.map((d) => {
          const h = mapa.get(e.id + '|' + d);
          let txt;
          if (!h) txt = '<span class="tenue">—</span>';
          else if (h.estado !== 'trabaja') txt = `<span class="chip">${esc((ESTADOS_HOR.find((x) => x[0] === h.estado) || [])[1] || h.estado)}</span>`;
          else txt = [h.am_entrada && `${hm(h.am_entrada)}–${hm(h.am_salida)}`, h.pm_entrada && `${hm(h.pm_entrada)}–${hm(h.pm_salida)}`].filter(Boolean).join('<br>') + `<span class="sub">${h2(horasProg(h))} h${h.funcion ? ' · ' + esc(h.funcion) : ''}${h.area && h.area !== e.area ? ' · ' + esc(h.area) : ''}</span>`;
          return `<td class="celda-hor" data-emp="${e.id}" data-fecha="${d}" tabindex="0" role="button" aria-label="Programar ${esc(nombreEmpleado(e))} el ${etiquetaDia(d)}">${txt}</td>`;
        }).join('')}<td class="num"><b>${h2(totalSemana(e))} h</b></td></tr>`, 9) || '<tr><td colspan="9" class="tenue">No hay empleados en esta área.</td></tr>'}</tbody></table></div>`;
      cont.querySelectorAll('[data-area-emp]').forEach((sel) => sel.addEventListener('change', () => intentar(async () => {
        const e = estado.empleados.find((x) => x.id === sel.dataset.areaEmp);
        await db.actualizar('empleados', e.id, { area: sel.value || null }); e.area = sel.value || null;
        aviso(`${nombreEmpleado(e)} quedó en ${sel.value || 'Sin área'}`);
      })));
      cont.querySelectorAll('[data-compartir]').forEach((b) => b.addEventListener('click', () => compartirHorario(estado.empleados.find((x) => x.id === b.dataset.compartir), dias, mapa)));
      cont.querySelectorAll('.celda-hor').forEach((td) => {
        const abrir = () => editarHorario(estado.empleados.find((x) => x.id === td.dataset.emp), td.dataset.fecha, mapa.get(td.dataset.emp + '|' + td.dataset.fecha), dias, mapa);
        td.addEventListener('click', abrir);
        td.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrir(); } });
      });
      return;
    }

    // Programado vs. laborado (por persona o por área)
    const marc = await intentar(() => db.listar('marcaciones', { eq: { empresa_id: estado.empresaId, anulada: false }, gte: { fecha_hora: dias[0] }, lte: { fecha_hora: C.isoDia(C.sumarDias(C.aFecha(dias[6]), 1)) + ' 23:59:59' } }));
    if (!marc) return;
    const hoy = hoyLocal();
    const tot = { prog: 0, lab: 0, tarde: 0, minTarde: 0, faltas: 0, sinProg: 0, antes: 0 };
    const porArea = new Map();
    const filas = emps.map((e) => {
      const propias = marc.filter((m) => (m.empleado_id ? m.empleado_id === e.id : String(m.codigo_biometrico) === String(e.codigo_biometrico)));
      const { turnos } = C.emparejarMarcaciones(propias);
      let sp = 0, sl = 0, spPas = 0, slPas = 0;
      const celdas = dias.map((d) => {
        const h = mapa.get(e.id + '|' + d);
        const ts = turnos.filter((t) => t.fecha === d);
        const prog = horasProg(h), lab = ts.reduce((s, t) => s + t.minutos / 60, 0);
        const marcas = propias.filter((m) => m.fecha_hora.slice(0, 10) === d).length;
        sp += prog; sl += lab;
        if (d < hoy) { spPas += prog; slPas += lab; }
        if (d <= hoy || prog) {
          const k = areaDe(e, h) + '|' + d; const ag = porArea.get(k) || { prog: 0, lab: 0, pProg: 0, pLab: 0, faltas: 0, tarde: 0 };
          ag.prog += prog; ag.lab += d <= hoy ? lab : 0; if (prog) ag.pProg++; if (lab > 0 && d <= hoy) ag.pLab++;
          if (prog > 0 && !ts.length && !marcas && d < hoy) ag.faltas++;
          porArea.set(k, ag);
        }
        if (d > hoy) return { txt: prog ? `<span class="tenue">${h2(prog)} h prog.</span>` : '', cls: '' };
        const chips = [];
        if (prog > 0 && !ts.length && !marcas) { chips.push('<span class="chip chip-critico">Faltó</span>'); if (d < hoy) tot.faltas++; }
        else if (prog > 0) {
          const progIni = h.am_entrada || h.pm_entrada, progFin = h.pm_salida || h.am_salida;
          const primera = ts.length ? ts[0].entrada : (propias.find((m) => m.fecha_hora.slice(0, 10) === d) || {}).fecha_hora;
          if (primera && progIni) { const t = minDe(primera) - (hDec(progIni) * 60); if (t > tolerancia()) { chips.push(`<span class="chip chip-aviso">Tarde ${Math.round(t)} min</span>`); tot.tarde++; tot.minTarde += t; const ag = porArea.get(areaDe(e, h) + '|' + d); if (ag) ag.tarde++; } }
          const ultima = ts.length ? ts[ts.length - 1].salida : null;
          if (ultima && progFin && ultima.slice(0, 10) === d) { const a = hDec(progFin) * 60 - minDe(ultima); if (a > tolerancia() && hDec(progFin) > hDec(progIni)) { chips.push(`<span class="chip chip-aviso">Salió ${Math.round(a)} min antes</span>`); tot.antes++; } }
          if (!ts.length && marcas) chips.push('<span class="chip chip-aviso">Marcación incompleta</span>');
        } else if (lab > 0 || marcas) { chips.push(`<span class="chip">${h && h.estado !== 'trabaja' ? 'Trabajó en ' + esc(h.estado) : 'Sin programar'}</span>`); tot.sinProg++; }
        const dif = lab - prog;
        return {
          txt: `<span class="mono">${h2(prog)} / ${h2(lab)}</span>${prog || lab ? `<span class="sub ${dif < -0.25 ? 'neg' : dif > 0.25 ? 'pos' : ''}">${dif > 0 ? '+' : ''}${h2(dif)} h</span>` : ''}${chips.join(' ')}`,
          cls: chips.some((c) => c.includes('critico')) ? 'celda-mal' : '',
        };
      });
      tot.prog += sp; tot.lab += sl;
      return { e, celdas, sp, sl, saldo: slPas - spPas };
    }).filter((f) => f.sp > 0 || f.sl > 0);
    const resumenHtml = `
      <div class="resumen">
        <div class="cifra"><span class="eyebrow">Horas programadas</span><b>${h2(tot.prog)} h</b><small>semana completa</small></div>
        <div class="cifra"><span class="eyebrow">Horas laboradas</span><b>${h2(tot.lab)} h</b><small>${tot.prog ? Math.round((tot.lab / tot.prog) * 100) + ' % de lo programado' : 'sin programación'}</small></div>
        <div class="cifra"><span class="eyebrow">Llegadas tarde</span><b>${tot.tarde}</b><small>${tot.tarde ? `${Math.round(tot.minTarde / tot.tarde)} min en promedio · tolerancia ${tolerancia()} min` : `tolerancia ${tolerancia()} min`}</small></div>
        <div class="cifra"><span class="eyebrow">Faltas y novedades</span><b>${tot.faltas}</b><small>${tot.sinProg} días trabajados sin programar · ${tot.antes} salidas antes</small></div>
      </div>`;
    if (horModo === 'areas') {
      const listaAreas = [...new Set([...porArea.keys()].map((k) => k.split('|')[0]))].sort((a, b) => ordenArea(a) - ordenArea(b));
      const celda = (ag, d) => {
        if (!ag) return '<td class="tenue">—</td>';
        if (d > hoy) return `<td><span class="tenue">${h2(ag.prog)} h prog.</span><span class="sub">${ag.pProg} personas</span></td>`;
        const dif = ag.lab - ag.prog; const pct = ag.prog ? Math.round((ag.lab / ag.prog) * 100) : null;
        return `<td class="${pct !== null && pct < 85 ? 'celda-mal' : ''}"><span class="mono">${h2(ag.prog)} / ${h2(ag.lab)}</span><span class="sub ${dif < -0.25 ? 'neg' : dif > 0.25 ? 'pos' : ''}">${dif > 0 ? '+' : ''}${h2(dif)} h${pct !== null ? ` · ${pct} %` : ''}</span><span class="sub">${ag.pProg ? `${ag.pLab} de ${ag.pProg} ${ag.pProg === 1 ? 'persona' : 'personas'}` : `${ag.pLab} ${ag.pLab === 1 ? 'persona marcó' : 'personas marcaron'} sin programar`}</span>${d === hoy ? '<span class="sub">día en curso</span>' : ''}${ag.faltas ? `<span class="chip chip-critico">${ag.faltas} ${ag.faltas === 1 ? 'falta' : 'faltas'}</span>` : ''}${ag.tarde ? `<span class="chip chip-aviso">${ag.tarde} tarde</span>` : ''}</td>`;
      };
      const sumaDia = (d) => listaAreas.reduce((t, a) => { const ag = porArea.get(a + '|' + d); if (ag) { t.prog += ag.prog; t.lab += ag.lab; t.pProg += ag.pProg; t.pLab += ag.pLab; t.faltas += ag.faltas; t.tarde += ag.tarde; } return t; }, { prog: 0, lab: 0, pProg: 0, pLab: 0, faltas: 0, tarde: 0 });
      const semanaArea = (a) => dias.reduce((t, d) => { const ag = porArea.get(a + '|' + d); if (ag) { t.prog += ag.prog; t.lab += ag.lab; } return t; }, { prog: 0, lab: 0 });
      cont.innerHTML = resumenHtml + `
      <p class="nota">Por área y por día: horas programadas / laboradas, diferencia, % cumplido y cuántas personas programadas marcaron. En rojo, las áreas que cumplieron menos del 85 %.</p>
      <div class="tabla-envoltura"><table class="tabla tabla-horarios">${cabeza.replace('<th>Empleado</th>', '<th>Área</th>')}<tbody>${listaAreas.map((a) => { const sa = semanaArea(a); return `<tr><td><b>${esc(a)}</b></td>${dias.map((d) => celda(porArea.get(a + '|' + d), d)).join('')}<td class="num"><b>${h2(sa.prog)} / ${h2(sa.lab)}</b>${sa.prog ? `<span class="sub">${Math.round((sa.lab / sa.prog) * 100)} %</span>` : ''}</td></tr>`; }).join('')
        || '<tr><td colspan="9" class="tenue">No hay horarios ni marcaciones esta semana. Asigna el área a cada persona en Programación.</td></tr>'}</tbody>
        ${listaAreas.length ? `<tfoot><tr><td>Total</td>${dias.map((d) => celda(sumaDia(d), d)).join('')}<td class="num">${h2(tot.prog)} / ${h2(tot.lab)}</td></tr></tfoot>` : ''}</table></div>`;
      return;
    }
    cont.innerHTML = resumenHtml + `
      <p class="nota">En cada día: horas programadas / horas laboradas según el reloj, y la diferencia. Al final, el saldo de la semana hasta ayer (tiempo por tiempo): <b>le debemos</b> si trabajó más de lo programado, <b>nos debe</b> si trabajó menos.</p>
      <div class="tabla-envoltura"><table class="tabla tabla-horarios">${cabeza}<tbody>${filasConGrupo(filas, (f) => `<tr><td>${esc(nombreEmpleado(f.e))}<span class="sub">Código ${esc(f.e.codigo_biometrico || '—')}</span></td>${f.celdas.map((c) => `<td class="${c.cls}">${c.txt}</td>`).join('')}<td class="num"><b>${h2(f.sp)} / ${h2(f.sl)}</b>${f.sp ? `<span class="sub"><span class="chip ${bancoClase(f.saldo)}">${bancoTxt(f.saldo)}</span></span>` : ''}</td></tr>`, 9)
        || '<tr><td colspan="9" class="tenue">No hay horarios ni marcaciones esta semana. Programa los turnos en la pestaña Programación.</td></tr>'}</tbody></table></div>`;
  }

  function editarHorario(e, fecha, h, dias, mapa) {
    if (!puedeEditarHorario(e && e.area)) { aviso('Tu usuario no tiene permiso para editar horarios de esta área.'); return; }
    const v = h ? { ...h, am_entrada: hm(h.am_entrada), am_salida: hm(h.am_salida), pm_entrada: hm(h.pm_entrada), pm_salida: hm(h.pm_salida) } : { estado: 'trabaja' };
    abrirDialogo({
      titulo: `${nombreEmpleado(e)} · ${fechaLarga(fecha)}`,
      campos: [
        { nombre: 'estado', etiqueta: 'Ese día', tipo: 'select', opciones: ESTADOS_HOR, ancho: true },
        { nombre: 'am_entrada', etiqueta: 'Primer turno: entra', tipo: 'time' }, { nombre: 'am_salida', etiqueta: 'Primer turno: sale', tipo: 'time' },
        { nombre: 'pm_entrada', etiqueta: 'Segundo turno: entra', tipo: 'time' }, { nombre: 'pm_salida', etiqueta: 'Segundo turno: sale', tipo: 'time' },
        { nombre: 'funcion', etiqueta: 'Función o puesto (ej. Caja, Manga, Host)' },
        { nombre: 'area', etiqueta: 'Área ese día', tipo: 'select', opciones: [['', `La de la persona (${e.area || 'sin área'})`], ...areasEmpresa().map((a) => [a, a])] },
        { nombre: 'repetir', etiqueta: 'Poner este mismo horario en los días de esta semana que aún no tienen', tipo: 'check', ancho: true },
      ],
      valores: v,
      alGuardar: async (d) => {
        const fila = { estado: d.estado || 'trabaja', am_entrada: d.am_entrada, am_salida: d.am_salida, pm_entrada: d.pm_entrada, pm_salida: d.pm_salida, funcion: d.funcion, area: d.area || null };
        if (fila.estado === 'trabaja') {
          if (!(fila.am_entrada && fila.am_salida) && !(fila.pm_entrada && fila.pm_salida)) throw new Error('Pon al menos un turno con hora de entrada y de salida, o elige Descanso.');
          if ((fila.am_entrada && !fila.am_salida) || (!fila.am_entrada && fila.am_salida) || (fila.pm_entrada && !fila.pm_salida) || (!fila.pm_entrada && fila.pm_salida)) throw new Error('Cada turno necesita hora de entrada y de salida.');
        } else Object.assign(fila, { am_entrada: null, am_salida: null, pm_entrada: null, pm_salida: null });
        if (h) await db.actualizar('horarios', h.id, fila);
        else await db.insertar('horarios', [{ ...fila, empresa_id: estado.empresaId, empleado_id: e.id, fecha }]);
        if (d.repetir) {
          const libres = dias.filter((x) => x !== fecha && !mapa.has(e.id + '|' + x));
          if (libres.length) await db.insertar('horarios', libres.map((x) => ({ ...fila, empresa_id: estado.empresaId, empleado_id: e.id, fecha: x })));
        }
        aviso('Horario guardado'); pintarHorarios();
      },
      alEliminar: h ? async () => { await db.eliminar('horarios', h.id); aviso('Horario quitado'); pintarHorarios(); } : null,
    });
  }

  const moverSemana = (n) => { $('#hor-semana').value = C.isoDia(C.sumarDias(C.aFecha(lunesDe($('#hor-semana').value || hoyLocal())), 7 * n)); pintarHorarios(); };
  $('#hor-ant').addEventListener('click', () => moverSemana(-1));
  $('#hor-sig').addEventListener('click', () => moverSemana(1));
  $('#hor-semana').addEventListener('change', () => pintarHorarios());
  $('#hor-area').addEventListener('change', () => pintarHorarios());

  // ------------------------------------------------------------------
  // Planilla: la semana como en el Excel de los líderes.
  // Cada persona tiene 3 filas (AM, PM, función); cada día tiene Entra y Sale.
  // Se escribe directo: 9, 14.5, 15:30, 24 (medianoche); OFF, VAC, INC o LIC en la primera casilla del día.
  // Cada casilla se guarda sola al salir de ella.
  // ------------------------------------------------------------------
  const COD_ESTADO = { descanso: 'OFF', vacaciones: 'VAC', incapacidad: 'INC', permiso: 'LIC' };
  const ESTADO_COD = { OFF: 'descanso', DESC: 'descanso', DESCANSO: 'descanso', D: 'descanso', VAC: 'vacaciones', INC: 'incapacidad', LIC: 'permiso', PER: 'permiso' };
  // Texto de la casilla → 'HH:MM' (o null). Acepta 9 · 9.5 · 9,5 · 9:30 · 9am · 3:30pm · 24
  function leerHora(txt) {
    let t = String(txt || '').trim().toLowerCase().replace(/\s+/g, '').replace(',', '.');
    if (!t) return { ok: true, v: null };
    const ap = t.match(/^(\d{1,2})(?::(\d{2}))?(a|p)\.?m?\.?$/);
    if (ap) { let h = +ap[1] % 12; if (ap[3] === 'p') h += 12; const m = +(ap[2] || 0); if (m > 59) return { ok: false }; return { ok: true, v: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` }; }
    const hhmm = t.match(/^(\d{1,2}):(\d{2})$/);
    if (hhmm) { const h = +hhmm[1], m = +hhmm[2]; if (h > 24 || m > 59 || (h === 24 && m)) return { ok: false }; return { ok: true, v: `${String(h).padStart(2, '0')}:${hhmm[2]}` }; }
    if (/^\d{1,2}(\.\d+)?$/.test(t)) { const v = +t; if (v < 0 || v > 24) return { ok: false }; const min = Math.round(v * 60); return { ok: true, v: `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}` }; }
    return { ok: false };
  }
  const verHora = (t) => { if (!t) return ''; const h = +t.slice(0, 2), m = t.slice(3, 5); return m === '00' ? String(h) : `${h}:${m}`; };

  function pintarPlanilla(cont, emps, dias, mapa, hs, areas) {
    const jornada = +((empresaActual() || {}).jornada_semanal) || +(C.parametroVigente(estado.parametros, dias[0]).jornada_semanal) || 42;
    const funciones = [...new Set(hs.map((h) => h.funcion).filter(Boolean))].sort();
    const totalDe = (e) => dias.reduce((s, d) => s + horasProg(mapa.get(e.id + '|' + d)), 0);
    const difHtml = (t) => { const d = t - jornada; return t ? `<span class="pl-dif ${d > 0.01 ? 'pos' : d < -0.01 ? 'neg' : ''}">${d > 0 ? '+' : ''}${h2(d)}</span>` : ''; };
    const celda = (e, d, campo, h) => {
      let v = '';
      if (h) v = h.estado !== 'trabaja' ? (campo === 'am_entrada' ? COD_ESTADO[h.estado] || '' : '') : campo === 'funcion' ? (h.funcion || '') : verHora(h[campo]);
      const ancho = campo === 'funcion' ? 'pl-func' : 'pl-hora';
      return `<input class="pl-in ${ancho}" data-emp="${e.id}" data-fecha="${d}" data-campo="${campo}" value="${esc(v)}" ${puedeEditarHorario(e.area) ? '' : 'readonly tabindex="-1"'} ${campo === 'funcion' ? 'list="pl-funciones"' : 'inputmode="decimal"'} autocomplete="off" aria-label="${esc(nombreEmpleado(e))} ${etiquetaDia(d)} ${campo.replace('_', ' ')}">`;
    };
    const cabeza = `<thead><tr><th class="pl-persona" rowspan="2">Persona</th><th rowspan="2"></th>${dias.map((d) => `<th colspan="2" class="pl-dia ${C.esDominicalOFestivo(d) ? 'col-fest' : ''}">${etiquetaDia(d)}${C.nombreFestivo(d) ? '<span class="sub">festivo</span>' : ''}</th>`).join('')}<th rowspan="2" class="num">Total</th><th rowspan="2" class="num">vs ${h2(jornada)} h</th></tr>
      <tr>${dias.map(() => '<th class="pl-sub">Entra</th><th class="pl-sub">Sale</th>').join('')}</tr></thead>`;
    let grupo = null;
    const cuerpo = emps.map((e) => {
      const a = e.area || 'Sin área';
      const head = a !== grupo ? `<tr class="fila-grupo"><td colspan="${4 + dias.length * 2}">${esc(a)}</td></tr>` : ''; grupo = a;
      const t = totalDe(e);
      const fila = (turno, campos, primera) => `<tr class="pl-fila ${primera ? 'pl-primera' : ''} ${turno === 'FUNC' ? 'pl-ultima' : ''}" data-emp-fila="${e.id}">
        ${primera ? `<td class="pl-persona" rowspan="3"><b>${esc(nombreEmpleado(e))}</b>${e.cargo ? `<span class="sub">${esc(e.cargo)}</span>` : ''}<button class="btn btn-mini btn-wa" type="button" data-compartir="${e.id}">Enviar horario</button></td>` : ''}
        <td class="pl-turno">${turno}</td>
        ${dias.map((d) => { const h = mapa.get(e.id + '|' + d); return turno === 'FUNC' ? `<td colspan="2" class="${h && h.estado !== 'trabaja' ? 'pl-off' : ''}">${celda(e, d, 'funcion', h)}</td>` : `<td class="${h && h.estado !== 'trabaja' ? 'pl-off' : ''}">${celda(e, d, campos[0], h)}</td><td class="${h && h.estado !== 'trabaja' ? 'pl-off' : ''}">${celda(e, d, campos[1], h)}</td>`; }).join('')}
        ${primera ? `<td class="num pl-total" rowspan="3" data-total="${e.id}"><b>${h2(t)}</b></td><td class="num" rowspan="3" data-dif="${e.id}">${difHtml(t)}</td>` : ''}</tr>`;
      return head + fila('AM', ['am_entrada', 'am_salida'], true) + fila('PM', ['pm_entrada', 'pm_salida']) + fila('FUNC', []);
    }).join('');
    const soloVer = emps.length ? !emps.some((e) => puedeEditarHorario(e.area)) : !editaAlgunHorario();
    cont.innerHTML = soloVer ? `<p class="nota"><span class="chip chip-aviso">Solo lectura</span> Tu usuario no tiene permiso para editar horarios. Pídele al administrador de Jornal que te active «Edita horarios».</p>
      <div class="tabla-envoltura pl-envoltura"><table class="tabla tabla-planilla">${cabeza}<tbody>${cuerpo}</tbody></table></div>` : `<p class="nota">Escribe como en el Excel: <b>9</b>, <b>14.5</b> (2:30 pm), <b>15:30</b> o <b>24</b> (medianoche). En la primera casilla del día escribe <b>OFF</b> (descanso), <b>VAC</b>, <b>INC</b> o <b>LIC</b>. Se guarda solo al pasar a otra casilla. <b>Enter</b> baja a la fila siguiente.</p>
      <datalist id="pl-funciones">${funciones.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
      <div class="tabla-envoltura pl-envoltura"><table class="tabla tabla-planilla">${cabeza}<tbody>${cuerpo || `<tr><td colspan="${4 + dias.length * 2}" class="tenue">No hay empleados en esta área.</td></tr>`}</tbody></table></div>`;

    cont.querySelectorAll('[data-compartir]').forEach((b) => b.addEventListener('click', () => compartirHorario(estado.empleados.find((x) => x.id === b.dataset.compartir), dias, mapa)));
    const entradas = [...cont.querySelectorAll('.pl-in')];
    const de = (emp, fecha, campo) => cont.querySelector(`.pl-in[data-emp="${emp}"][data-fecha="${fecha}"][data-campo="${campo}"]`);
    // Navegación tipo hoja de cálculo
    cont.addEventListener('keydown', (ev) => {
      const el = ev.target; if (!el.classList || !el.classList.contains('pl-in')) return;
      if (ev.key === 'Enter' || ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        const col = [...el.closest('tr').querySelectorAll('.pl-in')].indexOf(el);
        let tr = el.closest('tr');
        do { tr = ev.key === 'ArrowUp' ? tr.previousElementSibling : tr.nextElementSibling; } while (tr && !tr.querySelector('.pl-in'));
        if (!tr) return;
        const ins = [...tr.querySelectorAll('.pl-in')];
        const destino = ins.length === dias.length && !el.dataset.campo.startsWith('fun') ? ins[Math.floor(col / 2)] : ins.length === dias.length * 2 && el.dataset.campo === 'funcion' ? ins[col * 2] : ins[Math.min(col, ins.length - 1)];
        if (destino) { destino.focus(); destino.select(); }
      }
    });
    cont.addEventListener('focusin', (ev) => { if (ev.target.classList && ev.target.classList.contains('pl-in')) ev.target.select(); });
    const pendientes = new Map();
    cont.addEventListener('change', (ev) => {
      const el = ev.target; if (!el.classList || !el.classList.contains('pl-in') || el.readOnly) return;
      const k = el.dataset.emp + '|' + el.dataset.fecha;
      clearTimeout(pendientes.get(k)); pendientes.set(k, setTimeout(() => guardarDia(el.dataset.emp, el.dataset.fecha, el.dataset.campo), 150));
    });
    const marcarDia = (emp, fecha, cls) => ['am_entrada', 'am_salida', 'pm_entrada', 'pm_salida', 'funcion'].forEach((c) => { const x = de(emp, fecha, c); if (x) { x.classList.remove('pl-guardando', 'pl-ok', 'pl-mal'); if (cls) x.classList.add(cls); } });
    async function guardarDia(emp, fecha, campo) {
      const val = (c) => (de(emp, fecha, c) || {}).value || '';
      const e = estado.empleados.find((x) => x.id === emp);
      const previo = mapa.get(emp + '|' + fecha);
      let cod = val('am_entrada').trim().toUpperCase();
      // Si el día estaba en OFF/VAC/… y escribe una hora en otra casilla, pasa a ser día de trabajo
      if (ESTADO_COD[cod] && campo && /_(entrada|salida)$/.test(campo) && campo !== 'am_entrada' && val(campo).trim()) { de(emp, fecha, 'am_entrada').value = ''; cod = ''; }
      let fila;
      if (ESTADO_COD[cod]) {
        fila = { estado: ESTADO_COD[cod], am_entrada: null, am_salida: null, pm_entrada: null, pm_salida: null, funcion: val('funcion').trim() || null };
      } else {
        const r = {}; let error = null;
        for (const c of ['am_entrada', 'am_salida', 'pm_entrada', 'pm_salida']) {
          const x = leerHora(val(c)); if (!x.ok) { error = c; break; } r[c] = x.v;
        }
        if (error) { const x = de(emp, fecha, error); x.classList.add('pl-mal'); aviso(`«${x.value}» no es una hora. Escribe por ejemplo 9, 14.5 o 15:30 (u OFF, VAC, INC, LIC).`); return; }
        // Turno incompleto: espera a que escriba la otra casilla
        if ((!!r.am_entrada) !== (!!r.am_salida) || (!!r.pm_entrada) !== (!!r.pm_salida)) { marcarDia(emp, fecha, null); return; }
        if (!r.am_entrada && r.pm_entrada) { r.am_entrada = r.pm_entrada; r.am_salida = r.pm_salida; r.pm_entrada = r.pm_salida = null; }
        const largo = durBloque(r.am_entrada, r.am_salida) + durBloque(r.pm_entrada, r.pm_salida);
        if (largo > 16) { aviso(`Ese día suma ${h2(largo)} h: revisa que la salida sea después de la entrada.`); de(emp, fecha, 'am_salida').classList.add('pl-mal'); return; }
        fila = r.am_entrada ? { estado: 'trabaja', ...r, funcion: val('funcion').trim() || null } : null;
      }
      marcarDia(emp, fecha, 'pl-guardando');
      try {
        if (!fila) {
          if (previo) { await db.eliminar('horarios', previo.id); mapa.delete(emp + '|' + fecha); }
        } else {
          const [g] = await db.guardarVarios('horarios', [{ empresa_id: estado.empresaId, empleado_id: emp, fecha, area: (previo && previo.area) || (e && e.area) || null, ...fila }], 'empleado_id,fecha');
          mapa.set(emp + '|' + fecha, g || { ...(previo || {}), ...fila });
        }
        marcarDia(emp, fecha, 'pl-ok'); setTimeout(() => marcarDia(emp, fecha, null), 1200);
        const h = mapa.get(emp + '|' + fecha);
        ['am_entrada', 'am_salida', 'pm_entrada', 'pm_salida'].forEach((c) => { const x = de(emp, fecha, c); if (x && document.activeElement !== x) x.value = h ? (h.estado !== 'trabaja' ? (c === 'am_entrada' ? COD_ESTADO[h.estado] : '') : verHora(h[c])) : ''; x.closest('td').classList.toggle('pl-off', !!(h && h.estado !== 'trabaja')); });
        const t = totalDe(e || { id: emp });
        cont.querySelector(`[data-total="${emp}"]`).innerHTML = `<b>${h2(t)}</b>`;
        cont.querySelector(`[data-dif="${emp}"]`).innerHTML = difHtml(t);
      } catch (err) { marcarDia(emp, fecha, 'pl-mal'); aviso('No se guardó: ' + err.message); }
    }
    if (!entradas.length) return;
  }

  $$('#hor-modos button').forEach((b) => b.addEventListener('click', () => { horModo = b.dataset.modo; pintarHorarios(); }));
  $('#hor-copiar').addEventListener('click', () => intentar(async () => {
    const ini = lunesDe($('#hor-semana').value || hoyLocal());
    const antIni = C.isoDia(C.sumarDias(C.aFecha(ini), -7)), antFin = C.isoDia(C.sumarDias(C.aFecha(ini), -1)), fin = C.isoDia(C.sumarDias(C.aFecha(ini), 6));
    const [ant, act] = await Promise.all([
      db.listar('horarios', { eq: { empresa_id: estado.empresaId }, gte: { fecha: antIni }, lte: { fecha: antFin } }),
      db.listar('horarios', { eq: { empresa_id: estado.empresaId }, gte: { fecha: ini }, lte: { fecha: fin } }),
    ]);
    if (!ant.length) { aviso('La semana anterior no tiene horarios para copiar.'); return; }
    const ya = new Set(act.map((h) => h.empleado_id + '|' + h.fecha));
    const nuevos = ant.map((h) => ({ empresa_id: h.empresa_id, empleado_id: h.empleado_id, fecha: C.isoDia(C.sumarDias(C.aFecha(h.fecha), 7)), estado: h.estado, am_entrada: h.am_entrada, am_salida: h.am_salida, pm_entrada: h.pm_entrada, pm_salida: h.pm_salida, funcion: h.funcion, area: h.area }))
      .filter((h) => !ya.has(h.empleado_id + '|' + h.fecha));
    if (nuevos.length) await db.insertar('horarios', nuevos);
    aviso(`${nuevos.length} turnos copiados de la semana anterior`); pintarHorarios();
  }));


  // ------------------------------------------------------------------
  // Compartir el horario: enlace personal (horario.html?t=…) y mensaje de WhatsApp
  // ------------------------------------------------------------------
  const h12 = (t) => { if (!t) return ''; let h = +t.slice(0, 2); const m = t.slice(3, 5); const sf = h >= 12 && h < 24 ? 'pm' : 'am'; h = h % 12 || 12; return `${h}:${m} ${sf}`; };
  const DIA_LARGO = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const enlaceHorario = (e) => (e && e.token_horario ? new URL('horario.html?t=' + e.token_horario, location.href).href : '');
  function textoHorario(e, dias, mapa) {
    const lineas = dias.map((d) => {
      const h = mapa.get(e.id + '|' + d); const f = C.aFecha(d);
      const dia = `${DIA_LARGO[f.getUTCDay()]} ${f.getUTCDate()}`;
      if (!h) return `${dia}: —`;
      if (h.estado !== 'trabaja') return `${dia}: *${(ESTADOS_HOR.find((x) => x[0] === h.estado) || [])[1] || h.estado}*`;
      const t = [h.am_entrada && `${h12(h.am_entrada)} a ${h12(h.am_salida)}`, h.pm_entrada && `${h12(h.pm_entrada)} a ${h12(h.pm_salida)}`].filter(Boolean).join(' y ');
      return `${dia}: ${t}${h.funcion ? ` · ${h.funcion}` : ''}`;
    });
    const total = dias.reduce((t, d) => t + horasProg(mapa.get(e.id + '|' + d)), 0);
    const nombre = String(e.nombres || '').trim().split(/\s+/)[0];
    const link = enlaceHorario(e);
    return `Hola ${nombre} 👋 Este es tu horario de la semana del ${fechaLarga(dias[0])} al ${fechaLarga(dias[6])}:\n\n${lineas.join('\n')}\n\nTotal programado: ${h2(total)} h${link ? `\n\nAquí ves tu horario y las horas que llevas trabajadas:\n${link}` : ''}`;
  }
  const celularWa = (e) => { const c = String(e.celular || '').replace(/\D/g, ''); return c.length === 10 ? '57' + c : c.length >= 11 ? c : ''; };
  async function copiar(texto) { try { await navigator.clipboard.writeText(texto); return true; } catch (_) { return false; } }
  async function compartirHorario(e, dias, mapa) {
    if (!e) return;
    const texto = textoHorario(e, dias, mapa);
    const cel = celularWa(e);
    if (cel) { window.open(`https://wa.me/${cel}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener'); return; }
    const ok = await copiar(texto);
    aviso(ok ? `${nombreEmpleado(e)} no tiene celular en su ficha: copié el mensaje para que lo pegues en WhatsApp.` : 'Pon el celular de esta persona en su ficha (Empleados) para enviarle el horario.');
  }
  // Lista de toda la semana para enviar uno por uno
  $('#hor-enviar').addEventListener('click', () => intentar(async () => {
    const ini = lunesDe($('#hor-semana').value || hoyLocal());
    const dias = [...Array(7)].map((_, i) => C.isoDia(C.sumarDias(C.aFecha(ini), i)));
    const hs = await db.listar('horarios', { eq: { empresa_id: estado.empresaId }, gte: { fecha: dias[0] }, lte: { fecha: dias[6] } });
    const mapa = new Map(hs.map((h) => [h.empleado_id + '|' + h.fecha, h]));
    const area = $('#hor-area').value;
    const gente = estado.empleados.filter((e) => e.activo !== false && dias.some((d) => mapa.has(e.id + '|' + d)) && (!area || (e.area || 'Sin área') === area))
      .sort((a, b) => nombreEmpleado(a).localeCompare(nombreEmpleado(b)));
    if (!gente.length) { aviso('Nadie tiene horario programado esta semana.'); return; }
    const sinCel = gente.filter((e) => !celularWa(e)).length;
    abrirDialogo({
      titulo: `Enviar horarios · ${fechaLarga(dias[0])} → ${fechaLarga(dias[6])}`,
      textoGuardar: 'Listo',
      campos: [{ tipo: 'texto', html: `<div class="ancho"><p class="nota">Toca <b>WhatsApp</b> en cada persona: se abre el chat con su horario y su enlace personal listos; tú le das enviar. ${sinCel ? `<b>${sinCel}</b> no tienen celular en la ficha: con <b>Copiar</b> pegas el mensaje donde quieras.` : ''} El enlace es solo de esa persona y muestra sus turnos y las horas que lleva trabajadas.</p>
        <ul class="lista-envio">${gente.map((e) => `<li><div><b>${esc(nombreEmpleado(e))}</b><span class="sub">${esc(e.area || 'Sin área')} · ${h2(dias.reduce((t, d) => t + horasProg(mapa.get(e.id + '|' + d)), 0))} h${celularWa(e) ? '' : ' · sin celular'}</span></div>
          <span class="acciones-fila">${celularWa(e) ? `<button class="btn btn-mini btn-primario" type="button" data-wa="${e.id}">WhatsApp</button>` : ''}<button class="btn btn-mini" type="button" data-copiar="${e.id}">Copiar</button><button class="btn btn-mini btn-fantasma" type="button" data-nuevo-enlace="${e.id}" title="Si el enlace llegó a otra persona, crea uno nuevo y el anterior deja de funcionar">Nuevo enlace</button></span></li>`).join('')}</ul></div>` }],
      alGuardar: async () => {},
    });
    const caja = $('#dialogo-campos');
    caja.querySelectorAll('[data-wa]').forEach((b) => b.addEventListener('click', () => { const e = gente.find((x) => x.id === b.dataset.wa); window.open(`https://wa.me/${celularWa(e)}?text=${encodeURIComponent(textoHorario(e, dias, mapa))}`, '_blank', 'noopener'); b.textContent = 'Abierto ✓'; }));
    caja.querySelectorAll('[data-copiar]').forEach((b) => b.addEventListener('click', async () => { const e = gente.find((x) => x.id === b.dataset.copiar); b.textContent = (await copiar(textoHorario(e, dias, mapa))) ? 'Copiado ✓' : 'No se pudo copiar'; }));
    caja.querySelectorAll('[data-nuevo-enlace]').forEach((b) => b.addEventListener('click', () => intentar(async () => {
      const e = gente.find((x) => x.id === b.dataset.nuevoEnlace);
      const tok = await db.rpc('nuevo_token_horario', { p_empleado: e.id });
      if (tok) { e.token_horario = tok; const en = estado.empleados.find((x) => x.id === e.id); if (en) en.token_horario = tok; }
      b.textContent = 'Enlace nuevo ✓'; aviso(`El enlace anterior de ${nombreEmpleado(e)} ya no funciona. Envíale el nuevo.`);
    })));
  }));

  // ------------------------------------------------------------------
  // Importar planillas de horarios en Excel (las que arman los líderes)
  // Une varios archivos, cruza los nombres con los empleados y verifica los totales.
  // ------------------------------------------------------------------
  $('#hor-importar').addEventListener('click', () => $('#hor-archivo').click());
  $('#hor-archivo').addEventListener('change', (ev) => intentar(async () => {
    const archivos = [...ev.target.files]; ev.target.value = '';
    if (!archivos.length) return;
    if (!estado.empresaId) { aviso('Elige primero la empresa.'); return; }
    await cargarXLSX();
    const P = window.JornalPlanilla; const semanas = [], avisos = [];
    for (const f of archivos) {
      try {
        const libro = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
        const r = P.leerLibro(XLSX, libro, f.name);
        semanas.push(...r.semanas); avisos.push(...r.avisos);
        if (!r.semanas.length) avisos.push(`${f.name}: no tiene hojas con el formato de horarios (fila "PERIODO:" con las fechas).`);
      } catch (e) { avisos.push(`${f.name}: no se pudo leer (${e.message}).`); }
    }
    if (!semanas.length) { aviso(avisos[0] || 'No encontré horarios en esos archivos.'); return; }
    vistaPreviaPlanilla(semanas, avisos);
  }));

  function vistaPreviaPlanilla(semanas, avisosGen) {
    const P = window.JornalPlanilla;
    const areas = areasEmpresa();
    const areaDeHoja = (a) => (a ? areas.find((x) => P.norm(x) === P.norm(a)) || a.charAt(0).toUpperCase() + a.slice(1).toLowerCase() : null);
    // Personas únicas (por nombre) con sus semanas
    const personas = new Map();
    semanas.sort((a, b) => a.desde.localeCompare(b.desde));
    const semanasUnicas = [...new Set(semanas.map((s) => s.desde))];
    for (const s of semanas) for (const p of s.personas) {
      const k = P.norm(p.nombre);
      const x = personas.get(k) || { nombre: p.nombre, rol: p.rol, semanas: {}, avisos: [], archivos: new Set() };
      const prev = x.semanas[s.desde];
      if (prev) x.avisos.push(`Aparece en dos planillas la semana del ${fechaLarga(s.desde)} (${[...x.archivos].join(', ')} y ${s.archivo}); queda la de ${s.archivo}.`);
      x.semanas[s.desde] = { total: p.total, totalExcel: p.totalExcel, dias: p.dias, area: areaDeHoja(s.area) };
      x.archivos.add(s.archivo); x.avisos.push(...p.avisos.map((a) => `${fechaLarga(s.desde)}: ${a}`));
      personas.set(k, x);
    }
    const activos = estado.empleados.filter((e) => e.activo !== false).sort((a, b) => nombreEmpleado(a).localeCompare(nombreEmpleado(b)));
    const lista = [...personas.values()].map((x) => ({ ...x, cruce: P.emparejar(x.nombre, estado.empleados) }));
    const sinCruce = lista.filter((x) => !x.cruce.empleado).length;
    const conAvisos = lista.filter((x) => x.avisos.length).length;
    const opciones = (x) => {
      const elegido = x.cruce.empleado ? x.cruce.empleado.id : '';
      const cand = x.cruce.candidatos.filter((e) => e.id !== elegido);
      return `<option value="">— No importar —</option>${esLider() ? '' : '<option value="nuevo">+ Crear ficha nueva</option>'}
        ${x.cruce.empleado ? `<option value="${elegido}" selected>${esc(nombreEmpleado(x.cruce.empleado))}</option>` : ''}
        ${cand.length ? `<optgroup label="Parecidos">${cand.map((e) => `<option value="${e.id}">${esc(nombreEmpleado(e))}</option>`).join('')}</optgroup>` : ''}
        <optgroup label="Todos">${activos.map((e) => `<option value="${e.id}">${esc(nombreEmpleado(e))}</option>`).join('')}</optgroup>`;
    };
    const celdaSemana = (x, desde) => {
      const w = x.semanas[desde]; if (!w) return '<td class="tenue">—</td>';
      const cuadra = w.totalExcel === null || Math.abs(w.totalExcel - w.total) < 0.05;
      return `<td class="num"><b>${h2(w.total)} h</b><span class="sub">${w.totalExcel === null ? 'sin total en Excel' : cuadra ? '✓ coincide con el Excel' : `⚠ Excel dice ${h2(w.totalExcel)} h`}</span></td>`;
    };
    $('#dialogo').classList.add('dialogo-ancho');
    $('#dialogo').addEventListener('close', () => $('#dialogo').classList.remove('dialogo-ancho'), { once: true });
    abrirDialogo({
      titulo: `Importar horarios · ${semanasUnicas.length} semana${semanasUnicas.length > 1 ? 's' : ''}, ${lista.length} personas`,
      textoGuardar: 'Guardar horarios',
      campos: [{ tipo: 'texto', html: `<div class="ancho">
        <p class="nota">Revisa a quién corresponde cada nombre de la planilla. ${sinCruce ? `<b>${sinCruce}</b> no se encontraron en Jornal: elige la persona o crea su ficha.` : 'Todos los nombres se encontraron.'} Los turnos que ya estaban programados esos días para esas personas se reemplazan.</p>
        ${avisosGen.length ? `<div class="alerta-rep ar-aviso">${avisosGen.map(esc).join('<br>')}</div>` : ''}
        <div class="tabla-envoltura"><table class="tabla tabla-import"><thead><tr><th>En la planilla</th><th>Persona en Jornal</th>${semanasUnicas.map((d) => `<th class="num">Semana ${fechaLarga(d)}</th>`).join('')}</tr></thead><tbody>
        ${lista.map((x, i) => `<tr class="${x.cruce.empleado ? '' : 'fila-falta'}"><td><b>${esc(x.nombre)}</b><span class="sub">${esc([x.rol, [...x.archivos].join(', ')].filter(Boolean).join(' · '))}</span>${x.avisos.length ? `<span class="sub aviso-import">⚠ ${x.avisos.map(esc).join('<br>⚠ ')}</span>` : ''}</td>
          <td><select data-imp="${i}">${opciones(x)}</select></td>${semanasUnicas.map((d) => celdaSemana(x, d)).join('')}</tr>`).join('')}
        </tbody></table></div>
        ${conAvisos ? `<p class="nota">⚠ ${conAvisos} persona${conAvisos > 1 ? 's tienen' : ' tiene'} algo raro en la planilla (por ejemplo una salida antes de la entrada). Ese turno no se toma: corrígelo después en Horarios o en el Excel y vuelve a importar.</p>` : ''}
      </div>` }],
      alGuardar: async () => {
        const caja = $('#dialogo-campos');
        const smmlv = C.parametroVigente(estado.parametros, hoyLocal()).smmlv;
        const filas = []; let creados = 0;
        for (const [i, x] of lista.entries()) {
          const v = caja.querySelector(`[data-imp="${i}"]`).value;
          if (!v) continue;
          let empId = v;
          const areaP = Object.values(x.semanas).map((w) => w.area).find(Boolean) || null;
          if (v === 'nuevo') {
            const partes = x.nombre.trim().split(/\s+/);
            const nombres = partes.length > 2 ? partes.slice(0, partes.length - 2).join(' ') : partes[0];
            const apellidos = partes.length > 2 ? partes.slice(-2).join(' ') : partes.slice(1).join(' ');
            const [n] = await db.insertar('empleados', [{ empresa_id: estado.empresaId, nombres, apellidos, documento: 'PL-' + Math.random().toString(36).slice(2, 8).toUpperCase(), salario: smmlv, fecha_ingreso: hoyLocal(), area: areaP, cargo: x.rol || null }]);
            estado.empleados.push(n); empId = n.id; creados++;
          }
          for (const w of Object.values(x.semanas)) for (const d of w.dias) {
            filas.push({ empresa_id: estado.empresaId, empleado_id: empId, fecha: d.fecha, estado: d.estado, am_entrada: d.am_entrada, am_salida: d.am_salida, pm_entrada: d.pm_entrada, pm_salida: d.pm_salida, funcion: d.funcion, area: w.area });
          }
        }
        if (!filas.length) throw new Error('No elegiste a nadie para importar.');
        // Si dos nombres de la planilla quedaron en la misma persona, gana el último
        const unicas = [...new Map(filas.map((f) => [f.empleado_id + '|' + f.fecha, f])).values()];
        await db.guardarVarios('horarios', unicas, 'empleado_id,fecha');
        aviso(`${unicas.length} turnos guardados${creados ? ` · ${creados} ficha${creados > 1 ? 's' : ''} nueva${creados > 1 ? 's' : ''} (complétala${creados > 1 ? 's' : ''} en Empleados)` : ''}`);
        $('#hor-semana').value = semanasUnicas[0]; horModo = 'planilla';
        if (vistaActual !== 'horarios') mostrarVista('horarios'); else pintarHorarios();
      },
    });
  }

  // ------------------------------------------------------------------
  // Empresas
  // ------------------------------------------------------------------
  const CAMPOS_EMPRESA = [
    { nombre: 'nombre', etiqueta: 'Razón social', requerido: true, ancho: true },
    { nombre: 'slug', etiqueta: 'Nombre del enlace (ej. la-rufina)', ancho: true },
    { nombre: 'nit', etiqueta: 'NIT' }, { nombre: 'ciudad', etiqueta: 'Ciudad' },
    { nombre: 'exonerada_aportes', etiqueta: 'Exonerada de salud empleador, SENA e ICBF (art. 114-1 E.T.)', tipo: 'check', defecto: true, ancho: true },
    { tipo: 'texto', html: '<h4 class="ancho titulo-form">Cómo paga a su gente</h4>' },
    { nombre: 'periodicidad', etiqueta: 'Periodicidad de pago', tipo: 'select', opciones: [['quincenal', 'Quincenal'], ['mensual', 'Mensual']] },
    { nombre: 'banco_horas_desde', etiqueta: 'Banco de horas: contar desde', tipo: 'date', nota: 'Desde qué fecha se suman las horas a favor o en contra' },
    { nombre: 'dia_corte', etiqueta: 'Día en que cierra el 1er corte', tipo: 'number', min: 1, max: 27, ayuda: 'Vacío = 1–15 y 16–fin de mes', nota: 'Ej. 13: cortes del 29 al 13 y del 14 al 28' },
    { nombre: 'forma_pago', etiqueta: 'Forma de pago habitual', tipo: 'select', opciones: [['mensual', 'Salario mensual fijo'], ['dia', 'Por día trabajado (jornal)'], ['hora', 'Por hora trabajada']] },
    { nombre: 'medio_pago', etiqueta: 'Medio de pago habitual', tipo: 'select', opciones: [['transferencia', 'Transferencia bancaria'], ['billetera', 'Nequi / Daviplata'], ['efectivo', 'Efectivo'], ['cheque', 'Cheque']] },
    { tipo: 'texto', html: '<p class="ancho nota">Cada empleado puede tener otra forma o medio de pago en su ficha.</p>' },
    { tipo: 'texto', html: '<h4 class="ancho titulo-form">Horas extra y recargos</h4>' },
    { nombre: 'extras_en_tiempo', etiqueta: 'Las horas extra se compensan con tiempo: no se pagan en dinero; solo se pagan sus recargos', tipo: 'check', defecto: false, ancho: true },
    { nombre: 'recargo_dominical_pct', etiqueta: '% del domingo trabajado (vacío = igual que los demás)', tipo: 'number', paso: '0.01', min: 0, max: 400, ayuda: 'Ej. 90', nota: 'Se paga además del salario' },
    { nombre: 'recargo_festivo_pct', etiqueta: '% del festivo trabajado (vacío = igual que los demás)', tipo: 'number', paso: '0.01', min: 0, max: 400, ayuda: 'Ej. 190', nota: 'Se paga además del salario' },
    { nombre: 'recargo_unico_pct', etiqueta: 'Mismo % para todos los recargos (vacío = los de ley)', tipo: 'number', paso: '0.01', min: 0, max: 200, ayuda: 'Ej. 35', nota: 'Nocturno, dominical, festivo y sus combinaciones se pagan con este %' },
    { tipo: 'texto', html: '<h4 class="ancho titulo-form">Jornada y asistencia</h4>' },
    { nombre: 'jornada_semanal', etiqueta: 'Jornada semanal pactada (horas)', tipo: 'number', paso: '0.5', min: 1, max: 48, ayuda: 'Vacío = la legal', nota: 'Si es menor que la legal, las extras cuentan desde aquí' },
    { nombre: 'tolerancia_min', etiqueta: 'Tolerancia para llegada tarde (min)', tipo: 'number', min: 0, max: 120, defecto: 10 },
    { nombre: 'almuerzo_min', etiqueta: 'Almuerzo que se descuenta (min)', tipo: 'number', min: 0, max: 180, defecto: 0, nota: '0 = no se descuenta' },
    { nombre: 'almuerzo_desde_h', etiqueta: 'Se descuenta en turnos de más de (horas)', tipo: 'number', paso: '0.5', min: 1, max: 24, defecto: 6 },
    { tipo: 'texto', html: '<h4 class="ancho titulo-form">Áreas y cargos</h4>' },
    { nombre: 'areas_txt', etiqueta: 'Áreas (separadas por coma)', ancho: true, ayuda: 'Cocina, Servicio, Barra…' },
    { nombre: 'cargos_txt', etiqueta: 'Cargos (separados por coma)', ancho: true, ayuda: 'Chef, Mesero, Bartender…' },
    { tipo: 'texto', html: '<h4 class="ancho titulo-form">Marcación con rostro</h4>' },
    { nombre: 'sede_radio', etiqueta: 'Radio permitido alrededor de la sede (m)', tipo: 'number', min: 30, max: 5000, defecto: 150, nota: 'La ubicación de la sede se fija en la pantalla Marcar (5 toques al logo)' },
    { nombre: 'marcar_fuera_sede', etiqueta: 'Si alguien marca fuera de la sede', tipo: 'select', opciones: [['permitir', 'Se guarda y se marca «fuera de sede»'], ['bloquear', 'No se deja marcar']] },
  ];
  const aLista = (t) => (t ? [...new Set(String(t).split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean))] : null);
  function pintarEmpresas() {
    const t = $('#tabla-empresas');
    t.innerHTML = `<thead><tr><th>Empresa</th><th>Enlace para la empresa</th><th>Pago</th><th>Aportes</th><th></th></tr></thead><tbody>${
      estado.empresas.map((e) => `<tr data-id="${e.id}"><td>${esc(e.nombre)}<span class="sub">${esc([e.nit, e.ciudad].filter(Boolean).join(' · '))}</span></td>
        <td>${e.slug ? `<span class="mono enlace">${esc(enlaceEmpresa(e))}</span> <button class="btn btn-fantasma btn-mini" data-copiar="${esc(enlaceEmpresa(e))}" type="button">Copiar</button>` : '<span class="tenue">Sin enlace: edita la empresa y ponle un nombre de enlace</span>'}</td>
        <td>${esc(e.periodicidad)}<span class="sub">${esc(FORMAS_TXT[e.forma_pago] || FORMAS_TXT.mensual)}${e.recargo_unico != null ? ` · recargos ${Math.round(e.recargo_unico * 100)} %` : ''}${e.recargo_dominical_emp != null ? ` · domingo ${Math.round(e.recargo_dominical_emp * 100)} %` : ''}${e.recargo_festivo_emp != null ? ` · festivo ${Math.round(e.recargo_festivo_emp * 100)} %` : ''}${e.extras_en_tiempo ? ' · extras en tiempo' : ''}</span></td><td>${e.exonerada_aportes ? 'Exonerada 114-1' : 'Paga todos'}</td>
        <td class="acciones-fila"><button class="btn btn-mini" data-relojes="${e.id}" type="button">Relojes</button><button class="btn btn-mini" data-accesos="${e.id}" type="button">Accesos</button><button class="btn btn-mini" data-editar="${e.id}" type="button">Parámetros</button></td></tr>`).join('')
      || '<tr><td colspan="5" class="tenue">Agrega tu primera empresa cliente.</td></tr>'}</tbody>`;
    t.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => editarEmpresa(estado.empresas.find((e) => e.id === b.dataset.editar))));
    t.querySelectorAll('[data-accesos]').forEach((b) => b.addEventListener('click', () => verAccesos(estado.empresas.find((e) => e.id === b.dataset.accesos))));
    t.querySelectorAll('[data-relojes]').forEach((b) => b.addEventListener('click', () => verRelojes(estado.empresas.find((e) => e.id === b.dataset.relojes))));
    t.querySelectorAll('[data-copiar]').forEach((b) => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copiar); aviso('Enlace copiado'); }
      catch (e) { const r = document.createRange(); r.selectNodeContents(b.previousElementSibling); getSelection().removeAllRanges(); getSelection().addRange(r); aviso('Selecciona y copia el enlace'); }
    }));
  }
  function editarEmpresa(emp) {
    abrirDialogo({
      titulo: emp ? 'Editar empresa y sus parámetros' : 'Nueva empresa', campos: CAMPOS_EMPRESA,
      valores: emp ? { ...emp, recargo_unico_pct: emp.recargo_unico == null ? '' : Math.round(emp.recargo_unico * 10000) / 100,
        recargo_dominical_pct: emp.recargo_dominical_emp == null ? '' : Math.round(emp.recargo_dominical_emp * 10000) / 100,
        recargo_festivo_pct: emp.recargo_festivo_emp == null ? '' : Math.round(emp.recargo_festivo_emp * 10000) / 100, areas_txt: (emp.areas || []).join(', '), cargos_txt: (emp.cargos || []).join(', ') } : { areas_txt: AREAS_BASE.join(', ') },
      alGuardar: async (d) => {
        d.slug = hacerSlug(d.slug || d.nombre) || null;
        d.recargo_unico = d.recargo_unico_pct === null ? null : d.recargo_unico_pct / 100; delete d.recargo_unico_pct;
        d.recargo_dominical_emp = d.recargo_dominical_pct == null ? null : d.recargo_dominical_pct / 100; delete d.recargo_dominical_pct;
        d.recargo_festivo_emp = d.recargo_festivo_pct == null ? null : d.recargo_festivo_pct / 100; delete d.recargo_festivo_pct;
        d.areas = aLista(d.areas_txt); d.cargos = aLista(d.cargos_txt); delete d.areas_txt; delete d.cargos_txt;
        ['tolerancia_min', 'almuerzo_min'].forEach((k) => { if (d[k] === null) d[k] = 0; });
        if (d.almuerzo_desde_h === null) d.almuerzo_desde_h = 6;
        if (d.sede_radio === null) d.sede_radio = 150;
        if (emp) await db.actualizar('empresas', emp.id, d);
        else { const [n] = await db.insertar('empresas', [d]); estado.empresaId = n.id; }
        aviso('Empresa guardada'); await cargarEmpresas(); pintarEmpresas();
      },
      alEliminar: emp && esAdmin() ? async () => { await db.eliminar('empresas', emp.id); aviso('Empresa eliminada'); await cargarEmpresas(); pintarEmpresas(); } : null,
    });
  }
  // Usuarios de la empresa cliente que pueden entrar por su enlace
  async function verAccesos(emp) {
    const conAcceso = (await intentar(() => db.rpc('usuarios_de_empresa', { p_empresa: emp.id }))) || [];
    const todos = esAdmin() ? ((await intentar(() => db.rpc('usuarios_jornal', {}))) || []) : [];
    const disponibles = todos.filter((u) => u.rol === 'cliente' && !conAcceso.some((c) => c.usuario_id === u.usuario_id));
    abrirDialogo({
      titulo: `Accesos · ${emp.nombre}`,
      campos: [
        { tipo: 'texto', html: `<div class="ancho lista-accesos">${conAcceso.length
          ? conAcceso.map((u) => `<div><span class="mono">${esc(U.mostrar(u.email))}</span>${esAdmin() ? `<button class="btn btn-fantasma btn-mini" type="button" data-quitar="${u.usuario_id}">Quitar</button>` : ''}</div>`).join('')
          : '<p class="nota">Ningún usuario de esta empresa tiene acceso todavía.</p>'}</div>` },
        ...(esAdmin() ? [
          disponibles.length
            ? { nombre: 'usuario', etiqueta: 'Dar acceso a', tipo: 'select', ancho: true, opciones: disponibles.map((u) => [u.usuario_id, U.mostrar(u.usuario) + (u.nombre && u.nombre !== u.usuario ? ` · ${u.nombre}` : '')]) }
            : { tipo: 'texto', html: '<p class="ancho nota">No hay usuarios de empresa libres. Créalos en la pestaña Usuarios.</p>' },
        ] : []),
      ],
      textoGuardar: esAdmin() && disponibles.length ? 'Dar acceso' : 'Cerrar',
      alGuardar: async (d) => {
        if (!esAdmin() || !d.usuario) return;
        await db.rpc('asignar_empresa_usuario', { p_usuario: d.usuario, p_empresa: emp.id });
        aviso('Acceso agregado');
      },
    });
    $$('#dialogo [data-quitar]').forEach((b) => b.addEventListener('click', async () => {
      await intentar(() => db.rpc('quitar_usuario_empresa', { p_usuario: b.dataset.quitar, p_empresa: emp.id }));
      $('#dialogo').close(); aviso('Acceso retirado'); verAccesos(emp);
    }));
  }

  // Relojes biométricos de la empresa: el agente del PC los lee y envía las marcaciones en vivo
  const haceCuanto = (iso) => {
    if (!iso) return 'nunca';
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1) return 'hace un momento';
    if (min < 60) return `hace ${min} min`;
    if (min < 1440) return `hace ${Math.round(min / 60)} h`;
    return `hace ${Math.round(min / 1440)} días`;
  };
  async function verRelojes(emp) {
    const relojes = (await intentar(() => db.listar('dispositivos', { eq: { empresa_id: emp.id } }))) || [];
    const fila = (r) => {
      const vivo = r.ultimo_contacto && Date.now() - new Date(r.ultimo_contacto).getTime() < 40 * 60000;
      const chip = !r.activo ? '<span class="chip">Inactivo</span>'
        : !r.token_hash ? '<span class="chip chip-aviso">Falta la llave</span>'
        : vivo ? '<span class="chip chip-ok">Conectado</span>' : '<span class="chip chip-critico">Sin señal</span>';
      const i = r.info || {};
      const esTablet = r.tipo === 'tablet';
      const datos = esTablet
        ? ['Tablet con reconocimiento facial', r.sede_lat != null ? `sede fijada (radio ${r.sede_radio || 150} m)` : 'sede sin ubicar: fíjala desde la tablet'].join(' · ')
        : [r.ip && `${r.ip}:${r.puerto || 4370}`, i.modelo || r.modelo, i.usuarios != null && `${i.usuarios} usuarios`, i.huellas != null && `${i.huellas} huellas`].filter(Boolean).join(' · ');
      return `<div class="reloj" data-reloj="${r.id}">
        <div class="reloj-cabeza"><strong>${esc(r.nombre)}</strong>${chip}</div>
        <p class="nota">${esc(datos || 'Sin datos del reloj todavía')}</p>
        <p class="nota">Último contacto: ${haceCuanto(r.ultimo_contacto)}${r.ultimo_evento ? ` · última marcación: ${esc(String(r.ultimo_evento).slice(0, 16).replace('T', ' '))}` : ''}</p>
        <div class="reloj-llave" hidden></div>
        ${esAdmin() ? `<div class="acciones-fila">${r.token_hash && r.tipo !== 'tablet' ? `<button class="btn btn-mini btn-primario" type="button" data-usuarios-reloj="${r.id}">Usuarios del reloj</button>` : ''}<button class="btn btn-mini" type="button" data-llave="${r.id}">${r.token_hash ? 'Cambiar llave' : 'Generar llave'}</button><button class="btn btn-mini" type="button" data-activo="${r.id}">${r.activo ? 'Desactivar' : 'Activar'}</button>${r.activo ? '' : `<button class="btn btn-mini btn-peligro" type="button" data-borrar-reloj="${r.id}">Eliminar</button>`}</div>` : ''}
      </div>`;
    };
    abrirDialogo({
      titulo: `Relojes · ${emp.nombre}`,
      campos: [
        { tipo: 'texto', html: `<div class="ancho lista-relojes">${relojes.map(fila).join('') || '<p class="nota">Esta empresa todavía no tiene relojes conectados.</p>'}</div>
          <p class="ancho nota"><b>Reloj de huella:</b> agrégalo, genera su llave y en el PC de la empresa (en la misma red del reloj) ejecuta el <a href="jornal-agente.zip" download>agente de Jornal</a>.<br><b>Tablet con rostro:</b> agrégala como tablet, genera su llave y abre en la tablet el enlace que te da Jornal. Los rostros se registran en Empleados.</p>` },
        ...(esAdmin() ? [
          { tipo: 'texto', html: '<h3 class="ancho">Agregar reloj o tablet</h3>' },
          { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: [['reloj', 'Reloj de huella (ZKTeco)'], ['tablet', 'Tablet con reconocimiento facial']] },
          { nombre: 'nombre', etiqueta: 'Nombre', requerido: true, defecto: relojes.length ? '' : 'Reloj principal' },
          { nombre: 'ubicacion', etiqueta: 'Sede o lugar (ej. Entrada personal)', defecto: '' },
          { nombre: 'ip', etiqueta: 'IP en la red (solo reloj)', defecto: '' },
          { nombre: 'puerto', etiqueta: 'Puerto', tipo: 'number', defecto: 4370 },
        ] : []),
      ],
      textoGuardar: esAdmin() ? 'Agregar reloj' : 'Cerrar',
      alGuardar: async (d) => {
        if (!esAdmin()) return;
        const tablet = d.tipo === 'tablet';
        await db.insertar('dispositivos', [{ empresa_id: emp.id, nombre: d.nombre, ubicacion: d.ubicacion, tipo: tablet ? 'tablet' : 'reloj', ip: tablet ? null : d.ip, puerto: tablet ? null : (d.puerto || 4370), marca: tablet ? 'Tablet' : 'ZKTeco', modo: tablet ? 'push' : 'pull', activo: true }]);
        aviso(tablet ? 'Tablet agregada. Ahora genera su llave.' : 'Reloj agregado. Ahora genera su llave.');
        setTimeout(() => verRelojes(emp), 50);
      },
    });
    $$('#dialogo [data-llave]').forEach((b) => b.addEventListener('click', () => intentar(async () => {
      const r = relojes.find((x) => x.id === b.dataset.llave);
      if (r.token_hash && b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = '¿Seguro? El agente actual dejará de enviar. Toca otra vez'; return; }
      const llave = await db.rpc('generar_llave_dispositivo', { p_dispositivo: r.id });
      const caja = b.closest('.reloj').querySelector('.reloj-llave');
      const valor = r.tipo === 'tablet' ? new URL('marcar.html', location.href).href.split('?')[0] + '#llave=' + llave : llave;
      caja.innerHTML = r.tipo === 'tablet'
        ? `<label>Enlace de la tablet (solo se muestra esta vez). Ábrelo en la tablet con Chrome; queda configurada sola.</label>
          <div class="llave-fila"><input type="text" readonly class="mono" value="${esc(valor)}"><button class="btn btn-mini btn-primario" type="button">Copiar</button></div>`
        : `<label>Llave del reloj (solo se muestra esta vez; pégala en el agente)</label>
          <div class="llave-fila"><input type="text" readonly class="mono" value="${esc(valor)}"><button class="btn btn-mini btn-primario" type="button">Copiar</button></div>`;
      caja.hidden = false; b.remove();
      const inp = caja.querySelector('input'); inp.select();
      caja.querySelector('button').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(valor); aviso(r.tipo === 'tablet' ? 'Enlace copiado' : 'Llave copiada'); } catch (e) { inp.select(); aviso('Selecciónalo y cópialo con Ctrl+C'); }
      });
    })));
    $$('#dialogo [data-activo]').forEach((b) => b.addEventListener('click', () => intentar(async () => {
      const r = relojes.find((x) => x.id === b.dataset.activo);
      await db.actualizar('dispositivos', r.id, { activo: !r.activo });
      $('#dialogo').close(); aviso(r.activo ? 'Reloj desactivado' : 'Reloj activado'); verRelojes(emp);
    })));
    $$('#dialogo [data-usuarios-reloj]').forEach((b) => b.addEventListener('click', () => {
      $('#dialogo').close(); verUsuariosReloj(emp, relojes.find((x) => x.id === b.dataset.usuariosReloj));
    }));
    $$('#dialogo [data-borrar-reloj]').forEach((b) => b.addEventListener('click', () => intentar(async () => {
      if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = '¿Seguro? Toca otra vez'; return; }
      await db.eliminar('dispositivos', b.dataset.borrarReloj);
      $('#dialogo').close(); aviso('Reloj eliminado; sus marcaciones se conservan'); verRelojes(emp);
    })));
  }

  // Usuarios que tiene el reloj frente a los empleados de Jornal: nombres, duplicados y personas que ya no marcan.
  // Las órdenes (poner nombre, eliminar) las ejecuta el agente del PC en el reloj en 1 o 2 minutos.
  const plano = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  const DIAS_VIEJO = 90;
  async function verUsuariosReloj(emp, reloj, filtro = 'revisar') {
    const [usuarios, emps, ordenes] = await Promise.all([
      intentar(() => db.listar('reloj_usuarios', { eq: { dispositivo_id: reloj.id } })),
      intentar(() => db.listar('empleados', { eq: { empresa_id: emp.id } })),
      intentar(() => db.listar('comandos_reloj', { eq: { dispositivo_id: reloj.id, estado: 'pendiente' } })),
    ]);
    if (!usuarios) return;
    const porCodigo = new Map((emps || []).map((e) => [String(e.codigo_biometrico), e]));
    const pendiente = new Map((ordenes || []).map((o) => [o.codigo, o]));
    const hoy = Date.now();
    const filas = usuarios.map((u) => {
      const e = porCodigo.get(u.codigo);
      const nj = e && !nombreProvisional(e) ? `${e.nombres} ${e.apellidos || ''}`.trim() : '';
      const dias = u.ultima_marcacion ? Math.floor((hoy - new Date(String(u.ultima_marcacion).replace(' ', 'T')).getTime()) / 864e5) : null;
      return { ...u, emp: e, nj, dias, clave: plano(nj || u.nombre) };
    });
    // Posible duplicado: el mismo nombre en dos códigos, o uno es el comienzo del otro ("Daniela Henao" / "Daniela Henao Restrepo")
    const dup = new Set();
    const nombresDe = (f) => [...new Set([plano(f.nj), plano(f.nombre)].filter((x) => x.split(' ').length >= 2))];
    for (let i = 0; i < filas.length; i++) for (let j = i + 1; j < filas.length; j++) {
      if (filas[i].codigo === filas[j].codigo) continue;
      const a = nombresDe(filas[i]), b = nombresDe(filas[j]);
      if (a.some((x) => b.some((y) => x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ')))) { dup.add(i); dup.add(j); }
    }
    filas.forEach((f, i) => {
      f.sinNombre = !f.nombre;
      f.distinto = !!f.nj && plano(f.nj).slice(0, 20) !== plano(f.nombre).slice(0, 20);
      f.viejo = f.dias === null || f.dias > DIAS_VIEJO;
      f.duplicado = dup.has(i);
      f.admin = f.privilegio === 14;
      f.orden = pendiente.get(f.codigo);
      f.revisar = f.sinNombre || f.distinto || f.viejo || f.duplicado;
    });
    filas.sort((a, b) => (a.clave || '~').localeCompare(b.clave || '~') || (+a.codigo - +b.codigo));
    const FILTROS = [['revisar', 'Para revisar'], ['nombre', 'Sin nombre o distinto'], ['duplicado', 'Posibles duplicados'], ['viejo', `No marcan hace +${DIAS_VIEJO} días`], ['todos', 'Todos']];
    const pasa = (f) => ({ revisar: f.revisar, nombre: f.sinNombre || f.distinto, duplicado: f.duplicado, viejo: f.viejo, todos: true }[filtro]);
    const vista = filas.filter(pasa);
    const paraNombre = filas.filter((f) => f.nj && (f.sinNombre || f.distinto) && !f.orden);
    const chips = (f) => [
      f.orden ? `<span class="chip chip-aviso">Pendiente: ${f.orden.tipo === 'eliminar' ? 'eliminar' : 'poner nombre'}</span>` : '',
      f.admin ? '<span class="chip">Admin del reloj</span>' : '',
      f.sinNombre ? '<span class="chip chip-aviso">Sin nombre</span>' : f.distinto ? '<span class="chip chip-aviso">Nombre distinto</span>' : '',
      f.duplicado ? '<span class="chip chip-critico">Posible duplicado</span>' : '',
      f.viejo ? `<span class="chip">${f.dias === null ? 'Nunca ha marcado' : `Sin marcar hace ${f.dias} días`}</span>` : '',
    ].join(' ');
    const actualizado = usuarios.reduce((m, u) => (u.actualizado > m ? u.actualizado : m), '');
    abrirDialogo({
      titulo: `Usuarios del reloj · ${reloj.nombre}`,
      campos: [{ tipo: 'texto', html: `<div class="ancho usuarios-reloj">
        <p class="nota">${usuarios.length} usuarios en el reloj · lista actualizada ${haceCuanto(actualizado)}. Las órdenes las ejecuta el agente del PC en 1 o 2 minutos.</p>
        ${usuarios.length ? '' : '<div class="alerta">El agente todavía no ha enviado la lista de usuarios. Actualízalo en el PC de la empresa con el mismo comando de instalación y espera unos minutos.</div>'}
        <div class="filtros">${FILTROS.map(([k, t]) => `<button type="button" class="btn btn-mini ${k === filtro ? 'btn-primario' : ''}" data-filtro="${k}">${t} (${filas.filter((f) => ({ revisar: f.revisar, nombre: f.sinNombre || f.distinto, duplicado: f.duplicado, viejo: f.viejo, todos: true }[k])).length})</button>`).join('')}</div>
        <div class="acciones-fila acciones-reloj">
          <button type="button" class="btn btn-mini" data-accion="nombres" ${paraNombre.length ? '' : 'disabled'}>Poner en el reloj los nombres de Jornal (${paraNombre.length})</button>
          <button type="button" class="btn btn-mini btn-peligro" data-accion="eliminar" disabled>Eliminar del reloj (0)</button>
          ${ordenes && ordenes.length ? `<button type="button" class="btn btn-mini" data-accion="cancelar">Cancelar ${ordenes.length} órdenes pendientes</button>` : ''}
        </div>
        <label class="check-linea"><input type="checkbox" id="retirar-jornal" checked> Al eliminar, marcar también como retirado en Jornal</label>
        <div class="tabla-envoltura"><table class="tabla tabla-compacta"><thead><tr><th></th><th>Código</th><th>En el reloj</th><th>En Jornal</th><th>Última marca</th><th>Estado</th></tr></thead><tbody>
        ${vista.map((f) => `<tr><td>${f.admin || f.orden ? '' : `<input type="checkbox" data-sel="${esc(f.codigo)}" aria-label="Seleccionar código ${esc(f.codigo)}">`}</td>
          <td class="mono">${esc(f.codigo)}</td><td>${esc(f.nombre || '—')}</td><td>${esc(f.nj || (f.emp ? 'Sin nombre' : 'No está en Jornal'))}</td>
          <td class="mono">${f.ultima_marcacion ? esc(String(f.ultima_marcacion).slice(0, 10)) : '—'}</td><td>${chips(f)}</td></tr>`).join('') || '<tr><td colspan="6" class="tenue">Nada para revisar aquí.</td></tr>'}
        </tbody></table></div></div>` }],
      textoGuardar: 'Cerrar', alGuardar: async () => {},
    });
    const caja = $('#dialogo .usuarios-reloj');
    caja.querySelectorAll('[data-filtro]').forEach((b) => b.addEventListener('click', () => { $('#dialogo').close(); verUsuariosReloj(emp, reloj, b.dataset.filtro); }));
    const btnEliminar = caja.querySelector('[data-accion="eliminar"]');
    const seleccion = () => [...caja.querySelectorAll('[data-sel]:checked')].map((c) => c.dataset.sel);
    caja.querySelectorAll('[data-sel]').forEach((c) => c.addEventListener('change', () => {
      const n = seleccion().length; btnEliminar.disabled = !n; btnEliminar.textContent = `Eliminar del reloj (${n})`; delete btnEliminar.dataset.seguro;
    }));
    const recargar = (texto) => { aviso(texto); $('#dialogo').close(); verUsuariosReloj(emp, reloj, filtro); };
    caja.querySelector('[data-accion="nombres"]').addEventListener('click', () => intentar(async () => {
      await db.insertar('comandos_reloj', paraNombre.map((f) => ({ dispositivo_id: reloj.id, empresa_id: emp.id, tipo: 'nombre', codigo: f.codigo, nombre: f.nj })));
      recargar(`${paraNombre.length} nombres enviados al reloj`);
    }));
    btnEliminar.addEventListener('click', () => intentar(async () => {
      const cods = seleccion(); if (!cods.length) return;
      if (btnEliminar.dataset.seguro !== '1') { btnEliminar.dataset.seguro = '1'; btnEliminar.textContent = `¿Seguro? Se borran ${cods.length} usuarios y sus huellas del reloj. Toca otra vez`; return; }
      await db.insertar('comandos_reloj', cods.map((c) => ({ dispositivo_id: reloj.id, empresa_id: emp.id, tipo: 'eliminar', codigo: c })));
      if ($('#retirar-jornal').checked) {
        for (const c of cods) { const e = porCodigo.get(c); if (e && e.activo !== false) await db.actualizar('empleados', e.id, { activo: false }); }
        if (emp.id === estado.empresaId) await cargarEmpleados();
      }
      recargar(`${cods.length} usuarios se eliminarán del reloj en 1 o 2 minutos`);
    }));
    const btnCancelar = caja.querySelector('[data-accion="cancelar"]');
    if (btnCancelar) btnCancelar.addEventListener('click', () => intentar(async () => {
      for (const o of ordenes) await db.actualizar('comandos_reloj', o.id, { estado: 'cancelado' });
      recargar('Órdenes canceladas');
    }));
  }

  $('#btn-nueva-empresa').addEventListener('click', () => editarEmpresa(null));

  // ------------------------------------------------------------------
  // Usuarios (solo administrador)
  // ------------------------------------------------------------------
  const ROLES_TXT = { admin: 'Administrador', tecnico: 'Técnico', cliente: 'Usuario de empresa' };
  const U = window.JornalUsuario;
  async function pintarUsuarios() {
    $$('#nu-rol, #nu-empresa').forEach((x) => { x.closest('.campo').hidden = !esAdmin(); });
    if (!esAdmin()) { if (gestionaUsuarios()) await pintarUsuariosEmpresa(); return; }
    $('#usuarios-ayuda').textContent = 'Tú defines el usuario y una contraseña temporal; al entrar por primera vez, Jornal le pide cambiarla. Un usuario de empresa solo ve las empresas que le asignes; administradores y técnicos ven todas. En «Permisos» de cada empresa defines si es líder, si edita horarios, sus áreas y si administra los usuarios de su empresa.';
    $('#nu-empresa').innerHTML = '<option value="">— Ninguna —</option>' + estado.empresas.map((e) => `<option value="${e.id}">${esc(e.nombre)}</option>`).join('');
    if (estado.empresaId) $('#nu-empresa').value = estado.empresaId;
    const t = $('#tabla-usuarios');
    const lista = (await intentar(() => db.rpc('usuarios_jornal', {}))) || [];
    t.innerHTML = `<thead><tr><th>Usuario</th><th>Rol</th><th>Empresas</th><th>Estado</th><th></th></tr></thead><tbody>${
      lista.map((u) => `<tr>
        <td><strong class="mono">${esc(U.mostrar(u.usuario))}</strong><span class="sub">${esc(u.nombre && u.nombre !== u.usuario ? u.nombre : '')}</span></td>
        <td><select class="sel-rol" data-id="${u.usuario_id}" aria-label="Rol de ${esc(u.usuario)}" ${u.usuario_id === estado.perfil.id ? 'disabled' : ''}>${Object.entries(ROLES_TXT).map(([k, v]) => `<option value="${k}" ${k === u.rol ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td>${u.rol === 'cliente'
          ? ((u.empresas || []).map((e) => `<div class="permiso-emp"><span class="chip">${esc(e.nombre)} <button class="quitar-chip" type="button" data-quitar="${e.id}" data-usuario="${u.usuario_id}" aria-label="Quitar ${esc(e.nombre)}">×</button></span>
              <span class="sub">${e.acceso === 'lider' ? `<b>Líder</b> · solo horarios${e.areas && e.areas.length ? ' de ' + esc(e.areas.join(', ')) : ''}` : 'Acceso completo'} · ${e.edita_horarios ? '<b>edita horarios</b>' : 'no edita horarios'}</span>
              <button class="btn btn-mini" type="button" data-permisos="${e.id}" data-usuario="${u.usuario_id}">Permisos</button></div>`).join('') || '<span class="tenue">Sin empresa: no ve nada</span>')
          : '<span class="tenue">Todas</span>'}</td>
        <td>${u.debe_cambiar ? '<span class="chip chip-aviso">Contraseña temporal</span>' : '<span class="chip chip-ok">Activo</span>'}${u.ultimo_ingreso ? `<span class="sub">último ingreso ${new Date(u.ultimo_ingreso).toLocaleDateString('es-CO')}</span>` : '<span class="sub">no ha entrado</span>'}</td>
        <td class="acciones-fila">${u.rol === 'cliente' ? `<button class="btn btn-mini" type="button" data-asignar="${u.usuario_id}">Asignar empresa</button>` : ''}
          <button class="btn btn-mini" type="button" data-clave="${u.usuario_id}" data-nombre="${esc(U.mostrar(u.usuario))}">Restablecer contraseña</button>
          ${u.usuario_id !== estado.perfil.id ? `<button class="btn btn-mini btn-peligro" type="button" data-eliminar="${u.usuario_id}" data-nombre="${esc(U.mostrar(u.usuario))}">Eliminar</button>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="5" class="tenue">Todavía no hay usuarios.</td></tr>'}</tbody>`;
    t.querySelectorAll('.sel-rol').forEach((sel) => sel.addEventListener('change', async () => {
      const ok = await intentar(() => db.rpc('cambiar_rol_usuario', { p_usuario: sel.dataset.id, p_rol: sel.value }));
      if (ok) aviso('Rol actualizado'); pintarUsuarios();
    }));
    t.querySelectorAll('[data-quitar]').forEach((b) => b.addEventListener('click', async () => {
      await intentar(() => db.rpc('quitar_usuario_empresa', { p_usuario: b.dataset.usuario, p_empresa: b.dataset.quitar }));
      aviso('Empresa retirada'); pintarUsuarios();
    }));
    t.querySelectorAll('[data-permisos]').forEach((b) => b.addEventListener('click', () => {
      const u = lista.find((x) => x.usuario_id === b.dataset.usuario);
      const e = (u.empresas || []).find((x) => x.id === b.dataset.permisos) || {};
      abrirPermisos({ usuario_id: u.usuario_id, nombre: U.mostrar(u.usuario), empresa_id: e.id, empresa: e.nombre, acceso: e.acceso, edita: e.edita_horarios, areas: e.areas, gestiona: e.gestiona_usuarios });
    }));
    t.querySelectorAll('[data-asignar]').forEach((b) => b.addEventListener('click', () => abrirDialogo({
      titulo: 'Asignar empresa',
      campos: [{ nombre: 'empresa', etiqueta: 'Empresa', tipo: 'select', ancho: true, opciones: estado.empresas.map((e) => [e.id, e.nombre]) }],
      textoGuardar: 'Asignar',
      alGuardar: async (d) => { await db.rpc('asignar_empresa_usuario', { p_usuario: b.dataset.asignar, p_empresa: d.empresa }); aviso('Empresa asignada'); pintarUsuarios(); },
    })));
    t.querySelectorAll('[data-clave]').forEach((b) => b.addEventListener('click', () => abrirDialogo({
      titulo: `Restablecer contraseña · ${b.dataset.nombre}`,
      campos: [
        { tipo: 'texto', html: '<p class="ancho nota">Pon una contraseña temporal y dásela a la persona. Al entrar, Jornal le pedirá cambiarla.</p>' },
        { nombre: 'clave', etiqueta: 'Contraseña temporal (mínimo 10 caracteres, con letras y números)', requerido: true, ancho: true },
      ],
      textoGuardar: 'Restablecer',
      alGuardar: async (d) => { await db.gestionarUsuarios({ accion: 'clave', usuario_id: b.dataset.clave, clave: d.clave }); aviso('Contraseña temporal asignada'); pintarUsuarios(); },
    })));
    t.querySelectorAll('[data-eliminar]').forEach((b) => b.addEventListener('click', () => abrirDialogo({
      titulo: `Eliminar usuario · ${b.dataset.nombre}`,
      campos: [{ tipo: 'texto', html: `<p class="ancho">El usuario <strong>${esc(b.dataset.nombre)}</strong> ya no podrá entrar a Jornal. Los datos de las empresas no se borran.</p>` }],
      textoGuardar: 'Eliminar usuario',
      alGuardar: async () => { await db.gestionarUsuarios({ accion: 'eliminar', usuario_id: b.dataset.eliminar }); aviso('Usuario eliminado'); pintarUsuarios(); },
    })));
  }
  // Diálogo de permisos de un usuario en una empresa (lo usan el administrador y Talento Humano)
  function abrirPermisos(x, despues) {
    const emp = estado.empresas.find((e) => e.id === x.empresa_id) || {};
    const areasEmp = [...new Set([...(emp.areas && emp.areas.length ? emp.areas : AREAS_BASE)])];
    const marcadas = new Set(x.areas || []);
    abrirDialogo({
      titulo: `Permisos de ${x.nombre}${x.empresa ? ' en ' + x.empresa : ''}`,
      textoGuardar: 'Guardar permisos',
      campos: [
        { nombre: 'acceso', etiqueta: 'Qué puede ver', tipo: 'select', ancho: true, opciones: [['lider', 'Líder: solo Horarios, sin salarios ni nómina'], ['completo', 'Acceso completo: nómina, reporte, empleados y horarios']] },
        { nombre: 'edita', etiqueta: 'Edita horarios (puede programar y cambiar turnos)', tipo: 'check', ancho: true },
        { tipo: 'texto', html: `<div class="ancho"><label>Áreas que maneja</label><p class="nota">Si no marcas ninguna, ve y edita todas las áreas.</p><div class="areas-check">${areasEmp.map((a) => `<label class="check"><input type="checkbox" data-area-perm value="${esc(a)}" ${marcadas.has(a) ? 'checked' : ''}> ${esc(a)}</label>`).join('')}</div></div>` },
        ...(esAdmin() ? [{ nombre: 'gestiona', etiqueta: 'Administra los usuarios de esta empresa (crear usuarios y dar estos permisos). Solo con acceso completo.', tipo: 'check', ancho: true }] : []),
      ],
      valores: { acceso: x.acceso || 'lider', edita: !!x.edita, gestiona: !!x.gestiona },
      alGuardar: async (d) => {
        const areas = [...$('#dialogo-campos').querySelectorAll('[data-area-perm]:checked')].map((c) => c.value);
        await db.rpc('permisos_usuario_empresa', { p_usuario: x.usuario_id, p_empresa: x.empresa_id, p_acceso: d.acceso, p_edita: !!d.edita, p_areas: areas, p_gestiona: esAdmin() ? !!d.gestiona : null });
        aviso('Permisos guardados'); (despues || pintarUsuarios)();
      },
    });
  }
  // Talento Humano: usuarios de su empresa
  async function pintarUsuariosEmpresa() {
    const t = $('#tabla-usuarios');
    const emp = empresaActual() || {};
    const lista = (await intentar(() => db.rpc('usuarios_mi_empresa', { p_empresa: estado.empresaId }))) || [];
    const ve = (u) => u.acceso === 'lider' ? `<b>Líder</b> · solo horarios${u.areas && u.areas.length ? ' de ' + esc(u.areas.join(', ')) : ' (todas las áreas)'}` : 'Acceso completo';
    t.innerHTML = `<thead><tr><th>Usuario</th><th>Qué ve</th><th>Horarios</th><th>Estado</th><th></th></tr></thead><tbody>${
      lista.map((u) => `<tr>
        <td><strong class="mono">${esc(U.mostrar(u.usuario))}</strong><span class="sub">${esc(u.nombre && u.nombre !== u.usuario ? u.nombre : '')}</span></td>
        <td>${ve(u)}${u.gestiona_usuarios ? '<span class="sub">Administra usuarios</span>' : ''}</td>
        <td>${u.edita_horarios ? '<span class="chip chip-ok">Edita</span>' : '<span class="chip">Solo ve</span>'}</td>
        <td>${u.debe_cambiar ? '<span class="chip chip-aviso">Contraseña temporal</span>' : '<span class="chip chip-ok">Activo</span>'}${u.ultimo_ingreso ? `<span class="sub">último ingreso ${new Date(u.ultimo_ingreso).toLocaleDateString('es-CO')}</span>` : '<span class="sub">no ha entrado</span>'}</td>
        <td class="acciones-fila">${u.editable ? `<button class="btn btn-mini btn-primario" type="button" data-perm-emp="${u.usuario_id}">Permisos</button>
          <button class="btn btn-mini" type="button" data-clave="${u.usuario_id}" data-nombre="${esc(U.mostrar(u.usuario))}">Restablecer contraseña</button>
          <button class="btn btn-mini btn-peligro" type="button" data-eliminar="${u.usuario_id}" data-nombre="${esc(U.mostrar(u.usuario))}">Eliminar</button>` : '<span class="tenue">—</span>'}</td></tr>`).join('')
      || '<tr><td colspan="5" class="tenue">Todavía no hay usuarios.</td></tr>'}</tbody>`;
    ($('#usuarios-ayuda').innerHTML = `Usuarios de <b>${esc(emp.nombre || '')}</b>. Crea un usuario para cada líder (por ejemplo «rafael.cocina») con una contraseña temporal; al entrar, Jornal le pide cambiarla. Luego en <b>Permisos</b> elige qué ve, si edita horarios y qué áreas maneja.`);
    t.querySelectorAll('[data-perm-emp]').forEach((b) => b.addEventListener('click', () => {
      const u = lista.find((x) => x.usuario_id === b.dataset.permEmp);
      abrirPermisos({ usuario_id: u.usuario_id, nombre: U.mostrar(u.usuario), empresa_id: estado.empresaId, acceso: u.acceso, edita: u.edita_horarios, areas: u.areas });
    }));
    t.querySelectorAll('[data-clave]').forEach((b) => b.addEventListener('click', () => abrirDialogo({
      titulo: `Restablecer contraseña · ${b.dataset.nombre}`,
      campos: [
        { tipo: 'texto', html: '<p class="ancho nota">Pon una contraseña temporal y dásela a la persona. Al entrar, Jornal le pedirá cambiarla.</p>' },
        { nombre: 'clave', etiqueta: 'Contraseña temporal (mínimo 10 caracteres, con letras y números)', requerido: true, ancho: true },
      ],
      textoGuardar: 'Restablecer',
      alGuardar: async (d) => { await db.gestionarUsuarios({ accion: 'clave', usuario_id: b.dataset.clave, clave: d.clave, empresa_id: estado.empresaId }); aviso('Contraseña temporal asignada'); pintarUsuarios(); },
    })));
    t.querySelectorAll('[data-eliminar]').forEach((b) => b.addEventListener('click', () => abrirDialogo({
      titulo: `Eliminar usuario · ${b.dataset.nombre}`,
      campos: [{ tipo: 'texto', html: `<p class="ancho">El usuario <strong>${esc(b.dataset.nombre)}</strong> ya no podrá entrar a Jornal. Los horarios y demás datos no se borran.</p>` }],
      textoGuardar: 'Eliminar usuario',
      alGuardar: async () => { await db.gestionarUsuarios({ accion: 'eliminar', usuario_id: b.dataset.eliminar, empresa_id: estado.empresaId }); aviso('Usuario eliminado'); pintarUsuarios(); },
    })));
  }
  $('#form-usuario').addEventListener('submit', (ev) => {
    ev.preventDefault();
    intentar(async () => {
      const btn = $('#btn-crear-usuario'); btn.disabled = true; btn.textContent = 'Creando…';
      try {
        const rol = esAdmin() ? $('#nu-rol').value : 'cliente', empresa_id = esAdmin() ? ($('#nu-empresa').value || null) : estado.empresaId;
        if (rol === 'cliente' && !empresa_id) { aviso('Elige la empresa a la que pertenece este usuario.'); return; }
        const clave = $('#nu-clave').value;
        if (!claveFuerte(clave)) { aviso('La contraseña temporal debe tener al menos 10 caracteres, con letras y números.'); return; }
        const nombre = $('#nu-nombre').value.trim() || $('#nu-usuario').value.trim();
        const r = await db.gestionarUsuarios({ accion: 'crear', usuario: $('#nu-usuario').value.trim(), nombre: $('#nu-nombre').value.trim() || undefined, clave, rol, empresa_id, ...(esAdmin() ? {} : { acceso: 'lider', edita_horarios: false }) });
        aviso(`Usuario "${r.usuario}" creado. Entra con ese usuario y la contraseña temporal.`);
        ['#nu-usuario', '#nu-nombre', '#nu-clave'].forEach((id) => { $(id).value = ''; });
        await pintarUsuarios();
        // Talento Humano: de una vez elige sus permisos
        if (!esAdmin() && r.usuario_id) abrirPermisos({ usuario_id: r.usuario_id, nombre: r.usuario || nombre, empresa_id: estado.empresaId, acceso: 'lider', edita: true, areas: [] });
      } finally { btn.disabled = false; btn.textContent = 'Crear usuario'; }
    });
  });

  // ------------------------------------------------------------------
  // Novedades
  // ------------------------------------------------------------------
  const TIPOS_NOVEDAD = [['bonificacion_salarial', 'Bonificación salarial'], ['bonificacion_no_salarial', 'Bonificación no salarial'], ['descuento', 'Descuento'], ['prestamo', 'Cuota de préstamo'], ['incapacidad', 'Incapacidad (días)'], ['licencia_no_remunerada', 'Licencia no remunerada (días)'], ['vacaciones', 'Vacaciones (días)']];
  const nombreTipo = (t) => (TIPOS_NOVEDAD.find((x) => x[0] === t) || [, t])[1];
  async function pintarNovedades() {
    const t = $('#tabla-novedades');
    if (!estado.empresaId) { t.innerHTML = ''; return; }
    await intentar(async () => {
      const lista = await db.listar('novedades', { eq: { empresa_id: estado.empresaId }, order: 'fecha', asc: false });
      t.innerHTML = `<thead><tr><th>Fecha</th><th>Empleado</th><th>Tipo</th><th class="num">Valor</th><th class="num">Días</th><th>Detalle</th></tr></thead><tbody>${
        lista.map((n) => `<tr class="clic" data-id="${n.id}"><td class="mono">${esc(n.fecha)}</td><td>${esc(nombreEmpleado(estado.empleados.find((e) => e.id === n.empleado_id)))}</td><td>${esc(nombreTipo(n.tipo))}</td><td class="num">${+n.valor ? $f(n.valor) : ''}</td><td class="num">${+n.dias || ''}</td><td>${esc(n.descripcion || '')}</td></tr>`).join('')
        || '<tr><td colspan="6" class="tenue">Sin novedades registradas.</td></tr>'}</tbody>`;
      t.querySelectorAll('tr.clic').forEach((tr) => tr.addEventListener('click', () => editarNovedad(lista.find((n) => n.id == tr.dataset.id))));
    });
  }
  function editarNovedad(nov) {
    abrirDialogo({
      titulo: nov ? 'Editar novedad' : 'Nueva novedad',
      campos: [
        { nombre: 'empleado_id', etiqueta: 'Empleado', tipo: 'select', opciones: estado.empleados.map((e) => [e.id, nombreEmpleado(e)]), ancho: true },
        { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'select', opciones: TIPOS_NOVEDAD },
        { nombre: 'fecha', etiqueta: 'Fecha', tipo: 'date', requerido: true },
        { nombre: 'valor', etiqueta: 'Valor (pesos)', tipo: 'number', defecto: 0, paso: '1' },
        { nombre: 'dias', etiqueta: 'Días', tipo: 'number', defecto: 0, paso: '0.5' },
        { nombre: 'descripcion', etiqueta: 'Descripción', ancho: true },
      ],
      valores: nov || {},
      alGuardar: async (d) => {
        d.valor = d.valor || 0; d.dias = d.dias || 0;
        if (nov) await db.actualizar('novedades', nov.id, d); else await db.insertar('novedades', [{ ...d, empresa_id: estado.empresaId }]);
        aviso('Novedad guardada'); invalidarDatos(); pintarNovedades();
      },
      alEliminar: nov ? async () => { await db.eliminar('novedades', nov.id); aviso('Novedad eliminada'); invalidarDatos(); pintarNovedades(); } : null,
    });
  }
  $('#btn-nueva-novedad').addEventListener('click', () => { if (!estado.empleados.length) { aviso('Agrega primero empleados.'); return; } editarNovedad(null); });

  // ------------------------------------------------------------------
  // Parámetros legales y festivos
  // ------------------------------------------------------------------
  const pct = (v) => `${Math.round(+v * 1000) / 10} %`;
  function pintarParametros() {
    const t = $('#tabla-parametros');
    const hoy = C.isoDia(new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())));
    let vigente = null; try { vigente = C.parametroVigente(estado.parametros, hoy).vigente_desde; } catch (e) { /* sin parámetros */ }
    t.innerHTML = `<thead><tr><th>Rige desde</th><th class="num">SMMLV</th><th class="num">Aux. transporte</th><th class="num">Jornada</th><th>Nocturno</th><th class="num">Rec. nocturno</th><th class="num">Dominical</th><th class="num">Extra diurna</th><th class="num">Extra nocturna</th><th>Norma</th></tr></thead><tbody>${
      estado.parametros.map((p) => `<tr class="${estado.perfil.rol === 'admin' ? 'clic' : ''}" data-id="${p.id}"><td class="mono">${p.vigente_desde} ${p.vigente_desde === vigente ? '<span class="chip chip-ok">Vigente</span>' : ''}</td><td class="num">${$f(p.smmlv)}</td><td class="num">${$f(p.auxilio_transporte)}</td><td class="num">${+p.jornada_semanal} h</td><td class="mono">${String(p.inicio_nocturno || '19:00').slice(0, 5)}–${String(p.fin_nocturno || '06:00').slice(0, 5)}</td><td class="num">${pct(p.recargo_nocturno)}</td><td class="num">${pct(p.recargo_dominical)}</td><td class="num">${pct(p.extra_diurna)}</td><td class="num">${pct(p.extra_nocturna)}</td><td class="tenue">${esc(p.norma || '')}</td></tr>`).join('')
    }</tbody>`;
    if (estado.perfil.rol === 'admin') t.querySelectorAll('tr.clic').forEach((tr) => tr.addEventListener('click', () => editarParametro(estado.parametros.find((p) => String(p.id) === tr.dataset.id))));
    const anio = new Date().getFullYear();
    const fest = C.festivosColombia(anio);
    $('#lista-festivos').innerHTML = Object.entries(fest).sort().map(([f, n]) => `<div><span class="mono">${fechaLarga(f)}</span><span>${esc(n)}</span></div>`).join('');
    document.querySelector('#vista-parametros h3').textContent = `Festivos ${anio}`;
  }
  function editarParametro(p) {
    if (estado.perfil.rol !== 'admin') { aviso('Solo un administrador puede cambiar parámetros legales.'); return; }
    const base = p || estado.parametros[estado.parametros.length - 1] || {};
    abrirDialogo({
      titulo: p ? 'Editar vigencia' : 'Nueva vigencia',
      campos: [
        ...(p ? [] : [{ tipo: 'texto', html: '<p class="ancho nota">Se copian los valores de la última vigencia. Cambia solo lo que cambió.</p>' }]),
        { nombre: 'vigente_desde', etiqueta: 'Rige desde', tipo: 'date', requerido: true },
        { nombre: 'smmlv', etiqueta: 'Salario mínimo', tipo: 'number', requerido: true, paso: '1' },
        { nombre: 'auxilio_transporte', etiqueta: 'Auxilio de transporte', tipo: 'number', requerido: true, paso: '1' },
        { nombre: 'jornada_semanal', etiqueta: 'Jornada semanal (horas)', tipo: 'number', requerido: true, paso: '0.5' },
        { nombre: 'inicio_nocturno', etiqueta: 'Inicio jornada nocturna', tipo: 'time', defecto: '19:00' },
        { nombre: 'fin_nocturno', etiqueta: 'Fin jornada nocturna', tipo: 'time', defecto: '06:00' },
        { nombre: 'recargo_nocturno', etiqueta: 'Recargo nocturno (0,35 = 35 %)', tipo: 'number', paso: '0.01' },
        { nombre: 'recargo_dominical', etiqueta: 'Recargo dominical/festivo', tipo: 'number', paso: '0.01' },
        { nombre: 'extra_diurna', etiqueta: 'Recargo extra diurna', tipo: 'number', paso: '0.01' },
        { nombre: 'extra_nocturna', etiqueta: 'Recargo extra nocturna', tipo: 'number', paso: '0.01' },
        { nombre: 'norma', etiqueta: 'Norma que lo fija', ancho: true },
      ],
      valores: p ? { ...p, inicio_nocturno: String(p.inicio_nocturno || '').slice(0, 5), fin_nocturno: String(p.fin_nocturno || '').slice(0, 5) }
                 : { ...base, vigente_desde: '', norma: '', inicio_nocturno: String(base.inicio_nocturno || '19:00').slice(0, 5), fin_nocturno: String(base.fin_nocturno || '06:00').slice(0, 5) },
      alGuardar: async (d) => {
        if (p) await db.actualizar('parametros_legales', p.id, d); else await db.insertar('parametros_legales', [d]);
        estado.parametros = await db.listar('parametros_legales', { order: 'vigente_desde' });
        aviso('Parámetros guardados'); invalidarDatos(); pintarParametros();
      },
      alEliminar: p ? async () => { await db.eliminar('parametros_legales', p.id); estado.parametros = await db.listar('parametros_legales', { order: 'vigente_desde' }); pintarParametros(); } : null,
    });
  }
  $('#btn-nuevo-parametro').addEventListener('click', () => editarParametro(null));

  // ------------------------------------------------------------------
  // Cierre de sesión por inactividad (30 minutos sin tocar la app)
  // ------------------------------------------------------------------
  const MIN_INACTIVIDAD = 30;
  let ultimaActividad = Date.now();
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { ultimaActividad = Date.now(); }, { passive: true, capture: true }));
  setInterval(async () => {
    if (db.demo || $('#app').hidden) return;
    if (Date.now() - ultimaActividad > MIN_INACTIVIDAD * 60000) { await db.salir(); location.reload(); }
  }, 60000);

  iniciar().catch((e) => { console.error(e); aviso('Error al iniciar: ' + e.message); });
})();
