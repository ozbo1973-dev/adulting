"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** Signs out and goes to sign in. In a collapsed sidebar only its icon shows; its name stays "Sign out". */
export function SignOutButton() {
  const router = useRouter();

  async function signOut() {
    await authClient.signOut();
    router.replace("/sign-in");
    router.refresh();
  }

  return (
    <Button variant="outline" onClick={signOut} className="group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:p-0">
      <LogOut aria-hidden="true" />
      <span className="group-data-[collapsible=icon]:sr-only">Sign out</span>
    </Button>
  );
}
