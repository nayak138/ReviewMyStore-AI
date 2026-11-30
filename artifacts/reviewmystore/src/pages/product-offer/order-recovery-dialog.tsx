import { useState } from "react";
import {
  useRequestProductOrderRecovery,
  useVerifyProductOrderRecovery,
  type ProductOrderRecoveryOrder,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiErrorMessage, formatInr } from "./offer-model";

interface OrderRecoveryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectOrder: (order: ProductOrderRecoveryOrder) => boolean;
}

function recoveryError(error: unknown, fallback: string): string {
  const message = apiErrorMessage(error, fallback);
  return message.length > 180 ? fallback : message;
}

export function OrderRecoveryDialog({ open, onOpenChange, onSelectOrder }: OrderRecoveryDialogProps) {
  const request = useRequestProductOrderRecovery();
  const verify = useVerifyProductOrderRecovery();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [orders, setOrders] = useState<ProductOrderRecoveryOrder[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setEmail("");
    setCode("");
    setChallengeId(null);
    setOrders(null);
    setMessage(null);
    setError(null);
  };
  const changeOpen = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };
  const requestCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const result = await request.mutateAsync({ data: { email: email.trim() } });
      setChallengeId(result.challengeId);
      setMessage(result.message);
    } catch (err) {
      setError(recoveryError(err, "We could not send a code just now. Check your connection and try again."));
    }
  };
  const verifyCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!challengeId) return;
    setError(null);
    try {
      const result = await verify.mutateAsync({ challengeId, data: { code } });
      setOrders(result.orders);
      setMessage(null);
    } catch (err) {
      setError(recoveryError(err, "That code could not be verified. Request a new code and try again."));
    }
  };
  const chooseOrder = (order: ProductOrderRecoveryOrder) => {
    if (!onSelectOrder(order)) {
      setError("Temporary browser storage is unavailable. Allow site storage before continuing.");
      return;
    }
    changeOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent data-testid="dialog-order-recovery">
        <DialogHeader>
          <DialogTitle>Recover an order</DialogTitle>
          <DialogDescription>
            Verify the email used at checkout. Order details appear only after you enter the code sent to that address.
          </DialogDescription>
        </DialogHeader>

        {!challengeId && (
          <form onSubmit={(event) => void requestCode(event)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="recovery-email">Checkout email</Label>
              <Input
                id="recovery-email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                data-testid="input-recovery-email"
              />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              If eligible orders match, we’ll email a one-time code. This does not reveal whether an order exists.
            </p>
            {error && <p role="alert" className="text-sm text-destructive" data-testid="text-recovery-error">{error}</p>}
            <Button type="submit" className="w-full" disabled={request.isPending} data-testid="button-request-recovery-code">
              {request.isPending ? "Sending code…" : "Email me a code"}
            </Button>
          </form>
        )}

        {challengeId && orders === null && (
          <form onSubmit={(event) => void verifyCode(event)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="recovery-code">Six-digit code</Label>
              <Input
                id="recovery-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                data-testid="input-recovery-code"
              />
            </div>
            {message && <p role="status" className="text-sm text-muted-foreground" data-testid="text-recovery-code-sent">{message}</p>}
            {error && <p role="alert" className="text-sm text-destructive" data-testid="text-recovery-error">{error}</p>}
            <Button type="submit" className="w-full" disabled={verify.isPending || code.length !== 6} data-testid="button-verify-recovery-code">
              {verify.isPending ? "Checking code…" : "Verify and find orders"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setChallengeId(null);
                setCode("");
                setMessage(null);
                setError(null);
              }}
              data-testid="button-request-another-recovery-code"
            >
              Use another email or request a new code
            </Button>
          </form>
        )}

        {orders !== null && (
          <div className="space-y-3" data-testid="list-recovered-orders">
            {orders.length === 0 ? (
              <p className="rounded-lg border border-border bg-muted/30 p-4 text-sm leading-relaxed text-muted-foreground" data-testid="text-no-recovered-orders">
                No eligible unpaid order was found for this email. If you paid, do not pay again; check your order email or contact support.
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">Choose the order you want to continue.</p>
                {orders.map((order) => (
                  <Button
                    key={order.id}
                    type="button"
                    variant="outline"
                    className="h-auto w-full justify-between gap-3 whitespace-normal p-4 text-left"
                    onClick={() => chooseOrder(order)}
                    data-testid={`button-recovered-order-${order.id}`}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-foreground">{order.productName}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {order.paymentStatus === "FAILED" ? "Payment not completed" : "Payment pending"} · {new Date(order.createdAt).toLocaleDateString()}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-foreground">
                      {formatInr(order.amount)}
                    </span>
                  </Button>
                ))}
              </>
            )}
            {error && <p role="alert" className="text-sm text-destructive" data-testid="text-recovery-error">{error}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
