"use client";

import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/utils";

export default function ModalFooter({
  children,
  className,
  ...props
}: ComponentPropsWithRef<"div">) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-3 border-t border-border/70 bg-card/95 px-5 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-6",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
