import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CafeRestaurant from "./CafeRestaurant";

const fixture = vi.hoisted(() => ({
  profile: { id: "one", displayName: "Test Cafe", slug: "test-cafe", status: "PUBLISHED",
    disabledAt: null as string | null, operatingHours: null, canManage: true, canManageTeam: true,
    businessContact: {}, features: { menu: true } },
  remove: vi.fn(), availability: vi.fn(), save: vi.fn(),
}));
vi.mock("wouter", () => ({ useParams: () => ({profileId:"one"}), useLocation: () => ["",vi.fn()], Link: "a" }));
vi.mock("@/components/layout/app-layout", () => ({AppLayout: ({children}: React.PropsWithChildren) => children}));
vi.mock("./CafeMenu", () => ({CafeMenuManager: () => null}));
vi.mock("./CafeEngagementManager", () => ({CafeEngagementManager: () => null}));
vi.mock("./CafeAnalyticsDashboard", () => ({CafeAnalyticsDashboard: () => null}));
vi.mock("@workspace/api-client-react", async (original) => ({
  ...await original<typeof import("@workspace/api-client-react")>(),
  useGetCurrentUser: () => ({data:{user:{role:"OWNER"}}}),
  useGetCafeRestaurantProfile: () => ({data:{...fixture.profile}}),
  useListCafeRestaurantProfiles: () => ({}), useGetCafeRestaurantQr: () => ({}), useListCafeRestaurantTeam: () => ({}),
  useDeleteCafeRestaurantProfile: () => ({mutate: fixture.remove}),
  useUpdateCafeRestaurantAvailability: () => ({mutate: fixture.availability}),
  useUpdateCafeRestaurantProfile: () => ({mutate: fixture.save}),
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it("validates open days, guards deletion and hides disabled page links and unauthorized controls", () => {
  const client = new QueryClient();
  const page = () => <QueryClientProvider client={client}><CafeRestaurant /></QueryClientProvider>;
  const view = render(page());
  const click = (id:string) => fireEvent.click(screen.getByTestId(id));
  click("button-configure-cafe-hours");
  click("checkbox-cafe-hours-closed-monday");
  expect(screen.getByTestId("button-save-cafe-profile")).toBeDisabled();
  for (const [field,value] of [["open","20:30"],["close","01:00"]]) {
    fireEvent.change(screen.getByTestId(`input-cafe-hours-${field}-monday`),{target:{value}});
  }
  click("button-save-cafe-profile");
  expect(fixture.save.mock.calls[0][0].data.operatingHours[0]).toEqual({day:"MONDAY",closed:false,opensAt:"20:30",closesAt:"01:00"});
  vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValue(true);
  click("button-delete-cafe-profile");
  expect(fixture.remove).not.toHaveBeenCalled();
  click("button-delete-cafe-profile");
  expect(fixture.remove).toHaveBeenCalledWith({profileId:"one"});
  click("button-toggle-cafe-availability");
  expect(fixture.availability).toHaveBeenCalledWith({profileId:"one",data:{enabled:false}});
  fixture.profile.disabledAt = "2026-12-01";
  fixture.profile.canManageTeam = false;
  view.rerender(page());
  expect(screen.queryByTestId("button-delete-cafe-profile")).toBeNull();
  expect(screen.queryByTestId("link-view-public-cafe")).toBeNull();
  click("button-toggle-cafe-availability");
  expect(fixture.availability).toHaveBeenLastCalledWith({profileId:"one",data:{enabled:true}});
  fixture.profile.canManage = false;
  view.rerender(page());
  expect(screen.queryByTestId("button-toggle-cafe-availability")).toBeNull();
  expect(screen.queryByTestId("button-save-cafe-profile")).toBeNull();
});
