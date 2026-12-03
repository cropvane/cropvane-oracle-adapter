import type { JobLog } from "./jobs/fetch.js";

export interface ScheduledJob {
  name: string;
  everyMs: number;
  run: () => Promise<unknown>;
}

export interface Scheduler {
  /** Stops the timers and waits for any run in progress. */
  stop: () => Promise<void>;
}

/**
 * Runs each job once at start and then every `everyMs`. A job never overlaps
 * itself: a tick that finds the previous run still going is skipped. Errors
 * are logged and the job runs again on its next tick.
 */
export function startScheduler(jobs: ScheduledJob[], log: JobLog): Scheduler {
  const running = new Map<string, Promise<void>>();
  const tick = (job: ScheduledJob) => {
    if (running.has(job.name)) {
      log.info({ job: job.name }, "previous run still going, skipping tick");
      return;
    }
    const started = Date.now();
    const run = job
      .run()
      .then(
        (result) => {
          log.info({ job: job.name, ms: Date.now() - started, result }, "job finished");
        },
        (error: unknown) => {
          const err = error instanceof Error ? error.message : String(error);
          log.error({ job: job.name, err }, "job failed");
        },
      )
      .finally(() => running.delete(job.name));
    running.set(job.name, run);
  };

  const timers = jobs.map((job) => {
    tick(job);
    return setInterval(() => {
      tick(job);
    }, job.everyMs);
  });

  return {
    stop: async () => {
      timers.forEach(clearInterval);
      await Promise.all(running.values());
    },
  };
}
