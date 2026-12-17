import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { REPORT_CONTACT_QUERY, loadReportContact } from "@/lib/report-contact-query";
import { reportContactSchema, type ReportContact } from "@shared/report-contact";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

const fields: { key: keyof ReportContact; label: string; type: string; placeholder: string }[] = [
  { key: "address", label: "School address", type: "text", placeholder: "Asaba, Delta State" },
  { key: "phone1", label: "Phone number 1", type: "tel", placeholder: "07062492861" },
  { key: "phone2", label: "Phone number 2 (optional)", type: "tel", placeholder: "07030029151" },
  { key: "website", label: "School website (optional)", type: "text", placeholder: "www.southwesternacademy.com" },
  { key: "email", label: "School email (optional)", type: "email", placeholder: "Enter email when available" },
];
export function ReportContactSettings() {
  const client = useQueryClient();
  const { toast } = useToast();
  const query = useQuery({ queryKey: REPORT_CONTACT_QUERY, queryFn: loadReportContact, refetchOnWindowFocus: true });
  const [edited, setEdited] = useState<ReportContact | null>(null);
  const value = edited ?? query.data;
  const mutation = useMutation({
    mutationFn: async (contact: ReportContact) => reportContactSchema.parse(await apiRequest("/api/report-contact", { method: "PUT", body: contact })),
    onSuccess: async saved => {
      client.setQueryData(REPORT_CONTACT_QUERY, saved);
      setEdited(null);
      await client.invalidateQueries({ queryKey: REPORT_CONTACT_QUERY });
      toast({ title: "School contact details saved" });
    },
    onError: (error: Error) => toast({ title: "Contact details not confirmed", description: error.message, variant: "destructive" }),
  });
  return <section className="border-b pb-6 space-y-3" data-testid="academy-contact-settings">
    <div><h3 className="text-lg font-medium">School Contact Details</h3>
      <p className="text-sm text-muted-foreground">Shared by all four schools on report previews, prints and PDFs. Blank optional fields are hidden.</p></div>
    {query.isError ? <div className="text-sm" role="alert">Unable to load contact details. <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Retry</Button></div> :
      !value ? <p className="text-sm text-muted-foreground">Loading contact details…</p> :
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        const result = reportContactSchema.safeParse(value);
        if (!result.success) { toast({ title: "Check contact details", description: result.error.issues[0]?.message, variant: "destructive" }); return; }
        mutation.mutate(result.data);
      }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {fields.map(field => <div key={field.key} className={field.key === "address" ? "sm:col-span-2 space-y-1" : "space-y-1"}>
            <Label htmlFor={"academy-contact-" + field.key}>{field.label}</Label>
            <Input id={"academy-contact-" + field.key} type={field.type} placeholder={field.placeholder} value={value[field.key]} disabled={mutation.isPending}
              required={field.key === "address"} maxLength={field.key.startsWith("phone") ? 32 : 150} onChange={event => setEdited({ ...value, [field.key]: event.target.value })} />
          </div>)}
        </div>
        <div className="rounded-md border bg-muted/30 p-3 text-center text-sm break-words">
          <p className="font-semibold">SEAT OF WISDOM ACADEMY</p>
          <p>{value.address}</p>
          {(value.phone1.trim() || value.phone2.trim()) && <p>{[value.phone1.trim(),value.phone2.trim()].filter(Boolean).join(", ")}</p>}
          {value.website.trim() && <p>{value.website.trim()}</p>}
          {value.email.trim() && <p>{value.email.trim()}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!edited || mutation.isPending}>{mutation.isPending ? "Saving…" : "Save contact details"}</Button>
          <Button type="button" variant="outline" disabled={!edited || mutation.isPending} onClick={() => setEdited(null)}>Cancel</Button>
        </div>
      </form>}
  </section>;
}
