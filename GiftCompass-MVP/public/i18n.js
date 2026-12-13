'use strict';
/* GiftCompass English/Arabic interface strings. The key is the English text; `t()` returns the Arabic when the
   interface language is Arabic and a translation exists, otherwise the English. Product names, brands and
   customer data are never translated. Language choice is kept in localStorage (and on the account). */
const AR = {
  // navigation & header
  'Home': 'الرئيسية', 'AI Gift Finder': 'مكتشف الهدايا الذكي', 'Shop': 'المتجر', 'Categories': 'الفئات', 'Membership': 'العضوية', 'About Us': 'من نحن', 'About': 'من نحن',
  'Sign In': 'تسجيل الدخول', 'My Account': 'حسابي', 'Cart': 'السلة', 'Wishlist': 'المفضلة', 'Notifications': 'الإشعارات', 'Sign out': 'تسجيل الخروج', 'Get Started': 'ابدأ الآن',
  'Create Account': 'إنشاء حساب', 'Find a Gift': 'ابحث عن هدية', 'Find the Perfect Gift': 'اعثر على الهدية المثالية', 'Dashboard': 'لوحة التحكم', 'My orders': 'طلباتي', 'Orders': 'الطلبات',
  'Admin': 'الإدارة', 'Account settings': 'إعدادات الحساب', 'Addresses': 'العناوين', 'My people': 'أشخاصي', 'Past recommendations': 'التوصيات السابقة', 'Gift requests': 'طلبات الهدايا',
  'Menu': 'القائمة', 'Open menu': 'فتح القائمة', 'English': 'English', 'العربية': 'العربية', 'Mark all as read': 'تعليم الكل كمقروء', 'No notifications yet.': 'لا توجد إشعارات بعد.',
  // home
  'Personalised gifts, wrapped and delivered': 'هدايا مختارة بعناية، مغلفة وتصل إلى بابك',
  'Find the Perfect Gift. ': 'اعثر على الهدية المثالية. ', 'We Wrap It and Deliver It.': 'نغلّفها ونوصلها.',
  'Tell our AI Gift Finder about the person, or browse the store. Buy directly from GiftCompass: we pick from our own stock, gift-wrap with care and deliver across Saudi Arabia.':
    'أخبر مكتشف الهدايا الذكي عن الشخص، أو تصفح المتجر. اشترِ مباشرة من جفت كومباس: نجهز طلبك من مخزوننا، ونغلفه بعناية، ونوصله في جميع أنحاء المملكة.',
  'Browse the Shop': 'تصفح المتجر', '✓ Sold and shipped by GiftCompass': '✓ نبيع ونشحن بأنفسنا', '✓ Prices in SAR incl. VAT': '✓ الأسعار بالريال شاملة الضريبة', '✓ Gift wrapping available': '✓ تغليف الهدايا متاح',
  'Meet the AI Gift Finder': 'تعرّف على مكتشف الهدايا الذكي', 'Describe them in your own words': 'صِف الشخص بكلماتك',
  'Our language engine understands likes and dislikes — “she loves skincare but doesn’t like perfume” — then ranks gifts from our own inventory and tells you why each one fits.':
    'محرك اللغة لدينا يفهم ما يحبه الشخص وما لا يحبه — «تحب العناية بالبشرة لكنها لا تحب العطور» — ثم يرتب الهدايا من مخزوننا ويوضح سبب ملاءمة كل منها.',
  'Start the questionnaire': 'ابدأ الاستبيان', 'Ask them via TikTok (with consent)': 'اطلب إذنهم عبر تيك توك',
  'Featured gifts': 'هدايا مميزة', 'Popular gift categories': 'فئات الهدايا الشائعة', 'Best sellers': 'الأكثر مبيعاً', 'View all': 'عرض الكل', 'Shop by category': 'تسوق حسب الفئة',
  'How GiftCompass works': 'كيف تعمل جفت كومباس', 'Discover': 'اكتشف', 'Buy from us': 'اشترِ منا', 'We wrap & deliver': 'نغلف ونوصل',
  'Use the AI Gift Finder or browse by category. Every gift is a real product we stock.': 'استخدم مكتشف الهدايا الذكي أو تصفح حسب الفئة. كل هدية منتج حقيقي في مخزوننا.',
  'Pay GiftCompass securely with mada, Visa, Mastercard or Apple Pay. No third-party sellers.': 'ادفع لجفت كومباس بأمان عبر مدى أو فيزا أو ماستركارد أو Apple Pay. لا يوجد بائعون خارجيون.',
  'We prepare your order in our warehouse, gift-wrap it if you like, add your message and ship it.': 'نجهز طلبك في مستودعنا، ونغلفه إن رغبت، ونضيف رسالتك ثم نشحنه.',
  'Gift wrapping & delivery': 'تغليف الهدايا والتوصيل', 'Wrapping options': 'خيارات التغليف', 'Delivery': 'التوصيل', 'Free delivery over': 'توصيل مجاني للطلبات فوق',
  'Membership benefits': 'مزايا العضوية', 'Join free': 'انضم مجاناً', 'Every customer is a member. Spend more, unlock more.': 'كل عميل عضو. كلما تسوقت أكثر حصلت على مزايا أكثر.',
  'No best sellers yet — the first orders will appear here.': 'لا يوجد أكثر مبيعاً بعد — ستظهر هنا أول الطلبات.',
  // product
  'Add to cart': 'أضف إلى السلة', 'Out of stock': 'غير متوفر', 'In stock': 'متوفر', 'Low stock': 'كمية محدودة', 'Sale': 'تخفيض', 'Save to wishlist': 'أضف إلى المفضلة', 'Saved': 'محفوظ',
  'Brand': 'العلامة التجارية', 'Category': 'الفئة', 'Availability': 'التوفر', 'Sold by': 'البائع', 'Sold and delivered by GiftCompass': 'تبيعه وتوصله جفت كومباس',
  'Specifications': 'المواصفات', 'You may also like': 'قد يعجبك أيضاً', 'Gift not found': 'الهدية غير موجودة', 'Price includes VAT': 'السعر شامل ضريبة القيمة المضافة',
  'Gift wrapping available at checkout': 'تغليف الهدايا متاح عند الدفع', 'Delivered across Saudi Arabia': 'توصيل لجميع مناطق المملكة', 'Quantity': 'الكمية',
  // shop
  'All gifts': 'كل الهدايا', 'Search gifts and brands': 'ابحث عن هدايا وعلامات تجارية', 'Featured': 'مميز', 'Most popular': 'الأكثر شعبية', 'Best match': 'الأكثر تطابقاً',
  'Price: low to high': 'السعر: من الأقل للأعلى', 'Price: high to low': 'السعر: من الأعلى للأقل', 'Filters': 'التصفية', 'Clear filters': 'مسح التصفية', 'Price (SAR)': 'السعر (ريال)',
  'In stock only': 'المتوفر فقط', 'On sale': 'عليه تخفيض', 'Min': 'من', 'Max': 'إلى', 'No gifts match these filters.': 'لا توجد هدايا تطابق هذه التصفية.', 'Department': 'القسم',
  // cart & checkout
  'Your cart is empty.': 'سلتك فارغة.', 'Remove': 'إزالة', 'Summary': 'الملخص', 'Subtotal': 'المجموع الفرعي', 'Discount': 'الخصم', 'Gift wrapping': 'تغليف الهدايا',
  'Shipping': 'الشحن', 'VAT included': 'ضريبة القيمة المضافة (مشمولة)', 'Total': 'الإجمالي', 'Checkout': 'إتمام الشراء', 'Proceed to checkout': 'المتابعة للدفع', 'Clear cart': 'تفريغ السلة',
  'Sale savings': 'توفير التخفيضات', 'Calculated at checkout': 'يُحسب عند الدفع', 'Free': 'مجاني', 'Continue shopping': 'متابعة التسوق',
  'Contact details': 'بيانات التواصل', 'Full name': 'الاسم الكامل', 'Email': 'البريد الإلكتروني', 'Mobile number': 'رقم الجوال', 'Delivery address': 'عنوان التوصيل',
  'City': 'المدينة', 'District': 'الحي', 'Street and building': 'الشارع والمبنى', 'Building no.': 'رقم المبنى', 'Postal code': 'الرمز البريدي', 'National Address short code': 'العنوان الوطني المختصر',
  'Delivery instructions (optional)': 'تعليمات التوصيل (اختياري)', 'Save this address': 'احفظ هذا العنوان', 'Use a new address': 'استخدم عنواناً جديداً',
  'Gift options': 'خيارات الهدية', 'Gift-wrap this order': 'تغليف هذا الطلب كهدية', 'No gift wrap (standard packaging)': 'بدون تغليف (تغليف عادي)', 'Gift message': 'رسالة الهدية', "Recipient's name": 'اسم المستلم',
  'From (optional)': 'من (اختياري)', 'Message preview': 'معاينة الرسالة', 'Hide prices on the packing slip': 'إخفاء الأسعار في قسيمة التعبئة', 'Promo code': 'رمز الخصم', 'Apply': 'تطبيق',
  'Pay securely': 'ادفع بأمان', 'Place order and pay': 'تأكيد الطلب والدفع', 'I agree to the Terms of Sale and Privacy Policy.': 'أوافق على شروط البيع وسياسة الخصوصية.',
  'Online payment is not available yet. You can still browse and build your cart.': 'الدفع الإلكتروني غير متاح بعد. يمكنك التصفح وتجهيز سلتك.',
  'TEST MODE — payments go to a sandbox. No money moves.': 'وضع الاختبار — المدفوعات تجريبية ولا تُخصم أي أموال.',
  'Checking your payment…': 'جارٍ التحقق من الدفع…', 'Payment confirmed': 'تم تأكيد الدفع', 'Payment not completed': 'لم يكتمل الدفع', 'Payment pending': 'الدفع قيد المعالجة',
  'View order': 'عرض الطلب', 'Back to cart': 'العودة إلى السلة', 'Try again': 'حاول مرة أخرى',
  // orders
  'Order': 'الطلب', 'Placed': 'تاريخ الطلب', 'Status': 'الحالة', 'Track order': 'تتبع الطلب', 'Invoice': 'الفاتورة', 'Tracking number': 'رقم التتبع', 'No orders yet.': 'لا توجد طلبات بعد.',
  'Pending payment': 'بانتظار الدفع', 'Paid': 'مدفوع', 'Processing': 'قيد المعالجة', 'Preparing gift': 'تجهيز الهدية', 'Ready for shipment': 'جاهز للشحن', 'Shipped': 'تم الشحن',
  'Out for delivery': 'خرج للتوصيل', 'Delivered': 'تم التوصيل', 'Cancelled': 'ملغي', 'Refunded': 'مسترد', 'Order timeline': 'مراحل الطلب', 'Items': 'المنتجات', 'Cancel order': 'إلغاء الطلب',
  // membership
  'Your membership': 'عضويتك', 'Membership ID': 'رقم العضوية', 'Member since': 'عضو منذ', 'Qualifying spend': 'المشتريات المؤهلة', 'Your benefits': 'مزاياك', 'Next tier': 'المستوى التالي',
  'to reach': 'للوصول إلى', 'You are at the top tier. Thank you!': 'أنت في أعلى مستوى. شكراً لك!', 'Member': 'عضو', 'Silver': 'فضي', 'Gold': 'ذهبي', 'Platinum': 'بلاتيني',
  'Spend': 'أنفق', 'discount': 'خصم', 'Free shipping': 'شحن مجاني', 'Tiers': 'المستويات',
  // account
  'Profile': 'الملف الشخصي', 'Name': 'الاسم', 'Save': 'حفظ', 'Password': 'كلمة المرور', 'Change password': 'تغيير كلمة المرور', 'Current password': 'كلمة المرور الحالية', 'New password': 'كلمة المرور الجديدة',
  'Your data': 'بياناتك', 'Delete my account': 'حذف حسابي', 'Language': 'اللغة', 'Email verified': 'البريد الإلكتروني موثّق', 'Verify email': 'توثيق البريد', 'Add address': 'إضافة عنوان', 'Default': 'افتراضي',
  'Set as default': 'تعيين كافتراضي', 'Delete': 'حذف', 'Edit': 'تعديل', 'Cancel': 'إلغاء', 'Close': 'إغلاق', 'Back': 'رجوع', 'Continue': 'متابعة', 'Loading…': 'جارٍ التحميل…',
  'Welcome back': 'مرحباً بعودتك', 'Create your account': 'أنشئ حسابك', 'Forgot password?': 'نسيت كلمة المرور؟', 'Keep me signed in': 'تذكرني', 'Your name': 'اسمك',
  'New to GiftCompass?': 'جديد في جفت كومباس؟', 'Already have an account?': 'لديك حساب بالفعل؟', 'Create a free account': 'أنشئ حساباً مجانياً',
  // gift finder & consent
  'How would you like to find the perfect gift?': 'كيف تود العثور على الهدية المثالية؟', 'Personalized questionnaire': 'استبيان مخصص', 'TikTok interests, with their permission': 'اهتمامات تيك توك، بإذنهم',
  'Start Questionnaire': 'ابدأ الاستبيان', 'Request permission': 'اطلب الإذن', 'Grant Permission': 'منح الإذن', 'Decline': 'رفض', 'Review Request and Give Consent': 'مراجعة الطلب ومنح الموافقة',
  'Someone has a surprise planned for you!': 'هناك من يخطط لمفاجأة لك!', 'Someone is trying to find the perfect gift for you!': 'هناك من يبحث عن الهدية المثالية لك!',
  'Withdraw permission': 'سحب الإذن', 'Delete this request': 'حذف هذا الطلب', 'Connect TikTok': 'ربط تيك توك', 'Share your interests': 'شارك اهتماماتك',
  'Confirm and share': 'تأكيد ومشاركة', 'Your gift requests': 'طلبات الهدايا الخاصة بك', 'Requests for you': 'طلبات موجهة لك', 'Recommendations ready': 'التوصيات جاهزة',
  'Declined': 'مرفوض', 'Expired': 'منتهي الصلاحية', 'Waiting for a response': 'بانتظار الرد',
  // footer
  'Customer care': 'خدمة العملاء', 'Policies': 'السياسات', 'Privacy': 'الخصوصية', 'Terms': 'الشروط', 'Delivery & wrapping': 'التوصيل والتغليف', 'Follow us': 'تابعنا',
  'GiftCompass is an online gift retailer in Saudi Arabia. We buy from established brands and suppliers, keep our own stock, and gift-wrap and deliver your order.':
    'جفت كومباس متجر هدايا إلكتروني في المملكة العربية السعودية. نشتري من العلامات التجارية والموردين المعروفين، ونحتفظ بمخزوننا، ونغلف طلبك ونوصله.',
  'Prices in SAR include VAT. Brand names identify the manufacturer; GiftCompass is the seller.': 'الأسعار بالريال السعودي وتشمل ضريبة القيمة المضافة. أسماء العلامات التجارية تشير إلى الشركة المصنّعة؛ والبائع هو جفت كومباس.',
  // questionnaire labels (constants in app.js)
  'Partner or spouse': 'شريك الحياة', 'Parent': 'أحد الوالدين', 'Son or daughter': 'ابن أو ابنة', 'Brother or sister': 'أخ أو أخت', 'Friend': 'صديق', 'Colleague': 'زميل عمل', 'Relative': 'قريب',
  'Under 13': 'أقل من 13', 'Female': 'أنثى', 'Male': 'ذكر', 'Prefer not to say': 'أفضل عدم الذكر', 'Birthday': 'عيد ميلاد', 'Graduation': 'تخرج', 'Anniversary': 'ذكرى سنوية', 'Eid': 'العيد', 'Ramadan': 'رمضان',
  'Wedding': 'زواج', "Valentine's Day": 'يوم الحب', "Mother's Day": 'يوم الأم', "Father's Day": 'يوم الأب', 'Thank you': 'شكر وتقدير', 'Just because': 'بدون مناسبة', 'Other': 'أخرى',
  'Technology': 'التقنية', 'Gaming': 'الألعاب', 'Beauty & skincare': 'الجمال والعناية بالبشرة', 'Fashion': 'الأزياء', 'Sports': 'الرياضة', 'Fitness': 'اللياقة', 'Books': 'الكتب', 'Photography': 'التصوير',
  'Travel': 'السفر', 'Home decor': 'ديكور المنزل', 'Fragrances': 'العطور', 'Food': 'الطعام', 'Coffee': 'القهوة', 'Art': 'الفن', 'Jewelry': 'المجوهرات', 'Music': 'الموسيقى', 'Outdoors': 'الأنشطة الخارجية',
  'Food & sweets': 'الأطعمة والحلويات', 'Electronics': 'الإلكترونيات', 'Clothing & jewelry': 'الملابس والمجوهرات', 'Decor items': 'قطع الديكور',
  'Who are you buying for?': 'لمن تشتري الهدية؟', "What's the occasion?": 'ما هي المناسبة؟', 'What is your budget?': 'ما هي ميزانيتك؟', 'What are they into?': 'ما هي اهتماماتهم؟',
  'Tell us more about what this person likes.': 'أخبرنا المزيد عما يحبه هذا الشخص.', 'Gift preferences': 'تفضيلات الهدية', 'Review and find gifts': 'راجع وابحث عن الهدايا',
  'Find Gifts': 'اعثر على الهدايا', 'Start over': 'البدء من جديد', 'Your relationship': 'صلة القرابة', 'Age range': 'الفئة العمرية', 'Their name or nickname': 'اسمه أو لقبه',
  'Anything they dislike?': 'هل هناك ما لا يحبونه؟', 'Please avoid': 'يرجى تجنب', 'Products they already own': 'منتجات يمتلكونها بالفعل', 'Top matches': 'أفضل التطابقات',
  'More ideas you might like': 'أفكار أخرى قد تعجبك', 'Edit answers': 'تعديل الإجابات', 'New search': 'بحث جديد', 'Your recommendations': 'توصياتك', 'Top pick': 'الاختيار الأفضل',
  'Practical': 'عملي', 'Sentimental': 'عاطفي', 'Either': 'أي منهما', 'Luxury': 'فاخر', 'Affordable': 'بسعر مناسب', 'No preference': 'لا تفضيل'
};
let LANG = (() => { try { const stored = localStorage.getItem('gc_lang'); return stored || ((navigator.language || '').startsWith('ar') ? 'ar' : 'en'); } catch { return 'en'; } })();
if (LANG !== 'ar' && LANG !== 'en') LANG = 'en';
function t(s) { if (LANG !== 'ar' || typeof s !== 'string') return s; return AR[s] || AR[s.trim()] || s; }
/** Template with {placeholders}: tf('Only {n} left', { n: 3 }). Arabic templates live in AR_T. */
const AR_T = {
  'Only {n} left': 'متبقٍ {n} فقط', '{n} items': '{n} منتجات', '{n} gifts': '{n} هدية', 'Order {n}': 'الطلب {n}', 'Spend SAR {n} more to reach {tier}': 'أنفق {n} ريال إضافية للوصول إلى {tier}',
  'Welcome, {n}': 'أهلاً، {n}', 'Added to cart · {n} items': 'أُضيف إلى السلة · {n} منتجات', 'Gifts for {n}': 'هدايا لـ {n}'
};
function tf(s, vars = {}) { const base = LANG === 'ar' && AR_T[s] ? AR_T[s] : s; return base.replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? m : String(vars[k]))); }
function setLang(l) {
  LANG = l === 'ar' ? 'ar' : 'en';
  try { localStorage.setItem('gc_lang', LANG); } catch { /* ignore */ }
  applyLang();
}
function applyLang() { document.documentElement.lang = LANG; document.documentElement.dir = LANG === 'ar' ? 'rtl' : 'ltr'; document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); }); }
const isAr = () => LANG === 'ar';
applyLang();

/* Store, checkout, account and consent pages. (The admin and research screens are internal and stay in English.) */
Object.assign(AR, {
  '✓ Gift wrapping & personal message': '✓ تغليف هدايا ورسالة شخصية', 'Gift wrapping & personal message': 'تغليف هدايا ورسالة شخصية', 'Delivery, wrapping and returns': 'التوصيل والتغليف والإرجاع', 'From your first order': 'من أول طلب',
  'All brands': 'كل العلامات', 'Sale ends': 'ينتهي التخفيض', 'Answer a few questions': 'أجب عن بضعة أسئلة',
  'Age, relationship, occasion, interests, personality, budget and anything to avoid. Write in your own words in English or Arabic — our language model understands negation, like “no perfume”.': 'العمر والعلاقة والمناسبة والاهتمامات والشخصية والميزانية وما يجب تجنبه. اكتب بكلماتك بالعربية أو الإنجليزية — نموذج اللغة لدينا يفهم النفي مثل «بدون عطور».',
  'Ask them via TikTok — with their consent': 'اسألهم عبر تيك توك — بموافقتهم',
  'We send the person a request (anonymously if you like). Only if they agree do they share their interests, and they review them before anything reaches you. You see gift ideas — never their TikTok data.': 'نرسل للشخص طلباً (دون ذكر اسمك إن رغبت). لا يشارك اهتماماته إلا إذا وافق، ويراجعها قبل أن يصلك أي شيء. ترى أفكار هدايا فقط — وليس بيانات تيك توك الخاصة به.',
  'Send a consent request': 'أرسل طلب موافقة', 'How membership works': 'كيف تعمل العضوية',
  'Your membership ID is created when you open an account. Your digital card is in My Account.': 'يُنشأ رقم عضويتك عند فتح حساب، وبطاقتك الرقمية موجودة في «حسابي».',
  'Tiers are based on completed purchases: paid orders that were delivered, minus any refunds.': 'تعتمد المستويات على المشتريات المكتملة: الطلبات المدفوعة التي تم توصيلها، بعد خصم أي مبالغ مستردة.',
  'Member discounts are applied automatically at checkout. Only the better of a member discount or a promo code applies — they do not stack.': 'يُطبَّق خصم العضوية تلقائياً عند الدفع. يُطبَّق الأفضل فقط بين خصم العضوية ورمز الخصم — ولا يُجمعان.',
  'Cancelled and refunded orders do not count.': 'الطلبات الملغاة والمستردة لا تُحتسب.', 'How It Works': 'كيف نعمل',
  'Who sells the products?': 'من يبيع المنتجات؟', 'GiftCompass. We buy from brands and authorised suppliers, keep the stock in our warehouse, and sell and ship it ourselves. Brand names identify the manufacturer.': 'جفت كومباس. نشتري من العلامات التجارية والموردين المعتمدين، ونحتفظ بالمخزون في مستودعنا، ونبيعه ونشحنه بأنفسنا. أسماء العلامات تشير إلى الشركة المصنّعة.',
  'How does the AI Gift Finder work?': 'كيف يعمل مكتشف الهدايا الذكي؟', 'A natural-language pipeline reads your answers (including what to avoid), matches them against our catalogue using keyword and sentence-meaning models, and explains each match.': 'يقرأ نظام لمعالجة اللغة إجاباتك (بما في ذلك ما يجب تجنبه)، ويطابقها مع منتجاتنا باستخدام نماذج الكلمات ومعاني الجمل، ويشرح سبب كل اختيار.',
  'What happens with TikTok?': 'ماذا يحدث مع تيك توك؟', 'Nothing, unless the recipient agrees. They can decline without an account, review what we found and withdraw at any time. You never see their TikTok data.': 'لا شيء ما لم يوافق المُهدى إليه. يمكنه الرفض دون حساب، ومراجعة ما وجدناه، والانسحاب في أي وقت. لن ترى بيانات تيك توك الخاصة به أبداً.',
  'Can I pay on delivery?': 'هل يمكن الدفع عند الاستلام؟', 'Not at the moment. Orders are paid online before we ship them.': 'ليس حالياً. تُدفع الطلبات إلكترونياً قبل شحنها.',
  'Gifts chosen with care, sold and delivered by us': 'هدايا مختارة بعناية، نبيعها ونوصلها بأنفسنا',
  'GiftCompass is an online gift shop for Saudi Arabia. We combine a thoughtful catalogue with an AI Gift Finder that listens to how you describe someone.': 'جفت كومباس متجر هدايا إلكتروني في المملكة العربية السعودية، يجمع بين تشكيلة مختارة ومكتشف هدايا ذكي يفهم وصفك للشخص.',
  'We buy our products from brands and their authorised suppliers, keep them in our own stock, and pack every order ourselves — with gift wrapping and a handwritten-style message card if you want one.': 'نشتري منتجاتنا من العلامات التجارية وموردّيها المعتمدين، ونحتفظ بها في مخزوننا، ونجهز كل طلب بأنفسنا — مع تغليف وبطاقة رسالة إن رغبت.',
  'We take privacy seriously: the TikTok gift feature only works with the recipient’s explicit permission, and buyers only ever see gift ideas.': 'نأخذ الخصوصية بجدية: ميزة تيك توك تعمل فقط بإذن صريح من المُهدى إليه، والمشتري يرى أفكار الهدايا فقط.',
  'Estimated time': 'المدة المتوقعة', 'Area': 'المنطقة', 'Fee': 'الرسوم', 'Returns and refunds': 'الإرجاع والاسترداد', 'Contact': 'تواصل معنا',
  'Unopened items can be returned within 7 days of delivery in line with Saudi e-commerce rules; personalised and opened beauty or fragrance items cannot be returned for hygiene reasons unless faulty. Contact us with your order number and we will arrange it. Refunds go back to the original payment method.': 'يمكن إرجاع المنتجات غير المفتوحة خلال 7 أيام من التوصيل وفق أنظمة التجارة الإلكترونية في المملكة؛ ولا يمكن إرجاع المنتجات المخصصة أو منتجات التجميل والعطور المفتوحة لأسباب صحية ما لم تكن معيبة. تواصل معنا برقم الطلب وسنرتب ذلك. يُعاد المبلغ إلى وسيلة الدفع الأصلية.',
  'Confirm your email': 'تأكيد البريد الإلكتروني', 'Checking…': 'جارٍ التحقق…', 'Email confirmed': 'تم تأكيد البريد الإلكتروني', 'Thank you. Gift requests sent to this email address will now reach your account.': 'شكراً لك. طلبات الهدايا المرسلة إلى هذا البريد ستصل الآن إلى حسابك.', 'Link not valid': 'الرابط غير صالح',
  'Fix the items marked above to continue.': 'عدّل المنتجات المشار إليها أعلاه للمتابعة.', 'Choose a city': 'اختر المدينة', 'Other city': 'مدينة أخرى', 'Recipient name': 'اسم المستلم', 'National Address short code (optional)': 'الرمز المختصر للعنوان الوطني (اختياري)',
  'Please wait…': 'يرجى الانتظار…', 'Recipient name on the card': 'اسم المُهدى إليه على البطاقة', 'Gift message': 'رسالة الهدية', 'Write a short message for the card': 'اكتب رسالة قصيرة للبطاقة', 'Only the better of a member discount or a promo code applies.': 'يُطبَّق الأفضل فقط بين خصم العضوية ورمز الخصم.',
  'I agree to the': 'أوافق على', 'and': 'و', 'Terms of Use and Sale': 'شروط الاستخدام والبيع', 'Privacy Policy': 'سياسة الخصوصية', 'You will be taken to our payment provider’s secure page. GiftCompass never sees or stores your card number.': 'ستنتقل إلى صفحة الدفع الآمنة لمزوّد الدفع. جفت كومباس لا ترى رقم بطاقتك ولا تخزنه.',
  'No money was taken. Your items were released.': 'لم يُخصم أي مبلغ، وأُعيدت المنتجات إلى المخزون.', 'We have not received confirmation from the payment provider yet. Your order page will update automatically once it arrives.': 'لم يصلنا تأكيد من مزوّد الدفع بعد. ستُحدَّث صفحة طلبك تلقائياً عند وصوله.',
  'Sandbox payment': 'دفع تجريبي', 'Approve test payment': 'اعتماد الدفع التجريبي', 'Decline test payment': 'رفض الدفع التجريبي', 'Sandbox payment page': 'صفحة الدفع التجريبي',
  'This page stands in for the payment provider while GiftCompass is in test mode. No card details are asked for and no money moves.': 'تحل هذه الصفحة محل مزوّد الدفع أثناء وضع الاختبار. لا تُطلب بيانات بطاقة ولا تُنقل أي أموال.',
  'Cancel this unpaid order and release the items?': 'إلغاء هذا الطلب غير المدفوع وإعادة المنتجات؟', 'Check payment status': 'التحقق من حالة الدفع', 'Cancel order': 'إلغاء الطلب', 'TEST ORDER — paid in the sandbox; no money moved.': 'طلب تجريبي — دُفع في بيئة الاختبار ولم تُنقل أي أموال.', 'Member discount': 'خصم العضوية',
  'Qualifying spend counts delivered, paid orders minus refunds.': 'تُحتسب المشتريات المؤهلة من الطلبات المدفوعة التي تم توصيلها بعد خصم المبالغ المستردة.', 'Make your first purchase to unlock your first tier.': 'أتمم أول عملية شراء لتفتح أول مستوى.',
  'Delete this address?': 'حذف هذا العنوان؟', 'No saved addresses yet.': 'لا توجد عناوين محفوظة بعد.', 'Add address': 'إضافة عنوان', 'Edit': 'تعديل', 'Delete': 'حذف', 'Default': 'افتراضي', 'Default address': 'العنوان الافتراضي', 'Label': 'التسمية', 'Save': 'حفظ', 'Cancel': 'إلغاء',
  'Send confirmation email': 'إرسال رسالة التأكيد', 'Email confirmation becomes available once email sending is set up.': 'سيتوفر تأكيد البريد بعد تفعيل إرسال البريد الإلكتروني.', 'Check your inbox for the confirmation link.': 'تحقق من بريدك للعثور على رابط التأكيد.',
  'Password changed. Other devices have been signed out.': 'تم تغيير كلمة المرور وتسجيل الخروج من الأجهزة الأخرى.', 'Delete my recommendations, wishlist and cart': 'حذف توصياتي ومفضلتي وسلتي',
  'This removes saved people, recommendations, analyses, wishlist and cart items. Orders are kept for tax records.': 'يحذف هذا الأشخاص المحفوظين والتوصيات والتحليلات والمفضلة والسلة. تُحفظ الطلبات لأغراض السجلات الضريبية.',
  'This permanently deletes your account, addresses, membership and consent records. Invoices for paid orders are kept anonymised as required by Saudi tax law.': 'يحذف هذا حسابك وعناوينك وعضويتك وسجلات الموافقة نهائياً. تُحفظ فواتير الطلبات المدفوعة دون بيانات تعريفية كما يقتضي النظام الضريبي السعودي.',
  'Delete my account': 'حذف حسابي', 'Your account has been deleted.': 'تم حذف حسابك.', 'Signed in as': 'مسجل الدخول باسم', 'TikTok permissions': 'أذونات تيك توك', 'Shortcuts': 'اختصارات', 'Profile': 'الملف الشخصي', 'Name': 'الاسم', 'Language': 'اللغة', 'Password': 'كلمة المرور', 'Current password': 'كلمة المرور الحالية', 'New password': 'كلمة المرور الجديدة', 'Change password': 'تغيير كلمة المرور', 'Your data': 'بياناتك',
  'Send me offers and gift ideas by email (you can unsubscribe at any time)': 'أرسلوا لي العروض وأفكار الهدايا بالبريد (يمكنني إلغاء الاشتراك في أي وقت)', 'Saudi mobile, e.g. 0551234567': 'جوال سعودي، مثل 0551234567',
  'GiftCompass never stores TikTok content or passwords. You can withdraw any TikTok permission in “Requests for you”, and delete your data here.': 'لا تخزّن جفت كومباس محتوى تيك توك أو كلمات المرور. يمكنك سحب أي إذن من «طلبات موجهة لك» وحذف بياناتك من هنا.',
  'TikTok gift request': 'طلب هدية عبر تيك توك', 'Your requests': 'طلباتك', 'GiftCompass member ID': 'رقم عضوية جفت كومباس', 'Email address': 'البريد الإلكتروني', 'Send by': 'الإرسال عبر',
  'They get an in-app notification in their GiftCompass account.': 'سيصلهم إشعار داخل حسابهم في جفت كومباس.', 'Available.': 'متاح.', 'Invitations by this channel are not available yet. Use a member ID, or the questionnaire.': 'الدعوات عبر هذه القناة غير متاحة بعد. استخدم رقم العضوية أو الاستبيان.',
  'Send consent request': 'إرسال طلب الموافقة', 'Request sent. We will notify you when they respond.': 'تم إرسال الطلب. سنُعلمك عند الرد.', 'New request': 'طلب جديد', 'How do we reach them?': 'كيف نصل إليهم؟', 'Their contact': 'وسيلة التواصل معهم', 'Nickname for your list': 'اسم مختصر لقائمتك', 'e.g. Sara (only you see this)': 'مثلاً: سارة (لا يراه غيرك)',
  'Occasion': 'المناسبة', 'Relationship': 'العلاقة', 'Budget': 'الميزانية', 'Keep me anonymous (recommended)': 'أبقِ هويتي مخفية (موصى به)',
  'I know this person and they would expect to hear from me through this contact. I will not use this to contact someone who has asked not to be contacted.': 'أعرف هذا الشخص ويتوقع أن أتواصل معه عبر هذه الوسيلة، ولن أستخدمها للتواصل مع من طلب عدم التواصل معه.',
  'TikTok sign-in is not connected yet, so recipients share interests, video links or their TikTok data file instead.': 'تسجيل الدخول عبر تيك توك غير مفعّل بعد، لذا يشارك المُهدى إليه اهتماماته أو روابط فيديوهاته أو ملف بياناته بدلاً من ذلك.',
  'Cancel this request?': 'إلغاء هذا الطلب؟', 'Someone special': 'شخص مميز', 'Anonymous': 'مجهول الهوية', 'Name shared': 'تمت مشاركة الاسم', 'expires': 'ينتهي', 'No requests yet.': 'لا توجد طلبات بعد.', 'GiftCompass account': 'حساب جفت كومباس', 'email': 'البريد الإلكتروني', 'sms': 'رسالة نصية', 'whatsapp': 'واتساب',
  'What happens if you agree': 'ماذا يحدث إذا وافقت',
  'You choose what to share: pick interests yourself, paste captions or video links, upload your TikTok data file, or sign in with TikTok if available.': 'أنت تختار ما تشاركه: اختر اهتماماتك بنفسك، أو الصق تعليقات أو روابط فيديو، أو ارفع ملف بيانات تيك توك، أو سجّل الدخول عبر تيك توك إن كان متاحاً.',
  'With TikTok sign-in we read only your basic profile and your own public videos, once. TikTok does not give apps access to your reposts, likes or messages. We revoke the access straight after.': 'عند تسجيل الدخول عبر تيك توك نقرأ ملفك الأساسي وفيديوهاتك العامة فقط، مرة واحدة. تيك توك لا يتيح للتطبيقات الوصول إلى إعادات النشر أو الإعجابات أو الرسائل. نُلغي الوصول فوراً بعد ذلك.',
  'We turn what you share into interest categories (like “skincare” or “gaming”). You review and remove any before anything is used. The raw text is discarded.': 'نحوّل ما تشاركه إلى فئات اهتمام (مثل «العناية بالبشرة» أو «الألعاب»). تراجعها وتحذف ما تشاء قبل استخدامها، ويُحذف النص الأصلي.',
  'The person only receives gift suggestions from our store — never your TikTok data, captions or username.': 'يتلقى الشخص اقتراحات هدايا من متجرنا فقط — وليس بيانات تيك توك أو تعليقاتك أو اسم المستخدم.',
  'We never ask for or store your TikTok password. You can withdraw and delete everything at any time.': 'لا نطلب كلمة مرور تيك توك ولا نخزنها. يمكنك الانسحاب وحذف كل شيء في أي وقت.',
  'The sender chose to stay anonymous; we will not reveal who they are.': 'اختار المرسل إخفاء هويته، ولن نكشفها.', 'Declining has no consequences and the sender cannot override it.': 'الرفض ليس له أي تبعات ولا يستطيع المرسل تجاوزه.',
  'A gift request for you': 'طلب هدية لك', 'This link is no longer valid': 'هذا الرابط لم يعد صالحاً', 'You declined': 'لقد رفضت', 'Grant Permission': 'منح الإذن', 'Decline': 'رفض', 'Someone has a surprise planned for you!': 'هناك من يخطط لمفاجأتك!',
  'We will not send you gift-consent requests from anyone again.': 'لن نرسل لك طلبات موافقة على الهدايا من أي شخص مرة أخرى.', 'We will not send you another request from this person.': 'لن نرسل لك طلباً آخر من هذا الشخص.',
  'If I decline, never send me gift-consent requests from anyone': 'إذا رفضت، لا ترسلوا لي طلبات موافقة من أي شخص',
  'GiftCompass is a personalized gifting platform, and someone would like to find a gift that genuinely matches your interests.': 'جفت كومباس منصة هدايا مخصصة، وهناك شخص يرغب في إيجاد هدية تناسب اهتماماتك فعلاً.',
  'We would like to ask for your permission to use your TikTok interests to help select a gift you might love.': 'نود الحصول على إذنك لاستخدام اهتماماتك على تيك توك لاختيار هدية قد تحبها.',
  'Your participation is completely optional. Your TikTok account will never be accessed without your authorization.': 'مشاركتك اختيارية تماماً، ولن يتم الوصول إلى حسابك على تيك توك دون إذنك.',
  'The person requesting this gift has chosen to remain anonymous.': 'اختار الشخص الذي يطلب هذه الهدية إخفاء هويته.', 'This request expires on': 'ينتهي هذا الطلب في', 'No account needed.': 'لا حاجة لإنشاء حساب.',
  'Anonymous request': 'طلب مجهول المصدر', 'Your gift request': 'طلب الهدية الخاص بك', 'Keep this private link': 'احتفظ بهذا الرابط الخاص', 'use it to withdraw or delete your data later:': 'استخدمه لسحب الإذن أو حذف بياناتك لاحقاً:', 'Thank you!': 'شكراً لك!',
  'Gift ideas based on these interests were sent to the person — without your TikTok data:': 'أُرسلت أفكار هدايا مبنية على هذه الاهتمامات إلى الشخص — دون بيانات تيك توك الخاصة بك:', 'What you shared': 'ما شاركته', 'Withdraw permission': 'سحب الإذن',
  'Withdraw permission? Your interests and the recommendations based on them will be deleted.': 'سحب الإذن؟ ستُحذف اهتماماتك والتوصيات المبنية عليها.', 'Delete this request and all its data': 'حذف هذا الطلب وكل بياناته', 'Delete this request and everything about it?': 'حذف هذا الطلب وكل ما يتعلق به؟', 'Deleted': 'تم الحذف', 'This request and its data have been deleted.': 'تم حذف هذا الطلب وبياناته.',
  'That file is too large. Use the JSON export of “Posts and profile”.': 'الملف كبير جداً. استخدم تصدير JSON لقسم «المنشورات والملف الشخصي».', 'Analyse and let me review': 'حلّل ودعني أراجع', 'Share your interests': 'شارك اهتماماتك', 'Use any of these. Nothing is shared with the sender until you review it.': 'استخدم أياً مما يلي. لن يُشارك شيء مع المرسل قبل مراجعتك.',
  'Continue with TikTok': 'المتابعة عبر تيك توك', 'Official TikTok sign-in. We read your basic profile and your own public videos once (TikTok does not share reposts with apps), then revoke access.': 'تسجيل دخول رسمي عبر تيك توك. نقرأ ملفك الأساسي وفيديوهاتك العامة مرة واحدة (تيك توك لا يشارك إعادات النشر مع التطبيقات)، ثم نلغي الوصول.',
  'Pick interests': 'اختر الاهتمامات', 'Captions or a description (optional)': 'تعليقات أو وصف (اختياري)', 'Paste some of your captions or describe what you enjoy': 'الصق بعض تعليقاتك أو صف ما تستمتع به', 'Links to your TikTok videos (optional)': 'روابط فيديوهاتك على تيك توك (اختياري)', 'Your TikTok data file (optional)': 'ملف بيانات تيك توك (اختياري)',
  'TikTok app → Settings → Account → Download your data → JSON. Only text is read; the file is not stored.': 'تطبيق تيك توك ← الإعدادات ← الحساب ← تنزيل بياناتك ← JSON. نقرأ النص فقط ولا نخزن الملف.',
  'Confirm and send gift ideas': 'تأكيد وإرسال أفكار الهدايا', 'Review your interests': 'راجع اهتماماتك', 'These are the interest categories we found. Untick anything you do not want used. Only the ones you keep are used to pick gifts; the sender sees gift ideas, not this list.': 'هذه فئات الاهتمام التي وجدناها. ألغِ تحديد ما لا تريد استخدامه. تُستخدم الفئات التي تبقيها فقط لاختيار الهدايا، ويرى المرسل أفكار الهدايا لا هذه القائمة.',
  'Request not available': 'الطلب غير متاح', 'Manage your permission': 'إدارة إذنك', 'Interests used': 'الاهتمامات المستخدمة', 'Granted': 'تاريخ المنح', 'Withdrawn': 'تاريخ السحب', 'This link is not valid': 'هذا الرابط غير صالح', 'Requests for you': 'طلبات موجهة لك',
  'Gift requests other people sent to your account, and the permissions you gave.': 'طلبات الهدايا التي أرسلها آخرون إلى حسابك والأذونات التي منحتها.',
  'Page not found': 'الصفحة غير موجودة', "The page you're looking for doesn't exist.": 'الصفحة التي تبحث عنها غير موجودة.', 'Go home': 'العودة للرئيسية', 'You have been signed out.': 'تم تسجيل خروجك.', 'Please sign in to save gifts and use your cart.': 'سجّل الدخول لحفظ الهدايا واستخدام السلة.',
  'This page could not be loaded. Please check your connection and refresh the page.': 'تعذر تحميل الصفحة. تحقق من اتصالك وأعد التحميل.', 'Gifts that feel like them.': 'هدايا تشبههم.',
  'Shop authentic gifts, track your orders, earn membership benefits and save the people you shop for.': 'تسوّق هدايا أصلية، وتابع طلباتك، واحصل على مزايا العضوية، واحفظ الأشخاص الذين تشتري لهم.',
  'Sign in to continue discovering gifts.': 'سجّل الدخول لمواصلة اكتشاف الهدايا.', 'At least 8 characters, with a letter and a number.': '8 أحرف على الأقل، تتضمن حرفاً ورقماً.', 'I agree to the ': 'أوافق على ', 'Free, and it only takes a minute.': 'مجاناً، ويستغرق دقيقة واحدة.',
  'Reset Password': 'إعادة تعيين كلمة المرور', 'Send reset link': 'إرسال رابط إعادة التعيين', 'Enter your email and we will send you a link to choose a new one.': 'أدخل بريدك وسنرسل لك رابطاً لاختيار كلمة مرور جديدة.', '← Back to sign in': '→ العودة لتسجيل الدخول',
  'Choose a New Password': 'اختر كلمة مرور جديدة', 'Save new password': 'حفظ كلمة المرور الجديدة', 'Password updated. Please sign in.': 'تم تحديث كلمة المرور. يرجى تسجيل الدخول.',
  'Who are we finding a gift for today?': 'لمن نبحث عن هدية اليوم؟', 'Recent orders': 'أحدث الطلبات', 'Your people': 'أشخاصك', 'Save the people you shop for when you complete the questionnaire, and come back any time for new ideas.': 'احفظ الأشخاص الذين تشتري لهم عند إكمال الاستبيان، وعد في أي وقت لأفكار جديدة.',
  'Recent recommendations': 'أحدث التوصيات', 'See all': 'عرض الكل', 'Your recommendations will appear here.': 'ستظهر توصياتك هنا.', 'Tap ♡ on any gift to save it here.': 'اضغط ♡ على أي هدية لحفظها هنا.', 'Find gifts': 'ابحث عن هدايا', 'View again': 'عرض مجدداً',
  'Gift Questionnaire': 'استبيان الهدية', 'You can choose up to 6 interests.': 'يمكنك اختيار 6 اهتمامات كحد أقصى.', 'Your Gift Recommendations': 'توصيات الهدايا', 'No recommendations yet': 'لا توجد توصيات بعد', 'Start with the AI Gift Finder questionnaire.': 'ابدأ باستبيان مكتشف الهدايا الذكي.',
  'We could not find gifts for these answers within your budget. Try a wider budget or fewer exclusions.': 'لم نجد هدايا تناسب هذه الإجابات ضمن ميزانيتك. جرّب ميزانية أوسع أو استثناءات أقل.',
  'These are the best matches in our catalogue, but none of them is in stock right now. Save them to your wishlist and check back soon.': 'هذه أفضل المطابقات في متجرنا، لكن لا يتوفر أي منها حالياً. احفظها في المفضلة وعد قريباً.',
  'Saved for later': 'محفوظ لوقت لاحق', 'Your wishlist is empty. Tap ♡ on any gift to save it.': 'مفضلتك فارغة. اضغط ♡ على أي هدية لحفظها.', 'My People': 'أشخاصي', 'Recipient profiles': 'ملفات المُهدى إليهم', 'Add someone': 'أضف شخصاً',
  'No saved people yet. Add a name at the start of the questionnaire to save someone.': 'لا يوجد أشخاص محفوظون بعد. أضف اسماً في بداية الاستبيان لحفظ شخص.', 'Past Recommendations': 'التوصيات السابقة', 'No recommendations yet.': 'لا توجد توصيات بعد.', 'Yes, delete': 'نعم، احذف',
  'Two ways to find something they will love — both recommend only products we stock and deliver ourselves.': 'طريقتان لإيجاد ما سيحبونه — وكلتاهما توصي فقط بمنتجات نخزنها ونوصلها بأنفسنا.',
  'TikTok consent is optional and never needed to buy. TikTok’s official tools for apps do not include reposts; with permission we can read a person’s own public videos, or they can share interests themselves.': 'موافقة تيك توك اختيارية وليست شرطاً للشراء. أدوات تيك توك الرسمية للتطبيقات لا تشمل إعادات النشر؛ بالإذن يمكننا قراءة الفيديوهات العامة للشخص، أو يمكنه مشاركة اهتماماته بنفسه.',
  'We ask the person for permission. If they agree, they share their interests and review them first; you receive gift ideas from our store, never their data.': 'نطلب الإذن من الشخص. إذا وافق يشارك اهتماماته ويراجعها أولاً؛ وتتلقى أنت أفكار هدايا من متجرنا، لا بياناته.',
  'Every product below is sold, wrapped and delivered by GiftCompass.': 'كل المنتجات أدناه تبيعها وتغلفها وتوصلها جفت كومباس.', 'Price (SAR)': 'السعر (ر.س)', 'Search': 'بحث', 'Sort': 'الترتيب', 'Filters': 'التصفية', 'Gift options': 'خيارات الهدية',
  'Gift wrapping': 'تغليف الهدايا', 'days': 'أيام', 'Choose a delivery city': 'اختر مدينة التوصيل', 'To': 'إلى', 'From': 'من', 'Promo code': 'رمز الخصم', 'Apply': 'تطبيق', 'Recipient name on card': 'اسم المُهدى إليه', 'Email confirmed ': 'تم تأكيد البريد ',
  'Delivery address': 'عنوان التوصيل', 'Items': 'المنتجات', 'Tracking number': 'رقم التتبع', 'Track order': 'تتبع الطلب', 'Invoice': 'الفاتورة', 'Order timeline': 'مراحل الطلب', 'Refunded': 'المسترد'
});
Object.assign(AR_T, {
  '{n} gifts': '{n} هدية', '{n} items': '{n} منتجات', 'Gifts for {n}': 'هدايا لـ {n}', 'Welcome, {n}': 'أهلاً، {n}', 'Only {n} left': 'متبقي {n} فقط', 'Added to cart · {n} items': 'أُضيف إلى السلة · {n} منتجات',
  'within {n} months': 'خلال {n} شهراً', 'Tier set by GiftCompass{u}': 'المستوى محدد من جفت كومباس{u}', 'Deleted {n} items.': 'تم حذف {n} عنصراً.', 'Request from {n}': 'طلب من {n}',
  'This request comes from {n}, who chose to share their first name.': 'هذا الطلب من {n}، الذي اختار مشاركة اسمه الأول.', 'Thank you! Order {n} is confirmed. We have started preparing it.': 'شكراً لك! تم تأكيد الطلب {n} وبدأنا تجهيزه.',
  'Items are reserved until {t}. Complete the payment before then.': 'المنتجات محجوزة حتى {t}. أكمل الدفع قبل ذلك.', 'Requests expire after {n} days. If they decline, we will not send them another request from you.': 'تنتهي الطلبات بعد {n} أيام. إذا رفض الشخص فلن نرسل له طلباً آخر منك.'
});
Object.assign(AR, {
  'Demo store: stock, payments and deliveries are simulated. No card is charged and nothing is shipped.': 'متجر تجريبي: المخزون والمدفوعات والتوصيل محاكاة. لا تُخصم أي مبالغ ولا يُشحن أي طلب.',
  'DEMO STORE — payment is simulated. No card is charged and no money moves.': 'متجر تجريبي — الدفع محاكاة. لا تُخصم أي مبالغ من البطاقة.',
  'Demo payment': 'دفع تجريبي', 'Demo payment page': 'صفحة الدفع التجريبي',
  'DEMO — simulated payment. No card is charged and no money moves.': 'تجريبي — دفع محاكى. لا تُخصم أي مبالغ.',
  'This page stands in for a real payment provider (in production: Moyasar with mada, Visa, Mastercard and Apple Pay). No card details are asked for. Choose an outcome to see how GiftCompass handles it.': 'تحل هذه الصفحة محل مزود الدفع الحقيقي (في التشغيل الفعلي: ميسر مع مدى وفيزا وماستركارد وApple Pay). لا نطلب بيانات بطاقة. اختر النتيجة لترى كيف يتعامل GiftCompass معها.',
  'Simulate successful payment': 'محاكاة دفع ناجح', 'Simulate failed payment': 'محاكاة دفع مرفوض',
  'DEMO ORDER — simulated payment; no money moved and nothing will be shipped.': 'طلب تجريبي — دفع محاكى؛ لم تُخصم أي أموال ولن يُشحن شيء.',
  'Simulated demo payment (no real money)': 'دفع تجريبي محاكى (بدون أموال حقيقية)'
});
