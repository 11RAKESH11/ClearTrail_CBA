/** Password rules: length only, no composition or periodic-change rules (PRD BR-03). */
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;

/** Returns a user-facing problem description, or null when the password is acceptable. */
export function passwordProblem(password: string): string | null {
  // Count Unicode code points, not UTF-16 units.
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters. A short phrase of several words works well.`;
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return `Use no more than ${PASSWORD_MAX_LENGTH} characters.`;
  }
  if (password.trim().length === 0) {
    return 'The password cannot be only spaces.';
  }
  return null;
}
