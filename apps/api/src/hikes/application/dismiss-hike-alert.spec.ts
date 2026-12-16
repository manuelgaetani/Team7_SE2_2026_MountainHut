import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { DismissHikeAlert } from './dismiss-hike-alert.js';
import type { HikeAlertsRepository } from './hike-alerts.repository.port.js';

// MH-24 black box: a staff member closes a pop-up for themselves only (R10). Closing it again is
// not an error; an unknown or skipped alert is NOT_FOUND (404).

const NOW = new Date('2026-12-11T20:05:00.000Z');

describe('DismissHikeAlert', () => {
  const make = (dismissed: boolean) => {
    const dismiss = vi.fn().mockResolvedValue(dismissed);
    return {
      dismiss,
      useCase: new DismissHikeAlert({ dismiss } as unknown as HikeAlertsRepository),
    };
  };

  it('closes the pop-up for the staff member', async () => {
    const { dismiss, useCase } = make(true);
    await expect(useCase.execute(5, 31, NOW)).resolves.toBeUndefined();
    expect(dismiss).toHaveBeenCalledWith(31, 5, NOW);
  });

  it('accepts closing the same pop-up twice', async () => {
    const { useCase } = make(true);
    await useCase.execute(5, 31, NOW);
    await expect(useCase.execute(5, 31, NOW)).resolves.toBeUndefined();
  });

  it('throws NOT_FOUND for an alert that does not exist or was skipped', async () => {
    const { useCase } = make(false);
    const error = await useCase.execute(5, 999, NOW).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: 'NOT_FOUND', message: 'Alert not found' });
  });
});
