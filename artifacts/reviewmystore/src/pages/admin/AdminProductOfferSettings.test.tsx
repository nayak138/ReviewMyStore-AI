import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminProductOfferSettings } from "./AdminProductOfferSettings";

const mockState = vi.hoisted(() => ({
  settings: { flashSaleEndsAt: null as string | null, updatedAt: null as string | null },
  mutate: vi.fn(),
  setQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetAdminProductOfferSettingsQueryKey: () => ["admin-product-offer-settings"],
  getGetProductOfferQueryKey: () => ["product-offer"],
  useGetAdminProductOfferSettings: () => ({
    data: mockState.settings,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useUpdateAdminProductOfferSettings: () => ({ mutate: mockState.mutate, isPending: false }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    setQueryData: mockState.setQueryData,
    invalidateQueries: mockState.invalidateQueries,
  }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mockState.toast }) }));

describe("AdminProductOfferSettings", () => {
  beforeEach(() => {
    mockState.settings = { flashSaleEndsAt: null, updatedAt: null };
    mockState.mutate.mockReset();
    mockState.setQueryData.mockReset();
    mockState.invalidateQueries.mockReset();
    mockState.toast.mockReset();
  });

  afterEach(cleanup);

  it("saves an administrator-selected deadline to the server", () => {
    render(<AdminProductOfferSettings />);
    const input = screen.getByTestId("input-flash-sale-deadline");
    fireEvent.change(input, { target: { value: "2030-04-05T06:07" } });
    fireEvent.click(screen.getByTestId("button-save-flash-sale-deadline"));

    expect(mockState.mutate).toHaveBeenCalledWith(
      { data: { flashSaleEndsAt: new Date("2030-04-05T06:07").toISOString() } },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
  });

  it("lets an administrator clear the deadline to hide the banner", () => {
    mockState.settings = { flashSaleEndsAt: "2030-04-05T06:07:00.000Z", updatedAt: null };
    render(<AdminProductOfferSettings />);
    fireEvent.click(screen.getByTestId("button-clear-flash-sale-deadline"));
    expect(mockState.mutate).toHaveBeenCalledWith(
      { data: { flashSaleEndsAt: null } },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
  });
});
