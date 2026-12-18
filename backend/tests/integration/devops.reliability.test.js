import { describe, it, expect, afterEach } from "vitest";
import request from "supertest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);

const loadFreshApp = (envOverrides = {}) => {
  const prevEnv = {};
  for (const [k, v] of Object.entries(envOverrides)) {
    prevEnv[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }

  delete require.cache[require.resolve("../../src/app")];
  const app = require("../../src/app");

  return {
    app,
    restore: () => {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      delete require.cache[require.resolve("../../src/app")];
    },
  };
};

describe("DevOps & Reliability: CORS, Security Headers, Observability", () => {
  let cleanup = null;

  afterEach(() => {
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
  });

  it("should allow configured CLIENT_URL with trailing slash stripped in production CORS", async () => {
    const loaded = loadFreshApp({
      NODE_ENV: "production",
      CLIENT_URL: "https://distributed-job-processing-platform.vercel.app/",
    });
    cleanup = loaded.restore;

    const res = await request(loaded.app)
      .get("/health")
      .set("Origin", "https://distributed-job-processing-platform.vercel.app");

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(
      "https://distributed-job-processing-platform.vercel.app"
    );
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  }, 25000);

  it("should block unknown origins in production CORS", async () => {
    const loaded = loadFreshApp({
      NODE_ENV: "production",
      CLIENT_URL: "https://distributed-job-processing-platform.vercel.app/",
    });
    cleanup = loaded.restore;

    const res = await request(loaded.app)
      .get("/health")
      .set("Origin", "https://untrusted-origin.example.com");

    expect(res.status).toBe(500);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("should allow localhost origin in development mode even when CLIENT_URL points to production", async () => {
    const loaded = loadFreshApp({
      NODE_ENV: "development",
      CLIENT_URL: "https://distributed-job-processing-platform.vercel.app/",
    });
    cleanup = loaded.restore;

    const res = await request(loaded.app)
      .get("/health")
      .set("Origin", "http://localhost:5173");

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("should expose Prometheus /metrics and exclude /metrics from http_request_total", async () => {
    const loaded = loadFreshApp({ NODE_ENV: "test" });
    cleanup = loaded.restore;

    // Trigger one normal route so http_request_total has a known route sample
    await request(loaded.app).get("/health");
    const metricsRes = await request(loaded.app).get("/metrics");

    expect(metricsRes.status).toBe(200);
    expect(metricsRes.headers["content-type"]).toContain("text/plain");
    expect(metricsRes.text).toContain("http_request_duration_seconds");
    expect(metricsRes.text).toContain("http_request_total");
    expect(metricsRes.text).not.toContain('route="/metrics"');
  });
});
