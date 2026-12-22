"use client";

import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/utils";

interface ModalFooterProps extends ComponentPropsWithRef<"div"> {
  align?: "between" | "end";
}

export default function ModalFooter({
  children,
  className,
  align = "between",
  ...props
}: ModalFooterProps) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-3 border-t border-border/70 bg-card/95 px-5 py-4 backdrop-blur sm:flex-row sm:items-center sm:px-6",
        align === "end" ? "sm:justify-end" : "sm:justify-between",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
