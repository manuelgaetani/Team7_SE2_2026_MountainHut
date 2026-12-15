// MH-23: the name of a party member as people read it, empty while no name is typed.
export const memberFullName = ({
  firstName,
  lastName,
}: {
  firstName: string;
  lastName: string;
}): string => [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
