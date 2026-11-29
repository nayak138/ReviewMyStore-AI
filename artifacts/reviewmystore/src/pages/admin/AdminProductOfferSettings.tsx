import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetAdminProductOfferSettingsQueryKey,
  getGetProductOfferQueryKey,
  useGetAdminProductOfferSettings,
  useUpdateAdminProductOfferSettings,
} from "@workspace/api-client-react";
import { CalendarClock, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";

function toLocalDateTime(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function AdminProductOfferSettings() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const settings = useGetAdminProductOfferSettings({
    query: {
      queryKey: getGetAdminProductOfferSettingsQueryKey(),
      refetchOnMount: "always",
    },
  });
  const update = useUpdateAdminProductOfferSettings();
  const [deadline, setDeadline] = useState("");

  useEffect(() => {
    if (settings.data) setDeadline(toLocalDateTime(settings.data.flashSaleEndsAt));
  }, [settings.data]);

  const save = (flashSaleEndsAt: string | null) => {
    update.mutate(
      { data: { flashSaleEndsAt } },
      {
        onSuccess: (result) => {
          setDeadline(toLocalDateTime(result.flashSaleEndsAt));
          queryClient.setQueryData(getGetAdminProductOfferSettingsQueryKey(), result);
          void queryClient.invalidateQueries({ queryKey: getGetProductOfferQueryKey() });
          toast({ title: "Flash sale deadline saved" });
        },
        onError: () => toast({
          title: "Could not save the deadline",
          description: "Please retry. The current deadline remains in effect.",
          variant: "destructive",
        }),
      },
    );
  };

  return (
    <section className="max-w-3xl space-y-4" aria-labelledby="admin-flash-sale-title" data-testid="admin-flash-sale-settings">
      <Card className="border-border shadow-sm">
        <CardHeader>
          <CardTitle id="admin-flash-sale-title" className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-primary" />
            Product-offer flash sale
          </CardTitle>
          <CardDescription>
            Set the server-stored end date and time. The countdown does not reset on refresh. The offer banner stays hidden until a future deadline is saved and hides automatically at expiry.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {settings.isLoading ? (
            <Skeleton className="h-11 w-full" data-testid="status-flash-sale-settings-loading" />
          ) : settings.isError ? (
            <div className="space-y-3" role="alert">
              <p className="text-sm text-destructive">Flash-sale settings could not be loaded.</p>
              <Button variant="outline" onClick={() => void settings.refetch()} data-testid="button-retry-flash-sale-settings">Retry</Button>
            </div>
          ) : (
            <>
              <label className="block space-y-1.5 text-sm" htmlFor="input-flash-sale-deadline">
                <span className="font-medium">Offer end date and time</span>
                <input
                  id="input-flash-sale-deadline"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  type="datetime-local"
                  value={deadline}
                  onChange={(event) => setDeadline(event.target.value)}
                  data-testid="input-flash-sale-deadline"
                />
                <span className="block text-xs text-muted-foreground">Uses this browser’s local time zone. Leave blank and save to hide the banner.</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => save(deadline ? new Date(deadline).toISOString() : null)}
                  disabled={update.isPending || (deadline !== "" && !Number.isFinite(new Date(deadline).getTime()))}
                  data-testid="button-save-flash-sale-deadline"
                >
                  {update.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  Save deadline
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setDeadline("");
                    save(null);
                  }}
                  disabled={update.isPending || !settings.data?.flashSaleEndsAt}
                  data-testid="button-clear-flash-sale-deadline"
                >
                  Clear deadline
                </Button>
              </div>
              <p className="text-xs text-muted-foreground" data-testid="text-flash-sale-deadline-status">
                {settings.data?.flashSaleEndsAt
                  ? `Saved deadline: ${new Date(settings.data.flashSaleEndsAt).toLocaleString()}`
                  : "No deadline is configured, so the banner is currently hidden."}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
