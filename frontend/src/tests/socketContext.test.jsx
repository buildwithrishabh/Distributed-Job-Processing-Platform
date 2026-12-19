import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import { SocketProvider, useSocket } from "../context/SocketContext";

const mockGetAuthToken = vi.fn(() => "mem-token-123");
const mockRefreshAccessToken = vi.fn().mockResolvedValue("refreshed-token-456");

vi.mock("../api", () => ({
  getAuthToken: (...args) => mockGetAuthToken(...args),
  refreshAccessToken: (...args) => mockRefreshAccessToken(...args),
}));

const socketEvents = {};
const mockSocketInstance = {
  connected: true,
  on: vi.fn((event, handler) => {
    socketEvents[event] = handler;
  }),
  emit: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
};

const mockIo = vi.fn(() => mockSocketInstance);

vi.mock("socket.io-client", () => ({
  io: (...args) => mockIo(...args),
}));

function TestConsumer() {
  const { isConnected, connectionError, subscribeToJob, unsubscribeFromJob } = useSocket();
  return (
    <div>
      <span data-testid="connected">{String(isConnected)}</span>
      <span data-testid="error">{connectionError || "none"}</span>
      <button onClick={() => subscribeToJob("job_sub_1")}>sub</button>
      <button onClick={() => unsubscribeFromJob("job_sub_1")}>unsub</button>
    </div>
  );
}

describe("Frontend: SocketContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSocketInstance.connected = true;
    Object.keys(socketEvents).forEach((k) => delete socketEvents[k]);
  });

  it("connects with withCredentials when user is present and disconnects on logout", () => {
    const { rerender } = render(
      <SocketProvider user={{ id: "u1", email: "a@b.com" }}>
        <TestConsumer />
      </SocketProvider>
    );

    expect(mockIo).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        withCredentials: true,
        transports: ["websocket", "polling"],
      })
    );

    act(() => {
      socketEvents.connect?.();
    });
    expect(screen.getByTestId("connected")).toHaveTextContent("true");
    expect(screen.getByTestId("error")).toHaveTextContent("none");

    rerender(
      <SocketProvider user={null}>
        <TestConsumer />
      </SocketProvider>
    );
    expect(mockSocketInstance.disconnect).toHaveBeenCalled();
    expect(screen.getByTestId("connected")).toHaveTextContent("false");
  });

  it("distinguishes auth errors from network errors on connect_error", () => {
    render(
      <SocketProvider user={{ id: "u1" }}>
        <TestConsumer />
      </SocketProvider>
    );

    act(() => {
      socketEvents.connect_error?.(new Error("Unauthorized"));
    });
    expect(screen.getByTestId("error")).toHaveTextContent("auth");

    act(() => {
      socketEvents.connect_error?.(new Error("xhr poll error"));
    });
    expect(screen.getByTestId("error")).toHaveTextContent("network");
  });

  it("re-subscribes to tracked job rooms after socket reconnect", () => {
    render(
      <SocketProvider user={{ id: "u1" }}>
        <TestConsumer />
      </SocketProvider>
    );

    // Subscribe while disconnected
    mockSocketInstance.connected = false;
    act(() => {
      screen.getByText("sub").click();
    });
    expect(mockSocketInstance.emit).not.toHaveBeenCalled();

    // Reconnect triggers automatic re-subscription
    mockSocketInstance.connected = true;
    act(() => {
      socketEvents.connect?.();
    });
    expect(mockSocketInstance.emit).toHaveBeenCalledWith("job:subscribe", "job_sub_1");
  });

  it("refreshes access token and reconnects on auth connect_error", async () => {
    render(
      <SocketProvider user={{ id: "u1" }}>
        <TestConsumer />
      </SocketProvider>
    );

    // Verify dynamic auth callback reads in-memory token
    const ioOpts = mockIo.mock.calls[0][1];
    const authCb = vi.fn();
    ioOpts.auth(authCb);
    expect(authCb).toHaveBeenCalledWith({ token: "mem-token-123" });

    await act(async () => {
      await socketEvents.connect_error?.(new Error("Unauthorized"));
    });

    await waitFor(() => {
      expect(mockRefreshAccessToken).toHaveBeenCalledTimes(1);
      expect(mockSocketInstance.connect).toHaveBeenCalledTimes(1);
    });
  });
});
