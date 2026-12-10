import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppConfig } from '../../config/app-config.js';
import { CheckOverdueHikes } from '../application/check-overdue-hikes.js';

// MH-24: runs the overdue check every minute, unless OVERDUE_HIKES_JOB=off (tests that do not
// cover MH-24). A run still going when the next minute comes is not started twice; another
// instance of the API running the check together is safe (the hike row is locked).
@Injectable()
export class OverdueHikesJob {
  private readonly logger = new Logger(OverdueHikesJob.name);
  private running = false;

  constructor(
    private readonly check: CheckOverdueHikes,
    private readonly config: AppConfig,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'overdue-hikes' })
  async run(): Promise<void> {
    if (!this.config.overdueHikesJob || this.running) return;
    this.running = true;
    try {
      await this.check.execute(new Date());
    } catch (err) {
      this.logger.error('Overdue hikes check failed', err);
    } finally {
      this.running = false;
    }
  }
}
