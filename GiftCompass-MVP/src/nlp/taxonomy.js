'use strict';
/**
 * GiftCompass interest taxonomy: the 17 interest categories the questionnaire offers and the
 * catalogue is annotated with. Each category has
 *   - label        shown to users
 *   - prototype    a short natural-language description; embedded once by Sentence-BERT and used
 *                  as the category prototype for zero-shot interest classification, and used as the
 *                  category document for the TF-IDF classifier
 *   - seeds        English seed terms for the lexicon classifier (multi-word phrases allowed)
 *   - ar           Arabic seed terms (the sentence encoder is English-only, so Arabic is covered by
 *                  the lexicon only)
 *
 * Seed lists were written by the project team for this prototype. They are inputs to one of the
 * compared classifiers (the lexicon baseline), not ground truth.
 */
const INTERESTS = {
  reading: { label: 'reading', prototype: 'Loves reading books, novels and literature; a bookworm who reads every night, journals and enjoys book clubs.',
    seeds: ['read', 'reading', 'reader', 'book', 'books', 'novel', 'novels', 'bookworm', 'booktok', 'library', 'literature', 'fiction', 'fantasy', 'thriller', 'mystery', 'poetry', 'kindle', 'e-reader', 'author', 'chapter', 'book club', 'journal', 'journaling', 'bookshelf', 'manga'],
    ar: ['قراءه', 'كتاب', 'كتب', 'روايه', 'روايات', 'مكتبه'] },
  gaming: { label: 'games and puzzles', prototype: 'Plays video games on PlayStation, Xbox, Nintendo Switch or PC, streams gameplay, and enjoys board games and puzzles.',
    seeds: ['game', 'games', 'gaming', 'gamer', 'gameplay', 'playstation', 'ps5', 'ps4', 'xbox', 'nintendo', 'switch', 'console', 'controller', 'esports', 'twitch', 'streamer', 'streaming', 'fortnite', 'minecraft', 'fifa', 'call of duty', 'battlefield', 'mario', 'zelda', 'board game', 'board games', 'puzzle', 'puzzles', 'jigsaw', 'chess', 'rgb', 'gaming setup', 'pc gamer'],
    ar: ['العاب', 'لعبه', 'بلايستيشن', 'قيمر', 'قيمنق', 'اكس بوكس'] },
  coffee: { label: 'coffee', prototype: 'A coffee lover who brews specialty coffee at home: espresso, latte art, V60 pour-over, single-origin beans and cafe hopping.',
    seeds: ['coffee', 'espresso', 'latte', 'cappuccino', 'americano', 'flat white', 'barista', 'v60', 'pour over', 'pourover', 'chemex', 'aeropress', 'french press', 'beans', 'roast', 'roaster', 'roastery', 'cafe', 'café', 'caffeine', 'arabic coffee', 'gahwa', 'qahwa', 'dallah', 'cold brew', 'latte art', 'grinder', 'specialty coffee', 'matcha latte'],
    ar: ['قهوه', 'كوفي', 'اسبريسو', 'دله', 'محمصه', 'باريستا'] },
  cooking: { label: 'cooking and food', prototype: 'Enjoys cooking and baking at home, trying new recipes and cuisines, spices, desserts, chocolate and good food.',
    seeds: ['cook', 'cooking', 'cooks', 'chef', 'recipe', 'recipes', 'kitchen', 'bake', 'baking', 'baker', 'cake', 'cakes', 'cookies', 'bread', 'dessert', 'desserts', 'spice', 'spices', 'cuisine', 'meal prep', 'food', 'foodie', 'dinner', 'chocolate', 'sweets', 'dates', 'kabsa', 'airfryer', 'air fryer', 'grill', 'bbq', 'tea', 'matcha'],
    ar: ['طبخ', 'طبخات', 'وصفه', 'وصفات', 'مطبخ', 'حلويات', 'كيك', 'خبز', 'اكل'] },
  tech: { label: 'technology', prototype: 'Into technology and gadgets: smartphones, laptops, headphones, smart home devices, coding and the latest tech reviews.',
    seeds: ['tech', 'technology', 'gadget', 'gadgets', 'laptop', 'computer', 'pc', 'iphone', 'android', 'smartphone', 'phone', 'tablet', 'ipad', 'headphones', 'earbuds', 'airpods', 'smartwatch', 'coding', 'programming', 'developer', 'software', 'ai', 'robot', 'unboxing', 'tech review', 'keyboard', 'monitor', 'desk setup', 'smart home'],
    ar: ['تقنيه', 'جوال', 'لابتوب', 'برمجه', 'سماعات', 'اجهزه'] },
  fitness: { label: 'fitness', prototype: 'Works out regularly: gym training, weightlifting, running, pilates, yoga, home workouts and healthy living.',
    seeds: ['fitness', 'gym', 'workout', 'workouts', 'exercise', 'training', 'train', 'weights', 'weightlifting', 'lifting', 'dumbbell', 'dumbbells', 'squat', 'run', 'running', 'runner', 'marathon', 'jog', 'jogging', 'cardio', 'pilates', 'yoga', 'stretching', 'protein', 'gains', 'crossfit', 'hiit', 'steps', 'healthy', 'fit'],
    ar: ['رياضه', 'جيم', 'تمارين', 'نادي', 'ركض', 'يوغا', 'بيلاتس'] },
  sports: { label: 'sports and teams', prototype: 'A sports fan who plays or follows football, basketball, padel, tennis, golf or cycling and supports a favourite team.',
    seeds: ['sport', 'sports', 'football', 'soccer', 'basketball', 'nba', 'padel', 'tennis', 'golf', 'cycling', 'bike', 'swimming', 'match', 'team', 'league', 'goal', 'jersey', 'al hilal', 'al nassr', 'ittihad', 'ronaldo', 'messi', 'jordan', 'world cup', 'stadium', 'volleyball'],
    ar: ['كوره', 'كره القدم', 'الهلال', 'النصر', 'الاتحاد', 'بادل', 'مباراه', 'دوري'] },
  outdoors: { label: 'outdoors and camping', prototype: 'Loves the outdoors: camping in the desert, hiking mountain trails, stargazing, picnics, beaches and nature trips.',
    seeds: ['outdoors', 'outdoor', 'camping', 'camp', 'tent', 'hike', 'hiking', 'trail', 'trek', 'mountain', 'mountains', 'desert', 'dunes', 'stargazing', 'stars', 'nature', 'picnic', 'beach', 'kashta', 'fishing', 'adventure', 'bonfire', 'campfire', 'wilderness'],
    ar: ['كشته', 'تخييم', 'بر', 'صحراء', 'رحله بريه', 'هايكنج', 'طبيعه'] },
  art: { label: 'art and crafts', prototype: 'Creative and artistic: painting, drawing, sketching, calligraphy, pottery, knitting, sewing and handmade crafts.',
    seeds: ['art', 'artist', 'artistic', 'paint', 'painting', 'painter', 'watercolor', 'watercolour', 'acrylic', 'draw', 'drawing', 'sketch', 'sketching', 'illustration', 'calligraphy', 'pottery', 'ceramics', 'craft', 'crafts', 'crafting', 'diy', 'handmade', 'knit', 'knitting', 'crochet', 'sew', 'sewing', 'embroidery', 'canvas', 'stationery', 'pens', 'museum', 'gallery'],
    ar: ['رسم', 'فن', 'فنون', 'خط عربي', 'تلوين', 'فخار', 'كروشيه', 'خياطه', 'يدوي'] },
  photography: { label: 'photography', prototype: 'Passionate about photography and filmmaking: cameras, lenses, film photos, editing pictures and capturing moments.',
    seeds: ['photo', 'photos', 'photography', 'photographer', 'camera', 'cameras', 'lens', 'lenses', 'film camera', 'polaroid', 'instax', 'shoot', 'photoshoot', 'portrait', 'lightroom', 'editing', 'filmmaking', 'videography', 'vlog', 'vlogging', 'drone', 'canon', 'nikon', 'sony', 'gopro'],
    ar: ['تصوير', 'كاميرا', 'مصور', 'صور', 'عدسه'] },
  fragrance: { label: 'fragrance and oud', prototype: 'Loves perfume and fragrance: oud, bakhoor, musk, amber scents, scented candles and building a perfume collection.',
    seeds: ['perfume', 'perfumes', 'fragrance', 'fragrances', 'scent', 'scents', 'cologne', 'oud', 'bakhoor', 'bukhoor', 'musk', 'amber', 'eau de parfum', 'edp', 'parfum', 'candle', 'candles', 'scented candle', 'perfume collection', 'perfumetok', 'diffuser', 'incense'],
    ar: ['عطر', 'عطور', 'عود', 'بخور', 'مسك', 'دهن عود', 'شموع'] },
  beauty: { label: 'beauty and self-care', prototype: 'Into beauty and self-care: skincare routines, makeup, nails, hair care, spa days and pampering.',
    seeds: ['beauty', 'skincare', 'skin care', 'makeup', 'make up', 'serum', 'moisturiser', 'moisturizer', 'cleanser', 'sunscreen', 'spf', 'lipstick', 'eyeshadow', 'mascara', 'foundation', 'blush', 'nails', 'nail art', 'manicure', 'hair care', 'haircare', 'self care', 'self-care', 'spa', 'face mask', 'grwm', 'get ready with me', 'pamper', 'glow'],
    ar: ['مكياج', 'ميكب', 'عنايه', 'بشره', 'سكن كير', 'اظافر', 'شعر'] },
  fashion: { label: 'fashion', prototype: 'Fashionable and stylish: outfits, clothes, shoes, sneakers, handbags, jewellery, watches and following trends.',
    seeds: ['fashion', 'style', 'stylish', 'outfit', 'outfits', 'ootd', 'clothes', 'clothing', 'dress', 'abaya', 'shoes', 'sneakers', 'heels', 'bag', 'handbag', 'jewellery', 'jewelry', 'necklace', 'bracelet', 'ring', 'watch', 'watches', 'designer', 'streetwear', 'thobe', 'shemagh', 'scarf', 'wallet', 'sunglasses', 'haul'],
    ar: ['موضه', 'ازياء', 'لبس', 'ملابس', 'عبايه', 'شنطه', 'اكسسوارات', 'ساعه', 'مجوهرات'] },
  plants: { label: 'plants', prototype: 'A plant lover who cares for houseplants, succulents and a garden, grows herbs and enjoys gardening.',
    seeds: ['plant', 'plants', 'houseplant', 'houseplants', 'plant mom', 'plant parent', 'garden', 'gardening', 'succulent', 'succulents', 'cactus', 'monstera', 'pothos', 'herbs', 'flowers', 'greenery', 'repotting', 'botanical', 'seeds'],
    ar: ['نباتات', 'زرع', 'زراعه', 'حديقه', 'ورد', 'صبار'] },
  music: { label: 'music', prototype: 'Loves music: listening to songs and playlists, concerts, playing instruments like guitar, piano, oud or drums, and singing.',
    seeds: ['music', 'song', 'songs', 'playlist', 'spotify', 'concert', 'concerts', 'festival', 'singer', 'singing', 'sing', 'band', 'guitar', 'piano', 'keyboard', 'oud', 'drums', 'violin', 'ukulele', 'instrument', 'vinyl', 'record player', 'headphones', 'producer', 'dj', 'rap', 'kpop', 'k-pop', 'album', 'lyrics'],
    ar: ['موسيقى', 'اغاني', 'اغنيه', 'عود', 'جيتار', 'بيانو', 'حفله'] },
  travel: { label: 'travel', prototype: 'Loves travelling: exploring new countries and cities, trips, flights, hotels, packing tips and travel vlogs.',
    seeds: ['travel', 'travelling', 'traveling', 'traveler', 'traveller', 'trip', 'trips', 'vacation', 'holiday', 'flight', 'flights', 'airport', 'passport', 'hotel', 'explore', 'exploring', 'wanderlust', 'backpacking', 'road trip', 'packing', 'suitcase', 'luggage', 'abroad', 'tourist', 'sightseeing', 'alula', 'paris', 'japan', 'london'],
    ar: ['سفر', 'سفره', 'رحله', 'رحلات', 'سياحه', 'طيران', 'فندق'] },
  jewelry: { label: 'jewelry', prototype: 'Loves jewelry and accessories: necklaces, pendants, bracelets, earrings, rings, charms and elegant gold or silver pieces.',
    seeds: ['jewelry', 'jewellery', 'necklace', 'necklaces', 'pendant', 'bracelet', 'bracelets', 'earrings', 'earring', 'ring', 'rings', 'charm', 'charms', 'gold', 'silver', 'diamond', 'diamonds', 'pandora', 'swarovski', 'cartier', 'accessories', 'anklet'],
    ar: ['مجوهرات', 'ذهب', 'فضه', 'عقد', 'سلسال', 'اسواره', 'خاتم', 'حلق'] },
  home_decor: { label: 'home decor', prototype: 'Enjoys decorating a cosy home: interior design, room makeovers, candles, cushions, minimal aesthetic and home organisation.',
    seeds: ['home decor', 'decor', 'interior', 'interior design', 'room', 'room makeover', 'makeover', 'cosy', 'cozy', 'aesthetic', 'minimal', 'minimalist', 'cushion', 'cushions', 'rug', 'vase', 'shelf', 'organisation', 'organization', 'organised', 'organized', 'apartment', 'new home', 'housewarming', 'candle', 'lamp', 'wall art'],
    ar: ['ديكور', 'تنسيق', 'بيت', 'غرفه', 'منزل', 'اثاث'] }
};

/** Free-text cues for gift styles (Q5). */
const STYLE_CUES = {
  luxurious: ['luxury', 'luxurious', 'designer', 'premium', 'high end', 'expensive taste', 'fancy', 'classy', 'elegant'],
  practical: ['practical', 'useful', 'everyday', 'functional', 'organised', 'organized', 'productivity', 'efficient'],
  sentimental: ['memories', 'memory', 'sentimental', 'nostalgic', 'nostalgia', 'family', 'keepsake', 'meaningful'],
  fun: ['fun', 'funny', 'party', 'games night', 'laugh', 'silly', 'prank', 'hangout'],
  creative: ['creative', 'diy', 'handmade', 'artsy', 'create', 'design', 'craft']
};

/** Dislike lemma -> questionnaire "avoid" tag (so free-text dislikes become hard exclusions). */
const AVOID_MAP = {
  scent: ['perfume', 'fragrance', 'scent', 'smell', 'cologne', 'oud', 'candle', 'incense', 'bakhoor', 'musk'],
  food: ['food', 'sweet', 'sugar', 'chocolate', 'candy', 'snack', 'date', 'dessert', 'peanut', 'nut', 'gluten'],
  caffeine: ['coffee', 'caffeine', 'espresso', 'tea'],
  electronics: ['electronic', 'electronics', 'gadget', 'tech', 'screen', 'device', 'battery', 'electric', 'digital'],
  wearable: ['clothes', 'clothing', 'wearable', 'jewellery', 'jewelry', 'accessory', 'shoe', 'watch'],
  upkeep: ['plant', 'pet', 'maintenance', 'care'],
  scheduled: ['voucher', 'booking', 'class', 'appointment', 'experience'],
  personalised: ['personalised', 'personalized', 'engraved', 'custom', 'name'],
  decor: ['decor', 'decoration', 'clutter', 'ornament', 'knickknack']
};

/** Phrases that introduce something the recipient wants (wish extraction). */
const WISH_CUES = /\b(?:i\s+(?:really\s+)?(?:want|need|wish(?:\s+i\s+had)?)|i'?m\s+(?:saving\s+up\s+for|dying\s+for|obsessed\s+with\s+getting)|on\s+my\s+wish\s*list|wishlist|my\s+dream\s+(?:is|would\s+be)|i'?d\s+love(?:\s+to\s+get)?|need\s+a\s+new|want(?:s)?\s+a\s+new|(?:she|he|they)\s+(?:wants?|needs?|mentioned\s+wanting))\s*:?\s*/i;

function interestIds() { return Object.keys(INTERESTS); }

module.exports = { INTERESTS, STYLE_CUES, AVOID_MAP, WISH_CUES, interestIds };
