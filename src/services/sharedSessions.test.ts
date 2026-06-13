import { describe, expect, it, vi } from "vitest";
import {
  createSharedSessionApi,
  type SharedSessionRealtimeClient
} from "./sharedSessions";

describe("shared session API", () => {
  it("invokes Edge Function actions and subscribes to the token topic", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: {
        token: "share-token",
        expiresAt: "2026-06-14T18:30:00.000Z",
        shareUrl: "http://localhost/?session=share-token"
      },
      error: null
    });
    const send = vi.fn().mockResolvedValue("ok");
    const subscribe = vi.fn();
    const on = vi.fn().mockReturnValue({ subscribe });
    const channel = vi.fn().mockReturnValue({ on, send, subscribe });
    const removeChannel = vi.fn();
    const client = {
      channel,
      functions: { invoke },
      removeChannel
    } satisfies SharedSessionRealtimeClient;
    const api = createSharedSessionApi({
      client,
      getShareOrigin: () => "http://localhost"
    });

    await expect(
      api.createSession({
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: []
      })
    ).resolves.toEqual({
      token: "share-token",
      expiresAt: "2026-06-14T18:30:00.000Z",
      shareUrl: "http://localhost/?session=share-token"
    });
    expect(invoke).toHaveBeenCalledWith("shared-session", {
      body: {
        action: "createSession",
        players: ["Alice", "Bob", "Cara", "Dan"],
        schedule: [],
        shareOrigin: "http://localhost"
      }
    });

    await api.publishSessionChange("share-token");
    expect(channel).toHaveBeenCalledWith("shared-session:share-token", {
      config: { broadcast: { ack: true } }
    });
    expect(send).toHaveBeenCalledWith({
      type: "broadcast",
      event: "match-state-changed",
      payload: {}
    });

    const unsubscribe = api.subscribeToSession("share-token", vi.fn(), vi.fn());
    expect(on).toHaveBeenCalledWith(
      "broadcast",
      { event: "match-state-changed" },
      expect.any(Function)
    );
    unsubscribe.unsubscribe();
    expect(removeChannel).toHaveBeenCalled();
  });
});
