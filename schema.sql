-- =====================================================================
--  JORNAL · Nómina y asistencia para empresas colombianas
--  Soporte TI · Esquema de base de datos para Supabase (Postgres)
--
--  Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
--  Se puede correr una sola vez sobre un proyecto nuevo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Perfiles y roles
--    admin   → Soporte TI: ve y edita todo, incluidos parámetros legales
--    tecnico → Soporte TI: opera todas las empresas, sin tocar parámetros
--    cliente → usuario de una empresa cliente: solo ve las empresas que
--              tenga asignadas en usuarios_empresas
--    Todo usuario nuevo nace como 'cliente' sin empresas (no ve nada)
--    hasta que un admin lo asigne o le suba el rol.
-- ---------------------------------------------------------------------
create table if not exists public.usuarios_perfil (
  id          uuid primary key references auth.users(id) on delete cascade,
  nombre      text,
  rol         text not null default 'cliente' check (rol in ('admin','tecnico','cliente')),
  creado_en   timestamptz not null default now()
);

create or replace function public.crear_perfil_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.usuarios_perfil (id, nombre, rol)
  values (new.id, coalesce(new.raw_user_meta_data->>'nombre', new.email),
          'cliente')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists trg_crear_perfil on auth.users;
create trigger trg_crear_perfil
  after insert on auth.users
  for each row execute function public.crear_perfil_usuario();

create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.usuarios_perfil where id = auth.uid() and rol = 'admin');
$$;

create or replace function public.es_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.usuarios_perfil where id = auth.uid() and rol in ('admin','tecnico'));
$$;

-- ---------------------------------------------------------------------
-- 2. Empresas cliente
-- ---------------------------------------------------------------------
create table if not exists public.empresas (
  id                  uuid primary key default gen_random_uuid(),
  nombre              text not null,
  slug                text unique,          -- identificador del enlace: …/Jornal/?empresa=la-rufina
  nit                 text,
  ciudad              text,
  periodicidad        text not null default 'quincenal' check (periodicidad in ('quincenal','mensual')),
  -- Art. 114-1 E.T.: personas jurídicas exoneradas de salud empleador, SENA e ICBF
  -- para trabajadores que devenguen menos de 10 SMMLV
  exonerada_aportes   boolean not null default true,
  activa              boolean not null default true,
  creado_en           timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3. Empleados
-- ---------------------------------------------------------------------
create table if not exists public.empleados (
  id                   uuid primary key default gen_random_uuid(),
  empresa_id           uuid not null references public.empresas(id) on delete cascade,
  documento            text not null,
  nombres              text not null,
  apellidos            text not null default '',
  cargo                text,
  salario              numeric(14,2) not null check (salario >= 0),
  tipo_salario         text not null default 'ordinario' check (tipo_salario in ('ordinario','integral')),
  tipo_contrato        text not null default 'indefinido' check (tipo_contrato in ('indefinido','fijo','obra_labor','aprendizaje')),
  fecha_ingreso        date not null,
  fecha_retiro         date,
  dias_laborales_semana int not null default 6 check (dias_laborales_semana between 1 and 7),
  auxilio_transporte   boolean not null default true,  -- se aplica solo si salario <= 2 SMMLV
  eps                  text,
  afp                  text,
  ccf                  text,
  arl_riesgo           int not null default 1 check (arl_riesgo between 1 and 5),
  codigo_biometrico    text,          -- ID del usuario en el reloj (ZKTeco, etc.)
  activo               boolean not null default true,
  creado_en            timestamptz not null default now(),
  unique (empresa_id, documento),
  unique (empresa_id, codigo_biometrico)
);
create index if not exists idx_empleados_empresa on public.empleados(empresa_id);

-- ---------------------------------------------------------------------
-- 3b. Usuarios de las empresas cliente (acceso por empresa)
-- ---------------------------------------------------------------------
create table if not exists public.usuarios_empresas (
  usuario_id  uuid not null references auth.users(id) on delete cascade,
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  creado_en   timestamptz not null default now(),
  primary key (usuario_id, empresa_id)
);

create or replace function public.puede_ver_empresa(eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_staff()
      or exists (select 1 from public.usuarios_empresas where usuario_id = auth.uid() and empresa_id = eid);
$$;

-- ---------------------------------------------------------------------
-- 3c. Dispositivos biométricos por empresa
--     modo push    → el reloj envía las marcaciones (ZKTeco ADMS / nube)
--     modo pull    → un agente o servidor las consulta por IP:puerto
--     modo archivo → se suben a mano (USB / exportación)
-- ---------------------------------------------------------------------
create table if not exists public.dispositivos (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references public.empresas(id) on delete cascade,
  nombre           text not null,                 -- ej. "Portería principal"
  marca            text not null default 'ZKTeco',
  modelo           text,
  serial           text unique,                   -- el reloj se identifica con su número de serie
  ubicacion        text,
  modo             text not null default 'push' check (modo in ('push','pull','archivo')),
  ip               text,
  puerto           int default 4370,
  activo           boolean not null default true,
  ultimo_contacto  timestamptz,
  creado_en        timestamptz not null default now()
);
create index if not exists idx_dispositivos_empresa on public.dispositivos(empresa_id);

-- ---------------------------------------------------------------------
-- 4. Marcaciones del biométrico
--    Se guardan crudas; el emparejamiento entrada/salida y el cálculo de
--    recargos los hace el motor (calculo.js) al liquidar.
-- ---------------------------------------------------------------------
create table if not exists public.marcaciones (
  id                 bigint generated always as identity primary key,
  empresa_id         uuid not null references public.empresas(id) on delete cascade,
  empleado_id        uuid references public.empleados(id) on delete set null,
  codigo_biometrico  text not null,
  fecha_hora         timestamp not null,          -- hora local del reloj (Colombia, sin zona)
  origen             text not null default 'archivo' check (origen in ('archivo','push','manual')),
  tipo               text check (tipo in ('entrada','salida')),   -- lo que reporta el reloj, si lo trae
  dispositivo_id     uuid references public.dispositivos(id) on delete set null,
  anulada            boolean not null default false,
  observacion        text,
  creado_en          timestamptz not null default now(),
  unique (empresa_id, codigo_biometrico, fecha_hora)   -- evita duplicados al reimportar
);
create index if not exists idx_marcaciones_empresa_fecha on public.marcaciones(empresa_id, fecha_hora);

-- ---------------------------------------------------------------------
-- 5. Parámetros legales con vigencia
--    Nunca se "editan" valores pasados: se agrega una fila nueva con su
--    fecha de vigencia. El motor toma, para cada día, la fila vigente.
-- ---------------------------------------------------------------------
create table if not exists public.parametros_legales (
  id                     bigint generated always as identity primary key,
  vigente_desde          date not null unique,
  smmlv                  numeric(14,2) not null,
  auxilio_transporte     numeric(14,2) not null,
  jornada_semanal        numeric(5,2) not null,     -- horas
  inicio_nocturno        time not null default '19:00',
  fin_nocturno           time not null default '06:00',
  recargo_nocturno       numeric(6,4) not null,     -- 0.35 = 35 %
  recargo_dominical      numeric(6,4) not null,     -- 0.90 = 90 %
  extra_diurna           numeric(6,4) not null,     -- 0.25
  extra_nocturna         numeric(6,4) not null,     -- 0.75
  norma                  text
);

insert into public.parametros_legales
  (vigente_desde, smmlv, auxilio_transporte, jornada_semanal, recargo_nocturno, recargo_dominical, extra_diurna, extra_nocturna, norma)
values
  ('2026-01-01', 1750905, 249095, 44, 0.35, 0.80, 0.25, 0.75, 'Dec. 1469 y 1470 de 2025; Ley 2466 de 2025 (dominical 80 %); jornada 44 h'),
  ('2026-07-01', 1750905, 249095, 44, 0.35, 0.90, 0.25, 0.75, 'Ley 2466 de 2025 art. 14: dominical/festivo 90 %'),
  ('2026-07-15', 1750905, 249095, 42, 0.35, 0.90, 0.25, 0.75, 'Ley 2101 de 2021: jornada 42 h semanales')
on conflict (vigente_desde) do nothing;

-- ---------------------------------------------------------------------
-- 6. Periodos de nómina
--    Al cerrar un periodo se guarda la foto del cálculo (resultado jsonb)
--    para que cambios posteriores no alteren lo ya pagado.
-- ---------------------------------------------------------------------
create table if not exists public.periodos (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  fecha_inicio   date not null,
  fecha_fin      date not null,
  estado         text not null default 'abierto' check (estado in ('abierto','cerrado')),
  resultado      jsonb,
  cerrado_por    uuid references auth.users(id),
  cerrado_en     timestamptz,
  creado_en      timestamptz not null default now(),
  check (fecha_fin >= fecha_inicio),
  unique (empresa_id, fecha_inicio, fecha_fin)
);

-- ---------------------------------------------------------------------
-- 7. Novedades del periodo (bonificaciones, descuentos, incapacidades…)
-- ---------------------------------------------------------------------
create table if not exists public.novedades (
  id            bigint generated always as identity primary key,
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  empleado_id   uuid not null references public.empleados(id) on delete cascade,
  fecha         date not null,
  tipo          text not null check (tipo in ('bonificacion_salarial','bonificacion_no_salarial','descuento','prestamo','incapacidad','licencia_no_remunerada','vacaciones')),
  valor         numeric(14,2) not null default 0,
  dias          numeric(5,2) not null default 0,
  descripcion   text,
  creado_en     timestamptz not null default now()
);
create index if not exists idx_novedades_empleado_fecha on public.novedades(empleado_id, fecha);

-- =====================================================================
-- 8. Seguridad (Row Level Security)
--    Soporte TI (admin/tecnico) ve todas las empresas; los usuarios
--    'cliente' solo ven las empresas que tienen asignadas.
-- =====================================================================
alter table public.usuarios_perfil     enable row level security;
alter table public.usuarios_empresas   enable row level security;
alter table public.empresas            enable row level security;
alter table public.dispositivos        enable row level security;
alter table public.empleados           enable row level security;
alter table public.marcaciones         enable row level security;
alter table public.parametros_legales  enable row level security;
alter table public.periodos            enable row level security;
alter table public.novedades           enable row level security;

-- Perfiles: cada quien ve el suyo; el admin ve y edita todos
drop policy if exists perfil_select on public.usuarios_perfil;
create policy perfil_select on public.usuarios_perfil for select to authenticated
  using (id = (select auth.uid()) or public.es_admin());
drop policy if exists perfil_admin on public.usuarios_perfil;
create policy perfil_admin on public.usuarios_perfil for update to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- Asignación de usuarios a empresas: solo el admin la administra
drop policy if exists ue_select on public.usuarios_empresas;
create policy ue_select on public.usuarios_empresas for select to authenticated
  using (usuario_id = (select auth.uid()) or public.es_staff());
drop policy if exists ue_admin on public.usuarios_empresas;
create policy ue_admin on public.usuarios_empresas for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- Empresas: el staff las crea y edita; el cliente solo ve las suyas
drop policy if exists empresas_select on public.empresas;
create policy empresas_select on public.empresas for select to authenticated
  using (public.puede_ver_empresa(id));
drop policy if exists empresas_staff on public.empresas;
create policy empresas_staff on public.empresas for all to authenticated
  using (public.es_staff()) with check (public.es_staff());

-- Dispositivos: los configura el staff; el cliente los ve
drop policy if exists dispositivos_select on public.dispositivos;
create policy dispositivos_select on public.dispositivos for select to authenticated
  using (public.puede_ver_empresa(empresa_id));
drop policy if exists dispositivos_staff on public.dispositivos;
create policy dispositivos_staff on public.dispositivos for all to authenticated
  using (public.es_staff()) with check (public.es_staff());

-- Datos de nómina por empresa: quien pueda ver la empresa los opera
do $$
declare t text;
begin
  foreach t in array array['empleados','marcaciones','novedades'] loop
    execute format('drop policy if exists %1$s_rw on public.%1$s', t);
    execute format('create policy %1$s_rw on public.%1$s for all to authenticated using (public.puede_ver_empresa(empresa_id)) with check (public.puede_ver_empresa(empresa_id))', t);
  end loop;
end $$;

-- Periodos: un periodo cerrado solo lo modifica o borra un admin
drop policy if exists periodos_select on public.periodos;
drop policy if exists periodos_insert on public.periodos;
drop policy if exists periodos_update on public.periodos;
drop policy if exists periodos_delete on public.periodos;
create policy periodos_select on public.periodos for select to authenticated
  using (public.puede_ver_empresa(empresa_id));
create policy periodos_insert on public.periodos for insert to authenticated
  with check (public.puede_ver_empresa(empresa_id));
create policy periodos_update on public.periodos for update to authenticated
  using (public.puede_ver_empresa(empresa_id) and (estado = 'abierto' or public.es_admin()))
  with check (public.puede_ver_empresa(empresa_id));
create policy periodos_delete on public.periodos for delete to authenticated
  using (public.puede_ver_empresa(empresa_id) and (estado = 'abierto' or public.es_admin()));

-- Parámetros legales: todos leen, solo admin modifica
drop policy if exists parametros_select on public.parametros_legales;
create policy parametros_select on public.parametros_legales for select to authenticated using (true);
drop policy if exists parametros_admin on public.parametros_legales;
create policy parametros_admin on public.parametros_legales for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- Índices para las llaves foráneas usadas en las políticas
create index if not exists idx_usuarios_empresas_empresa on public.usuarios_empresas(empresa_id);
create index if not exists idx_marcaciones_empleado on public.marcaciones(empleado_id);
create index if not exists idx_marcaciones_dispositivo on public.marcaciones(dispositivo_id);
create index if not exists idx_novedades_empresa on public.novedades(empresa_id);
create index if not exists idx_periodos_cerrado_por on public.periodos(cerrado_por);

-- =====================================================================
-- 9. Enlace por empresa y administración de usuarios
--    (se puede correr sobre una base creada con una versión anterior)
-- =====================================================================
alter table public.empresas    add column if not exists slug text;
create unique index if not exists empresas_slug_key on public.empresas(slug);
alter table public.marcaciones add column if not exists tipo text;
do $$ begin
  alter table public.marcaciones add constraint marcaciones_tipo_check check (tipo in ('entrada','salida'));
exception when duplicate_object then null; end $$;

-- Nombre de la empresa para la pantalla de ingreso del enlace (sin iniciar sesión)
create or replace function public.empresa_por_slug(p_slug text)
returns table (id uuid, nombre text)
language sql stable security definer set search_path = public as $$
  select e.id, e.nombre from public.empresas e where e.slug = lower(p_slug) and e.activa;
$$;

-- Dar acceso a un usuario (ya creado en Authentication) a una empresa
create or replace function public.asignar_usuario_empresa(p_email text, p_empresa uuid)
returns text language plpgsql security definer set search_path = public, auth as $$
declare v_id uuid;
begin
  if not public.es_admin() then raise exception 'Solo un administrador puede dar accesos'; end if;
  select u.id into v_id from auth.users u where lower(u.email) = lower(trim(p_email));
  if v_id is null then
    raise exception 'No existe un usuario con el correo %. Créalo primero en Supabase → Authentication → Users.', p_email;
  end if;
  insert into public.usuarios_empresas (usuario_id, empresa_id) values (v_id, p_empresa) on conflict do nothing;
  return 'ok';
end $$;

create or replace function public.quitar_usuario_empresa(p_usuario uuid, p_empresa uuid)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo un administrador puede quitar accesos'; end if;
  delete from public.usuarios_empresas where usuario_id = p_usuario and empresa_id = p_empresa;
  return 'ok';
end $$;

-- Usuarios con acceso a una empresa (para la pantalla de Empresas)
create or replace function public.usuarios_de_empresa(p_empresa uuid)
returns table (usuario_id uuid, email text, rol text)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text, p.rol
  from public.usuarios_empresas ue
  join auth.users u on u.id = ue.usuario_id
  left join public.usuarios_perfil p on p.id = u.id
  where ue.empresa_id = p_empresa and public.es_staff();
$$;

-- Permisos de ejecución: solo lo necesario para cada rol
revoke execute on function public.asignar_usuario_empresa(text, uuid) from public, anon;
revoke execute on function public.quitar_usuario_empresa(uuid, uuid) from public, anon;
revoke execute on function public.usuarios_de_empresa(uuid) from public, anon;
grant execute on function public.asignar_usuario_empresa(text, uuid) to authenticated;
grant execute on function public.quitar_usuario_empresa(uuid, uuid) to authenticated;
grant execute on function public.usuarios_de_empresa(uuid) to authenticated;
grant execute on function public.empresa_por_slug(text) to anon, authenticated;

-- =====================================================================
-- 10. Administración de usuarios desde la app (pestaña Usuarios)
--     Las invitaciones por correo las hace la Edge Function
--     supabase/functions/invitar-usuario (usa la llave de servicio).
-- =====================================================================
create or replace function public.listar_usuarios()
returns table (usuario_id uuid, email text, nombre text, rol text, ultimo_ingreso timestamptz, invitado_en timestamptz, confirmado boolean, empresas jsonb)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text, p.nombre, coalesce(p.rol, 'cliente'), u.last_sign_in_at, u.invited_at,
         (u.email_confirmed_at is not null),
         coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre) order by e.nombre)
                   from public.usuarios_empresas ue join public.empresas e on e.id = ue.empresa_id
                   where ue.usuario_id = u.id), '[]'::jsonb)
  from auth.users u left join public.usuarios_perfil p on p.id = u.id
  where public.es_admin()
  order by u.email;
$$;

create or replace function public.cambiar_rol_usuario(p_usuario uuid, p_rol text)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo un administrador puede cambiar roles'; end if;
  if p_rol not in ('admin','tecnico','cliente') then raise exception 'Rol no válido'; end if;
  if p_usuario = auth.uid() and p_rol <> 'admin' then raise exception 'No puedes quitarte tu propio rol de administrador'; end if;
  insert into public.usuarios_perfil (id, rol) values (p_usuario, p_rol)
  on conflict (id) do update set rol = excluded.rol;
  return 'ok';
end $$;

create or replace function public.asignar_empresa_usuario(p_usuario uuid, p_empresa uuid)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo un administrador puede dar accesos'; end if;
  insert into public.usuarios_empresas (usuario_id, empresa_id) values (p_usuario, p_empresa) on conflict do nothing;
  return 'ok';
end $$;

revoke execute on function public.listar_usuarios() from public, anon;
revoke execute on function public.cambiar_rol_usuario(uuid, text) from public, anon;
revoke execute on function public.asignar_empresa_usuario(uuid, uuid) from public, anon;
grant execute on function public.listar_usuarios() to authenticated;
grant execute on function public.cambiar_rol_usuario(uuid, text) to authenticated;
grant execute on function public.asignar_empresa_usuario(uuid, uuid) to authenticated;

-- Usuarios creados por el administrador (sin correo): la pestaña Usuarios usa esta función.
-- La creación, el restablecimiento de contraseñas y la eliminación los hace la
-- Edge Function supabase/functions/gestionar-usuarios.
create or replace function public.usuarios_jornal()
returns table (usuario_id uuid, usuario text, email text, nombre text, rol text, ultimo_ingreso timestamptz, debe_cambiar boolean, empresas jsonb)
language sql stable security definer set search_path = public, auth as $$
  select u.id,
         coalesce(u.raw_user_meta_data->>'usuario', u.email::text),
         u.email::text, coalesce(u.raw_user_meta_data->>'nombre', p.nombre), coalesce(p.rol, 'cliente'), u.last_sign_in_at,
         coalesce((u.raw_user_meta_data->>'debe_cambiar_clave')::boolean, false),
         coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre) order by e.nombre)
                   from public.usuarios_empresas ue join public.empresas e on e.id = ue.empresa_id
                   where ue.usuario_id = u.id), '[]'::jsonb)
  from auth.users u left join public.usuarios_perfil p on p.id = u.id
  where public.es_admin()
  order by 2;
$$;
revoke execute on function public.usuarios_jornal() from public, anon;
grant execute on function public.usuarios_jornal() to authenticated;

-- Integración futura con el biométrico: foto y datos de huella/rostro/tarjeta del empleado
alter table public.empleados add column if not exists foto_url text;
alter table public.empleados add column if not exists datos_biometrico jsonb;

-- =====================================================================
-- 11. Endurecimiento de seguridad
-- =====================================================================
-- Funciones internas: nadie sin sesión puede llamarlas
revoke execute on function public.es_admin() from public, anon;
revoke execute on function public.es_staff() from public, anon;
revoke execute on function public.puede_ver_empresa(uuid) from public, anon;
revoke execute on function public.crear_perfil_usuario() from public, anon, authenticated;
grant execute on function public.es_admin() to authenticated;
grant execute on function public.es_staff() to authenticated;
grant execute on function public.puede_ver_empresa(uuid) to authenticated;
revoke execute on function public.listar_usuarios() from public, anon, authenticated;
revoke execute on function public.asignar_usuario_empresa(text, uuid) from public, anon, authenticated;

-- Registro de auditoría: quién cambió qué y cuándo (solo lo lee un administrador)
create table if not exists public.auditoria (
  id          bigint generated always as identity primary key,
  fecha       timestamptz not null default now(),
  usuario_id  uuid,
  tabla       text not null,
  operacion   text not null,
  empresa_id  uuid,
  registro    text,
  antes       jsonb,
  despues     jsonb
);
create index if not exists idx_auditoria_empresa_fecha on public.auditoria(empresa_id, fecha desc);
alter table public.auditoria enable row level security;
drop policy if exists auditoria_admin on public.auditoria;
create policy auditoria_admin on public.auditoria for select to authenticated using (public.es_admin());

create or replace function public.registrar_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_antes   jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_despues jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_fila    jsonb := coalesce(v_despues, v_antes);
begin
  insert into public.auditoria (usuario_id, tabla, operacion, empresa_id, registro, antes, despues)
  values (auth.uid(), tg_table_name, tg_op,
          nullif(coalesce(v_fila->>'empresa_id', case when tg_table_name = 'empresas' then v_fila->>'id' end), '')::uuid,
          coalesce(v_fila->>'id', v_fila->>'usuario_id'),
          v_antes - 'resultado', v_despues - 'resultado');
  return coalesce(new, old);
end $$;
revoke execute on function public.registrar_auditoria() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['empleados','novedades','periodos','empresas','dispositivos','usuarios_perfil','usuarios_empresas','parametros_legales'] loop
    execute format('drop trigger if exists aud_%1$s on public.%1$s', t);
    execute format('create trigger aud_%1$s after insert or update or delete on public.%1$s for each row execute function public.registrar_auditoria()', t);
  end loop;
end $$;
-- Marcaciones: solo las manuales y cualquier modificación o borrado
drop trigger if exists aud_marc_manual on public.marcaciones;
create trigger aud_marc_manual after insert on public.marcaciones for each row when (new.origen = 'manual') execute function public.registrar_auditoria();
drop trigger if exists aud_marc_cambios on public.marcaciones;
create trigger aud_marc_cambios after update or delete on public.marcaciones for each row execute function public.registrar_auditoria();

-- ---------------------------------------------------------------------
-- 12. Relojes conectados por el agente (2026-10-14)
--     El agente del PC envía marcaciones a la Edge Function
--     "recibir-marcaciones" con una llave propia de cada reloj; aquí solo
--     se guarda su huella SHA-256.
-- ---------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;
alter table public.dispositivos add column if not exists token_hash text unique;
alter table public.dispositivos add column if not exists ultimo_evento timestamp;
alter table public.dispositivos add column if not exists info jsonb;
alter table public.dispositivos alter column modo set default 'pull';

create or replace function public.generar_llave_dispositivo(p_dispositivo uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_llave text;
begin
  if not public.es_admin() then raise exception 'Solo un administrador puede generar llaves'; end if;
  if not exists (select 1 from public.dispositivos where id = p_dispositivo) then raise exception 'El reloj no existe'; end if;
  v_llave := 'jrn_' || encode(extensions.gen_random_bytes(24), 'hex');
  update public.dispositivos set token_hash = encode(extensions.digest(v_llave, 'sha256'), 'hex') where id = p_dispositivo;
  return v_llave;
end $$;
revoke all on function public.generar_llave_dispositivo(uuid) from public, anon;
grant execute on function public.generar_llave_dispositivo(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 13. Usuarios del reloj y órdenes para el reloj (2026-10-14)
--     reloj_usuarios: copia de los usuarios que tiene cada reloj (la manda el agente)
--     comandos_reloj: órdenes que Jornal deja para que el agente las ejecute en el reloj
--                     (poner nombre, eliminar usuario)
-- ---------------------------------------------------------------------
create table if not exists public.reloj_usuarios (
  dispositivo_id    uuid not null references public.dispositivos(id) on delete cascade,
  empresa_id        uuid not null references public.empresas(id) on delete cascade,
  codigo            text not null,
  uid               int,
  nombre            text,
  privilegio        int default 0,
  ultima_marcacion  timestamp,
  marcaciones       int default 0,
  actualizado       timestamptz not null default now(),
  primary key (dispositivo_id, codigo)
);
create index if not exists idx_reloj_usuarios_empresa on public.reloj_usuarios(empresa_id);

create table if not exists public.comandos_reloj (
  id              bigint generated always as identity primary key,
  dispositivo_id  uuid not null references public.dispositivos(id) on delete cascade,
  empresa_id      uuid not null references public.empresas(id) on delete cascade,
  tipo            text not null check (tipo in ('nombre','eliminar')),
  codigo          text not null,
  nombre          text,
  estado          text not null default 'pendiente' check (estado in ('pendiente','hecho','error','cancelado')),
  resultado       text,
  creado_por      uuid default auth.uid(),
  creado_en       timestamptz not null default now(),
  hecho_en        timestamptz
);
create index if not exists idx_comandos_pendientes on public.comandos_reloj(dispositivo_id) where estado = 'pendiente';

alter table public.reloj_usuarios enable row level security;
alter table public.comandos_reloj enable row level security;
drop policy if exists reloj_usuarios_select on public.reloj_usuarios;
create policy reloj_usuarios_select on public.reloj_usuarios for select to authenticated
  using (public.puede_ver_empresa(empresa_id));
drop policy if exists comandos_select on public.comandos_reloj;
create policy comandos_select on public.comandos_reloj for select to authenticated
  using (public.puede_ver_empresa(empresa_id));
drop policy if exists comandos_staff on public.comandos_reloj;
create policy comandos_staff on public.comandos_reloj for all to authenticated
  using (public.es_staff()) with check (public.es_staff());

-- Si en Jornal le cambian el nombre a un empleado, se deja la orden de ponerlo también en el reloj.
-- No aplica cuando el cambio viene del propio reloj (la función usa la llave de servicio).
create or replace function public.nombre_al_reloj() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if new.codigo_biometrico is null then return new; end if;
  if (new.nombres, new.apellidos) is not distinct from (old.nombres, old.apellidos) then return new; end if;
  if trim(new.nombres || ' ' || new.apellidos) !~ '[A-Za-zÁÉÍÓÚÑÜáéíóúñü]{2,}' then return new; end if;
  update public.comandos_reloj set estado = 'cancelado'
    where estado = 'pendiente' and tipo = 'nombre' and empresa_id = new.empresa_id and codigo = new.codigo_biometrico;
  insert into public.comandos_reloj (dispositivo_id, empresa_id, tipo, codigo, nombre)
    select d.id, new.empresa_id, 'nombre', new.codigo_biometrico, trim(new.nombres || ' ' || new.apellidos)
    from public.dispositivos d where d.empresa_id = new.empresa_id and d.activo and d.token_hash is not null;
  return new;
end $$;
create or replace trigger trg_nombre_al_reloj after update of nombres, apellidos on public.empleados
  for each row execute function public.nombre_al_reloj();

-- 14. Empleados en nómina o solo asistencia (2026-10-22)
alter table public.empleados add column if not exists en_nomina boolean not null default true;

-- 15. Horas extra compensadas en tiempo (2026-10-22)
alter table public.empresas add column if not exists extras_en_tiempo boolean not null default false;

-- 16. Horarios programados por persona y día (2026-10-22)
create table if not exists public.horarios (
  id            bigint generated always as identity primary key,
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  empleado_id   uuid not null references public.empleados(id) on delete cascade,
  fecha         date not null,
  estado        text not null default 'trabaja' check (estado in ('trabaja','descanso','vacaciones','incapacidad','permiso')),
  am_entrada    time, am_salida time,
  pm_entrada    time, pm_salida time,
  funcion       text,
  actualizado   timestamptz not null default now(),
  unique (empleado_id, fecha)
);
create index if not exists idx_horarios_empresa_fecha on public.horarios(empresa_id, fecha);
alter table public.horarios enable row level security;
create policy horarios_ver on public.horarios for select to authenticated using (public.puede_ver_empresa(empresa_id));
create policy horarios_editar on public.horarios for insert to authenticated with check (public.puede_ver_empresa(empresa_id));
create policy horarios_cambiar on public.horarios for update to authenticated using (public.puede_ver_empresa(empresa_id)) with check (public.puede_ver_empresa(empresa_id));
create policy horarios_quitar on public.horarios for delete to authenticated using (public.puede_ver_empresa(empresa_id));

-- 17. Áreas (cocina, servicio, host…) por empleado y por día de horario (2026-10-22)
alter table public.empleados add column if not exists area text;
alter table public.horarios add column if not exists area text;

-- 18. Marcación con rostro desde tablet (2026-11-03)
alter table public.dispositivos add column if not exists tipo text not null default 'reloj';   -- 'reloj' | 'tablet'
alter table public.dispositivos add column if not exists sede_lat double precision;
alter table public.dispositivos add column if not exists sede_lon double precision;
alter table public.dispositivos add column if not exists sede_radio int not null default 150;
alter table public.marcaciones add column if not exists metodo text;                -- 'rostro' cuando viene de la tablet
alter table public.marcaciones add column if not exists lat double precision;
alter table public.marcaciones add column if not exists lon double precision;
alter table public.marcaciones add column if not exists precision_m real;
alter table public.marcaciones add column if not exists distancia_m real;
alter table public.marcaciones add column if not exists fuera_zona boolean;
alter table public.marcaciones add column if not exists similitud real;
alter table public.empleados add column if not exists autoriza_biometria date;      -- fecha de la autorización (Ley 1581)
create table if not exists public.rostros (
  id           bigint generated always as identity primary key,
  empresa_id   uuid not null references public.empresas(id) on delete cascade,
  empleado_id  uuid not null references public.empleados(id) on delete cascade,
  embedding    real[] not null,          -- huella numérica del rostro (no es la foto)
  pose         text, calidad real,
  creado_por   uuid default auth.uid(),
  creado_en    timestamptz not null default now()
);
create index if not exists idx_rostros_empresa on public.rostros(empresa_id);
alter table public.rostros enable row level security;
create policy rostros_staff on public.rostros for all to authenticated using (public.es_staff()) with check (public.es_staff());
create policy rostros_empresa on public.rostros for all to authenticated using (public.puede_ver_empresa(empresa_id)) with check (public.puede_ver_empresa(empresa_id));

-- =====================================================================
-- 19. Sede de la empresa (marcación con la sesión del usuario, sin llave)
--     y cierre de funciones internas (solo las usan los triggers)
-- =====================================================================
alter table public.empresas add column if not exists sede_lat double precision;
alter table public.empresas add column if not exists sede_lon double precision;
alter table public.empresas add column if not exists sede_radio int not null default 150;
revoke execute on function public.nombre_al_reloj() from public, anon, authenticated;
revoke execute on function public.crear_perfil_usuario() from public, anon, authenticated;
revoke execute on function public.registrar_auditoria() from public, anon, authenticated;

-- =====================================================================
-- 20. Parámetros propios de cada empresa y forma/medio de pago por empleado
-- =====================================================================
alter table public.empresas add column if not exists recargo_unico numeric;          -- mismo % para todos los recargos (null = ley)
alter table public.empresas add column if not exists forma_pago text not null default 'mensual';   -- mensual | dia | hora
alter table public.empresas add column if not exists medio_pago text not null default 'transferencia'; -- transferencia | billetera | efectivo | cheque
alter table public.empresas add column if not exists jornada_semanal numeric;        -- jornada pactada (null = legal)
alter table public.empresas add column if not exists tolerancia_min int not null default 10;
alter table public.empresas add column if not exists almuerzo_min int not null default 0;
alter table public.empresas add column if not exists almuerzo_desde_h numeric not null default 6;
alter table public.empresas add column if not exists areas text[];
alter table public.empresas add column if not exists cargos text[];
alter table public.empresas add column if not exists marcar_fuera_sede text not null default 'permitir'; -- permitir | bloquear
alter table public.empleados add column if not exists forma_pago text;               -- null = la de la empresa
alter table public.empleados add column if not exists medio_pago text;
alter table public.empleados add column if not exists banco text;
alter table public.empleados add column if not exists tipo_cuenta text;
alter table public.empleados add column if not exists numero_cuenta text;

-- =====================================================================
-- 21. Cortes de nómina por empresa (dic 2026)
--     dia_corte = día en que cierra el 1er corte. Ej. 13 → cortes del 29 al 13 y del 14 al 28.
--     Vacío = quincenas de calendario (1–15 y 16–fin de mes).
-- =====================================================================
alter table public.empresas add column if not exists dia_corte int check (dia_corte between 1 and 27);

-- =====================================================================
-- 22. Talento humano (dic 2026): contrato, contacto y banco de horas
-- =====================================================================
alter table public.empleados add column if not exists fecha_fin_contrato date;   -- avisa 45 días antes si es fijo
alter table public.empleados add column if not exists celular text;              -- para enviar el desprendible por WhatsApp
alter table public.empleados add column if not exists correo text;
alter table public.empleados add column if not exists fecha_nacimiento date;
alter table public.empresas add column if not exists banco_horas_desde date;     -- desde cuándo se suma el banco de horas

-- =====================================================================
-- 23. % propios de domingo y festivo por empresa (dic 2026)
--     Se pagan ADEMÁS del salario. Vacío = recargo único o el de ley.
-- =====================================================================
alter table public.empresas add column if not exists recargo_dominical_emp numeric(6,4) check (recargo_dominical_emp >= 0 and recargo_dominical_emp <= 4);
alter table public.empresas add column if not exists recargo_festivo_emp numeric(6,4) check (recargo_festivo_emp >= 0 and recargo_festivo_emp <= 4);

-- =====================================================================
-- 24. Horario personal compartible (dic 2026)
--     Cada empleado tiene un enlace secreto para ver SU horario y sus marcaciones
--     sin iniciar sesión: zanetti10.github.io/Jornal/horario.html?t=<token>.
--     El token es aleatorio (2 UUID v4, 64 caracteres), no es el id del empleado,
--     y se puede cambiar para invalidar un enlace que se haya filtrado.
-- =====================================================================
alter table public.empleados add column if not exists token_horario text;
update public.empleados set token_horario = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where token_horario is null;
alter table public.empleados alter column token_horario set default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
create unique index if not exists empleados_token_horario_key on public.empleados(token_horario);

-- Cambia el enlace de una persona (solo quien administra esa empresa)
create or replace function public.nuevo_token_horario(p_empleado uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_emp uuid; v_tok text;
begin
  select empresa_id into v_emp from public.empleados where id = p_empleado;
  if v_emp is null or not public.puede_ver_empresa(v_emp) then raise exception 'Sin permiso'; end if;
  v_tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  update public.empleados set token_horario = v_tok where id = p_empleado;
  return v_tok;
end $$;
revoke all on function public.nuevo_token_horario(uuid) from public, anon;
grant execute on function public.nuevo_token_horario(uuid) to authenticated;

-- Lo que ve la persona con su enlace: su nombre, la empresa, sus turnos y sus marcaciones
-- de la semana pasada, esta y la siguiente. Nada de salario ni datos de otras personas.
create or replace function public.mi_horario(p_token text)
returns json language plpgsql stable security definer set search_path = public as $$
declare e record; v_hoy date := (now() at time zone 'America/Bogota')::date; v_ini date; v_fin date;
begin
  if p_token is null or length(p_token) < 40 then return null; end if;
  select em.id, em.nombres, em.empresa_id, em.codigo_biometrico, emp.nombre as empresa, emp.jornada_semanal
    into e from public.empleados em join public.empresas emp on emp.id = em.empresa_id
   where em.token_horario = p_token and em.activo is not false and (em.fecha_retiro is null or em.fecha_retiro >= v_hoy);
  if not found then return null; end if;
  v_ini := date_trunc('week', v_hoy)::date - 7;   -- lunes de la semana pasada
  v_fin := v_ini + 20;                             -- domingo de la semana siguiente
  return json_build_object(
    'nombre', split_part(trim(e.nombres), ' ', 1),
    'empresa', e.empresa,
    'jornada', e.jornada_semanal,
    'hoy', v_hoy, 'desde', v_ini, 'hasta', v_fin,
    'turnos', coalesce((select json_agg(json_build_object('fecha', h.fecha, 'estado', h.estado,
        'am_entrada', to_char(h.am_entrada, 'HH24:MI'), 'am_salida', to_char(h.am_salida, 'HH24:MI'),
        'pm_entrada', to_char(h.pm_entrada, 'HH24:MI'), 'pm_salida', to_char(h.pm_salida, 'HH24:MI'),
        'funcion', h.funcion) order by h.fecha)
      from public.horarios h where h.empleado_id = e.id and h.fecha between v_ini and v_fin), '[]'::json),
    'marcas', coalesce((select json_agg(to_char(m.fecha_hora, 'YYYY-MM-DD"T"HH24:MI') order by m.fecha_hora)
      from public.marcaciones m where m.empresa_id = e.empresa_id and m.anulada = false
        and (m.empleado_id = e.id or (m.empleado_id is null and m.codigo_biometrico = e.codigo_biometrico))
        and m.fecha_hora >= v_ini and m.fecha_hora < least(v_fin, v_hoy) + 2), '[]'::json)
  );
end $$;
revoke all on function public.mi_horario(text) from public;
grant execute on function public.mi_horario(text) to anon, authenticated;

-- =====================================================================
-- 25. Permisos de horarios por usuario (dic 2026)
--   · Nadie edita horarios salvo administradores/técnicos de Soporte TI y los usuarios
--     a los que el administrador les active "Edita horarios" en esa empresa.
--   · Tipo de acceso por empresa:
--       completo → ve todo lo de su empresa (Talento Humano)
--       lider    → SOLO ve horarios de sus áreas y los nombres de esas personas
--                  (no ve salarios, nómina, marcaciones ni datos personales)
--   · areas: si se llenan, solo puede ver/editar esas áreas (vacío = todas).
-- =====================================================================
alter table public.usuarios_empresas add column if not exists acceso text not null default 'completo';
alter table public.usuarios_empresas add column if not exists edita_horarios boolean not null default false;
alter table public.usuarios_empresas add column if not exists areas text[];
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'usuarios_empresas_acceso_check') then
    alter table public.usuarios_empresas add constraint usuarios_empresas_acceso_check check (acceso in ('completo', 'lider'));
  end if;
end $$;

-- Ve todo de la empresa: staff o usuario con acceso completo (los líderes ya no)
create or replace function public.puede_ver_empresa(eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_staff()
      or exists (select 1 from public.usuarios_empresas where usuario_id = auth.uid() and empresa_id = eid and acceso = 'completo');
$$;

-- Pertenece a la empresa con cualquier acceso (para ver el nombre y las áreas de la empresa)
create or replace function public.es_miembro_empresa(eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_staff()
      or exists (select 1 from public.usuarios_empresas where usuario_id = auth.uid() and empresa_id = eid);
$$;

-- Puede ver los horarios de esa área (staff, acceso completo, o líder con esa área)
create or replace function public.puede_ver_horario(eid uuid, p_area text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.puede_ver_empresa(eid)
      or exists (select 1 from public.usuarios_empresas ue where ue.usuario_id = auth.uid() and ue.empresa_id = eid
                 and ue.acceso = 'lider' and (ue.areas is null or cardinality(ue.areas) = 0 or p_area = any(ue.areas)));
$$;

-- Puede editar los horarios de esa área (staff, o usuario con "Edita horarios" y esa área)
create or replace function public.puede_editar_horario(eid uuid, p_area text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_staff()
      or exists (select 1 from public.usuarios_empresas ue where ue.usuario_id = auth.uid() and ue.empresa_id = eid
                 and ue.edita_horarios and (ue.areas is null or cardinality(ue.areas) = 0 or p_area = any(ue.areas)));
$$;
revoke all on function public.es_miembro_empresa(uuid), public.puede_ver_horario(uuid, text), public.puede_editar_horario(uuid, text) from public, anon;
grant execute on function public.es_miembro_empresa(uuid), public.puede_ver_horario(uuid, text), public.puede_editar_horario(uuid, text) to authenticated;

-- Área efectiva de un turno: la del turno o, si no tiene, la de la persona
create or replace function public.area_horario(p_area text, p_empleado uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(p_area, ''), (select area from public.empleados where id = p_empleado));
$$;
revoke all on function public.area_horario(text, uuid) from public, anon;
grant execute on function public.area_horario(text, uuid) to authenticated;

drop policy if exists horarios_ver on public.horarios;
drop policy if exists horarios_editar on public.horarios;
drop policy if exists horarios_cambiar on public.horarios;
drop policy if exists horarios_quitar on public.horarios;
create policy horarios_ver on public.horarios for select to authenticated
  using (public.puede_ver_horario(empresa_id, public.area_horario(area, empleado_id)));
create policy horarios_editar on public.horarios for insert to authenticated
  with check (public.puede_editar_horario(empresa_id, public.area_horario(area, empleado_id)));
create policy horarios_cambiar on public.horarios for update to authenticated
  using (public.puede_editar_horario(empresa_id, public.area_horario(area, empleado_id)))
  with check (public.puede_editar_horario(empresa_id, public.area_horario(area, empleado_id)));
create policy horarios_quitar on public.horarios for delete to authenticated
  using (public.puede_editar_horario(empresa_id, public.area_horario(area, empleado_id)));

-- Los líderes ven el nombre, áreas y jornada de su empresa
drop policy if exists empresas_select on public.empresas;
create policy empresas_select on public.empresas for select to authenticated using (public.es_miembro_empresa(id));

-- Personas que un líder puede programar: solo lo necesario para el horario (sin salario ni documento)
create or replace function public.personas_horario(p_empresa uuid)
returns table(id uuid, nombres text, apellidos text, area text, cargo text, codigo_biometrico text, celular text, token_horario text, activo boolean, fecha_retiro date)
language sql stable security definer set search_path = public as $$
  select e.id, e.nombres, e.apellidos, e.area, e.cargo, e.codigo_biometrico::text, e.celular, e.token_horario, e.activo, e.fecha_retiro
  from public.empleados e
  where e.empresa_id = p_empresa and e.activo is not false
    and public.puede_ver_horario(p_empresa, e.area)
  order by e.nombres;
$$;
revoke all on function public.personas_horario(uuid) from public, anon;
grant execute on function public.personas_horario(uuid) to authenticated;

-- Mis permisos en cada empresa (para que la app muestre u oculte cosas)
create or replace function public.mis_permisos()
returns table(empresa_id uuid, acceso text, edita_horarios boolean, areas text[])
language sql stable security definer set search_path = public as $$
  select ue.empresa_id, ue.acceso, ue.edita_horarios, ue.areas from public.usuarios_empresas ue where ue.usuario_id = auth.uid();
$$;
revoke all on function public.mis_permisos() from public, anon;
grant execute on function public.mis_permisos() to authenticated;

-- El administrador define el acceso de un usuario en una empresa
create or replace function public.permisos_usuario_empresa(p_usuario uuid, p_empresa uuid, p_acceso text, p_edita boolean, p_areas text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo un administrador puede cambiar permisos'; end if;
  if p_acceso not in ('completo', 'lider') then raise exception 'Acceso no válido'; end if;
  update public.usuarios_empresas
     set acceso = p_acceso, edita_horarios = coalesce(p_edita, false),
         areas = case when p_areas is null or cardinality(p_areas) = 0 then null else p_areas end
   where usuario_id = p_usuario and empresa_id = p_empresa;
  if not found then raise exception 'Ese usuario no tiene acceso a esa empresa'; end if;
end $$;
revoke all on function public.permisos_usuario_empresa(uuid, uuid, text, boolean, text[]) from public, anon;
grant execute on function public.permisos_usuario_empresa(uuid, uuid, text, boolean, text[]) to authenticated;

-- La lista de usuarios del administrador ahora trae los permisos por empresa
create or replace function public.usuarios_jornal()
returns table(usuario_id uuid, usuario text, email text, nombre text, rol text, ultimo_ingreso timestamptz, debe_cambiar boolean, empresas jsonb)
language sql stable security definer set search_path = public, auth as $$
  select u.id,
         coalesce(u.raw_user_meta_data->>'usuario', u.email::text),
         u.email::text, coalesce(u.raw_user_meta_data->>'nombre', p.nombre), coalesce(p.rol, 'cliente'), u.last_sign_in_at,
         coalesce((u.raw_user_meta_data->>'debe_cambiar_clave')::boolean, false),
         coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'acceso', ue.acceso, 'edita_horarios', ue.edita_horarios, 'areas', ue.areas) order by e.nombre)
                   from public.usuarios_empresas ue join public.empresas e on e.id = ue.empresa_id
                   where ue.usuario_id = u.id), '[]'::jsonb)
  from auth.users u left join public.usuarios_perfil p on p.id = u.id
  where public.es_admin()
  order by 2;
$$;

-- El enlace nuevo de horario también lo puede pedir quien programa esa área
create or replace function public.nuevo_token_horario(p_empleado uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_emp uuid; v_area text; v_tok text;
begin
  select empresa_id, area into v_emp, v_area from public.empleados where id = p_empleado;
  if v_emp is null or not (public.puede_ver_empresa(v_emp) or public.puede_editar_horario(v_emp, v_area)) then raise exception 'Sin permiso'; end if;
  v_tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  update public.empleados set token_horario = v_tok where id = p_empleado;
  return v_tok;
end $$;

-- =====================================================================
-- 26. Talento Humano administra los usuarios de SU empresa (dic 2026)
--   · gestiona_usuarios: solo lo activa un administrador de Soporte TI.
--   · Quien lo tiene puede, en esa empresa: crear usuarios (siempre rol "Usuario de empresa"),
--     darles permisos (líder / completo, edita horarios, áreas), restablecer su contraseña
--     temporal y quitarles el acceso. No puede tocar administradores, técnicos, a otros
--     gestores, a sí mismo, ni usuarios que pertenezcan a otra empresa.
-- =====================================================================
alter table public.usuarios_empresas add column if not exists gestiona_usuarios boolean not null default false;

-- ¿El usuario que llama administra los usuarios de esta empresa?
create or replace function public.gestiona_usuarios_empresa(eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin()
      or exists (select 1 from public.usuarios_empresas where usuario_id = auth.uid() and empresa_id = eid and gestiona_usuarios and acceso = 'completo');
$$;
revoke all on function public.gestiona_usuarios_empresa(uuid) from public, anon;
grant execute on function public.gestiona_usuarios_empresa(uuid) to authenticated;

-- ¿Puede el que llama administrar a ese usuario en esa empresa?
create or replace function public.puede_gestionar_usuario(p_usuario uuid, eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin() or (
    public.gestiona_usuarios_empresa(eid)
    and p_usuario <> auth.uid()
    and coalesce((select rol from public.usuarios_perfil where id = p_usuario), 'cliente') = 'cliente'
    and exists (select 1 from public.usuarios_empresas where usuario_id = p_usuario and empresa_id = eid and not gestiona_usuarios)
    and not exists (select 1 from public.usuarios_empresas where usuario_id = p_usuario and empresa_id <> eid)
  );
$$;
revoke all on function public.puede_gestionar_usuario(uuid, uuid) from public, anon;
grant execute on function public.puede_gestionar_usuario(uuid, uuid) to authenticated;

-- Usuarios de una empresa (para quien la administra)
create or replace function public.usuarios_mi_empresa(p_empresa uuid)
returns table(usuario_id uuid, usuario text, nombre text, ultimo_ingreso timestamptz, debe_cambiar boolean,
              acceso text, edita_horarios boolean, areas text[], gestiona_usuarios boolean, editable boolean)
language sql stable security definer set search_path = public, auth as $$
  select u.id, coalesce(u.raw_user_meta_data->>'usuario', u.email::text), coalesce(u.raw_user_meta_data->>'nombre', p.nombre),
         u.last_sign_in_at, coalesce((u.raw_user_meta_data->>'debe_cambiar_clave')::boolean, false),
         ue.acceso, ue.edita_horarios, ue.areas, ue.gestiona_usuarios, public.puede_gestionar_usuario(u.id, p_empresa)
  from public.usuarios_empresas ue
  join auth.users u on u.id = ue.usuario_id
  left join public.usuarios_perfil p on p.id = u.id
  where ue.empresa_id = p_empresa and public.gestiona_usuarios_empresa(p_empresa)
    and coalesce(p.rol, 'cliente') = 'cliente'
  order by 2;
$$;
revoke all on function public.usuarios_mi_empresa(uuid) from public, anon;
grant execute on function public.usuarios_mi_empresa(uuid) to authenticated;

-- Permisos: el administrador o quien administra la empresa (este último no puede dar "gestiona usuarios")
drop function if exists public.permisos_usuario_empresa(uuid, uuid, text, boolean, text[]);
create or replace function public.permisos_usuario_empresa(p_usuario uuid, p_empresa uuid, p_acceso text, p_edita boolean, p_areas text[], p_gestiona boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.puede_gestionar_usuario(p_usuario, p_empresa) then raise exception 'No puedes cambiar los permisos de este usuario'; end if;
  if p_acceso not in ('completo', 'lider') then raise exception 'Acceso no válido'; end if;
  update public.usuarios_empresas
     set acceso = p_acceso, edita_horarios = coalesce(p_edita, false),
         areas = case when p_areas is null or cardinality(p_areas) = 0 then null else p_areas end,
         gestiona_usuarios = case when public.es_admin() and p_gestiona is not null then p_gestiona and p_acceso = 'completo' else gestiona_usuarios end
   where usuario_id = p_usuario and empresa_id = p_empresa;
  if not found then raise exception 'Ese usuario no tiene acceso a esa empresa'; end if;
end $$;
revoke all on function public.permisos_usuario_empresa(uuid, uuid, text, boolean, text[], boolean) from public, anon;
grant execute on function public.permisos_usuario_empresa(uuid, uuid, text, boolean, text[], boolean) to authenticated;

-- Mis permisos ahora incluye si administro usuarios
drop function if exists public.mis_permisos();
create or replace function public.mis_permisos()
returns table(empresa_id uuid, acceso text, edita_horarios boolean, areas text[], gestiona_usuarios boolean)
language sql stable security definer set search_path = public as $$
  select ue.empresa_id, ue.acceso, ue.edita_horarios, ue.areas, ue.gestiona_usuarios from public.usuarios_empresas ue where ue.usuario_id = auth.uid();
$$;
revoke all on function public.mis_permisos() from public, anon;
grant execute on function public.mis_permisos() to authenticated;

-- Lista del administrador con el nuevo permiso
create or replace function public.usuarios_jornal()
returns table(usuario_id uuid, usuario text, email text, nombre text, rol text, ultimo_ingreso timestamptz, debe_cambiar boolean, empresas jsonb)
language sql stable security definer set search_path = public, auth as $$
  select u.id,
         coalesce(u.raw_user_meta_data->>'usuario', u.email::text),
         u.email::text, coalesce(u.raw_user_meta_data->>'nombre', p.nombre), coalesce(p.rol, 'cliente'), u.last_sign_in_at,
         coalesce((u.raw_user_meta_data->>'debe_cambiar_clave')::boolean, false),
         coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'acceso', ue.acceso, 'edita_horarios', ue.edita_horarios, 'areas', ue.areas, 'gestiona_usuarios', ue.gestiona_usuarios) order by e.nombre)
                   from public.usuarios_empresas ue join public.empresas e on e.id = ue.empresa_id
                   where ue.usuario_id = u.id), '[]'::jsonb)
  from auth.users u left join public.usuarios_perfil p on p.id = u.id
  where public.es_admin()
  order by 2;
$$;

-- (Para activar a Talento Humano: Ajustes → Usuarios → Permisos → «Administra los usuarios de esta empresa».)
