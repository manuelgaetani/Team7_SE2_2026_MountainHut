import { Injectable } from '@nestjs/common';
import type { RegisteredHike, Role } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import { decideHikeCheckIn } from '../domain/hike-check-in-policy.js';
import { localMoment } from '../domain/hike-registration-policy.js';
import { HikesRepository } from './hikes.repository.port.js';
import { toRegisteredHike } from './to-registered-hike.js';

// MH-21: the hiker (own hike) or the staff (any hike) confirm that a hike has started.
@Injectable()
export class CheckInHike {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: HikesRepository,
    private readonly config: AppConfig,
  ) {}

  // 404 for an unknown hike; 403 if a hiker checks in a hike that is not theirs; 409 before the
  // departure, from the expected return on, or once the hike is completed or cancelled (MH-22). A
  // hike already checked in is returned unchanged, with the time of the first check-in.
  async execute(userId: number, role: Role, hikeId: number, now: Date): Promise<RegisteredHike> {
    const hike = await this.uow.run(async () => {
      const found = await this.repo.findById(hikeId);
      if (!found) throw new DomainError('NOT_FOUND', 'Hike not found');

      if (role === 'HIKER') {
        const hikerId = await this.repo.findHikerIdByUserId(userId);
        if (hikerId !== found.hikerId) {
          throw new DomainError('FORBIDDEN', 'You can check in only your own hikes');
        }
      }

      if (found.checkedInAt) return found;
      // MH-22: a completed or cancelled hike is closed, the hut follows it no more.
      if (found.completedAt) throw new DomainError('CONFLICT', 'This hike is already closed');

      const decision = decideHikeCheckIn(
        found.departureAt,
        found.returnAt,
        localMoment(now, this.config.bookingTimeZone),
      );
      if (!decision.ok) {
        throw new DomainError(
          'CONFLICT',
          decision.reason === 'NOT_STARTED'
            ? 'The hike has not started yet'
            : 'The hike is already over',
        );
      }

      await this.repo.markCheckedIn(hikeId, now);
      // Read again: if another check-in got there first, its time is the one kept.
      const updated = await this.repo.findById(hikeId);
      if (!updated) throw new DomainError('NOT_FOUND', 'Hike not found');
      return updated;
    });

    return toRegisteredHike(hike);
  }
}
