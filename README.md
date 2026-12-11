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
5. Apply `supabase/migrations/20261205_ensure_order_files_bucket.sql` to create or repair the private `order-files` bucket with a 50 MB per-object limit and no MIME-type filtering. Configure its existing storage policies to allow uploads under `{auth-user-id}/{order-id}/...`; the walk-in page uses the same path format. The site caps a request at 10 files and 200 MB total in `js/config.js`. Set the Supabase project-wide upload limit to at least 50 MB as well.
6. Enable Supabase Anonymous Sign-Ins for customers and Email sign-in for the owner. Keep the existing admin-only read/update policies for orders and storage. The quote RPC verifies the authenticated customer ID and uploaded file paths.
7. Make sure `services` permits public reads only for visible rows and the admin account is authorized in `admins`.
8. Apply `supabase/migrations/20261205_create_order_page_classifications.sql` to add admin-only page classification storage using the existing `public.is_admin()` check.
9. Apply `supabase/migrations/20261211_simple_fulfillment_order_flow.sql` to add delivery address fields, server-side fulfillment and catalog validation, per-customer submission throttling, and the 50 MB per-file / 200 MB per-request limits.
10. Apply `supabase/migrations/20261215_official_services_catalog.sql` to replace the public catalog with the official PDF services and prices, preserve matching service IDs, hide superseded catalog rows without deleting them, and enforce catalog minimum quantities on new orders.
11. Apply `supabase/migrations/20261216_walkin_uploads.sql` to add admin-only walk-in upload records and update the private bucket limit. Share `walkin.html` as the QR destination. Customers can upload up to 10 files without entering contact details; staff can download them from the Walk-in uploads tab in `admin.html`. Keep the bucket private and ensure existing storage policies allow authenticated admins to read files and each uploader to upload within their own user-ID folder.

The order wizard accepts the extensions listed in `fileTypeCategories` in `js/config.js`; the same allowlist is validated by the order RPC. The public price list, order options, and admin editor all use Supabase `services`. Variant prices can be fixed amounts or a `priceLabel` for a range, starting rate, or quotation-based amount; variant-specific units and minimum quantities are supported. In the Admin price editor, variants use `label | price or price description | unit | min=quantity | display=FREE`; leave the minimum field blank when it does not apply. Staff sets the final price in Admin. Configure `businessInfo.address`, `businessInfo.pickupInstructions`, and (if available) `businessInfo.directionsUrl` in `js/config.js` before advertising pickup; the page does not display placeholder addresses.

Catalog details retained for owner confirmation: the PDF spells the binding tier **MEDUIM**; lists the large button badge as **5mm**; gives bookmark “specs” of 50–60/15–20/6–8 pcs alongside per-piece and set-of-10 rates; lists Mini Magnetic as “2 pcs” with ₱35 per piece and ₱50 per set of 10; repeats the one-page digital-invitation ₱150 tier and does not price other page counts; and does not state units for PDF-to-Word or thesis-formatting prices. The site preserves the source wording/amounts and marks quotation-based ranges instead of silently correcting them.

Customers choose pickup or delivery and submit without paying or uploading payment proof. Delivery details are stored with the order and displayed in Admin. Staff confirms the final quote and delivery fee; delivery orders require a 50% down payment, with the official GCash number provided by staff after the quote. Orders over ₱300 qualify for free delivery; for ₱300 or below, staff confirms the fee for the delivery location. Pickup orders keep the existing payment arrangement.

PDF files are read locally in the browser with PDF.js before submission. The order page shows the page count and lazy-loaded, low-resolution thumbnails; previewing does not upload the file or change the order submission flow. PDF.js and its matching worker are loaded from a pinned jsDelivr release.

DOCX files are rendered directly to HTML in the browser with the open-source `docx-preview` library and rasterized with `html2canvas` for pixel analysis and thumbnails. DOCX is not converted to PDF, and the original DOCX is what is uploaded to private Storage. Word-recorded and explicit page breaks are used as preview sections; the browser library does not fully reproduce Word’s pagination, so page counts and layout can differ. Overflowing or uncertain sections are marked **NEEDS REVIEW**. Use the original Word application and printer output as the authority.

Each PDF page is rendered once at thumbnail resolution and analyzed from its canvas pixels. The detector treats pixels with chroma below 20 or saturation below 10% as grayscale; it labels a page **COLOR** at 40 or more meaningful color pixels and at least 0.15% color coverage, **BLACK & WHITE** below 10 pixels or 0.01% coverage, and **NEEDS REVIEW** between those thresholds. Thumbnails are retained as compressed images, displayed on demand, and released when they leave view or the file is removed. PDF/DOCX page classification is an analysis aid only and does not calculate a price; customers choose the official catalog's size, color, and other service options, and staff confirms the quotation.

Color pages are classified by paper dimensions and occupied content regions. A4/A5 dimensions are matched in either orientation within a 3% tolerance. Coverage ignores 4% outer margins, uses a 20×28 grid, and counts a region only when at least 1.5% of its pixels (and at least 4 pixels) differ from white by 24 or more channel levels. A4 coverage from 32–68% is **HALF-PAGE COLOR**, at least 72% is **FULL-PAGE COLOR**, and ambiguous coverage is **NEEDS REVIEW**. Color on A5 is **HALF-PAGE COLOR**; **BLACK & WHITE** always takes priority.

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

The function responds with the number of completed/cancelled orders processed, order files deleted, walk-in uploads processed, and walk-in files deleted. Walk-in files use the same configured retention period, counted from upload time. Review its Edge Function logs periodically.

## Admin and weekly order export

Open `admin.html` and sign in with the authorized owner account. The Orders tab shows customer contact details, service selections, order notes, estimates, and time-limited download links. Staff can set the final price, add an internal note, copy a ready-to-send message, and move orders through New, Quoted, Awaiting payment, Paid, Printing, Ready for pickup, Completed, or Cancelled.

PDF and DOCX order files have an expandable Smart Printing Review panel. It downloads the original private file through the authenticated Supabase Storage client, loads page records from `order_page_classifications`, and analyzes pages locally. Automatic classifications are inserted without overwriting existing rows; refreshed automatic results update only records without a manual correction. Admin changes and restores are saved with the authenticated user and review timestamp. The review shows page-classification counts, not prices; staff should use the current catalog and confirm the final quotation with the customer. DOCX page sections rely on source-document page breaks and may not match the final Word/printer pagination.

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
- `walkin.html` — upload-only page for in-shop customers arriving by QR code.
- `track.html` — order reference and contact-number tracking.
- `admin.html` — price management and order/quote management.
- `js/config.js` — browser-safe Supabase settings, file limits, and extension categories.
- `js/supabase.js` — shared auth, price, storage, and order helpers.
- `js/admin-pdf-review.js` — private admin PDF review, saved classifications, and estimate updates.
- `js/docx-preview.js` — direct DOCX-to-HTML preview, page rasterization, analysis, and customer estimates.
- `js/print-pricing.js` — shared PDF/DOCX page-classification summary (not a price calculator).
- `supabase/migrations/20261124_quote_request_flow.sql` — quote workflow schema and RPCs.
- `supabase/migrations/20261205_ensure_order_files_bucket.sql` — private order file bucket configuration.
- `supabase/migrations/20261205_create_order_page_classifications.sql` — admin-only PDF page review records.
- `supabase/migrations/20261211_simple_fulfillment_order_flow.sql` — delivery contact fields and server-validated quote submission.
- `supabase/migrations/20261215_official_services_catalog.sql` — official PDF catalog, legacy catalog visibility cleanup, and server-side minimum-quantity enforcement.
- `supabase/migrations/20261216_walkin_uploads.sql` — walk-in upload records and admin-only access.
- `supabase/functions/cleanup-order-files/` — scheduled file-retention function.
