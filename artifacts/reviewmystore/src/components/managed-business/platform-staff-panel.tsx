import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListPlatformBusinessStaffQueryKey,
  useGrantPlatformBusinessStaff,
  useListPlatformBusinessStaff,
  useRevokePlatformBusinessStaff,
} from "@workspace/api-client-react";
import { Loader2, RefreshCw, UserMinus, UserPlus, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "./form-model";

export function PlatformStaffPanel({ enabled }: { enabled: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [grantError, setGrantError] = useState<string | null>(null);
  const staff = useListPlatformBusinessStaff({
    query: { enabled, queryKey: getListPlatformBusinessStaffQueryKey() },
  });
  const grant = useGrantPlatformBusinessStaff({
    mutation: {
      onSuccess: (data) => {
        queryClient.setQueryData(getListPlatformBusinessStaffQueryKey(), data);
        setEmail("");
        setGrantError(null);
        toast({ title: "Access granted", description: "They can open Managed businesses on their next page load." });
      },
      onError: (error) => setGrantError(errorMessage(error, "Access was not granted. The email must belong to an existing active account.")),
    },
  });
  const revoke = useRevokePlatformBusinessStaff({
    mutation: {
      onSuccess: (data) => {
        queryClient.setQueryData(getListPlatformBusinessStaffQueryKey(), data);
        toast({ title: "Access removed" });
      },
      onError: (error) => toast({ title: "Couldn't remove access", description: errorMessage(error, "Please try again."), variant: "destructive" }),
    },
  });
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  return (
    <aside className="rounded-2xl border border-card-border bg-card p-5" data-testid="panel-platform-staff">
      <div className="flex items-center gap-2">
        <Users className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold text-foreground">Platform staff</h3>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Grant this workspace to an existing active account by email. No invitation or email is sent, and staff never become Super Admins.
      </p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (validEmail && !grant.isPending) grant.mutate({ data: { email: email.trim() } });
        }}
      >
        <Input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setGrantError(null); }} placeholder="teammate@5-star.ai" aria-label="Staff email" maxLength={320} data-testid="input-staff-email" />
        <Button type="submit" size="icon" disabled={!validEmail || grant.isPending} aria-label="Grant access" data-testid="button-grant-staff">
          {grant.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
        </Button>
      </form>
      {grantError && <p className="mt-2 text-xs font-medium text-destructive" role="alert" data-testid="status-grant-error">{grantError}</p>}

      <div className="mt-4 space-y-2">
        {staff.isLoading ? (
          <>
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </>
        ) : staff.isError ? (
          <div className="rounded-lg bg-destructive/5 p-3 text-xs text-destructive" role="alert">
            Staff list could not load.
            <Button size="sm" variant="ghost" className="ml-2 h-7" onClick={() => void staff.refetch()} data-testid="button-retry-staff">
              <RefreshCw className="mr-1 h-3 w-3" /> Retry
            </Button>
          </div>
        ) : !staff.data?.staff.length ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">Only Super Admins have access right now.</p>
        ) : (
          staff.data.staff.map((member) => (
            <div key={member.userId} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2" data-testid={`row-staff-${member.userId}`}>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{member.name}</p>
                <p className="truncate text-xs text-muted-foreground">{member.email}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {member.status !== "ACTIVE" && <Badge variant="outline" className="text-[10px]">Suspended</Badge>}
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate({ userId: member.userId })}
                  aria-label={`Remove access for ${member.email}`}
                  data-testid={`button-revoke-staff-${member.userId}`}
                >
                  <UserMinus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
