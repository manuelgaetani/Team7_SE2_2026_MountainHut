import { Injectable, Logger } from '@nestjs/common';
import type { RegisteredHike } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import { decideHikeCompletion } from '../domain/hike-completion-policy.js';
import { localMoment } from '../domain/hike-registration-policy.js';
import { CheckOverdueHikes } from './check-overdue-hikes.js';
import { HikesRepository } from './hikes.repository.port.js';
import { toRegisteredHike } from './to-registered-hike.js';

// MH-22: a hiker marks their hike as safely completed, so the hut knows no follow-up is needed.
// Before the departure this cancels the hike.
@Injectable()
export class CompleteHike {
  private readonly logger = new Logger(CompleteHike.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: HikesRepository,
    private readonly config: AppConfig,
    private readonly overdueCheck: CheckOverdueHikes,
  ) {}

  // userId is the logged-in hiker: it comes from the token. 403 without a hiker profile; 404 if
  // the hike does not exist or belongs to another hiker; 409 if it is already completed or
  // cancelled.
  async execute(userId: number, hikeId: number, now: Date): Promise<RegisteredHike> {
    const hike = await this.uow.run(async () => {
      const hikerId = await this.repo.findHikerIdByUserId(userId);
      if (!hikerId) {
        throw new DomainError('FORBIDDEN', 'A hiker profile is required to complete a hike');
      }

      const found = await this.repo.lockHike(hikeId);
      // Someone else's hike looks like a missing one: its id must not be revealed (as for MH-08).
      if (!found || found.hikerId !== hikerId) {
        throw new DomainError('NOT_FOUND', 'Hike not found');
      }

      const decision = decideHikeCompletion(found, localMoment(now, this.config.bookingTimeZone));
      if (!decision.ok) {
        throw new DomainError(
          'CONFLICT',
          decision.reason === 'ALREADY_CANCELLED'
            ? 'This hike is already cancelled'
            : 'This hike is already marked as completed',
        );
      }
      return this.repo.complete(hikeId, now, decision.cancelled);
    });

    // MH-24: tell the staff at once that a hiker already alerted as missing is back, without
    // waiting for the next minute check (which would raise it anyway). Not awaited: a failure
    // here never changes the answer to the hiker.
    if (!hike.cancelled) {
      this.overdueCheck.executeReturned(now).catch((err: unknown) => {
        this.logger.error(`Returned alert of hike ${hikeId} not raised`, err);
      });
    }

    return toRegisteredHike(hike);
  }
}
