-- Eliminar un pedido desde el panel (pedidos de prueba o que ya no se harán).
--
-- Si el pedido sigue activo se cancela primero con cancel_order, así las tablas apartadas vuelven al stock. Se niega si
-- el pedido ya salió del taller (despachado o entregado) o si tiene un pago confirmado: esas son ventas reales y se
-- conservan. El chat y la cotización de origen se quedan, sin enlace al pedido (sus llaves son «on delete set null»).
-- Los movimientos de inventario se conservan sin enlace (el motivo sigue nombrando el pedido), como en delete_customer.

create function public.delete_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  perform app.require_admin();

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'El pedido no existe.' using errcode = 'P0002';
  end if;
  if v_order.status in ('shipped', 'delivered') then
    raise exception 'El pedido % ya salió del taller: no se puede eliminar.', v_order.code using errcode = '22023';
  end if;
  if v_order.payment_status not in ('unpaid', 'failed', 'pending') then
    raise exception 'El pedido % tiene un pago confirmado: no se puede eliminar.', v_order.code using errcode = '22023';
  end if;

  if v_order.status <> 'cancelled' then
    perform public.cancel_order(p_order_id, 'Pedido eliminado desde el panel');
  end if;

  -- Mismo permiso que usa delete_customer para saltar las protecciones de solo inserción.
  perform set_config('app.deleting_customer', 'on', true);
  update public.inventory_movements set order_id = null where order_id = p_order_id;
  delete from public.order_payments where order_id = p_order_id;
  perform set_config('app.deleting_customer', 'off', true);

  delete from public.orders where id = p_order_id;

  perform app.audit('order_deleted', 'orders', p_order_id::text, jsonb_build_object('code', v_order.code));

  return jsonb_build_object('code', v_order.code);
end;
$$;

comment on function public.delete_order is 'Elimina un pedido de prueba o que no se hará (lo cancela antes si sigue activo). Se niega si ya salió del taller o tiene un pago confirmado.';

revoke execute on function public.delete_order(uuid) from public, anon, authenticated;
grant execute on function public.delete_order(uuid) to authenticated;
