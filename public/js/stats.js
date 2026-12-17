// Pure business logic: every number shown in the UI comes from here, computed from seat data.
export function roomStats(room) {
  const available = room.seats.filter((s) => s.status === 'AVAILABLE').length;
  const occupied = room.seats.filter((s) => s.status === 'OCCUPIED').length;
  const total = available + occupied;
  return { total, available, occupied, percent: total ? Math.round((available / total) * 100) : 0 };
}

export function facilityStats(rooms) {
  const sum = rooms.map(roomStats).reduce((a, r) => ({ total: a.total + r.total, available: a.available + r.available, occupied: a.occupied + r.occupied }), { total: 0, available: 0, occupied: 0 });
  return { ...sum, percent: sum.total ? Math.round((sum.available / sum.total) * 100) : 0 };
}

// UI-defined thresholds (assumption, not a client requirement): full / almost full (<=20%) / available.
export function availabilityLevel(stats) {
  if (stats.total === 0) return 'empty';
  if (stats.available === 0) return 'full';
  if (stats.percent <= 20) return 'low';
  return 'ok';
}
