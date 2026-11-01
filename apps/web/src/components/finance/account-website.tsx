import { ExternalLink } from "lucide-react";

// A plain module, not "use client", so both the server Account page and the client Accounts list can use it.

/** The host an Account's Website is shown by, without a leading `www.`: `wellsfargo.com`. */
export function websiteHost(website: string) {
  return new URL(website).hostname.replace(/^www\./, "");
}

/**
 * An Account's Website as an external link: its host and an icon, opening in a new tab. Renders nothing
 * without one. The address is always http(s), as the API only stores those.
 */
export function AccountWebsite({ website }: { website: string | null }) {
  if (!website) return null;
  const host = websiteHost(website);
  return (
    <a
      href={website}
      target="_blank"
      rel="noopener noreferrer"
      title={website}
      aria-label={`Open the website ${host} in a new tab`}
      className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      {host}
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}
