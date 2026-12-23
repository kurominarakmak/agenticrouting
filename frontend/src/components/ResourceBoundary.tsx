import type { ReactNode } from "react";
import { Button } from "../vendor/Button";

/** A read never reports "empty" when its source is still loading or unavailable. */
export function ResourceBoundary({
  loading,
  error,
  empty,
  waiting,
  none,
  retry,
  children,
}: {
  loading?: boolean;
  error?: string;
  empty?: boolean;
  waiting: string;
  none: ReactNode;
  retry?: () => void;
  children: ReactNode;
}) {
  if (error)
    return (
      <div className="inline-error">
        <p role="alert">{error}</p>
        {retry && (
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        )}
      </div>
    );
  if (loading)
    return (
      <p role="status" className="subtle">
        {waiting}
      </p>
    );
  return <>{empty ? none : children}</>;
}
