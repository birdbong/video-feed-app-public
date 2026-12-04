"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Button, Input, Notice, Spinner } from "@/components/ui";
import { sendMagicLink, signInWithGoogle, verifyEmailCode, type MagicLinkState } from "./actions";

function SubmitButton({ children, className = "w-full" }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className={className}>
      {pending ? <Spinner /> : null}
      {children}
    </Button>
  );
}

export function LoginForm({
  next,
  initialError,
  googleEnabled,
}: {
  next: string;
  initialError: string | null;
  googleEnabled: boolean;
}) {
  const [state, formAction] = useActionState<MagicLinkState, FormData>(sendMagicLink, {
    status: "idle",
  });
  const [codeState, codeAction] = useActionState<MagicLinkState, FormData>(verifyEmailCode, {
    status: "sent",
  });

  if (state.status === "sent") {
    const codeError = codeState.message;
    return (
      <div className="space-y-4">
        <Notice tone="success">
          <p className="font-medium">Check your email</p>
          <p className="mt-1">
            We sent a sign-in link to <span className="font-medium">{state.email}</span>. Open it once, on
            this device. If the email also shows a 6-digit code, you can type that here instead.
          </p>
        </Notice>
        {codeError ? <Notice tone="error">{codeError}</Notice> : null}
        <form action={codeAction} className="flex gap-2">
          <input type="hidden" name="email" value={state.email} />
          <input type="hidden" name="next" value={next} />
          <Input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            placeholder="6-digit code"
            aria-label="6-digit code from the email"
            autoFocus
          />
          <SubmitButton className="">Sign in</SubmitButton>
        </form>
        <form action={formAction}>
          <input type="hidden" name="email" value={state.email} />
          <input type="hidden" name="next" value={next} />
          <Button type="submit" variant="ghost" className="w-full">
            Send it again
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {initialError ? <Notice tone="error">{initialError}</Notice> : null}
      {state.status === "error" && state.message ? <Notice tone="error">{state.message}</Notice> : null}

      {googleEnabled ? (
        <>
          <form action={signInWithGoogle}>
            <input type="hidden" name="next" value={next} />
            <SubmitButton>Continue with Google</SubmitButton>
          </form>
          <div className="flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
        </>
      ) : null}

      <form action={formAction} className="space-y-3">
        <input type="hidden" name="next" value={next} />
        <Input
          type="email"
          name="email"
          placeholder="you@example.com"
          autoComplete="email"
          defaultValue={state.email ?? ""}
          required
          aria-label="Email address"
        />
        <SubmitButton>Email me a sign-in link</SubmitButton>
      </form>
    </div>
  );
}
