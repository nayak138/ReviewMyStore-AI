import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductAffordabilityOffer, ProductOfferItem } from "@workspace/api-client-react";
import { CheckoutDialog } from "./checkout-dialog";
import { emptyDraft, FALLBACK_PRODUCTS } from "./offer-model";

const mocks = vi.hoisted(() => ({
  place: {
    placeId: "place-123",
    name: "Sharma Sweets",
    category: "Sweet shop",
    formattedAddress: "Jaipur",
    phone: null,
    website: null,
    latitude: 26.9,
    longitude: 75.8,
    rating: 4.6,
    userRatingCount: 812,
    photoName: null,
  },
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetPlaceDetailsQueryKey: (placeId: string) => ["place", placeId],
  useGetPlaceDetails: (placeId: string) => ({
    data: placeId ? mocks.place : undefined,
    isFetching: false,
    isError: false,
  }),
}));

vi.mock("@/components/business-search", () => ({
  BusinessSearch: ({ onSelect }: { onSelect: (suggestion: { placeId: string }) => void }) => (
    <button type="button" onClick={() => onSelect({ placeId: "place-123" })}>
      Select Google business
    </button>
  ),
}));

const products = FALLBACK_PRODUCTS as ProductOfferItem[];

function Harness({
  product,
  affordabilityOffer,
}: {
  product: ProductOfferItem;
  affordabilityOffer?: ProductAffordabilityOffer | null;
}) {
  const [draft, setDraft] = useState(emptyDraft());
  return (
    <CheckoutDialog
      open
      onOpenChange={vi.fn()}
      product={product}
      affordabilityOffer={affordabilityOffer}
      draft={draft}
      setDraft={setDraft}
      errors={{}}
      submitting={false}
      submitLabel="Pay Now"
      submitError={null}
      checkoutEnabled
      onSubmit={vi.fn()}
    />
  );
}

async function loadGoogleBusiness(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Select Google business" }));
  await screen.findByTestId("step-business");
}

describe("product offer checkout steps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requires a Google Places selection, then separates optional business fields from buyer payment details", async () => {
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "NFC_STANDEE")!} />);

    expect(screen.queryByText(/enter details manually/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("button-next")).not.toBeInTheDocument();
    await loadGoogleBusiness(user);

    expect(screen.getByTestId("button-next")).toBeEnabled();
    expect(screen.queryByLabelText(/buyer email/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("Optional")).toHaveLength(8);

    await user.clear(screen.getByTestId("input-name"));
    await user.clear(screen.getByTestId("input-category"));
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");

    expect(screen.getByLabelText(/buyer email/i)).toBeRequired();
    expect(screen.getByLabelText(/buyer phone number/i)).toBeRequired();
    expect(screen.getByTestId("text-delivery-address-note")).toHaveTextContent(
      "Fill Up your Delivery Address on the Next Razorpay Page",
    );
    expect(screen.getByTestId("checkbox-accept-terms")).toBeInTheDocument();
    expect(screen.getByTestId("checkbox-accept-terms").parentElement).toHaveTextContent(
      "if my personalized QR has not yet been printed on the standee, I am entitled to a refund",
    );
    expect(screen.getByTestId("checkbox-accept-terms").parentElement).toHaveTextContent(
      "No refund is available after printing",
    );
    expect(screen.getByTestId("button-pay")).toHaveTextContent("Pay Now");
    expect(screen.getByTestId("button-pay")).toHaveTextContent("1,499");
  });

  it("does not show the delivery-address banner for the QR PDF", async () => {
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "QR_PDF")!} />);

    await loadGoogleBusiness(user);
    await user.click(screen.getByTestId("button-next"));
    await waitFor(() => expect(screen.getByTestId("step-buyer")).toBeInTheDocument());

    expect(screen.queryByTestId("text-delivery-address-note")).not.toBeInTheDocument();
    expect(screen.getByTestId("checkbox-accept-terms").parentElement).toHaveTextContent(
      "the digital QR PDF is not refundable after delivery",
    );
  });

  it("shows the discounted amount on a vibrant Pay Now button with an eligibility disclosure", async () => {
    const user = userEvent.setup();
    render(
      <Harness
        product={products.find((p) => p.id === "NFC_STANDEE")!}
        affordabilityOffer={{ offerId: "offer_test", discountAmount: 20_000 }}
      />,
    );

    await loadGoogleBusiness(user);
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");

    const payButton = screen.getByTestId("button-pay");
    expect(payButton).toHaveTextContent("Pay Now — ₹1,299");
    expect(payButton).toHaveClass("bg-emerald-400");
    expect(screen.getByTestId("banner-checkout-discount")).toHaveTextContent(
      "Flat ₹200 extra Discount at Checkout",
    );
    expect(screen.getByTestId("banner-checkout-discount")).toHaveTextContent(
      "otherwise ₹1,499 applies",
    );
  });
});
