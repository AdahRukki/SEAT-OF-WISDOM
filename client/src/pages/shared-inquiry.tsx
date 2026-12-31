import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type Shared = { title: string; fields: { label: string; value: string }[]; expiresAt: string; hasCv: boolean };

export default function SharedInquiry() {
  const token = window.location.hash.slice(1);
  const [record, setRecord] = useState<Shared | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let controller: AbortController | null = null;
    const load = async () => {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
        setError("This share link is invalid."); setLoading(false); return;
      }
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      try {
        const res = await fetch("/api/public/inquiry-shares/view", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }), cache: "no-store", credentials: "omit",
          referrerPolicy: "no-referrer", signal,
        });
        if (!res.ok) throw new Error(res.status === 404 ? "This link is invalid, expired or revoked." : "Unable to load this inquiry. Refresh to try again.");
        const data = await res.json();
        if (!cancelled && !signal.aborted) { setRecord(data); setError(""); }
      } catch (e) {
        if (!cancelled && !signal.aborted) { setRecord(null); setError(e instanceof Error ? e.message : "Unable to load this inquiry."); }
      } finally { if (!cancelled && !signal.aborted) setLoading(false); }
    };
    void load();
    const timer = setInterval(load, 60_000);
    const onFocus = () => { void load(); };
    window.addEventListener("focus", onFocus);
    return () => { cancelled = true; controller?.abort(); clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [token]);

  async function downloadCv() {
    setDownloading(true);
    try {
      const res = await fetch("/api/public/inquiry-shares/cv", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
      });
      if (!res.ok) throw new Error("CV unavailable or link expired.");
      const blob = await res.blob();
      const link = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = link;
      a.download = res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] || "application-cv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(link), 1000);
    } catch (e) { setError(e instanceof Error ? e.message : "Download failed."); }
    finally { setDownloading(false); }
  }

  return <main className="min-h-screen bg-slate-50 dark:bg-slate-950 px-4 py-8 sm:py-12">
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-xl font-bold text-center">Seat of Wisdom Academy</h1>
      <Card className="p-5 sm:p-7 space-y-5">
        {loading ? <p role="status">Loading inquiry…</p> : record ? <>
          <div><h2 className="text-2xl font-bold">{record.title}</h2><p className="text-sm text-muted-foreground">Read-only shared inquiry</p></div>
          <dl className="divide-y">{record.fields.map(f => <div key={f.label} className="py-3">
            <dt className="text-xs font-medium text-muted-foreground">{f.label}</dt><dd className="whitespace-pre-wrap break-words mt-1">{f.value}</dd>
          </div>)}</dl>
          {record.hasCv && <Button disabled={downloading} onClick={downloadCv}>{downloading ? "Downloading…" : "Download CV"}</Button>}
          <p className="text-xs text-muted-foreground">Expires {new Date(record.expiresAt).toLocaleString("en-GB")}. Please keep this information private.</p>
        </> : null}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </Card>
    </div>
  </main>;
}
