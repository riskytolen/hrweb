"use client";

import { useId, type ReactNode } from "react";
import { AlertCircle, type LucideIcon } from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import ModalFooter from "@/components/ui/ModalFooter";
import { cn } from "@/lib/utils";

interface RevenueModalProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  icon: LucideIcon;
  iconClassName?: string;
  badge?: ReactNode;
  error?: string;
  onClose: () => void;
  closeDisabled?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  panelClassName?: string;
  bodyClassName?: string;
}

export default function RevenueModal({
  eyebrow,
  title,
  description,
  icon: Icon,
  iconClassName,
  badge,
  error,
  onClose,
  closeDisabled = false,
  children,
  footer,
  panelClassName,
  bodyClassName,
}: RevenueModalProps) {
  const titleId = useId();

  return (
    <Modal
      onClose={onClose}
      labelledBy={titleId}
      panelClassName={cn("border-border/70", panelClassName)}
    >
      <div className="h-1.5 shrink-0 bg-gradient-to-r from-primary via-blue-500 to-sky-400" />
      <ModalHeader
        titleId={titleId}
        eyebrow={eyebrow}
        title={title}
        badge={badge}
        description={description}
        leading={
          <span
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-lg",
              iconClassName ?? "from-primary to-blue-600 shadow-primary/25",
            )}
          >
            <Icon className="h-5 w-5" />
          </span>
        }
        onClose={onClose}
        closeDisabled={closeDisabled}
      />
      <ModalBody className={cn("bg-muted/20", bodyClassName)}>
        <div className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-danger/25 bg-danger-light/70 px-4 py-3 text-sm font-medium text-danger"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">{error}</p>
            </div>
          )}
          {children}
        </div>
      </ModalBody>
      {footer && <ModalFooter align="end">{footer}</ModalFooter>}
    </Modal>
  );
}
