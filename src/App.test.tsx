import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { ScheduledMatch } from "./domain/badminton";
import { sharedSessionApi } from "./services/sharedSessions";

vi.mock("./services/sharedSessions", () => ({
  sharedSessionApi: {
    createSession: vi.fn(),
    getSession: vi.fn(),
    setMatchPlayed: vi.fn(),
    publishSessionChange: vi.fn(),
    subscribeToSession: vi.fn()
  }
}));

const mockedSharedSessionApi = vi.mocked(sharedSessionApi);

function getWorkflowTab(name: string, selected: boolean) {
  return within(screen.getByRole("tablist", { name: "Generator workflow" })).getByRole("tab", {
    name,
    selected
  });
}

function getResultsTab(name: string) {
  return within(screen.getByRole("tablist", { name: "Results" })).getByRole("tab", { name });
}

const sharedSchedule: ScheduledMatch[] = [
  {
    match: {
      key: "Alice+Bob vs Cara+Dan",
      teams: [
        ["Alice", "Bob"],
        ["Cara", "Dan"]
      ],
      players: ["Alice", "Bob", "Cara", "Dan"]
    },
    restingPlayers: []
  },
  {
    match: {
      key: "Alice+Cara vs Bob+Dan",
      teams: [
        ["Alice", "Cara"],
        ["Bob", "Dan"]
      ],
      players: ["Alice", "Bob", "Cara", "Dan"]
    },
    restingPlayers: []
  }
];

describe("App", () => {
  beforeEach(() => {
    mockedSharedSessionApi.createSession.mockReset();
    mockedSharedSessionApi.getSession.mockReset();
    mockedSharedSessionApi.setMatchPlayed.mockReset();
    mockedSharedSessionApi.publishSessionChange.mockReset();
    mockedSharedSessionApi.subscribeToSession.mockReset();
    mockedSharedSessionApi.publishSessionChange.mockResolvedValue(undefined);
    mockedSharedSessionApi.subscribeToSession.mockReturnValue({ unsubscribe: vi.fn() });
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("renders Players and Schedule as top-level tabs", () => {
    render(<App />);

    expect(getWorkflowTab("Players", true)).toBeTruthy();
    expect(getWorkflowTab("Schedule", false)).toBeTruthy();
    expect(screen.getByLabelText("Player names")).toBeTruthy();
  });

  it("generates all matches and a schedule from one-name-per-line input", async () => {
    const user = userEvent.setup();

    render(<App />);
    await user.clear(screen.getByLabelText("Player names"));
    await user.type(screen.getByLabelText("Player names"), "Alice\nBob\nCara\nDan\nEvan");
    await user.click(screen.getByRole("button", { name: "Generate" }));

    expect(getWorkflowTab("Schedule", true)).toBeTruthy();
    expect(screen.getByText("5 players")).toBeTruthy();
    expect(screen.getByText("15 unique matches")).toBeTruthy();
    expect(screen.getByText("15 scheduled matches")).toBeTruthy();
    expect(screen.getByText("Match 1")).toBeTruthy();

    await user.click(getResultsTab("All Matches"));
    expect(within(screen.getByTestId("all-matches")).getAllByRole("listitem")).toHaveLength(15);
  });

  it("shows validation errors instead of stale results", async () => {
    const user = userEvent.setup();

    render(<App />);
    await user.clear(screen.getByLabelText("Player names"));
    await user.type(screen.getByLabelText("Player names"), "Alice\nBob\nAlice");
    await user.click(screen.getByRole("button", { name: "Generate" }));

    expect(getWorkflowTab("Players", true)).toBeTruthy();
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
    await user.click(getWorkflowTab("Players", false));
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

  it("creates a shared session from a generated schedule and shows the share link", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    mockedSharedSessionApi.createSession.mockResolvedValue({
      token: "share-token",
      expiresAt: "2026-06-14T18:30:00.000Z",
      shareUrl: "http://localhost/?session=share-token"
    });

    render(<App />);
    await user.clear(screen.getByLabelText("Player names"));
    await user.type(screen.getByLabelText("Player names"), "Alice\nBob\nCara\nDan");
    await user.click(screen.getByRole("button", { name: "Generate" }));
    await user.click(screen.getByRole("button", { name: "Share" }));

    expect(mockedSharedSessionApi.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: expect.any(Array)
      })
    );
    expect(screen.getByText("Shared until Jun 14, 2026, 2:30 PM")).toBeTruthy();
    expect(screen.getByText("http://localhost/?session=share-token")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("http://localhost/?session=share-token");
  });

  it("loads a shared-session URL and renders stored remote state", async () => {
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession.mockResolvedValue({
      token: "share-token",
      players: ["Alice", "Bob", "Cara", "Dan"],
      schedule: sharedSchedule,
      playedMatchKeys: ["Alice+Bob vs Cara+Dan"],
      expiresAt: "2026-06-14T18:30:00.000Z"
    });

    render(<App />);

    expect(await screen.findByText("Shared until Jun 14, 2026, 2:30 PM")).toBeTruthy();
    expect(getWorkflowTab("Schedule", true)).toBeTruthy();
    expect(screen.getByText("Played: 1 / 2")).toBeTruthy();
    expect(
      (screen.getByRole("checkbox", { name: "Mark Match 1 as played" }) as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(mockedSharedSessionApi.subscribeToSession).toHaveBeenCalledWith(
      "share-token",
      expect.any(Function),
      expect.any(Function)
    );
  });

  it("copies an existing shared-session link", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession.mockResolvedValue({
      token: "share-token",
      players: ["Alice", "Bob", "Cara", "Dan"],
      schedule: sharedSchedule,
      playedMatchKeys: [],
      expiresAt: "2026-06-14T18:30:00.000Z"
    });

    const shareUrl = `${window.location.origin}/?session=share-token`;

    render(<App />);
    await screen.findByText(shareUrl);
    await user.click(screen.getByRole("button", { name: "Copy link" }));

    expect(writeText).toHaveBeenCalledWith(shareUrl);
    expect(screen.getByText("Copied.")).toBeTruthy();
  });

  it("updates shared checkbox state through the remote API", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession.mockResolvedValue({
      token: "share-token",
      players: ["Alice", "Bob", "Cara", "Dan"],
      schedule: sharedSchedule,
      playedMatchKeys: [],
      expiresAt: "2026-06-14T18:30:00.000Z"
    });
    mockedSharedSessionApi.setMatchPlayed.mockResolvedValue({
      playedMatchKeys: ["Alice+Bob vs Cara+Dan"]
    });

    render(<App />);
    await screen.findByText("Played: 0 / 2");
    await user.click(screen.getByRole("checkbox", { name: "Mark Match 1 as played" }));

    expect(mockedSharedSessionApi.setMatchPlayed).toHaveBeenCalledWith({
      token: "share-token",
      matchKey: "Alice+Bob vs Cara+Dan",
      played: true
    });
    expect(await screen.findByText("Played: 1 / 2")).toBeTruthy();
  });

  it("reverts a shared checkbox when the remote update fails", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession.mockResolvedValue({
      token: "share-token",
      players: ["Alice", "Bob", "Cara", "Dan"],
      schedule: sharedSchedule,
      playedMatchKeys: [],
      expiresAt: "2026-06-14T18:30:00.000Z"
    });
    mockedSharedSessionApi.setMatchPlayed.mockRejectedValue(new Error("network"));

    render(<App />);
    await screen.findByText("Played: 0 / 2");
    const checkbox = screen.getByRole("checkbox", {
      name: "Mark Match 1 as played"
    }) as HTMLInputElement;

    await user.click(checkbox);

    expect(await screen.findByText("Could not update the shared session.")).toBeTruthy();
    expect(screen.getByText("Played: 0 / 2")).toBeTruthy();
    expect(checkbox.checked).toBe(false);
  });

  it("keeps shared checkbox updates when only broadcast publishing fails", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession.mockResolvedValue({
      token: "share-token",
      players: ["Alice", "Bob", "Cara", "Dan"],
      schedule: sharedSchedule,
      playedMatchKeys: [],
      expiresAt: "2026-06-14T18:30:00.000Z"
    });
    mockedSharedSessionApi.setMatchPlayed.mockResolvedValue({
      playedMatchKeys: ["Alice+Bob vs Cara+Dan"]
    });
    mockedSharedSessionApi.publishSessionChange.mockRejectedValue(new Error("broadcast"));

    render(<App />);
    await screen.findByText("Played: 0 / 2");
    await user.click(screen.getByRole("checkbox", { name: "Mark Match 1 as played" }));

    expect(await screen.findByText("Played: 1 / 2")).toBeTruthy();
    expect(screen.getByText("Live sync reconnecting.")).toBeTruthy();
  });

  it("shows an expired state when a shared session cannot be loaded", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/?session=expired-token");
    mockedSharedSessionApi.getSession.mockRejectedValue(new Error("Session expired"));

    render(<App />);

    expect(await screen.findByText("This shared session is unavailable or expired.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back to generator" }));

    expect(getWorkflowTab("Players", true)).toBeTruthy();
    expect(screen.getByLabelText("Player names")).toBeTruthy();
  });

  it("refetches shared state after a realtime broadcast", async () => {
    let broadcastHandler: (() => void) | undefined;
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession
      .mockResolvedValueOnce({
        token: "share-token",
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: sharedSchedule,
        playedMatchKeys: [],
        expiresAt: "2026-06-14T18:30:00.000Z"
      })
      .mockResolvedValueOnce({
        token: "share-token",
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: sharedSchedule,
        playedMatchKeys: ["Alice+Bob vs Cara+Dan"],
        expiresAt: "2026-06-14T18:30:00.000Z"
      });
    mockedSharedSessionApi.subscribeToSession.mockImplementation((_token, onChange) => {
      broadcastHandler = onChange;
      return { unsubscribe: vi.fn() };
    });

    render(<App />);
    await screen.findByText("Played: 0 / 2");
    await act(async () => {
      broadcastHandler?.();
      await Promise.resolve();
    });

    expect(await screen.findByText("Played: 1 / 2")).toBeTruthy();
    expect(mockedSharedSessionApi.getSession).toHaveBeenCalledTimes(2);
  });

  it("clears reconnecting status after receiving a realtime broadcast", async () => {
    let broadcastHandler: (() => void) | undefined;
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession
      .mockResolvedValueOnce({
        token: "share-token",
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: sharedSchedule,
        playedMatchKeys: [],
        expiresAt: "2026-06-14T18:30:00.000Z"
      })
      .mockResolvedValueOnce({
        token: "share-token",
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: sharedSchedule,
        playedMatchKeys: ["Alice+Bob vs Cara+Dan"],
        expiresAt: "2026-06-14T18:30:00.000Z"
      });
    mockedSharedSessionApi.subscribeToSession.mockImplementation(
      (_token, onChange, onStatusChange) => {
        broadcastHandler = onChange;
        onStatusChange("reconnecting");
        return { unsubscribe: vi.fn() };
      }
    );

    render(<App />);
    await screen.findByText("Live sync reconnecting.");
    await act(async () => {
      broadcastHandler?.();
      await Promise.resolve();
    });

    expect(await screen.findByText("Played: 1 / 2")).toBeTruthy();
    expect(screen.queryByText("Live sync reconnecting.")).toBeNull();
  });

  it("polls shared state while realtime is reconnecting", async () => {
    vi.useFakeTimers();
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession
      .mockResolvedValueOnce({
        token: "share-token",
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: sharedSchedule,
        playedMatchKeys: [],
        expiresAt: "2026-06-14T18:30:00.000Z"
      })
      .mockResolvedValueOnce({
        token: "share-token",
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: sharedSchedule,
        playedMatchKeys: ["Alice+Bob vs Cara+Dan"],
        expiresAt: "2026-06-14T18:30:00.000Z"
      });
    mockedSharedSessionApi.subscribeToSession.mockImplementation(
      (_token, _onChange, onStatusChange) => {
        onStatusChange("reconnecting");
        return { unsubscribe: vi.fn() };
      }
    );

    render(<App />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText("Played: 0 / 2")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
      await Promise.resolve();
    });

    expect(screen.getByText("Played: 1 / 2")).toBeTruthy();
    expect(mockedSharedSessionApi.getSession).toHaveBeenCalledTimes(2);
  });

  it("removes reconnecting status when realtime reconnects", async () => {
    let statusHandler: ((status: "connected" | "reconnecting") => void) | undefined;
    window.history.replaceState({}, "", "/?session=share-token");
    mockedSharedSessionApi.getSession.mockResolvedValue({
      token: "share-token",
      players: ["Alice", "Bob", "Cara", "Dan"],
      schedule: sharedSchedule,
      playedMatchKeys: [],
      expiresAt: "2026-06-14T18:30:00.000Z"
    });
    mockedSharedSessionApi.subscribeToSession.mockImplementation(
      (_token, _onChange, onStatusChange) => {
        statusHandler = onStatusChange;
        return { unsubscribe: vi.fn() };
      }
    );

    render(<App />);
    await screen.findByText("Played: 0 / 2");

    act(() => {
      statusHandler?.("reconnecting");
    });
    expect(screen.getByText("Live sync reconnecting.")).toBeTruthy();

    act(() => {
      statusHandler?.("connected");
    });
    expect(screen.queryByText("Live sync reconnecting.")).toBeNull();
  });
});
