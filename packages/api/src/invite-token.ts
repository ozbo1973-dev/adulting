import { createHash, randomBytes } from "node:crypto";

// Free of other imports, so the e2e server can make an invite's link without loading the API.

/** A new token for an invite's link. */
export const newInviteToken = () => randomBytes(32).toString("base64url");

/** What's kept of a token: its hash, so that reading the table can't accept an invite. */
export const hashOfInviteToken = (token: string) => createHash("sha256").update(token).digest("hex");
