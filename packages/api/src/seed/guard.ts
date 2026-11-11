// `postgres` is CI's database service, which the e2e job's container reaches by name (.github/workflows/ci.yml).
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]", "postgres"]);

/** The seed resets data, so it only runs against a local database unless `--allow-remote` is passed. */
export function assertLocalDatabase(databaseUrl: string, { allowRemote }: { allowRemote: boolean }) {
  const url = new URL(databaseUrl);
  // postgres-js also takes hosts from `?host=`, which overrides the one before the path.
  const hostname = url.searchParams.get("host") ?? url.hostname;
  if (allowRemote || localHosts.has(hostname)) return;
  throw new Error(
    `Refusing to seed ${hostname}: DATABASE_URL is not a localhost database. ` +
      "Pass --allow-remote to seed it anyway (e.g. the Preview Neon branch), never production.",
  );
}
