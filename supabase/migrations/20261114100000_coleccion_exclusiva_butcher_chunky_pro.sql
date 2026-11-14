-- =============================================================================
-- Woodland Perú · Colección Exclusiva y modelo Butcher Chunky Pro
-- =============================================================================
-- Datos entregados por el equipo el 2026-11-14:
--   * La «Colección Edición Limitada» pasa a llamarse «Colección Exclusiva» (The Exclusive Series). Se cambia solo el
--     nombre: el slug sigue siendo «edicion-limitada», así que nada que la nombre por slug se rompe.
--   * Modelo nuevo: Butcher Chunky Pro, 48 × 38 × 7 cm, S/ 360. Se fabrica por encargo (made_to_order): no lleva
--     inventario y un pedido no espera stock.
-- Solo datos: no hay tablas, permisos ni políticas nuevas. Es idempotente. Nada se borra.

update public.categories
   set name = 'Colección Exclusiva', description = 'The Exclusive Series'
 where slug = 'edicion-limitada';

insert into public.products (slug, name, description, category_id, is_active, sort_order)
select 'butcher-chunky-pro', 'Butcher Chunky Pro',
       'Una pieza de carácter excepcional, creada para los amantes del buen fuego y el arte de la cocina. Su formato exclusivo, robusto y la nobleza de la teca se combinan en un diseño imponente, donde cada veta cuenta una historia. Elaborada artesanalmente y disponible exclusivamente por encargo.',
       c.id, true, 60
from public.categories c
where c.slug = 'edicion-limitada'
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      category_id = excluded.category_id,
      is_active = true,
      sort_order = excluded.sort_order;

insert into public.product_variants (product_id, sku, name, dimensions_label, catalog_price, fulfillment_type, is_active, sort_order)
select p.id, 'BUTCHER-CHUNKY-PRO', 'Estándar', '48*38*7', 360.00, 'made_to_order', true, 1
from public.products p
where p.slug = 'butcher-chunky-pro'
on conflict (sku) do update
  set product_id = excluded.product_id,
      name = excluded.name,
      dimensions_label = excluded.dimensions_label,
      catalog_price = excluded.catalog_price,
      fulfillment_type = excluded.fulfillment_type,
      is_active = true,
      sort_order = excluded.sort_order;
