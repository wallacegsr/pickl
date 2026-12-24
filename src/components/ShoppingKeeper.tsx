"use client";

import { useEffect } from "react";
import { forgetSavedLists } from "@/lib/savedShopping";
import { openOutbox } from "@/lib/shoppingOutbox";

/**
 * Looks after what this device keeps of the shopping list (see
 * src/lib/savedShopping.ts). Renders nothing.
 *
 * In the signed-in layout, so on every page: deletes anything another account
 * left here, and sends changes that have been waiting for a signal, whichever
 * page the signal comes back on.
 */
export default function ShoppingKeeper({ userId }: { userId: string }) {
  useEffect(() => openOutbox(userId), [userId]);
  return null;
}

/**
 * On the sign-in page. Being shown it means the session is over, however it
 * ended, so the copies to read offline go. What hasn't been sent waits for
 * the same person to come back; anyone else signing in deletes that too.
 */
export function ForgetSavedLists() {
  useEffect(() => forgetSavedLists(), []);
  return null;
}
