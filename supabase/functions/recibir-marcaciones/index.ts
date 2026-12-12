// =====================================================================
//  JORNAL · Edge Function "recibir-marcaciones"
//  La llama el agente que corre en el PC de la empresa (agente/jornal_agente.py).
//  El agente lee el reloj (ZKTeco o Hikvision) por la red local y envía aquí
//  las marcaciones.
//
//  Autenticación: cabecera  x-llave-dispositivo: jrn_...
//  (la llave se genera en Jornal → Ajustes → Empresas → Relojes; aquí solo
//   se compara su huella SHA-256, nunca se guarda la llave en claro)
//
//  POST JSON:
//    { accion: "estado" }                         → última marcación recibida
//    { accion: "usuarios", reasignar?: true, usuarios: [{ codigo, uid, nombre, privilegio, ultima, marcaciones }] }
//        reasignar: el reloj es nuevo y tiene su propia numeración. Cada persona del
//        reloj se liga por NOMBRE a su ficha en Jornal (el código de la ficha pasa a
//        ser el del reloj nuevo); si el código lo tenía otra persona del reloj viejo,
//        a esa se le guarda como "zk-<código>". Las fichas sin nombre del reloj viejo
//        ("Código 41") que no están en el reloj nuevo quedan inactivas.
//    { accion: "comandos" }                       → órdenes pendientes para el reloj
//    { accion: "resultado", resultados: [{ id, ok, mensaje }] }
//    { accion: "enviar",
//      info?: { modelo, serial, usuarios, huellas, eventos, firmware, marca },
//      usuarios?: [{ codigo, nombre }],            → para crear empleados que falten
//      marcaciones: [{ codigo, fecha_hora: "YYYY-MM-DD HH:MM:SS", tipo?: "entrada"|"salida" }] }
// =====================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const MAX_LOTE = 2000;
// CORS solo para poder probar desde Jornal en el navegador; el agente no lo necesita
const cors = {
  "Access-Control-Allow-Origin": "https://zanetti10.github.io",
  "Access-Control-Allow-Headers": "content-type, x-llave-dispositivo",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function sha256(texto: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const FECHA = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;
const tit = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
// Nombre útil del reloj: sin caracteres de control y con letras ("123", "Nn-45" o símbolos no sirven)
const LETRAS = /[A-Za-zÁÉÍÓÚÑÜáéíóúñü]{2,}/;
function limpiarNombre(n: unknown) {
  const t = String(n ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").replace(/\s+/g, " ").trim();
  return LETRAS.test(t) && !/^nn-?\d*$/i.test(t) ? t.slice(0, 80) : "";
}
const provisional = (e: { nombres?: string; apellidos?: string }) => {
  const t = `${e.nombres || ""} ${e.apellidos || ""}`.trim();
  return !LETRAS.test(t) || /^c[oó]digo\s+\d+$/i.test(t) || /^nn-?\d*/i.test(t);
};
function separarNombre(completo: string) {
  const p = String(completo || "").trim().split(/\s+/).filter(Boolean).map(tit);
  if (p.length <= 1) return { nombres: p[0] || "Sin nombre", apellidos: "" };
  if (p.length === 2) return { nombres: p[0], apellidos: p[1] };
  if (p.length === 3) return { nombres: p[0], apellidos: p.slice(1).join(" ") };
  return { nombres: p.slice(0, p.length - 2).join(" "), apellidos: p.slice(-2).join(" ") };
}
// Palabras de un nombre, sin tildes ni mayúsculas
const palabras = (t: string) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-zñ ]/g, " ").split(/\s+/).filter((x) => x.length > 1);
// Dos palabras cuentan como iguales si difieren en una letra (dos si son largas): "Andelyana" = "Andeliana", "Banitez" = "Benitez"
function parecida(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 2 || Math.min(a.length, b.length) < 4) return false;
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n] <= (Math.min(m, n) >= 7 ? 2 : 1);
}
const enComun = (x: string[], y: string[]) => x.filter((p) => y.some((q) => parecida(p, q))).length;
type Emp = { id: string; codigo_biometrico: string | null; nombres: string; apellidos: string; documento: string; activo: boolean | null };
// La ficha de Jornal que corresponde a un nombre del reloj: todas las palabras del nombre
// más corto están en el otro (al menos 2). Si hay empate se prefiere la ficha activa.
function buscarPorNombre(nombre: string, emps: Emp[]) {
  const t = palabras(nombre);
  if (t.length < 2) return null;
  let mejor: Emp[] = [], puntos = 0;
  for (const e of emps) {
    if (provisional(e)) continue;
    const te = palabras(`${e.nombres} ${e.apellidos || ""}`);
    const comunes = enComun(te, t);
    if (comunes >= 2 && comunes >= Math.min(te.length, t.length)) {
      if (comunes > puntos) { mejor = [e]; puntos = comunes; } else if (comunes === puntos) mejor.push(e);
    }
  }
  if (mejor.length > 1) { const act = mejor.filter((e) => e.activo !== false); return act.length === 1 ? act[0] : null; }
  return mejor[0] || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return responder({ error: "Método no permitido" }, 405);
  const llave = (req.headers.get("x-llave-dispositivo") || "").trim();
  if (!/^jrn_[0-9a-f]{48}$/.test(llave)) return responder({ error: "Llave del reloj inválida" }, 401);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: disp } = await db.from("dispositivos").select("id, empresa_id, activo, nombre")
    .eq("token_hash", await sha256(llave)).maybeSingle();
  if (!disp) return responder({ error: "Llave del reloj inválida" }, 401);
  if (!disp.activo) return responder({ error: "Este reloj está inactivo en Jornal" }, 403);

  // deno-lint-ignore no-explicit-any
  let d: any;
  try { d = await req.json(); } catch { return responder({ error: "Solicitud inválida" }, 400); }

  const ultima = async () => {
    const { data } = await db.from("marcaciones").select("fecha_hora").eq("dispositivo_id", disp.id)
      .order("fecha_hora", { ascending: false }).limit(1).maybeSingle();
    return data?.fecha_hora || null;
  };

  if (d.accion === "estado") {
    await db.from("dispositivos").update({ ultimo_contacto: new Date().toISOString() }).eq("id", disp.id);
    return responder({ ok: true, reloj: disp.nombre, ultima_marcacion: await ultima() });
  }
  // Copia de los usuarios que tiene el reloj (para ver nombres, duplicados y personas que ya no marcan)
  if (d.accion === "usuarios") {
    const lista = (Array.isArray(d.usuarios) ? d.usuarios : []).slice(0, 5000)
      .map((u: { codigo: unknown; uid: unknown; nombre: unknown; privilegio: unknown; ultima: unknown; marcaciones: unknown }) => ({
        dispositivo_id: disp.id, empresa_id: disp.empresa_id, codigo: String(u.codigo ?? "").trim().slice(0, 30),
        uid: Number.isFinite(+(u.uid as number)) && u.uid !== null ? +(u.uid as number) : null, nombre: limpiarNombre(u.nombre) || null,
        privilegio: +(u.privilegio as number) || 0,
        ultima_marcacion: FECHA.test(String(u.ultima || "")) ? String(u.ultima).slice(0, 19) : null,
        marcaciones: +(u.marcaciones as number) || 0, actualizado: new Date().toISOString(),
      })).filter((u: { codigo: string }) => u.codigo);

    let ligados = 0, movidos = 0, retirados = 0;
    if (d.reasignar === true && lista.length) {
      const { data: empsData } = await db.from("empleados").select("id, codigo_biometrico, nombres, apellidos, documento, activo").eq("empresa_id", disp.empresa_id);
      const emps = (empsData || []) as Emp[];
      const porCod = () => new Map(emps.map((e) => [String(e.codigo_biometrico ?? ""), e]));
      const apartar = async (e: Emp, codigo: string) => {
        let nuevo = `zk-${codigo}`, n = 1;
        while (emps.some((x) => String(x.codigo_biometrico) === nuevo)) nuevo = `zk-${codigo}-${++n}`;
        const { error } = await db.from("empleados").update({ codigo_biometrico: nuevo }).eq("id", e.id);
        if (!error) { e.codigo_biometrico = nuevo; movidos++; }
      };
      for (const u of lista as { codigo: string; nombre: string | null }[]) {
        if (!u.nombre) continue;
        const ficha = buscarPorNombre(u.nombre, emps);
        const ocupa = porCod().get(u.codigo);
        if (ficha && String(ficha.codigo_biometrico) === u.codigo) continue;
        if (ocupa && ocupa !== ficha) {
          // El código lo tiene otra persona (del reloj viejo): se le aparta su código
          const mismo = enComun(palabras(`${ocupa.nombres} ${ocupa.apellidos || ""}`), palabras(u.nombre)) >= 2;
          if (!mismo) await apartar(ocupa, u.codigo);
          else continue;
        }
        if (ficha) {
          const { error } = await db.from("empleados").update({ codigo_biometrico: u.codigo }).eq("id", ficha.id);
          if (!error) { ficha.codigo_biometrico = u.codigo; ligados++; }
        }
      }
      // Fichas sin nombre del reloj viejo que no están en este reloj: quedan inactivas
      const codigos = new Set(lista.map((u: { codigo: string }) => u.codigo));
      const sinNombre = emps.filter((e) => e.activo !== false && provisional(e) && String(e.documento || "").startsWith("ZK-") && !codigos.has(String(e.codigo_biometrico)));
      if (sinNombre.length) {
        const { error } = await db.from("empleados").update({ activo: false }).in("id", sinNombre.map((e) => e.id));
        if (!error) retirados = sinNombre.length;
      }
    }

    const codigos = new Set(lista.map((u: { codigo: string }) => u.codigo));
    const { data: antes } = await db.from("reloj_usuarios").select("codigo").eq("dispositivo_id", disp.id);
    const sobran = (antes || []).map((x) => x.codigo).filter((c) => !codigos.has(c));
    if (sobran.length) await db.from("reloj_usuarios").delete().eq("dispositivo_id", disp.id).in("codigo", sobran);
    for (let i = 0; i < lista.length; i += 500) {
      const { error } = await db.from("reloj_usuarios").upsert(lista.slice(i, i + 500), { onConflict: "dispositivo_id,codigo" });
      if (error) return responder({ error: "No se pudo guardar la lista de usuarios: " + error.message }, 400);
    }
    return responder({ ok: true, usuarios: lista.length, quitados: sobran.length, ligados, movidos, retirados });
  }

  // Órdenes pendientes para este reloj (poner nombre, eliminar usuario)
  if (d.accion === "comandos") {
    const { data } = await db.from("comandos_reloj").select("id, tipo, codigo, nombre")
      .eq("dispositivo_id", disp.id).eq("estado", "pendiente").order("id").limit(100);
    return responder({ ok: true, comandos: data || [] });
  }

  // Resultado de las órdenes que ejecutó el agente
  if (d.accion === "resultado") {
    const res = (Array.isArray(d.resultados) ? d.resultados : []).slice(0, 200);
    for (const r of res) {
      await db.from("comandos_reloj").update({ estado: r.ok ? "hecho" : "error", resultado: String(r.mensaje || "").slice(0, 300), hecho_en: new Date().toISOString() })
        .eq("id", +r.id).eq("dispositivo_id", disp.id).eq("estado", "pendiente");
    }
    return responder({ ok: true, actualizados: res.length });
  }

  if (d.accion !== "enviar") return responder({ error: "Acción no reconocida" }, 400);

  const marc = Array.isArray(d.marcaciones) ? d.marcaciones : [];
  if (marc.length > MAX_LOTE) return responder({ error: `Máximo ${MAX_LOTE} marcaciones por envío` }, 400);
  const validas = marc
    .map((m: { codigo: unknown; fecha_hora: unknown; tipo?: unknown }) => ({
      codigo: String(m.codigo ?? "").trim().slice(0, 30),
      fecha_hora: String(m.fecha_hora ?? "").replace("T", " ").slice(0, 19),
      tipo: m.tipo === "entrada" || m.tipo === "salida" ? m.tipo : null,
    }))
    .filter((m: { codigo: string; fecha_hora: string }) => m.codigo && FECHA.test(m.fecha_hora));

  // Empleados de la empresa por código del reloj
  const { data: emps } = await db.from("empleados").select("id, codigo_biometrico, nombres, apellidos, documento").eq("empresa_id", disp.empresa_id);
  const porCodigo = new Map((emps || []).map((e) => [String(e.codigo_biometrico), e.id]));
  const nombres = new Map((Array.isArray(d.usuarios) ? d.usuarios : [])
    .map((u: { codigo: unknown; nombre: unknown }) => [String(u.codigo), limpiarNombre(u.nombre)])
    .filter((x: [string, string]) => x[1]));

  // Si un empleado creado desde el reloj quedó sin nombre y ahora el reloj sí lo trae, se lo ponemos
  let renombrados = 0;
  for (const e of emps || []) {
    const n = nombres.get(String(e.codigo_biometrico)) as string | undefined;
    if (n && String(e.documento).startsWith("ZK-") && provisional(e)) {
      await db.from("empleados").update(separarNombre(n)).eq("id", e.id);
      renombrados++;
    }
  }

  // Crear fichas provisionales para códigos que marcan y aún no existen (igual que al importar un archivo)
  const faltan = [...new Set(validas.map((m: { codigo: string }) => m.codigo))].filter((c) => !porCodigo.has(c as string)) as string[];
  let creados = 0;
  if (faltan.length) {
    const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
    const { data: p } = await db.from("parametros_legales").select("smmlv").lte("vigente_desde", hoy)
      .order("vigente_desde", { ascending: false }).limit(1).maybeSingle();
    const primera = (c: string) => validas.filter((m: { codigo: string }) => m.codigo === c).map((m: { fecha_hora: string }) => m.fecha_hora).sort()[0].slice(0, 10);
    // Documento provisional único (el de un reloj anterior puede estar ocupado por otra ficha)
    const docs = new Set((emps || []).map((e) => String(e.documento)));
    const docLibre = (c: string) => { let d = `ZK-${c}`, n = 1; while (docs.has(d)) d = `ZK-${c}-${++n}`; docs.add(d); return d; };
    const filas = faltan.map((c) => ({
      empresa_id: disp.empresa_id, ...separarNombre((nombres.get(c) as string) || `Código ${c}`),
      documento: docLibre(c), codigo_biometrico: c, salario: p?.smmlv || 0, fecha_ingreso: primera(c),
    }));
    const { data: nuevos, error } = await db.from("empleados")
      .upsert(filas, { onConflict: "empresa_id,codigo_biometrico", ignoreDuplicates: true }).select("id, codigo_biometrico");
    if (error) return responder({ error: "No se pudieron crear los empleados: " + error.message }, 400);
    (nuevos || []).forEach((e) => porCodigo.set(String(e.codigo_biometrico), e.id));
    creados = nuevos?.length || 0;
  }

  let nuevas = 0;
  if (validas.length) {
    const filas = validas.map((m: { codigo: string; fecha_hora: string; tipo: string | null }) => ({
      empresa_id: disp.empresa_id, empleado_id: porCodigo.get(m.codigo) || null, codigo_biometrico: m.codigo,
      fecha_hora: m.fecha_hora, tipo: m.tipo, origen: "push", dispositivo_id: disp.id, anulada: false,
    }));
    const { data, error } = await db.from("marcaciones")
      .upsert(filas, { onConflict: "empresa_id,codigo_biometrico,fecha_hora", ignoreDuplicates: true }).select("id");
    if (error) return responder({ error: "No se pudieron guardar las marcaciones: " + error.message }, 400);
    nuevas = data?.length || 0;
  }

  const cambios: Record<string, unknown> = { ultimo_contacto: new Date().toISOString() };
  const max = validas.map((m: { fecha_hora: string }) => m.fecha_hora).sort().pop();
  if (max) cambios.ultimo_evento = max;
  if (d.info && typeof d.info === "object") {
    const i = d.info;
    cambios.info = { marca: i.marca, modelo: i.modelo, serial: i.serial, firmware: i.firmware, usuarios: i.usuarios, huellas: i.huellas, eventos: i.eventos, agente: i.agente };
    if (i.modelo) cambios.modelo = String(i.modelo).slice(0, 60);
  }
  await db.from("dispositivos").update(cambios).eq("id", disp.id);

  return responder({ ok: true, recibidas: marc.length, validas: validas.length, nuevas, empleados_creados: creados, renombrados });
});
