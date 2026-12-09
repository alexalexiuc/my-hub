/** How long a password reset token is valid (in minutes). */
export const PASSWORD_RESET_TOKEN_EXPIRY_MINUTES = 60;

/** Minimum minutes a user must wait before requesting another password reset email. */
export const RETRY_PWD_RESET_AFTER_MINS = 5;

/** How long an email verification token is valid (in minutes). */
export const EMAIL_VERIFICATION_TOKEN_EXPIRY_MINUTES = 24 * 60;

export const UNSUBSCRIBE_TOKEN_EXPIRY_MINUTES = 30 * 24 * 60; // 30 days

/** Number of consecutive failed login attempts before the account is blocked. */
export const MAX_FAILED_LOGIN_ATTEMPTS = 10;

/** Number of consecutive password-reset requests without completion before the account is blocked. */
export const MAX_FAILED_RESET_ATTEMPTS = 10;

/** Minimum number of characters required for user passwords. */
export const MIN_PASSWORD_LENGTH = 8;

/** Special characters accepted in passwords. Displayed in the UI alongside the strength rules. */
export const PASSWORD_SPECIAL_CHARS = "! @ # $ % ^ & * ( ) _ + - = [ ] { } | ; ' , . / < > ? ~";

/** Per-rule regexes used for both Zod validation and the live PasswordStrength UI. */
export const PASSWORD_RULES = {
  minLength: MIN_PASSWORD_LENGTH,
  hasUppercase: /[A-Z]/,
  hasLowercase: /[a-z]/,
  hasNumber: /[0-9]/,
  hasSpecial: /[!@#$%^&*()_+\-=\[\]{}|;',./<>?~]/,
} as const;

/** Accounts with no Hub or MCP request for this many months are deactivated (data kept). */
export const INACTIVE_USER_DEACTIVATION_MONTHS = 3;

/** Where users write to (e.g. to get a deactivated account back). Same address as the Hub's Contact page. */
export const CONTACT_EMAIL = 'a.alex.alexiuc@gmail.com';

/** Sign-in error code for an account turned off by the inactivity job. */
export const ACCOUNT_DEACTIVATED_ERROR = 'AccountDeactivated';
