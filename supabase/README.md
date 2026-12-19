# Apple TRX — Supabase Backend & Business Logic Production Setup (`trxapps`)

Folder `/supabase` ini berisi seluruh **business logic backend production** untuk Apple The Exchange TRX di atas **Supabase (PostgreSQL RPC, RLS ketat, `pg_cron`, dan Edge Functions)** dengan prefix **`trxapps`** untuk seluruh objek database (`trxapps_*`) dan Edge Function (`trxapps-*`), serta integrasi resmi **Meta WhatsApp Cloud API (v23.0 / Flows JSON v7.2 / Data API v3.0)**.

## Ringkasan Business Logic Backend

1. **Katalog Produk & Checkout Atomik (`trxapps-products`, `trxapps-create-order` + `trxapps_create_order_atomic`)**
   - `trxapps-products`: endpoint katalog live (`public.trxapps_products` & `public.trxapps_product_variants`) yang cocok persis dengan kontrak `src/api/products.ts`.
   - Verifikasi harga & stok **server-side** ke katalog live (`trxapps-products` / override `TRX_PRODUCTS_URL`), termasuk pencegahan manipulasi harga dan split-line overselling.
   - Mendukung `Idempotency-Key` agar klik ganda atau retry jaringan tidak membuat pesanan duplikat.
   - Seluruh aturan biaya pengiriman (`pickup`, `dhl`, `poslaju`), diskon toko, dan masa berlaku 6 jam dibaca dari tabel `public.trxapps_store_settings`.
   - Mendukung validasi kode promo (`public.trxapps_promo_codes`) dan pemotongan saldo trade-in pelanggan login secara atomik (`FOR UPDATE`).
   - Menghasilkan `access_token` sekali pakai (disimpan hanya sebagai hash SHA-256) agar pembeli tamu tetap bisa memantau status pesanannya sendiri secara aman.

2. **Siklus Hidup Pesanan & Auto-Reject 6 Jam (`trxapps-whatsapp-webhook`, `trxapps-whatsapp-flow-endpoint`, `trxapps-auto-reject-expired-orders`)**
   - Webhook Meta memverifikasi signature `X-Hub-Signature-256` (HMAC-SHA256 raw body, HTTP `403` jika tidak valid) dan memakai `trxapps_claim_webhook_event` yang idempoten serta mendukung retry aman bila terjadi error sementara.
   - Flow Endpoint (`data_exchange`) memverifikasi `X-Hub-Signature-256` (HTTP `432` jika tidak valid), menangani enkripsi hybrid RSA-OAEP SHA-256 + AES-128-GCM IV terbalik (HTTP `421` jika gagal dekripsi), mengembalikan HTTP `427` untuk `flow_token` tidak valid, serta mendukung `ping`, `INIT`, `BACK`, `data_exchange`, dan `SUCCESS`.
   - Pengikatan nomor WhatsApp dan `flow_token` dilakukan secara atomik lewat `trxapps_bind_order_whatsapp_flow`.
   - Konfirmasi / penolakan / kedaluwarsa 6 jam (`trxapps_resolve_order` & `trxapps_auto_reject_expired_orders` dengan `FOR UPDATE SKIP LOCKED`) otomatis **mengembalikan saldo trade-in**, **melepas kuota promo**, mencatat audit log di `trxapps_order_events`, dan membuat notifikasi di `trxapps_notifications`.

3. **Autentikasi PhoneNumberLookup & Buku Alamat (`trxapps-auth`)**
   - `lookup`: cek nomor telepon (format E.164 `+60/+65/+62/+66`) tanpa membocorkan data pribadi pelanggan.
   - `register` / `login`: hash password **PBKDF2-SHA256** (100.000 iterasi + salt acak 16-byte), perbandingan constant-time, dan lockout 15 menit setelah 5 percobaan gagal.
   - Sesi memakai token acak opak yang disimpan hanya sebagai hash SHA-256 di `public.trxapps_customer_sessions` (dikirim via header `x-session-token`).
   - CRUD alamat pengiriman pelanggan dengan penegakan satu alamat default secara atomik (`trxapps_set_default_customer_address`).

4. **Sinkronisasi Status, Riwayat Pesanan & Pembatalan (`trxapps-orders`)**
   - `GET ?order_id=TRX-...`: memeriksa kepemilikan via `x-session-token` atau `x-order-token` dan mengembalikan status terbaru + riwayat event.
   - `GET` (tanpa `order_id`): riwayat pesanan pelanggan login.
   - `POST { action: "preview_promo" }`: cek diskon kode promo tanpa memakai kuota.
   - `POST { action: "cancel" }`: pembatalan pesanan `pending` oleh pemilik dengan pengembalian kredit & kuota promo otomatis.

5. **Estimator Trade-In Server-Side (`trxapps-trade-in`)**
   - Katalog perangkat (`trxapps_trade_in_devices`) dan perhitungan estimasi kondisi (`flawless: 1.0`, `good: 0.85`, `worn: 0.65`) dihitung di PostgreSQL (`trxapps_calculate_and_save_trade_in_quote`).
   - Untuk pelanggan login, hasil estimasi disimpan ke `trxapps_trade_in_quotes`, memperbarui `trade_in_credit`, dan mengirim notifikasi.

6. **Notifikasi & Live Specialist Chat (`trxapps-notifications`, `trxapps-chat`)**
   - `trxapps-notifications`: feed notifikasi pesanan & trade-in milik pelanggan login serta aksi `mark_read` / `mark_all_read`.
   - `trxapps-chat`: thread chat pelanggan login atau tamu (via `x-chat-token` ber-hash SHA-256), termasuk pengecekan status pesanan milik sendiri bila pelanggan mengirim Order ID.

## Struktur Folder `/supabase`

```text
supabase/
├── .gitignore
├── .env.example
├── config.toml
├── seed.sql
├── migrations/
│   ├── 20261218000001_create_trxapps_orders.sql
│   ├── 20261218000002_order_rpc_functions.sql
│   ├── 20261218000003_schedule_auto_reject_orders.sql
│   ├── 20261218000004_store_business_domain.sql
│   ├── 20261218000005_business_logic_rpcs.sql
│   ├── 20261218000006_maintenance_cron.sql
│   └── 20261218000007_products_catalog.sql
├── functions/
│   ├── trxapps-products/
│   │   ├── deno.json
│   │   └── index.ts
│   ├── trxapps-create-order/
│   │   ├── deno.json
│   │   └── index.ts
│   ├── trxapps-auth/
│   │   ├── deno.json
│   │   └── index.ts
│   ├── trxapps-orders/
│   │   ├── deno.json
│   │   └── index.ts
│   ├── trxapps-trade-in/
│   │   ├── deno.json
│   │   └── index.ts
│   ├── trxapps-notifications/
│   │   ├── deno.json
│   │   └── index.ts
│   ├── trxapps-chat/
│   │   ├── deno.json
│   │   └── index.ts
│   ├── trxapps-whatsapp-webhook/
│   │   ├── deno.json
│   │   └── index.ts
│   ├── trxapps-whatsapp-flow-endpoint/
│   │   ├── deno.json
│   │   └── index.ts
│   └── trxapps-auto-reject-expired-orders/
│       ├── deno.json
│       └── index.ts
└── whatsapp-flows/
    ├── order_confirmation_navigate.json
    └── order_confirmation_endpoint.json
```

## Langkah Deploy ke Supabase Production

### 1. Link & Push Migration
Extension `pgcrypto` dipasang di schema `extensions`, dan `pg_cron` dipasang di schema `pg_catalog` (sesuai dokumentasi resmi Supabase). Pastikan `pg_cron` aktif di **Dashboard → Integrations → Cron** (atau **Database → Extensions**), lalu jalankan:
```bash
supabase login
supabase link --project-ref <PROJECT_REF>
supabase db push
```

### 2. Set Supabase Secrets
> `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` otomatis disediakan oleh Supabase. Sesuai dokumentasi Supabase, nama secret custom **tidak boleh** diawali `SUPABASE_`.

```bash
# Bisa via file .env lokal (sudah di-ignore oleh supabase/.gitignore)
supabase secrets set --env-file supabase/.env

# Atau manual per secret
supabase secrets set \
  WHATSAPP_ACCESS_TOKEN="EAAG..." \
  WHATSAPP_PHONE_NUMBER_ID="123456789012345" \
  WHATSAPP_GRAPH_VERSION="v23.0" \
  WHATSAPP_VERIFY_TOKEN="token-verifikasi-acak-anda" \
  WHATSAPP_APP_SECRET="meta-app-secret-anda" \
  WHATSAPP_BUSINESS_NUMBER="60123456789" \
  WHATSAPP_FLOW_ID="1234567890123456" \
  WHATSAPP_FLOW_MODE="published" \
  WHATSAPP_FLOW_ACTION="navigate" \
  WHATSAPP_FLOW_CTA="Confirm Order" \
  WHATSAPP_FLOW_FIRST_SCREEN="ORDER_CONFIRMATION" \
  CRON_SECRET="cron-secret-acak-anda" \
  ALLOWED_ORIGINS="https://your-production-domain.com"
```

### 3. Testing Lokal & Deploy Semua Edge Functions
Untuk testing lokal (seluruh function sudah memakai `verify_jwt = false` di `supabase/config.toml`):
```bash
supabase start
supabase functions serve --env-file supabase/.env
```

Untuk deploy ke production:
```bash
supabase functions deploy trxapps-products --no-verify-jwt
supabase functions deploy trxapps-create-order --no-verify-jwt
supabase functions deploy trxapps-auth --no-verify-jwt
supabase functions deploy trxapps-orders --no-verify-jwt
supabase functions deploy trxapps-trade-in --no-verify-jwt
supabase functions deploy trxapps-notifications --no-verify-jwt
supabase functions deploy trxapps-chat --no-verify-jwt
supabase functions deploy trxapps-whatsapp-webhook --no-verify-jwt
supabase functions deploy trxapps-whatsapp-flow-endpoint --no-verify-jwt
supabase functions deploy trxapps-auto-reject-expired-orders --no-verify-jwt
```

### 4. Konfigurasi Meta Webhook & WhatsApp Flow
- **Callback URL**: `https://<PROJECT_REF>.supabase.co/functions/v1/trxapps-whatsapp-webhook`
- **Verify Token**: nilai `WHATSAPP_VERIFY_TOKEN`
- **Subscribed Field**: `messages`
- Upload JSON Flow dari `supabase/whatsapp-flows/order_confirmation_navigate.json` (rekomendasi) atau `order_confirmation_endpoint.json` (jika memakai `WHATSAPP_FLOW_ACTION=data_exchange` + `WHATSAPP_FLOW_PRIVATE_KEY`).
