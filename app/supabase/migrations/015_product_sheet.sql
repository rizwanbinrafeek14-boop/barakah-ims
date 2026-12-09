-- 015: Shareable product sheet. A customer who gets the link (/sheet/<product id>) sees that one product without
--      signing in: specs, images, datasheets and certificates. Never stock numbers, suppliers, purchase prices or
--      mill certificates; the selling price only when the product's "show price" is on. Archived products are hidden.
--      Product ids are random UUIDs, so a sheet is only found through its link.
--      SAFE TO RE-RUN. Adds one read-only function. Needs 012 (product details).
CREATE OR REPLACE FUNCTION public.product_sheet(p_id UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'id', p.id, 'name', p.name, 'code', p.code, 'brand', p.brand, 'model_number', p.model_number,
    'category', p.category, 'sub_type', p.sub_type, 'material', p.material, 'size', p.size, 'unit', p.unit,
    'description', p.description, 'short_description', p.short_description,
    'pressure_rating', p.pressure_rating, 'connection_type', p.connection_type, 'end_connection', p.end_connection,
    'standard', p.standard, 'coating', p.coating, 'origin', p.origin, 'specs', p.specs,
    'price', CASE WHEN p.show_price THEN p.price END,
    'in_stock', coalesce(p.qty_bv, 0) + coalesce(p.qty_is, 0) + coalesce(p.qty_sw, 0) > 0,
    'photo_url', p.photo_url,
    'images', coalesce((SELECT jsonb_agg(jsonb_build_object('file_url', i.file_url, 'kind', i.kind) ORDER BY i.sort)
                        FROM product_images i WHERE i.product_id = p.id), '[]'::jsonb),
    'documents', coalesce((SELECT jsonb_agg(jsonb_build_object('name', d.name, 'type', d.type, 'file_url', d.file_url) ORDER BY d.created_at)
                           FROM product_documents d WHERE d.product_id = p.id AND d.type IN ('datasheet', 'certificate')), '[]'::jsonb)
  )
  FROM products p WHERE p.id = p_id AND p.archived_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.product_sheet(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.product_sheet(UUID) TO anon, authenticated;
