import type { SocialProvider } from "@adulting/api";

export const providerNames: Record<SocialProvider, string> = { google: "Google", microsoft: "Microsoft" };

const unverifiedProviderEmail =
  "That Google or Microsoft account's email isn't verified by its provider, so it can't be used with Adulting.";

const workSchoolMicrosoftAccount =
  "That's a work or school Microsoft account, which Adulting doesn't support yet. Use a personal Microsoft account (Outlook.com, Hotmail or Live) for signing in and for Outlook calendars.";

/** Errors Better Auth redirects back to /sign-in with (`?error=`), in words a user can act on. */
export function signInErrorMessage(code: string | undefined) {
  if (!code) return undefined;
  switch (code) {
    case "account_not_linked":
      return "An Adulting account already uses this email, but it couldn't be linked automatically. Sign in with your password (verify your email first if asked), then connect this Google or Microsoft account in Settings.";
    case "unverified_provider_email":
      return unverifiedProviderEmail;
    case "work_school_microsoft_account":
      return workSchoolMicrosoftAccount;
    case "administrator_social_sign_in":
      return "That email belongs to an Administrator of Adulting, who signs in with their email, password and authenticator code only.";
    default:
      return "Couldn't sign in with that Google or Microsoft account. Try again.";
  }
}

/** Errors Better Auth redirects back to /settings with after connecting a Connected Account. */
export function connectErrorMessage(code: string | undefined) {
  if (!code) return undefined;
  switch (code) {
    case "account_already_linked_to_different_user":
      return "That Google or Microsoft account is already connected to a different Adulting user.";
    case "unverified_provider_email":
    case "unable_to_link_account":
      return unverifiedProviderEmail;
    case "work_school_microsoft_account":
      return workSchoolMicrosoftAccount;
    default:
      return "Couldn't connect that Google or Microsoft account. Try again.";
  }
}

export const lastSignInMethodMessage =
  "This is your only way to sign in. Add another sign-in method before removing it.";

/** Better Auth error codes from `unlink-account`. */
export function removeErrorMessage(code: string | undefined) {
  switch (code) {
    case "FAILED_TO_UNLINK_LAST_ACCOUNT":
      return lastSignInMethodMessage;
    case "SESSION_NOT_FRESH":
      return "For your security, sign out and back in before removing a sign-in method.";
    default:
      return "Couldn't remove that sign-in method. Try again.";
  }
}
