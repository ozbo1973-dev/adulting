// Convention: every table that belongs to a user references `user.id` with `{ onDelete: "cascade" }`,
// as the auth tables do. Deleting a user then deletes everything it owns, which the dev seed relies on
// to reset the demo user (packages/api/src/seed).
export * from "./auth";
export * from "./action-log";
export * from "./appointments";
export * from "./calendars";
export * from "./feedback";
export * from "./finance";
export * from "./households";
export * from "./preferences";
export * from "./reminders";
export * from "./vehicles";
