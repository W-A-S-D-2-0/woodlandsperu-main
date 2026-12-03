-- Eliminar un cliente desde el panel (clientes de chats de prueba o que no deben conservarse).
--
-- Se borran sus cotizaciones, conversaciones (con mensajes), notas y pedidos cancelados (con ítems y pagos). Un pedido
-- que no está cancelado lo impide: primero se cancela, y así las tablas apartadas vuelven al stock. Los movimientos de
-- inventario de esos pedidos se conservan sin enlace (el motivo sigue nombrando el pedido), como en la limpieza del
-- 2026-11-21. Las capturas del bucket payment-proofs no se borran aquí.

-- Movimientos y pagos son de solo inserción: solo esta función puede desenlazar movimientos y borrar pagos.
create function app.append_only_unless_deleting_customer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('app.deleting_customer', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'La tabla % es de solo inserción: no se permite %.', tg_table_name, tg_op
    using errcode = '42501';
end;
$$;

drop trigger inventory_movements_append_only on public.inventory_movements;
create trigger inventory_movements_append_only before update or delete on public.inventory_movements
  for each row execute function app.append_only_unless_deleting_customer();

drop trigger order_payments_append_only on public.order_payments;
create trigger order_payments_append_only before update or delete on public.order_payments
  for each row execute function app.append_only_unless_deleting_customer();

create function public.delete_customer(p_customer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active text;
  v_orders uuid[];
  v_counts jsonb;
begin
  perform app.require_admin();

  perform 1 from public.customers where id = p_customer_id for update;
  if not found then
    raise exception 'El cliente no existe.' using errcode = 'P0002';
  end if;

  select string_agg(code, ', ' order by code) into v_active
    from public.orders where customer_id = p_customer_id and status <> 'cancelled';
  if v_active is not null then
    raise exception 'El cliente tiene pedidos sin cancelar (%): cancélalos primero.', v_active using errcode = '22023';
  end if;

  select coalesce(array_agg(id), '{}') into v_orders from public.orders where customer_id = p_customer_id;

  v_counts := jsonb_build_object(
    'orders', cardinality(v_orders),
    'quotes', (select count(*) from public.quotes where customer_id = p_customer_id),
    'conversations', (select count(*) from public.conversations where customer_id = p_customer_id)
  );

  perform set_config('app.deleting_customer', 'on', true);
  update public.inventory_movements set order_id = null where order_id = any (v_orders);
  delete from public.order_payments where order_id = any (v_orders);
  perform set_config('app.deleting_customer', 'off', true);

  perform set_config('app.deleting_conversation', 'on', true);
  delete from public.conversations where customer_id = p_customer_id;
  perform set_config('app.deleting_conversation', 'off', true);

  delete from public.orders where id = any (v_orders);
  delete from public.quotes where customer_id = p_customer_id;
  delete from public.customers where id = p_customer_id;

  -- Queda constancia de quién lo eliminó y cuánto se borró, no de los datos del cliente.
  perform app.audit('customer_deleted', 'customers', p_customer_id::text, v_counts);

  return v_counts;
end;
$$;

comment on function public.delete_customer is 'Elimina un cliente con sus cotizaciones, conversaciones, notas y pedidos cancelados. Se niega si tiene pedidos sin cancelar.';

revoke execute on function public.delete_customer(uuid) from public, anon, authenticated;
grant execute on function public.delete_customer(uuid) to authenticated;
