// Namespace local work by the token's user ID. This is an ownership hint only;
// the server still authenticates every request and enforces all permissions.
export function getSessionUserId(): string | null {
  try {
    const token = localStorage.getItem('auth_token');
    if (!token) return null;
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.userId === 'string' ? payload.userId : null;
  } catch { return null; }
}

export function clearSessionCredentials() {
  for (const key of ['auth_token', 'firebase_token', 'user_data', 'auth_user']) localStorage.removeItem(key);
  // Never clear offline queues, payment drafts, cached credentials or IndexedDB.
  window.dispatchEvent(new Event('app:session-expired'));
}
