# AuraTrust Printing & Digital Services

A mobile-first static website built with HTML, CSS, vanilla JavaScript ES modules, and Tailwind CSS from its CDN. Vercel serves the site; Supabase provides authentication, the live service catalog, order records, and private file storage.

## Run locally

Serve this folder over HTTP (ES modules do not work from `file://`):

```powershell
python -m http.server 8000
```

Then open `http://localhost:8000`. On Windows, `start-local.bat` starts the site on `http://127.0.0.1:8765/`.

## Supabase setup

1. Set the public Supabase URL and publishable/anon key in `js/config.js`. Never put a service-role key in browser code.
2. Keep the existing `services`, `orders`, and `admins` data. Public prices and the order guide both use visible rows in `services`; maintain prices in `admin.html`.
3. Apply `supabase/migrations/20261124_quote_request_flow.sql` to the existing database. It adds quote/contact fields, readable order references, the quote-creation and tracking RPCs, status timestamps, and storage-bucket file limits.
4. Apply `supabase/migrations/20261124_seed_public_services.sql`. It adds a public read policy for visible services and inserts any missing entries from the existing published price list without overwriting services already managed in Supabase. If a matching service already exists but is hidden, publish it from the Admin Services tab if it should appear publicly.
5. Apply `supabase/migrations/20261205_ensure_order_files_bucket.sql` to create or repair the private `order-files` bucket with a 10 MB per-object limit and no MIME-type filtering. Configure its existing storage policies to allow uploads under `{auth-user-id}/{order-id}/...`; the site also caps a request at 10 files and 40 MB total in `js/config.js`.
6. Enable Supabase Anonymous Sign-Ins for customers and Email sign-in for the owner. Keep the existing admin-only read/update policies for orders and storage. The quote RPC verifies the authenticated customer ID and uploaded file paths.
7. Make sure `services` permits public reads only for visible rows and the admin account is authorized in `admins`.
8. Apply `supabase/migrations/20261205_create_order_page_classifications.sql` to add admin-only page classification storage using the existing `public.is_admin()` check.

The order wizard accepts any file extension. `fileTypeCategories` in `js/config.js` is the single extension-to-category map; unknown extensions receive the custom-job guide. Service names, variants, and prices come from Supabase. Missing catalog prices display **Staff will quote**. Every estimate is informational; staff sets the final price in Admin.

PDF files are read locally in the browser with PDF.js before submission. The order page shows the page count and lazy-loaded, low-resolution thumbnails; previewing does not upload the file or change the order submission flow. PDF.js and its matching worker are loaded from a pinned jsDelivr release.

Each PDF page is rendered once at thumbnail resolution and analyzed from its canvas pixels. The detector treats pixels with chroma below 20 or saturation below 10% as grayscale; it labels a page **COLOR** at 40 or more meaningful color pixels and at least 0.15% color coverage, **BLACK & WHITE** below 10 pixels or 0.01% coverage, and **NEEDS REVIEW** between those thresholds. Thumbnails are retained as compressed images, displayed on demand, and released when they leave view or the file is removed.

Color pages are classified by paper dimensions and occupied content regions. A4/A5 dimensions are matched in either orientation within a 3% tolerance. Coverage ignores 4% outer margins, uses a 20×28 grid, and counts a region only when at least 1.5% of its pixels (and at least 4 pixels) differ from white by 24 or more channel levels. A4 coverage from 32–68% is **HALF-PAGE COLOR**, at least 72% is **FULL-PAGE COLOR**, and ambiguous coverage is **NEEDS REVIEW**. Color on A5 is **HALF-PAGE COLOR**; **BLACK & WHITE** always takes priority.

Automatic PDF printing estimates use the centralized page rates in `js/print-pricing.js`: full-page color ₱20, half-page color ₱5, and black & white ₱3. Pages marked **NEEDS REVIEW** are excluded from subtotals. The upload step shows each PDF’s estimate and a combined estimate; unresolved or still-analyzing pages are identified, and the displayed amount remains an estimate until staff verifies it. Non-PDF files are not included.

## Configure automatic file cleanup

The cleanup Edge Function deletes files only after an order has remained **Completed** or **Cancelled** for the configured retention period. It preserves the order row and selections while clearing the file storage paths. The default is 30 days.

1. Deploy `supabase/functions/cleanup-order-files/index.ts` with the Supabase CLI:

   ```powershell
   supabase functions deploy cleanup-order-files --no-verify-jwt
   supabase secrets set FILE_RETENTION_DAYS=30
   ```

   Set `FILE_RETENTION_DAYS` to a whole number from 1 to 3650 to change the retention period.
2. In Supabase, enable the Cron, Net, and Vault extensions. Store the service-role key in Vault (never in the repository or Vercel):

   ```sql
   select vault.create_secret('<service-role-key>', 'order_cleanup_service_role_key');
   ```
3. Create a daily Cron job (for example, 03:15 UTC) that invokes the function using the secret stored in Vault:

   ```sql
   select cron.schedule(
     'delete-order-files-daily',
     '15 3 * * *',
     $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/cleanup-order-files',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (
           select decrypted_secret
           from vault.decrypted_secrets
           where name = 'order_cleanup_service_role_key'
         )
       ),
       body := '{}'::jsonb
     );
     $$
   );
   ```

   Do not put the key in this file or commit it.

The function responds with the number of orders processed and files deleted. Review its Edge Function logs periodically.

## Admin and weekly order export

Open `admin.html` and sign in with the authorized owner account. The Orders tab shows customer contact details, service selections, order notes, estimates, and time-limited download links. Staff can set the final price, add an internal note, copy a ready-to-send message, and move orders through New, Quoted, Awaiting payment, Paid, Printing, Ready for pickup, Completed, or Cancelled.

PDF order files also have an expandable Smart Printing Review panel. It downloads each private file through the authenticated Supabase Storage client, loads page records from `order_page_classifications`, and analyzes pages locally with PDF.js. Automatic classifications are inserted without overwriting existing rows; refreshed automatic results update only records without a manual correction. Admin changes and restores are saved with the authenticated user and review timestamp. Per-file and combined estimates reuse `js/print-pricing.js`; unresolved pages remain pending and are excluded from the subtotal. These estimates are informational and do not change an order's `estimated_total` or `final_total`.

Use **Export CSV** from the Orders tab once a week and keep the downloaded file with business records. Do not store exports in a publicly accessible folder.

## Free-tier reliability

Supabase Free projects can pause after a period of inactivity. A scheduled keep-alive ping is not a dependable substitute for a production plan. Check the project and backups regularly, keep a weekly CSV export, and use a paid Supabase plan if the order service must remain continuously available.

## Deploy to Vercel

1. Import the repository in Vercel using the **Other** framework preset. No build command or output directory is required.
2. Set the production site URL in Supabase Authentication → URL Configuration and allow the production and local origins.
3. Test the public price list, order request, admin workflow, file cleanup schedule, and order tracking against a staging Supabase project before switching customers to the new flow.

## Project map

- `index.html` — public price list and business information.
- `order.html` — four-step quote request (upload, services, details, done).
- `track.html` — order reference and contact-number tracking.
- `admin.html` — price management and order/quote management.
- `js/config.js` — browser-safe Supabase settings, file limits, and extension categories.
- `js/supabase.js` — shared auth, price, storage, and order helpers.
- `js/admin-pdf-review.js` — private admin PDF review, saved classifications, and estimate updates.
- `js/print-pricing.js` — centralized printing rates and shared estimate calculator.
- `supabase/migrations/20261124_quote_request_flow.sql` — quote workflow schema and RPCs.
- `supabase/migrations/20261205_ensure_order_files_bucket.sql` — private order file bucket configuration.
- `supabase/migrations/20261205_create_order_page_classifications.sql` — admin-only PDF page review records.
- `supabase/functions/cleanup-order-files/` — scheduled file-retention function.
