import { Button } from "@/components/ui/button";
import { X } from "lucide-react";

export type PrintQueueItem = { id:string; name:string; displayId?:string; classId:string; className:string };

export function ReportPrintQueue({items,onRemove,disabled=false}: {items:PrintQueueItem[];onRemove:(id:string)=>void;disabled?:boolean}) {
  if (!items.length) return null;
  const groups = new Map<string,{name:string;items:PrintQueueItem[]}>();
  for (const item of items) {
    const group=groups.get(item.classId) ?? {name:item.className,items:[]};
    group.items.push(item);
    groups.set(item.classId,group);
  }
  return <details className="w-full rounded-md border bg-background p-2" data-testid="cross-class-print-queue">
    <summary className="cursor-pointer text-sm font-medium">Batch Print Queue — {items.length} reports across {groups.size} {groups.size===1?"class":"classes"}</summary>
    <div className="mt-2 max-h-48 overflow-y-auto space-y-2">
      {[...groups.entries()].map(([classId,group])=><section key={classId}>
        <p className="text-xs font-semibold text-muted-foreground">{group.name} · {group.items.length}</p>
        {group.items.map(item=><div key={item.id} className="flex items-center justify-between gap-2 py-1 text-sm">
          <span className="min-w-0 break-words">{[item.displayId,item.name].filter(Boolean).join(" — ")}</span>
          <Button type="button" size="sm" variant="ghost" disabled={disabled} aria-label={"Remove "+item.name+" from print queue"} onClick={()=>onRemove(item.id)}><X className="h-4 w-4" /></Button>
        </div>)}
      </section>)}
    </div>
  </details>;
}
