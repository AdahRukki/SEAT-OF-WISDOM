import { Skeleton } from "@/components/ui/skeleton";

// Shared, text-free loading state. No extra assets, requests or dependencies.
export function PageLoading({ dashboard = false }: { dashboard?: boolean }) {
  return (
    <main role="status" aria-live="polite" aria-label="Loading page" aria-busy="true"
      data-testid="page-loading"
      className={dashboard ? "min-h-[50vh] space-y-6 p-4 sm:p-6" : "flex min-h-[50vh] items-center justify-center"}>
      {dashboard ? (
        <div aria-hidden="true" className="mx-auto max-w-7xl space-y-6">
          <Skeleton className="h-8 w-48 max-w-full motion-reduce:animate-none" />
          <Skeleton className="h-4 w-64 max-w-full motion-reduce:animate-none" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map(i => <div key={i} className="space-y-3 rounded-lg border bg-card p-4">
              <Skeleton className="h-4 w-2/3 motion-reduce:animate-none" />
              <Skeleton className="h-7 w-1/2 motion-reduce:animate-none" />
            </div>)}
          </div>
          <div className="space-y-4 rounded-lg border bg-card p-4">
            <Skeleton className="h-7 w-40 motion-reduce:animate-none" />
            {[0, 1, 2, 3, 4].map(i => <Skeleton key={i} className="h-10 w-full motion-reduce:animate-none" />)}
          </div>
        </div>
      ) : (
        <div aria-hidden="true" className="flex items-center gap-2">
          {[0, 1, 2].map(i => <span key={i}
            className="h-2.5 w-2.5 rounded-full bg-blue-600 dark:bg-blue-400 animate-bounce motion-reduce:animate-none"
            style={{ animationDelay: `${i * 120}ms` }} />)}
        </div>
      )}
    </main>
  );
}

