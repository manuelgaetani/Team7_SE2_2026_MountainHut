import { describe, expect, it } from 'vitest';
import {
  HIKE_OVERDUE_CATCH_UP_HOURS,
  HIKE_OVERDUE_FIRST_HOUR,
  HIKE_OVERDUE_LAST_HOUR,
} from './hike-alerts.js';

// MH-24 white box: the alert window the story fixes, which the check and the UI rely on.
describe('hike alert window', () => {
  it('alerts from the 2nd to the 6th hour after the expected return', () => {
    expect(HIKE_OVERDUE_FIRST_HOUR).toBe(2);
    expect(HIKE_OVERDUE_LAST_HOUR).toBe(6);
  });

  it('catches up only hikes expected back within 24 hours', () => {
    expect(HIKE_OVERDUE_CATCH_UP_HOURS).toBe(24);
    expect(HIKE_OVERDUE_CATCH_UP_HOURS).toBeGreaterThan(HIKE_OVERDUE_LAST_HOUR);
  });
});
