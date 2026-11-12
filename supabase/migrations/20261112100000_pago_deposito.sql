-- =============================================================================
-- Woodland Perú · Pago por depósito o transferencia bancaria desde el chat
-- =============================================================================
-- Además de Yape y Plin, el cliente puede pagar por depósito o transferencia a la cuenta del BCP y subir la constancia
-- en el chat. El pago queda por verificar, igual que con Yape: la administración lo aprueba o rechaza en el panel.
-- El número de operación se guarda con el banco desde donde se pagó (cada banco numera aparte) y no se repite.
-- Quién lo hace: solo el backend (service_role) con record_chat_payment. No cambia permisos ni políticas.

alter table public.order_payments drop constraint order_payments_method_check;
alter table public.order_payments add constraint order_payments_method_check check (method in ('yape', 'deposito'));

alter table public.order_payments drop constraint order_payments_provider_check;
alter table public.order_payments add constraint order_payments_provider_check
  check (provider in ('yape', 'plin', 'bcp', 'interbank', 'bbva', 'scotiabank', 'banco'));

comment on column public.order_payments.method is 'yape: Yape o Plin. deposito: depósito o transferencia bancaria.';
comment on column public.order_payments.provider is 'Yape, Plin o el banco desde donde se depositó o transfirió (bcp, interbank, bbva, scotiabank, banco).';

-- Misma firma que antes: el medio sale del proveedor.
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
  v_provider text := case when p_provider in ('yape', 'plin', 'bcp', 'interbank', 'bbva', 'scotiabank', 'banco') then p_provider else null end;
  v_deposit boolean := p_provider in ('bcp', 'interbank', 'bbva', 'scotiabank', 'banco');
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
  values (
    p_order_id,
    case when coalesce(v_deposit, false) then 'deposito' else 'yape' end,
    v_order.total,
    p_proof_path,
    p_conversation_id,
    case when v_code is null then null else v_provider end,
    case when v_provider is null then null else v_code end
  );

  perform set_config('woodland.payment_update', 'on', true);
  update public.orders
     set payment_status = 'pending',
         internal_notes = left(coalesce(v_order.internal_notes || E'\n', '') ||
           case when coalesce(v_deposit, false)
             then 'Constancia de depósito o transferencia recibida en el chat: verificar en la cuenta del banco y aprobar o rechazar el pago.'
             else 'Captura de pago por Yape o Plin recibida en el chat: verificar en la app y aprobar o rechazar el pago.'
           end, 2000)
   where id = p_order_id;
  perform set_config('woodland.payment_update', 'off', true);

  return jsonb_build_object('code', v_order.code, 'status', v_order.status, 'payment_status', 'pending', 'already_paid', false);
end;
$$;

comment on function public.record_chat_payment is 'Constancia de pago desde el chat (Yape, Plin o depósito/transferencia): guarda el pago (y su número de operación, que no se repite por medio) y deja el pedido con el pago por verificar. Solo el backend.';

revoke execute on function public.record_chat_payment(uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_chat_payment(uuid, text, uuid, text, text) to service_role;
