import {
  administratorDeleteHouseholdSchema,
  administratorDeleteUserSchema,
  administratorMakeOwnerSchema,
  administratorAddSchema,
  administratorRemoveSchema,
  userListFilterSchema,
} from "@adulting/validation";
import { Hono } from "hono";
import { listActions } from "../action-log";
import { deleteHousehold, deleteUser, type DeleteHouseholdFailure, type DeleteUserFailure } from "../account-deletion";
import { getManagedHousehold, makeOwner, type MakeOwnerFailure } from "../household-administration";
import { listUsers } from "../listed-users";
import { resetTwoFactor, type ResetTwoFactorFailure } from "../administrator-two-factor-reset";
import {
  addAdministrator,
  listAdministrators,
  removeAdministrator,
  type AddAdministratorFailure,
  type RemoveAdministratorFailure,
} from "../administrators";
import type { AppDeps } from "../app";
import { jsonBody, queryParams } from "../contract-params";
import { isFailure } from "../failure";
import { idParam } from "../id-param";
import { requireAdministrator, type AdministratorEnv } from "../middleware/require-session";
import { startSupportAccessSession, type StartSupportAccessSessionFailure } from "../support-access-sessions";
import { refuseWith, type Refusal } from "./refusal";

/** How each failure of adding an Administrator is answered. */
function addAdministratorRefusalFor(failure: AddAdministratorFailure): Refusal {
  switch (failure.error) {
    case "user_email":
      return { status: 409, message: "That email is a user's. An Administrator needs an email no user has." };
    case "administrator_email":
      return { status: 409, message: "That email is already an Administrator's." };
    case "email_failed":
      return {
        status: 502,
        message: "They were added, but their email couldn't be sent. They can choose a password with “Forgot password” at sign-in.",
      };
  }
}

const addAdministratorFailureResponse = refuseWith(addAdministratorRefusalFor);

/** How each refusal to reset an Administrator's 2FA is answered. */
function resetTwoFactorRefusalFor(failure: ResetTwoFactorFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "own_two_factor":
      return { status: 409, message: "You can't reset your own 2FA. Another Administrator can, or the developer script." };
  }
}

const resetTwoFactorFailureResponse = refuseWith(resetTwoFactorRefusalFor);

/** How each refusal to remove an Administrator is answered. */
function removeAdministratorRefusalFor(failure: RemoveAdministratorFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "email_mismatch":
      return { status: 400, message: "Type the Administrator's email exactly as shown to confirm." };
    case "last_administrator":
      return { status: 409, message: "They're the only Administrator left. Add another before removing them." };
  }
}

const removeAdministratorFailureResponse = refuseWith(removeAdministratorRefusalFor);

/** How each refusal to start a Support Access session is answered. */
function startSupportAccessSessionRefusalFor(failure: StartSupportAccessSessionFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "support_access_off":
      return { status: 409, message: "Their Support Access is off. They can switch it on in Settings." };
  }
}

const startSupportAccessSessionFailureResponse = refuseWith(startSupportAccessSessionRefusalFor);

/** How each failure of Make Owner is answered. */
function makeOwnerRefusalFor(failure: MakeOwnerFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "email_mismatch":
      return { status: 400, message: "Type the Partner's email exactly as shown to confirm." };
  }
}

const makeOwnerFailureResponse = refuseWith(makeOwnerRefusalFor);

/** How each failure of Delete user is answered. */
function deleteUserRefusalFor(failure: DeleteUserFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "email_mismatch":
      return { status: 400, message: "Type the user's email exactly as shown to confirm." };
    case "new_owner_not_a_partner":
      return { status: 400, message: "Choose one of the Household's Partners to be its new Owner." };
  }
}

const deleteUserFailureResponse = refuseWith(deleteUserRefusalFor);

/** How each failure of Delete Household is answered. */
function deleteHouseholdRefusalFor(failure: DeleteHouseholdFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "name_mismatch":
      return { status: 400, message: "Type the Household's name exactly as shown to confirm." };
  }
}

const deleteHouseholdFailureResponse = refuseWith(deleteHouseholdRefusalFor);

/** The admin area's API. Every route under it is for signed-in Administrators only. */
export function adminAreaRoutes({ getAuth, getDb, getAppMailer }: AppDeps) {
  return (
    new Hono<AdministratorEnv>()
      .use(requireAdministrator(getAuth))
      // The signed-in Administrator.
      .get("/", (c) => {
        const { id, name, email } = c.get("user");
        return c.json({ id, name, email }, 200);
      })
      // Every user, or those matching `?search=` by name or email.
      .get("/users", queryParams(userListFilterSchema), async (c) => {
        const users = await listUsers(getDb(), c.req.valid("query"));
        return c.json({ users }, 200);
      })
      .get("/administrators", async (c) => {
        return c.json({ administrators: await listAdministrators(getDb()) }, 200);
      })
      // Add Administrator.
      .post("/administrators", jsonBody(administratorAddSchema), async (c) => {
        const result = await addAdministrator(getDb(), getAuth(), c.get("user"), c.req.valid("json"), getAppMailer());
        if (isFailure(result)) return addAdministratorFailureResponse(c, result);
        return c.json(result, 201);
      })
      // Remove Administrator: never the last one.
      .post("/administrators/:administratorId/remove", jsonBody(administratorRemoveSchema), async (c) => {
        const result = await removeAdministrator(getDb(), c.get("user"), c.req.param("administratorId"), c.req.valid("json"));
        if (isFailure(result)) return removeAdministratorFailureResponse(c, result);
        return c.body(null, 204);
      })
      // Use Adulting as the user, with their Support Access: answers with the cookies that swap to their session.
      .post("/users/:userId/support-access-session", async (c) => {
        const result = await startSupportAccessSession(getDb(), getAuth(), c.get("user"), c.req.param("userId"), c.req.raw.headers, getAppMailer());
        if (isFailure(result)) return startSupportAccessSessionFailureResponse(c, result);
        for (const cookie of result.headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
        return c.json(result.body, 200);
      })
      // A Household and its people, for its Household page.
      .get("/households/:id", idParam(), async (c) => {
        const household = await getManagedHousehold(getDb(), c.req.valid("param").id);
        if (!household) return c.json({ error: "not_found" } as const, 404);
        return c.json({ household }, 200);
      })
      // Make Owner: a Partner becomes the Owner, for an Owner who is gone.
      .post("/households/:id/make-owner", idParam(), jsonBody(administratorMakeOwnerSchema), async (c) => {
        const result = await makeOwner(getDb(), c.get("user"), c.req.valid("param").id, c.req.valid("json"), getAppMailer());
        if (isFailure(result)) return makeOwnerFailureResponse(c, result);
        return c.body(null, 204);
      })
      // Delete user: a Partner, or an Owner along with their Household when they have no Partners.
      .post("/households/:id/delete-user", idParam(), jsonBody(administratorDeleteUserSchema), async (c) => {
        const result = await deleteUser(getDb(), c.get("user"), c.req.valid("param").id, c.req.valid("json"), getAppMailer());
        if (isFailure(result)) return deleteUserFailureResponse(c, result);
        return c.body(null, 204);
      })
      // Delete Household: it, every record in it, and everyone in it.
      .post("/households/:id/delete", idParam(), jsonBody(administratorDeleteHouseholdSchema), async (c) => {
        const result = await deleteHousehold(getDb(), c.get("user"), c.req.valid("param").id, c.req.valid("json"), getAppMailer());
        if (isFailure(result)) return deleteHouseholdFailureResponse(c, result);
        return c.body(null, 204);
      })
      // Reset 2FA: another Administrator sets TOTP up again at their next sign-in.
      .post("/administrators/:administratorId/reset-two-factor", async (c) => {
        const result = await resetTwoFactor(getDb(), c.get("user"), c.req.param("administratorId"));
        if (isFailure(result)) return resetTwoFactorFailureResponse(c, result);
        return c.body(null, 204);
      })
      // The Action log, newest first.
      .get("/actions", async (c) => {
        return c.json({ actions: await listActions(getDb()) }, 200);
      })
  );
}
