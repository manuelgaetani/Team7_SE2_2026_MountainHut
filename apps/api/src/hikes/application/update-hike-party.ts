import { Injectable } from '@nestjs/common';
import type { RegisteredHike, UpdateHikePartyData } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import { decideHikePartyChange } from '../domain/hike-party-policy.js';
import { localMoment } from '../domain/hike-registration-policy.js';
import { HikesRepository } from './hikes.repository.port.js';
import { toHikeParty } from './to-hike-party.js';
import { toRegisteredHike } from './to-registered-hike.js';

const CLOSED_MESSAGE = {
  COMPLETED: 'This hike is already marked as completed',
  CANCELLED: 'This hike is already cancelled',
} as const;

// MH-23 (story clarification): the hiker gives or changes the party of a hike until it starts.
@Injectable()
export class UpdateHikeParty {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: HikesRepository,
    private readonly config: AppConfig,
  ) {}

  // userId is the logged-in hiker: it comes from the token. The party sent replaces the stored
  // one. 403 without a hiker profile; 404 if the hike does not exist or belongs to another hiker;
  // 409 if it is completed or cancelled; 422 if its departure has already come.
  async execute(
    userId: number,
    hikeId: number,
    input: UpdateHikePartyData,
    now: Date,
  ): Promise<RegisteredHike> {
    const hike = await this.uow.run(async () => {
      const hikerId = await this.repo.findHikerIdByUserId(userId);
      if (!hikerId) {
        throw new DomainError('FORBIDDEN', 'A hiker profile is required to change a party');
      }

      // Locked, so a completion or another change of the same hike waits for this one.
      const found = await this.repo.lockHike(hikeId);
      // Someone else's hike looks like a missing one: its id must not be revealed (as for MH-22).
      if (!found || found.hikerId !== hikerId) {
        throw new DomainError('NOT_FOUND', 'Hike not found');
      }

      const decision = decideHikePartyChange(found, localMoment(now, this.config.bookingTimeZone));
      if (!decision.ok) {
        if (decision.reason === 'STARTED') {
          throw new DomainError(
            'UNPROCESSABLE',
            'The party can be changed only before the planned departure',
          );
        }
        throw new DomainError('CONFLICT', CLOSED_MESSAGE[decision.reason]);
      }
      return this.repo.replaceParty(hikeId, toHikeParty(input));
    });

    return toRegisteredHike(hike);
  }
}
