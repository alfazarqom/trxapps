# Apple TRX — Supabase Backend & Business Logic Production Setup

Folder `/supabase` ini berisi seluruh **business logic backend production** untuk Apple The Exchange TRX di atas **Supabase (PostgreSQL RPC, RLS ketat, `pg_cron`, dan Edge Functions)** serta integrasi resmi **Meta WhatsApp Cloud API (v23.0 / Flows JSON v6.0)**.

## Ringkasan Business Logic Backend

1. **Checkout & Pesanan Atomik (`create-trx-order` + `create_trx_order_atomic`)**
   - Verifikasi harga & stok **server-side** ke katalog live (`trx-products`), termasuk pencegahan manipulasi harga dan split-line overselling.
   - Mendukung `Idempotency-Key` agar klik ganda atau retry jaringan tidak membuat pesanan duplikat.
   - Seluruh aturan biaya pengiriman (`pickup`, `dhl`, `poslaju`), diskon toko, dan masa berlaku 6 jam dibaca dari tabel `public.trx_store_settings`.
   - Mendukung validasi kode promo (`public.trx_promo_codes`) dan pemotongan saldo trade-in pelanggan login secara atomik (`FOR UPDATE`).
   - Menghasilkan `access_token` sekali pakai (disimpan hanya sebagai hash SHA-256) agar pembeli tamu tetap bisa memantau status pesanannya sendiri secara aman.

2. **Siklus Hidup Pesanan & Auto-Reject 6 Jam (`whatsapp-webhook`, `whatsapp-flow-endpoint`, `auto-reject-expired-orders`)**
   - Webhook Meta memverifikasi signature `X-Hub-Signature-256` (HMAC-SHA256) dan memakai `claim_trx_webhook_event` yang idempoten serta mendukung retry aman bila terjadi error sementara.
   - Pengikatan nomor WhatsApp dan `flow_token` dilakukan secara atomik lewat `bind_trx_order_whatsapp_flow`.
   - Konfirmasi / penolakan / kedaluwarsa 6 jam (`resolve_trx_order` & `auto_reject_expired_trx_orders` dengan `FOR UPDATE SKIP LOCKED`) otomatis **mengembalikan saldo trade-in**, **melepas kuota promo**, mencatat audit log di `trx_order_events`, dan membuat notifikasi di `trx_notifications`.

3. **Autentikasi PhoneNumberLookup & Buku Alamat (`trx-auth`)**
   - `lookup`: cek nomor telepon (format E.164 `+60/+65/+62/+66`) tanpa membocorkan data pribadi pelanggan.
   - `register` / `login`: hash password **PBKDF2-SHA256** (100.000 iterasi + salt acak 16-byte), perbandingan constant-time, dan lockout 15 menit setelah 5 percobaan gagal.
   - Sesi memakai token acak opak yang disimpan hanya sebagai hash SHA-256 di `public.trx_customer_sessions` (dikirim via header `x-session-token`).
   - CRUD alamat pengiriman pelanggan dengan penegakan satu alamat default secara atomik (`set_default_customer_address`).

4. **Sinkronisasi Status, Riwayat Pesanan & Pembatalan (`trx-orders`)**
   - `GET ?order_id=TRX-...`: memeriksa kepemilikan via `x-session-token` atau `x-order-token` dan mengembalikan status terbaru + riwayat event.
   - `GET` (tanpa `order_id`): riwayat pesanan pelanggan login.
   - `POST { action: "preview_promo" }`: cek diskon kode promo tanpa memakai kuota.
   - `POST { action: "cancel" }`: pembatalan pesanan `pending` oleh pemilik dengan pengembalian kredit & kuota promo otomatis.

5. **Estimator Trade-In Server-Side (`trx-trade-in`)**
   - Katalog perangkat (`trx_trade_in_devices`) dan perhitungan estimasi kondisi (`flawless: 1.0`, `good: 0.85`, `worn: 0.65`) dihitung di PostgreSQL (`calculate_and_save_trade_in_quote`).
   - Untuk pelanggan login, hasil estimasi disimpan ke `trx_trade_in_quotes`, memperbarui `trade_in_credit`, dan mengirim notifikasi.

6. **Notifikasi & Live Specialist Chat (`trx-notifications`, `trx-chat`)**
   - `trx-notifications`: feed notifikasi pesanan & trade-in milik pelanggan login serta aksi `mark_read` / `mark_all_read`.
   - `trx-chat`: thread chat pelanggan login atau tamu (via `x-chat-token` ber-hash SHA-256), termasuk pengecekan status pesanan milik sendiri bila pelanggan mengirim Order ID.

## Struktur Folder `/supabase`

```text
supabase/
├── config.toml
├── .env.example
├── seed.sql
├── migrations/
│   ├── 20261218000001_create_trx_orders.sql
│   ├── 20261218000002_order_rpc_functions.sql
│   ├── 20261218000003_schedule_auto_reject_orders.sql
│   ├── 20261218000004_store_business_domain.sql
│   ├── 20261218000005_business_logic_rpcs.sql
│   └── 20261218000006_maintenance_cron.sql
├── functions/
│   ├── _shared/
│   │   ├── auth.ts
│   │   ├── catalog.ts
│   │   ├── cors.ts
│   │   ├── crypto.ts
│   │   ├── supabase.ts
│   │   ├── validation.ts
│   │   └── whatsapp.ts
│   ├── create-trx-order/index.ts
│   ├── trx-auth/index.ts
│   ├── trx-orders/index.ts
│   ├── trx-trade-in/index.ts
│   ├── trx-notifications/index.ts
│   ├── trx-chat/index.ts
│   ├── whatsapp-webhook/index.ts
│   ├── whatsapp-flow-endpoint/index.ts
│   └── auto-reject-expired-orders/index.ts
└── whatsapp-flows/
    ├── order_confirmation_navigate.json
    └── order_confirmation_endpoint.json
```

## Langkah Deploy ke Supabase Production

### 1. Link & Push Migration
Pastikan extension `pg_cron` aktif di **Dashboard → Database → Extensions**, lalu jalankan:
```bash
supabase login
supabase link --project-ref <PROJECT_REF>
supabase db push
```

### 2. Set Supabase Secrets
> `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` otomatis disediakan oleh Supabase.

```bash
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

### 3. Deploy Semua Edge Functions
```bash
supabase functions deploy create-trx-order --no-verify-jwt
supabase functions deploy trx-auth --no-verify-jwt
supabase functions deploy trx-orders --no-verify-jwt
supabase functions deploy trx-trade-in --no-verify-jwt
supabase functions deploy trx-notifications --no-verify-jwt
supabase functions deploy trx-chat --no-verify-jwt
supabase functions deploy whatsapp-webhook --no-verify-jwt
supabase functions deploy whatsapp-flow-endpoint --no-verify-jwt
supabase functions deploy auto-reject-expired-orders --no-verify-jwt
```

### 4. Konfigurasi Meta Webhook & WhatsApp Flow
- **Callback URL**: `https://<PROJECT_REF>.supabase.co/functions/v1/whatsapp-webhook`
- **Verify Token**: nilai `WHATSAPP_VERIFY_TOKEN`
- **Subscribed Field**: `messages`
- Upload JSON Flow dari `supabase/whatsapp-flows/order_confirmation_navigate.json` (rekomendasi) atau `order_confirmation_endpoint.json` (jika memakai `WHATSAPP_FLOW_ACTION=data_exchange` + `WHATSAPP_FLOW_PRIVATE_KEY`).
