// Keep only a small group of report snapshots in memory while the PDF is being built.
export const REPORT_EXPORT_BATCH_SIZE = 12;

export function orderReportBatch<T>(expectedIds: readonly string[], returned: readonly T[], idOf: (item:T) => string): T[] {
  if (returned.length !== expectedIds.length) throw new Error("Some selected reports were not returned. Refresh the selection and try again.");
  const byId = new Map(returned.map(item => [idOf(item), item]));
  if (byId.size !== expectedIds.length) throw new Error("Duplicate report returned. Refresh the selection and try again.");
  return expectedIds.map(id => {
    const report = byId.get(id);
    if (!report) throw new Error("A selected report is missing. Refresh the selection and try again.");
    return report;
  });
}

export async function* streamReportBatches<T, R>(items: readonly T[], load: (batch: T[]) => Promise<R[]>, size = REPORT_EXPORT_BATCH_SIZE): AsyncGenerator<R[]> {
  if (!Number.isInteger(size) || size < 1) throw new Error("Invalid report batch size");
  for (let offset = 0; offset < items.length; offset += size) {
    const batch = items.slice(offset, offset + size);
    const reports = await load(batch);
    if (reports.length !== batch.length) throw new Error("Some selected reports are missing. No incomplete PDF was saved.");
    yield reports;
  }
}

// Run at most two class requests in parallel, without leaving background
// requests in flight if one fails or losing the original result order.
export async function mapReportGroups<T,R>(groups: readonly T[], load: (group:T) => Promise<R>): Promise<R[]> {
  const result: R[] = [];
  for (let offset = 0; offset < groups.length; offset += 2) {
    const settled = await Promise.allSettled(groups.slice(offset, offset + 2).map(load));
    for (const item of settled) {
      if (item.status === "rejected") throw item.reason;
      result.push(item.value);
    }
  }
  return result;
}
