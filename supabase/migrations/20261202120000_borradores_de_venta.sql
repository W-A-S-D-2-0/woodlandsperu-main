-- Borradores de venta directa: el panel guarda la venta a medio armar (por ejemplo, mientras el cliente paga) para no
-- volver a armarla. Un borrador no es un pedido: no tiene código PED, no aparta stock ni suma en reportes. Guarda el
-- formulario tal cual (`data`); al crear la venta, el backend vuelve a validar todo con create_direct_order.

create table public.sale_drafts (
  id          uuid primary key default gen_random_uuid(),
  -- Para reconocerlo en la lista: el cliente o lo que escribió el equipo.
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  data        jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 65536),
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.sale_drafts is 'Ventas directas a medio armar en el panel. No son pedidos: no reservan stock ni cuentan en reportes.';

create trigger sale_drafts_touch_updated_at before update on public.sale_drafts
  for each row execute function app.touch_updated_at();

alter table public.sale_drafts enable row level security;

grant select, insert, update, delete on public.sale_drafts to authenticated;

create policy sale_drafts_admin_all on public.sale_drafts
  for all to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));
