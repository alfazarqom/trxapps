# Products Catalog API Specification v2.0

## Database model

The catalog is stored in one physical table: `public.trxapps_products`.
Each row represents one sellable variant. The previous `trxapps_product_variants` table is removed by migration 009.

- `id`: unique variant ID.
- `item_group_id`: shared parent/product grouping ID; multiple rows can share it.
- Product metadata is repeated on each variant row.
- Variant attributes (size, color, price, sale price, images, stock) are stored on that same row.
- `is_active`, `product_sort_order`, and `variant_sort_order` are internal catalog controls.

## Endpoint

- Method: GET
- Path: `/functions/v1/trxapps-products`
- Authentication: public read endpoint; Edge Function uses Supabase secret key. Browser sends the publishable key in `apikey` only.
- CORS: public non-credentialed CORS; OPTIONS supported.

## Response

The endpoint returns one flat JSON record per variant:

```json
{
  "success": true,
  "data": [
    {
      "id": "variant-id",
      "item_group_id": "product-id",
      "title": "Product title",
      "description": "Product description",
      "rich_text_description": "",
      "brand": "apple",
      "product_type": "iphone",
      "google_product_category": "",
      "availability": "in stock",
      "condition": "new",
      "size": "",
      "color": "Pink",
      "price": "3999.00",
      "sale_price": "",
      "sale_price_effective_date": "",
      "link": "",
      "image_link": "https://example.com/product.jpg",
      "additional_image_link": [],
      "quantity_to_sell_on_facebook": 0,
      "custom_label_0": "",
      "custom_label_1": "",
      "custom_label_2": "",
      "created_at": "2026-12-10T01:57:41.124Z",
      "updated_at": "2026-12-18T12:11:38.715Z",
      "fb_product_category": "",
      "gtin": "",
      "mpn": "",
      "custom_label_3": "",
      "custom_label_4": ""
    }
  ]
}
```

## Query parameters

- `id`: filter by variant ID.
- `item_group_id`: filter by product group ID.
- `product_type`: case-insensitive category filter; `all` disables this filter.
- `search`: searches product title and description.
- `limit`: rows per page, clamped to 1–100 (default 100).
- `offset`: row offset (default 0).

## Compatibility and security

The frontend adapter groups flat records by `item_group_id` into the existing internal `Product` + `Variant[]` model. The order Edge Function also groups the flat records before validating variant IDs, authoritative prices, and stock. The database keeps RLS enabled and grants table access only to `service_role`.
