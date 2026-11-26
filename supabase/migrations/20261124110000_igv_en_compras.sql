-- IGV en cotizaciones y pedidos (pedido del equipo, 2026-11-24).
--
-- Los precios del catálogo y de la venta directa se toman sin IGV. Una compra de empresa lleva siempre el IGV
-- (18 %); la de una persona, solo si lo pide (en el panel, con el botón «Con IGV»; en la API, `with_igv`).
--
-- Cada cotización y pedido guarda su tasa (`igv_rate`: 0 o 0.18). `igv_total` y `total` se calculan solos:
--   base      = subtotal - descuento (+ envío en pedidos)
--   igv_total = round(base * igv_rate, 2)
--   total     = base + igv_total
-- Como los pagos del chat (Yape/Plin, depósito) cobran `orders.total`, ya cobran el IGV sin más cambios.
-- Los pedidos y cotizaciones que ya existían quedan con tasa 0: su total no cambia.
--
-- La tasa no cambia en un pedido con pagos registrados ni en una cotización cerrada. Un pedido que nace de una
-- cotización hereda su tasa.

create function app.igv_rate()
returns numeric
language sql
immutable
set search_path = ''
as $$ select 0.18::numeric $$;

alter table public.quotes
  add column igv_rate numeric(4, 3) not null default 0 check (igv_rate >= 0 and igv_rate < 1);
alter table public.quotes
  add column igv_total numeric(12, 2) generated always as (round((subtotal - discount_total) * igv_rate, 2)) stored;
alter table public.quotes
  alter column total set expression as ((subtotal - discount_total) + round((subtotal - discount_total) * igv_rate, 2));

alter table public.orders
  add column igv_rate numeric(4, 3) not null default 0 check (igv_rate >= 0 and igv_rate < 1);
alter table public.orders
  add column igv_total numeric(12, 2)
    generated always as (round((subtotal - discount_total + shipping_total) * igv_rate, 2)) stored;
alter table public.orders
  alter column total set expression as (
    (subtotal - discount_total + shipping_total) + round((subtotal - discount_total + shipping_total) * igv_rate, 2)
  );

-- La tasa del IGV: heredada de la cotización y fija una vez que hay pagos o la cotización se cerró.
create function app.guard_igv_rate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'orders' then
    if tg_op = 'INSERT' then
      if new.quote_id is not null then
        select q.igv_rate into new.igv_rate from public.quotes q where q.id = new.quote_id;
      end if;
      return new;
    end if;
    if new.igv_rate is distinct from old.igv_rate
       and (old.payment_status <> 'unpaid' or old.status in ('cancelled', 'shipped', 'delivered')) then
      raise exception 'El IGV del pedido % ya no puede cambiar.', old.code using errcode = '22023';
    end if;
  else
    if tg_op = 'UPDATE' and new.igv_rate is distinct from old.igv_rate
       and old.status in ('accepted', 'converted', 'cancelled', 'rejected', 'expired') then
      raise exception 'El IGV de la cotización % ya no puede cambiar.', old.code using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

create trigger orders_guard_igv before insert or update of igv_rate on public.orders
  for each row execute function app.guard_igv_rate();
create trigger quotes_guard_igv before update of igv_rate on public.quotes
  for each row execute function app.guard_igv_rate();

revoke execute on function app.igv_rate() from public, anon;
grant execute on function app.igv_rate() to authenticated, service_role;

-- El resumen de la cotización (respuesta de la web y del chat) también trae el IGV.
create or replace function app.quote_summary(p_quote_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'quote_id', q.id,
    'code', q.code,
    'status', q.status,
    'requires_review', q.requires_review,
    'subtotal', q.subtotal,
    'discount_total', q.discount_total,
    'igv_rate', q.igv_rate,
    'igv_total', q.igv_total,
    'total', q.total,
    'currency', q.currency,
    'valid_until', q.valid_until,
    'delivery_estimate_note', q.delivery_estimate_note,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'description', i.description,
        'quantity', i.quantity,
        'unit_price', i.unit_price,
        'line_total', i.line_total,
        'custom_dimensions', i.custom_dimensions,
        'customization', i.customization
      ) order by i.sort_order)
      from public.quote_items i
      where i.quote_id = q.id
    ), '[]'::jsonb)
  )
  from public.quotes q
  where q.id = p_quote_id;
$$;

-- Mismas funciones que en 20261124100000_ruc_en_compras_de_empresa.sql, con la tasa del IGV al crear la
-- cotización o el pedido.

create or replace function public.submit_quote_request(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request_id text := nullif(btrim(p_request ->> 'request_id'), '');
  v_channel public.sales_channel;
  v_customer jsonb := p_request -> 'customer';
  v_email text := nullif(lower(btrim(v_customer ->> 'email')), '');
  v_phone text := nullif(regexp_replace(coalesce(v_customer ->> 'phone', ''), '[\s()-]', '', 'g'), '');
  v_customer_id uuid;
  v_quote_id uuid;
  v_item jsonb;
  v_index integer := 0;
  v_variant_id uuid;
  v_description text;
  v_quantity integer;
  v_custom_dimensions text;
  v_customization text;
  v_price numeric;
  v_source public.price_source;
  v_total numeric := 0;
  v_units integer := 0;
  v_unpriced boolean := false;
  v_min_total numeric;
  v_min_quantity integer;
  v_reasons text[] := '{}';
  v_igv numeric := 0;
begin
  perform app.require_service();

  -- Reintento de la misma solicitud: se devuelve la cotización ya creada.
  if v_request_id is not null then
    select q.id into v_quote_id from public.quotes q where q.request_id = v_request_id;
    if found then
      return app.quote_summary(v_quote_id);
    end if;
  end if;

  v_channel := coalesce(p_request ->> 'channel', 'web')::public.sales_channel;
  if v_channel = 'admin' then
    raise exception 'Canal no válido para una solicitud pública.' using errcode = '22023';
  end if;

  if jsonb_typeof(p_request -> 'items') <> 'array'
     or jsonb_array_length(p_request -> 'items') = 0
     or jsonb_array_length(p_request -> 'items') > 50 then
    raise exception 'La solicitud debe incluir entre 1 y 50 productos.' using errcode = '22023';
  end if;

  -- Cliente: se reutiliza por correo o teléfono; los datos existentes no se sobrescriben
  -- desde una solicitud pública.
  if v_email is not null then
    select c.id into v_customer_id from public.customers c where lower(c.email) = v_email;
  end if;
  if v_customer_id is null and v_phone is not null then
    select c.id into v_customer_id from public.customers c where c.phone = v_phone order by c.created_at limit 1;
  end if;
  if v_customer_id is null then
    insert into public.customers (customer_type, full_name, company_name, document_type, document_number, email, phone)
    values (
      coalesce(v_customer ->> 'type', 'individual')::public.customer_type,
      btrim(v_customer ->> 'full_name'),
      nullif(btrim(v_customer ->> 'company_name'), ''),
      nullif(upper(btrim(v_customer ->> 'document_type')), ''),
      nullif(upper(btrim(v_customer ->> 'document_number')), ''),
      v_email,
      v_phone
    )
    returning id into v_customer_id;
  end if;

  -- Un cliente que ya existía y aún no tenía documento lo completa con el de esta compra (no se sobrescribe).
  update public.customers c
     set document_type = nullif(upper(btrim(v_customer ->> 'document_type')), ''),
         document_number = nullif(upper(btrim(v_customer ->> 'document_number')), ''),
         company_name = coalesce(c.company_name, nullif(btrim(v_customer ->> 'company_name'), ''))
   where c.id = v_customer_id
     and c.document_number is null
     and nullif(btrim(v_customer ->> 'document_type'), '') is not null
     and nullif(btrim(v_customer ->> 'document_number'), '') is not null;

  -- IGV: siempre para una empresa; para una persona, solo si lo pidió.
  if coalesce((p_request ->> 'with_igv')::boolean, false)
     or coalesce(v_customer ->> 'type', 'individual') = 'business'
     or exists (select 1 from public.customers c where c.id = v_customer_id and c.customer_type = 'business') then
    v_igv := app.igv_rate();
  end if;

  insert into public.quotes (customer_id, channel, request_id, customer_message, requires_review, igv_rate)
  values (v_customer_id, v_channel, v_request_id, nullif(btrim(p_request ->> 'message'), ''), true, v_igv)
  returning id into v_quote_id;

  for v_item in select value from jsonb_array_elements(p_request -> 'items') loop
    v_index := v_index + 1;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;
    v_custom_dimensions := nullif(btrim(v_item ->> 'custom_dimensions'), '');
    v_customization := nullif(btrim(v_item ->> 'customization'), '');
    v_price := null;
    v_source := null;

    if v_quantity is null or v_quantity < 1 or v_quantity > 100000 then
      raise exception 'Cantidad no válida en el producto %.', v_index using errcode = '22023';
    end if;

    if v_variant_id is not null then
      select p.name || ' · ' || v.name into v_description
      from public.product_variants v
      join public.products p on p.id = v.product_id
      where v.id = v_variant_id and v.is_active and p.is_active;
      if not found then
        raise exception 'El producto % no existe o no está disponible.', v_index using errcode = 'P0002';
      end if;

      -- Medidas especiales o personalización: el precio lo define el equipo.
      if v_custom_dimensions is null and v_customization is null then
        select r.unit_price, r.price_source into v_price, v_source
        from app.resolve_unit_price(v_variant_id, v_quantity) r;
      end if;
    else
      v_description := nullif(btrim(v_item ->> 'description'), '');
      if v_description is null then
        raise exception 'El producto % a medida necesita una descripción.', v_index using errcode = '22023';
      end if;
    end if;

    insert into public.quote_items (
      quote_id, variant_id, description, quantity, unit_price, price_source,
      custom_dimensions, customization, sort_order
    ) values (
      v_quote_id, v_variant_id, v_description, v_quantity, v_price, v_source,
      v_custom_dimensions, v_customization, v_index
    );

    v_units := v_units + v_quantity;
    if v_price is null then
      v_unpriced := true;
    else
      v_total := v_total + v_price * v_quantity;
    end if;
  end loop;

  -- Revisión humana: precio pendiente o límites comerciales (si no están definidos, se revisa todo).
  select (value #>> '{}')::numeric into v_min_total from public.business_settings where key = 'quote_review_min_total';
  select (value #>> '{}')::integer into v_min_quantity from public.business_settings where key = 'quote_review_min_quantity';

  if v_unpriced then
    v_reasons := array_append(v_reasons, 'Hay productos sin precio publicado o con personalización.');
  end if;
  if v_min_total is null or v_min_quantity is null then
    v_reasons := array_append(v_reasons, 'Límite comercial no configurado.');
  end if;
  if v_min_total is not null and v_total >= v_min_total then
    v_reasons := array_append(v_reasons, format('Monto desde S/ %s.', v_min_total));
  end if;
  if v_min_quantity is not null and v_units >= v_min_quantity then
    v_reasons := array_append(v_reasons, format('Cantidad desde %s unidades.', v_min_quantity));
  end if;

  update public.quotes
     set requires_review = cardinality(v_reasons) > 0,
         review_reason = nullif(array_to_string(v_reasons, ' '), '')
   where id = v_quote_id;

  perform app.audit('quote_submitted', 'quotes', v_quote_id::text, jsonb_build_object('channel', v_channel, 'items', v_index));

  return app.quote_summary(v_quote_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Revisión y envío de la cotización (administración)
-- -----------------------------------------------------------------------------

create or replace function public.create_direct_order(p_request jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.sales_channel := coalesce(nullif(p_request ->> 'channel', ''), 'admin')::public.sales_channel;
  v_customer jsonb := p_request -> 'customer';
  v_customer_id uuid := nullif(v_customer ->> 'id', '')::uuid;
  v_email text := nullif(lower(btrim(v_customer ->> 'email')), '');
  v_phone text := nullif(regexp_replace(coalesce(v_customer ->> 'phone', ''), '[\s()-]', '', 'g'), '');
  v_confirmed boolean := coalesce((p_request ->> 'customer_confirmed')::boolean, false);
  v_confirm boolean := coalesce((p_request ->> 'confirm')::boolean, false);
  v_discount numeric := coalesce((p_request ->> 'discount_total')::numeric, 0);
  v_order_id uuid;
  v_item jsonb;
  v_index integer := 0;
  v_variant_id uuid;
  v_description text;
  v_quantity integer;
  v_unit_price numeric;
  v_source public.price_source;
  v_fulfillment public.fulfillment_type;
  v_custom_dimensions text;
  v_customization text;
  v_manual_price numeric;
  v_igv numeric := 0;
begin
  perform app.require_admin_or_service();

  if jsonb_typeof(p_request -> 'items') <> 'array'
     or jsonb_array_length(p_request -> 'items') = 0
     or jsonb_array_length(p_request -> 'items') > 50 then
    raise exception 'El pedido debe incluir entre 1 y 50 productos.' using errcode = '22023';
  end if;
  if v_discount < 0 then
    raise exception 'El descuento no puede ser negativo.' using errcode = '22023';
  end if;
  if v_confirm and not v_confirmed then
    raise exception 'Para confirmar el pedido y reservar stock, el cliente debe haberlo confirmado.' using errcode = '22023';
  end if;

  -- Cliente: uno existente, o se reutiliza por correo o teléfono, o se crea.
  if v_customer_id is not null then
    if not exists (select 1 from public.customers c where c.id = v_customer_id) then
      raise exception 'El cliente no existe.' using errcode = 'P0002';
    end if;
  else
    if v_email is not null then
      select c.id into v_customer_id from public.customers c where lower(c.email) = v_email;
    end if;
    if v_customer_id is null and v_phone is not null then
      select c.id into v_customer_id from public.customers c where c.phone = v_phone order by c.created_at limit 1;
    end if;
    if v_customer_id is null then
      insert into public.customers (customer_type, full_name, company_name, document_type, document_number, email, phone)
      values (
        coalesce(v_customer ->> 'type', 'individual')::public.customer_type,
        btrim(v_customer ->> 'full_name'),
        nullif(btrim(v_customer ->> 'company_name'), ''),
        nullif(upper(btrim(v_customer ->> 'document_type')), ''),
        nullif(upper(btrim(v_customer ->> 'document_number')), ''),
        v_email,
        v_phone
      )
      returning id into v_customer_id;
    end if;
  end if;

  -- Un cliente que ya existía y aún no tenía documento lo completa con el de esta compra (no se sobrescribe).
  update public.customers c
     set document_type = nullif(upper(btrim(v_customer ->> 'document_type')), ''),
         document_number = nullif(upper(btrim(v_customer ->> 'document_number')), ''),
         company_name = coalesce(c.company_name, nullif(btrim(v_customer ->> 'company_name'), ''))
   where c.id = v_customer_id
     and c.document_number is null
     and nullif(btrim(v_customer ->> 'document_type'), '') is not null
     and nullif(btrim(v_customer ->> 'document_number'), '') is not null;

  -- IGV: siempre para una empresa; para una persona, solo si lo pidió.
  if coalesce((p_request ->> 'with_igv')::boolean, false)
     or coalesce(v_customer ->> 'type', 'individual') = 'business'
     or exists (select 1 from public.customers c where c.id = v_customer_id and c.customer_type = 'business') then
    v_igv := app.igv_rate();
  end if;

  insert into public.orders (
    customer_id, channel, customer_confirmed_at, shipping_address, internal_notes, delivery_estimate_note, igv_rate
  ) values (
    v_customer_id, v_channel,
    case when v_confirmed then now() end,
    nullif(btrim(p_request ->> 'shipping_address'), ''),
    nullif(btrim(p_request ->> 'internal_notes'), ''),
    nullif(btrim(p_request ->> 'delivery_estimate_note'), ''),
    v_igv
  )
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_request -> 'items') loop
    v_index := v_index + 1;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;
    v_manual_price := (v_item ->> 'unit_price')::numeric;
    v_custom_dimensions := nullif(btrim(v_item ->> 'custom_dimensions'), '');
    v_customization := nullif(btrim(v_item ->> 'customization'), '');

    if v_quantity is null or v_quantity < 1 or v_quantity > 100000 then
      raise exception 'Cantidad no válida en el producto %.', v_index using errcode = '22023';
    end if;
    if v_manual_price is not null and v_manual_price < 0 then
      raise exception 'El precio del producto % no puede ser negativo.', v_index using errcode = '22023';
    end if;

    if v_variant_id is not null then
      select p.name || ' · ' || v.name, v.fulfillment_type
        into v_description, v_fulfillment
      from public.product_variants v
      join public.products p on p.id = v.product_id
      where v.id = v_variant_id;
      if not found then
        raise exception 'El producto % no existe.', v_index using errcode = 'P0002';
      end if;

      if v_manual_price is not null then
        v_unit_price := round(v_manual_price, 2);
        v_source := 'manual';
      else
        select r.unit_price, r.price_source into v_unit_price, v_source
        from app.resolve_unit_price(v_variant_id, v_quantity) r;
        if v_unit_price is null then
          raise exception 'El producto % no tiene precio publicado: indica el precio.', v_index using errcode = '22023';
        end if;
      end if;

      -- Lo personalizado se fabrica a pedido; lo demás sale del stock según la variante.
      if v_custom_dimensions is not null or v_customization is not null then
        v_fulfillment := 'made_to_order';
      end if;
    else
      v_description := nullif(btrim(v_item ->> 'description'), '');
      if v_description is null then
        raise exception 'El producto % a medida necesita una descripción.', v_index using errcode = '22023';
      end if;
      if v_manual_price is null then
        raise exception 'El producto % a medida necesita un precio.', v_index using errcode = '22023';
      end if;
      v_unit_price := round(v_manual_price, 2);
      v_source := 'manual';
      v_fulfillment := 'made_to_order';
    end if;

    insert into public.order_items (
      order_id, variant_id, description, quantity, unit_price, price_source,
      fulfillment_type, custom_dimensions, customization, sort_order
    ) values (
      v_order_id, v_variant_id, v_description, v_quantity, v_unit_price, v_source,
      v_fulfillment, v_custom_dimensions, v_customization, v_index
    );
  end loop;

  if v_discount > 0 then
    update public.orders set discount_total = round(v_discount, 2) where id = v_order_id;
  end if;

  perform app.audit('direct_order_created', 'orders', v_order_id::text,
    jsonb_build_object('channel', v_channel, 'items', v_index, 'confirm', v_confirm));

  -- Confirmar reserva el stock; si no alcanza, toda la operación se revierte (nada queda a medias).
  if v_confirm then
    perform public.confirm_order(v_order_id, true);
  end if;

  return v_order_id;
end;
$$;
