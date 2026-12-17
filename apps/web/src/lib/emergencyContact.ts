export interface EmergencyContactParts {
  name: string;
  phone: string | null;
}

// The characters a phone number is written with: "+39 333 987.65-43".
const PHONE_CHARS = new Set([...'0123456789+ ./-']);
// What separates the name from the number: spaces, brackets, dots, dashes, commas.
const SEPARATORS = new Set([...' (·,;:–-']);
// Shorter runs of digits are not a phone number ("Rifugio 2").
const MIN_PHONE_LENGTH = 7;

const isDigit = (c: string): boolean => c >= '0' && c <= '9';

// The text without the given characters at its end. A plain loop, no regular expression: the
// time grows with the length of the text and nothing else.
function trimEndOf(text: string, chars: Set<string>): string {
  let end = text.length;
  while (end > 0 && chars.has(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

// The emergency contact is free text ("Maria Rossi (+39 333 9876543)"). When it ends with a
// phone number, the name and the number are shown apart; otherwise the text stays whole.
export function splitEmergencyContact(text: string): EmergencyContactParts {
  const whole = { name: text.trim(), phone: null };
  let body = text.trimEnd();
  if (body.endsWith(')')) body = body.slice(0, -1);

  // Walk back from the end over the characters of a phone number.
  let start = body.length;
  while (start > 0 && PHONE_CHARS.has(body[start - 1])) start -= 1;
  // The number starts at its first digit or at a leading "+".
  while (start < body.length && !isDigit(body[start]) && body[start] !== '+') start += 1;

  const phone = body.slice(start).trim();
  const wellFormed =
    phone.length >= MIN_PHONE_LENGTH &&
    isDigit(phone[phone.length - 1]) &&
    !phone.includes('+', 1) &&
    (isDigit(phone[0]) || isDigit(phone[1]));
  if (!wellFormed) return whole;

  return { name: trimEndOf(body.slice(0, start), SEPARATORS).trim(), phone };
}
