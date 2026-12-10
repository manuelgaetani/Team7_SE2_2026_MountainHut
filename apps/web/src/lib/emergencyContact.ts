export interface EmergencyContactParts {
  name: string;
  phone: string | null;
}

// A phone number at the end of the text, optionally inside brackets: "+39 333 9876543".
const TRAILING_PHONE = /\(?(\+?\d[\d\s./-]{5,}\d)\)?\s*$/;
// What separates the name from the number: spaces, brackets, dots, dashes, commas.
const SEPARATORS = /[\s(·,;:–-]+$/;

// The emergency contact is free text ("Maria Rossi (+39 333 9876543)"). When it ends with a
// phone number, the name and the number are shown apart; otherwise the text stays whole.
export function splitEmergencyContact(text: string): EmergencyContactParts {
  const match = TRAILING_PHONE.exec(text);
  if (!match) return { name: text.trim(), phone: null };
  return {
    name: text.slice(0, match.index).replace(SEPARATORS, '').trim(),
    phone: match[1].trim(),
  };
}
