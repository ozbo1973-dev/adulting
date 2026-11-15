import { householdInviteAcceptSchema, householdInviteCreateSchema } from "@adulting/validation";
import { Hono } from "hono";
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
import { handOver, type HandOverFailure } from "../household-handover";
import { leaveHousehold, removePartner, type LeaveFailure, type RemoveFailure } from "../household-leaving";
import { idParam } from "../id-param";
import type { SessionEnv } from "../middleware/require-session";
import { calendarProvidersOf } from "./calendar-providers";
import { refuseWith, type Refusal } from "./refusal";

/** A Partner's answer to an Owner-only act, and an Owner's who handed over or left while it was on its way. */
const ownerOnly: Refusal = { status: 403, message: "Only the Household's Owner can do that." };

/** How each failure of inviting, resending or cancelling is answered. */
function inviteRefusalFor(failure: InviteFailure): Refusal {
  switch (failure.error) {
    case "owner_only":
      return ownerOnly;
    case "not_found":
      return { status: 404 };
    case "already_in_household":
      return { status: 409, message: "That person is already in your Household." };
    case "already_invited":
      return { status: 409, message: "That address already has a pending invite." };
    case "administrator_email":
      return { status: 409, message: "That email belongs to an Administrator of Adulting, so it can't be invited." };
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

/** How each failure of removing a Partner or handing over to one is answered. */
function partnerRefusalFor(failure: RemoveFailure | HandOverFailure): Refusal {
  switch (failure.error) {
    case "owner_only":
      return ownerOnly;
    case "not_found":
      return { status: 404 };
  }
}

const inviteFailureResponse = refuseWith(inviteRefusalFor);
const partnerFailureResponse = refuseWith(partnerRefusalFor);
const leaveFailureResponse = refuseWith(leaveRefusalFor);
const acceptFailureResponse = refuseWith(acceptRefusalFor);

/** The signed-in user's Household: who's in it, its invites, and accepting an invite to another. */
export function householdRoutes(deps: AppDeps) {
  const { getDb, getInviteMail } = deps;
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      return c.json(await getHouseholdDetails(getDb(), c.get("caller")), 200);
    })
    .post("/leave", async (c) => {
      const result = await leaveHousehold(getDb(), c.get("caller"));
      if (isFailure(result)) return leaveFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/partners/:userId", async (c) => {
      const result = await removePartner(getDb(), c.get("caller"), c.req.param("userId"), getInviteMail());
      if (isFailure(result)) return partnerFailureResponse(c, result);
      return c.body(null, 204);
    })
    .post("/partners/:userId/make-owner", async (c) => {
      const result = await handOver(getDb(), c.get("caller"), c.req.param("userId"));
      if (isFailure(result)) return partnerFailureResponse(c, result);
      return c.body(null, 204);
    })
    .post("/invites/accept", jsonBody(householdInviteAcceptSchema), async (c) => {
      const result = await acceptInvite(getDb(), c.get("user"), c.req.valid("json"), calendarProvidersOf(deps));
      if (isFailure(result)) return acceptFailureResponse(c, result);
      return c.json(result, 200);
    })
    .post("/invites", jsonBody(householdInviteCreateSchema), async (c) => {
      const result = await inviteToHousehold(getDb(), c.get("caller"), c.req.valid("json"), getInviteMail());
      if (isFailure(result)) return inviteFailureResponse(c, result);
      return c.json(result, 201);
    })
    .post("/invites/:id/resend", idParam(), async (c) => {
      const result = await resendInvite(getDb(), c.get("caller"), c.req.valid("param").id, getInviteMail());
      if (isFailure(result)) return inviteFailureResponse(c, result);
      return c.json(result, 200);
    })
    .delete("/invites/:id", idParam(), async (c) => {
      const result = await cancelInvite(getDb(), c.get("caller"), c.req.valid("param").id);
      if (isFailure(result)) return inviteFailureResponse(c, result);
      return c.body(null, 204);
    });
}
