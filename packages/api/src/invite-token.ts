import { createHash, randomBytes } from "node:crypto";

// Free of other imports, so the e2e server can make an invite's link without loading the API.

export const newInviteToken = () => randomBytes(32).toString("base64url");

/** Only a token's hash is kept, so that reading the table can't accept an invite. */
export const hashOfInviteToken = (token: string) => createHash("sha256").update(token).digest("hex");
