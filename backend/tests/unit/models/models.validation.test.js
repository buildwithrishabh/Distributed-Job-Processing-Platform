import { describe, it, expect } from "vitest";
import mongoose from "mongoose";
import { createRequire } from "module";
const require = createRequire(import.meta.url);

const User = require("../../../src/models/user");
const Job = require("../../../src/models/job");
const Schedule = require("../../../src/models/schedule");
const ScheduleExecution = require("../../../src/models/scheduleExecution");

describe("Models: Mongoose Schema Validation & Indexes", () => {
  it("User model should enforce required fields, email normalization, and role enum", () => {
    const invalidUser = new User({ role: "superadmin", password: "123" });
    const err = invalidUser.validateSync();

    expect(err.errors.name).toBeDefined();
    expect(err.errors.email).toBeDefined();
    expect(err.errors.password).toBeDefined();
    expect(err.errors.role).toBeDefined();

    const validUser = new User({
      name: "  Alice  ",
      email: "  ALICE@EXAMPLE.COM ",
      password: "hashedpassword123",
    });
    expect(validUser.validateSync()).toBeUndefined();
    expect(validUser.email).toBe("alice@example.com");
    expect(validUser.name).toBe("Alice");
    expect(validUser.role).toBe("user");
  });

  it("Job model should enforce required jobId/type, status/type enums, and partial unique idempotency index", () => {
    const invalidJob = new Job({ type: "sms", status: "UNKNOWN" });
    const err = invalidJob.validateSync();

    expect(err.errors.jobId).toBeDefined();
    expect(err.errors.type).toBeDefined();
    expect(err.errors.status).toBeDefined();

    const validJob = new Job({
      jobId: "job_123",
      type: "email",
      userId: new mongoose.Types.ObjectId(),
    });
    expect(validJob.validateSync()).toBeUndefined();
    expect(validJob.status).toBe("PENDING");
    expect(validJob.maxAttempts).toBe(3);

    const indexes = Job.schema.indexes();
    const idempIndex = indexes.find(([fields]) => fields.userId === 1 && fields.idempotencyKey === 1);
    expect(idempIndex).toBeDefined();
    expect(idempIndex[1].unique).toBe(true);
  });

  it("Schedule model should enforce required fields and valid enums", () => {
    const invalidSchedule = new Schedule({
      scheduleType: "WEEKLY",
      misfirePolicy: "RETRY_ALL",
      jobType: "webhook",
    });
    const err = invalidSchedule.validateSync();

    expect(err.errors.scheduleId).toBeDefined();
    expect(err.errors.userId).toBeDefined();
    expect(err.errors.name).toBeDefined();
    expect(err.errors.scheduleType).toBeDefined();
    expect(err.errors.misfirePolicy).toBeDefined();
    expect(err.errors.jobType).toBeDefined();
  });

  it("ScheduleExecution model should validate status enum and required fields", () => {
    const invalidExec = new ScheduleExecution({ status: "BOGUS" });
    const err = invalidExec.validateSync();

    expect(err.errors.scheduleId).toBeDefined();
    expect(err.errors.userId).toBeDefined();
    expect(err.errors.scheduledFor).toBeDefined();
    expect(err.errors.status).toBeDefined();
  });
});
