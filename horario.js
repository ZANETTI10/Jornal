/* Jornal · Mi horario (página pública por enlace personal)
 * Lee el token de la dirección (?t=...) y pide a Supabase SOLO el horario y las marcaciones de esa persona
 * (función mi_horario). No muestra salarios ni datos de otras personas. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const cfg = window.JORNAL_CONFIG || {};
  const token = new URLSearchParams(location.search).get('t') || '';
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const ESTADO = { descanso: 'Descanso', vacaciones: 'Vacaciones', incapacidad: 'Incapacidad', permiso: 'Permiso' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fecha = (iso) => new Date(iso + 'T12:00:00Z');
  const sumar = (iso, n) => { const d = fecha(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dec = (t) => (t ? +t.slice(0, 2) + +t.slice(3, 5) / 60 : 0);
  const dur = (a, b) => { if (!a || !b) return 0; let x = dec(b) - dec(a); if (x < 0) x += 24; return x; };
  const h12 = (t) => { if (!t) return ''; let h = +t.slice(0, 2); const m = t.slice(3, 5); const s = h >= 12 && h < 24 ? 'pm' : 'am'; h = h % 12 || 12; return `${h}:${m} ${s}`; };
  const hh = (x) => { const s = x < 0 ? '−' : ''; x = Math.abs(x); const h = Math.floor(x + 1e-6); const m = Math.round((x - h) * 60); return `${s}${h} h${m ? ' ' + String(m).padStart(2, '0') : ''}`; };

  function fallo(msg) { $('#rango').textContent = ''; $('#dias').innerHTML = `<div class="aviso">${esc(msg)}</div>`; }

  // Horas trabajadas por día: se emparejan las marcaciones en orden (entra, sale, entra, sale…).
  // Si un día queda con una marca suelta y el siguiente empieza de madrugada, esa es la salida de la noche.
  function horasTrabajadas(marcas) {
    const porDia = {};
    marcas.forEach((m) => { (porDia[m.slice(0, 10)] = porDia[m.slice(0, 10)] || []).push(m); });
    const dias = Object.keys(porDia).sort();
    const res = {};
    dias.forEach((d, i) => {
      const lista = porDia[d].slice();
      const sig = porDia[sumar(d, 1)];
      if (lista.length % 2 === 1 && sig && sig.length && +sig[0].slice(11, 13) < 6) { lista.push(sig.shift()); }
      let total = 0;
      for (let k = 0; k + 1 < lista.length; k += 2) total += (new Date(lista[k + 1] + ':00Z') - new Date(lista[k] + ':00Z')) / 3600000;
      res[d] = { horas: total, marcas: lista.map((m) => m.slice(11, 16)), incompleta: lista.length % 2 === 1 };
    });
    return res;
  }

  function pintar(datos, semana) {
    const ini = sumar(datos.desde, 7 * semana);
    const dias = [...Array(7)].map((_, i) => sumar(ini, i));
    const turnos = new Map(datos.turnos.map((t) => [t.fecha, t]));
    const trab = horasTrabajadas(datos.marcas);
    const f1 = fecha(dias[0]), f7 = fecha(dias[6]);
    $('#rango').textContent = `Semana del ${f1.getUTCDate()} ${MESES[f1.getUTCMonth()]} al ${f7.getUTCDate()} ${MESES[f7.getUTCMonth()]}`;
    let prog = 0, lab = 0, labHastaHoy = 0, progHastaHoy = 0;
    $('#dias').innerHTML = dias.map((d) => {
      const t = turnos.get(d); const w = trab[d];
      const p = t && t.estado === 'trabaja' ? dur(t.am_entrada, t.am_salida) + dur(t.pm_entrada, t.pm_salida) : 0;
      prog += p; if (w) lab += w.horas;
      if (d <= datos.hoy) { progHastaHoy += d < datos.hoy ? p : 0; labHastaHoy += d < datos.hoy && w ? w.horas : 0; }
      const f = fecha(d);
      let txt;
      if (!t) txt = '<div class="detalle">Sin turno programado</div>';
      else if (t.estado !== 'trabaja') txt = `<div class="turno">${esc(ESTADO[t.estado] || t.estado)}</div>`;
      else txt = `<div class="turno">${[t.am_entrada && `${h12(t.am_entrada)} – ${h12(t.am_salida)}`, t.pm_entrada && `${h12(t.pm_entrada)} – ${h12(t.pm_salida)}`].filter(Boolean).join('<br>')}</div>${t.funcion ? `<span class="chip">${esc(t.funcion)}</span>` : ''}`;
      if (w && w.marcas.length) txt += `<div class="detalle">Marcó: ${w.marcas.map(h12).join(' · ')}${w.incompleta ? ' (falta una marca)' : ''}</div>`;
      const horas = d > datos.hoy ? (p ? `<b>${hh(p)}</b>programado` : '') : (!p && !w) ? '' : `<b>${hh(w ? w.horas : 0)}</b>${p ? `de ${hh(p)}` : 'trabajadas'}`;
      return `<div class="dia ${d === datos.hoy ? 'hoy' : ''} ${t && t.estado !== 'trabaja' ? 'descanso' : ''}">
        <div class="fecha"><small>${DIAS[f.getUTCDay()]}</small><b>${f.getUTCDate()}</b></div>
        <div>${txt}</div><div class="horas">${horas}</div></div>`;
    }).join('');
    const pasada = dias[6] < datos.hoy;
    const saldo = pasada ? lab - prog : labHastaHoy - progHastaHoy;
    $('#resumen').innerHTML = `
      <div class="cifra"><small>Programado</small><b>${hh(prog)}</b></div>
      <div class="cifra"><small>Trabajado</small><b>${hh(lab)}</b></div>
      <div class="cifra"><small>${pasada ? 'Saldo' : 'Saldo a hoy'}</small>${prog ? `<b class="${saldo > 0.25 ? 'pos' : saldo < -0.25 ? 'neg' : ''}">${saldo > 0 ? '+' : ''}${hh(saldo)}</b>` : '<b>—</b>'}</div>`;
    $('#resumen').hidden = false;
    document.querySelectorAll('#semanas button').forEach((b) => b.classList.toggle('activa', +b.dataset.s === semana));
  }

  async function iniciar() {
    if (!/^[a-f0-9]{40,}$/.test(token)) { fallo('Este enlace no es válido. Pídele a Talento Humano el enlace de tu horario.'); return; }
    if (!cfg.SUPABASE_URL) { fallo('La aplicación no está configurada.'); return; }
    let datos;
    try {
      const r = await fetch(cfg.SUPABASE_URL + '/rest/v1/rpc/mi_horario', {
        method: 'POST', headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + cfg.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_token: token }), referrerPolicy: 'no-referrer',
      });
      if (!r.ok) throw new Error();
      datos = await r.json();
    } catch (e) { fallo('No se pudo cargar tu horario. Revisa tu conexión e intenta de nuevo.'); return; }
    if (!datos) { fallo('Este enlace ya no está activo. Pídele a Talento Humano el enlace nuevo.'); return; }
    $('#empresa').textContent = datos.empresa;
    $('#saludo').textContent = `Hola, ${datos.nombre}`;
    document.title = `Horario de ${datos.nombre}`;
    $('#semanas').hidden = false; $('#nota').hidden = false;
    let semana = 1;
    document.querySelectorAll('#semanas button').forEach((b) => b.addEventListener('click', () => { semana = +b.dataset.s; pintar(datos, semana); }));
    pintar(datos, semana);
  }
  iniciar();
})();
