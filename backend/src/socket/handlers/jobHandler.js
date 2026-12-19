const mongoose = require("mongoose");
const Job = require("../../models/job");
const logger = require("../../utils/logger");

const isValidJobIdentifier = (id) => {
  if (typeof id !== "string" || !id) return false;
  return mongoose.isObjectIdOrHexString(id) || /^job_[a-zA-Z0-9_-]+$/.test(id);
};

const registerJobHandlers = (io, socket) => {
  socket.on("job:subscribe", async (jobId) => {
    try {
      if (!isValidJobIdentifier(jobId)) {
        return socket.emit("job:error", {
          message: "Invalid job ID",
        });
      }

      const query = mongoose.isObjectIdOrHexString(jobId)
        ? { _id: jobId, userId: socket.user._id }
        : { jobId, userId: socket.user._id };

      // Check whether the job belongs to the logged-in user
      const job = await Job.findOne(query).select("_id jobId status");

      if (!job) {
        return socket.emit("job:error", {
          message: "Job not found or access denied",
        });
      }

      // Authorized: allow joining the job room (support both jobId and _id rooms)
      if (job.jobId) {
        socket.join(`job:${job.jobId}`);
      }
      if (job._id) {
        socket.join(`job:${job._id}`);
      }

      // Send current persisted status on join to close the race where a fast
      // job transitions before socket.join finishes.
      if (job.status) {
        socket.emit("job:state", {
          jobId: job.jobId || job._id.toString(),
          status: job.status,
        });
      }
    } catch (error) {
      logger.error({ err: error }, "Job subscription failed");

      socket.emit("job:error", {
        message: "Unable to subscribe to job",
      });
    }
  });

  socket.on("job:unsubscribe", (jobId) => {
    if (!isValidJobIdentifier(jobId)) {
      return;
    }
    socket.leave(`job:${jobId}`);
  });
};

module.exports = { registerJobHandlers };
