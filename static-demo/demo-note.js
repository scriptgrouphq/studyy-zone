// STATIC DEMO ONLY: visible notice injected into every page of the Pages build.
const bar = document.createElement('div');
bar.setAttribute('role', 'note');
bar.style.cssText = 'background:#1d1d1d;color:#fff;font:14px/1.5 system-ui,sans-serif;padding:8px 14px;text-align:center';
bar.textContent = 'Static demo · النسخة التجريبية: البيانات تُحفظ في متصفحك فقط ولا تُشارك مع أحد ولا يوجد تحديث حي بين الأجهزة. · Data stays in this browser only, nothing is shared or live across devices. Admin demo login: demo-admin / demo-admin-2026';
document.body.prepend(bar);
