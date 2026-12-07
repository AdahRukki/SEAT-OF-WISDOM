import { Button } from "@/components/ui/button";

// An error belongs to the affected view, not the entire application.
export function RequestError({ message, retry, busy = false }: {
  message: string;
  retry: () => void;
  busy?: boolean;
}) {
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
    <span className="text-muted-foreground">{message}</span>
    <Button type="button" variant="outline" size="sm" onClick={retry} disabled={busy}>
      {busy ? "Retrying…" : "Retry"}
    </Button>
  </div>;
}
