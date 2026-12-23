"use client";

import { useLinkStatus } from "next/link";

/**
 * Inside a navigation link: marks it as where you're going, from the tap
 * until the page arrives. The style sheet moves the "you are here" look to
 * whichever link holds this, so the bar answers at once however long the
 * server takes.
 *
 * Used instead of loading.tsx skeletons. React keeps a skeleton up for at
 * least 300 ms once it has shown one, and most pages here are ready in 30.
 */
export default function NavPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="pickl-nav-pending" aria-hidden="true" /> : null;
}
