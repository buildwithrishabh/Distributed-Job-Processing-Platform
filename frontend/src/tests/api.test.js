import { describe, it, expect, vi, beforeEach } from "vitest";
import { api, setAuthToken, getAuthToken } from "../api";

describe("Frontend API Client (api.js)", () => {
  beforeEach(() => {
    setAuthToken(null);
    globalThis.fetch = vi.fn();
  });

  it("should attach Bearer token after login and send Idempotency-Key on createJob", async () => {
    globalThis.fetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          accessToken: "acc-token-1",
          user: { id: "u1", name: "Alice", email: "alice@example.com" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({ job: { jobId: "job_1", status: "PENDING" } }),
      });

    await api.login("alice@example.com", "password123");
    expect(getAuthToken()).toBe("acc-token-1");

    const res = await api.createJob(
      { type: "email", payload: { to: "b@c.com", subject: "Hi" } },
      "idem-key-1"
    );
    expect(res.job.jobId).toBe("job_1");

    const [, init] = globalThis.fetch.mock.calls[1];
    expect(init.headers.get("Authorization")).toBe("Bearer acc-token-1");
    expect(init.headers.get("Idempotency-Key")).toBe("idem-key-1");
  });

  it("should automatically refresh token on 401 and retry the original request", async () => {
    setAuthToken("expired-token");

    globalThis.fetch
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: new Headers(),
        json: async () => ({ error: "Access token expired" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ accessToken: "fresh-token-2" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ jobs: [], total: 0 }),
      });

    const data = await api.jobs(1, 10);
    expect(data).toEqual({ jobs: [], total: 0 });
    expect(getAuthToken()).toBe("fresh-token-2");
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    expect(globalThis.fetch.mock.calls[2][1].headers.get("Authorization")).toBe(
      "Bearer fresh-token-2"
    );
  });

  it("should dispatch auth:unauthorized and clear token when refresh fails", async () => {
    setAuthToken("expired-token");
    const unauthorizedListener = vi.fn();
    window.addEventListener("auth:unauthorized", unauthorizedListener);

    globalThis.fetch
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: new Headers(),
        json: async () => ({ error: "Expired" }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ message: "Refresh expired" }),
      });

    await expect(api.me()).rejects.toThrow("Expired");
    expect(getAuthToken()).toBeNull();
    expect(unauthorizedListener).toHaveBeenCalledTimes(1);

    window.removeEventListener("auth:unauthorized", unauthorizedListener);
  });

  it("should throw a clear error when API server is unreachable", async () => {
    globalThis.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(api.overview()).rejects.toThrow(/Could not reach the API/);
  });
});
