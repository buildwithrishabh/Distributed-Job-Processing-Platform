require("dotenv").config();
const { z } = require("zod");

const DEFAULT_JWT_SECRET = "super_secret_jwt_key_change_in_production";
const DEFAULT_ACCESS_SECRET = "super_secret_access_token_key";
const DEFAULT_REFRESH_SECRET = "super_secret_refresh_token_key";

const envSchema = z
  .object({
    PORT: z.coerce.number().default(5000),

    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),

    MONGO_URI: z
      .string()
      .min(1)
      .default(process.env.MONGODB_URI || "mongodb://localhost:27017/job_platform"),

    REDIS_URL: z.string().optional().default(""),

    REDIS_HOST: z.string().default("localhost"),

    REDIS_PORT: z.coerce.number().default(6379),

    REDIS_PASSWORD: z.string().optional().default(""),

    CLIENT_URL: z.string().optional().default("http://localhost:5173"),

    WORKER_ID: z.string().optional().default("worker_1"),

    WORKER_CONCURRENCY: z.coerce.number().positive().default(5),

    JWT_SECRET: z
      .string()
      .min(10, "JWT_SECRET must be at least 10 characters")
      .default(DEFAULT_JWT_SECRET),

    ACCESS_TOKEN_SECRET: z
      .string()
      .default(DEFAULT_ACCESS_SECRET),

    ACCESS_TOKEN_EXPIRES_IN: z.string().default("15m"),

    REFRESH_TOKEN_SECRET: z
      .string()
      .default(DEFAULT_REFRESH_SECRET),

    REFRESH_TOKEN_EXPIRES_IN: z.string().default("7d"),

    MAX_QUEUE_CAPACITY: z.coerce.number().positive().default(1000),

    RATE_LIMIT_MAX_REQUESTS: z.coerce.number().positive().default(10),

    RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().positive().default(60),

    BREVO_API_KEY: z.string().optional().default(""),

    BREVO_SENDER_EMAIL: z.string().optional().default("noreply@example.com"),

    BREVO_SENDER_NAME: z.string().optional().default("Distributed Job Platform"),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== "production") return;

    const checks = [
      ["JWT_SECRET", data.JWT_SECRET, DEFAULT_JWT_SECRET],
      ["ACCESS_TOKEN_SECRET", data.ACCESS_TOKEN_SECRET, DEFAULT_ACCESS_SECRET],
      ["REFRESH_TOKEN_SECRET", data.REFRESH_TOKEN_SECRET, DEFAULT_REFRESH_SECRET],
    ];

    for (const [key, value, defaultVal] of checks) {
      if (!value || value === defaultVal) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} must be explicitly configured with a non-default secret in production`,
        });
      }
    }
  });

const env = envSchema.parse(process.env);

module.exports = env;