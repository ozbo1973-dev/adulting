import { householdInviteAcceptSchema, householdInviteCreateSchema } from "@adulting/validation";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppDeps } from "../app";
import { jsonBody } from "../contract-params";
import { isFailure } from "../failure";
import {
  acceptInvite,
  cancelInvite,
  getHouseholdDetails,
  inviteToHousehold,
  resendInvite,
  type InviteAcceptFailure,
  type InviteFailure,
} from "../household-invites";
import { handOver } from "../household-handover";
import { leaveHousehold, removePartner, type LeaveFailure } from "../household-leaving";
import { idParam } from "../id-param";
import { callerOf, type SessionEnv } from "../middleware/require-session";
import { calendarProvidersOf } from "./calendar-providers";
import { refuseWith, type Refusal } from "./refusal";

/** How each failure of inviting, resending or cancelling is answered. */
function inviteRefusalFor(failure: InviteFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "already_in_household":
      return { status: 409, message: "That person is already in your Household." };
    case "already_invited":
      return { status: 409, message: "That address already has a pending invite." };
    case "email_failed":
      return { status: 502, message: "The invite was saved but its email couldn't be sent. Try resending it." };
  }
}

/** How each failure of accepting an invite is answered. */
function acceptRefusalFor(failure: InviteAcceptFailure): Refusal {
  switch (failure.error) {
    case "invite_unusable":
      return { status: 410, message: "This invite no longer works. Ask for a new one." };
    case "wrong_email":
      return { status: 403, message: `This invite is for ${failure.email}. Sign in with that email to accept it.` };
    case "email_not_verified":
      return { status: 403, message: "Verify your email before accepting this invite." };
    case "has_partners":
      return { status: 409, message: "You have Partners in your Household. Hand it over or remove them first." };
    case "confirmation_required":
      return { status: 409, message: "Confirm that you want to join before accepting this invite." };
  }
}

/** How each failure of leaving is answered. */
function leaveRefusalFor(failure: LeaveFailure): Refusal {
  switch (failure.error) {
    case "not_found":
      return { status: 404 };
    case "has_partners":
      return { status: 409, message: "You have Partners in your Household. Hand it over or remove them first." };
  }
}

const inviteFailureResponse = refuseWith(inviteRefusalFor);
const leaveFailureResponse = refuseWith(leaveRefusalFor);
const acceptFailureResponse = refuseWith(acceptRefusalFor);

/** Refuses a Partner: what follows is for the Owner alone. */
const ownerOnly = createMiddleware<SessionEnv>(async (c, next) => {
  if (c.get("household").role !== "owner") {
    return c.json({ error: "owner_only", message: "Only the Household's Owner can do that." } as const, 403);
  }
  await next();
});

/** The signed-in user's Household: who's in it, its invites, and accepting an invite to another. */
export function householdRoutes(deps: AppDeps) {
  const { getDb, getInviteMail } = deps;
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await getHouseholdDetails(getDb(), c.get("household")), 200);
    })
    .post("/leave", async (c) => {
      const result = await leaveHousehold(getDb(), c.get("user").id, c.get("household"));
      if (isFailure(result)) return leaveFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/partners/:userId", ownerOnly, async (c) => {
      const result = await removePartner(
        getDb(),
        { ...callerOf(c), name: c.get("user").name },
        c.req.param("userId"),
        getInviteMail?.(),
      );
      if (isFailure(result)) return c.json({ error: result.error }, 404);
      return c.body(null, 204);
    })
    .post("/partners/:userId/make-owner", ownerOnly, async (c) => {
      const result = await handOver(getDb(), callerOf(c), c.req.param("userId"));
      if (isFailure(result)) return c.json({ error: result.error }, 404);
      return c.body(null, 204);
    })
    .post("/invites/accept", jsonBody(householdInviteAcceptSchema), async (c) => {
      const result = await acceptInvite(getDb(), c.get("user"), c.req.valid("json"), calendarProvidersOf(deps));
      if (isFailure(result)) return acceptFailureResponse(c, result);
      return c.json(result, 200);
    })
    .post("/invites", ownerOnly, jsonBody(householdInviteCreateSchema), async (c) => {
      const mail = getInviteMail?.();
      if (!mail) return c.json({ error: "not_found" } as const, 404);
      const result = await inviteToHousehold(getDb(), callerOf(c), c.get("user").name, c.req.valid("json"), mail);
      if (isFailure(result)) return inviteFailureResponse(c, result);
      return c.json(result, 201);
    })
    .post("/invites/:id/resend", ownerOnly, idParam(), async (c) => {
      const mail = getInviteMail?.();
      if (!mail) return c.json({ error: "not_found" } as const, 404);
      const result = await resendInvite(getDb(), callerOf(c), c.get("user").name, c.req.valid("param").id, mail);
      if (isFailure(result)) return inviteFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/invites/:id", ownerOnly, idParam(), async (c) => {
      const result = await cancelInvite(getDb(), callerOf(c), c.req.valid("param").id);
      if (isFailure(result)) return inviteFailureResponse(c, result);
      return c.body(null, 204);
    });
}
