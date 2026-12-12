'use strict';
const { db, writeAll, slugify, getSetting } = require('./db');

const real = (file) => `/images/products/${file}`;
const stock = (name) => `/images/stock/${name}.jpg`;

// slug, name, Urdu name, tile photo
const CATEGORIES = [
  ['medicines', 'Medicines', 'دوائیں', stock('pills')],
  ['cosmetics', 'Cosmetics & Skin Care', 'کاسمیٹکس', real('jenpharm-serums.jpg')],
  ['medical-devices', 'Medical Devices', 'طبی آلات', real('evocheck.webp')],
  ['surgical', 'Surgical Aids', 'سرجیکل سامان', real('air-mattress.webp')],
  ['health-care', 'Health & Personal Care', 'صحت و نگہداشت', real('gaysu-shampoo.webp')],
  ['branded-perfumes', 'Branded Perfumes', 'برانڈڈ پرفیوم', real('lattafa-ajwad.jpg')],
  ['herbal-perfumes', 'Herbal Perfumes & Attar', 'ہربل عطر', stock('attar')],
  ['jewellery', 'Jewellery', 'جیولری', real('bangles.jpg')],
  ['ladies-bags', 'Ladies Bags', 'لیڈیز بیگ', stock('handbag')],
  ['wallets', 'Wallets', 'بٹوے', stock('wallet')],
  ['watches', 'Watches & Clocks', 'گھڑیاں', real('skmei-watch.jpg')],
  ['glasses', 'Glasses & Clip-ons', 'عینکیں', stock('glasses')],
  ['undergarments', 'Undergarments', 'زیر جامہ', stock('socks')],
  ['fitness', 'Fitness Equipment', 'فٹنس کا سامان', stock('dumbbell')],
  ['food', 'Food, Chocolates & Candies', 'چاکلیٹ اور خوراک', real('chocolate-gift-box.webp')],
  ['office-furniture', 'Office Chairs & Tables', 'دفتری فرنیچر', stock('officechair')],
];

/*
 * category, name, brand, pack size, price in Rs, stock, photo, description, options
 * Options: rx (prescription needed), featured, realPrice (price taken from the shop's
 * own posts; every other price is a sample to be corrected in the admin panel).
 */
const PRODUCTS = [
  ['medicines', 'Panadol 500 mg Tablets', 'GSK', '10 tablets', 40, 200, stock('pills'), 'Paracetamol tablets for fever and everyday pain. Follow the leaflet or your pharmacist’s advice.', { featured: true }],
  ['medicines', 'Disprin Tablets', 'Reckitt', '10 tablets', 35, 150, stock('pills'), 'Soluble aspirin tablets. Not for children. Ask a pharmacist if you take blood thinners.', {}],
  ['medicines', 'ORS Rehydration Sachets', '', '5 sachets', 150, 80, stock('syrup'), 'Oral rehydration salts to replace fluids lost to diarrhoea, vomiting or heat.', {}],
  ['medicines', 'Surbex Z Multivitamin', 'Abbott', '30 tablets', 650, 60, stock('capsules'), 'Vitamin B-complex, vitamin C, vitamin E and zinc supplement.', {}],
  ['medicines', 'Cac-1000 Plus Effervescent', 'GSK', '10 tablets', 450, 45, stock('capsules'), 'Calcium with vitamin C and D, dissolved in water.', {}],
  ['medicines', 'Augmentin 625 mg Tablets', 'GSK', '6 tablets', 330, 40, stock('pills'), 'Antibiotic. Sold only with a doctor’s prescription.', { rx: true }],
  ['medicines', 'Glucophage 500 mg Tablets', 'Merck', '50 tablets', 280, 50, stock('pills'), 'Metformin for diabetes. Sold only with a doctor’s prescription.', { rx: true }],

  ['cosmetics', 'Jenpharm MaxDif Brightening Serum', 'Jenpharm', '1 bottle', 1998, 15, real('jenpharm-serums.jpg'), 'Skin brightening serum from Jenpharm.', { featured: true, realPrice: true }],
  ['cosmetics', 'Jenpharm MandelAC Serum 20%', 'Jenpharm', '1 bottle', 1998, 15, real('jenpharm-serums.jpg'), 'Mandelic acid serum for acne-prone skin. Use sunscreen during the day.', { realPrice: true }],
  ['cosmetics', 'Matte Lipstick', '', '1 piece', 650, 40, stock('lipstick'), 'Long-wear matte lipstick. Ask us on WhatsApp for available shades.', {}],
  ['cosmetics', 'Moisturising Face Cream', '', '50 g', 850, 30, stock('cream'), 'Daily moisturiser for face and neck.', {}],

  ['medical-devices', 'EvoCheck GM700S Glucose Monitor', 'PharmEvo', 'Meter kit', 2400, 12, real('evocheck.webp'), 'Blood glucose monitoring system for checking sugar at home.', { featured: true }],
  ['medical-devices', 'EasyGluco Blood Glucose Monitor', 'Infopia', 'Meter kit', 2600, 10, real('easygluco.webp'), 'Auto-coding glucose monitor for self-testing.', {}],
  ['medical-devices', 'Digital Blood Pressure Monitor', '', '1 unit', 4800, 8, stock('bpmonitor'), 'Upper-arm blood pressure monitor with a digital display.', {}],
  ['medical-devices', 'Digital Thermometer', '', '1 unit', 350, 50, stock('thermometer'), 'Quick-read digital thermometer.', {}],
  ['medical-devices', 'Compressor Nebulizer', '', '1 unit', 4200, 6, stock('nebulizer'), 'Nebulizer for breathing medicine, with mask set.', {}],

  ['surgical', 'Medicare Anti-Bedsore Air Mattress', 'Medicare', 'Mattress with pump', 7500, 5, real('air-mattress.webp'), 'Alternating pressure mattress with pump, for patients who stay in bed for long periods.', { featured: true }],
  ['surgical', 'Wheelchair', '', '1 unit', 18500, 3, stock('wheelchair'), 'Wheelchair with footrests. Call us before ordering to check size.', {}],
  ['surgical', 'First Aid Kit', '', '1 kit', 1400, 20, stock('firstaid'), 'Bandages, antiseptic and basic supplies for home, car or office.', {}],
  ['surgical', 'Surgical Face Masks', '', 'Box of 50', 300, 100, stock('mask'), 'Disposable three-layer face masks.', {}],

  ['health-care', 'Gaysu Amla Shampoo', 'Saeed Ghani', '200 ml', 380, 35, real('gaysu-shampoo.webp'), 'Herbal shampoo with amla. Also available in Mughziat and Shikakai.', {}],
  ['health-care', 'MAD Teeth Whitening Powder & Foam', 'MAD Dental', '1 pack', 1250, 18, real('mad-dental.webp'), 'Teeth whitening care from MAD Dental.', {}],
  ['health-care', 'Stevia Sweetener Sachets', 'Tropicana Slim', '50 sachets', 850, 25, real('stevia.webp'), 'Zero-calorie stevia sweetener for tea and coffee. Other brands also in store.', { featured: true }],

  ['branded-perfumes', 'Lattafa Khamrah Qahwa', 'Lattafa', '100 ml EDP', 9500, 8, real('lattafa-khamrah-qahwa.jpg'), 'Warm, sweet eau de parfum with a coffee note.', { featured: true }],
  ['branded-perfumes', 'Lattafa Khamrah Dukhan', 'Lattafa', '100 ml EDP', 9800, 6, real('lattafa-khamrah-dukhan.jpg'), 'The smoky version of Khamrah.', {}],
  ['branded-perfumes', 'Lattafa Khamrah', 'Lattafa', '100 ml EDP', 8800, 10, real('lattafa-khamrah.jpg'), 'Sweet, spicy and long-lasting eau de parfum.', {}],
  ['branded-perfumes', 'Lattafa Ajwad', 'Lattafa', '60 ml EDP', 5200, 10, real('lattafa-ajwad.jpg'), 'Fruity oriental eau de parfum in a patterned bottle.', { featured: true }],
  ['branded-perfumes', 'Lattafa Fakhar (Silver)', 'Lattafa', '100 ml EDP', 6500, 9, real('lattafa-fakhar.jpg'), 'Fresh eau de parfum in a presentation box.', { featured: true }],
  ['branded-perfumes', 'Lattafa Maahir Black Edition', 'Lattafa', '100 ml EDP', 6800, 7, real('lattafa-maahir.jpg'), 'Black bottle with horse-head cap.', {}],
  ['branded-perfumes', 'Lattafa Eclaire', 'Lattafa', '100 ml EDP', 8200, 8, real('lattafa-eclaire.jpg'), 'Creamy, sweet eau de parfum.', {}],
  ['branded-perfumes', 'Lattafa His Confession', 'Lattafa', '100 ml EDP', 9200, 5, real('lattafa-his-confession.jpg'), 'Eau de parfum for men.', {}],
  ['branded-perfumes', 'Afnan Pure Musk', 'Afnan', '100 ml EDP', 5800, 10, real('afnan-pure-musk.jpg'), 'Clean, soft musk eau de parfum.', {}],
  ['branded-perfumes', 'Rasasi Passion', 'Rasasi', '100 ml EDP', 5500, 8, real('rasasi-passion.jpg'), 'Eau de parfum from Rasasi.', {}],
  ['branded-perfumes', 'Riggs Honor', 'Riggs', '100 ml EDP', 6200, 4, real('riggs-honor.jpg'), 'Boxed eau de parfum, a good gift.', {}],
  ['branded-perfumes', 'Alba Parfums Blue', 'Alba Parfums', '100 ml', 3500, 12, real('alba-blue.jpg'), 'Fresh fragrance in a blue glass bottle.', {}],
  ['branded-perfumes', 'Alba Parfums Black', 'Alba Parfums', '100 ml', 3500, 12, real('alba-black.jpg'), 'Deeper fragrance in a matte black bottle.', {}],
  ['branded-perfumes', 'Mousuf Eau de Parfum', '', '100 ml EDP', 3200, 10, real('mousuf.jpg'), 'Eau de parfum in a jute pouch.', {}],

  ['herbal-perfumes', 'Oud Attar', '', '12 ml roll-on', 650, 30, stock('attar'), 'Alcohol-free oud attar.', {}],
  ['herbal-perfumes', 'Rose Attar', '', '12 ml roll-on', 450, 30, stock('attar'), 'Alcohol-free rose attar.', {}],
  ['herbal-perfumes', 'White Musk Attar', '', '12 ml roll-on', 450, 30, stock('attar'), 'Alcohol-free white musk attar.', {}],

  ['jewellery', 'Stone Ring', '', 'Assorted designs', 450, 100, real('rings.jpg'), 'Gold and silver tone rings with stones. Tell us your size and colour in the order note.', { featured: true }],
  ['jewellery', 'Glitter Bangles', '', 'One dozen', 300, 60, real('bangles.jpg'), 'Glitter bangles in many colours. Write the colour and size in the order note.', {}],
  ['jewellery', 'Pendant Necklace', '', '1 piece', 1200, 15, stock('necklace'), 'Fashion pendant necklace.', {}],

  ['ladies-bags', 'Ladies Shoulder Bag', '', '1 piece', 3500, 12, stock('handbag'), 'Everyday shoulder bag with zip compartment.', {}],
  ['wallets', 'Men’s Leather Wallet', '', '1 piece', 1500, 25, stock('wallet'), 'Bi-fold wallet with card slots.', {}],

  ['watches', 'SKMEI Day-Date Watch', 'SKMEI', 'Nylon strap', 2800, 20, real('skmei-watch.jpg'), 'Quartz watch with day and date. Write your colour choice in the order note.', { featured: true }],
  ['watches', 'Wall Clock', '', 'Many designs', 2500, 20, real('clocks-fitness-shelf.webp'), 'Wall clocks in several sizes and designs. We confirm the design on WhatsApp.', {}],

  ['glasses', 'Reading Glasses', '', '1 pair', 600, 25, stock('glasses'), 'Ready-made reading glasses. Write your number in the order note.', {}],
  ['glasses', 'Glasses with Clip-on Sunshade', '', '1 set', 1500, 15, stock('sunglasses'), 'Frame with attachable sunshade lens.', {}],

  ['undergarments', 'Cotton Socks', '', '3 pairs', 450, 50, stock('socks'), 'Soft cotton socks.', {}],
  ['undergarments', 'Men’s Cotton Vests', '', 'Pack of 3', 950, 40, stock('undershirt'), 'Cotton vests. Write your size in the order note.', {}],

  ['fitness', 'Dumbbell Pair', '', '2 × 5 kg', 4500, 8, stock('dumbbell'), 'A pair of dumbbells for home workouts.', {}],
  ['fitness', 'Yoga Mat', '', '6 mm', 1800, 20, stock('yogamat'), 'Non-slip exercise mat.', {}],
  ['fitness', 'Resistance Band', '', '1 piece', 650, 40, stock('band'), 'Stretch band with handles for home exercise.', {}],
  ['fitness', 'Aerobic Step', '', '1 unit', 3800, 6, real('clocks-fitness-shelf.webp'), 'Step platform for home exercise.', {}],

  ['food', 'Horlicks', 'Horlicks', '500 g', 1250, 25, real('grocery-shelf.webp'), 'Malted milk drink powder.', { featured: true }],
  ['food', 'Nescafé Classic Coffee', 'Nescafé', '200 g', 1850, 20, real('nescafe.webp'), 'Instant coffee. Gold and other sizes also in store.', {}],
  ['food', 'Young’s Choco Bliss Spread', 'Young’s', '350 g', 750, 30, real('choco-bliss.webp'), 'Cocoa spread: Hazelnut, Milky or Double Chocolate. Write your flavour in the order note.', { featured: true }],
  ['food', 'Chocolate Gift Box', '', '1 box', 1100, 15, real('chocolate-gift-box.webp'), 'Foil-wrapped chocolates in a gift box.', {}],
  ['food', 'Kato Nata de Coco Drink', 'Kato', '320 ml', 180, 96, real('kato-juice.webp'), 'Fruit drink with nata de coco. Melon, coconut, strawberry, lychee or orange.', {}],
  ['food', 'LU Wheatable Digestive Biscuits', 'LU', '1 box', 220, 60, real('wheatable.webp'), 'High fibre or sugar free. Write your choice in the order note.', {}],
  ['food', 'Assorted Candies', '', '250 g', 300, 40, stock('candy'), 'Mixed candies.', {}],
  ['food', 'Pure Honey', '', '500 g', 1200, 20, stock('honey'), 'Natural honey.', {}],

  ['office-furniture', 'Office Chair with Mesh Back', '', '1 chair', 14500, 5, stock('officechair'), 'Height-adjustable chair with wheels. We confirm delivery charges for large items by phone.', {}],
  ['office-furniture', 'Office Table', '', '1 table', 18000, 3, stock('desk'), 'Work table for office or study. We confirm delivery charges for large items by phone.', {}],
];

// Photos that are real but do not show only that product, so they should be replaced.
const NEEDS_OWN_PHOTO = new Set(['Horlicks', 'Wall Clock', 'Aerobic Step', 'Jenpharm MaxDif Brightening Serum', 'Jenpharm MandelAC Serum 20%']);

// Extra gallery photos (close-ups cut from the shop's own pictures), by main photo.
const EXTRA_PHOTOS = {
  'skmei-watch.jpg': ['skmei-watch-silver.jpg', 'skmei-watch-rose.jpg', 'skmei-watch-black.jpg'],
  'lattafa-ajwad.jpg': ['lattafa-ajwad-close.jpg'],
  'lattafa-fakhar.jpg': ['lattafa-fakhar-close.jpg'],
  'lattafa-maahir.jpg': ['lattafa-maahir-close.jpg'],
};

/** Runs once, also on a store that was set up before the gallery existed. */
function addGalleryPhotos() {
  if (getSetting('gallery_photos_added')) return;
  writeAll([
    ...Object.entries(EXTRA_PHOTOS).map(([main, extra]) => [
      `UPDATE products SET photos = ? WHERE image = ? AND photos = '[]'`,
      [JSON.stringify(extra.map(real)), real(main)],
    ]),
    ['INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['gallery_photos_added', 'true']],
  ]);
}

/** Fills an empty database with the shop's categories and starting products. */
function fillShop() {
  const rows = CATEGORIES.map(([slug, name, urdu, image], index) => [
    'INSERT INTO categories (id, slug, name, urdu, image, sort) VALUES (?, ?, ?, ?, ?, ?)',
    [index + 1, slug, name, urdu, image, index + 1],
  ]);
  const ids = new Map(CATEGORIES.map(([slug], index) => [slug, index + 1]));
  const used = new Set();
  for (const [category, name, brand, unit, price, qty, image, description, options] of PRODUCTS) {
    let slug = slugify(name);
    for (let n = 2; used.has(slug); n++) slug = `${slugify(name)}-${n}`;
    used.add(slug);
    const sampleImage = image.startsWith('/images/stock/') || NEEDS_OWN_PHOTO.has(name);
    rows.push([
      `INSERT INTO products (slug, name, brand, category_id, unit, description, price, stock, image, rx, featured, sample_price, sample_image)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [slug, name, brand, ids.get(category), unit, description, price, qty, image,
        options.rx ? 1 : 0, options.featured ? 1 : 0, options.realPrice ? 0 : 1, sampleImage ? 1 : 0],
    ]);
  }
  writeAll(rows);
}

const isEmpty = () => !db.prepare('SELECT 1 FROM categories').get();

module.exports = function seed() {
  if (isEmpty()) {
    try {
      fillShop();
    } catch (err) {
      // Online, two copies of the server can start together; the other one may have filled it
      if (isEmpty()) throw err;
    }
  }
  addGalleryPhotos();
};
