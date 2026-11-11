-- Auditoría de seguridad (2026-11-10): una sola persona anónima podía reservar todas las horas de la agenda (unas 78 en 14 días),
-- porque nada limitaba cuántas citas pendientes puede tener una conversación o un celular, y un token nuevo es una conversación nueva.
-- Tope: 2 citas pendientes por celular y 2 por conversación. Es la misma función con la comprobación añadida.

create or replace function public.create_appointment(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_request ->> 'customer_name', ''));
  v_phone text := regexp_replace(coalesce(p_request ->> 'contact_phone', ''), '[^0-9+]', '', 'g');
  v_starts timestamptz := (p_request ->> 'starts_at')::timestamptz;
  v_note text := nullif(btrim(coalesce(p_request ->> 'note', '')), '');
  v_ref text := nullif(btrim(coalesce(p_request ->> 'external_ref', '')), '');
  v_conversation uuid;
  v_row public.appointments;
begin
  perform app.require_service();

  if char_length(v_name) not between 2 and 120 then
    raise exception 'Escribe tu nombre.' using errcode = '22023';
  end if;
  if char_length(v_phone) not between 6 and 20 then
    raise exception 'Escribe un celular válido.' using errcode = '22023';
  end if;
  if v_starts is null or v_starts <= now() then
    raise exception 'Elige un día y una hora que aún no hayan pasado.' using errcode = '22023';
  end if;
  if exists (select 1 from public.appointments where starts_at = v_starts and status = 'pending') then
    raise exception 'Esa hora ya fue tomada. Elige otra.' using errcode = '23505';
  end if;

  if v_ref is not null then
    select id into v_conversation from public.conversations where channel = 'web_chat' and external_ref = v_ref;
  end if;

  if (select count(*) from public.appointments where contact_phone = v_phone and status = 'pending' and starts_at > now()) >= 2
     or (v_conversation is not null and (select count(*) from public.appointments where conversation_id = v_conversation and status = 'pending' and starts_at > now()) >= 2) then
    raise exception 'Ya tienes 2 citas pendientes. Cuando pase una, podrás agendar otra.' using errcode = '22023';
  end if;

  insert into public.appointments (customer_name, contact_phone, starts_at, note, conversation_id)
  values (v_name, v_phone, v_starts, v_note, v_conversation)
  returning * into v_row;

  return jsonb_build_object('id', v_row.id, 'starts_at', v_row.starts_at);
end;
$$;
