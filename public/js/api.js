export class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }

async function call(method, url, body) {
  let res;
  try {
    res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  } catch { throw new ApiError('network', 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `HTTP ${res.status}`, res.status);
  return data;
}
export const api = {
  state: () => call('GET', '/api/state'),
  me: () => call('GET', '/api/admin/me'),
  login: (username, password) => call('POST', '/api/admin/login', { username, password }),
  logout: () => call('POST', '/api/admin/logout', {}),
  setStatus: (ids, status) => call('PATCH', '/api/admin/seats/status', { ids, status }),
  addSeat: (roomId, x, y) => call('POST', '/api/admin/seats', { roomId, x, y }),
  moveSeat: (id, x, y) => call('PATCH', `/api/admin/seats/${id}`, { x, y }),
  reassignSeat: (id, roomId) => call('PATCH', `/api/admin/seats/${id}`, { roomId }),
  addItem: (roomId, item) => call('POST', `/api/admin/rooms/${roomId}/items`, item),
  updateItem: (roomId, id, patch) => call('PATCH', `/api/admin/rooms/${roomId}/items/${id}`, patch),
  deleteItem: (roomId, id) => call('DELETE', `/api/admin/rooms/${roomId}/items/${id}`),
  deleteSeat: (id) => call('DELETE', `/api/admin/seats/${id}`)
};
