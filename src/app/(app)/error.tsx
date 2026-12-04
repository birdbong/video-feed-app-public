"use client";

import { useEffect } from "react";
import { Button, Notice } from "@/components/ui";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const looksLikeMissingSchema = /video_feed|relation .* does not exist|schema cache/i.test(error.message);

  return (
    <div className="mx-auto max-w-lg space-y-4 py-12">
      <Notice tone="error">
        <p className="font-medium">Something went wrong loading this page.</p>
        <p className="mt-1 break-words">{error.message}</p>
      </Notice>
      {looksLikeMissingSchema ? (
        <p className="text-sm text-muted">
          This usually means the database tables have not been created yet. Run supabase/schema.sql in the
          Supabase SQL editor, then reload.
        </p>
      ) : null}
      <Button variant="secondary" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
