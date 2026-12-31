import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link2, Copy } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";

type Kind = "careers" | "contact" | "admissions";
type Status = { active: boolean; expiresAt: string | null; includeCv: boolean };

async function request(action: string, body: object) {
  const auth = localStorage.getItem("auth_token");
  const res = await fetch("/api/admin/inquiry-shares/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(auth ? { Authorization: "Bearer " + auth } : {}) },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Share link request failed");
  return data;
}

export function InquirySharePanel({ kind, id, hasCv = false }: { kind: Kind; id: string; hasCv?: boolean }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [link, setLink] = useState("");
  const [includeCv, setIncludeCv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isAdmin = user?.role === "admin";

  const refresh = async () => {
    setBusy(true);
    setError("");
    try { setStatus(await request("status", { kind, id })); }
    catch { setError("Could not check share link status."); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setBusy(true);
    request("status", { kind, id }).then(data => {
      if (!cancelled) setStatus(data);
    }).catch(() => {
      if (!cancelled) setError("Could not check share link status.");
    }).finally(() => {
      if (!cancelled) setBusy(false);
    });
    return () => { cancelled = true; };
  }, [isAdmin, kind, id]);

  if (!isAdmin) return null;
  const create = async () => {
    if (status?.active && !window.confirm("Replace the current link? The previous link will stop working.")) return;
    if (!window.confirm("Create a private read-only link? Anyone you forward it to can view the shared information until it expires or is revoked.")) return;
    setBusy(true);
    setError("");
    try {
      const data = await request("create", { kind, id, includeCv });
      setLink(window.location.origin + "/inquiry#" + data.token);
      setStatus({ active: true, expiresAt: data.expiresAt, includeCv: data.includeCv });
    } catch { setError("Could not create share link. Try again online."); }
    finally { setBusy(false); }
  };
  const revoke = async () => {
    if (!window.confirm("Revoke the link? Anyone who has it will lose access.")) return;
    setBusy(true);
    setError("");
    try {
      await request("revoke", { kind, id });
      setStatus({ active: false, expiresAt: null, includeCv: false });
      setLink("");
      toast({ title: "Share link revoked" });
    } catch { setError("Could not revoke the link. Try again online."); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: "Link copied" });
    } catch { toast({ title: "Select and copy the link manually" }); }
  };

  return (
    <div className="rounded-lg border p-3 space-y-3">
      <div className="flex items-center gap-2 font-semibold"><Link2 className="h-4 w-4" /> Share inquiry</div>
      <p className="text-xs text-muted-foreground">Read-only link, valid for 7 days. Share only with trusted recipients. {kind === "admissions" ? "Child identity, medical and residential details are excluded." : "Internal notes and residential addresses are excluded."}</p>
      {status?.active && <p className="text-xs">Active until {new Date(status.expiresAt!).toLocaleString("en-GB")}{status.includeCv ? " · CV included" : ""}</p>}
      {hasCv && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeCv} onChange={e => setIncludeCv(e.target.checked)} /> Include downloadable CV</label>}
      {link && <div className="flex gap-2"><Input readOnly value={link} aria-label="Share link" onFocus={e => e.target.select()} /><Button type="button" variant="outline" onClick={copy}><Copy className="h-4 w-4 mr-1" /> Copy</Button></div>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || !status} onClick={create}>{status?.active ? "Replace link" : "Create share link"}</Button>
        {status?.active && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={revoke}>Revoke link</Button>}
        {!status && !busy && <Button type="button" variant="outline" size="sm" onClick={refresh}>Retry</Button>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
