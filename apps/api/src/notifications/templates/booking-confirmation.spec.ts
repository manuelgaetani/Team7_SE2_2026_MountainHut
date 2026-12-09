import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bookingChangeEmail, bookingConfirmationEmail } from './booking-confirmation.js';
import type { BookingConfirmationData } from './booking-confirmation.js';

const booking: BookingConfirmationData = {
  fullName: 'Anna Rossi',
  bookingId: 42,
  date: '2026-11-14',
  startTime: '12:30',
  endTime: '13:30',
  partySize: 4,
  requirements: [],
  tables: [{ tableNumber: 2, assignedSeats: 4 }],
};

// The HTML version is full of inline styles: the tests look at its content.
const withoutStyles = (html: string): string => html.replace(/ style="[^"]*"/g, '');

const MANAGE =
  'To change or cancel your booking, sign in and open the profile icon, then My bookings.';

describe('where to manage the booking', () => {
  it.each([
    ['the confirmation', bookingConfirmationEmail],
    ['the change', bookingChangeEmail],
  ])('tells the hiker where to change or cancel it in %s email', (_name, build) => {
    const email = build(booking);
    expect(email.text).toContain(MANAGE);
    expect(withoutStyles(email.html)).toContain(MANAGE);
  });
});

describe('bookingConfirmationEmail', () => {
  it('puts the booking number and the date in the subject', () => {
    expect(bookingConfirmationEmail(booking).subject).toBe(
      'Booking n. 42 confirmed - Saturday, 14 November 2026',
    );
  });

  it('describes the booking in the text version', () => {
    const { text } = bookingConfirmationEmail(booking);
    expect(text).toContain('Hi Anna Rossi');
    expect(text).toContain('Name: Anna Rossi');
    expect(text).toContain('Booking n.: 42');
    expect(text).toContain('Saturday, 14 November 2026');
    expect(text).toContain('12:30 - 13:30');
    expect(text).toContain('4 people');
  });

  it('shows the times of the slot without shifting them to another time zone', () => {
    const { text } = bookingConfirmationEmail({
      ...booking,
      date: '2026-12-31',
      startTime: '23:00',
      endTime: '23:59',
    });
    expect(text).toContain('Thursday, 31 December 2026');
    expect(text).toContain('23:00 - 23:59');
  });

  it('uses the singular for a party of one', () => {
    expect(bookingConfirmationEmail({ ...booking, partySize: 1 }).text).toContain('1 person');
  });

  it('describes the booking in the HTML version', () => {
    const { html } = bookingConfirmationEmail(booking);
    expect(html).toContain('Hi Anna');
    expect(html).toContain('12:30 - 13:30');
  });

  it('omits the requirements when there are none', () => {
    const { text, html } = bookingConfirmationEmail(booking);
    expect(text).not.toContain('Requirements');
    expect(html).not.toContain('Requirements');
  });

  it('shows the requirements of the party', () => {
    const { text, html } = bookingConfirmationEmail({
      ...booking,
      requirements: [{ restrictions: [], allergies: false, description: '2 vegetarians' }],
    });
    expect(text).toContain('Requirements: 2 vegetarians');
    expect(withoutStyles(html)).toContain('<td>2 vegetarians</td>');
  });

  it('shows one line per requirement and marks the ones with allergies', () => {
    const { text, html } = bookingConfirmationEmail({
      ...booking,
      requirements: [
        { restrictions: [], allergies: true, description: '1 peanut allergy' },
        { restrictions: [], allergies: false, description: '2 vegetarians' },
      ],
    });
    expect(text).toContain(
      'Requirements: Allergies (special care needed): 1 peanut allergy\n2 vegetarians',
    );
    expect(withoutStyles(html)).toContain(
      '<td>Allergies (special care needed): 1 peanut allergy<br>2 vegetarians</td>',
    );
  });

  // The three requirements of the example in the MH-05 clarifications, in their order.
  it('marks every requirement with allergies, keeping the order of the hiker', () => {
    const { text, html } = bookingConfirmationEmail({
      ...booking,
      requirements: [
        { restrictions: [], allergies: true, description: '1 vegan, peanut allergy' },
        { restrictions: [], allergies: true, description: '1 shellfish allergy' },
        { restrictions: [], allergies: false, description: '2 vegetarians' },
      ],
    });
    expect(text).toContain(
      'Requirements: Allergies (special care needed): 1 vegan, peanut allergy\n' +
        'Allergies (special care needed): 1 shellfish allergy\n2 vegetarians',
    );
    expect(withoutStyles(html)).toContain(
      '<td>Allergies (special care needed): 1 vegan, peanut allergy<br>' +
        'Allergies (special care needed): 1 shellfish allergy<br>2 vegetarians</td>',
    );
  });

  it('escapes the description of a requirement with allergies in the HTML version', () => {
    const { html } = bookingConfirmationEmail({
      ...booking,
      requirements: [{ restrictions: [], allergies: true, description: '<i>nuts</i> & "milk"' }],
    });
    expect(withoutStyles(html)).toContain(
      '<td>Allergies (special care needed): &lt;i&gt;nuts&lt;/i&gt; &amp; &quot;milk&quot;</td>',
    );
  });

  it('escapes the requirements and keeps their line breaks in the HTML version', () => {
    const { html } = bookingConfirmationEmail({
      ...booking,
      requirements: [
        { restrictions: [], allergies: false, description: 'Celiac\n<b>Nuts</b> & "lactose"' },
      ],
    });
    expect(withoutStyles(html)).toContain(
      '<td>Celiac<br>&lt;b&gt;Nuts&lt;/b&gt; &amp; &quot;lactose&quot;</td>',
    );
  });

  it('escapes the name of the hiker in the HTML version', () => {
    const { html } = bookingConfirmationEmail({
      ...booking,
      fullName: '<script>alert("x")</script>',
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  });

  it('shows every detail of the booking in the HTML version', () => {
    const html = withoutStyles(bookingConfirmationEmail(booking).html);
    expect(html).toContain('>Booking n.</th><td>42</td>');
    expect(html).toContain('>Name</th><td>Anna Rossi</td>');
    expect(html).toContain('>People</th><td>4 people</td>');
    expect(html).toContain('<td>Saturday, 14 November 2026</td>');
    expect(html).toContain('<td>12:30 - 13:30</td>');
  });

  it('shows a summary of the booking in the inbox preview', () => {
    expect(bookingConfirmationEmail(booking).html).toContain(
      '>Saturday, 14 November 2026, 12:30 - 13:30, 4 people</div>',
    );
  });

  it('sends the header photo with the email and shows it in the HTML version', () => {
    const { html, attachments } = bookingConfirmationEmail(booking);
    expect(attachments).toHaveLength(1);
    expect(existsSync(attachments[0].path)).toBe(true);
    expect(html).toContain(`src="cid:${attachments[0].cid}"`);
    expect(html).toContain('alt="Trail leading to Monte Vettore"');
  });

  it('is a complete HTML document with the subject as its title', () => {
    const { html } = bookingConfirmationEmail(booking);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Booking n. 42 confirmed - Saturday, 14 November 2026</title>');
  });

  it('uses the singular for a party of one in the HTML version', () => {
    expect(withoutStyles(bookingConfirmationEmail({ ...booking, partySize: 1 }).html)).toContain(
      '<td>1 person</td>',
    );
  });

  it('keeps the line breaks of Windows-style requirements in the HTML version', () => {
    const { html } = bookingConfirmationEmail({
      ...booking,
      requirements: [{ restrictions: [], allergies: false, description: 'Celiac\r\nNuts' }],
    });
    expect(withoutStyles(html)).toContain('<td>Celiac<br>Nuts</td>');
  });

  it('does not escape twice the requirements', () => {
    const { html } = bookingConfirmationEmail({
      ...booking,
      requirements: [{ restrictions: [], allergies: false, description: '&lt;' }],
    });
    expect(withoutStyles(html)).toContain('<td>&amp;lt;</td>');
  });

  it('shows the name of the hiker in the greeting of the subject-less text', () => {
    expect(bookingConfirmationEmail(booking).text.startsWith('Hi Anna Rossi,')).toBe(true);
  });
});

// MH-06: the email sent after a change carries the new details of the booking.
describe('bookingChangeEmail', () => {
  it('says in the subject that the booking was changed, with its new date', () => {
    expect(bookingChangeEmail(booking).subject).toBe(
      'Booking n. 42 changed - Saturday, 14 November 2026',
    );
  });

  it('tells the hiker that these are the new details', () => {
    const { text, html } = bookingChangeEmail(booking);
    expect(text).toContain('your booking at the hut has been changed. These are its new details.');
    expect(html).toContain('your booking at the hut has been changed.');
    expect(text).not.toContain('booked and confirmed');
  });

  it('shows the new date, time, party size and requirements', () => {
    const { text } = bookingChangeEmail({
      ...booking,
      date: '2026-12-05',
      startTime: '19:00',
      endTime: '21:00',
      partySize: 6,
      requirements: [{ restrictions: [], allergies: false, description: '2 vegans' }],
    });
    expect(text).toContain('Saturday, 5 December 2026');
    expect(text).toContain('19:00 - 21:00');
    expect(text).toContain('6 people');
    expect(text).toContain('Requirements: 2 vegans');
  });

  it('omits the requirements when the change removed them', () => {
    expect(bookingChangeEmail({ ...booking, requirements: [] }).text).not.toContain('Requirements');
  });

  it('escapes the new requirements in the HTML version', () => {
    const { html } = bookingChangeEmail({
      ...booking,
      requirements: [{ restrictions: [], allergies: false, description: '<b>nuts</b>' }],
    });
    expect(html).toContain('&lt;b&gt;nuts&lt;/b&gt;');
    expect(html).not.toContain('<b>nuts</b>');
  });
});

describe('tables of the party (MH-13)', () => {
  const split = [
    { tableNumber: 1, assignedSeats: 3 },
    { tableNumber: 4, assignedSeats: 1 },
  ];

  it.each([
    ['the confirmation', bookingConfirmationEmail],
    ['the change', bookingChangeEmail],
  ])('shows the table of a party seated together in %s email', (_name, build) => {
    const email = build(booking);
    expect(email.text).toContain('Table: 2');
    expect(withoutStyles(email.html)).toContain('>Table</th><td>2</td>');
  });

  it('shows each table with its people for a split party', () => {
    const { text, html } = bookingChangeEmail({ ...booking, tables: split });
    expect(text).toContain('Tables: 1 (3 people), 4 (1 person)');
    expect(withoutStyles(html)).toContain('>Tables</th><td>1 (3 people), 4 (1 person)</td>');
  });

  it('puts the tables after the people', () => {
    const { text } = bookingChangeEmail(booking);
    expect(text.indexOf('People:')).toBeLessThan(text.indexOf('Table:'));
  });

  it('omits the tables when the party has none', () => {
    const { text, html } = bookingConfirmationEmail({ ...booking, tables: [] });
    expect(text).not.toContain('Table');
    expect(withoutStyles(html)).not.toContain('>Table');
  });
});
