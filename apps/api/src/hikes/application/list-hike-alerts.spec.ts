import { describe, expect, it, vi } from 'vitest';
import type { StaffHikeAlert } from '@mountain-hut/shared';
import type { HikeAlertsRepository } from './hike-alerts.repository.port.js';
import { ListHikeAlerts } from './list-hike-alerts.js';

// MH-24 black box: the pop-ups a staff member still has to see (R9). Which alerts are shown is
// decided by the repository (see prisma-hike-alerts.repository.spec.ts).

const alert: StaffHikeAlert = {
  id: 31,
  kind: 'OVERDUE',
  hoursOverdue: 3,
  createdAt: '2026-12-11T20:00:00.000Z',
  hike: {
    id: 12,
    destination: 'Monte Vettore',
    returnDate: '2026-12-11',
    returnTime: '18:00',
    completedAt: null,
  },
  hiker: { fullName: 'Anna Bianchi', phone: '+39 333 111 2222' },
};

describe('ListHikeAlerts', () => {
  it('returns the alerts of the logged-in staff member', async () => {
    const findForStaff = vi.fn().mockResolvedValue([alert]);
    const useCase = new ListHikeAlerts({ findForStaff } as unknown as HikeAlertsRepository);

    await expect(useCase.execute(5)).resolves.toEqual([alert]);
    expect(findForStaff).toHaveBeenCalledWith(5);
  });

  it('returns an empty list when there is nothing to show', async () => {
    const findForStaff = vi.fn().mockResolvedValue([]);
    const useCase = new ListHikeAlerts({ findForStaff } as unknown as HikeAlertsRepository);

    await expect(useCase.execute(5)).resolves.toEqual([]);
  });
});
