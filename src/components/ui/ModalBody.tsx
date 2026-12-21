"use client";

import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/utils";

export default function ModalBody({ children, className, ...props }: ComponentPropsWithRef<"div">) {
  return (
    <div
      className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5", className)}
      {...props}
    >
      {children}
    </div>
  );
}
