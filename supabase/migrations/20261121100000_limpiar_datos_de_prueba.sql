-- Limpieza única de los datos de prueba antes de que Woodland empiece a operar (pedido del equipo, 2026-11-21).
--
-- Borra clientes, notas, pedidos, pagos, cotizaciones, conversaciones (con sus mensajes), citas y alertas de
-- stock, y reinicia los códigos PED- y COT-. El inventario no pierde historial: se liberan las reservas de los
-- pedidos, los movimientos ligados a pedidos quedan sin enlace (el motivo sigue nombrando el pedido), se quita
-- el stock mínimo de prueba y cada variante vuelve a la cantidad de su carga inicial del Excel
-- («Stock inicial (INVENTARIO.xlsx)», 0 si no estaba) con movimientos de ajuste. La auditoría se conserva.
--
-- Las capturas del bucket payment-proofs no se borran aquí: se eliminan con la API de Storage.
-- La función queda solo para el propietario de la base (sin permisos para la API) y se ejecuta una vez abajo.

create function app.purge_test_data()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_counts jsonb;
  v_previous_claims text := current_setting('request.jwt.claims', true);
begin
  v_counts := jsonb_build_object(
    'customers', (select count(*) from public.customers),
    'orders', (select count(*) from public.orders),
    'order_payments', (select count(*) from public.order_payments),
    'quotes', (select count(*) from public.quotes),
    'conversations', (select count(*) from public.conversations),
    'conversation_messages', (select count(*) from public.conversation_messages),
    'appointments', (select count(*) from public.appointments),
    'stock_alerts', (select count(*) from public.stock_alerts)
  );

  -- Los movimientos de inventario se registran como lo haría el backend.
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- 1. Liberar lo que sigue reservado por pedidos.
  for r in
    select m.variant_id, m.order_id,
      sum(case m.movement_type
            when 'reservation' then m.quantity
            when 'reservation_release' then -m.quantity
            when 'sale_out' then -m.quantity
            else 0
          end)::integer as pending
    from public.inventory_movements m
    where m.order_id is not null
    group by m.variant_id, m.order_id
  loop
    if r.pending > 0 then
      perform public.apply_inventory_movement(r.variant_id, 'reservation_release', r.pending,
        'Limpieza de datos de prueba', r.order_id);
    end if;
  end loop;

  -- 2. Los movimientos conservan su historia pero dejan de apuntar a los pedidos que se borran.
  alter table public.inventory_movements disable trigger inventory_movements_append_only;
  update public.inventory_movements set order_id = null where order_id is not null;
  alter table public.inventory_movements enable trigger inventory_movements_append_only;

  -- 3. Pagos (de solo inserción) y conversaciones con sus mensajes.
  alter table public.order_payments disable trigger order_payments_append_only;
  delete from public.order_payments;
  alter table public.order_payments enable trigger order_payments_append_only;

  perform set_config('app.deleting_conversation', 'on', true);
  delete from public.conversations;
  perform set_config('app.deleting_conversation', 'off', true);

  -- 4. Citas, pedidos, cotizaciones y clientes (las notas y los ítems se van en cascada).
  delete from public.appointments;
  delete from public.orders;
  delete from public.quotes;
  delete from public.customers;

  -- 5. Inventario: sin alertas ni mínimos de prueba y con el stock de la carga inicial.
  delete from public.stock_alerts;
  update public.inventory_levels set min_stock = null, updated_at = now() where min_stock is not null;

  for r in
    select l.variant_id, l.on_hand,
      coalesce((select sum(m.quantity) from public.inventory_movements m
                where m.variant_id = l.variant_id and m.reason = 'Stock inicial (INVENTARIO.xlsx)'), 0)::integer as target
    from public.inventory_levels l
  loop
    if r.on_hand > r.target then
      perform public.apply_inventory_movement(r.variant_id, 'adjustment_out', r.on_hand - r.target,
        'Limpieza de datos de prueba: vuelve al stock inicial del Excel');
    elsif r.on_hand < r.target then
      perform public.apply_inventory_movement(r.variant_id, 'adjustment_in', r.target - r.on_hand,
        'Limpieza de datos de prueba: vuelve al stock inicial del Excel');
    end if;
  end loop;

  -- 6. Los códigos vuelven a empezar en PED-000001 y COT-000001.
  alter sequence public.order_code_seq restart;
  alter sequence public.quote_code_seq restart;

  perform app.audit('test_data_purged', 'database', null, v_counts);
  perform set_config('request.jwt.claims', coalesce(v_previous_claims, ''), true);

  return v_counts;
end;
$$;

comment on function app.purge_test_data is 'Limpieza única de los datos de prueba (2026-11-21). Solo la ejecuta el propietario de la base.';

revoke execute on function app.purge_test_data() from public, anon, authenticated, service_role;

select app.purge_test_data();
