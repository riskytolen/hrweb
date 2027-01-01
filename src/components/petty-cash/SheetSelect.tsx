"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAnchoredPopover } from "@/components/ui/useAnchoredPopover";

export interface SheetSelectOption {
  value: string;
  label: string;
  shortLabel?: string;
  description?: string;
  color?: string;
}

interface SheetSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SheetSelectOption[];
  placeholder?: string;
  variant?: "filter" | "cell" | "form";
  searchable?: boolean;
  disabled?: boolean;
  hasError?: boolean;
  className?: string;
  ariaLabel?: string;
  dataGridField?: string;
  triggerTextClassName?: string;
  minPanelWidth?: number;
  maxPanelWidth?: number;
  id?: string;
  onFocus?: () => void;
}

export default function SheetSelect({
  value,
  onChange,
  options,
  placeholder = "Pilih…",
  variant = "filter",
  searchable,
  disabled = false,
  hasError = false,
  className,
  ariaLabel,
  dataGridField,
  triggerTextClassName,
  minPanelWidth,
  maxPanelWidth = 340,
  id,
  onFocus,
}: SheetSelectProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const isSearchable = searchable ?? options.length > 6;
  const selected = value ? options.find((option) => option.value === value) : undefined;

  const handleClose = useCallback(() => {
    setOpen(false);
    setSearch("");
  }, []);

  const { position, updatePosition } = useAnchoredPopover({
    open,
    onClose: handleClose,
    triggerRef,
    panelRef,
    minWidth:
      minPanelWidth ??
      (variant === "cell" ? 248 : variant === "form" ? 280 : 204),
    maxWidth: maxPanelWidth,
    estimatedHeight: 320,
  });

  const filtered = useMemo(() => {
    if (!isSearchable || !search.trim()) return options;
    const query = search.trim().toLowerCase();
    return options.filter((option) =>
      [option.label, option.shortLabel ?? "", option.description ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [isSearchable, options, search]);

  useEffect(() => {
    if (!disabled) return;
    // Tutup panel saat kontrol dinonaktifkan (mis. baris sedang disimpan).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
    setSearch("");
  }, [disabled]);

  useEffect(() => {
    if (!open || !isSearchable) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 35);
    return () => window.clearTimeout(timer);
  }, [isSearchable, open]);

  useEffect(() => {
    if (!open || !listRef.current || highlightIdx < 0) return;
    const items = listRef.current.querySelectorAll<HTMLElement>("[data-option]");
    items[highlightIdx]?.scrollIntoView({ block: "nearest" });
  }, [highlightIdx, open]);

  const focusTrigger = useCallback(() => {
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const closeDropdown = useCallback(
    (restoreFocus = false) => {
      setOpen(false);
      setSearch("");
      if (restoreFocus) focusTrigger();
    },
    [focusTrigger],
  );

  const openDropdown = useCallback(() => {
    if (disabled) return;
    updatePosition();
    const selectedIndex = options.findIndex((option) => option.value === value);
    setHighlightIdx(selectedIndex >= 0 ? selectedIndex : options.length > 0 ? 0 : -1);
    setSearch("");
    setOpen(true);
  }, [disabled, options, updatePosition, value]);

  const selectOption = useCallback(
    (nextValue: string) => {
      onChange(nextValue);
      closeDropdown(true);
    },
    [closeDropdown, onChange],
  );

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (disabled) return;

    if (!open) {
      if (variant === "cell" && event.key === "Enter") {
        // Enter tetap menjadi navigasi antar-sel saat daftar tertutup.
        return;
      }
      if (
        event.key === "Enter" ||
        event.key === " " ||
        event.key === "ArrowDown" ||
        event.key === "ArrowUp"
      ) {
        event.preventDefault();
        event.stopPropagation();
        openDropdown();
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        event.stopPropagation();
        if (filtered.length > 0) {
          setHighlightIdx((previous) =>
            previous >= 0 && previous < filtered.length - 1 ? previous + 1 : 0,
          );
        }
        break;
      case "ArrowUp":
        event.preventDefault();
        event.stopPropagation();
        if (filtered.length > 0) {
          setHighlightIdx((previous) =>
            previous > 0 ? previous - 1 : filtered.length - 1,
          );
        }
        break;
      case "Home":
        if (!isSearchable) {
          event.preventDefault();
          event.stopPropagation();
          if (filtered.length > 0) setHighlightIdx(0);
        }
        break;
      case "End":
        if (!isSearchable) {
          event.preventDefault();
          event.stopPropagation();
          if (filtered.length > 0) setHighlightIdx(filtered.length - 1);
        }
        break;
      case "Enter":
        event.preventDefault();
        event.stopPropagation();
        if (highlightIdx >= 0 && filtered[highlightIdx]) {
          selectOption(filtered[highlightIdx].value);
        }
        break;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        closeDropdown(true);
        break;
      case "Tab":
        closeDropdown(false);
        break;
      default:
        break;
    }
  };

  const activeOptionId =
    open && highlightIdx >= 0 && filtered[highlightIdx]
      ? `${listboxId}-option-${highlightIdx}`
      : undefined;

  const triggerClassName =
    variant === "cell"
      ? cn(
          "flex h-9 w-full items-center gap-1.5 bg-transparent px-2 text-left text-[10.5px] outline-none transition-colors",
          "hover:bg-primary/[0.025] focus-visible:bg-primary/[0.035]",
          open && "bg-primary/[0.04]",
          hasError && "bg-danger/[0.055] ring-2 ring-inset ring-danger/65",
          disabled && "cursor-not-allowed text-muted-foreground/55",
          !selected && "text-muted-foreground/60",
        )
      : cn(
          "flex w-full items-center gap-2 rounded-lg border bg-card px-3 text-left font-medium shadow-none outline-none transition-all",
          variant === "form"
            ? "h-11 rounded-xl text-base sm:text-sm"
            : "h-10 gap-1.5 px-2 text-xs sm:h-8 sm:gap-1.5 sm:rounded-md sm:px-2 sm:text-[11px]",
          disabled
            ? "cursor-not-allowed border-border/70 bg-muted/40 text-muted-foreground opacity-55"
            : hasError
              ? open
                ? "border-danger bg-danger/[0.03] ring-2 ring-danger/10"
                : "border-danger/70 bg-danger/[0.03] hover:border-danger"
              : open
                ? "border-primary bg-card ring-2 ring-primary/15"
                : "border-border/80 hover:border-primary/40 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15",
        );

  const panel = (
    <div
      ref={panelRef}
      data-modal-layer="true"
      style={{
        top: position.top,
        left: position.left,
        width: position.width,
        maxHeight: position.maxHeight,
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(
        "fixed z-[440] flex flex-col overflow-hidden rounded-xl border border-slate-300/90 bg-card shadow-2xl shadow-slate-950/20 ring-1 ring-black/[0.02]",
        "animate-scale-in dark:border-slate-700",
      )}
    >
      {isSearchable && (
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50/80 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900/50">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={searchRef}
            type="text"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setHighlightIdx(0);
            }}
            placeholder="Cari opsi…"
            aria-label="Cari opsi"
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            className="w-full bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground/55 sm:text-[11.5px]"
          />
          {search && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setSearch("");
                setHighlightIdx(0);
                searchRef.current?.focus();
              }}
              aria-label="Hapus pencarian opsi"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      <div
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel || placeholder}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
      >
        {filtered.length === 0 ? (
          <div className="px-3 py-5 text-center text-[11px] text-muted-foreground">
            Tidak ditemukan
          </div>
        ) : (
          filtered.map((option, index) => {
            const isSelected = value !== "" && option.value === value;
            const isHighlighted = index === highlightIdx;
            return (
              <button
                key={option.value}
                id={`${listboxId}-option-${index}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                data-option
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectOption(option.value)}
                onMouseEnter={() => setHighlightIdx(index)}
                className={cn(
                  "flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors duration-75 sm:min-h-0 sm:px-2 sm:py-1.5",
                  isSelected
                    ? "bg-primary/[0.08] text-primary"
                    : isHighlighted
                      ? "bg-muted/80 text-foreground"
                      : "text-foreground",
                )}
              >
                {option.color && (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full ring-2 ring-card"
                    style={{ backgroundColor: option.color }}
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate text-sm sm:text-[11.5px]",
                      isSelected ? "font-semibold" : "font-medium",
                    )}
                  >
                    {option.label}
                  </span>
                  {option.description && (
                    <span className="mt-0.5 block truncate font-mono text-[10px] font-medium uppercase tracking-[0.05em] text-muted-foreground sm:text-[9px]">
                      {option.description}
                    </span>
                  )}
                </span>
                {isSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div
      className={cn("relative", className)}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        data-grid-field={dataGridField}
        aria-label={ariaLabel}
        data-has-error={hasError ? "true" : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        title={selected ? selected.label : undefined}
        onFocus={onFocus}
        onClick={() => {
          if (disabled) return;
          if (open) {
            closeDropdown(false);
          } else {
            openDropdown();
          }
        }}
        className={triggerClassName}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {selected?.color && (
            <span
              className={cn(
                "shrink-0 rounded-full ring-2 ring-card",
                variant === "cell" ? "h-1.5 w-1.5" : "h-2 w-2",
              )}
              style={{ backgroundColor: selected.color }}
            />
          )}
          <span
            className={cn(
              "truncate",
              selected
                ? triggerTextClassName ?? "font-medium text-foreground"
                : "font-normal text-muted-foreground/65",
            )}
          >
            {selected ? selected.shortLabel ?? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "shrink-0 text-muted-foreground transition-transform duration-200",
            variant === "cell" ? "h-3 w-3" : "h-4 w-4 sm:h-3.5 sm:w-3.5",
            open && "rotate-180 text-primary",
          )}
        />
      </button>

      {open && createPortal(panel, document.body)}
    </div>
  );
}
