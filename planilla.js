/* Jornal · Lector de planillas de horarios en Excel (formato de los líderes de La Rufina)
 *
 * Cada hoja es una semana. Arriba: "HORARIOS SEMANA: <fecha> a <fecha>  <ÁREA>" y la fila
 * "PERIODO:" con la fecha de cada día (columnas D, G, J, M, P, S, V). Cada persona ocupa
 * 3 filas: AM (entra/sale/total), PM (entra/sale/total) y FUNC (estación del día).
 * Las horas vienen en decimal (15.5 = 3:30 pm, 24 = medianoche). "OFF" = descanso,
 * "VAC" = vacaciones, "INC" = incapacidad, "LIC" = permiso. La columna Y trae el total.
 *
 * Uso: JornalPlanilla.leerLibro(XLSX, libro) → { semanas: [...], avisos: [...] }
 *      JornalPlanilla.emparejar(nombre, empleados) → { empleado, candidatos }
 */
(function (raiz) {
  'use strict';

  const ESTADOS = { OFF: 'descanso', DESC: 'descanso', DESCANSO: 'descanso', VAC: 'vacaciones', VACACIONES: 'vacaciones', INC: 'incapacidad', INCAPACIDAD: 'incapacidad', LIC: 'permiso', LICENCIA: 'permiso', PERMISO: 'permiso' };
  const texto = (v) => (v === null || v === undefined ? '' : String(v).trim());
  const esNum = (v) => typeof v === 'number' && isFinite(v);
  const pad = (n) => String(n).padStart(2, '0');

  // Fecha de Excel (Date, número de serie o texto dd/mm/aaaa) → 'aaaa-mm-dd'
  function isoDe(v) {
    if (v instanceof Date && !isNaN(v)) {
      // SheetJS crea la fecha en hora local; se toma el día redondeando a medianoche
      const d = new Date(v.getTime() + 12 * 3600 * 1000);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
    if (esNum(v) && v > 30000 && v < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return d.toISOString().slice(0, 10);
    }
    const m = texto(v).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
    const m2 = texto(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m2 ? m2[0] : null;
  }

  // Hora de la planilla → 'HH:MM'. Acepta decimal (15.5), fracción de día de Excel (0.6458) o Date.
  function horaDe(v) {
    if (v instanceof Date && !isNaN(v)) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
    if (esNum(v)) {
      let h = v;
      if (v > 0 && v < 1) h = v * 24;            // celda con formato de hora
      if (h < 0 || h > 24) return null;
      let min = Math.round(h * 60);
      if (min > 24 * 60) return null;
      return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
    }
    const m = texto(v).match(/^(\d{1,2})[:.h](\d{2})/);
    if (m && +m[1] <= 24 && +m[2] < 60) return `${pad(+m[1])}:${m[2]}`;
    return null;
  }
  const decimal = (hhmm) => +hhmm.slice(0, 2) + +hhmm.slice(3, 5) / 60;

  // Duración de un bloque en horas. Si sale "antes" de entrar y entró tarde (>= 12) y sale de madrugada (<= 6), cruzó la medianoche.
  function duracion(ent, sal) {
    if (!ent || !sal) return { horas: 0, ok: false };
    let d = decimal(sal) - decimal(ent);
    if (d < 0 && decimal(ent) >= 12 && decimal(sal) <= 6) d += 24;
    return { horas: Math.round(d * 100) / 100, ok: d > 0 };
  }

  function leerHoja(XLSX, hoja, nombreHoja, nombreArchivo) {
    const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: null, blankrows: true });
    const avisos = [];
    const ubic = `${nombreArchivo ? nombreArchivo + ' · ' : ''}${nombreHoja}`;
    // Fila de fechas ("PERIODO:")
    const iPer = filas.findIndex((f) => f && f.some((c) => /^PERIODO/i.test(texto(c))));
    if (iPer < 0) return null;
    const fPer = filas[iPer];
    const colB = fPer.findIndex((c) => /^PERIODO/i.test(texto(c)));
    const colIni = colB + 2;                            // D: primer día
    const dias = [];
    for (let j = 0; j < 7; j++) dias.push(isoDe(fPer[colIni + 3 * j]));
    if (dias.filter(Boolean).length < 7) { avisos.push(`${ubic}: no se pudieron leer las 7 fechas de la fila PERIODO.`); if (!dias[0]) return { avisos }; }
    // Rellena fechas faltantes consecutivas desde la primera
    for (let j = 1; j < 7; j++) if (!dias[j] && dias[j - 1]) { const d = new Date(dias[j - 1] + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); dias[j] = d.toISOString().slice(0, 10); }
    // Área (texto suelto en la fila de "HORARIOS SEMANA")
    let area = null;
    for (let i = 0; i < iPer; i++) {
      const f = filas[i] || [];
      if (f.some((c) => /HORARIOS\s+SEMANA/i.test(texto(c)))) {
        const t = f.map(texto).filter((x) => x && !/HORARIOS|^a$/i.test(x) && !isoDe(x) && !ESTADOS[x.toUpperCase()] && !/^\d/.test(x));
        if (t.length) area = t[t.length - 1];
      }
    }
    const colTotal = colIni + 21;                      // Y: total de la semana
    const personas = [];
    let rol = '';
    for (let i = iPer + 1; i < filas.length; i++) {
      const f = filas[i] || [];
      if (texto(f[colB - 1])) rol = texto(f[colB - 1]);   // columna A: rol o estación (celdas combinadas)
      const nombre = texto(f[colB]).replace(/\s+/g, ' ');
      const turno = texto(f[colB + 1]).toUpperCase();
      if (!nombre || /^DESCIPT|^DESCRIPT|^PERIODO/i.test(nombre)) continue;
      if (turno !== 'AM' && texto((filas[i + 1] || [])[colB + 1]).toUpperCase() !== 'PM') continue;
      const am = f, pm = filas[i + 1] || [], fn = filas[i + 2] || [];
      const p = { nombre, rol, fila: i + 1, dias: [], totalExcel: esNum(am[colTotal]) ? Math.round(am[colTotal] * 100) / 100 : null, total: 0, avisos: [] };
      for (let j = 0; j < 7; j++) {
        const c = colIni + 3 * j;
        const fecha = dias[j];
        const funcion = texto(fn[c]) || null;
        const marcas = [am[c], am[c + 1], pm[c], pm[c + 1]].map((v) => texto(v).toUpperCase());
        const est = marcas.map((m) => ESTADOS[m]).find(Boolean) || (funcion && ESTADOS[funcion.toUpperCase()]) || null;
        const bloque = (ent, sal, cual) => {
          const e = horaDe(ent), s = horaDe(sal);
          if (!e && !s) return null;
          if (!e || !s) { if (esNum(ent) || esNum(sal)) p.avisos.push(`${fecha}: turno ${cual} sin hora de ${!e ? 'entrada' : 'salida'}`); return null; }
          const d = duracion(e, s);
          if (!d.ok) { p.avisos.push(`${fecha}: turno ${cual} ${e}–${s} sale antes de entrar (no se tomó)`); return null; }
          return { e, s, h: d.horas };
        };
        const b1 = bloque(am[c], am[c + 1], 'AM'), b2 = bloque(pm[c], pm[c + 1], 'PM');
        if (b1 || b2) {
          const h = (b1 ? b1.h : 0) + (b2 ? b2.h : 0);
          p.total += h;
          p.dias.push({ fecha, estado: 'trabaja', am_entrada: b1 ? b1.e : b2.e, am_salida: b1 ? b1.s : b2.s, pm_entrada: b1 && b2 ? b2.e : null, pm_salida: b1 && b2 ? b2.s : null, funcion: funcion && !ESTADOS[funcion.toUpperCase()] ? funcion : null, horas: Math.round(h * 100) / 100 });
        } else if (est) {
          p.dias.push({ fecha, estado: est, am_entrada: null, am_salida: null, pm_entrada: null, pm_salida: null, funcion: est === 'descanso' ? null : funcion, horas: 0 });
        }
      }
      p.total = Math.round(p.total * 100) / 100;
      if (p.totalExcel !== null && Math.abs(p.totalExcel - p.total) > 0.05) p.avisos.push(`El total del Excel (${p.totalExcel} h) no coincide con la suma de los turnos (${p.total} h)`);
      if (p.dias.length) personas.push(p);
      i += 2;
    }
    return { hoja: nombreHoja, archivo: nombreArchivo || '', area, desde: dias[0], hasta: dias[6], dias, personas, avisos };
  }

  function leerLibro(XLSX, libro, nombreArchivo) {
    const semanas = [], avisos = [];
    for (const n of libro.SheetNames) {
      const r = leerHoja(XLSX, libro.Sheets[n], n, nombreArchivo);
      if (!r) continue;
      avisos.push(...(r.avisos || []));
      if (r.personas && r.personas.length) semanas.push(r);
    }
    return { semanas, avisos };
  }

  // ------------------------------------------------------------------
  // Cruce de nombres de la planilla con los empleados de Jornal
  // ------------------------------------------------------------------
  const norm = (s) => texto(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zñ ]/g, ' ').replace(/\s+/g, ' ').trim();
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const m = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) m[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return m[a.length][b.length];
  }
  const parecida = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && lev(a, b) <= (Math.min(a.length, b.length) >= 7 ? 2 : 1));
  const nombreCompleto = (e) => `${e.nombres || ''} ${e.apellidos || ''}`;

  // Puntaje: cuántas palabras de la planilla aparecen en el nombre del empleado (todas deben aparecer)
  function puntaje(nombre, e) {
    const a = norm(nombre).split(' ').filter((w) => w.length > 1);
    const b = norm(nombreCompleto(e)).split(' ').filter((w) => w.length > 1);
    if (!a.length || !b.length) return 0;
    let ok = 0, exactas = 0;
    for (const w of a) { if (b.includes(w)) { ok++; exactas++; } else if (b.some((x) => parecida(w, x))) ok++; }
    if (ok < a.length) return 0;
    // la primera palabra de la planilla suele ser un nombre: si coincide con un nombre del empleado, suma
    const nombresE = norm(e.nombres).split(' ');
    return ok * 10 + exactas * 2 + (nombresE.some((x) => parecida(a[0], x)) ? 3 : 0) - Math.abs(b.length - a.length) * 0.1;
  }

  function emparejar(nombre, empleados) {
    const cand = empleados.map((e) => ({ e, s: puntaje(nombre, e) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s);
    if (!cand.length) return { empleado: null, candidatos: [] };
    const activos = cand.filter((x) => x.e.activo !== false);
    const lista = activos.length ? activos : cand;
    const unico = lista.length === 1 || lista[0].s - lista[1].s >= 2;
    return { empleado: unico ? lista[0].e : null, candidatos: lista.slice(0, 5).map((x) => x.e) };
  }

  const api = { leerLibro, leerHoja, emparejar, horaDe, isoDe, duracion, norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  raiz.JornalPlanilla = api;
})(typeof window !== 'undefined' ? window : globalThis);
