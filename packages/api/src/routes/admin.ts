import {
  administratorDeleteHouseholdSchema,
  administratorDeleteUserSchema,
  administratorMakeOwnerSchema,
  administratorAddSchema,
  administratorRemoveSchema,
  feedbackListFilterSchema,
  feedbackUpdateSchema,
  userListFilterSchema,
} from "@adulting/validation";
import { Hono } from "hono";
import { listActions } from "../action-log";
import { deleteHousehold, deleteUser, type DeleteHouseholdFailure, type DeleteUserFailure } from "../account-deletion";
import { deleteFeedback, updateFeedback } from "../feedback-handling";
import { getManagedHousehold, makeOwner, type MakeOwnerFailure } from "../household-administration";
import { listFeedback, newFeedbackCount } from "../listed-feedback";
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

function addAdministratorRefusalFor(failure: AddAdministratorFailure): Refusal {
  switch (failure.error) {
    case "user_email":
      return { status: 409, message: "That email is a user's. An Administrator needs an email no user has." };
    case "administrator_email":
      return { status: 409, message: "That email is already an Administrator's." };
    case "email_failed":
      return {
        status: 502,
        message:
          "They were added, but their email couldn't be sent. They can choose a password with “Forgot password” at sign-in.",
      };
  }
}

const addAdministratorFailureResponse = refuseWith(addAdministratorRefusalFor);

function resetTwoFactorRefusalFor(failure: ResetTwoFactorFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "own_two_factor":
      return {
        status: 409,
        message: "You can't reset your own 2FA. Another Administrator can, or the developer script.",
      };
  }
}

const resetTwoFactorFailureResponse = refuseWith(resetTwoFactorRefusalFor);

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

function startSupportAccessSessionRefusalFor(failure: StartSupportAccessSessionFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "support_access_off":
      return { status: 409, message: "Their Support Access is off. They can switch it on in Settings." };
  }
}

const startSupportAccessSessionFailureResponse = refuseWith(startSupportAccessSessionRefusalFor);

function makeOwnerRefusalFor(failure: MakeOwnerFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "email_mismatch":
      return { status: 400, message: "Type the Partner's email exactly as shown to confirm." };
  }
}

const makeOwnerFailureResponse = refuseWith(makeOwnerRefusalFor);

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

function deleteHouseholdRefusalFor(failure: DeleteHouseholdFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "name_mismatch":
      return { status: 400, message: "Type the Household's name exactly as shown to confirm." };
  }
}

const deleteHouseholdFailureResponse = refuseWith(deleteHouseholdRefusalFor);

export function adminAreaRoutes({ getAuth, getDb, getAppMailer }: AppDeps) {
  return (
    new Hono<AdministratorEnv>()
      .use(requireAdministrator(getAuth))
      .get("/", (c) => {
        const { id, name, email } = c.get("user");
        return c.json({ id, name, email }, 200);
      })
      .get("/users", queryParams(userListFilterSchema), async (c) => {
        const users = await listUsers(getDb(), c.req.valid("query"));
        return c.json({ users }, 200);
      })
      .get("/administrators", async (c) => {
        return c.json({ administrators: await listAdministrators(getDb()) }, 200);
      })
      .post("/administrators", jsonBody(administratorAddSchema), async (c) => {
        const result = await addAdministrator(getDb(), getAuth(), c.get("user"), c.req.valid("json"), getAppMailer());
        if (isFailure(result)) return addAdministratorFailureResponse(c, result);
        return c.json(result, 201);
      })
      // Never the last one.
      .post("/administrators/:administratorId/remove", jsonBody(administratorRemoveSchema), async (c) => {
        const result = await removeAdministrator(
          getDb(),
          c.get("user"),
          c.req.param("administratorId"),
          c.req.valid("json"),
        );
        if (isFailure(result)) return removeAdministratorFailureResponse(c, result);
        return c.body(null, 204);
      })
      // Answers with the cookies that swap to the user's session.
      .post("/users/:userId/support-access-session", async (c) => {
        const result = await startSupportAccessSession(
          getDb(),
          getAuth(),
          c.get("user"),
          c.req.param("userId"),
          c.req.raw.headers,
          getAppMailer(),
        );
        if (isFailure(result)) return startSupportAccessSessionFailureResponse(c, result);
        for (const cookie of result.headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
        return c.json(result.body, 200);
      })
      .get("/households/:id", idParam(), async (c) => {
        const household = await getManagedHousehold(getDb(), c.req.valid("param").id);
        if (!household) return c.json({ error: "not_found" } as const, 404);
        return c.json({ household }, 200);
      })
      .post("/households/:id/make-owner", idParam(), jsonBody(administratorMakeOwnerSchema), async (c) => {
        const result = await makeOwner(
          getDb(),
          c.get("user"),
          c.req.valid("param").id,
          c.req.valid("json"),
          getAppMailer(),
        );
        if (isFailure(result)) return makeOwnerFailureResponse(c, result);
        return c.body(null, 204);
      })
      // Delete user: a Partner, or an Owner along with their Household when they have no Partners.
      .post("/households/:id/delete-user", idParam(), jsonBody(administratorDeleteUserSchema), async (c) => {
        const result = await deleteUser(
          getDb(),
          c.get("user"),
          c.req.valid("param").id,
          c.req.valid("json"),
          getAppMailer(),
        );
        if (isFailure(result)) return deleteUserFailureResponse(c, result);
        return c.body(null, 204);
      })
      // Delete Household: it, every record in it, and everyone in it.
      .post("/households/:id/delete", idParam(), jsonBody(administratorDeleteHouseholdSchema), async (c) => {
        const result = await deleteHousehold(
          getDb(),
          c.get("user"),
          c.req.valid("param").id,
          c.req.valid("json"),
          getAppMailer(),
        );
        if (isFailure(result)) return deleteHouseholdFailureResponse(c, result);
        return c.body(null, 204);
      })
      .post("/administrators/:administratorId/reset-two-factor", async (c) => {
        const result = await resetTwoFactor(getDb(), c.get("user"), c.req.param("administratorId"));
        if (isFailure(result)) return resetTwoFactorFailureResponse(c, result);
        return c.body(null, 204);
      })
      .get("/actions", async (c) => {
        return c.json({ actions: await listActions(getDb()) }, 200);
      })
      .get("/feedback", queryParams(feedbackListFilterSchema), async (c) => {
        return c.json({ feedback: await listFeedback(getDb(), c.req.valid("query")) }, 200);
      })
      .get("/feedback/new-count", async (c) => {
        return c.json({ count: await newFeedbackCount(getDb()) }, 200);
      })
      .patch("/feedback/:id", idParam(), jsonBody(feedbackUpdateSchema), async (c) => {
        const result = await updateFeedback(getDb(), c.req.valid("param").id, c.req.valid("json"));
        if (isFailure(result)) return c.json(result, 404);
        return c.json(result, 200);
      })
      .delete("/feedback/:id", idParam(), async (c) => {
        const result = await deleteFeedback(getDb(), c.req.valid("param").id);
        if (isFailure(result)) return c.json(result, 404);
        return c.body(null, 204);
      })
  );
}
