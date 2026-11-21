import { useState } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Header } from "./header-hero";
import { PolicyModal } from "./policy-footer";
import { ReviewGeneratorDemo } from "./previews-demo";
import { PrivateFeedbackModal } from "@/components/customer-review/PrivateFeedbackModal";
import { LanguageSelector } from "@/components/customer-review/LanguageSelector";
import { LANGUAGES } from "@/lib/languages";
import { getReviewPageStrings } from "@/lib/reviewPageTranslations";

vi.mock("@workspace/api-client-react", () => ({
  useSubmitPrivateFeedback: ({ mutation }: { mutation: { onSuccess: () => void } }) => ({
    mutate: () => mutation.onSuccess(),
    isPending: false,
    isError: false,
  }),
}));

afterEach(cleanup);

function ModalHarness({ feedback = false }: { feedback?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button onClick={() => setOpen(true)}>Open dialog</button>
    <button>Outside control</button>
    {open && (feedback
      ? <PrivateFeedbackModal businessSlug="demo" campaignSlug="main" sessionId="test"
          rating={2} language="ur" strings={getReviewPageStrings("ur")} onClose={() => setOpen(false)} />
      : <PolicyModal type="about" onClose={() => setOpen(false)} />)}
  </>;
}

async function checkFocusCycle(user: ReturnType<typeof userEvent.setup>, opener: HTMLElement) {
  const dialog = screen.getByRole("dialog");
  await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
  const controls = within(dialog).getAllByRole("button");
  const last = controls.at(-1)!;
  last.focus();
  await user.tab();
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
  const first = document.activeElement;
  await user.tab({ shift: true });
  expect(last).toHaveFocus();
  await user.tab();
  expect(document.activeElement).toBe(first);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(opener).toHaveFocus());
}

describe("public dialog keyboard behavior", () => {
  it("contains mobile navigation focus and restores the menu trigger on Escape", async () => {
    const user = userEvent.setup();
    render(<Header onRequestTrial={vi.fn()} />);
    const opener = screen.getByTestId("button-mobile-menu");
    await user.click(opener);
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Mobile Navigation Menu");
    expect(screen.getByRole("button", { name: "Close navigation menu" })).toBeVisible();
    await checkFocusCycle(user, opener);
  });

  it("contains policy focus and restores the invoking control", async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    const opener = screen.getByRole("button", { name: "Open dialog" });
    await user.click(opener);
    expect(screen.getByRole("dialog")).toHaveAccessibleName();
    await checkFocusCycle(user, opener);
  });

  it("contains Google-handoff focus and restores the invoking control", async () => {
    const user = userEvent.setup();
    render(<ReviewGeneratorDemo />);
    const opener = screen.getByTestId("button-demo-continue-google");
    await user.click(opener);
    expect(screen.getByRole("dialog")).toHaveAccessibleName("How Google Handoff Works");
    await checkFocusCycle(user, opener);
  });

  it("contains translated private-feedback focus and restores the invoking control", async () => {
    const user = userEvent.setup();
    render(<ModalHarness feedback />);
    const opener = screen.getByRole("button", { name: "Open dialog" });
    await user.click(opener);
    expect(screen.getByRole("dialog")).toHaveAttribute("lang", "ur");
    await checkFocusCycle(user, opener);
  });

  it("keeps the feedback success state named, focused and dismissible", async () => {
    const user = userEvent.setup();
    render(<ModalHarness feedback />);
    const strings = getReviewPageStrings("ur");
    const opener = screen.getByRole("button", { name: "Open dialog" });
    await user.click(opener);
    await user.type(screen.getByLabelText(strings.feedbackPlaceholder), "Please improve service");
    await user.click(screen.getByRole("button", { name: strings.feedbackSubmit }));
    expect(screen.getByRole("dialog")).toHaveAccessibleName(strings.feedbackModalTitle);
    const close = screen.getByRole("button", { name: strings.feedbackClose });
    expect(close).toHaveFocus();
    await user.click(close);
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

describe("public demo labels and native language names", () => {
  it("names editable fields in both demo modes and keeps instances uniquely labelled", async () => {
    const user = userEvent.setup();
    const { container } = render(<><ReviewGeneratorDemo /><ReviewGeneratorDemo /></>);
    expect(screen.getAllByRole("combobox", { name: "Demo business" })).toHaveLength(2);
    expect(screen.getAllByRole("textbox", { name: "Optional Visit Details" })).toHaveLength(2);
    expect(screen.getAllByRole("textbox", { name: "Customer Draft (Fully Editable)" })).toHaveLength(2);
    const ids = [...container.querySelectorAll("input[id],textarea[id],select[id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    await user.click(screen.getAllByTestId("button-demo-business-mode")[0]);
    expect(screen.getByRole("textbox", { name: "Customer Review to Answer" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Suggested Business Reply" })).toBeVisible();
  });

  it("identifies every native option separately from its English translation", async () => {
    const user = userEvent.setup();
    render(<LanguageSelector value="ur" strings={getReviewPageStrings("ur")} onChange={vi.fn()} />);
    expect(screen.getByText("اردو")).toHaveAttribute("lang", "ur");
    await user.click(screen.getByRole("button"));
    const options = screen.getAllByRole("option");
    for (const language of LANGUAGES) {
      const option = options.find((element) => element.lang === language.code)!;
      expect(option).toBeDefined();
      if (language.code !== "en") {
        expect(within(option).getByText(language.englishName)).toHaveAttribute("lang", "en");
      }
    }
  });
});
