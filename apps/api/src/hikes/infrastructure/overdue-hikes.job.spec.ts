import { Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../config/app-config.js';
import type { CheckOverdueHikes } from '../application/check-overdue-hikes.js';
import { OverdueHikesJob } from './overdue-hikes.job.js';

// MH-24 white box: the check runs every minute (R1), can be turned off with OVERDUE_HIKES_JOB=off,
// is not started twice when a run is still going, and a failed run does not stop the next ones.

// The metadata key set by @Cron (not exported by @nestjs/schedule).
const SCHEDULE_CRON_OPTIONS = 'SCHEDULE_CRON_OPTIONS';
const NOW = new Date('2026-12-11T20:00:00.000Z');

describe('OverdueHikesJob', () => {
  const check = { execute: vi.fn() };
  const config = { overdueHikesJob: true };
  let job: OverdueHikesJob;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    config.overdueHikesJob = true;
    check.execute.mockResolvedValue({ overdueAlerts: [], returnedAlerts: [] });
    job = new OverdueHikesJob(
      check as unknown as CheckOverdueHikes,
      config as unknown as AppConfig,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is scheduled every minute', () => {
    const run = Object.getOwnPropertyDescriptor(OverdueHikesJob.prototype, 'run')?.value as object;
    expect(Reflect.getMetadata(SCHEDULE_CRON_OPTIONS, run)).toMatchObject({
      cronTime: CronExpression.EVERY_MINUTE,
      name: 'overdue-hikes',
    });
  });

  it('runs the check with the current time', async () => {
    await job.run();
    expect(check.execute).toHaveBeenCalledOnce();
    expect(check.execute).toHaveBeenCalledWith(NOW);
  });

  it('does nothing when turned off (OVERDUE_HIKES_JOB=off)', async () => {
    config.overdueHikesJob = false;
    await job.run();
    expect(check.execute).not.toHaveBeenCalled();
  });

  it('skips a run while the previous one is still going', async () => {
    let finish: () => void = () => undefined;
    check.execute.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ overdueAlerts: [], returnedAlerts: [] });
        }),
    );

    const slow = job.run();
    await job.run();
    expect(check.execute).toHaveBeenCalledOnce();

    finish();
    await slow;
    await job.run();
    expect(check.execute).toHaveBeenCalledTimes(2);
  });

  it('logs a failed run and runs again the next minute', async () => {
    check.execute.mockRejectedValueOnce(new Error('database down'));

    await expect(job.run()).resolves.toBeUndefined();
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Overdue hikes check failed',
      expect.any(Error),
    );

    await job.run();
    expect(check.execute).toHaveBeenCalledTimes(2);
  });
});
