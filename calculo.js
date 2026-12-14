/* =====================================================================
   JORNAL · Motor de cálculo de nómina colombiana
   - Festivos de Colombia (Ley 51 de 1983 "Emiliani" + Semana Santa)
   - Lectura de archivos de biométricos (ZKTeco attlog.dat, CSV, TXT)
   - Emparejamiento de marcaciones entrada/salida
   - Clasificación de horas: ordinarias, recargos y extras (Ley 2466/2025)
   - Liquidación del periodo: devengos, deducciones, aportes y provisiones

   Todas las fechas se manejan como "hora local sin zona" (la hora del
   reloj biométrico). Internamente se usan Date en UTC solo como
   contenedor, para que el resultado no dependa de la zona del navegador.
   Funciona igual en el navegador (window.JornalCalc) y en Node.
   ===================================================================== */
(function (raiz) {
  'use strict';

  // ------------------------------------------------------------------
  // Utilidades de fecha
  // ------------------------------------------------------------------
  const DIA_MS = 86400000;
  const pad = (n) => String(n).padStart(2, '0');

  function aFecha(texto) {
    // 'YYYY-MM-DD' o 'YYYY-MM-DD HH:MM[:SS]' o 'YYYY-MM-DDTHH:MM…'
    const m = String(texto).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) throw new Error('Fecha inválida: ' + texto);
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
  }
  const isoDia = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const isoHora = (d) => `${isoDia(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  const sumarDias = (d, n) => new Date(d.getTime() + n * DIA_MS);
  const redondear = (v) => Math.round(Math.round(v * 1000) / 1000); // evita 124547,4999… por error de coma flotante

  // ------------------------------------------------------------------
  // Festivos de Colombia
  // ------------------------------------------------------------------
  function domingoPascua(anio) {
    // Algoritmo de Meeus/Jones/Butcher
    const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(anio, mes - 1, dia));
  }
  const alLunes = (d) => { const w = d.getUTCDay(); return w === 1 ? d : sumarDias(d, (8 - w) % 7); };

  const cacheFestivos = {};
  function festivosColombia(anio) {
    if (cacheFestivos[anio]) return cacheFestivos[anio];
    const f = (m, d) => new Date(Date.UTC(anio, m - 1, d));
    const p = domingoPascua(anio);
    const lista = [
      [f(1, 1), 'Año Nuevo'],
      [alLunes(f(1, 6)), 'Reyes Magos'],
      [alLunes(f(3, 19)), 'San José'],
      [sumarDias(p, -3), 'Jueves Santo'],
      [sumarDias(p, -2), 'Viernes Santo'],
      [f(5, 1), 'Día del Trabajo'],
      [alLunes(sumarDias(p, 39)), 'Ascensión del Señor'],
      [alLunes(sumarDias(p, 60)), 'Corpus Christi'],
      [alLunes(sumarDias(p, 68)), 'Sagrado Corazón'],
      [alLunes(f(6, 29)), 'San Pedro y San Pablo'],
      [f(7, 20), 'Independencia'],
      [f(8, 7), 'Batalla de Boyacá'],
      [alLunes(f(8, 15)), 'Asunción de la Virgen'],
      [alLunes(f(10, 12)), 'Día de la Raza'],
      [alLunes(f(11, 1)), 'Todos los Santos'],
      [alLunes(f(11, 11)), 'Independencia de Cartagena'],
      [f(12, 8), 'Inmaculada Concepción'],
      [f(12, 25), 'Navidad'],
    ];
    const mapa = {};
    lista.forEach(([d, n]) => { mapa[isoDia(d)] = n; });
    return (cacheFestivos[anio] = mapa);
  }
  const nombreFestivo = (iso) => festivosColombia(+iso.slice(0, 4))[iso] || null;
  const esDominicalOFestivo = (iso) => aFecha(iso).getUTCDay() === 0 || !!nombreFestivo(iso);

  // ------------------------------------------------------------------
  // Parámetros legales vigentes para una fecha
  // ------------------------------------------------------------------
  function parametroVigente(parametros, iso) {
    const ordenados = [...parametros].sort((a, b) => a.vigente_desde.localeCompare(b.vigente_desde));
    let vigente = null;
    for (const p of ordenados) if (p.vigente_desde <= iso) vigente = p;
    if (!vigente) throw new Error('No hay parámetros legales vigentes para ' + iso);
    return normalizarParametro(vigente);
  }
  function normalizarParametro(p) {
    const minutos = (t) => { const [h, m] = String(t || '00:00').split(':'); return +h * 60 + +m; };
    return {
      ...p,
      smmlv: +p.smmlv, auxilio_transporte: +p.auxilio_transporte, jornada_semanal: +p.jornada_semanal,
      recargo_nocturno: +p.recargo_nocturno, recargo_dominical: +p.recargo_dominical,
      extra_diurna: +p.extra_diurna, extra_nocturna: +p.extra_nocturna,
      _iniNoc: minutos(p.inicio_nocturno || '19:00'), _finNoc: minutos(p.fin_nocturno || '06:00'),
    };
  }

  // ------------------------------------------------------------------
  // Lectura de archivos del biométrico
  //   Soporta:
  //   - ZKTeco attlog.dat:  "   12\t2026-09-01 07:58:12\t1\t0\t1\t0"
  //   - CSV/TXT exportados: "12;Juan Pérez;01/09/2026 07:58"
  //   - Fecha y hora en columnas separadas, con o sin AM/PM
  //   Devuelve { registros: [{codigo, fecha_hora}], errores: [texto] }
  // ------------------------------------------------------------------
  function leerArchivoBiometrico(texto) {
    const registros = [], errores = [];
    const lineas = String(texto).replace(/^﻿/, '').split(/\r?\n/);
    const reIso = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/;
    const reLat = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/;
    const reHora = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([aApP]\.?\s?[mM]\.?)?/;
    let colId = -1;

    lineas.forEach((linea, n) => {
      if (!linea.trim()) return;
      const campos = linea.split(/\t|;|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, '').trim());
      let fecha = null, resto = linea;
      let m = linea.match(reIso);
      if (m) { fecha = [+m[1], +m[2], +m[3]]; }
      else if ((m = linea.match(reLat))) { fecha = [+m[3], +m[2], +m[1]]; }  // dd/mm/aaaa (formato Colombia)

      if (!fecha) {
        // Encabezado: buscar la columna del código del empleado
        const i = campos.findIndex((c) => /^(ac-?no\.?|no\.?|id|user ?id|c[oó]digo|enroll ?(number|id)|n[uú]mero|pin)$/i.test(c));
        if (i >= 0) colId = i;
        else if (n > 0) errores.push(`Línea ${n + 1}: no se encontró fecha`);
        return;
      }
      resto = linea.slice(m.index + m[0].length);
      const h = resto.match(reHora);
      if (!h) { errores.push(`Línea ${n + 1}: no se encontró la hora`); return; }
      let hora = +h[1];
      const ampm = (h[4] || '').toLowerCase();
      if (ampm.startsWith('p') && hora < 12) hora += 12;
      if (ampm.startsWith('a') && hora === 12) hora = 0;

      let codigo = colId >= 0 ? campos[colId] : null;
      if (!codigo) {
        // primer campo que no sea parte de la fecha/hora y sea un identificador
        codigo = campos.find((c) => c && !reIso.test(c) && !reLat.test(c) && !reHora.test(c) && /^[A-Za-z0-9-]{1,20}$/.test(c));
      }
      if (!codigo) { errores.push(`Línea ${n + 1}: no se encontró el código del empleado`); return; }
      const [a, me, d] = fecha;
      if (me < 1 || me > 12 || d < 1 || d > 31 || hora > 23) { errores.push(`Línea ${n + 1}: fecha u hora fuera de rango`); return; }
      registros.push({
        codigo: String(codigo).replace(/^0+(?=\d)/, ''),
        fecha_hora: `${a}-${pad(me)}-${pad(d)} ${pad(hora)}:${h[2]}:${h[3] || '00'}`,
      });
    });
    return { registros, errores };
  }

  // ------------------------------------------------------------------
  // Lectura de tablas del biométrico (.xls / .xlsx / .csv con encabezados)
  //   Ej. "TransactionsReport.xls" de ZKTeco/ZKBioTime:
  //   | ID | Nombre | Fecha / Hora | Estado (Entrada/Salida) | Tipo de Registro |
  //   Recibe un arreglo de filas (cada fila un arreglo de celdas).
  //   Devuelve { registros: [{codigo, nombre, fecha_hora, tipo}], errores, columnas }
  // ------------------------------------------------------------------
  const norm = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  function detectarColumnas(fila) {
    const c = fila.map(norm);
    const buscar = (re) => c.findIndex((x) => re.test(x));
    const col = {
      id: buscar(/^(id|ac-?no\.?|no\.?|user ?id|c[o]digo|codigo|enroll ?(number|id)|numero|pin|id de usuario|id empleado|id del empleado|id de empleado|employee ?(id|no\.?)|person ?id|no\. de empleado|numero de empleado)$/),
      nombre: buscar(/^(nombre|name|nombres|empleado|nombre completo|person ?name|nombre de la persona)$/),
      fechaHora: buscar(/^(fecha ?\/ ?hora|fecha y hora|date ?\/ ?time|datetime|time|fecha hora|marcacion|hora de marcacion|event ?time|authentication ?time|hora del evento|tiempo)$/),
      fecha: buscar(/^(fecha|date)$/),
      hora: buscar(/^(hora|time|hora de registro)$/),
      tipo: buscar(/^(estado|state|tipo|status|check ?type|tipo de marcacion|entrada\/salida|e\/s|attendance ?status|estado de asistencia)$/),
      evento: buscar(/^(event ?types?|tipo de evento|tipos de evento|evento|authentication ?result|resultado)$/),
    };
    const valido = col.id >= 0 && (col.fechaHora >= 0 || (col.fecha >= 0 && col.hora >= 0));
    return valido ? col : null;
  }
  function textoAFechaHora(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number' && v > 20000) {                  // número de serie de Excel
      const ms = Math.round((v - 25569) * 86400000);
      const d = new Date(ms);
      return `${isoDia(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    }
    if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())} ${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}`;
    const t = String(v).trim();
    let m, a, me, d;
    if ((m = t.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) { a = +m[1]; me = +m[2]; d = +m[3]; }
    else if ((m = t.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) { a = +m[3]; me = +m[2]; d = +m[1]; }   // dd/mm/aaaa
    else return null;
    const h = t.slice(m.index + m[0].length).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([aApP]\.?\s?[mM]\.?)?/);
    let hora = h ? +h[1] : 0;
    const ampm = h ? (h[4] || '').toLowerCase() : '';
    if (ampm.startsWith('p') && hora < 12) hora += 12;
    if (ampm.startsWith('a') && hora === 12) hora = 0;
    if (me < 1 || me > 12 || d < 1 || d > 31 || hora > 23) return null;
    return `${a}-${pad(me)}-${pad(d)} ${pad(hora)}:${h ? h[2] : '00'}:${h && h[3] ? h[3] : '00'}`;
  }
  function tipoMarcacion(v) {
    const t = norm(v);
    if (!t) return null;
    if (/^(entrada|in|check ?in|c\/in|ingreso|e|0|break ?in|overtime ?in|regreso)$/.test(t)) return 'entrada';
    if (/^(salida|out|check ?out|c\/out|egreso|s|1|break ?out|overtime ?out)$/.test(t)) return 'salida';
    return null;
  }
  function leerFilasBiometrico(filas) {
    const registros = [], errores = [];
    let col = null, filaEnc = -1;
    for (let i = 0; i < Math.min(filas.length, 30) && !col; i++) { col = detectarColumnas(filas[i] || []); if (col) filaEnc = i; }
    if (!col) return { registros, errores: ['No se encontraron las columnas de código y fecha/hora en el archivo'], columnas: null };
    for (let i = filaEnc + 1; i < filas.length; i++) {
      const f = filas[i] || [];
      const codigo = String(f[col.id] ?? '').trim().replace(/\.0+$/, '').replace(/^0+(?=\d)/, '');
      if (!codigo || !/[0-9a-z]/i.test(codigo)) continue;      // filas de pie de página / vacías / eventos de la puerta ("--")
      // Hikvision: solo cuentan las autenticaciones exitosas (no "Door Locked" ni intentos fallidos)
      if (col.evento >= 0) {
        const ev = norm(f[col.evento]);
        if (ev && (/fail|fall|deni|no coincide|mismatch|invalid|inval|timeout|door|puerta|alarm/.test(ev) || !/authent|autentic|verif|pass|valid|aprob|exito|check|asist/.test(ev))) continue;
      }
      let fh = col.fechaHora >= 0 ? textoAFechaHora(f[col.fechaHora]) : null;
      if (!fh && col.fecha >= 0) {
        const fecha = textoAFechaHora(f[col.fecha]);
        const hora = String(f[col.hora] ?? '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        if (fecha && hora) fh = `${fecha.slice(0, 10)} ${pad(+hora[1])}:${hora[2]}:${hora[3] || '00'}`;
      }
      if (!fh) { errores.push(`Fila ${i + 1}: fecha u hora no válida`); continue; }
      registros.push({
        codigo,
        nombre: col.nombre >= 0 ? String(f[col.nombre] ?? '').replace(/\s+/g, ' ').trim() : '',
        fecha_hora: fh,
        tipo: col.tipo >= 0 ? tipoMarcacion(f[col.tipo]) : null,
      });
    }
    return { registros, errores, columnas: col };
  }

  // ------------------------------------------------------------------
  // Emparejar marcaciones en turnos (entrada → salida)
  //   - Dobles marcaciones (menos de 5 min después de la anterior) se ignoran
  //   - Un turno no puede durar más de MAX_TURNO_H horas
  //   - Si el reloj indica Entrada/Salida se usa para validar:
  //       una "Salida" nunca abre un turno (queda como salida sin entrada);
  //       "Entrada → Entrada" el mismo día se acepta como turno pero con aviso
  //       (lo normal es que la persona oprimió la tecla equivocada)
  //   - El turno pertenece al día en que empezó (soporta turnos nocturnos)
  // ------------------------------------------------------------------
  const MAX_TURNO_H = 14;   // jornada máx. legal 10 h + margen; más que esto casi siempre es una marcación olvidada
  const DOBLE_MARCA_MIN = 5;
  function emparejarMarcaciones(marcaciones) {
    const ordenadas = marcaciones
      .filter((m) => !m.anulada)
      .map((m) => ({ f: aFecha(m.fecha_hora), tipo: m.tipo || null }))
      .sort((a, b) => a.f - b.f);
    const limpias = [];
    ordenadas.forEach((m) => {
      const ult = limpias[limpias.length - 1];
      if (!ult || m.f - ult.f >= DOBLE_MARCA_MIN * 60000) limpias.push(m);
    });

    const turnos = [], inconsistencias = [];
    let i = 0;
    while (i < limpias.length) {
      const a = limpias[i], b = limpias[i + 1];
      if (a.tipo === 'salida') {
        inconsistencias.push({ fecha: isoDia(a.f), hora: isoHora(a.f), motivo: 'Salida sin entrada (falta marcar la entrada)' });
        i += 1; continue;
      }
      if (b && b.f - a.f <= MAX_TURNO_H * 3600000) {
        const t = { fecha: isoDia(a.f), entrada: isoHora(a.f), salida: isoHora(b.f), minutos: Math.round((b.f - a.f) / 60000) };
        if (b.tipo === 'entrada') t.aviso = 'El reloj registró la salida como "Entrada"';
        turnos.push(t);
        i += 2;
      } else {
        inconsistencias.push({ fecha: isoDia(a.f), hora: isoHora(a.f), motivo: a.tipo === 'entrada' ? 'Entrada sin salida (falta marcar la salida)' : 'Marcación sin pareja (falta entrada o salida)' });
        i += 1;
      }
    }
    return { turnos, inconsistencias };
  }

  // ------------------------------------------------------------------
  // Clasificación de horas
  //   ORD  ordinaria diurna (va incluida en el salario)
  //   RN   recargo nocturno            RDF  recargo dominical/festivo diurno
  //   RNDF nocturno dominical/festivo
  //   HED  extra diurna                HEN  extra nocturna
  //   HEDDF extra diurna dom/fest      HENDF extra nocturna dom/fest
  // ------------------------------------------------------------------
  const EXTRAS_C = ['HED', 'HEN', 'HEDDF', 'HENDF'];
  const CONCEPTOS = {
    ORD:   { nombre: 'Horas ordinarias diurnas', corto: 'Ord.' },
    RN:    { nombre: 'Recargo nocturno', corto: 'RN' },
    RDF:   { nombre: 'Recargo dominical/festivo', corto: 'RDF' },
    RNDF:  { nombre: 'Recargo nocturno dominical/festivo', corto: 'RNDF' },
    HED:   { nombre: 'Hora extra diurna', corto: 'HED' },
    HEN:   { nombre: 'Hora extra nocturna', corto: 'HEN' },
    HEDDF: { nombre: 'Hora extra diurna dominical/festiva', corto: 'HEDDF' },
    HENDF: { nombre: 'Hora extra nocturna dominical/festiva', corto: 'HENDF' },
  };
  // Factor que se paga ADEMÁS del salario por cada hora del concepto.
  // extrasEnTiempo: la empresa compensa las horas extra con tiempo libre; de esas horas
  // solo se pagan los recargos (nocturno y dominical/festivo), no la hora ni el 25 %/75 %.
  // recargoUnico: política de la empresa que paga TODOS los recargos (nocturno, dominical,
  // festivo y sus combinaciones) con un mismo porcentaje, p. ej. 35 %.
  // rdPropio: % de la empresa para el domingo o el festivo de esa hora (si lo definió);
  // entonces la hora nocturna en domingo/festivo suma nocturno + ese %.
  function factorConcepto(c, p, extrasEnTiempo, recargoUnico = null, rdPropio = null) {
    const u = recargoUnico != null;
    const rn = u ? recargoUnico : p.recargo_nocturno;
    const rd = rdPropio != null ? rdPropio : u ? recargoUnico : p.recargo_dominical;
    const rnd = rdPropio != null ? rn + rdPropio : u ? recargoUnico : p.recargo_nocturno + p.recargo_dominical;
    if (extrasEnTiempo) {
      switch (c) {
        case 'HED': return 0;
        case 'HEN': return rn;
        case 'HEDDF': return rd;
        case 'HENDF': return rnd;
      }
    }
    switch (c) {
      case 'ORD': return 0;
      case 'RN': return rn;
      case 'RDF': return rd;
      case 'RNDF': return rnd;
      case 'HED': return 1 + p.extra_diurna;
      case 'HEN': return 1 + p.extra_nocturna;
      case 'HEDDF': return 1 + p.extra_diurna + rd;
      case 'HENDF': return 1 + p.extra_nocturna + rd;
    }
    return 0;
  }
  // Horas mensuales para el valor de la hora: jornada semanal × 30/6
  const horasMes = (p) => p.jornada_semanal * 5;

  // ------------------------------------------------------------------
  // Reglas propias de cada empresa (parámetros de la empresa)
  //   jornada_semanal: jornada pactada, nunca mayor que la legal
  //   recargo_unico:   mismo % para todos los recargos (null = los de ley)
  //   forma_pago:      mensual (salario fijo) · dia (jornal por día trabajado) · hora
  //   almuerzo_min:    minutos que se descuentan de turnos de más de almuerzo_desde_h horas
  // ------------------------------------------------------------------
  const FORMAS_PAGO = { mensual: 'Salario mensual fijo', dia: 'Por día trabajado (jornal)', hora: 'Por hora trabajada' };
  function reglasEmpresa(empresa) {
    const e = empresa || {};
    return {
      jornada: +e.jornada_semanal || null,
      recargoUnico: e.recargo_unico === null || e.recargo_unico === undefined || e.recargo_unico === '' ? null : +e.recargo_unico,
      extrasEnTiempo: !!e.extras_en_tiempo,
      // % propios de la empresa para domingo y festivo (pagados ADEMÁS del salario); vacío = recargo único o el de ley
      recargoDominical: e.recargo_dominical_emp === null || e.recargo_dominical_emp === undefined || e.recargo_dominical_emp === '' ? null : +e.recargo_dominical_emp,
      recargoFestivo: e.recargo_festivo_emp === null || e.recargo_festivo_emp === undefined || e.recargo_festivo_emp === '' ? null : +e.recargo_festivo_emp,
      formaPago: e.forma_pago || 'mensual',
      almuerzoMin: +e.almuerzo_min || 0,
      almuerzoDesde: (+e.almuerzo_desde_h || 6) * 60,
    };
  }
  const formaPagoDe = (empleado, empresa) => (empleado && FORMAS_PAGO[empleado.forma_pago] ? empleado.forma_pago : reglasEmpresa(empresa).formaPago);
  // Parámetro del día con la jornada pactada por la empresa (si es menor que la legal)
  function conJornada(p, reglas) { return reglas && reglas.jornada && reglas.jornada < p.jornada_semanal ? { ...p, jornada_semanal: reglas.jornada } : p; }
  // Valor de una hora ordinaria según cómo se le paga a la persona
  function valorHora(empleado, forma, p) {
    const s = +empleado.salario, dias = +empleado.dias_laborales_semana || 6;
    if (forma === 'hora') return s;
    if (forma === 'dia') return s / (p.jornada_semanal / dias);
    return s / horasMes(p);
  }

  function clasificarTurnos(turnos, empleado, parametros, extrasEnTiempo = false, empresa = null) {
    const reglas = { ...reglasEmpresa(empresa), extrasEnTiempo: extrasEnTiempo || reglasEmpresa(empresa).extrasEnTiempo };
    const forma = formaPagoDe(empleado, empresa);
    const porDia = {};                 // fecha → { minutos por concepto, valor }
    const minutosPorFecha = {};        // minutos trabajados acumulados por día del turno
    const integral = empleado.tipo_salario === 'integral';
    const diasSemana = +empleado.dias_laborales_semana || 6;

    const horas = {}, valores = {}, df = { dom: 0, fes: 0 };
    Object.keys(CONCEPTOS).forEach((c) => { horas[c] = 0; valores[c] = 0; });

    for (const t of turnos) {
      const p = conJornada(parametroVigente(parametros, t.fecha), reglas);
      const limiteDia = (p.jornada_semanal / diasSemana) * 60;     // minutos ordinarios por día
      const dia = (porDia[t.fecha] = porDia[t.fecha] || { fecha: t.fecha, turnos: [], minutos: {}, valor: 0, festivo: null, dominical: false });
      dia.turnos.push(`${t.entrada.slice(11, 16)}–${t.salida.slice(11, 16)}`);
      if (t.aviso) (dia.avisos = dia.avisos || []).push(`${t.salida.slice(11, 16)}: ${t.aviso}`);
      dia.dominical = aFecha(t.fecha).getUTCDay() === 0;
      dia.festivo = nombreFestivo(t.fecha);

      let cursor = aFecha(t.entrada);
      for (let k = 0; k < t.minutos; k++, cursor = new Date(cursor.getTime() + 60000)) {
        const isoMin = isoDia(cursor);
        const pm = conJornada(parametroVigente(parametros, isoMin), reglas);
        const minDelDia = cursor.getUTCHours() * 60 + cursor.getUTCMinutes();
        const nocturno = minDelDia >= pm._iniNoc || minDelDia < pm._finNoc;
        const domFest = esDominicalOFestivo(isoMin);
        const acumulado = (minutosPorFecha[t.fecha] = (minutosPorFecha[t.fecha] || 0) + 1);
        const extra = acumulado > limiteDia;
        let c;
        if (extra) c = nocturno ? (domFest ? 'HENDF' : 'HEN') : (domFest ? 'HEDDF' : 'HED');
        else c = nocturno ? (domFest ? 'RNDF' : 'RN') : (domFest ? 'RDF' : 'ORD');
        dia.minutos[c] = (dia.minutos[c] || 0) + 1;
        horas[c] += 1 / 60;
        // Dominical y festivo por separado (el festivo manda si cae en domingo)
        if (domFest) { const k = nombreFestivo(isoMin) ? 'fes' : 'dom'; dia.minDF = dia.minDF || { dom: 0, fes: 0 }; dia.minDF[k] += 1; df[k] += 1; }
        if (!integral) {
          // el valor de la hora depende de la jornada vigente ese día (44 h → 220 h/mes, 42 h → 210 h/mes)
          const rdPropio = domFest ? (nombreFestivo(isoMin) ? reglas.recargoFestivo : reglas.recargoDominical) : null;
          const v = (valorHora(empleado, forma, pm) / 60) * factorConcepto(c, pm, reglas.extrasEnTiempo, reglas.recargoUnico, rdPropio);
          dia.valor += v;
          valores[c] += v;
        }
      }
    }
    const dias = Object.values(porDia).sort((a, b) => a.fecha.localeCompare(b.fecha));
    for (const d of dias) {
      d.horas = Object.fromEntries(Object.entries(d.minutos).map(([c, m]) => [c, Math.round((m / 60) * 100) / 100]));
      d.valor = redondear(d.valor);
      d.dominicales = d.minDF ? Math.round((d.minDF.dom / 60) * 100) / 100 : 0;
      d.festivas = d.minDF ? Math.round((d.minDF.fes / 60) * 100) / 100 : 0;
    }
    Object.keys(valores).forEach((c) => { valores[c] = redondear(valores[c]); horas[c] = Math.round(horas[c] * 100) / 100; });
    return { dias, horas, valores, dominicales: Math.round((df.dom / 60) * 100) / 100, festivas: Math.round((df.fes / 60) * 100) / 100 };
  }

  // ------------------------------------------------------------------
  // Días del periodo en base 30 (mes comercial, como se liquida en Colombia)
  // ------------------------------------------------------------------
  function dias360(inicioIso, finIso) {
    if (finIso < inicioIso) return 0;
    const a = aFecha(inicioIso), b = aFecha(finIso);
    const finDeMes = (d) => sumarDias(d, 1).getUTCDate() === 1;
    let d1 = Math.min(a.getUTCDate(), 30);
    let d2 = b.getUTCDate();
    if (finDeMes(b)) d2 = 30; else d2 = Math.min(d2, 30);
    return (b.getUTCFullYear() - a.getUTCFullYear()) * 360 + (b.getUTCMonth() - a.getUTCMonth()) * 30 + (d2 - d1) + 1;
  }

  // Fondo de Solidaridad Pensional según IBC mensual en SMMLV
  function tasaFSP(ibcMensual, smmlv) {
    const n = ibcMensual / smmlv;
    if (n < 4) return 0;
    if (n < 16) return 0.01;
    if (n < 17) return 0.012;
    if (n < 18) return 0.014;
    if (n < 19) return 0.016;
    if (n < 20) return 0.018;
    return 0.02;
  }
  const TARIFA_ARL = { 1: 0.00522, 2: 0.01044, 3: 0.02436, 4: 0.0435, 5: 0.0696 };

  // ------------------------------------------------------------------
  // Liquidación de un empleado en un periodo
  // ------------------------------------------------------------------
  function liquidarEmpleado({ empleado, empresa, marcaciones = [], novedades = [], parametros, inicio, fin }) {
    const reglas = reglasEmpresa(empresa);
    const p = conJornada(parametroVigente(parametros, fin), reglas);
    const forma = formaPagoDe(empleado, empresa);
    const integral = forma === 'mensual' && empleado.tipo_salario === 'integral';

    // Días laborados dentro del periodo según ingreso y retiro
    const desde = empleado.fecha_ingreso > inicio ? empleado.fecha_ingreso : inicio;
    const hasta = empleado.fecha_retiro && empleado.fecha_retiro < fin ? empleado.fecha_retiro : fin;
    const diasContrato = Math.max(0, dias360(desde, hasta));

    const sumaNov = (tipo, campo) => novedades.filter((n) => n.tipo === tipo).reduce((s, n) => s + (+n[campo] || 0), 0);
    const diasIncapacidad = sumaNov('incapacidad', 'dias');
    const diasLicencia = sumaNov('licencia_no_remunerada', 'dias');
    const diasVacaciones = sumaNov('vacaciones', 'dias');
    const diasSalario = Math.max(0, diasContrato - diasIncapacidad - diasLicencia - diasVacaciones);

    // Se reciben marcaciones con un día de margen a cada lado para cerrar turnos
    // nocturnos; solo cuentan los turnos que EMPIEZAN dentro del periodo.
    const emp = emparejarMarcaciones(marcaciones);
    const enPeriodo = (f) => f >= desde && f <= hasta;
    // Descuento de almuerzo en turnos largos (se quita del final del turno)
    const turnos = emp.turnos.filter((t) => enPeriodo(t.fecha)).map((t) => (reglas.almuerzoMin && t.minutos > reglas.almuerzoDesde
      ? { ...t, minutos: t.minutos - reglas.almuerzoMin, almuerzo: reglas.almuerzoMin } : t));
    const inconsistencias = emp.inconsistencias.filter((x) => enPeriodo(x.fecha));
    const extrasEnTiempo = reglas.extrasEnTiempo;
    const horas = clasificarTurnos(turnos, empleado, parametros, extrasEnTiempo, empresa);

    // Salario mensual equivalente (para auxilio de transporte, aportes y topes)
    const vh = valorHora(empleado, forma, p);
    const salario = forma === 'mensual' ? +empleado.salario : redondear(vh * horasMes(p));
    const salarioDia = salario / 30;
    // Días con al menos un turno y horas base trabajadas (para pago por día u hora)
    const diasTrabajados = horas.dias.length;
    const horasBase = ['ORD', 'RN', 'RDF', 'RNDF'].reduce((s, c) => s + horas.horas[c], 0);
    let basico, textoBasico;
    if (forma === 'dia') { basico = redondear(+empleado.salario * diasTrabajados); textoBasico = `Jornales (${diasTrabajados} días trabajados)`; }
    else if (forma === 'hora') { basico = redondear(vh * horasBase); textoBasico = `Horas trabajadas (${Math.round(horasBase * 100) / 100} h)`; }
    else { basico = redondear(salarioDia * diasSalario); textoBasico = `Salario básico (${diasSalario} días)`; }
    const vacaciones = redondear(salarioDia * diasVacaciones);
    // Incapacidad de origen común: 66,67 % del salario, nunca menos de un SMMLV diario
    const incapacidad = redondear(Math.max(salarioDia * 0.6667, p.smmlv / 30) * diasIncapacidad);
    const tieneAuxilio = !integral && empleado.auxilio_transporte !== false && salario <= 2 * p.smmlv;
    const diasAuxilio = forma === 'mensual' ? diasSalario : Math.min(diasTrabajados, diasSalario);
    const auxilio = tieneAuxilio ? redondear((p.auxilio_transporte / 30) * diasAuxilio) : 0;
    const recargos = Object.values(horas.valores).reduce((s, v) => s + v, 0);
    const bonifSalarial = sumaNov('bonificacion_salarial', 'valor');
    const bonifNoSalarial = sumaNov('bonificacion_no_salarial', 'valor');

    const devengos = [
      { concepto: textoBasico, valor: basico },
      ...Object.entries(horas.valores).filter(([, v]) => v > 0).map(([c, v]) => ({
        concepto: extrasEnTiempo && EXTRAS_C.includes(c)
          ? `Recargo de ${CONCEPTOS[c].nombre.toLowerCase()} (${horas.horas[c]} h; la hora se compensa en tiempo)`
          : `${CONCEPTOS[c].nombre} (${horas.horas[c]} h)`, valor: v })),
      vacaciones && { concepto: `Vacaciones (${diasVacaciones} días)`, valor: vacaciones },
      incapacidad && { concepto: `Incapacidad (${diasIncapacidad} días)`, valor: incapacidad },
      auxilio && { concepto: 'Auxilio de transporte', valor: auxilio },
      bonifSalarial && { concepto: 'Bonificación salarial', valor: bonifSalarial },
      bonifNoSalarial && { concepto: 'Bonificación no salarial', valor: bonifNoSalarial },
    ].filter(Boolean);
    const totalDevengado = devengos.reduce((s, d) => s + d.valor, 0);

    // Ingreso base de cotización (sin auxilio ni pagos no salariales)
    const salarial = basico + recargos + vacaciones + incapacidad + bonifSalarial;
    let ibc = integral ? salarial * 0.7 : salarial;
    const ibcMinimo = (p.smmlv / 30) * diasContrato;              // nunca por debajo del mínimo proporcional
    if (diasContrato > 0 && ibc < ibcMinimo) ibc = ibcMinimo;
    ibc = redondear(ibc);
    const ibcMensual = diasContrato > 0 ? (ibc / diasContrato) * 30 : 0;

    const fsp = redondear(ibc * tasaFSP(ibcMensual, p.smmlv));
    const deducciones = [
      { concepto: 'Salud (4 %)', valor: redondear(ibc * 0.04) },
      { concepto: 'Pensión (4 %)', valor: redondear(ibc * 0.04) },
      fsp && { concepto: 'Fondo de solidaridad pensional', valor: fsp },
      ...novedades.filter((n) => n.tipo === 'descuento' || n.tipo === 'prestamo')
        .map((n) => ({ concepto: (n.tipo === 'prestamo' ? 'Préstamo' : 'Descuento') + (n.descripcion ? ` · ${n.descripcion}` : ''), valor: +n.valor })),
    ].filter(Boolean);
    const totalDeducciones = deducciones.reduce((s, d) => s + d.valor, 0);

    // Aportes del empleador (Art. 114-1 E.T. para exonerados con < 10 SMMLV)
    const exonerado = empresa && empresa.exonerada_aportes !== false && salario < 10 * p.smmlv;
    const aportes = [
      { concepto: 'Salud empleador (8,5 %)', valor: exonerado ? 0 : redondear(ibc * 0.085) },
      { concepto: 'Pensión empleador (12 %)', valor: redondear(ibc * 0.12) },
      { concepto: `ARL riesgo ${empleado.arl_riesgo || 1}`, valor: redondear(ibc * TARIFA_ARL[empleado.arl_riesgo || 1]) },
      { concepto: 'Caja de compensación (4 %)', valor: redondear(ibc * 0.04) },
      { concepto: 'ICBF (3 %)', valor: exonerado ? 0 : redondear(ibc * 0.03) },
      { concepto: 'SENA (2 %)', valor: exonerado ? 0 : redondear(ibc * 0.02) },
    ];

    // Provisiones de prestaciones sociales
    const basePrestaciones = basico + recargos + vacaciones + incapacidad + bonifSalarial + auxilio;
    const baseVacaciones = basico + vacaciones + incapacidad;
    const provisiones = integral
      ? [{ concepto: 'Vacaciones (4,17 %)', valor: redondear(baseVacaciones * 0.0417) }]
      : [
          { concepto: 'Cesantías (8,33 %)', valor: redondear(basePrestaciones * 0.0833) },
          { concepto: 'Intereses de cesantías (1 %)', valor: redondear(basePrestaciones * 0.01) },
          { concepto: 'Prima de servicios (8,33 %)', valor: redondear(basePrestaciones * 0.0833) },
          { concepto: 'Vacaciones (4,17 %)', valor: redondear(baseVacaciones * 0.0417) },
        ];
    const totalAportes = aportes.reduce((s, a) => s + a.valor, 0);
    const totalProvisiones = provisiones.reduce((s, a) => s + a.valor, 0);

    return {
      empleado_id: empleado.id,
      documento: empleado.documento, codigo_biometrico: empleado.codigo_biometrico,
      nombre: `${empleado.nombres} ${empleado.apellidos || ''}`.trim(),
      cargo: empleado.cargo || '',
      salario, forma_pago: forma, valor_pago: +empleado.salario, dias_trabajados: diasTrabajados,
      medio_pago: empleado.medio_pago || (empresa && empresa.medio_pago) || 'transferencia',
      dias: diasContrato,
      horas: horas.horas,
      valores: horas.valores,
      horasDominicales: horas.dominicales, horasFestivas: horas.festivas,
      detalleDias: horas.dias,
      inconsistencias,
      devengos, totalDevengado,
      deducciones, totalDeducciones,
      neto: totalDevengado - totalDeducciones,
      ibc, aportes, totalAportes, provisiones, totalProvisiones,
      costoTotal: totalDevengado + totalAportes + totalProvisiones,
    };
  }

  // ------------------------------------------------------------------
  // Reporte de asistencia de una persona: día por día y por semana.
  // Usa lo que ya calculó liquidarEmpleado (turnos y horas por concepto) y
  // le suma: almuerzo (tiempo entre turnos del mismo día), faltas, llegadas
  // tarde contra lo programado, y el banco de horas de cada semana
  // (horas trabajadas frente a la jornada: + le debemos, − nos debe).
  // ------------------------------------------------------------------
  const DIAS_SEM = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const aMin = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return h * 60 + (m || 0); };
  const sumaC = (o, cs) => Math.round(cs.reduce((t, c) => t + (o[c] || 0), 0) * 100) / 100;
  function reporteAsistencia({ liquidado, empleado, empresa, horarios = [], parametros, inicio, fin, hoy }) {
    const reglas = reglasEmpresa(empresa);
    const tolerancia = empresa && empresa.tolerancia_min != null ? +empresa.tolerancia_min : 10;
    const diasLab = +empleado.dias_laborales_semana || 6;
    const hoyIso = hoy || isoDia(new Date(Date.now() - 5 * 3600e3));
    const desde = empleado.fecha_ingreso > inicio ? empleado.fecha_ingreso : inicio;
    let hasta = empleado.fecha_retiro && empleado.fecha_retiro < fin ? empleado.fecha_retiro : fin;
    if (hasta > hoyIso) hasta = hoyIso;
    const porFecha = new Map((liquidado.detalleDias || []).map((d) => [d.fecha, d]));
    const horPorFecha = new Map(horarios.map((h) => [String(h.fecha).slice(0, 10), h]));
    const incompletas = new Map();
    (liquidado.inconsistencias || []).forEach((x) => { if (!incompletas.has(x.fecha)) incompletas.set(x.fecha, []); incompletas.get(x.fecha).push(x); });

    const dias = [];
    for (let f = aFecha(inicio); isoDia(f) <= fin; f = sumarDias(f, 1)) {
      const fecha = isoDia(f);
      const d = porFecha.get(fecha);
      const h = horPorFecha.get(fecha);
      const dia = { fecha, dia: DIAS_SEM[f.getUTCDay()], festivo: nombreFestivo(fecha), dominical: f.getUTCDay() === 0, obs: [] };
      if (fecha < desde || fecha > hasta) { dia.estado = fecha > hoyIso ? 'futuro' : 'fuera'; dias.push(dia); continue; }
      if (h) dia.programado = h.estado !== 'trabaja' ? h.estado
        : [h.am_entrada && h.am_salida ? `${String(h.am_entrada).slice(0, 5)}–${String(h.am_salida).slice(0, 5)}` : '', h.pm_entrada && h.pm_salida ? `${String(h.pm_entrada).slice(0, 5)}–${String(h.pm_salida).slice(0, 5)}` : ''].filter(Boolean).join(' y ') || 'trabaja';
      if (d) {
        const turnos = d.turnos.map((t) => { const [e, s] = t.split('–'); return { e, s }; });
        dia.turnos = turnos;
        dia.entrada = turnos[0].e; dia.salida = turnos[turnos.length - 1].s;
        dia.almuerzos = [];
        for (let i = 1; i < turnos.length; i++) {
          let g = aMin(turnos[i].e) - aMin(turnos[i - 1].s); if (g < 0) g += 1440;
          if (g > 0 && g < 240) dia.almuerzos.push(g);
        }
        dia.almuerzo = dia.almuerzos.reduce((a, b) => a + b, 0);
        dia.horas = sumaC(d.horas, Object.keys(CONCEPTOS));
        dia.nocturnas = sumaC(d.horas, ['RN', 'RNDF', 'HEN', 'HENDF']);
        dia.domFest = sumaC(d.horas, ['RDF', 'RNDF', 'HEDDF', 'HENDF']);
        dia.dominicales = d.dominicales || 0; dia.festivas = d.festivas || 0;
        dia.nocturnasJornada = sumaC(d.horas, ['RN', 'RNDF']); dia.nocturnasExtra = sumaC(d.horas, ['HEN', 'HENDF']);
        dia.extra = sumaC(d.horas, EXTRAS_C);
        dia.valor = d.valor;
        dia.estado = 'trabajo';
        if (d.avisos) dia.obs.push(...d.avisos);
        if (h && h.estado === 'trabaja' && h.am_entrada) {
          const tarde = aMin(dia.entrada) - aMin(String(h.am_entrada).slice(0, 5));
          if (tarde > tolerancia && tarde < 600) { dia.tarde = tarde; dia.obs.push(`Llegó ${tarde} min tarde`); }
        }
        if (h && h.estado === 'descanso') dia.obs.push('Trabajó en su día de descanso');
      } else if (h && h.estado !== 'trabaja') {
        dia.estado = h.estado === 'descanso' ? 'descanso' : 'novedad';
      } else if (h && h.estado === 'trabaja') {
        dia.estado = 'falta'; dia.obs.push('Tenía turno y no marcó');
      } else {
        dia.estado = 'sin_marcar';
      }
      const inc = incompletas.get(fecha);
      if (inc) {
        dia.incompleta = true; inc.forEach((x) => dia.obs.push(`${x.hora.slice(11, 16)} · ${x.motivo}`));
        // Vino pero le falta una marcación: no es falta, es un día por corregir
        if (dia.estado === 'sin_marcar' || dia.estado === 'falta') { dia.estado = 'incompleto'; dia.obs = dia.obs.filter((o) => o !== 'Tenía turno y no marcó'); }
      }
      dias.push(dia);
    }

    // Semanas de lunes a domingo, solo con los días que cuentan (contrato y hasta hoy)
    const semanas = [];
    let actual = null;
    for (const d of dias) {
      const wd = aFecha(d.fecha).getUTCDay();
      if (!actual || wd === 1) { actual = { desde: d.fecha, hasta: d.fecha, dias: [] }; semanas.push(actual); }
      actual.hasta = d.fecha; actual.dias.push(d);
    }
    let faltasEstimadas = 0;
    for (const w of semanas) {
      const cuentan = w.dias.filter((d) => d.estado !== 'fuera' && d.estado !== 'futuro');
      const p = conJornada(parametroVigente(parametros, w.hasta), reglas);
      const sinNovedad = cuentan.filter((d) => d.estado !== 'novedad');
      w.diasCuentan = cuentan.length;
      w.trabajados = cuentan.filter((d) => d.estado === 'trabajo' || d.estado === 'incompleto').length;
      w.horas = Math.round(cuentan.reduce((t, d) => t + (d.horas || 0), 0) * 100) / 100;
      w.esperado = Math.round((p.jornada_semanal * sinNovedad.length / 7) * 100) / 100;
      w.diferencia = Math.round((w.horas - w.esperado) * 100) / 100;
      w.diasEsperados = Math.round(diasLab * sinNovedad.length / 7);
      w.faltas = cuentan.filter((d) => d.estado === 'falta').length;
      w.sinDescanso = w.dias7 = cuentan.length === 7 && cuentan.every((d) => d.estado === 'trabajo' || d.estado === 'incompleto');
      // Sin horario programado: si trabajó menos días de los esperados, los que faltan son posibles faltas
      const sinProgramar = cuentan.filter((d) => d.estado === 'sin_marcar');
      w.posiblesFaltas = sinProgramar.length ? Math.max(0, Math.min(sinProgramar.length, w.diasEsperados - w.trabajados - w.faltas)) : 0;
      faltasEstimadas += w.posiblesFaltas;
      delete w.dias;
    }
    const tot = (k) => Math.round(dias.reduce((t, d) => t + (d[k] || 0), 0) * 100) / 100;
    const conAlmuerzo = dias.filter((d) => d.almuerzo > 0);
    return {
      empleado_id: empleado.id, nombre: `${empleado.nombres} ${empleado.apellidos || ''}`.trim(),
      codigo: empleado.codigo_biometrico || '', area: empleado.area || '', cargo: empleado.cargo || '',
      dias, semanas,
      totales: {
        horas: tot('horas'), nocturnas: tot('nocturnas'), domFest: tot('domFest'), extra: tot('extra'),
        dominicales: tot('dominicales'), festivas: tot('festivas'), nocturnasJornada: tot('nocturnasJornada'), nocturnasExtra: tot('nocturnasExtra'),
        esperado: Math.round(semanas.reduce((t, w) => t + w.esperado, 0) * 100) / 100,
        diferencia: Math.round(semanas.reduce((t, w) => t + w.diferencia, 0) * 100) / 100,
        trabajados: dias.filter((d) => d.estado === 'trabajo' || d.estado === 'incompleto').length,
        faltas: dias.filter((d) => d.estado === 'falta').length, posiblesFaltas: faltasEstimadas,
        incompletas: dias.filter((d) => d.incompleta).length, tardes: dias.filter((d) => d.tarde).length,
        almuerzoProm: conAlmuerzo.length ? Math.round(conAlmuerzo.reduce((t, d) => t + d.almuerzo, 0) / conAlmuerzo.length) : 0,
        valorRecargos: Object.values(liquidado.valores || {}).reduce((t, v) => t + v, 0),
      },
    };
  }

  // ------------------------------------------------------------------
  // Talento humano: prima, vacaciones, calendario de obligaciones y descansos
  // ------------------------------------------------------------------
  // Prima de servicios del semestre en curso (art. 306 C.S.T.): (salario + auxilio) × días / 360.
  // Se paga a más tardar el 30 de junio y el 20 de diciembre.
  function primaServicios({ empleado, empresa, parametros, hoy }) {
    const anio = +hoy.slice(0, 4), primer = +hoy.slice(5, 7) <= 6;
    const ini = primer ? `${anio}-01-01` : `${anio}-07-01`;
    const finSem = primer ? `${anio}-06-30` : `${anio}-12-31`;
    const pago = primer ? `${anio}-06-30` : `${anio}-12-20`;
    const desde = empleado.fecha_ingreso > ini ? empleado.fecha_ingreso : ini;
    const hasta = empleado.fecha_retiro && empleado.fecha_retiro < finSem ? empleado.fecha_retiro : finSem;
    const dias = hasta >= desde ? Math.min(180, dias360(desde, hasta)) : 0;
    const p = conJornada(parametroVigente(parametros, hoy), reglasEmpresa(empresa));
    const forma = formaPagoDe(empleado, empresa);
    const salario = forma === 'mensual' ? +empleado.salario : redondear(valorHora(empleado, forma, p) * horasMes(p));
    const integral = forma === 'mensual' && empleado.tipo_salario === 'integral';
    const auxilio = !integral && empleado.auxilio_transporte !== false && salario <= 2 * p.smmlv ? p.auxilio_transporte : 0;
    return { inicio: ini, fin: finSem, pago, desde, dias, salario, auxilio, base: salario + auxilio, valor: integral ? 0 : redondear(((salario + auxilio) * dias) / 360), integral };
  }
  // Vacaciones: 15 días hábiles por año trabajado, menos los ya tomados
  function vacacionesAcumuladas({ empleado, novedades = [], hoy }) {
    const hasta = empleado.fecha_retiro && empleado.fecha_retiro < hoy ? empleado.fecha_retiro : hoy;
    const dias = hasta >= empleado.fecha_ingreso ? dias360(empleado.fecha_ingreso, hasta) : 0;
    const ganados = Math.round((dias * 15 / 360) * 10) / 10;
    const tomados = novedades.filter((n) => n.tipo === 'vacaciones').reduce((t, n) => t + (+n.dias || 0), 0);
    return { diasTrabajados: dias, ganados, tomados, pendientes: Math.round((ganados - tomados) * 10) / 10, periodos: Math.floor(dias / 360) };
  }
  // Fechas que no se pueden pasar (empleador en Colombia)
  function obligacionesLaborales(hoy, meses = 13) {
    const anio = +hoy.slice(0, 4);
    const lista = [];
    for (const a of [anio, anio + 1]) {
      lista.push(
        { fecha: `${a}-01-31`, nombre: 'Pagar intereses de cesantías', detalle: '12 % anual sobre las cesantías del año anterior, directo al trabajador.' },
        { fecha: `${a}-02-14`, nombre: 'Consignar cesantías', detalle: 'Al fondo de cesantías de cada trabajador.' },
        { fecha: `${a}-04-30`, nombre: 'Entregar dotación', detalle: 'Calzado y vestido a quien gana hasta 2 salarios mínimos y lleva 3 meses o más.' },
        { fecha: `${a}-06-30`, nombre: 'Pagar prima de servicios', detalle: 'Primer semestre: (salario + auxilio) × días trabajados / 360.' },
        { fecha: `${a}-08-31`, nombre: 'Entregar dotación', detalle: 'Segunda entrega del año.' },
        { fecha: `${a}-12-20`, nombre: 'Pagar prima de servicios', detalle: 'Segundo semestre: (salario + auxilio) × días trabajados / 360.' },
        { fecha: `${a}-12-20`, nombre: 'Entregar dotación', detalle: 'Tercera entrega del año.' },
      );
    }
    const limite = isoDia(sumarDias(aFecha(hoy), Math.round(meses * 30.4)));
    return lista.filter((o) => o.fecha >= hoy && o.fecha <= limite).sort((x, y) => x.fecha.localeCompare(y.fecha))
      .map((o) => ({ ...o, faltan: Math.round((aFecha(o.fecha) - aFecha(hoy)) / DIA_MS) }));
  }
  // Días seguidos trabajados hasta hoy (o ayer, si hoy aún no marca)
  function rachaSinDescanso(fechasTrabajadas, hoy) {
    const set = new Set(fechasTrabajadas);
    let d = aFecha(hoy);
    if (!set.has(hoy)) d = sumarDias(d, -1);
    let n = 0;
    while (set.has(isoDia(d)) && n < 60) { n++; d = sumarDias(d, -1); }
    return n;
  }

  function liquidarPeriodo({ empresa, empleados, marcaciones, novedades = [], parametros, inicio, fin }) {
    const antes = isoDia(sumarDias(aFecha(inicio), -1));
    const despues = isoDia(sumarDias(aFecha(fin), 1));
    const activos = empleados.filter((e) => e.fecha_ingreso <= fin && (!e.fecha_retiro || e.fecha_retiro >= inicio));
    const resultados = activos.map((e) => {
      const propias = marcaciones.filter((m) => (m.empleado_id ? m.empleado_id === e.id : String(m.codigo_biometrico) === String(e.codigo_biometrico)));
      const rango = propias.filter((m) => m.fecha_hora.slice(0, 10) >= antes && m.fecha_hora.slice(0, 10) <= despues);
      return liquidarEmpleado({
        empleado: e, empresa, parametros, inicio, fin,
        marcaciones: rango,
        novedades: novedades.filter((n) => n.empleado_id === e.id && n.fecha >= inicio && n.fecha <= fin),
      });
    });
    const sumar = (k) => resultados.reduce((s, r) => s + r[k], 0);
    return {
      empresa: empresa ? empresa.nombre : '', inicio, fin, calculado_en: new Date().toISOString(),
      empleados: resultados,
      totales: {
        devengado: sumar('totalDevengado'), deducciones: sumar('totalDeducciones'), neto: sumar('neto'),
        aportes: sumar('totalAportes'), provisiones: sumar('totalProvisiones'), costo: sumar('costoTotal'),
      },
    };
  }

  const api = {
    CONCEPTOS, aFecha, isoDia, isoHora, sumarDias, dias360,
    domingoPascua, festivosColombia, nombreFestivo, esDominicalOFestivo,
    parametroVigente, leerArchivoBiometrico, leerFilasBiometrico, emparejarMarcaciones, clasificarTurnos,
    liquidarEmpleado, liquidarPeriodo, reporteAsistencia, primaServicios, vacacionesAcumuladas, obligacionesLaborales, rachaSinDescanso, horasMes, FORMAS_PAGO, reglasEmpresa, formaPagoDe, factorConcepto,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.JornalCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
