import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/**
 * Browser-side Better Auth client; talks to /api/auth on the same origin. `twoFactor` is for Administrators' TOTP:
 * the sign-in form asks for the code itself when signing in answers `twoFactorRedirect`.
 */
export const authClient = createAuthClient({ plugins: [twoFactorClient()] });
