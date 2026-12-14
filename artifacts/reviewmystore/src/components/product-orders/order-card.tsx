import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListProductOrdersQueryKey,
  useRetryProductProvisioning,
  useResendProductOrderEmail,
  useUpdateProductFulfilment,
  type AdminProductOrder,
  type ProductFulfilmentInputFulfilmentStatus,
} from "@workspace/api-client-react";
import { AlertTriangle, ChevronDown, ExternalLink, Loader2, MailCheck, MailWarning, MailX, Pencil, RefreshCw, Save, Send, Truck } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { reviewUrl } from "@/components/managed-business/form-model";
import { apiErrorMessage, formatInr } from "@/pages/product-offer/offer-model";

export const FULFILMENT_STEPS: { value: ProductFulfilmentInputFulfilmentStatus; label: string }[] = [
  { value: "CONFIGURATION_PENDING", label: "Configuration pending" },
  { value: "CONFIGURING", label: "Configuring" },
  { value: "READY_TO_DELIVER", label: "Ready to deliver" },
  { value: "SHIPPED", label: "Shipped" },
  { value: "COMPLETED", label: "Completed" },
];

function paymentTone(s: string) {
  if (s === "PAID") return "border-success/30 bg-success/10 text-success";
  if (s === "FAILED" || s === "REFUNDED") return "border-destructive/30 bg-destructive/10 text-destructive";
  if (s === "REVIEW_REQUIRED") return "border-warning/40 bg-warning/15 text-foreground";
  return "border-primary/30 bg-primary/10 text-primary";
}

function provisionTone(s: string) {
  if (s === "READY") return "border-success/30 bg-success/10 text-success";
  if (s === "NEEDS_REVIEW") return "border-warning/40 bg-warning/15 text-foreground";
  return "border-border bg-muted text-muted-foreground";
}

function emailStatusLabel(order: AdminProductOrder) {
  switch (order.emailStatus) {
    case "SENT":
      return `Sent${order.emailSentAt ? ` · ${new Date(order.emailSentAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}`;
    case "BOUNCED":
      return "Bounced · use a customer-confirmed alternate address";
    case "SENDING":
      return "Sending";
    case "FAILED":
      return `Failed${order.emailErrorCode ? ` · ${order.emailErrorCode}` : ""}`;
    case "MISSING_EMAIL":
      return "Razorpay did not return an email";
    case "WAITING_FOR_SETUP":
      return "Waiting for campaign setup";
    case "WAITING_FOR_PAYMENT":
      return "Waiting for payment";
    default:
      return "Not sent for this older order";
  }
}

function Row({ k, v, testId }: { k: string; v: React.ReactNode; testId?: string }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="min-w-0 break-words text-foreground" data-testid={testId}>{v ?? <span className="text-muted-foreground">Not provided</span>}</dd>
    </div>
  );
}

export function OrderCard({ order, canManageStaff }: { order: AdminProductOrder; canManageStaff: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [fulfilment, setFulfilment] = useState(order.fulfilmentStatus);
  const [notes, setNotes] = useState(order.fulfilmentNotes);
  const [confirmSeparate, setConfirmSeparate] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState(
    order.emailRecipientOverride ?? order.paymentEmail ?? order.buyerEmail ?? "",
  );
  const [customerConfirmed, setCustomerConfirmed] = useState(false);
  const invalidate = () => qc.invalidateQueries({ queryKey: getListProductOrdersQueryKey() });

  useEffect(() => {
    setRecipientEmail(order.emailRecipientOverride ?? order.paymentEmail ?? order.buyerEmail ?? "");
  }, [order.id, order.emailRecipientOverride, order.paymentEmail, order.buyerEmail]);
  useEffect(() => {
    setCustomerConfirmed(false);
  }, [order.id, order.emailStatus]);

  const update = useUpdateProductFulfilment({
    mutation: {
      onSuccess: (o) => {
        setFulfilment(o.fulfilmentStatus);
        setNotes(o.fulfilmentNotes);
        toast({ title: "Fulfilment saved" });
        void invalidate();
      },
      onError: (e) => toast({ title: "Could not save", description: apiErrorMessage(e, "Try again."), variant: "destructive" }),
    },
  });
  const retry = useRetryProductProvisioning({
    mutation: {
      onSuccess: (o) => {
        toast({
          title: o.emailStatus === "SENT" ? "Campaign link emailed" : o.provisioningStatus === "READY" ? "Order checked" : "Checked again",
          description: o.emailErrorCode ?? o.issue ?? o.message,
        });
        void invalidate();
      },
      onError: (e) => toast({ title: "Retry failed", description: apiErrorMessage(e, "Try again."), variant: "destructive" }),
    },
  });
  const resendEmail = useResendProductOrderEmail({
    mutation: {
      onSuccess: (o) => {
        toast({
          title: o.emailStatus === "SENT" ? "Order email sent" : "Email attempt finished",
          description: o.emailErrorCode ?? `Current status: ${o.emailStatus.toLowerCase()}.`,
        });
        setCustomerConfirmed(false);
        void invalidate();
      },
      onError: (e) => toast({
        title: "Could not resend order email",
        description: apiErrorMessage(e, "Check the address and try again."),
        variant: "destructive",
      }),
    },
  });

  const b = order.businessDetails;
  const dirty = fulfilment !== order.fulfilmentStatus || notes !== order.fulfilmentNotes;
  const duplicatePlace = order.issue === "DUPLICATE_GOOGLE_PLACE";
  const paid = order.paymentStatus === "PAID";
  const canFulfil = paid && order.provisioningStatus === "READY";

  return (
    <li className="overflow-hidden rounded-2xl border border-card-border bg-card" data-testid={`row-order-${order.id}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="grid w-full gap-2 px-4 py-4 text-left transition hover:bg-muted/40 md:grid-cols-[1fr_auto] md:items-center md:px-5"
        data-testid={`button-toggle-order-${order.id}`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate font-semibold text-foreground">{b?.name ?? "Checkout details removed"}</p>
            {order.mode === "TEST" && <Badge variant="outline" className="border-warning/50 bg-warning/15 text-[10px]">TEST</Badge>}
            <Badge variant="outline" className={cn("text-[10px]", paymentTone(order.paymentStatus))} data-testid={`status-payment-${order.id}`}>{order.paymentStatus}</Badge>
            <Badge variant="outline" className={cn("text-[10px]", provisionTone(order.provisioningStatus))} data-testid={`status-provisioning-${order.id}`}>{order.provisioningStatus}</Badge>
            <Badge
              variant="outline"
              className="border-success/30 bg-success/10 text-[10px] text-success"
              data-testid={`badge-product-type-${order.id}`}
            >
              {order.productId === "NFC_STANDEE" ? "STANDEE" : "PDF"}
            </Badge>
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {order.productName} · {formatInr(order.amount)} · {new Date(order.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {order.paymentEmail ?? order.buyerEmail ?? (order.personalDataScrubbedAt ? "Buyer details removed" : "Checkout email pending")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-foreground" data-testid={`status-fulfilment-${order.id}`}>
            {FULFILMENT_STEPS.find((s) => s.value === order.fulfilmentStatus)?.label}
          </span>
          <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
        </div>
      </button>

      {open && (
        <div className="grid gap-6 border-t border-border px-4 py-5 md:px-5 lg:grid-cols-[1fr_1fr_20rem]">
          <section>
            <h4 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Business details</h4>
            {b ? (
              <dl className="mt-2 divide-y divide-border/60">
                <Row k="Name" v={b.name} />
                <Row k="Category" v={b.category} />
                <Row k="Phone" v={b.phone} />
                <Row
                  k="Buyer phone"
                  v={order.buyerPhone ?? (order.personalDataScrubbedAt ? "Removed by retention policy" : null)}
                  testId={`text-buyer-phone-${order.id}`}
                />
                <Row k="Address" v={b.address} />
                <Row k="Google place" v={b.googlePlaceId ? <code className="text-xs">{b.googlePlaceId}</code> : null} />
                <Row k="Website" v={b.website} />
                <Row k="WhatsApp" v={b.whatsappNumber} />
                <Row k="Instagram" v={b.instagramUrl} />
                <Row k="Facebook" v={b.facebookUrl} />
              </dl>
            ) : (
              <p className="mt-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
                Personal details were removed after the checkout retention period.
              </p>
            )}
          </section>
          <section className="space-y-5">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Order and payment</h4>
              <dl className="mt-2 divide-y divide-border/60">
                <Row
                  k="Short order ID"
                  v={<code className="text-sm font-semibold tracking-wide">{order.orderReference}</code>}
                  testId={`text-order-reference-${order.id}`}
                />
                <Row k="Internal order ID" v={<code className="text-xs">{order.id}</code>} />
                <Row
                  k="Checkout email"
                  v={order.paymentEmail ?? order.buyerEmail ?? (order.personalDataScrubbedAt ? "Removed by retention policy" : null)}
                  testId={`text-buyer-email-${order.id}`}
                />
                <Row k="Payment email" v={order.paymentEmail} />
                <Row k="Amount" v={`${formatInr(order.amount)}${order.shippingAmount ? ` incl. ${formatInr(order.shippingAmount)} shipping` : ""}`} />
                <Row k="Razorpay order" v={order.razorpayOrderId ? <code className="text-xs">{order.razorpayOrderId}</code> : null} />
                <Row k="Payment ID" v={order.paymentId ? <code className="text-xs">{order.paymentId}</code> : null} />
                <Row k="Message" v={order.message} />
                <Row
                  k="Campaign email"
                  v={<span className="inline-flex items-center gap-1.5" data-testid={`text-email-status-${order.id}`}>
                    {order.emailStatus === "SENT" ? <MailCheck className="h-3.5 w-3.5 text-success" /> :
                      order.emailStatus === "FAILED" || order.emailStatus === "MISSING_EMAIL" || order.emailStatus === "BOUNCED" ? <MailWarning className="h-3.5 w-3.5 text-warning" /> :
                        <MailX className="h-3.5 w-3.5" />}
                    {emailStatusLabel(order)}
                  </span>}
                />
              </dl>
            </div>
            {canFulfil && (
              <form
                className="space-y-3 rounded-xl border border-border bg-card p-3.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  resendEmail.mutate({
                    id: order.id,
                    data: { recipientEmail: recipientEmail.trim(), customerConfirmed: true },
                  });
                }}
                data-testid={`form-resend-order-email-${order.id}`}
              >
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Order email recovery</h4>
                  <p className="mt-1 text-xs text-muted-foreground">
                    The checkout email remains unchanged. Enter the address the customer confirmed, then resend the campaign link and QR PDF.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`email-recipient-${order.id}`} className="text-xs">Send to</Label>
                  <Input
                    id={`email-recipient-${order.id}`}
                    type="email"
                    maxLength={254}
                    required
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    className="bg-background"
                    data-testid={`input-order-email-recipient-${order.id}`}
                  />
                </div>
                <label className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                  <Checkbox
                    checked={customerConfirmed}
                    onCheckedChange={(checked) => setCustomerConfirmed(checked === true)}
                    className="mt-0.5"
                    data-testid={`checkbox-customer-email-confirmed-${order.id}`}
                  />
                  <span>The customer confirmed this address can receive the order email and QR PDF.</span>
                </label>
                <Button
                  type="submit"
                  size="sm"
                  className="w-full"
                  disabled={!recipientEmail.trim() || !customerConfirmed || resendEmail.isPending}
                  data-testid={`button-resend-order-email-${order.id}`}
                >
                  {resendEmail.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
                  {order.emailStatus === "BOUNCED" ? "Send to alternate address" : "Save address and resend"}
                </Button>
              </form>
            )}
            {order.shipping ? (
              <div className="rounded-xl border border-accent/30 bg-accent/[0.06] p-3.5" data-testid={`panel-shipping-${order.id}`}>
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-foreground"><Truck className="h-3.5 w-3.5" /> Ship to</h4>
                <p className="mt-2 text-sm text-foreground" data-testid={`text-shipping-order-reference-${order.id}`}>
                  Order ref: <strong className="font-mono tracking-wide">{order.orderReference}</strong><br />
                  {order.shipping.recipient} · {order.shipping.phone}<br />
                  {order.shipping.line1}{order.shipping.line2 ? `, ${order.shipping.line2}` : ""}<br />
                  {order.shipping.city}, {order.shipping.state} {order.shipping.postalCode}, India
                </p>
              </div>
            ) : order.productId === "NFC_STANDEE" && !order.personalDataScrubbedAt ? (
              <p className="text-sm text-destructive">Standee order without shipping details. Contact the buyer.</p>
            ) : null}
          </section>

          <section className="space-y-4 rounded-2xl bg-muted/50 p-4">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Provisioning</h4>
              {order.issue && (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs text-foreground" data-testid={`text-issue-${order.id}`}>
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" /> {order.issue}
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {order.businessId && (
                  <Button asChild size="sm" variant="outline">
                    <Link href="/admin/businesses" data-testid={`link-edit-business-${order.id}`}><Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit in managed businesses</Link>
                  </Button>
                )}
                {order.reviewPath && (
                  <Button asChild size="sm" variant="ghost">
                    <a href={reviewUrl(order.reviewPath)} target="_blank" rel="noreferrer" data-testid={`link-review-${order.id}`}><ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Review page</a>
                  </Button>
                )}
                {order.provisioningStatus !== "READY" && (
                  <Button size="sm" variant="outline" disabled={retry.isPending} onClick={() => retry.mutate({ id: order.id, data: { allowSeparateBusiness: false } })} data-testid={`button-retry-${order.id}`}>
                    {retry.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
                    Re-check payment and provisioning
                  </Button>
                )}
                {canFulfil && (order.emailStatus === "FAILED" || order.emailStatus === "MISSING_EMAIL") && (
                  <Button size="sm" variant="outline" disabled={retry.isPending} onClick={() => retry.mutate({ id: order.id, data: { allowSeparateBusiness: false } })} data-testid={`button-retry-email-${order.id}`}>
                    {retry.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
                    Retry campaign email
                  </Button>
                )}
                {duplicatePlace && canManageStaff && order.provisioningStatus !== "READY" && (
                  <Button size="sm" variant="destructive" disabled={retry.isPending} onClick={() => setConfirmSeparate(true)} data-testid={`button-separate-business-${order.id}`}>
                    Create separate business
                  </Button>
                )}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">Re-check only recaptures or re-reads payment and retries setup. It never charges the buyer.</p>
            </div>

            <form
              className="space-y-3 border-t border-border pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                update.mutate({ id: order.id, data: { fulfilmentStatus: fulfilment, fulfilmentNotes: notes.trim() } });
              }}
            >
              <h4 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Manual fulfilment</h4>
              <div className="space-y-1.5">
                <Label htmlFor={`fulfil-${order.id}`} className="text-xs">Status</Label>
                <Select value={fulfilment} onValueChange={(v) => setFulfilment(v as ProductFulfilmentInputFulfilmentStatus)} disabled={!canFulfil}>
                  <SelectTrigger id={`fulfil-${order.id}`} className="bg-card" data-testid={`select-fulfilment-${order.id}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FULFILMENT_STEPS.filter((s) => order.productId === "NFC_STANDEE" || s.value !== "SHIPPED").map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`notes-${order.id}`} className="text-xs">Team notes</Label>
                <Textarea id={`notes-${order.id}`} value={notes} maxLength={2000} rows={3} onChange={(e) => setNotes(e.target.value)} className="bg-card" placeholder="Order update sent, courier AWB..." data-testid={`input-notes-${order.id}`} />
              </div>
              <Button type="submit" size="sm" className="w-full" disabled={!dirty || update.isPending || !canFulfil} data-testid={`button-save-fulfilment-${order.id}`}>
                {update.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />} Save fulfilment
              </Button>
              {!canFulfil && (
                <p className="text-[11px] text-muted-foreground" data-testid={`text-fulfilment-locked-${order.id}`}>
                  {paid ? "Fulfilment unlocks once provisioning is READY. Re-check or fix the business first." : "Fulfilment unlocks once payment is PAID and provisioning is READY."}
                </p>
              )}
            </form>
          </section>
        </div>
      )}

      <AlertDialog open={confirmSeparate} onOpenChange={setConfirmSeparate}>
        <AlertDialogContent data-testid={`dialog-separate-${order.id}`}>
          <AlertDialogHeader>
            <AlertDialogTitle>Create a separate business for this place?</AlertDialogTitle>
            <AlertDialogDescription>
              This Google place already belongs to an existing business. Continuing creates a brand-new, separate business and campaign for this order. It will not link to or change the existing business. Only do this after confirming with the buyer that it is a different shop or owner.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => retry.mutate({ id: order.id, data: { allowSeparateBusiness: true } })}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid={`button-confirm-separate-${order.id}`}
            >
              Create separate business
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
