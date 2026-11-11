# Seguridad · auditoría del 2026-11-10

Qué se encontró, qué se cambió en el código (rama `securityaudit`), por qué, y qué falta hacer fuera del código.

**Cómo se hizo.** Se revisó el código fuente (Worker, funciones y políticas de Supabase, web). **No se ejecutó nada** contra producción ni contra
ninguna base: no había un entorno aislado en el equipo de trabajo, así que todo salió de leer el código. Por eso varios hallazgos quedan como
«por validar»: el código muestra el problema, pero que sea explotable depende de ajustes de Supabase, Cloudflare o Vercel que no están en el repositorio.
Las pruebas del repositorio (`npm run check`) sí se ejecutaron y pasan.

## 1. Qué se cambió y por qué

### Captura de pago: ya no marca el pedido como pagado
- **Antes:** el cliente subía una captura de Yape/Plin; una IA leía monto, mensaje y número de operación, y si coincidían el pedido quedaba **pagado y en
  producción**.
- **Problema:** una captura editada o inventada pasaba todas las revisiones. Nada comprueba que el dinero llegó de verdad. El taller podía empezar a
  fabricar un pedido que nadie pagó.
- **Ahora:** la captura deja el pago en `pending` (por verificar), Teca avisa al cliente que el equipo lo revisa y la conversación queda para seguimiento.
  La administración revisa la app de Yape o Plin y aprueba o rechaza con `POST /api/admin/orders/:id/payment/review` (`{ "approved": true | false }`,
  función `review_chat_payment`). Aprobado: pagado, confirmado y en producción. Rechazado: `failed`, y el cliente puede subir otra captura.
  Un pedido cancelado mientras se verificaba no se puede aprobar.
- **Consecuencia de negocio:** el cliente ya no recibe confirmación al instante; alguien tiene que revisar cada pago.
- **Archivos:** `supabase/migrations/20261110100000_pago_chat_por_verificar.sql`, `worker/services/payment-proof.ts`, `worker/routes/admin.ts`,
  `worker/data/supabase-panel.ts`, `shared/api/panel-schemas.ts`.

### El pedido que se paga queda fijado a la conversación
- **Antes:** para saber qué pedido se pagaba, el Worker buscaba el código `PED-…` en el último mensaje del asistente. Ese mensaje repite lo que escribe el
  cliente (por ejemplo el texto a grabar), así que alguien podía meter el código de **otro** pedido y subir la captura contra él.
- **Ahora:** al crear el pedido se guarda en `conversations.order_id` (`link_conversation_order`, solo el backend) y la base rechaza un pago de un pedido que
  no es de esa conversación.
- **Efecto secundario:** las conversaciones con pedido anteriores a la migración no tienen `order_id`; su captura responde «todavía no tengo un pedido» y el
  equipo las atiende a mano.
- **Archivos:** misma migración, `worker/data/supabase-chat.ts`, `worker/data/chat-data.ts`, `worker/services/chat.ts`.

### Límites de uso más difíciles de saltar
- **Antes:** el límite por visitante usa la cabecera `X-Forwarded-For`, que quien llama directo al Worker (`workers.dev`) puede inventar.
- **Ahora:** hay un segundo tope, `EDGE_RATE_LIMITER` (120 por minuto), por `CF-Connecting-IP` (que pone Cloudflare y el cliente no controla). Aplica a las
  rutas que escriben o llaman a la IA y también a las lecturas del chat (`messages`, `attachments`, `appointments/slots`).
- **Límite conocido:** detrás de Vercel todos los visitantes comparten pocas IP, así que ese tope es compartido y alto a propósito. La solución completa es cerrar
  `workers.dev` o que Vercel envíe un secreto compartido (ver «Pendiente»).
- **Archivos:** `worker/routes/client-key.ts`, `worker/routes/chat.ts`, `worker/routes/public.ts`, `wrangler.jsonc`, `wrangler.api.jsonc`.

### Webhook de WhatsApp: tope de tamaño antes de leer
- **Antes:** se leía el cuerpo completo y recién después se comprobaba el tope de 256 KB y la firma.
- **Ahora:** `bodyLimit` corta a 256 KB mientras llega el cuerpo (`worker/routes/whatsapp.ts`).

### Capturas: solo se guardan si hay algo que pagar
- **Antes:** la imagen se guardaba siempre, de hasta 5 MB, antes de comprobar nada; con tokens nuevos cualquiera podía llenar el almacenamiento.
- **Ahora:** solo se guarda si la conversación tiene un pedido esperando pago (`worker/services/payment-proof.ts`).

### Citas: tope por persona
- **Antes:** una sola persona podía reservar todas las horas (unas 78 en 14 días) y dejar la agenda sin horas libres.
- **Ahora:** máximo 2 citas pendientes por celular y por conversación (`supabase/migrations/20261110110000_citas_tope_por_persona.sql`). Cancelar una libera el cupo.

### Texto al cliente
`src/content/payment.ts` ya no dice «te confirmo al instante»: ahora dice que el equipo verifica el pago.

Cada cambio tiene su prueba (`supabase/tests/chat-payment.test.ts`, `supabase/tests/appointments.test.ts`, `worker/routes/chat.test.ts`,
`worker/routes/public.test.ts`, `worker/services/payment-receipt.test.ts`).

## 2. Orden para publicar
1. Aplicar las dos migraciones nuevas en Supabase.
2. Desplegar el Worker (`npm run deploy:api`).
3. Recién entonces desplegar la web (un push a `master` reconstruye la landing en Vercel).

Si el Worker sale antes que las migraciones, usará la columna `order_id` y la función `review_chat_payment`, que todavía no existirían.
**Falta el botón en el panel** (repositorio `woodlandperu-panel`) para aprobar o rechazar; sin él nadie puede aprobar pagos desde la pantalla.

## 3. Pendiente (no es código: hace falta acceso o una decisión)
| Qué | Por qué |
|---|---|
| Apagar el registro público y exigir confirmación de correo en Supabase Auth (Authentication → Sign In / Providers) | El trigger que da acceso al panel (`app.grant_staff_from_invite`) concede el rol por coincidencia de correo, sin comprobar que sea de quien se registra. Con registro abierto, quien se registre primero con un correo invitado queda como personal. |
| Revisar `staff_members` y desactivar cuentas que no sean del equipo; comprobar que `20261104100000` está aplicada en producción | Entre `20261026120000` y `20261104100000` cualquier registro entraba como administrador, y esa migración no quita a nadie. |
| Apagar `workers.dev` o poner un secreto compartido con Vercel | Quien llama directo al Worker se salta el límite por visitante. |
| Decidir si los pedidos del chat deben reservar stock sin pago y con qué vencimiento | Hoy un pedido del chat reserva stock al crearse y solo se libera si alguien lo cancela; con un chat nuevo por pedido se puede agotar el inventario con pedidos falsos. |

Consulta para revisar el personal:
```sql
select s.user_id, s.role, s.is_active, s.full_name, u.email, u.created_at
from public.staff_members s join auth.users u on u.id = s.user_id order by u.created_at;
```

## 4. Hallazgos abiertos (todos «por validar»)
Cada uno tiene una prueba local sugerida para confirmarlo. Ninguno se confirmó ejecutándolo.

- `db/grant_staff_from_invite/unverified-email-claims-invite`: invitación de personal concedida a un correo sin confirmar.
- `db/grant_staff_from_invite/legacy-open-signup-admins`: administradores creados cuando el registro estaba abierto.
- `chat/create-order/unpaid-stock-reservation-no-expiry`: pedidos del chat reservan stock sin pago ni vencimiento.
- `supabase/orders/sequential-code-contact-only-lookup`: códigos `PED-` secuenciales; saber el celular basta para ver los pedidos de esa persona.
- `supabase/customers/first-writer-contact-squat`: la primera cotización con un correo fija el celular en el cliente y luego sirve para consultar sus pedidos.
- `worker/routes/client-key/edge-limit-shared-proxy-ip`: el tope por conexión se comparte entre todos los visitantes detrás de Vercel.
- `worker/routes/client-key/full-address-rate-key`: quien llama directo puede rotar direcciones IPv6 y evitar los topes.
- Resueltos por el código de arriba (quedan como regresión): `chat/appointments/unbounded-slot-booking`, `chat/payment-proof/unbounded-proof-storage`,
  `worker/routes/chat/get-routes-xff-only-limit`, `whatsapp/webhook/body-buffered-before-cap`.

## 5. Lo que no se revisó
- El código del panel (`woodlandperu-panel`): cómo muestra los textos de clientes y de la IA al personal.
- Dos zonas quedaron sin cubrir: el ciclo de cotizaciones, pedidos y citas del lado administrativo (convertir, cancelar, re-precio) y qué pasa si las migraciones y el Worker se despliegan fuera de orden.
- Ajustes reales de producción (Auth, bucket de almacenamiento, Cloudflare, Vercel): no están en el repositorio.

## 6. Notas menores (endurecimiento, sin urgencia)
- El token del chat viaja en la dirección de `GET /api/chat/messages` y puede quedar en registros; conviene moverlo a la cabecera `x-chat-token`.
- No hay Content-Security-Policy en la web.
- `requireStaff` no revisa `iss`/`aud` del JWT ni la revocación de sesión hasta que expire (la desactivación por `is_active` sí es inmediata).
- Las capturas rechazadas quedan en `order_payments` sin estado, y el personal podría leerlas como dinero recibido.
