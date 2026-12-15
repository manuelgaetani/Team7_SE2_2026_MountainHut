import { describe, expect, it } from 'vitest';
import { hikeAlertEmail } from './hike-alert.js';
import type { HikeAlertData } from './hike-alert.js';

// MH-24 black box: the email to the staff when a hiker is late (R6) and when an alerted hiker is
// back (story clarification, R8). Content: who, how to call them, where, the expected return, how
// late, and the link to the registered hikes.

const overdue: HikeAlertData = {
  kind: 'OVERDUE',
  hoursOverdue: 3,
  hikerName: 'Anna Bianchi',
  hikerPhone: '+39 333 111 2222',
  destination: 'Monte Vettore',
  returnAt: '2026-12-11T18:00',
  completedAt: null,
  timeZone: 'Europe/Rome',
  link: 'https://hut.example.com/staff/hikes',
};

// 19:40 UTC is 20:40 in Rome in December.
const returned: HikeAlertData = {
  ...overdue,
  kind: 'RETURNED',
  hoursOverdue: null,
  completedAt: new Date('2026-12-11T19:40:00.000Z'),
};

describe('hikeAlertEmail', () => {
  describe('OVERDUE', () => {
    const email = hikeAlertEmail(overdue);

    it('says in the subject who is late and by how many hours', () => {
      expect(email.subject).toBe('[EMERGENCY] Missing hiker: Anna Bianchi is 3 hours late');
      expect(email.attachments).toEqual([]);
    });

    it('asks to assess the situation and start the safety procedure', () => {
      for (const body of [email.text, email.html]) {
        expect(body).toContain('has not marked the hike as completed 3 hours after');
        expect(body).toContain('start the safety procedure');
      }
    });

    it('lists the hiker, the mobile, the destination and the expected return', () => {
      expect(email.text).toContain('Hiker: Anna Bianchi');
      expect(email.text).toContain('Mobile: +39 333 111 2222');
      expect(email.text).toContain('Destination: Monte Vettore');
      expect(email.text).toContain('Expected return: Friday 11 December at 18:00');
      expect(email.html).toContain('Friday 11 December at 18:00');
    });

    it('shows the expected return as it is, on the hut clock', () => {
      // No time zone conversion of the stored wall clock.
      const summer = hikeAlertEmail({ ...overdue, returnAt: '2026-07-01T18:00' });
      expect(summer.text).toContain('Expected return: Wednesday 1 July at 18:00');
    });

    it('links to the registered hikes in the text and in the HTML', () => {
      expect(email.text).toContain(
        'Open the registered hikes: https://hut.example.com/staff/hikes',
      );
      expect(email.html).toContain('href="https://hut.example.com/staff/hikes"');
    });

    it('says when the mobile was not provided', () => {
      const noPhone = hikeAlertEmail({ ...overdue, hikerPhone: null });
      expect(noPhone.text).toContain('Mobile: Not provided');
    });

    it.each([2, 6])('counts %i hours, the first and the last alert', (hours) => {
      expect(hikeAlertEmail({ ...overdue, hoursOverdue: hours }).subject).toBe(
        `[EMERGENCY] Missing hiker: Anna Bianchi is ${hours} hours late`,
      );
    });

    // Error guessing: values the check never produces, kept readable.
    it('writes 1 hour in the singular', () => {
      expect(hikeAlertEmail({ ...overdue, hoursOverdue: 1 }).subject).toBe(
        '[EMERGENCY] Missing hiker: Anna Bianchi is 1 hour late',
      );
    });

    it('writes 0 hours when the hours are missing', () => {
      expect(hikeAlertEmail({ ...overdue, hoursOverdue: null }).subject).toBe(
        '[EMERGENCY] Missing hiker: Anna Bianchi is 0 hours late',
      );
    });
  });

  describe('RETURNED', () => {
    const email = hikeAlertEmail(returned);

    it('says in the subject that the hiker is back', () => {
      expect(email.subject).toBe('Hiker back: Anna Bianchi has completed the hike');
    });

    it('says when the hike was completed, in the hut time zone, and that the alerts stop', () => {
      for (const body of [email.text, email.html]) {
        expect(body).toContain(
          'reported as missing, has marked the hike as completed on Friday 11 December at 20:40',
        );
        expect(body).toContain('No further alerts will be sent for this hike.');
      }
    });

    it('leaves out the completion time when it is missing', () => {
      const noTime = hikeAlertEmail({ ...returned, completedAt: null });
      expect(noTime.text).toContain('has marked the hike as completed. No further alerts');
    });

    it('keeps the details and the link', () => {
      expect(email.text).toContain('Destination: Monte Vettore');
      expect(email.text).toContain('https://hut.example.com/staff/hikes');
    });
  });

  it('escapes the values typed by the users in the HTML', () => {
    const email = hikeAlertEmail({
      ...overdue,
      hikerName: '<b>Anna</b>',
      destination: 'Rifugio "Zilioli" & Vettore',
      link: 'https://hut.example.com/staff/hikes?a=1&b=2',
    });
    expect(email.html).not.toContain('<b>Anna</b>');
    expect(email.html).toContain('&lt;b&gt;Anna&lt;/b&gt;');
    expect(email.html).toContain('Rifugio &quot;Zilioli&quot; &amp; Vettore');
    expect(email.html).toContain('href="https://hut.example.com/staff/hikes?a=1&amp;b=2"');
    // The text version is plain text: nothing to escape.
    expect(email.text).toContain('Hiker: <b>Anna</b>');
  });
});
