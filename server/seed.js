// Illustrative DEMO layouts. Not real Hope Center data. Capacities/positions are editable from the admin UI.
const W = 640, H = 420;

function tableWithSeats({ cx, cy, w, h, top, bottom, prefix, start }) {
  const seats = [];
  let n = start;
  const place = (count, y) => {
    for (let i = 0; i < count; i++) {
      const x = cx - w / 2 + (w / (count + 1)) * (i + 1);
      seats.push({ number: `${prefix}-${String(n++).padStart(2, '0')}`, x: Math.round(x), y: Math.round(y) });
    }
  };
  place(top, cy - h / 2 - 24);
  place(bottom, cy + h / 2 + 24);
  return { table: { kind: 'table', x: cx - w / 2, y: cy - h / 2, w, h }, seats, next: n };
}

export function demoRooms() {
  const rooms = [];

  // Social: 4 shared tables, 6 seats each
  {
    const furniture = [
      { kind: 'window', side: 'top', pos: 120, len: 120 }, { kind: 'window', side: 'top', pos: 400, len: 120 },
      { kind: 'door', side: 'bottom', pos: 70, len: 56 },
      { kind: 'shelf', x: 540, y: 14, w: 86, h: 18 }
    ];
    const seats = []; let n = 1;
    for (const [cx, cy] of [[190, 140], [450, 140], [190, 290], [450, 290]]) {
      const r = tableWithSeats({ cx, cy, w: 170, h: 44, top: 3, bottom: 3, prefix: 'SO', start: n });
      furniture.push(r.table); seats.push(...r.seats); n = r.next;
    }
    rooms.push({ id: 'social', type: 'social', seat_prefix: 'SO', name_en: 'Social', name_ar: 'الاجتماعية',
      desc_en: 'A collaborative room where students can study together and talk.',
      desc_ar: 'قاعة تعاونية يدرس فيها الطلاب معاً ويتبادلون الحديث.',
      layout: { w: W, h: H, furniture }, seats });
  }

  // Quiet: 4 small tables of 4 + a row of wall desks
  {
    const furniture = [
      { kind: 'window', side: 'top', pos: 60, len: 110 }, { kind: 'window', side: 'top', pos: 250, len: 110 }, { kind: 'window', side: 'top', pos: 440, len: 110 },
      { kind: 'door', side: 'left', pos: 300, len: 56 }
    ];
    const seats = []; let n = 1;
    for (const [cx, cy] of [[200, 170], [460, 170], [200, 310], [460, 310]]) {
      const r = tableWithSeats({ cx, cy, w: 120, h: 40, top: 2, bottom: 2, prefix: 'QU', start: n });
      furniture.push(r.table); seats.push(...r.seats); n = r.next;
    }
    rooms.push({ id: 'quiet', type: 'quiet', seat_prefix: 'QU', name_en: 'Quiet', name_ar: 'الهادئة',
      desc_en: 'A calm room for individual study with limited distractions.',
      desc_ar: 'قاعة هادئة للدراسة الفردية بأقل قدر من المشتتات.',
      layout: { w: W, h: H, furniture }, seats });
  }

  // Silent: individual desks along walls
  {
    const furniture = [
      { kind: 'door', side: 'bottom', pos: 300, len: 56 },
      { kind: 'window', side: 'right', pos: 150, len: 120 }
    ];
    const seats = []; let n = 1;
    for (let i = 0; i < 5; i++) {
      const x = 90 + i * 110;
      furniture.push({ kind: 'table', x: x - 36, y: 40, w: 72, h: 34 });
      seats.push({ number: `SI-${String(n++).padStart(2, '0')}`, x, y: 100 });
    }
    for (let i = 0; i < 5; i++) {
      const x = 90 + i * 110;
      furniture.push({ kind: 'table', x: x - 36, y: 190, w: 72, h: 34 });
      seats.push({ number: `SI-${String(n++).padStart(2, '0')}`, x, y: 250 });
    }
    rooms.push({ id: 'silent', type: 'silent', seat_prefix: 'SI', name_en: 'Silent', name_ar: 'الصامتة',
      desc_en: 'A strictly quiet room designed for deep concentration.',
      desc_ar: 'قاعة صامتة تماماً مخصصة للتركيز العميق.',
      layout: { w: W, h: H, furniture }, seats });
  }
  return rooms;
}
