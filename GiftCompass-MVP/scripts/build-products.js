'use strict';
/**
 * Builds data/products.json: the customer-facing catalogue of REAL products only.
 *
 *   node scripts/build-products.js
 *
 * Inputs: data/sources/*_raw.json. Every record was read on 2026-12-07 from the retailer's own
 * website in a browser (product page JSON-LD / Shopify product JSON / the retailer's listing tiles):
 * product URL, name, brand, SAR price, availability signal, image URL and the retailer's own short
 * description. Nothing in those files is invented. Records that were out of stock or whose page no
 * longer existed were left out at collection time.
 *
 * This script adds the GiftCompass annotation layer (category, interests, occasions, avoid tags,
 * gender/age suitability, keywords) from transparent rules below. Those are project judgements,
 * not retailer data.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'data', 'sources');
const CHECKED = '2026-12-07';
const ALL_OCC = ['birthday', 'graduation', 'eid', 'ramadan', 'wedding', 'anniversary', 'valentines', 'mothers_day', 'fathers_day', 'housewarming', 'thank_you', 'just_because'];
const ALL_REL = ['friend', 'partner', 'parent', 'sibling', 'colleague', 'family_friend', 'child'];
const ADULT = ['teen', 'young_adult', 'adult', 'senior'];
const ALL_AGE = ['child', 'teen', 'young_adult', 'adult', 'senior'];

const read = (f) => JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'));
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const num = (x) => Math.round(Number(x) * 100) / 100;
const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Group defaults (interests, category, emoji, styles, giftTypes, personalities, avoid, occasions, relationships, ages). */
const G = {
  photography: { category: 'Cameras & Photography', emoji: '📷', interests: ['photography', 'tech'], styles: ['creative', 'fun'], giftTypes: ['gadget', 'hobby'], personalities: ['artistic', 'adventurous'], avoid: ['electronics'] },
  gaming: { category: 'Gaming', emoji: '🎮', interests: ['gaming'], styles: ['fun'], giftTypes: ['hobby', 'gadget'], personalities: ['social', 'homebody'], avoid: ['electronics'] },
  audio: { category: 'Headphones & Speakers', emoji: '🎧', interests: ['music', 'tech'], styles: ['practical', 'fun'], giftTypes: ['gadget'], personalities: ['social', 'active'], avoid: ['electronics'] },
  music: { category: 'Musical Instruments', emoji: '🎸', interests: ['music', 'art'], styles: ['creative'], giftTypes: ['hobby'], personalities: ['artistic'], avoid: [] },
  tech: { category: 'Tech & Gadgets', emoji: '💻', interests: ['tech'], styles: ['practical'], giftTypes: ['gadget'], personalities: ['homebody'], avoid: ['electronics'] },
  books: { category: 'Books', emoji: '📚', interests: ['reading'], styles: ['sentimental', 'practical'], giftTypes: ['keepsake', 'hobby'], personalities: ['calm', 'homebody'], avoid: [] },
  art: { category: 'Art Supplies', emoji: '🎨', interests: ['art'], styles: ['creative'], giftTypes: ['hobby'], personalities: ['artistic', 'calm'], avoid: [] },
  toys: { category: 'Games & Puzzles', emoji: '🧩', interests: ['gaming'], styles: ['fun', 'creative'], giftTypes: ['hobby'], personalities: ['homebody', 'social'], avoid: [] },
  travel: { category: 'Travel Essentials', emoji: '🧳', interests: ['travel'], styles: ['practical'], giftTypes: ['gadget'], personalities: ['adventurous'], avoid: [] },
  bbw: { category: 'Bath & Body', emoji: '🧴', interests: ['fragrance', 'beauty'], styles: ['luxurious'], giftTypes: ['treat'], personalities: ['calm', 'trendy'], avoid: ['scent'] },
  candle: { category: 'Home Fragrance', emoji: '🕯️', interests: ['fragrance', 'home_decor'], styles: ['luxurious'], giftTypes: ['home', 'treat'], personalities: ['calm', 'homebody'], avoid: ['scent', 'decor'] },
  beauty: { category: 'Beauty & Skincare', emoji: '💄', interests: ['beauty'], styles: ['luxurious'], giftTypes: ['treat'], personalities: ['trendy'], avoid: [] },
  perfume: { category: 'Fragrance', emoji: '🌸', interests: ['fragrance', 'beauty'], styles: ['luxurious'], giftTypes: ['treat', 'keepsake'], personalities: ['trendy', 'traditional'], avoid: ['scent'] },
  shoes: { category: 'Sneakers & Sportswear', emoji: '👟', interests: ['fitness', 'fashion', 'sports'], styles: ['practical', 'luxurious'], giftTypes: ['hobby'], personalities: ['active', 'trendy'], avoid: ['wearable'] },
  apparel: { category: 'Fashion', emoji: '🧥', interests: ['fashion'], styles: ['practical', 'luxurious'], giftTypes: ['keepsake'], personalities: ['trendy'], avoid: ['wearable'] },
  dates: { category: 'Food & Dates', emoji: '🌴', interests: ['cooking'], styles: ['sentimental', 'luxurious'], giftTypes: ['treat'], personalities: ['traditional', 'social'], avoid: ['food'] },
  jewelry: { category: 'Jewelry', emoji: '💎', interests: ['jewelry', 'fashion'], styles: ['luxurious', 'sentimental'], giftTypes: ['keepsake'], personalities: ['trendy'], avoid: ['wearable'] },
  fitness: { category: 'Fitness', emoji: '🏋️', interests: ['fitness'], styles: ['practical'], giftTypes: ['hobby'], personalities: ['active'], avoid: [] },
  outdoors: { category: 'Outdoors & Camping', emoji: '🏕️', interests: ['outdoors', 'travel'], styles: ['practical'], giftTypes: ['hobby'], personalities: ['adventurous', 'active'], avoid: [] },
  sports: { category: 'Sports', emoji: '⚽', interests: ['sports', 'fitness'], styles: ['fun', 'practical'], giftTypes: ['hobby'], personalities: ['active', 'social'], avoid: [] },
  coffee: { category: 'Coffee', emoji: '☕', interests: ['coffee'], styles: ['practical'], giftTypes: ['treat'], personalities: ['calm', 'homebody'], avoid: ['caffeine', 'food'] },
  coffeegear: { category: 'Coffee Gear', emoji: '☕', interests: ['coffee', 'cooking'], styles: ['practical', 'creative'], giftTypes: ['hobby', 'home'], personalities: ['calm', 'homebody'], avoid: ['caffeine'] },
  collectible: { category: 'Collectibles', emoji: '🏀', interests: ['sports', 'gaming'], styles: ['fun'], giftTypes: ['keepsake'], personalities: ['social'], avoid: ['decor'] }
};

/** Per-product overrides (id -> partial annotation). */
const O = {
  'jarir-581327': { interests: ['tech', 'reading', 'home_decor'], category: 'Tech & Gadgets' },
  'jarir-658389': { interests: ['reading'], giftTypes: ['gadget', 'hobby'], avoid: ['electronics'] },
  'jarir-547070': { interests: ['reading', 'cooking'], category: 'Books' },
  'jarir-497519': { interests: ['reading', 'cooking'], category: 'Books' },
  'jarir-517619': { styles: ['practical'], personalities: ['calm'] },
  'jarir-438390': { ages: ['child', 'teen', 'young_adult', 'adult'], styles: ['sentimental', 'fun'] },
  'jarir-608919': { interests: ['home_decor', 'art', 'plants'], category: 'LEGO', ages: ['young_adult', 'adult', 'senior'], personalities: ['calm', 'artistic'], styles: ['creative'] },
  'jarir-646050': { interests: ['home_decor', 'art', 'plants'], category: 'LEGO', ages: ['young_adult', 'adult', 'senior'], personalities: ['calm', 'artistic'], styles: ['creative'] },
  'jarir-671550': { interests: ['photography', 'gaming', 'art'], category: 'LEGO', ages: ['child', 'teen', 'young_adult', 'adult'] },
  'jarir-680467': { interests: ['gaming', 'tech'], category: 'LEGO', ages: ['child', 'teen', 'young_adult', 'adult'] },
  'jarir-647040': { ages: ['child', 'teen', 'young_adult', 'adult'], avoid: [] },
  'jarir-655808': { ages: ['child', 'teen', 'young_adult', 'adult'], avoid: [] },
  'jarir-690325': { ages: ['child', 'teen', 'young_adult', 'adult'] },
  'jarir-655801': { styles: ['fun', 'luxurious'], ages: ['child', 'teen', 'young_adult', 'adult'] },
  'jarir-687475': { interests: ['gaming', 'sports'], avoid: [] },
  'jarir-581198': { interests: ['gaming', 'sports'], avoid: [] },
  'jarir-683300': { styles: ['creative', 'luxurious'] },
  'jarir-645777': { interests: ['photography', 'tech', 'beauty'], styles: ['practical', 'creative'] },
  'jarir-684286': { interests: ['photography', 'travel', 'tech'] },
  'jarir-671574': { interests: ['photography', 'outdoors', 'sports', 'travel'], personalities: ['adventurous', 'active'] },
  'jarir-666614': { interests: ['tech', 'fitness'], personalities: ['active'] },
  'jarir-662006': { interests: ['tech', 'fitness'], personalities: ['active'] },
  'jarir-621412': { interests: ['tech', 'travel'] },
  'jarir-625922': { interests: ['tech', 'art'] },
  'jarir-671488': { interests: ['tech', 'reading'], category: 'E-readers & Tablets' },
  'jarir-654165': { styles: ['practical', 'luxurious'] },
  'jarir-692784': { avoid: ['electronics'] },
  'jarir-652447': { interests: ['travel', 'tech'], avoid: ['electronics'] },
  'jarir-JPP-5400520058294': { category: 'Luggage', giftTypes: ['keepsake'] },
  'jarir-676947': { giftTypes: ['treat'] },
  'jarir-592786': { ages: ALL_AGE }, 'jarir-654977': { ages: ['child', 'teen', 'young_adult', 'adult'] },
  'jarir-JPP-2015090150901': { ages: ALL_AGE },
  'jarir-663032': { interests: ['art'], personalities: ['artistic', 'traditional'] },
  'sephora-P1000215789': { category: 'Beauty & Skincare' },
  'sephora-P1000215581': { category: 'Makeup', interests: ['beauty', 'travel'] },
  'sephora-P10064930': { category: 'Makeup' },
  'sephora-P1000214877': { group: 'perfume', gender: 'female' },
  'sephora-P1000215575': { group: 'perfume' },
  'sephora-P10064524': { category: 'Hair Care' },
  'sephora-P1000215841': { category: 'Makeup', styles: ['fun', 'luxurious'] },
  'sephora-P1000214920': { category: 'Makeup', styles: ['fun'] },
  'faces-031418111443': { gender: 'any' },
  'faces-002117470113': { gender: 'male' },
  'faces-034817672752': { gender: 'female' },
  'faces-PM_Giorgio_Armani_Stronger_WithYou_absolutely_edp': { gender: 'male' },
  'faces-013118046807': { gender: 'male' },
  'faces-033318048212': { gender: 'female' },
  'faces-PM_LANCOME_Idole_EDP': { gender: 'female' },
  'faces-128316563386': { gender: 'any', personalities: ['traditional'] },
  'faces-007318101276': { group: 'beauty', category: 'Makeup' },
  'faces-019315031572': { group: 'beauty', category: 'Beauty & Skincare' },
  'nike-NKHM6803-005': { gender: 'male', name: 'Nike Vomero 18 Men\'s Road Running Shoes' },
  'nike-NKHV8150-016': { gender: 'male', name: 'Nike Vomero Plus Men\'s Road Running Shoes' },
  'nike-NKHV8154-008': { gender: 'female', name: 'Nike Vomero Plus Women\'s Road Running Shoes' },
  'nike-NKIB1873-001': { gender: 'male', name: 'Nike Pegasus 42 Men\'s Road Running Shoes' },
  'nike-NKCW2288-111': { gender: 'male', name: 'Nike Air Force 1 \'07 Men\'s Shoes', interests: ['fashion'], styles: ['luxurious'] },
  'nike-NK553558-200': { gender: 'male', name: 'Air Jordan 1 Low Men\'s Shoes', interests: ['fashion', 'sports'], styles: ['luxurious'] },
  'nike-NKIF8508-600': { name: 'Nike Mercurial Vapor 17 Elite Firm-Ground Football Boot', interests: ['sports', 'fitness'], category: 'Sports' },
  'nike-NKHV0949-010': { group: 'apparel', gender: 'male', name: 'Nike Tech Men\'s Fleece Windrunner Full-Zip Jacket' },
  'decathlon-camping-tent-mh100-2-person': { group: 'outdoors' },
  'decathlon-4-person-camping-tent-arpenaz-4-1': { group: 'outdoors', styles: ['practical', 'luxurious'] },
  'decathlon-arpenaz-500-20l-insulated-hiking-backpack': { group: 'outdoors' },
  'decathlon-adult-padel-racket-blue-pr-open-racket': { group: 'sports' },
  'decathlon-adidas-rx-series-light-padel-racket-2026-lightweight-round-intermediate-frame': { group: 'sports', styles: ['luxurious'] },
  'decathlon-football-match-ball-size-5-fifa-quality': { group: 'sports', ages: ALL_AGE },
  'decathlon-cardio-fitness-trampoline-fit-trampo-100': { styles: ['fun', 'practical'] },
  'decathlon-5-mm-grippy-and-comfortable-beginner-yoga-mat': { personalities: ['calm', 'active'] },
  'bateel-ajwa': { styles: ['practical', 'sentimental'] },
  'qavashop-sage-ses875uk-the-barista-express-coffee-machine': { group: 'coffeegear', avoid: ['caffeine', 'electronics'], styles: ['luxurious'], interests: ['coffee', 'tech', 'cooking'] },
  'qavashop-v60-coffee-drip-kit': { group: 'coffeegear' },
  'zgames-funko': { group: 'collectible' },
  'zgames-gameon': { interests: ['gaming', 'tech'] },
  'zgames-k-gaming': { styles: ['practical'] },
  'zgames-battlefield-6': { ages: ['young_adult', 'adult'], avoid: [] }
};

const EXTRA_KEYWORDS = {
  photography: ['camera', 'photo', 'photography'], gaming: ['game', 'gaming', 'controller'], audio: ['headphones', 'speaker', 'music', 'earbuds'],
  music: ['instrument', 'music'], books: ['book', 'novel', 'reading'], art: ['art', 'drawing', 'painting'], toys: ['puzzle', 'game'],
  travel: ['travel', 'trip'], candle: ['candle', 'scented candle', 'home fragrance'], bbw: ['body', 'fragrance mist', 'lotion'],
  perfume: ['perfume', 'fragrance', 'eau de parfum'], beauty: ['makeup', 'skincare', 'beauty'], shoes: ['shoes', 'sneakers', 'running'],
  apparel: ['jacket', 'clothing'], dates: ['dates', 'gift box'], jewelry: ['jewellery', 'jewelry', 'necklace', 'pendant'],
  fitness: ['workout', 'fitness', 'exercise'], outdoors: ['camping', 'hiking', 'outdoors'], sports: ['sport', 'padel', 'football'],
  coffee: ['coffee', 'coffee beans'], coffeegear: ['coffee', 'brewing'], tech: ['gadget', 'tech'], collectible: ['collectible', 'figure']
};

function make({ id, retailer, url, name, brand, price, availability, image, description, group, sku }) {
  const ov = O[id] || {};
  const g = G[ov.group || group];
  if (!g) throw new Error(`Unknown group ${group} for ${id}`);
  const nm = ov.name || name;
  const lower = `${nm} ${description || ''}`.toLowerCase();
  let gender = ov.gender || 'any';
  if (!ov.gender) { if (/\bmen'?s\b/.test(nm.toLowerCase()) && !/women/.test(nm.toLowerCase())) gender = 'male'; if (/\bwomen'?s\b/.test(nm.toLowerCase())) gender = 'female'; }
  let ages = ov.ages || (/(\d+) years and above/i.test(nm) ? (Number(nm.match(/(\d+) years and above/i)[1]) >= 18 ? ['young_adult', 'adult', 'senior'] : ALL_AGE) : ADULT);
  const kw = new Set((EXTRA_KEYWORDS[ov.group || group] || []).concat(nm.toLowerCase().replace(/[(),;:/]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !/^\d/.test(w)).slice(0, 8)));
  return {
    id, source: 'retailer', name: nm, brand: brand || nm.split(' ')[0], category: ov.category || g.category, priceSAR: num(price),
    retailer, url, image, priceCheckedOn: CHECKED, availability: availability || null,
    description: (description || '').replace(/\s+/g, ' ').trim() || null,
    retailerTags: [], emoji: g.emoji,
    interests: ov.interests || g.interests, styles: ov.styles || g.styles, giftTypes: ov.giftTypes || g.giftTypes,
    personalities: ov.personalities || g.personalities, occasions: ov.occasions || ALL_OCC,
    relationships: ov.relationships || (ages.includes('child') ? ALL_REL : ALL_REL.filter((r) => r !== 'child')),
    avoidTags: ov.avoid || g.avoid, keywords: [...kw], gender, ageGroups: ages, delivery: null,
    _lowerText: lower, sku: sku || null
  };
}

function main() {
  const out = [];
  const JARIR_IMG = 'https://www.jarir.com/cdn-cgi/image/fit=contain,width=800,height=800,quality=85,metadata=none,format=auto/https://';
  for (const [sku, group, brand, name, price, href, img] of read('jarir_raw.json')) {
    const brandName = brand || ({ Canon: 'Canon', Apple: 'Apple', Sony: 'Sony', HyperX: 'HyperX', Nintendo: 'Nintendo', Samsung: 'Samsung', JBL: 'JBL', Anker: 'Anker', Mario: 'Nintendo', Gran: 'Sony', LEGO: 'LEGO', Atrium: 'Atrium', Roco: 'Roco' })[name.split(' ')[0]] || name.split(' ')[0];
    out.push(make({ id: `jarir-${sku}`, sku, retailer: 'Jarir Bookstore', url: `https://www.jarir.com${href}`, name, brand: brandName, price, availability: 'No out-of-stock label on the retailer listing when checked', image: JARIR_IMG + img, description: null, group }));
  }
  const simple = (file, retailer, idFn, groupFn) => {
    for (const [url, name, brand, price, , avail, image, desc] of read(file)) {
      out.push(make({ id: idFn(url, name), retailer, url, name, brand, price, availability: avail, image, description: desc, group: groupFn(name, url) }));
    }
  };
  simple('bbw_raw.json', 'Bath & Body Works KSA', (u) => `bbw-${u.split('/buy-')[1]}`, (n) => (/candle/i.test(n) ? 'candle' : 'bbw'));
  simple('sephora_raw.json', 'Sephora KSA', (u) => `sephora-${u.split('/').pop()}`, () => 'beauty');
  simple('faces_raw.json', 'FACES KSA', (u) => `faces-${u.split('-').pop().replace('.html', '')}`, () => 'perfume');
  simple('nike_raw.json', 'Nike KSA (nike.sa)', (u) => `nike-${u.split('/').pop().replace('.html', '')}`, () => 'shoes');
  simple('bateel_raw.json', 'Bateel', (u) => `bateel-${u.split('/').pop().replace('.html', '')}`, () => 'dates');
  simple('swarovski_raw.json', 'Swarovski KSA', (u) => `swarovski-${u.split('/').pop().replace('.html', '')}`, () => 'jewelry');
  simple('decathlon_raw.json', 'Decathlon Saudi', (u) => `decathlon-${u.split('/products/')[1]}`, () => 'fitness');
  simple('rituals_raw.json', 'Rituals KSA', (u) => `rituals-${u.split('/').pop().replace('-multi.html', '')}`, () => 'candle');
  simple('qavashop_raw.json', 'Qavashop', (u) => `qavashop-${slug(u.split('/').pop().replace(/-\d+\.html$/, ''))}`.replace('qavashop-v60-coffee-drip-kit-drip-set-6-pieces-specialty-coffee-set-professional', 'qavashop-v60-coffee-drip-kit'), (n) => (/machine|kit|v60/i.test(n) ? 'coffeegear' : 'coffee'));
  simple('zgames_newtech_raw.json', 'ZGames', (u) => (u.includes('newtech') ? 'newtech-razer-ornata-v3' : `zgames-${/funko/.test(u) ? 'funko' : /gameon/.test(u) ? 'gameon' : /k-gaming/.test(u) ? 'k-gaming' : 'battlefield-6'}`), () => 'gaming');
  for (const p of out) if (p.id === 'newtech-razer-ornata-v3') p.retailer = 'Newtech Store';
  const ids = new Set();
  for (const p of out) { if (ids.has(p.id)) throw new Error(`duplicate ${p.id}`); ids.add(p.id); delete p._lowerText; if (!p.url || !p.image || !(p.priceSAR > 0)) throw new Error(`incomplete ${p.id}`); }
  const doc = {
    notice: 'Every product is a real item sold by the retailer named on its card. Name, brand, SAR price, photo, link and availability signal were read from the retailer\'s own website on 7 December 2026. Prices and stock change: always confirm on the retailer\'s page before buying. GiftCompass is not the seller and does not process payments.',
    builtAt: CHECKED,
    sources: [...new Set(out.map((p) => p.retailer))],
    products: out
  };
  fs.writeFileSync(path.join(ROOT, 'data', 'products.json'), JSON.stringify(doc, null, 1));
  const by = out.reduce((m, p) => ((m[p.retailer] = (m[p.retailer] || 0) + 1), m), {});
  console.log(`Wrote ${out.length} real products to data/products.json`, by);
}

if (require.main === module) main();
