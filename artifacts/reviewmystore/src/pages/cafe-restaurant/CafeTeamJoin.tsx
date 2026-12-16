import { useEffect } from "react";
import { useParams, useLocation } from "wouter";
import { useAuth } from "@clerk/react";
import { ArrowRight, Coffee, LoaderCircle, ShieldCheck, Users } from "lucide-react";
import {
  getGetPublicCafeRestaurantInvitationQueryKey,
  useAcceptCafeRestaurantInvitation,
  useGetPublicCafeRestaurantInvitation,
} from "@workspace/api-client-react";
import { clearCafeInvitationToken } from "@/auth/team-invitation-token";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import "@/pages/cafe-restaurant/cafe-restaurant.css";

export default function CafeTeamJoin() {
  const { token = "" } = useParams<{ token: string }>();
  const [, setLocation] = useLocation();
  const { isLoaded, isSignedIn } = useAuth();
  const { toast } = useToast();
  const invitationQuery = useGetPublicCafeRestaurantInvitation(token, {
    query: { enabled: !!token, queryKey: getGetPublicCafeRestaurantInvitationQueryKey(token) },
  });
  const invitation = invitationQuery.data;
  useEffect(() => {
    if (invitationQuery.isError) {
      clearCafeInvitationToken(window.sessionStorage);
    }
  }, [invitationQuery.isError]);
  const acceptInvitation = useAcceptCafeRestaurantInvitation({
    mutation: {
      onSuccess: (result) => {
        clearCafeInvitationToken(window.sessionStorage);
        toast({ title: "You’re in", description: "Your Cafe workspace is ready." });
        setLocation(`/cafe-restaurant/${result.profileId || invitation?.profileId}`);
      },
      onError: (error) => toast({ title: "Invitation could not be accepted", description: error.message, variant: "destructive" }),
    },
  });

  const goToSignIn = () => {
    const currentPath = window.location.pathname;
    setLocation(`/sign-in?redirect_url=${encodeURIComponent(currentPath)}`);
  };
  const goToSignUp = () => {
    const currentPath = window.location.pathname;
    setLocation(
      `/sign-up?cafe_invite=${encodeURIComponent(token)}&redirect_url=${encodeURIComponent(currentPath)}`,
    );
  };

  return (
    <main className="cafe-page cafe-soft-grid flex min-h-[100dvh] items-center justify-center bg-[#f4f3ec] px-4 py-8">
      <section className="cafe-enter w-full max-w-lg overflow-hidden rounded-[1.7rem] border border-[#d7e0d6] bg-[#fbfaf5] shadow-[0_28px_70px_-45px_rgba(38,59,58,.48)]">
        <div className="relative overflow-hidden bg-[#e4ece2] px-7 pb-7 pt-8 sm:px-9">
          <div className="absolute -right-10 -top-14 h-44 w-44 rounded-full border border-[#cddbcf] opacity-70" />
          <div className="absolute -right-2 -top-6 h-28 w-28 rounded-full border border-[#cddbcf] opacity-70" />
          <div className="relative">
            <a href="/" className="mb-8 inline-flex items-center gap-2 text-xs font-bold tracking-tight text-[#304c45]" data-testid="link-cafe-join-brand">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#36564e] text-[#f4f3ec]">5</span> 5-STAR.AI
            </a>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fbfaf5] text-[#527a70] shadow-sm"><Coffee className="h-5 w-5" /></div>
            <p className="mt-5 text-[10px] font-bold uppercase tracking-[.2em] text-[#778c80]">A seat is saved for you</p>
            <h1 className="cafe-display mt-2 text-4xl font-medium leading-tight text-[#263b3a]">Join the Cafe team</h1>
          </div>
        </div>
        <div className="px-7 py-7 sm:px-9 sm:py-8">
          {invitationQuery.isLoading ? (
            <div className="space-y-4" role="status" aria-label="Loading invitation">
              <div className="h-16 animate-pulse rounded-xl bg-[#edf0e9]" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-[#edf0e9]" />
              <div className="h-11 animate-pulse rounded-lg bg-[#edf0e9]" />
            </div>
          ) : invitationQuery.isError || !invitation ? (
            <div className="py-2 text-center" role="alert">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f5e8df] text-[#a36553]"><ShieldCheck className="h-5 w-5" /></div>
              <h2 className="cafe-display mt-4 text-2xl font-medium">This invitation is unavailable</h2>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#71827b]">The link may have expired or been withdrawn. Ask the Cafe owner to send a fresh invitation.</p>
              <Button variant="outline" className="mt-5 border-[#cbd8cd]" onClick={() => invitationQuery.refetch()} data-testid="button-retry-cafe-invitation">Try again</Button>
            </div>
          ) : (
            <>
              <p className="text-sm leading-6 text-[#71827b]">You’ve been invited to join a dedicated workspace for</p>
              <div className="mt-4 flex items-center gap-3 rounded-xl border border-[#dce4d9] bg-[#f3f5ee] p-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e1eae0] text-[#527a70]"><Users className="h-5 w-5" /></span>
                <div className="min-w-0"><h2 className="truncate text-base font-semibold text-[#263b3a]" data-testid="text-invitation-cafe-name">{invitation.cafeName}</h2><p className="truncate text-xs text-[#87968d]" data-testid="text-invitation-organization">{invitation.organizationName}</p></div>
              </div>
              {invitation.invitedName && <p className="mt-4 text-sm text-[#536b61]">For <strong>{invitation.invitedName}</strong></p>}
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-[#71827b]">
                <span className="rounded-full bg-[#e7eee5] px-3 py-1.5 font-semibold text-[#557168]" data-testid="status-invitation-permission">{invitation.permission === "MANAGE" ? "Cafe manager" : "View-only access"}</span>
                <span>Invited to {invitation.email}</span>
              </div>
              <p className="mt-4 text-xs text-[#87968d]">Invitation expires {new Date(invitation.expiresAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}.</p>
              {!isLoaded ? (
                <Button disabled className="mt-6 h-11 w-full bg-[#36564e] text-[#fbfaf5]" data-testid="button-cafe-invitation-auth-loading"><LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> Checking sign in…</Button>
              ) : isSignedIn ? (
                <Button onClick={() => acceptInvitation.mutate({ data: { token } })} disabled={acceptInvitation.isPending} className="mt-6 h-11 w-full bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]" data-testid="button-accept-cafe-invitation">
                  {acceptInvitation.isPending ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <>Accept invitation <ArrowRight className="ml-2 h-4 w-4" /></>}
                </Button>
              ) : (
                <div className="mt-6 space-y-3">
                  <Button onClick={goToSignIn} className="h-11 w-full bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]" data-testid="button-sign-in-to-accept-cafe-invitation">
                    Sign in to accept <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                  <Button onClick={goToSignUp} variant="outline" className="h-11 w-full border-[#cbd8cd] text-[#36564e]" data-testid="button-sign-up-to-accept-cafe-invitation">
                    Create account
                  </Button>
                </div>
              )}
              <p className="mt-4 text-center text-[11px] leading-5 text-[#87968d]">This access is limited to the invited Cafe workspace.</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
