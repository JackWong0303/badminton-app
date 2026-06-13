import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "./App";

describe("App", () => {
  it("generates all matches and a schedule from one-name-per-line input", async () => {
    const user = userEvent.setup();

    render(<App />);
    await user.clear(screen.getByLabelText("Player names"));
    await user.type(screen.getByLabelText("Player names"), "Alice\nBob\nCara\nDan\nEvan");
    await user.click(screen.getByRole("button", { name: "Generate" }));

    expect(screen.getByText("5 players")).toBeTruthy();
    expect(screen.getByText("15 unique matches")).toBeTruthy();
    expect(screen.getByText("15 scheduled matches")).toBeTruthy();
    expect(screen.getByText("Match 1")).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "All Matches" }));
    expect(within(screen.getByTestId("all-matches")).getAllByRole("listitem")).toHaveLength(15);
  });

  it("shows validation errors instead of stale results", async () => {
    const user = userEvent.setup();

    render(<App />);
    await user.clear(screen.getByLabelText("Player names"));
    await user.type(screen.getByLabelText("Player names"), "Alice\nBob\nAlice");
    await user.click(screen.getByRole("button", { name: "Generate" }));

    expect(screen.getByText("Enter at least 4 players.")).toBeTruthy();
    expect(screen.getByText("Player names must be unique.")).toBeTruthy();
    expect(screen.queryByText("scheduled matches")).toBeNull();
  });

  it("copies the generated schedule as plain text", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });

    render(<App />);
    await user.clear(screen.getByLabelText("Player names"));
    await user.type(screen.getByLabelText("Player names"), "Alice\nBob\nCara\nDan");
    await user.click(screen.getByRole("button", { name: "Generate" }));
    await user.click(screen.getByRole("button", { name: "Copy schedule" }));

    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("Badminton doubles schedule")
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("Match 1:")
    );
  });

  it("tracks played matches in the generated schedule until a new generation", async () => {
    const user = userEvent.setup();

    render(<App />);
    await user.clear(screen.getByLabelText("Player names"));
    await user.type(screen.getByLabelText("Player names"), "Alice\nBob\nCara\nDan");
    await user.click(screen.getByRole("button", { name: "Generate" }));

    expect(screen.getByText("Played: 0 / 3")).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: "Mark Match 1 as played" }));
    expect(screen.getByText("Played: 1 / 3")).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: "Mark Match 1 as played" }));
    expect(screen.getByText("Played: 0 / 3")).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: "Mark Match 1 as played" }));
    await user.click(screen.getByRole("button", { name: "Generate" }));

    expect(screen.getByText("Played: 0 / 3")).toBeTruthy();
    expect(
      (screen.getByRole("checkbox", { name: "Mark Match 1 as played" }) as HTMLInputElement)
        .checked
    ).toBe(false);
  });

  it("falls back when the async clipboard API is unavailable", async () => {
    const user = userEvent.setup();
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: execCommand
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined
    });

    render(<App />);
    await user.clear(screen.getByLabelText("Player names"));
    await user.type(screen.getByLabelText("Player names"), "Alice\nBob\nCara\nDan");
    await user.click(screen.getByRole("button", { name: "Generate" }));
    await user.click(screen.getByRole("button", { name: "Copy schedule" }));

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(screen.getByText("Copied.")).toBeTruthy();
  });
});
