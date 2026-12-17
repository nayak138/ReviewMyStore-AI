import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductAffordabilityOffer, ProductOfferItem } from "@workspace/api-client-react";
import { CheckoutDialog } from "./checkout-dialog";
import { emptyDraft, FALLBACK_PRODUCTS, validateDraft, type FieldErrors } from "./offer-model";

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
  externalErrors,
  externalValidationSeq,
  onClearError,
  onSubmit,
}: {
  product: ProductOfferItem;
  affordabilityOffer?: ProductAffordabilityOffer | null;
  externalErrors?: FieldErrors;
  externalValidationSeq?: number;
  onClearError?: (field: string) => void;
  onSubmit?: (accepted: boolean) => void;
}) {
  const [draft, setDraft] = useState(emptyDraft());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [validationSeq, setValidationSeq] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleClearError = (field: string) => {
    onClearError?.(field);
    setErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      if (Object.keys(next).length === 0) setSubmitError(null);
      return next;
    });
  };

  const handleSubmit = (accepted: boolean) => {
    if (onSubmit) {
      onSubmit(accepted);
      return;
    }
    const result = validateDraft(draft);
    const nextErrors = { ...result.errors };
    if (!accepted) nextErrors.acceptedTerms = "Please accept the terms to continue";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setValidationSeq((s) => s + 1);
      setSubmitError("Please fix the highlighted fields.");
    } else {
      setSubmitError(null);
    }
  };

  return (
    <>
      <CheckoutDialog
        open
        onOpenChange={vi.fn()}
        product={product}
        affordabilityOffer={affordabilityOffer}
        draft={draft}
        setDraft={setDraft}
        errors={externalErrors ?? errors}
        onClearError={handleClearError}
        validationSeq={externalValidationSeq ?? validationSeq}
        submitting={false}
        submitLabel="Pay Now"
        submitError={submitError}
        checkoutEnabled
        onSubmit={handleSubmit}
      />
      <output data-testid="draft-profile" hidden>
        {JSON.stringify({
          businessCategory: draft.business.businessCategory,
          businessSubcategory: draft.business.businessSubcategory,
          productKeywords: draft.business.productKeywords,
          experienceKeywords: draft.business.experienceKeywords,
        })}
      </output>
    </>
  );
}

async function loadGoogleBusiness(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Select Google business" }));
  await screen.findByTestId("step-business");
}

async function chooseProfile(
  user: ReturnType<typeof userEvent.setup>,
  category = "Food and Beverage",
  subcategory?: string,
) {
  await user.click(screen.getByTestId("select-business-category"));
  await user.click(await screen.findByRole("option", { name: category }));
  if (subcategory) {
    await user.click(screen.getByTestId("select-business-subcategory"));
    await user.click(await screen.findByRole("option", { name: subcategory }));
  }
}

describe("product offer checkout steps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(mocks.place, {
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
    });
  });

  it("shows the Google address read-only, keeps editable contacts, and separates payment details", async () => {
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "NFC_STANDEE")!} />);

    expect(screen.queryByText(/enter details manually/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("button-next")).not.toBeInTheDocument();
    await loadGoogleBusiness(user);

    expect(screen.getByTestId("button-next")).toBeEnabled();
    expect(screen.queryByLabelText(/buyer email/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("Optional")).toHaveLength(6);
    expect(screen.getByTestId("text-google-address")).toHaveTextContent("Jaipur");
    expect(screen.queryByLabelText(/business address/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("button-change-place")).toHaveTextContent("Choose a different listing");
    expect(screen.queryByTestId("input-category")).not.toBeInTheDocument();

    await user.clear(screen.getByTestId("input-name"));
    await chooseProfile(user, "Food and Beverage", "Cafe");
    expect(screen.queryByTestId("section-suggested-keywords")).not.toBeInTheDocument();
    expect(screen.queryByText("Product or service")).not.toBeInTheDocument();
    expect(screen.queryByText("Experience", { exact: true })).not.toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId("draft-profile").textContent ?? "{}")).toMatchObject({
      businessCategory: "Food and Beverage",
      businessSubcategory: "Cafe",
      productKeywords: expect.arrayContaining(["Espresso", "Cappuccino"]),
      experienceKeywords: expect.arrayContaining(["Drink taste", "Seating comfort"]),
    });
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");

    expect(screen.getByLabelText(/buyer email/i)).toBeRequired();
    expect(screen.getByLabelText(/buyer phone number/i)).toBeRequired();
    expect(screen.getByTestId("text-delivery-address-note")).toHaveTextContent(
      "Fill Up your Delivery Address on the Next Razorpay Page",
    );
    expect(screen.getByTestId("checkbox-accept-terms")).toBeInTheDocument();
    expect(screen.getByTestId("checkbox-accept-terms").parentElement).toHaveTextContent(
      "I agree to Terms of Service",
    );
    expect(screen.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
    expect(screen.getByTestId("checkbox-accept-terms").parentElement).not.toHaveTextContent(/refund/i);
    expect(screen.getByTestId("button-pay")).toHaveTextContent("Pay Now");
    expect(screen.getByTestId("button-pay")).toHaveTextContent("1,499");
  });

  it("allows contact edits and keeps them when navigating between onboarding steps", async () => {
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "QR_PDF")!} />);
    await loadGoogleBusiness(user);
    await chooseProfile(user, "Food and Beverage", "Cafe");
    await user.type(screen.getByTestId("input-phone"), "+919876543210");
    await user.type(screen.getByTestId("input-website"), "https://example.com");
    await user.type(screen.getByTestId("input-whatsappNumber"), "+919876543210");
    await user.type(screen.getByTestId("input-instagramUrl"), "https://instagram.com/cafe");
    await user.type(screen.getByTestId("input-facebookUrl"), "https://facebook.com/cafe");
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");
    await user.click(screen.getByTestId("button-back-business"));
    expect(screen.getByTestId("input-phone")).toHaveValue("+919876543210");
    expect(screen.getByTestId("input-website")).toHaveValue("https://example.com");
    expect(screen.getByTestId("input-whatsappNumber")).toHaveValue("+919876543210");
    expect(screen.getByTestId("input-instagramUrl")).toHaveValue("https://instagram.com/cafe");
    expect(screen.getByTestId("input-facebookUrl")).toHaveValue("https://facebook.com/cafe");
  });

  it("requires a selected listing with an address and gives a clear reselect action", async () => {
    mocks.place.formattedAddress = null;
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "QR_PDF")!} />);
    await loadGoogleBusiness(user);
    await chooseProfile(user, "Food and Beverage", "Cafe");
    expect(screen.getByTestId("text-missing-google-address")).toHaveTextContent("Choose a different Google listing");
    await user.click(screen.getByTestId("button-next"));
    expect(screen.getByTestId("error-google-address")).toBeInTheDocument();
    expect(screen.getByTestId("step-business")).toBeInTheDocument();
    await user.click(screen.getByTestId("button-change-place"));
    expect(screen.getByTestId("step-lookup")).toBeInTheDocument();
  });

  it("requires a category and a subcategory that belongs to it", async () => {
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "QR_PDF")!} />);
    await loadGoogleBusiness(user);
    await user.click(screen.getByTestId("button-next"));
    expect(screen.getByTestId("step-business")).toBeInTheDocument();
    expect(screen.getByTestId(/error-.*businessCategory/)).toHaveTextContent("Choose a business category");

    await chooseProfile(user, "Food and Beverage");
    await user.click(screen.getByTestId("button-next"));
    expect(screen.getByTestId("step-business")).toBeInTheDocument();
    expect(screen.getByTestId(/error-.*businessSubcategory/)).toHaveTextContent("Choose a subcategory");

    await user.click(screen.getByTestId("select-business-subcategory"));
    await user.click(await screen.findByRole("option", { name: "Cafe" }));
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");
  });

  it("does not show the shipping-address banner for the QR PDF", async () => {
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "QR_PDF")!} />);

    await loadGoogleBusiness(user);
    await chooseProfile(user, "Food and Beverage", "Cafe");
    await user.click(screen.getByTestId("button-next"));
    await waitFor(() => expect(screen.getByTestId("step-buyer")).toBeInTheDocument());

    expect(screen.queryByTestId("text-delivery-address-note")).not.toBeInTheDocument();
    expect(screen.getByTestId("checkbox-accept-terms").parentElement).toHaveTextContent(
      "I agree to Terms of Service",
    );
    expect(screen.getByTestId("checkbox-accept-terms").parentElement).not.toHaveTextContent(/refund/i);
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
    await chooseProfile(user, "Food and Beverage", "Cafe");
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

  it("clears preset keywords when switching to Other and allows checkout without a subcategory", async () => {
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "QR_PDF")!} />);
    await loadGoogleBusiness(user);
    await chooseProfile(user, "Food and Beverage", "Cafe");
    await chooseProfile(user, "Other");
    expect(screen.queryByTestId("select-business-subcategory")).not.toBeInTheDocument();
    expect(screen.queryByTestId("section-suggested-keywords")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-other-no-subcategory")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-other-keywords")).not.toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId("draft-profile").textContent ?? "{}")).toMatchObject({
      businessCategory: "Other",
      businessSubcategory: "",
      productKeywords: [],
      experienceKeywords: [],
    });
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");
  });

  it("catches populated invalid optional fields on Step 1, focuses and scrolls to the first error, and clears errors live on edit", async () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    const user = userEvent.setup();
    render(<Harness product={products.find((p) => p.id === "QR_PDF")!} />);
    await loadGoogleBusiness(user);
    await chooseProfile(user, "Food and Beverage", "Cafe");

    await user.type(screen.getByTestId("input-whatsappNumber"), "12345");
    await user.type(screen.getByTestId("input-instagramUrl"), "https://evil.example/shop");
    await user.click(screen.getByTestId("button-next"));

    expect(screen.getByTestId("step-business")).toBeInTheDocument();
    expect(screen.queryByTestId("step-buyer")).not.toBeInTheDocument();
    expect(screen.getByTestId(/error-.*whatsappNumber/)).toHaveTextContent(/10-digit Indian mobile/i);
    expect(screen.getByTestId(/error-.*instagramUrl/)).toHaveTextContent(/instagram\.com/i);
    await waitFor(() => {
      expect(screen.getByTestId("input-whatsappNumber")).toHaveFocus();
      expect(scrollIntoView).toHaveBeenCalled();
    });

    // Fixing WhatsApp with a 10-digit Indian number clears its error immediately.
    await user.clear(screen.getByTestId("input-whatsappNumber"));
    await user.type(screen.getByTestId("input-whatsappNumber"), "98290 12345");
    expect(screen.queryByTestId(/error-.*whatsappNumber/)).not.toBeInTheDocument();

    // Clearing optional Instagram also clears its error and allows advancing.
    await user.clear(screen.getByTestId("input-instagramUrl"));
    expect(screen.queryByTestId(/error-.*instagramUrl/)).not.toBeInTheDocument();

    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");
  });

  it("returns from Step 2 to Step 1 on a Step 1 error while preserving entered buyer and business details", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Harness product={products.find((p) => p.id === "NFC_STANDEE")!} />,
    );
    await loadGoogleBusiness(user);
    await chooseProfile(user, "Food and Beverage", "Cafe");
    await user.type(screen.getByTestId("input-whatsappNumber"), "9829012345");
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");

    await user.type(screen.getByTestId("input-buyerEmail"), "buyer@example.com");
    await user.type(screen.getByTestId("input-buyerPhone"), "9876543210");

    // Simulate a Step 2 submit surfacing a Step 1 error (defensive safeguard).
    rerender(
      <Harness
        product={products.find((p) => p.id === "NFC_STANDEE")!}
        externalErrors={{ whatsappNumber: "Enter a 10-digit Indian mobile number or international format like +91 98290 12345" }}
        externalValidationSeq={1}
      />,
    );

    await screen.findByTestId("step-business");
    expect(screen.getByTestId("input-whatsappNumber")).toHaveValue("9829012345");
    expect(screen.getByTestId(/error-.*whatsappNumber/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("input-whatsappNumber")).toHaveFocus());

    // Return to Step 2 and verify buyer email/phone were preserved.
    rerender(
      <Harness
        product={products.find((p) => p.id === "NFC_STANDEE")!}
        externalErrors={{}}
        externalValidationSeq={1}
      />,
    );
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");
    expect(screen.getByTestId("input-buyerEmail")).toHaveValue("buyer@example.com");
    expect(screen.getByTestId("input-buyerPhone")).toHaveValue("9876543210");
  });

  it("shows field-specific Step 2 email/phone errors, focuses first invalid field, and clears live on edit", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const user = userEvent.setup();
    render(
      <Harness
        product={products.find((p) => p.id === "QR_PDF")!}
        affordabilityOffer={{ offerId: "offer_test", discountAmount: 20_000 }}
      />,
    );
    await loadGoogleBusiness(user);
    await chooseProfile(user, "Food and Beverage", "Cafe");
    await user.click(screen.getByTestId("button-next"));
    await screen.findByTestId("step-buyer");

    expect(screen.getByTestId("button-pay")).toHaveTextContent("Pay Now — ₹799");
    await user.type(screen.getByTestId("input-buyerEmail"), "bad..email@example.com");
    await user.type(screen.getByTestId("input-buyerPhone"), "123");
    await user.click(screen.getByTestId("button-pay"));

    expect(screen.getByTestId(/error-.*buyerEmail/)).toHaveTextContent("Enter a valid email address");
    expect(screen.getByTestId(/error-.*buyerPhone/)).toHaveTextContent("7 to 15 digits");
    expect(screen.getByTestId("error-acceptedTerms")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("input-buyerEmail")).toHaveFocus());

    await user.clear(screen.getByTestId("input-buyerEmail"));
    await user.type(screen.getByTestId("input-buyerEmail"), "owner@sharmasweets.in");
    expect(screen.queryByTestId(/error-.*buyerEmail/)).not.toBeInTheDocument();

    await user.clear(screen.getByTestId("input-buyerPhone"));
    await user.type(screen.getByTestId("input-buyerPhone"), "(+91) 98765–43210");
    expect(screen.queryByTestId(/error-.*buyerPhone/)).not.toBeInTheDocument();

    await user.click(screen.getByTestId("checkbox-accept-terms"));
    expect(screen.queryByTestId("error-acceptedTerms")).not.toBeInTheDocument();
  });
});
