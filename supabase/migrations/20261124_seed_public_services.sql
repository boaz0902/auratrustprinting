begin;

create policy "public_read_visible_services_quote_catalog"
  on public.services
  for select
  to anon, authenticated
  using (visible is true);

with seed(name, category, description, unit, variants, sort_order) as (
  values
    ('Rush ID Prints', 'Rush ID Prints', 'Rush ID photo sets in the sizes and combinations listed below.', 'per set',
     '[{"label":"6 pcs 2×2","price":45},{"label":"4 pcs 2×2","price":45},{"label":"8 pcs 2×2","price":null},{"label":"8 pcs 1×1","price":30},{"label":"9 pcs Passport size","price":40},{"label":"3 pcs 2×2 + 4 pcs 1×1 + 3 pcs Passport size","price":45}]'::jsonb, 1),
    ('DOCX | Text Only', 'DOCX', 'Text-only Word documents, priced by print mode and paper size.', 'per page',
     '[{"label":"Black and White · Short","price":3},{"label":"Black and White · Long","price":3},{"label":"Black and White · A4","price":3},{"label":"Partially Colored · Short","price":6},{"label":"Partially Colored · Long","price":6},{"label":"Partially Colored · A4","price":6},{"label":"Whole Page Colored · Short","price":6},{"label":"Whole Page Colored · Long","price":6},{"label":"Whole Page Colored · A4","price":6}]'::jsonb, 2),
    ('DOCX | Text with Image', 'DOCX', 'Word documents with text and images, priced by print mode and paper size.', 'per page',
     '[{"label":"Black and White · Short","price":6},{"label":"Black and White · Long","price":6},{"label":"Black and White · A4","price":6},{"label":"Partially Colored · Short","price":10},{"label":"Partially Colored · Long","price":10},{"label":"Partially Colored · A4","price":10},{"label":"Whole Page Colored · Short","price":10},{"label":"Whole Page Colored · Long","price":10},{"label":"Whole Page Colored · A4","price":10}]'::jsonb, 3),
    ('DOCX | Image Only', 'DOCX', 'Word documents containing images only.', 'per page',
     '[{"label":"Black and White · Short","price":null},{"label":"Black and White · Long","price":null},{"label":"Black and White · A4","price":null},{"label":"Partially Colored · Short","price":null},{"label":"Partially Colored · Long","price":null},{"label":"Partially Colored · A4","price":null},{"label":"Whole Page Colored · Short","price":null},{"label":"Whole Page Colored · Long","price":null},{"label":"Whole Page Colored · A4","price":null}]'::jsonb, 4),
    ('Xerox', 'Xerox and Scan', 'Xerox service by print mode and paper size.', 'per page',
     '[{"label":"Black and White · Short","price":null},{"label":"Black and White · Long","price":null},{"label":"Black and White · A4","price":null},{"label":"Whole Page Colored · Short","price":null},{"label":"Whole Page Colored · Long","price":null},{"label":"Whole Page Colored · A4","price":null}]'::jsonb, 5),
    ('Scan', 'Xerox and Scan', 'Scan documents and request a soft copy by email.', 'per item',
     '[{"label":"A4 and below","price":null},{"label":"Soft copy via email","price":null}]'::jsonb, 6),
    ('Photo Printing', 'Photo Printing', 'Photo print sizes and borderless options.', 'per print',
     '[{"label":"2R","price":null},{"label":"3R","price":null},{"label":"4R","price":null},{"label":"5R","price":null},{"label":"A4","price":null},{"label":"Borderless 3R","price":null},{"label":"Borderless 4R","price":null},{"label":"Borderless 5R","price":null}]'::jsonb, 7),
    ('Instax and Polaroid', 'Instax and Polaroid', 'Polaroid print styles.', 'per print',
     '[{"label":"Polaroid Mini","price":null},{"label":"Polaroid Regular","price":null},{"label":"Polaroid Wide","price":null},{"label":"Polaroid with Design","price":null}]'::jsonb, 8),
    ('Photo Strip and Photo Booth', 'Photo Strip and Photo Booth', 'Photo strip and photo booth options.', 'per item',
     '[{"label":"Photo Strip Mini","price":null},{"label":"Photo Booth","price":null},{"label":"Per Design","price":null},{"label":"Back to Back","price":null},{"label":"Photo Top","price":null}]'::jsonb, 9),
    ('Photo Cards', 'Photo Cards', 'Photo card styles and finishes.', 'per item',
     '[{"label":"Photo Cards","price":null},{"label":"Photo Cards Front and Back to Back","price":null},{"label":"Uncoated","price":null},{"label":"Glossy/Matte","price":null},{"label":"Glittered","price":null},{"label":"Halo","price":null}]'::jsonb, 10),
    ('Button Pins | 25mm', 'Button Pins', 'Choose a finish and backing.', 'per piece',
     '[{"label":"Plastic Coat · Plastic Back","price":10},{"label":"Plastic Coat · Metal Back","price":8},{"label":"Glossy/Matte Coat · Plastic Back","price":12},{"label":"Glossy/Matte Coat · Metal Back","price":10},{"label":"Glittered · Plastic Back","price":15},{"label":"Glittered · Metal Back","price":12}]'::jsonb, 11),
    ('Button Pins | 32mm', 'Button Pins', 'Choose a finish and backing.', 'per piece',
     '[{"label":"Plastic Coat · Plastic Back","price":13},{"label":"Plastic Coat · Metal Back","price":10},{"label":"Glossy/Matte Coat · Plastic Back","price":18},{"label":"Glossy/Matte Coat · Metal Back","price":15},{"label":"Glittered · Plastic Back","price":20},{"label":"Glittered · Metal Back","price":20}]'::jsonb, 12),
    ('Button Pins | 58mm', 'Button Pins', 'Choose a finish and backing.', 'per piece',
     '[{"label":"Plastic Coat · Plastic Back","price":15},{"label":"Plastic Coat · Metal Back","price":12},{"label":"Glossy/Matte Coat · Plastic Back","price":25},{"label":"Glossy/Matte Coat · Metal Back","price":20},{"label":"Glittered · Plastic Back","price":30},{"label":"Glittered · Metal Back","price":25}]'::jsonb, 13),
    ('Keychain Mini', 'Keychains', 'Mini keychain quantities and optional photo top.', 'per set',
     '[{"label":"Back to Back","price":20},{"label":"5 for","price":80}]'::jsonb, 14),
    ('Keychain Photo Strip', 'Keychains', 'Photo strip keychain quantities and optional photo top.', 'per set',
     '[{"label":"Back to Back","price":35},{"label":"2 for","price":60}]'::jsonb, 15)
)
insert into public.services (name, category, description, unit, price, variants, popular, visible, sort_order, updated_at)
select seed.name, seed.category, seed.description, seed.unit, null, seed.variants, false, true, seed.sort_order, now()
from seed
where not exists (
  select 1
  from public.services existing
  where existing.name = seed.name
    and existing.category = seed.category
);

commit;
