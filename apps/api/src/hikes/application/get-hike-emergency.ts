import { Injectable } from '@nestjs/common';
import type { HikeEmergency } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { decideEmergencyAccess, type EmergencyRefusal } from '../domain/hike-emergency-policy.js';
import { instantOf } from '../domain/hut-instant.js';
import { HikesRepository } from './hikes.repository.port.js';
import { toRegisteredHike } from './to-registered-hike.js';

const REFUSALS: Record<EmergencyRefusal, () => DomainError> = {
  CANCELLED: () => new DomainError('CONFLICT', 'This hike was cancelled: it is not an emergency'),
  COMPLETED: () =>
    new DomainError(
      'CONFLICT',
      'The hiker has marked this hike as completed: it is not an emergency any more',
    ),
  NOT_OVERDUE: () =>
    new DomainError(
      'UNPROCESSABLE',
      'This hike is not overdue: its emergency details are available 2 hours after the expected return',
    ),
};

// MH-25: the warden reads everything about an overdue hike to organise a rescue: route, passage
// points, check-in, the hiker with their emergency contact and notes, and the whole party. Only
// while the hike is overdue (MH-24 rule); 404 if it does not exist.
@Injectable()
export class GetHikeEmergency {
  constructor(
    private readonly repo: HikesRepository,
    private readonly config: AppConfig,
  ) {}

  async execute(hikeId: number, now: Date): Promise<HikeEmergency> {
    const hike = await this.repo.findWithEmergencyContact(hikeId);
    if (!hike) throw new DomainError('NOT_FOUND', 'Hike not found');

    // The expected return is a moment of the hut's wall clock: the time since then is counted in
    // real hours, across a daylight saving switch too.
    const expectedReturn = instantOf(hike.returnAt, this.config.bookingTimeZone);
    const access = decideEmergencyAccess(hike, expectedReturn, now);
    if (!access.ok) throw REFUSALS[access.reason]();

    const registered = toRegisteredHike(hike);
    return {
      ...registered,
      partySize: registered.partySize ?? null,
      partyMembers: registered.partyMembers ?? [],
      hiker: hike.hiker,
      expectedReturnAt: expectedReturn.toISOString(),
    };
  }
}
