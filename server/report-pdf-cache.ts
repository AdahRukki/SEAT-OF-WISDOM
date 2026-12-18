/** Private process-memory cache; exact authorized payload keys only. No PDF
 * files or report metadata are persisted, and expired buffers are released. */
export function createReportPdfCache(maxBytes = 32*1024*1024, maxEntries = 6, ttlMs = 5*60_000) {
  type Value = { pdf:Buffer; smallPrint:number };
  const entries = new Map<string,{value:Value; expires:number; timer:ReturnType<typeof setTimeout>}>();
  let bytes = 0;
  function remove(key:string) {
    const entry = entries.get(key);
    if (entry) {
      bytes -= entry.value.pdf.length;
      clearTimeout(entry.timer);
      entries.delete(key);
    }
  }
  return {
    get(key:string): Value | undefined {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expires <= Date.now()) { remove(key); return undefined; }
      entries.delete(key); entries.set(key,entry);
      return entry.value;
    },
    set(key:string, value:Value) {
      if (!maxEntries || value.pdf.length > maxBytes) return;
      remove(key);
      while (entries.size >= maxEntries || bytes + value.pdf.length > maxBytes) remove(entries.keys().next().value!);
      const timer = setTimeout(()=>remove(key),ttlMs);
      timer.unref?.();
      entries.set(key,{value,expires:Date.now()+ttlMs,timer});
      bytes += value.pdf.length;
    },
    clear() { for (const key of entries.keys()) remove(key); },
  };
}
