-- La administración marca como pagado un pedido sin constancia del chat (venta directa, pago por transferencia o en
-- efectivo). Antes solo se podía aprobar una captura «por verificar»: una venta directa quedaba «sin pagar» para siempre.
-- Solo cambia el pago; el pedido sigue sus pasos normales (confirmar, taller, despacho) desde el panel.

create function public.mark_order_paid(p_order_id uuid)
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
  if v_order.status = 'cancelled' then
    raise exception 'El pedido % está cancelado: no se puede marcar como pagado.', v_order.code using errcode = '22023';
  end if;
  if v_order.payment_status not in ('unpaid', 'failed') then
    raise exception 'El pedido % no está pendiente de pago.', v_order.code using errcode = '22023';
  end if;

  perform set_config('woodland.payment_update', 'on', true);
  update public.orders set payment_status = 'paid' where id = p_order_id;
  perform set_config('woodland.payment_update', 'off', true);

  perform app.audit('order_marked_paid', 'orders', p_order_id::text, '{}'::jsonb);

  return jsonb_build_object('code', v_order.code, 'status', v_order.status, 'payment_status', 'paid');
end;
$$;
comment on function public.mark_order_paid is 'La administración marca como pagado un pedido sin pagar o con pago rechazado, tras ver el dinero en el banco.';

revoke execute on function public.mark_order_paid(uuid) from public, anon, authenticated;
grant execute on function public.mark_order_paid(uuid) to authenticated;
