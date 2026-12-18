import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);

const mockRedis = {
  set: vi.fn(),
  del: vi.fn(),
  scan: vi.fn(),
  mget: vi.fn(),
  on: vi.fn(),
};

require.cache[require.resolve("../../../src/config/redis")] = {
  id: require.resolve("../../../src/config/redis"),
  filename: require.resolve("../../../src/config/redis"),
  loaded: true,
  exports: mockRedis,
};

delete require.cache[require.resolve("../../../src/utils/heartBeat")];
const { startWorkerHeartBeat, getActiveWorker } = require("../../../src/utils/heartBeat");

describe("Utils: heartBeat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should send initial heartbeat with 30s TTL and delete key on stop", async () => {
    mockRedis.set.mockResolvedValue("OK");
    mockRedis.del.mockResolvedValue(1);

    const stop = startWorkerHeartBeat("worker_alpha");
    await new Promise((r) => setTimeout(r, 10));

    expect(mockRedis.set).toHaveBeenCalledWith(
      "worker:heartbeat:worker_alpha",
      expect.stringContaining('"workerId":"worker_alpha"'),
      "EX",
      30
    );

    await stop();
    expect(mockRedis.del).toHaveBeenCalledWith("worker:heartbeat:worker_alpha");
  });

  it("should return empty array when no active worker keys exist", async () => {
    mockRedis.scan.mockResolvedValue(["0", []]);

    const workers = await getActiveWorker();
    expect(workers).toEqual([]);
    expect(mockRedis.mget).not.toHaveBeenCalled();
  });

  it("should classify worker health as HEALTHY, STALE, or DEAD based on lastSeenTimestamp", async () => {
    const now = Date.now();
    mockRedis.scan.mockResolvedValue([
      "0",
      ["worker:heartbeat:w1", "worker:heartbeat:w2", "worker:heartbeat:w3"],
    ]);
    mockRedis.mget.mockResolvedValue([
      JSON.stringify({ workerId: "w1", lastSeenTimestamp: now - 2000 }),
      JSON.stringify({ workerId: "w2", lastSeenTimestamp: now - 20000 }),
      JSON.stringify({ workerId: "w3", lastSeenTimestamp: now - 35000 }),
    ]);

    const workers = await getActiveWorker();
    expect(workers).toHaveLength(3);
    expect(workers[0]).toMatchObject({ workerId: "w1", health: "HEALTHY" });
    expect(workers[1]).toMatchObject({ workerId: "w2", health: "STALE" });
    expect(workers[2]).toMatchObject({ workerId: "w3", health: "DEAD" });
  });
});
