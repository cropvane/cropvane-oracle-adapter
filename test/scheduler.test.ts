import { afterEach, describe, expect, it, vi } from "vitest";
import { startScheduler } from "../src/scheduler.js";

const log = () => ({ info: vi.fn(), error: vi.fn() });

describe("startScheduler", () => {
  afterEach(() => vi.useRealTimers());

  it("runs each job at start and then on its interval", async () => {
    vi.useFakeTimers();
    const run = vi.fn(() => Promise.resolve("ok"));
    const scheduler = startScheduler([{ name: "a", everyMs: 1000, run }], log());

    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2500);
    expect(run).toHaveBeenCalledTimes(3);
    await scheduler.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("never overlaps a job with itself", async () => {
    vi.useFakeTimers();
    let finish: () => void = () => undefined;
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const logger = log();
    const scheduler = startScheduler([{ name: "slow", everyMs: 1000, run }], logger);

    await vi.advanceTimersByTimeAsync(3000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith({ job: "slow" }, "previous run still going, skipping tick");

    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
    finish();
    await scheduler.stop();
  });

  it("logs a failing job and keeps scheduling it", async () => {
    vi.useFakeTimers();
    const run = vi.fn(() => Promise.reject(new Error("RPC down")));
    const logger = log();
    const scheduler = startScheduler([{ name: "flaky", everyMs: 1000, run }], logger);

    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith({ job: "flaky", err: "RPC down" }, "job failed");
    await scheduler.stop();
  });
});
