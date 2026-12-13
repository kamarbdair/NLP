/* Set the page direction before first paint so Arabic visitors do not see a left-to-right flash. */
try { var l = localStorage.getItem('gc_lang') || ((navigator.language || '').indexOf('ar') === 0 ? 'ar' : 'en'); if (l === 'ar') { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; } } catch (e) { /* storage blocked */ }
