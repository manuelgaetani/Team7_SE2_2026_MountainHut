import { describe, expect, it } from 'vitest';
import { splitEmergencyContact } from './emergencyContact.ts';

describe('splitEmergencyContact', () => {
  it.each([
    ['Maria Rossi (+39 333 9876543)', 'Maria Rossi', '+39 333 9876543'],
    ['Marco Bianchi · +39 333 999 8888', 'Marco Bianchi', '+39 333 999 8888'],
    ['Luca Verdi - 333 1234567', 'Luca Verdi', '333 1234567'],
    ['Luca Verdi, 333.123.4567', 'Luca Verdi', '333.123.4567'],
  ])('splits "%s" into name and phone', (text, name, phone) => {
    expect(splitEmergencyContact(text)).toEqual({ name, phone });
  });

  it('keeps a number alone as the phone, with no name', () => {
    expect(splitEmergencyContact('+39 333 9876543')).toEqual({
      name: '',
      phone: '+39 333 9876543',
    });
  });

  it.each(['Maria Rossi', 'Call the hut of Rifugio 2', 'Maria Rossi (+39 333 9876543) or Anna'])(
    'keeps "%s" whole when it does not end with a phone number',
    (text) => {
      expect(splitEmergencyContact(text)).toEqual({ name: text, phone: null });
    },
  );
});
