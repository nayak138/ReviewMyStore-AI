import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@clerk/react";
import {
  getGetManagedBusinessAccessQueryKey,
  getListProductOrdersQueryKey,
  useGetManagedBusinessAccess,
  useListProductOrders,
} from "@workspace/api-client-react";
import { Building2, ChevronLeft, ChevronRight, Lock, PackageOpen, RefreshCw, Search } from "lucide-react";
import { AppLayout } from "@/components/layout/app-layout";
import { OrderCard } from "@/components/product-orders/order-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const TITLE = "Product orders";

function OrderList({ enabled, canManageStaff }: { enabled: boolean; canManageStaff: boolean }) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [productFilter, setProductFilter] = useState<"ALL" | "QR_PDF" | "NFC_STANDEE">("ALL");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const params = {
    page,
    ...(search ? { search } : {}),
    ...(productFilter === "ALL" ? {} : { productId: productFilter }),
  };
  const list = useListProductOrders(params, {
    query: {
      queryKey: getListProductOrdersQueryKey(params),
      enabled,
      placeholderData: (prev) => prev,
      refetchInterval: (q) =>
        q.state.data?.orders.some(
          (o) => o.paymentStatus === "PENDING" || o.paymentStatus === "AUTHORIZED" || (o.paymentStatus === "PAID" && o.provisioningStatus !== "READY"),
        )
          ? 15000
          : q.state.data
            ? 60000
            : false,
    },
  });
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / (list.data?.pageSize || 20)));

  return (
    <div className="space-y-4">
      <p
        className="rounded-xl border border-border bg-card/60 px-4 py-3 text-sm text-muted-foreground"
        data-testid="text-stale-order-policy"
      >
        Unpaid pending or failed orders older than 24 hours are hidden from this active list but retained for payment reconciliation. Search by name, email, order ID, pincode, or phone to find them.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full flex-col gap-3 sm:max-w-2xl sm:flex-row">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search name, phone, pincode, email or order ID" className="pl-9" aria-label="Search product orders" data-testid="input-search-orders" />
          </div>
          <Select
            value={productFilter}
            onValueChange={(value) => {
              setProductFilter(value as typeof productFilter);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-full sm:w-48" aria-label="Filter by product" data-testid="select-product-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All products</SelectItem>
              <SelectItem value="NFC_STANDEE">NFC standees</SelectItem>
              <SelectItem value="QR_PDF">QR PDFs</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-3">
          <p className="text-xs tabular-nums text-muted-foreground" data-testid="text-order-total">{list.data ? `${total.toLocaleString("en-IN")} order${total === 1 ? "" : "s"}` : ""}</p>
          <Button variant="ghost" size="sm" onClick={() => void list.refetch()} disabled={list.isFetching} data-testid="button-refresh-orders">
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", list.isFetching && "animate-spin")} /> Refresh
          </Button>
        </div>
      </div>

      {list.isLoading ? (
        <div className="space-y-2" data-testid="status-orders-loading">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)}</div>
      ) : list.isError ? (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-8 text-center" role="alert" data-testid="status-orders-error">
          <p className="font-medium text-foreground">Product orders could not load.</p>
          <Button variant="outline" className="mt-3" onClick={() => void list.refetch()} data-testid="button-retry-orders"><RefreshCw className="mr-1.5 h-4 w-4" /> Retry</Button>
        </div>
      ) : !list.data?.orders.length ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center" data-testid="status-orders-empty">
          <PackageOpen className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 font-display text-lg font-semibold text-foreground">{search ? `Nothing matches "${search}"` : "No product orders yet"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{search ? "Try another name, phone number, pincode, email or order ID." : "Orders from the public offer page land here for manual setup."}</p>
        </div>
      ) : (
        <ul className={cn("space-y-3", list.isFetching && "opacity-80")}>
          {list.data.orders.map((o) => <OrderCard key={`${o.id}-${o.fulfilmentStatus}-${o.fulfilmentNotes.length}`} order={o} canManageStaff={canManageStaff} />)}
        </ul>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => p - 1)} data-testid="button-prev-orders"><ChevronLeft className="mr-1 h-4 w-4" /> Previous</Button>
          <span className="text-xs tabular-nums text-muted-foreground">Page {page} of {pages}</span>
          <Button variant="outline" size="sm" disabled={page >= pages || list.isFetching} onClick={() => setPage((p) => p + 1)} data-testid="button-next-orders">Next <ChevronRight className="ml-1 h-4 w-4" /></Button>
        </div>
      )}
    </div>
  );
}

export default function AdminProductOrders() {
  const { isLoaded, isSignedIn } = useAuth();
  const ready = isLoaded && !!isSignedIn;
  const access = useGetManagedBusinessAccess({ query: { enabled: ready, queryKey: getGetManagedBusinessAccessQueryKey() } });
  const allowed = ready && !!access.data?.canManageBusinesses;

  if (!isLoaded || (ready && access.isLoading)) {
    return (
      <AppLayout title={TITLE}>
        <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-8" data-testid="status-access-loading">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-64 w-full" />
        </div>
      </AppLayout>
    );
  }
  if (ready && access.isError) {
    return (
      <AppLayout title={TITLE}>
        <div className="mx-auto max-w-md p-8 text-center" role="alert">
          <p className="font-medium text-foreground">We couldn't confirm your access.</p>
          <Button variant="outline" className="mt-3" onClick={() => void access.refetch()} data-testid="button-retry-access"><RefreshCw className="mr-1.5 h-4 w-4" /> Retry</Button>
        </div>
      </AppLayout>
    );
  }
  if (!allowed) {
    return (
      <AppLayout title={TITLE}>
        <div className="mx-auto flex min-h-[60vh] max-w-md items-center p-4" data-testid="status-access-denied">
          <div className="w-full rounded-2xl border border-border bg-card p-8 text-center">
            <Lock className="mx-auto h-8 w-8 text-muted-foreground" />
            <h2 className="mt-4 text-xl font-semibold text-foreground">Platform team only</h2>
            <p className="mt-2 text-sm text-muted-foreground">Product orders are limited to Super Admins and explicitly granted platform staff.</p>
            <Button asChild variant="outline" className="mt-5"><Link href="/businesses">Go to your businesses</Link></Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title={TITLE}>
      <div className="mx-auto max-w-7xl p-4 md:p-8">
        <header className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Fulfilment workspace</p>
            <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight text-foreground md:text-4xl">QR orders, set up by hand.</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Configure each business and campaign, then update its fulfilment status. Order emails with the campaign link and standard QR PDF are sent automatically after setup.
            </p>
          </div>
          <Button asChild variant="outline"><Link href="/admin/businesses" data-testid="link-managed-businesses"><Building2 className="mr-1.5 h-4 w-4" /> Managed businesses</Link></Button>
        </header>
        <OrderList enabled={allowed} canManageStaff={!!access.data?.canManageStaff} />
      </div>
    </AppLayout>
  );
}
