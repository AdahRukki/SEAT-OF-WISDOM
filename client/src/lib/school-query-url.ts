// A query key identifies a cache entry; a school ID is a query parameter,
 // not text to concatenate to the endpoint.
const SCHOOL_ENDPOINTS = new Set(['/api/admin/students', '/api/admin/classes', '/api/admin/fee-types', '/api/current-academic-info']);
export function schoolQueryUrl(endpoint: string, schoolId?: string | null): string {
  return schoolId ? endpoint + '?' + new URLSearchParams({schoolId}) : endpoint;
}
export function defaultQueryUrl(key: readonly unknown[]): string {
  if (key.length === 2 && typeof key[0] === 'string' && SCHOOL_ENDPOINTS.has(key[0]) &&
      (typeof key[1] === 'string' || key[1] == null)) {
    return schoolQueryUrl(key[0], key[1] as string | null | undefined);
  }
  return key.join('');
}
