# Products Catalog API Specification v2.0

## Endpoint
- Method: GET
- Path: `/functions/v1/trxapps-products`
- Authentication: public read endpoint; backend queries use Supabase secret key. Browser sends the publishable key in `apikey` only.
- CORS: public non-credentialed CORS; OPTIONS supported.

## Response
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
      "brand": "brand",
      "product_type": "category",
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

## Field mapping
- One response item represents exactly one row in `trxapps_product_variants`.
- `id` = variant primary key.
- `item_group_id` = parent `trxapps_products.id`; this groups variants of one product.
- Product-level fields are repeated for each variant.
- Variant-level fields (`size`, `color`, prices, images, stock) come from the variant row.
- Prices are decimal strings with two fractional digits; absent sale price is an empty string.
- `additional_image_link` is always a string array.
- Availability is normalized to human-readable `in stock` / `out of stock` where applicable.
- Fields not currently stored in the two source tables (`sale_price_effective_date`, Facebook category, GTIN, MPN, custom labels) are returned as empty strings. No values are fabricated.
- `created_at` and `updated_at` represent the variant row timestamps.

## Query parameters
- `id`: filter by variant ID.
- `item_group_id`: filter by parent product ID.
- `product_type`: exact case-insensitive category filter; `all` disables this filter.
- `search`: searches product title and description.
- `limit`: parent product rows per page, clamped to 1–100 (default 100).
- `offset`: parent product offset (default 0).

## Compatibility
The API wire response is flat (v2.0). The frontend adapter groups records by `item_group_id` into the existing internal `Product` + `Variant[]` model so cart, product detail, and checkout consumers remain compatible. Database tables and order price/stock validation are unchanged.
