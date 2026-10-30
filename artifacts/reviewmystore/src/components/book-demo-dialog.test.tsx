import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { BookDemoDialog } from "./book-demo-dialog-lazy";

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  reset: vi.fn(),
  toast: vi.fn(),
  pending: [] as Array<{ resolve: () => void; reject: () => void }>,
  complete: (index = 0) => { mocks.pending.splice(index, 1)[0].resolve(); },
  fail: (index = 0) => { mocks.pending.splice(index, 1)[0].reject(); },
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

vi.mock("@/components/app-providers", () => ({
  AppProviders: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@workspace/api-client-react", () => ({
  useCreateDemoRequest: () => ({
      mutateAsync: (data: unknown) => {
        mocks.mutate(data);
        return new Promise<void>((resolve, reject) => {
          mocks.pending.push({ resolve, reject });
        });
      },
      reset: mocks.reset,
  }),
}));

async function openDialog(marketingDark = false) {
  const user = userEvent.setup();
  render(
    <BookDemoDialog marketingDark={marketingDark} placement="hero">
      <button type="button">Request a Call</button>
    </BookDemoDialog>,
  );
  await user.click(screen.getByRole("button", { name: "Request a Call" }));
  await screen.findByRole("dialog", {}, { timeout: 5000 });
  return user;
}

async function fillValid(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("radio", { name: /Agency/i }));
  await user.type(screen.getByRole("textbox", { name: "Name *" }), "Jane Smith");
  await user.type(screen.getByRole("textbox", { name: "Email *" }), "jane@example.com");
  await user.type(screen.getByRole("textbox", { name: "Business or shop name *" }), "The Green Room");
  await user.type(screen.getByRole("textbox", { name: "Phone number *" }), "+91 98765 43210");
}

beforeEach(() => {
  Object.defineProperty(window, "umami", {
    configurable: true,
    value: { track: vi.fn() },
  });
  mocks.mutate.mockClear();
  mocks.reset.mockClear();
  mocks.toast.mockClear();
  mocks.pending.length = 0;
});

afterEach(() => {
  cleanup();
  delete (window as Window & { umami?: unknown }).umami;
  vi.useRealTimers();
});

describe("call request dialog", () => {
  it("explains the callback request and scopes optional portal dark mode", async () => {
    await openDialog(true);
    expect(window.umami?.track).toHaveBeenCalledWith("call_request_dialog_opened", { placement: "hero" });
    expect(screen.getByRole("dialog")).toHaveClass("dark");
    expect(screen.getByRole("dialog")).toHaveTextContent("our team will call to learn about your business");
    expect(screen.getByRole("dialog")).toHaveTextContent("By submitting, you agree that our team may contact you about 5-Star.AI.");
    expect(screen.getByRole("button", { name: /Request a Call/i })).toBeInTheDocument();
  });

  it.each([
    ["lead type", async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(screen.getByRole("textbox", { name: "Name *" }), "Jane");
      await user.type(screen.getByRole("textbox", { name: "Business or shop name *" }), "The Green Room");
      await user.type(screen.getByRole("textbox", { name: "Phone number *" }), "1234567");
    }, "Please choose an option"],
    ["name", async (user: ReturnType<typeof userEvent.setup>) => {
      await fillValid(user);
      await user.clear(screen.getByRole("textbox", { name: "Name *" }));
    }, "Please enter your name"],
    ["shop name", async (user: ReturnType<typeof userEvent.setup>) => {
      await fillValid(user);
      await user.clear(screen.getByRole("textbox", { name: "Business or shop name *" }));
    }, "Please enter your shop name"],
    ["phone", async (user: ReturnType<typeof userEvent.setup>) => {
      await fillValid(user);
      await user.clear(screen.getByRole("textbox", { name: "Phone number *" }));
      await user.type(screen.getByRole("textbox", { name: "Phone number *" }), "123");
    }, "Please enter a valid phone number"],
  ])("does not submit without valid %s", async (_field, fill, message) => {
    const user = await openDialog();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocks.reset).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Request a Call" }));
    expect(screen.getByRole("button", { name: /Sending request/i })).toBeDisabled();
    await act(async () => mocks.fail());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Request a Call/i })).toBeEnabled();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
  });

  it("acknowledges a request without promising access and resets after close", async () => {
    const user = await openDialog();
    expect(screen.getByRole("dialog")).not.toHaveClass("dark");
    const agency = screen.getByRole("radio", { name: /Agency/i });
    const shop = screen.getByRole("radio", { name: /Single Shop/i });
    await user.click(agency);
    fireEvent.keyDown(agency, { key: "ArrowRight" });
    await waitFor(() => expect(shop).toHaveAttribute("data-state", "checked"));
    fireEvent.keyUp(shop, { key: "ArrowRight" });
    expect(agency).toHaveAttribute("data-state", "unchecked");
    await user.type(screen.getByRole("textbox", { name: "Name *" }), "Jane Smith");
    await user.type(screen.getByRole("textbox", { name: "Email *" }), "jane@example.com");
    await user.type(screen.getByRole("textbox", { name: "Business or shop name *" }), "The Green Room");
    await user.type(screen.getByRole("textbox", { name: "Phone number *" }), "1234567890");
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledWith({
      data: {
        name: "Jane Smith",
        company: "The Green Room",
        leadType: "SINGLE_SHOP",
        email: "jane@example.com",
        phone: "1234567890",
        website: undefined,
      },
    }));
    expect(document.getElementById("demo-website-field")).toHaveAttribute("tabindex", "-1");
  });

  it("requires a valid email and includes it in the lead submission", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("radio", { name: /Agency/i }));
    await user.type(screen.getByRole("textbox", { name: "Name *" }), "Jane Smith");
    await user.type(screen.getByRole("textbox", { name: "Business or shop name *" }), "The Green Room");
    await user.type(screen.getByRole("textbox", { name: "Phone number *" }), "+91 98765 43210");

    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    expect(await screen.findByText("Please enter a valid email address")).toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();

    const email = screen.getByRole("textbox", { name: "Email *" });
    await user.type(email, "jane@example.com");
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    await waitFor(() =>
      expect(mocks.mutate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ email: "jane@example.com" }),
        }),
      ),
    );
    await act(async () => mocks.complete());
  });

  it("preserves honeypot value in the generated mutation mapping", async () => {
    const user = await openDialog();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocks.reset).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Request a Call" }));
    expect(screen.getByRole("button", { name: /Sending request/i })).toBeDisabled();
    await act(async () => mocks.fail());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Request a Call/i })).toBeEnabled();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
  });

  it("acknowledges a request without promising access and resets after close", async () => {
    const user = await openDialog();
    await fillValid(user);
    const submit = screen.getByRole("button", { name: /Request a Call/i });
    await user.click(submit);
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Sending request/i })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /Sending request/i }));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    await act(async () => mocks.fail());
    expect(window.umami?.track).not.toHaveBeenCalledWith("call_request_succeeded", expect.anything());
    expect(screen.getByRole("alert")).toHaveTextContent("Your details are still here");
    expect(screen.getByRole("textbox", { name: "Name *" })).toHaveValue("Jane Smith");
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("holds the pending guard through close/reopen and ignores the old success", async () => {
    const user = await openDialog();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocks.reset).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Request a Call" }));
    expect(screen.getByRole("button", { name: /Sending request/i })).toBeDisabled();
    await act(async () => mocks.fail());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Request a Call/i })).toBeEnabled();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
  });

  it("acknowledges a request without promising access and resets after close", async () => {
    const user = await openDialog();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocks.reset).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Request a Call" }));
    expect(screen.getByRole("button", { name: /Sending request/i })).toBeDisabled();
    await act(async () => mocks.fail());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Request a Call/i })).toBeEnabled();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
  });

  it("acknowledges a request without promising access and resets after close", async () => {
    const user = await openDialog();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: /Request a Call/i }));
    await act(async () => mocks.complete());
    expect(window.umami?.track).toHaveBeenNthCalledWith(1, "call_request_dialog_opened", { placement: "hero" });
    expect(window.umami?.track).toHaveBeenNthCalledWith(2, "call_request_succeeded", { placement: "hero" });
    expect(window.umami?.track).toHaveBeenCalledTimes(2);
    expect(window.umami?.track).not.toHaveBeenCalledWith("trial_started", expect.anything());
    expect(screen.getByRole("status")).toHaveTextContent("Our team will call you using the phone number you provided.");
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(mocks.reset).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Request a Call" }));
    expect(screen.getByRole("textbox", { name: "Name *" })).toHaveValue("");
    expect(screen.getByRole("radio", { name: /Agency/i })).toHaveAttribute("data-state", "unchecked");
  });
});
