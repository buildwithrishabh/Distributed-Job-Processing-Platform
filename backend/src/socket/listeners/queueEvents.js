const { QueueEvents } = require("bullmq");
const bullMQConnection = require("../../config/queueConnection");
const { QUEUE_NAME } = require("../../queues/job.queue");
const Job = require("../../models/job");
const logger = require("../../utils/logger");
const {
  jobsProcessedTotal,
  jobExecutionDuration,
} = require("../../utils/metrics");

const recordJobExecutionMetrics = (dbJob, statusLabel, endTime) => {
  const jobType = dbJob?.type || "unknown";
  jobsProcessedTotal.inc({ job_type: jobType, status: statusLabel });

  if (dbJob?.startedAt) {
    const startMs = new Date(dbJob.startedAt).getTime();
    const endMs = endTime ? new Date(endTime).getTime() : Date.now();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      jobExecutionDuration.observe(
        { job_type: jobType, status: statusLabel },
        (endMs - startMs) / 1000,
      );
    }
  }
};

const startQueueEventListener = (io) => {
  const queueEvents = new QueueEvents(QUEUE_NAME, {
    connection: bullMQConnection,
  });

  queueEvents.on("error", (err) => {
    logger.error({ err }, "[QueueEvents] Redis stream listener error");
  });

  // 1. Job started processing
  queueEvents.on("active", async ({ jobId }) => {
    try {
      const dbJob = await Job.findOne({ jobId }).select("userId type status");
      if (dbJob?.userId) {
        io.to(`user:${dbJob.userId}`).emit("job:updated", {
          jobId,
          status: "PROCESSING",
        });
      }
      io.to(`job:${jobId}`).emit("job:state", { jobId, status: "PROCESSING" });
    } catch (err) {
      logger.error({ err, jobId }, "[QueueEvents] Error handling active event");
    }
  });

  // 2. Real-time progress updated (e.g. 25% , 50% , 100%)
  queueEvents.on("progress", ({ jobId, data }) => {
    // Progress emitted to clients currently inspecting this job
    io.to(`job:${jobId}`).emit("job:progress", { jobId, progress: data });
  });

  // 3. Job completed successfully
  queueEvents.on("completed", async ({ jobId, returnvalue }) => {
    try {
      const dbJob = await Job.findOne({ jobId }).select(
        "userId type startedAt completedAt status",
      );
      recordJobExecutionMetrics(dbJob, "completed", dbJob?.completedAt);

      if (dbJob?.userId) {
        io.to(`user:${dbJob.userId}`).emit("job:updated", {
          jobId,
          status: "COMPLETED",
          completedAt: dbJob.completedAt,
        });
      }
      io.to(`job:${jobId}`).emit("job:completed", {
        jobId,
        status: "COMPLETED",
        result: returnvalue,
      });
    } catch (error) {
      logger.error(
        { error, jobId },
        "[QueueEvents] Error handling completed event",
      );
    }
  });

  queueEvents.on("failed", async ({ jobId, failedReason }) => {
    try {
      const dbJob = await Job.findOne({ jobId }).select(
        "userId type status attempts maxAttempts startedAt failedAt",
      );

      // Stop if the job does not exist in the database
      if (!dbJob) {
        logger.warn(
          { jobId },
          "[QueueEvents] Failed event received for unknown job",
        );
        return;
      }

      // Avoid emitting stale "PROCESSING" status if BullMQ's failed event fires
      // before worker.on("failed") finishes persisting RETRYING/DEAD to MongoDB.
      const resolvedStatus =
        dbJob.status && !["PENDING", "PROCESSING"].includes(dbJob.status)
          ? dbJob.status
          : dbJob.attempts >= (dbJob.maxAttempts || 3)
            ? "DEAD"
            : "RETRYING";

      recordJobExecutionMetrics(
        dbJob,
        resolvedStatus === "DEAD" ? "dead" : "failed",
        dbJob.failedAt,
      );

      if (dbJob.userId) {
        io.to(`user:${dbJob.userId}`).emit("job:updated", {
          jobId,
          status: resolvedStatus,
          attempts: dbJob.attempts,
          error: failedReason,
        });
      }

      // Emit only when the database job exists
      io.to(`job:${jobId}`).emit("job:failed", {
        jobId,
        status: resolvedStatus,
        reason: failedReason,
      });
    } catch (err) {
      logger.error({ err, jobId }, "[QueueEvents] Error handling failed event");
    }
  });

  logger.info("[QueueEvents] BullMQ queue event listener started");

  // Return cleanup function for graceful shutdown
  return async () => {
    logger.info("[QueueEvents] Closing queue event listener");

    await queueEvents.close();

    logger.info("[QueueEvents] Queue event listener closed");
  };
};

module.exports = { startQueueEventListener };
