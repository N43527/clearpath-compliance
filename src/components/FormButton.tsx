"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

/**
 * A submit button that disables itself while its form is in flight.
 *
 * Server actions on this page take a second or two — long enough that a user
 * who gets no feedback assumes the click missed and presses again. Every
 * unguarded button here was therefore a duplicate-submission bug waiting to
 * happen, and one of them produced two identical findings on the same ad.
 *
 * Feedback is the fix; the server-side guards are the backstop. Both, because
 * a spinner cannot stop a double-submit from a slow network and a guard cannot
 * stop a user from thinking the app is broken.
 */
export function FormButton({
  children,
  pendingLabel,
  variant = "secondary",
  className = "",
  name,
  value,
  disabled,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  className?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  const variants = {
    primary: "bg-slate-900 text-white hover:bg-slate-700 active:bg-slate-950",
    secondary: "bg-white text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50",
    ghost: "text-slate-600 hover:bg-slate-100",
    danger: "bg-rose-600 text-white hover:bg-rose-500",
    success: "bg-emerald-600 text-white hover:bg-emerald-500",
  };

  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending || disabled}
      aria-busy={pending}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${variants[variant]} ${className}`}
    >
      {pending ? (
        <>
          <span
            className={`h-3 w-3 animate-spin rounded-full border-2 ${
              variant === "secondary" || variant === "ghost"
                ? "border-slate-300 border-t-slate-700"
                : "border-white/30 border-t-white"
            }`}
          />
          {pendingLabel ?? "Working…"}
        </>
      ) : (
        children
      )}
    </button>
  );
}
