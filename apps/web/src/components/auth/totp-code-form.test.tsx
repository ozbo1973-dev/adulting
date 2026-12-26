// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Suspense, use, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TotpCodeForm } from "./totp-code-form";

const { verifyTotp, navigation } = vi.hoisted(() => ({
  verifyTotp: vi.fn(),
  navigation: { paths: [] as string[], render: undefined as ((path: string) => void) | undefined },
}));

vi.mock("@/lib/auth-client", () => ({ authClient: { twoFactor: { verifyTotp } } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: (path: string) => {
      navigation.paths.push(path);
      navigation.render?.(path);
    },
    push: () => {},
    refresh: () => {},
  }),
}));

afterEach(cleanup);
beforeEach(() => {
  verifyTotp.mockReset();
  navigation.paths = [];
});

const nextPageNeverLoads = new Promise<never>(() => {});

function NextPage(): never {
  use(nextPageNeverLoads);
  throw new Error("unreachable");
}

/** Stands in for Next: a navigation renders the next page, which here never finishes loading. */
function App({ children }: { children: React.ReactNode }) {
  const [path, setPath] = useState<string>();
  useEffect(() => {
    navigation.render = setPath;
  }, []);
  return <>{path === undefined ? children : <NextPage />}</>;
}

function renderForm(props: Partial<React.ComponentProps<typeof TotpCodeForm>> = {}) {
  render(
    <Suspense>
      <App>
        <TotpCodeForm destination="/admin" submitLabel="Turn on" {...props}>
          <h2>Enter your code</h2>
        </TotpCodeForm>
      </App>
    </Suspense>,
  );
}

async function enterCode(code: string) {
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: code } });
  await act(async () => {
    fireEvent.submit(screen.getByRole("button").closest("form")!);
  });
}

describe("TotpCodeForm", () => {
  it("shows what's passed above the Code field", () => {
    renderForm();
    expect(screen.getByRole("heading", { name: "Enter your code" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn on" })).toBeTruthy();
  });

  it("sends a code typed with spaces without them", async () => {
    verifyTotp.mockResolvedValue({ data: null, error: { status: 401 } });
    renderForm();

    await enterCode(" 123 456 ");

    expect(verifyTotp).toHaveBeenCalledWith({ code: "123456" });
  });

  it("says a wrong code didn't match, and lets them try again", async () => {
    verifyTotp.mockResolvedValue({ data: null, error: { status: 401 } });
    renderForm();

    await enterCode("000000");

    expect(screen.getByText("That code didn't match. Try the one your app shows now.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Turn on" }) as HTMLButtonElement).disabled).toBe(false);
    expect(navigation.paths).toEqual([]);
  });

  it("goes to the destination on an accepted code, staying disabled until that page renders", async () => {
    verifyTotp.mockResolvedValue({ data: { token: "t" }, error: null });
    renderForm({ destination: "/bills", submitLabel: "Sign in" });

    await enterCode("123456");

    expect(navigation.paths).toEqual(["/bills"]);
    const button = screen.getByRole("button", { name: "Checking…" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("focuses the Code field when asked to", () => {
    renderForm({ autoFocus: true });
    expect(document.activeElement).toBe(screen.getByLabelText("Code"));
  });

  it("leaves focus alone by default", () => {
    renderForm();
    expect(document.activeElement).not.toBe(screen.getByLabelText("Code"));
  });
});
