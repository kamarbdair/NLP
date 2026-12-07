'use strict';
/**
 * Builds data/research/catalog_phase3.json, the single catalogue the server loads.
 *
 *   node scripts/build-catalog.js [path/to/products.ts]
 *
 * Sources
 *   1. REAL retailer products: the 31 listings in the repository's hackathon prototype
 *      (../src/lib/products.ts by default). Name, SAR price, retailer, image URL, product URL and the
 *      date the price was checked are copied verbatim. The short "why" line and the tags were written
 *      by the project team in that prototype and are kept as the product's curated description.
 *   2. Annotation layer for those products: data/annotations/real_products.json (engine attributes
 *      such as interests, occasions and avoid tags; project-team judgements, not retailer data).
 *   3. ILLUSTRATIVE gift ideas: data/annotations/illustrative_products.json (the 48 items of the
 *      first MVP). They are not live listings and are always labelled as illustrative in the UI.
 *
 * If products.ts is not available (e.g. GiftCompass-MVP copied on its own), the script keeps the
 * real products already in data/research/catalog_phase3.json and only refreshes annotations.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'research', 'catalog_phase3.json');
const tsPath = process.argv[2] || path.join(ROOT, '..', 'src', 'lib', 'products.ts');

function parseProductsTs(src) {
  const checked = (src.match(/const CHECKED = "([^"]+)"/) || [])[1];
  const body = src.slice(src.indexOf('export const PRODUCTS'));
  const blocks = body.split(/\n\s*\{\s*\n/).slice(1);
  const str = (b, key) => {
    const m = b.match(new RegExp(`${key}:\\s*\\n?\\s*(["'])((?:\\\\.|(?!\\1).)*)\\1`));
    return m ? m[2].replace(/\\(["'])/g, '$1') : null;
  };
  const arr = (b, key) => { const m = b.match(new RegExp(`${key}:\\s*\\[([^\\]]*)\\]`)); return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : []; };
  return blocks.map((b) => ({
    id: str(b, 'id'), name: str(b, 'name'), price: Number((b.match(/price:\s*([\d.]+)/) || [])[1]),
    store: str(b, 'store'), image: str(b, 'image'), url: str(b, 'url'), priceCheckedOn: checked,
    tags: arr(b, 'tags'), archetype: str(b, 'archetype'), why: str(b, 'why'), prefs: arr(b, 'prefs')
  })).filter((p) => p.id && p.name);
}

function main() {
  const ann = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'annotations', 'real_products.json'), 'utf8')).annotations;
  const illus = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'annotations', 'illustrative_products.json'), 'utf8'));
  let real;
  if (fs.existsSync(tsPath)) {
    real = parseProductsTs(fs.readFileSync(tsPath, 'utf8'));
    console.log(`Read ${real.length} real products from ${path.relative(ROOT, tsPath)}`);
  } else {
    const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    real = prev.products.filter((p) => p.source === 'retailer').map((p) => p.raw);
    console.log(`products.ts not found; reusing ${real.length} real products from data/research/catalog_phase3.json`);
  }
  const products = [];
  for (const r of real) {
    const a = ann[r.id];
    if (!a) throw new Error(`No annotation for real product ${r.id}`);
    products.push({
      id: r.id, source: 'retailer', name: r.name, category: a.category, priceSAR: r.price,
      retailer: r.store, url: r.url, image: r.image, priceCheckedOn: r.priceCheckedOn,
      description: r.why, retailerTags: r.tags, emoji: a.emoji,
      interests: a.interests, styles: a.styles, giftTypes: a.giftTypes, personalities: a.personalities,
      occasions: a.occasions, relationships: a.relationships, avoidTags: a.avoidTags, keywords: a.keywords,
      gender: a.gender || 'any', ageGroups: a.ageGroups,
      delivery: null,
      raw: r
    });
  }
  for (const p of illus.products) {
    products.push({
      ...p, source: 'illustrative', retailer: null, url: null, image: null, priceCheckedOn: null,
      description: null, retailerTags: [], gender: p.gender || 'any',
      ageGroups: p.ageGroups || ['teen', 'young_adult', 'adult', 'senior'], delivery: null
    });
  }
  const ids = new Set();
  for (const p of products) { if (ids.has(p.id)) throw new Error(`Duplicate id ${p.id}`); ids.add(p.id); }
  const out = {
    notice: 'Products marked "Real listing" are real items from Saudi-serving retailers; name, SAR price, image and link were read from the retailer page on the date shown (prices change, so confirm with the retailer). Items marked "Illustrative idea" are example gift ideas written for the prototype: not live listings, no retailer and no link. GiftCompass has no live retailer API integration and no partnership with these retailers.',
    builtAt: new Date().toISOString().slice(0, 10),
    sources: {
      retailer: 'Repository hackathon prototype src/lib/products.ts (31 listings read from retailer pages, prices checked 2026-09-16)',
      illustrative: 'GiftCompass MVP demo catalogue (48 example gift ideas, prototype-authored)'
    },
    products
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log(`Wrote ${products.length} products (${products.filter((p) => p.source === 'retailer').length} real, ${products.filter((p) => p.source === 'illustrative').length} illustrative) to data/research/catalog_phase3.json`);
}

if (require.main === module) main();
module.exports = { parseProductsTs };
