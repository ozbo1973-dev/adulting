import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";

// Better Auth's encryptOAuthTokens covers access and refresh tokens only; id tokens get the same cipher here.

/** A JWT has dots; the cipher's hex output doesn't. Refreshes write the stored (encrypted) id token back. */
const isPlainJwt = (token: string) => token.includes(".");

export async function encryptIdToken<T extends { idToken?: string | null }>(account: T, secret: string): Promise<T> {
  if (!account.idToken || !isPlainJwt(account.idToken)) return account;
  return { ...account, idToken: await symmetricEncrypt({ key: secret, data: account.idToken }) };
}

/** The email the provider gave in a stored id token; personal Microsoft accounts may only have a sign-in name. */
export async function emailFromIdToken(encrypted: string | null, secret: string): Promise<string | null> {
  if (!encrypted) return null;
  try {
    const idToken = await symmetricDecrypt({ key: secret, data: encrypted });
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString());
    const email = claims.email ?? claims.preferred_username;
    return typeof email === "string" ? email : null;
  } catch {
    return null;
  }
}
