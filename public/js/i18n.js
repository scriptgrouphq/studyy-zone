const dict = {
  en: {
    brand: 'Study Zone', branch: 'Aleppo', rooms: 'Rooms', available: 'Available', occupied: 'Occupied', total: 'Total',
    availableSeats: 'Available seats', occupiedSeats: 'Occupied seats', totalSeats: 'Total seats', seats: 'seats',
    heroTitle: 'Find your space to focus.', heroSub: 'Check live seat availability at Study Zone – Aleppo before you arrive.',
    lvl_ok: 'Seats available', lvl_low: 'Almost full', lvl_full: 'Full', lvl_empty: 'No seats configured',
    lastUpdated: 'Last updated', availability: 'availability', legend: 'Legend', legendAvail: 'Available', legendOcc: 'Occupied',
    demoBanner: 'Demo data — illustrative layout and occupancy, not the real status of the centre.',
    footer1: 'Study Zone — Powered by Hope Center', footer2: 'Designed & Developed by Appble',
    admin: 'Admin', adminLogin: 'Admin login', logout: 'Log out', lang: 'العربية', langLabel: 'Switch language',
    loading: 'Loading availability…', loadError: 'Could not load availability.', retry: 'Retry',
    sync_live: 'Live', sync_polling: 'Auto-refresh', sync_stale: 'Not synchronized — data may be outdated',
    sync_offline: 'Connection lost — showing the last data received',
    seat: 'Seat', status: 'Status', updatedAt: 'Updated', entrance: 'Entrance', roomMap: 'Room map',
    mapHint: 'Each circle is one seat.',
    // admin
    username: 'Username', password: 'Password', signIn: 'Sign in', signingIn: 'Signing in…', loginTitle: 'Administrator sign-in',
    loginDemoNote: 'Demo prototype. Demo credentials are in the project README.',
    sessionExpired: 'Your session has expired. Please sign in again.',
    markAvailable: 'Mark available', markOccupied: 'Mark occupied', selectedN: (n) => `${n} selected`,
    multiSelect: 'Select multiple', selectAll: 'Select all in room', clearSel: 'Clear',
    editLayout: 'Edit layout', doneLayout: 'Done editing', addSeat: 'Add seat', addSeatHint: 'Click on the map to place the new seat.',
    removeSeat: 'Remove seat', moveToRoom: 'Move to room', dragHint: 'Drag a seat to move it.',
    saved: 'Saved', saveFailed: 'Could not save. Nothing was changed.', dashboard: 'Facility overview', close: 'Close',
    confirmRemove: 'Remove this seat permanently?', yes: 'Remove', cancel: 'Cancel', adminTag: 'Administrator', backToPublic: 'Public view',
    nSeatsUpdated: (n) => `${n} seat(s) updated`,
    staleServer: (page, server) => `The server is running an older build (${server}) than this page (${page}). Stop the old server and start it again.`, staleServerSave: 'Could not save: the running server is an older build than this page. Stop the old server and start it again.',
    addTable: 'Add table', addWall: 'Add wall', tableHint: 'Click on the map to place a table.', wallHintStart: 'Click where the wall starts.', wallHintEnd: 'Click where the wall ends. Esc to cancel.',
    editHint: 'Click a table or wall to edit it. Drag to move. Drag the round handles to change a wall.',
    item_table: 'Table', item_wall: 'Wall', item_window: 'Window', item_door: 'Door', item_shelf: 'Shelf',
    width: 'Width', height: 'Height', rotate: 'Rotate', moveWithSeats: 'Move seats with the table', removeItem: 'Remove', confirmRemoveItem: 'Remove it permanently?',
    wallPanelHint: 'Drag the round handles to change the length or direction.', minus: 'Decrease', plus: 'Increase', rotLeft: 'Rotate left', rotRight: 'Rotate right',
    errOverlap: 'This table would overlap another table.', errOutside: 'It must stay inside the room.', errShort: 'The wall is too short.', errSeatOut: 'A seat next to the table would leave the room.'
  },
  ar: {
    brand: 'Study Zone', branch: 'حلب', rooms: 'القاعات', available: 'متاح', occupied: 'مشغول', total: 'الإجمالي',
    availableSeats: 'المقاعد المتاحة', occupiedSeats: 'المقاعد المشغولة', totalSeats: 'إجمالي المقاعد', seats: 'مقعد',
    heroTitle: 'اعثر على مكانك للدراسة.', heroSub: 'تحقق من الأماكن المتاحة في Study Zone – حلب قبل وصولك.',
    lvl_ok: 'تتوفر مقاعد', lvl_low: 'شبه ممتلئ', lvl_full: 'ممتلئ', lvl_empty: 'لا توجد مقاعد مهيأة',
    lastUpdated: 'آخر تحديث', availability: 'نسبة التوفر', legend: 'دليل الألوان', legendAvail: 'متاح', legendOcc: 'مشغول',
    demoBanner: 'بيانات تجريبية — المخطط والإشغال للتوضيح فقط وليسا الحالة الفعلية للمركز.',
    footer1: 'Study Zone — بدعم من Hope Center', footer2: 'تصميم وتطوير Appble',
    admin: 'الإدارة', adminLogin: 'دخول الإدارة', logout: 'تسجيل الخروج', lang: 'English', langLabel: 'تغيير اللغة',
    loading: 'جارٍ تحميل التوفر…', loadError: 'تعذّر تحميل البيانات.', retry: 'إعادة المحاولة',
    sync_live: 'مباشر', sync_polling: 'تحديث تلقائي', sync_stale: 'غير متزامن — قد تكون البيانات قديمة',
    sync_offline: 'انقطع الاتصال — تُعرض آخر بيانات وصلت',
    seat: 'مقعد', status: 'الحالة', updatedAt: 'تحديث', entrance: 'المدخل', roomMap: 'مخطط القاعة',
    mapHint: 'كل دائرة تمثل مقعداً واحداً.',
    username: 'اسم المستخدم', password: 'كلمة المرور', signIn: 'تسجيل الدخول', signingIn: 'جارٍ الدخول…', loginTitle: 'دخول مدير المنشأة',
    loginDemoNote: 'نسخة تجريبية. بيانات الدخول التجريبية في ملف README.',
    sessionExpired: 'انتهت الجلسة. يرجى تسجيل الدخول من جديد.',
    markAvailable: 'تعيين كمتاح', markOccupied: 'تعيين كمشغول', selectedN: (n) => `${n} محدد`,
    multiSelect: 'تحديد متعدد', selectAll: 'تحديد كل مقاعد القاعة', clearSel: 'مسح',
    editLayout: 'تعديل المخطط', doneLayout: 'إنهاء التعديل', addSeat: 'إضافة مقعد', addSeatHint: 'انقر على المخطط لوضع المقعد الجديد.',
    removeSeat: 'حذف المقعد', moveToRoom: 'نقل إلى قاعة', dragHint: 'اسحب المقعد لتحريكه.',
    saved: 'تم الحفظ', saveFailed: 'تعذّر الحفظ. لم يتغير شيء.', dashboard: 'نظرة عامة على المنشأة', close: 'إغلاق',
    confirmRemove: 'حذف هذا المقعد نهائياً؟', yes: 'حذف', cancel: 'إلغاء', adminTag: 'مدير', backToPublic: 'الواجهة العامة',
    nSeatsUpdated: (n) => `تم تحديث ${n} مقعد`,
    staleServer: (page, server) => `الخادم العامل بنسخة أقدم (${server}) من هذه الصفحة (${page}). أوقف الخادم القديم ثم شغّله من جديد.`, staleServerSave: 'تعذّر الحفظ: الخادم العامل بنسخة أقدم من هذه الصفحة. أوقف الخادم القديم ثم شغّله من جديد.',
    addTable: 'إضافة طاولة', addWall: 'إضافة جدار', tableHint: 'انقر على المخطط لوضع طاولة.', wallHintStart: 'انقر حيث يبدأ الجدار.', wallHintEnd: 'انقر حيث ينتهي الجدار. Esc للإلغاء.',
    editHint: 'انقر على طاولة أو جدار لتعديله. اسحب لتحريكه. اسحب المقابض الدائرية لتغيير الجدار.',
    item_table: 'طاولة', item_wall: 'جدار', item_window: 'نافذة', item_door: 'باب', item_shelf: 'رف',
    width: 'العرض', height: 'الارتفاع', rotate: 'تدوير', moveWithSeats: 'تحريك المقاعد مع الطاولة', removeItem: 'حذف', confirmRemoveItem: 'حذفه نهائياً؟',
    wallPanelHint: 'اسحب المقابض الدائرية لتغيير الطول أو الاتجاه.', minus: 'إنقاص', plus: 'زيادة', rotLeft: 'تدوير لليسار', rotRight: 'تدوير لليمين',
    errOverlap: 'ستتداخل هذه الطاولة مع طاولة أخرى.', errOutside: 'يجب أن تبقى داخل القاعة.', errShort: 'الجدار قصير جداً.', errSeatOut: 'أحد المقاعد بجانب الطاولة سيخرج من القاعة.'
  }
};

let lang = 'en';
export function getLang() { return lang; }
export function initLang() {
  const saved = localStorage.getItem('sz-lang');
  lang = saved === 'ar' || saved === 'en' ? saved : (navigator.language || '').startsWith('ar') ? 'ar' : 'en';
  applyDir();
  return lang;
}
export function setLang(l) { lang = l; localStorage.setItem('sz-lang', l); applyDir(); }
function applyDir() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}
export function t(key, ...args) {
  const v = dict[lang][key] ?? dict.en[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
}
export const localized = (obj) => obj[lang] || obj.en;
export function applyStatic(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(';')) { const [attr, key] = pair.split(':'); el.setAttribute(attr, t(key)); }
  });
}
