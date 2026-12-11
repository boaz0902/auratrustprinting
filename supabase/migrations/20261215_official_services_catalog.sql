begin;

update public.services
set visible = false,
    updated_at = now()
where visible is true
  and lower(trim(name)) not in (
    'document printing',
    'lamination',
    'scanning',
    'photocopying',
    'binding',
    'typing job',
    'business / thank you cards',
    'card add-ons',
    'sintra board',
    'rush id and photo printing',
    'menu / qr code displays',
    'product labels, logo stickers and stickers',
    'custom bookmarks',
    'mini magnetic products',
    'vinyl cutting',
    'customized tags / certificates',
    'acrylic keychains',
    'publication material',
    'custom button badges',
    'ref magnet',
    'baptismal essentials',
    'invitation (5x7)',
    'digital invitation',
    'chipbags'
  );

with catalog(name, category, description, unit, variants, sort_order) as (
  values
    ('Document Printing', 'Document Services',
     'Short/Letter (8.5 × 11 in), A4 (8.3 × 11.7 in), and Long/Legal (8.5 × 13 in) document printing.',
     'per page',
     $json$[
       {"label":"Short (Letter) · B&W (Text)","price":3,"unit":"per page"},
       {"label":"Short (Letter) · Color Standard","price":7,"unit":"per page"},
       {"label":"Short (Letter) · Color Full Page","price":20,"unit":"per page"},
       {"label":"A4 · B&W (Text)","price":3,"unit":"per page"},
       {"label":"A4 · Color Standard","price":8,"unit":"per page"},
       {"label":"A4 · Color Full Page","price":25,"unit":"per page"},
       {"label":"Long (Legal) · B&W (Text)","price":4,"unit":"per page"},
       {"label":"Long (Legal) · Color Standard","price":10,"unit":"per page"},
       {"label":"Long (Legal) · Color Full Page","price":30,"unit":"per page"}
     ]$json$::jsonb, 1),
    ('Lamination', 'Document Services',
     'Lamination for ID/license size, VAX card/4R, Short/Letter, A4, and Long/Legal documents.',
     'per piece',
     $json$[
       {"label":"ID size · Standard National ID / License size","price":20,"unit":"per piece"},
       {"label":"VAX card / 4R · Mid-size documents","price":35,"unit":"per piece"},
       {"label":"Short (Letter) · 8.5 × 11 in","price":50,"unit":"per piece"},
       {"label":"A4 · 8.3 × 11.7 in","price":55,"unit":"per piece"},
       {"label":"Long (Legal) · 8.5 × 13 in","price":70,"unit":"per piece"}
     ]$json$::jsonb, 2),
    ('Scanning', 'Document Services',
     'Standard single-page document scans, bulk scans (10+ pages), high-resolution photo scans, and ID front/back arranged in one file.',
     'per scan unit',
     $json$[
       {"label":"Standard scan · Single page (Document/Letter/A4)","price":10,"unit":"per page"},
       {"label":"Bulk scanning · 10+ pages (Modules/Reports)","price":null,"priceLabel":"₱5.00–₱7.00 per page (10+ pages)","unit":"per page"},
       {"label":"Photo scanning · High-resolution (old family photos)","price":20,"unit":"per photo"},
       {"label":"ID scanning · Front & back (arranged in one file)","price":15,"unit":"per ID"}
     ]$json$::jsonb, 3),
    ('Photocopying', 'Document Services',
     'Black & white, colored standard (text & small graphics), and colored premium (full page/high coverage) copies.',
     'per page',
     $json$[
       {"label":"Black & white · Short (8.5 × 11 in)","price":3,"unit":"per page"},
       {"label":"Black & white · A4 (8.27 × 11.69 in)","price":3,"unit":"per page"},
       {"label":"Black & white · Long (8.5 × 13 in)","price":4,"unit":"per page"},
       {"label":"Colored standard · Short (8.5 × 11 in)","price":10,"unit":"per page"},
       {"label":"Colored standard · A4 (8.27 × 11.69 in)","price":10,"unit":"per page"},
       {"label":"Colored standard · Long (8.5 × 13 in)","price":12,"unit":"per page"},
       {"label":"Colored premium · Short (8.5 × 11 in)","price":15,"unit":"per page"},
       {"label":"Colored premium · A4 (8.27 × 11.69 in)","price":15,"unit":"per page"},
       {"label":"Colored premium · Long (8.5 × 13 in)","price":18,"unit":"per page"}
     ]$json$::jsonb, 4),
    ('Binding', 'Document Services',
     'Binding by page capacity. The source spells the 51–150 page tier “MEDUIM”; this catalog preserves that spelling.',
     'per bind',
     $json$[
       {"label":"Slim · 1–50 pages","price":50,"unit":"per bind"},
       {"label":"MEDUIM · 51–150 pages (source spelling)","price":80,"unit":"per bind"},
       {"label":"Thick · 151–300 pages","price":120,"unit":"per bind"},
       {"label":"Jumbo · 300+ pages","price":null,"priceLabel":"₱150.00–₱200.00 per bind (staff confirms)","unit":"per bind"}
     ]$json$::jsonb, 5),
    ('Typing Job', 'Document Services',
     'Encoding, handwritten transcription, mathematics/science, spreadsheet entry, PDF-to-Word, thesis formatting, and rush fee.',
     'per task',
     $json$[
       {"label":"Simple encoding · clear copy","price":null,"priceLabel":"₱15.00–₱20.00 per page","unit":"per page"},
       {"label":"Complex encoding · tables, bullets, or bold headers","price":null,"priceLabel":"₱30.00–₱40.00 per page","unit":"per page"},
       {"label":"Handwritten notes · transcription","price":null,"priceLabel":"₱40.00–₱50.00 per page","unit":"per page"},
       {"label":"Mathematics/science · equations, fractions, scientific symbols","price":null,"priceLabel":"₱50.00–₱60.00 per page","unit":"per page"},
       {"label":"Excel data entry · lists and spreadsheet rows","price":null,"priceLabel":"₱2.00–₱3.00 per entry (row)","unit":"per entry"},
       {"label":"PDF to Word","price":null,"priceLabel":"₱50.00–₱100.00 (unit not specified in source)","unit":"unit not specified"},
       {"label":"Thesis formatting","price":null,"priceLabel":"₱150.00–₱300.00 (unit not specified in source)","unit":"unit not specified"},
       {"label":"Rush fee","price":100,"priceLabel":"+₱100.00","unit":"unit not specified"}
     ]$json$::jsonb, 6),
    ('Business / Thank You Cards', 'Cards & Invitations',
     '220–250 gsm matte board cards. Business/Thank You Card and Mini Thank You Card (2×2), each in a box of 50 pieces.',
     'per box',
     $json$[
       {"label":"Business/Thank You Card · 220–250 gsm matte board · box of 50 pcs","price":250,"unit":"per box"},
       {"label":"Mini Thank You Card (2×2) · 220–250 gsm matte board · box of 50 pcs","price":150,"unit":"per box"}
     ]$json$::jsonb, 7),
    ('Card Add-ons', 'Cards & Invitations',
     'Rounded corners cost extra per box. Layout is ₱150.00, free when ordering 2 or more boxes.',
     'per add-on',
     $json$[
       {"label":"Rounded corner add-on","price":30,"priceLabel":"+₱30.00 per box","unit":"per box"},
       {"label":"Layout fee · fewer than 2 boxes","price":150,"priceLabel":"+₱150.00","unit":"per order"},
       {"label":"Layout fee · 2 or more boxes","price":0,"priceLabel":"FREE (2 or more boxes)","unit":"per order"}
     ]$json$::jsonb, 8),
    ('Sintra Board', 'Photo & Display Prints',
     'Photo tiles and custom-cut Sintra shapes in A5, A4, Large, Medium, and Small sizes, with piece and set pricing.',
     'per order',
     $json$[
       {"label":"A5 photo tile · 5.8 × 8.3 in (ideal for desk or wall)","price":60,"unit":"per piece"},
       {"label":"A4 photo tile · 8.3 × 11.7 in (standard wall size)","price":100,"unit":"per piece"},
       {"label":"Sintra hexagon · custom cut shapes","price":null,"priceLabel":"₱50.00–₱150.00 (unit not specified; price depends on specifications)","unit":"unit not specified"},
       {"label":"Large · approx. 7.5 × 8.5 in","price":150,"unit":"per piece"},
       {"label":"Large · set of 3","price":420,"unit":"per set of 3"},
       {"label":"Medium · approx. 5 × 5.7 in","price":85,"unit":"per piece"},
       {"label":"Medium · set of 6","price":480,"unit":"per set of 6"},
       {"label":"Small · approx. 3.5 × 4 in","price":50,"unit":"per piece"},
       {"label":"Small · set of 8","price":350,"unit":"per set of 8"}
     ]$json$::jsonb, 9),
    ('Rush ID and Photo Printing', 'Photo & Display Prints',
     'Rush ID photo sets, photo print sizes 2R–8R/A4, and Instax Mini, Square, and Wide prints and sets of 10.',
     'per order',
     $json$[
       {"label":"Rush ID · 1×1 set · 6 pieces","price":50,"unit":"per set"},
       {"label":"Rush ID · 2×2 set · 4 pieces","price":60,"unit":"per set"},
       {"label":"Rush ID · Passport size · 4–5 pieces, name tag if needed","price":70,"unit":"per set"},
       {"label":"Rush ID · Student bundle · 2 pcs (2×2) + 4 pcs (1×1)","price":85,"unit":"per bundle"},
       {"label":"Rush ID · Job seeker bundle · 2 pcs (2×2) + 4 pcs (Passport Size)","price":100,"unit":"per bundle"},
       {"label":"Photo print · 2R · 2.5 × 3.5 in","price":10,"unit":"per print"},
       {"label":"Photo print · 3R · 3.5 × 5 in","price":12,"unit":"per print"},
       {"label":"Photo print · 4R · 4 × 6 in","price":15,"unit":"per print"},
       {"label":"Photo print · 5R · 5 × 7 in","price":25,"unit":"per print"},
       {"label":"Photo print · 6R · 6 × 8 in","price":45,"unit":"per print"},
       {"label":"Photo print · 8R · 8 × 10 in","price":100,"unit":"per print"},
       {"label":"Photo print · A4 · 8.3 × 11.7 in","price":50,"unit":"per print"},
       {"label":"Instax Mini · classic slim look & Insta look","price":10,"unit":"per piece"},
       {"label":"Instax Mini · set of 10","price":85,"unit":"per set of 10"},
       {"label":"Instax Square · “Instagram” look","price":15,"unit":"per piece"},
       {"label":"Instax Square · set of 10","price":120,"unit":"per set of 10"},
       {"label":"Instax Wide · landscape/group look","price":20,"unit":"per piece"},
       {"label":"Instax Wide · set of 10","price":160,"unit":"per set of 10"}
     ]$json$::jsonb, 10),
    ('Menu / QR Code Displays', 'Photo & Display Prints',
     'A5/A4 QR standees, laminated QR displays, and folded-card table tents. Prices are listed as starting prices in the source.',
     'per display',
     $json$[
       {"label":"A5 QR standee · 5.8 × 8.3 in","price":null,"priceLabel":"Starts at ₱80.00","unit":"per display"},
       {"label":"A4 QR standee · 8.3 × 11.7 in","price":null,"priceLabel":"Starts at ₱120.00","unit":"per display"},
       {"label":"A5 laminated · 5.8 × 8.3 in","price":null,"priceLabel":"Starts at ₱60.00","unit":"per display"},
       {"label":"A4 laminated · 8.3 × 11.7 in","price":null,"priceLabel":"Starts at ₱100.00","unit":"per display"},
       {"label":"Table tent · folded card","price":null,"priceLabel":"Starts at ₱150.00","unit":"per display"}
     ]$json$::jsonb, 11),
    ('Product Labels, Logo Stickers and Stickers', 'Stickers & Labels',
     'Manual-cut and machine-cut sticker sheets by size. Estimated quantities per A4 sheet and sheet prices are retained as listed.',
     'per sheet',
     $json$[
       {"label":"1 inch · 50–60 pcs per A4 · manual cut","price":40,"unit":"per sheet"},
       {"label":"2 inch · 15–20 pcs per A4 · manual cut","price":40,"unit":"per sheet"},
       {"label":"3 inch · 6–8 pcs per A4 · manual cut","price":35,"unit":"per sheet"},
       {"label":"4 inch · 4 pcs per A4 · manual cut","price":35,"unit":"per sheet"},
       {"label":"5 inch · 2 pcs per A4 · manual cut","price":35,"unit":"per sheet"},
       {"label":"1 inch · 50–60 pcs per A4 · machine cut","price":65,"unit":"per sheet"},
       {"label":"2 inch · 15–20 pcs per A4 · machine cut","price":60,"unit":"per sheet"},
       {"label":"3 inch · 6–8 pcs per A4 · machine cut","price":55,"unit":"per sheet"},
       {"label":"4 inch · 4 pcs per A4 · machine cut","price":50,"unit":"per sheet"},
       {"label":"5 inch · 2 pcs per A4 · machine cut","price":50,"unit":"per sheet"}
     ]$json$::jsonb, 12),
    ('Custom Bookmarks', 'Personalized Prints',
     'Standard Matte, Glossy Vibrant, and Luxury Finish. Source specifications and per-piece/set-of-10 prices are shown as printed.',
     'per item',
     $json$[
       {"label":"Standard Matte · specs: 50–60 pcs (as printed) · price per piece","price":40,"unit":"per piece"},
       {"label":"Standard Matte · specs: 50–60 pcs (as printed) · price for set of 10","price":65,"unit":"per set of 10"},
       {"label":"Glossy Vibrant · specs: 15–20 pcs (as printed) · price per piece","price":40,"unit":"per piece"},
       {"label":"Glossy Vibrant · specs: 15–20 pcs (as printed) · price for set of 10","price":60,"unit":"per set of 10"},
       {"label":"Luxury Finish · specs: 6–8 pcs (as printed) · price per piece","price":35,"unit":"per piece"},
       {"label":"Luxury Finish · specs: 6–8 pcs (as printed) · price for set of 10","price":55,"unit":"per set of 10"}
     ]$json$::jsonb, 13),
    ('Mini Magnetic Products', 'Personalized Prints',
     'The source lists Mini Magnetic, “2 pcs,” ₱35.00 per piece, and ₱50.00 per set of 10; confirm the unusual quantity/price basis.',
     'per item',
     $json$[
       {"label":"Mini Magnetic · specs: 2 pcs (as printed) · per piece","price":35,"unit":"per piece"},
       {"label":"Mini Magnetic · specs: 2 pcs (as printed) · set of 10","price":50,"unit":"per set of 10"}
     ]$json$::jsonb, 14),
    ('Vinyl Cutting', 'Stickers & Labels',
     'Standard matte/glossy and premium holographic/reflective/gold vinyl by width or by square inch.',
     'per cut',
     $json$[
       {"label":"Standard vinyl (matte/glossy) · Small, 1–2 inches","price":30,"unit":"per cut"},
       {"label":"Standard vinyl (matte/glossy) · Medium, 3–5 inches","price":60,"unit":"per cut"},
       {"label":"Standard vinyl (matte/glossy) · Large, 6–8 inches","price":120,"unit":"per cut"},
       {"label":"Standard vinyl · by the inch","price":null,"priceLabel":"₱10.00–₱15.00 per sq/inch","unit":"per sq/inch"},
       {"label":"Premium vinyl (holographic/reflective/gold) · Small, 1–2 inches","price":50,"unit":"per cut"},
       {"label":"Premium vinyl (holographic/reflective/gold) · Medium, 3–5 inches","price":90,"unit":"per cut"},
       {"label":"Premium vinyl (holographic/reflective/gold) · Large, 6–8 inches","price":180,"unit":"per cut"},
       {"label":"Premium vinyl · by the inch","price":null,"priceLabel":"₱20.00–₱25.00 per sq/inch","unit":"per sq/inch"}
     ]$json$::jsonb, 15),
    ('Customized Tags / Certificates', 'Cards & Invitations',
     'Customized and specialty tags, standard bond certificates, and premium linen/parchment certificates.',
     'per item',
     $json$[
       {"label":"Customized tags · set of 30 pcs (punched) · standard","price":null,"priceLabel":"Starts at ₱120.00 per set","unit":"per set of 30"},
       {"label":"Specialty tags · scalloped/shape cut · set of 30 pcs","price":null,"priceLabel":"Starts at ₱150.00 per set","unit":"per set of 30"},
       {"label":"Certificates · standard bond","price":15,"unit":"each"},
       {"label":"Premium certificates · specialty linen/parchment","price":null,"priceLabel":"₱35.00–₱50.00 each","unit":"each"}
     ]$json$::jsonb, 16),
    ('Acrylic Keychains', 'Personalized Products',
     'Acrylic keychains in Rectangle Small, Rectangle Large, Square, and Circle/Round shapes, loose or with card and sleeve.',
     'per keychain',
     $json$[
       {"label":"Rectangle (Small) · 1.4 × 2.0 in · loose (no packaging)","price":35,"unit":"per piece"},
       {"label":"Rectangle (Small) · 1.4 × 2.0 in · premium (with card & sleeve)","price":45,"unit":"per piece"},
       {"label":"Rectangle (Large) · 1.6 × 2.2 in · loose (no packaging)","price":45,"unit":"per piece"},
       {"label":"Rectangle (Large) · 1.6 × 2.2 in · premium (with card & sleeve)","price":55,"unit":"per piece"},
       {"label":"Square · 1.6 × 1.6 in · loose (no packaging)","price":35,"unit":"per piece"},
       {"label":"Square · 1.6 × 1.6 in · premium (with card & sleeve)","price":45,"unit":"per piece"},
       {"label":"Circle / Round · 1.8 in diameter · loose (no packaging)","price":40,"unit":"per piece"},
       {"label":"Circle / Round · 1.8 in diameter · premium (with card & sleeve)","price":50,"unit":"per piece"}
     ]$json$::jsonb, 17),
    ('Publication Material', 'Design & Specialty Services',
     'Basic, Standard, Complex, Full Pubmat, and Logo Design. Recommended fees and source descriptions are retained; staff confirms final scope and price.',
     'per design',
     $json$[
       {"label":"Basic Layout · simple text-only sign, name labels, or simple ID crop","price":null,"priceLabel":"FREE (or ₱20.00–₱50.00 if no print)","unit":"per design"},
       {"label":"Standard Layout · cards/bookmarks; text + logo + 1–2 images","price":null,"priceLabel":"₱100.00–₱200.00 recommended fee","unit":"per design"},
       {"label":"Complex Layout · Sintra boards, Spotify frames, or menu displays; photo editing/collaging","price":null,"priceLabel":"₱250.00–₱450.00 recommended fee","unit":"per design"},
       {"label":"Full Pubmat · posters, flyers, or social media ads · marketing-level design","price":null,"priceLabel":"₱350.00–₱600.00 recommended fee","unit":"per design"},
       {"label":"Logo Design · brand identity from scratch","price":null,"priceLabel":"₱500.00–₱1,500.00 recommended fee","unit":"per design"}
     ]$json$::jsonb, 18),
    ('Custom Button Badges', 'Personalized Products',
     '25mm small, 32mm standard, and “5mm (large)” as written in the source; choose with or without packaging.',
     'per badge',
     $json$[
       {"label":"25mm (small) · without packaging","price":12,"unit":"per piece"},
       {"label":"25mm (small) · with packaging","price":18,"unit":"per piece"},
       {"label":"32mm (standard) · without packaging","price":15,"unit":"per piece"},
       {"label":"32mm (standard) · with packaging","price":22,"unit":"per piece"},
       {"label":"5mm (large) · without packaging (source size as written)","price":15,"unit":"per piece"},
       {"label":"5mm (large) · with packaging (source size as written)","price":32,"unit":"per piece"}
     ]$json$::jsonb, 19),
    ('Ref Magnet', 'Personalized Products',
     'F1 Acrylic (Premium), Traditional flat/full magnet, and Face Cut-Out (custom shape), bare or with card and sleeve.',
     'per magnet',
     $json$[
       {"label":"F1 Acrylic (Premium) · bare","price":35,"unit":"per piece"},
       {"label":"F1 Acrylic (Premium) · with packaging (card + sleeve)","price":45,"unit":"per piece"},
       {"label":"Traditional (flat/full magnet) · bare","price":20,"unit":"per piece"},
       {"label":"Traditional (flat/full magnet) · with packaging (card + sleeve)","price":28,"unit":"per piece"},
       {"label":"Face Cut-Out (custom shape) · bare","price":25,"unit":"per piece"},
       {"label":"Face Cut-Out (custom shape) · with packaging (card + sleeve)","price":35,"unit":"per piece"}
     ]$json$::jsonb, 20),
    ('Baptismal Essentials', 'Gifts & Celebrations',
     'Candles with design in Small, Medium, and Large sizes, plus Mini Rosary. Includes both per-piece and 10+ piece bundle prices.',
     'per item',
     $json$[
       {"label":"Candle with design · Small","price":25,"unit":"per piece"},
       {"label":"Candle with design · Small · bundle (10+ pcs.)","price":18,"unit":"per piece (10+ pcs.)"},
       {"label":"Candle with design · Medium","price":35,"unit":"per piece"},
       {"label":"Candle with design · Medium · bundle (10+ pcs.)","price":28,"unit":"per piece (10+ pcs.)"},
       {"label":"Candle with design · Large","price":150,"unit":"per piece"},
       {"label":"Candle with design · Large · bundle (10+ pcs.)","price":125,"unit":"per piece (10+ pcs.)"},
       {"label":"Mini Rosary","price":35,"unit":"per piece"},
       {"label":"Mini Rosary · bundle (10+ pcs.)","price":25,"unit":"per piece (10+ pcs.)"}
     ]$json$::jsonb, 21),
    ('Invitation (5x7)', 'Cards & Invitations',
     '5×7 invitations in laminated or unlaminated finish, single or tri-card, with or without packaging.',
     'per invitation',
     $json$[
       {"label":"Laminated · single card, no packaging","price":35,"unit":"per card"},
       {"label":"Laminated · single card, with packaging","price":50,"unit":"per card"},
       {"label":"Laminated · tri-card, no packaging","price":85,"unit":"per card"},
       {"label":"Laminated · tri-card, with packaging","price":110,"unit":"per card"},
       {"label":"Unlaminated · single card, no packaging","price":25,"unit":"per card"},
       {"label":"Unlaminated · single card, with packaging","price":40,"unit":"per card"},
       {"label":"Unlaminated · tri-card, no packaging","price":65,"unit":"per card"},
       {"label":"Unlaminated · tri-card, with packaging","price":90,"unit":"per card"}
     ]$json$::jsonb, 22),
    ('Digital Invitation', 'Cards & Invitations',
     'Digital invitation tiers as listed. The PDF repeats the one-page ₱150.00 tier and does not specify prices for other page counts.',
     'per digital invitation',
     $json$[
       {"label":"1 page (one-page tier appears twice in source)","price":150,"unit":"per digital invitation"},
       {"label":"6–10 pages","price":600,"unit":"per digital invitation"}
     ]$json$::jsonb, 23),
    ('Chipbags', 'Gifts & Celebrations',
     'Mini, Regular, and Jumbo chipbags. Prices are per piece; quantity tiers are Min. (20 pcs), Standard (50 pcs), and Bulk (100+ pcs).',
     'per piece',
     $json$[
       {"label":"Mini (3.5 × 5 in) · Min. (20 pcs)","price":12,"unit":"per piece","minimumQuantity":20},
       {"label":"Mini (3.5 × 5 in) · Standard (50 pcs)","price":10,"unit":"per piece","minimumQuantity":50},
       {"label":"Mini (3.5 × 5 in) · Bulk (100+ pcs)","price":8,"unit":"per piece","minimumQuantity":100},
       {"label":"Regular (5 × 7.5 in) · Min. (20 pcs)","price":18,"unit":"per piece","minimumQuantity":20},
       {"label":"Regular (5 × 7.5 in) · Standard (50 pcs)","price":15,"unit":"per piece","minimumQuantity":50},
       {"label":"Regular (5 × 7.5 in) · Bulk (100+ pcs)","price":12,"unit":"per piece","minimumQuantity":100},
       {"label":"Jumbo (8 × 10.5 in) · Min. (20 pcs)","price":25,"unit":"per piece","minimumQuantity":20},
       {"label":"Jumbo (8 × 10.5 in) · Standard (50 pcs)","price":22,"unit":"per piece","minimumQuantity":50},
       {"label":"Jumbo (8 × 10.5 in) · Bulk (100+ pcs)","price":18,"unit":"per piece","minimumQuantity":100}
     ]$json$::jsonb, 24)
),
ranked_existing as (
  select service.ctid,
         catalog.*,
         row_number() over (
           partition by lower(trim(service.name))
           order by service.visible desc, service.updated_at desc nulls last, service.sort_order, service.ctid
         ) as match_number
  from public.services as service
  join catalog on lower(trim(service.name)) = lower(catalog.name)
),
updated as (
  update public.services as service
  set name = catalog.name,
      category = catalog.category,
      description = catalog.description,
      unit = catalog.unit,
      price = null,
      variants = catalog.variants,
      popular = false,
      visible = ranked_existing.match_number = 1,
      sort_order = catalog.sort_order,
      updated_at = now()
  from ranked_existing
  join catalog on catalog.name = ranked_existing.name
  where service.ctid = ranked_existing.ctid
  returning lower(trim(service.name)) as name
)
insert into public.services (name, category, description, unit, price, variants, popular, visible, sort_order, updated_at)
select catalog.name, catalog.category, catalog.description, catalog.unit, null, catalog.variants, false, true, catalog.sort_order, now()
from catalog
where not exists (
  select 1 from updated where updated.name = lower(catalog.name)
)
and not exists (
  select 1 from public.services existing where lower(trim(existing.name)) = lower(catalog.name)
);

create or replace function public.enforce_order_catalog_minimum_quantity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  order_item jsonb;
  selection jsonb;
  catalog_variants jsonb;
  selected_variant jsonb;
  minimum_quantity integer;
begin
  if jsonb_typeof(new.items) <> 'array' then
    return new;
  end if;

  for order_item in select value from jsonb_array_elements(new.items)
  loop
    if jsonb_typeof(order_item->'selections') <> 'array' then
      continue;
    end if;
    for selection in select value from jsonb_array_elements(order_item->'selections')
    loop
      select service.variants
      into catalog_variants
      from public.services as service
      where service.id::text = selection->>'serviceId'
        and service.visible is true;
      if not found or jsonb_typeof(catalog_variants) <> 'array' then
        continue;
      end if;

      select variant.value
      into selected_variant
      from jsonb_array_elements(catalog_variants) as variant(value)
      where variant.value->>'label' = selection->>'optionLabel'
      limit 1;
      if not found
         or coalesce(selected_variant->>'minimumQuantity', '') = '' then
        continue;
      end if;

      if coalesce(selection->>'quantity', '') !~ '^[0-9]{1,3}$'
         or coalesce(selected_variant->>'minimumQuantity', '') !~ '^[0-9]{1,3}$' then
        raise exception 'One or more service quantities are invalid.';
      end if;
      minimum_quantity := (selected_variant->>'minimumQuantity')::integer;
      if minimum_quantity > 500 then
        raise exception 'One or more service quantities are invalid.';
      end if;
      if (selection->>'quantity')::integer < minimum_quantity then
        raise exception 'The selected option requires a minimum quantity of %.', minimum_quantity;
      end if;
    end loop;
  end loop;
  return new;
end;
$function$;

drop trigger if exists orders_enforce_catalog_minimum_quantity on public.orders;
create trigger orders_enforce_catalog_minimum_quantity
before insert on public.orders
for each row execute function public.enforce_order_catalog_minimum_quantity();

commit;
