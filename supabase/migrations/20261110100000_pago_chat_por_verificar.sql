-- Auditoría de seguridad (2026-11-10).
--
-- 1. Una captura de pago ya NO deja el pedido pagado ni lo pasa a producción. La IA solo lee la imagen; no puede saber
--    si el dinero llegó (una captura editada pasaba todas las revisiones). Ahora la captura deja el pago «pending»
--    (por verificar) y la administración lo aprueba o lo rechaza con `review_chat_payment` después de revisar la app
--    de Yape o Plin. Al aprobar, el pedido queda pagado, confirmado y en producción, como antes.
--
-- 2. El pedido de una conversación se guarda en `conversations.order_id` al crearlo. Antes se deducía del texto del
--    último mensaje del asistente, y el cliente podía meter el código de otro pedido en ese texto (por ejemplo, en el
--    texto a grabar que Teca repite en el resumen).

-- -----------------------------------------------------------------------------
-- 1. Pedido de la conversación
-- -----------------------------------------------------------------------------

alter table public.conversations
  add column order_id uuid references public.orders (id) on delete set null;

comment on column public.conversations.order_id is 'Pedido que el asistente registró en esta conversación. Lo fija el backend con link_conversation_order.';

create index conversations_order_id_idx on public.conversations (order_id) where order_id is not null;

create function public.link_conversation_order(p_conversation_id uuid, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_service();

  update public.conversations c set
    order_id = o.id,
    customer_id = coalesce(o.customer_id, c.customer_id)
  from public.orders o
  where c.id = p_conversation_id and o.id = p_order_id;

  if not found then
    raise exception 'La conversación o el pedido no existe.' using errcode = 'P0002';
  end if;

  perform app.audit('conversation_order_linked', 'conversations', p_conversation_id::text,
    jsonb_build_object('order_id', p_order_id));
end;
$$;

comment on function public.link_conversation_order is 'Guarda el pedido que el asistente registró en la conversación. Solo el backend.';

revoke execute on function public.link_conversation_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.link_conversation_order(uuid, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 2. Captura de pago: queda por verificar
-- -----------------------------------------------------------------------------

create or replace function public.record_chat_payment(
  p_order_id uuid,
  p_proof_path text,
  p_conversation_id uuid default null,
  p_operation_code text default null,
  p_provider text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_code text := nullif(btrim(p_operation_code), '');
  v_provider text := case when p_provider in ('yape', 'plin') then p_provider else null end;
begin
  perform app.require_service();

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'El pedido no existe.' using errcode = 'P0002';
  end if;
  -- La captura solo vale para el pedido de esa misma conversación.
  if p_conversation_id is not null and not exists (
    select 1 from public.conversations where id = p_conversation_id and order_id = p_order_id
  ) then
    raise exception 'El pedido no es de esta conversación.' using errcode = '22023';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'El pedido % está cancelado.', v_order.code using errcode = '22023';
  end if;
  if v_order.payment_status in ('paid', 'pending') then
    return jsonb_build_object('code', v_order.code, 'status', v_order.status, 'payment_status', v_order.payment_status, 'already_paid', true);
  end if;
  if v_code is not null and v_provider is not null and exists (
    select 1 from public.order_payments where provider = v_provider and operation_code = v_code
  ) then
    raise exception 'Esa constancia de pago ya se usó en otro pedido.' using errcode = '22023';
  end if;

  insert into public.order_payments (order_id, method, amount, proof_path, conversation_id, provider, operation_code)
  values (p_order_id, 'yape', v_order.total, p_proof_path, p_conversation_id, case when v_code is null then null else v_provider end, case when v_provider is null then null else v_code end);

  perform set_config('woodland.payment_update', 'on', true);
  update public.orders
     set payment_status = 'pending',
         internal_notes = left(coalesce(v_order.internal_notes || E'\n', '') || 'Captura de pago por Yape o Plin recibida en el chat: verificar en la app y aprobar o rechazar el pago.', 2000)
   where id = p_order_id;
  perform set_config('woodland.payment_update', 'off', true);

  return jsonb_build_object('code', v_order.code, 'status', v_order.status, 'payment_status', 'pending', 'already_paid', false);
end;
$$;

comment on function public.record_chat_payment is 'Captura de pago por Yape o Plin desde el chat: guarda el pago (y su número de operación, que no se repite) y deja el pedido con el pago por verificar. Solo el backend.';

revoke execute on function public.record_chat_payment(uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_chat_payment(uuid, text, uuid, text, text) to service_role;

-- -----------------------------------------------------------------------------
-- 3. La administración aprueba o rechaza el pago por verificar
-- -----------------------------------------------------------------------------

create function public.review_chat_payment(p_order_id uuid, p_approved boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_status public.order_status;
begin
  perform app.require_admin();

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'El pedido no existe.' using errcode = 'P0002';
  end if;
  if v_order.payment_status <> 'pending' then
    raise exception 'El pedido % no tiene un pago por verificar.', v_order.code using errcode = '22023';
  end if;
  -- Si el pedido se canceló mientras se verificaba, aprobar el pago lo dejaría «pagado» y cancelado.
  if p_approved and v_order.status = 'cancelled' then
    raise exception 'El pedido % está cancelado: no se puede aprobar su pago.', v_order.code using errcode = '22023';
  end if;

  perform set_config('woodland.payment_update', 'on', true);
  update public.orders set payment_status = case when p_approved then 'paid' else 'failed' end::public.payment_status
   where id = p_order_id;
  perform set_config('woodland.payment_update', 'off', true);

  if p_approved and v_order.status = 'pending_confirmation' then
    begin
      perform public.confirm_order(p_order_id, true);
    exception when check_violation then
      -- Sin stock para reservar: se fabrica a pedido y se confirma sin reservar.
      update public.order_items set fulfillment_type = 'made_to_order' where order_id = p_order_id and fulfillment_type = 'stock';
      perform public.confirm_order(p_order_id, true);
    end;
  end if;

  select status into v_status from public.orders where id = p_order_id;
  if p_approved and v_status = 'confirmed' then
    update public.orders set status = 'in_production' where id = p_order_id;
    v_status := 'in_production';
  end if;

  perform app.audit(case when p_approved then 'chat_payment_approved' else 'chat_payment_rejected' end, 'orders', p_order_id::text, '{}'::jsonb);

  return jsonb_build_object('code', v_order.code, 'status', v_status, 'payment_status', case when p_approved then 'paid' else 'failed' end);
end;
$$;

comment on function public.review_chat_payment is 'La administración aprueba (pagado, confirmado y en producción) o rechaza (fallido) el pago por verificar de una captura del chat.';

revoke execute on function public.review_chat_payment(uuid, boolean) from public, anon, authenticated;
grant execute on function public.review_chat_payment(uuid, boolean) to authenticated;
