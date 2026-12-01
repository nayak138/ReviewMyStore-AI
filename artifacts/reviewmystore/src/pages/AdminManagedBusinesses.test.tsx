import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminManagedBusinesses from "./AdminManagedBusinesses";

const m = vi.hoisted(() => ({
  access: { canManageBusinesses: true, canManageStaff: false } as { canManageBusinesses: boolean; canManageStaff: boolean },
  createMutate: vi.fn(),
  updateMutate: vi.fn(),
  createOpts: {} as { onSuccess?: (d: unknown) => void; onError?: (e: unknown) => void },
  list: { businesses: [] as unknown[], total: 0, pageSize: 20 },
  detail: null as unknown,
}));

vi.mock("@clerk/react", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: true }) }));
vi.mock("@/components/layout/app-layout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/business-search", () => ({ BusinessSearch: () => <input aria-label="place search" /> }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

vi.mock("@workspace/api-client-react", () => ({
  getGetManagedBusinessAccessQueryKey: () => ["access"],
  getListManagedBusinessesQueryKey: (p?: unknown) => ["list", p],
  getGetManagedBusinessQueryKey: (id: string) => ["detail", id],
  getGetPlaceDetailsQueryKey: (id: string) => ["place", id],
  getGetAdminPortalQueryKey: () => ["portal"],
  getListPlatformBusinessStaffQueryKey: () => ["staff"],
  downloadManagedBusinessQr: vi.fn(),
  useGetManagedBusinessAccess: () => ({ data: m.access, isLoading: false, isError: false }),
  useListManagedBusinesses: () => ({ data: m.list, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useGetManagedBusiness: () => ({ data: m.detail, isFetching: false, isFetchedAfterMount: true, isError: false, dataUpdatedAt: 1, refetch: vi.fn() }),
  useGetPlaceDetails: () => ({ data: undefined, isFetching: false, isError: false, refetch: vi.fn() }),
  useCreateManagedBusiness: (opts: { mutation: typeof m.createOpts }) => {
    m.createOpts = opts.mutation;
    return { mutate: m.createMutate, isPending: false };
  },
  useUpdateManagedBusiness: (opts: { mutation: { onSuccess?: (d: unknown) => void } }) => ({
    mutate: (vars: unknown) => {
      m.updateMutate(vars);
      opts.mutation.onSuccess?.(m.detail);
    },
    isPending: false,
  }),
  useListPlatformBusinessStaff: () => ({ data: { staff: [] }, isLoading: false, isError: false }),
  useGrantPlatformBusinessStaff: () => ({ mutate: vi.fn(), isPending: false }),
  useRevokePlatformBusinessStaff: () => ({ mutate: vi.fn(), isPending: false }),
}));

const detail = {
  business: {
    id: "b1", organizationId: "o", name: "Sharma Sweets", category: "Sweet shop", googlePlaceId: null, slug: "sharma-sweets",
    address: "Johari Bazaar", phone: "+911412367788", website: "https://sharmasweets.in", instagramUrl: null, facebookUrl: null,
    whatsappNumber: null, latitude: null, longitude: null, googleRating: 4.3, googleReviewCount: 1287, placeImageUrl: null,
    defaultLanguage: "en", status: "ACTIVE",
  },
  campaign: { id: "c1", businessId: "b1", name: "Google Reviews", slug: "google-reviews", description: null, type: "GOOGLE", status: "ACTIVE" },
  keywords: [],
  reviewPath: "/r/X6HKzATQBt",
};

function renderPage() {
  const qc = new QueryClient();
  return render(<QueryClientProvider client={qc}><AdminManagedBusinesses /></QueryClientProvider>);
}

beforeEach(() => {
  m.access = { canManageBusinesses: true, canManageStaff: false };
  m.createMutate.mockReset();
  m.updateMutate.mockReset();
  m.list = { businesses: [], total: 0, pageSize: 20 };
  m.detail = detail;
});

describe("AdminManagedBusinesses", () => {
  it("denies access without canManageBusinesses", () => {
    m.access = { canManageBusinesses: false, canManageStaff: false };
    renderPage();
    expect(screen.getByTestId("status-access-denied")).toBeInTheDocument();
    expect(screen.queryByTestId("button-new-business")).not.toBeInTheDocument();
  });

  it("hides staff controls unless canManageStaff", () => {
    renderPage();
    expect(screen.queryByTestId("panel-platform-staff")).not.toBeInTheDocument();
  });

  it("shows staff controls when canManageStaff", () => {
    m.access = { canManageBusinesses: true, canManageStaff: true };
    renderPage();
    expect(screen.getByTestId("panel-platform-staff")).toBeInTheDocument();
  });

  it("validates required fields and creates with defaults and a stable requestId on retry", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByTestId("button-new-business"));
    expect(screen.getByTestId("input-campaign-name")).toHaveValue("Google Reviews");
    await user.click(screen.getByTestId("button-save-business"));
    expect(screen.getByTestId("error-name")).toBeInTheDocument();
    expect(screen.getByTestId("error-category")).toBeInTheDocument();
    expect(screen.getByTestId("error-phone")).toBeInTheDocument();
    expect(m.createMutate).not.toHaveBeenCalled();

    await user.type(screen.getByTestId("input-name"), "Sharma Sweets");
    await user.type(screen.getByTestId("input-category"), "Sweet shop");
    await user.type(screen.getByTestId("input-phone"), "12");
    await user.click(screen.getByTestId("button-save-business"));
    expect(screen.getByTestId("error-phone")).toBeInTheDocument();
    await user.clear(screen.getByTestId("input-phone"));
    await user.type(screen.getByTestId("input-phone"), "+91 141 236 7788");
    await user.click(screen.getByTestId("button-save-business"));
    expect(m.createMutate).toHaveBeenCalledTimes(1);
    const first = m.createMutate.mock.calls[0][0].data;
    expect(first.campaign).toMatchObject({ name: "Google Reviews", status: "ACTIVE" });
    expect(first.business.phone).toBe("+911412367788");
    expect(first.business.website).toBeNull();

    m.createOpts.onError?.(new Error("network"));
    await waitFor(() => expect(screen.getByTestId("status-save-error")).toBeInTheDocument());
    expect(screen.getByTestId("input-name")).toHaveValue("Sharma Sweets");
    await user.click(screen.getByTestId("button-save-business"));
    expect(m.createMutate.mock.calls[1][0].data.requestId).toBe(first.requestId);
  });

  it("sends explicit null when clearing optional values on edit", async () => {
    const user = userEvent.setup();
    m.list = { businesses: [detail], total: 1, pageSize: 20 };
    renderPage();
    await user.click(screen.getByTestId("button-edit-business-b1"));
    expect(screen.getByTestId("input-website")).toHaveValue("https://sharmasweets.in");
    await user.click(screen.getByTestId("button-clear-website"));
    await user.click(screen.getByTestId("button-clear-address"));
    await user.click(screen.getByTestId("button-save-business"));
    const call = m.updateMutate.mock.calls[0][0];
    expect(call.id).toBe("b1");
    expect(call.data.business.website).toBeNull();
    expect(call.data.business.address).toBeNull();
    await waitFor(() => expect(screen.getByTestId("panel-saved-business")).toBeInTheDocument());
    expect(screen.getByTestId("text-review-link-b1")).toHaveTextContent(/\/r\/X6HKzATQBt$/);
    expect(screen.getByTestId("link-open-review-b1").getAttribute("href")).toContain("/r/X6HKzATQBt");
  });
});
