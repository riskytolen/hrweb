"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  selectedLabel?: string;
  color?: string;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  className?: string;
  hasError?: boolean;
  portal?: boolean;
  portalMinWidth?: number;
  compact?: boolean;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}

export default function Select({
  value,
  onChange,
  options,
  placeholder = "Pilih...",
  searchable,
  className,
  hasError,
  portal = false,
  portalMinWidth = 240,
  compact = false,
  disabled = false,
  id,
  ariaLabel,
}: SelectProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [portalStyle, setPortalStyle] = useState<React.CSSProperties>({});
  const [portalListHeight, setPortalListHeight] = useState(224);

  const isSearchable = searchable ?? options.length > 5;
  const selected = options.find((option) => option.value === value);

  const filtered = useMemo(() => {
    if (!isSearchable || !search) return options;
    const query = search.toLowerCase();
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(query) ||
        (option.selectedLabel && option.selectedLabel.toLowerCase().includes(query)),
    );
  }, [isSearchable, options, search]);

  const updatePortalPosition = useCallback(() => {
    if (!portal || !triggerRef.current) return;

    const rect = triggerRef.current.getBoundingClientRect();
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const width = Math.min(
      Math.max(rect.width, portalMinWidth),
      Math.max(160, viewportWidth - 16),
    );
    const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
    const below = viewportHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const openAbove = below < 240 && above > below;
    const available = openAbove ? above : below;
    const searchHeight = isSearchable ? 50 : 0;

    setPortalListHeight(Math.max(96, Math.min(224, available - searchHeight - 12)));
    setPortalStyle({
      position: "fixed",
      left,
      width,
      zIndex: 430,
      ...(openAbove
        ? { bottom: viewportHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
    });
  }, [isSearchable, portal, portalMinWidth]);

  useEffect(() => {
    if (disabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(false);
      setSearch("");
    }
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
      setSearch("");
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  useEffect(() => {
    if (!open || !portal) return;
    updatePortalPosition();
    const visualViewport = window.visualViewport;
    window.addEventListener("resize", updatePortalPosition);
    window.addEventListener("scroll", updatePortalPosition, true);
    visualViewport?.addEventListener("resize", updatePortalPosition);
    visualViewport?.addEventListener("scroll", updatePortalPosition);
    return () => {
      window.removeEventListener("resize", updatePortalPosition);
      window.removeEventListener("scroll", updatePortalPosition, true);
      visualViewport?.removeEventListener("resize", updatePortalPosition);
      visualViewport?.removeEventListener("scroll", updatePortalPosition);
    };
  }, [open, portal, updatePortalPosition]);

  useEffect(() => {
    if (!open || !isSearchable) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open, isSearchable]);

  useEffect(() => {
    if (!open || !listRef.current || highlightIdx < 0) return;
    const items = listRef.current.querySelectorAll("[data-option]");
    items[highlightIdx]?.scrollIntoView({ block: "nearest" });
  }, [highlightIdx, open]);

  const focusTrigger = useCallback(() => {
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const closeDropdown = useCallback((restoreFocus = false) => {
    setOpen(false);
    setSearch("");
    if (restoreFocus) focusTrigger();
  }, [focusTrigger]);

  const openDropdown = useCallback(() => {
    if (disabled) return;
    if (portal) updatePortalPosition();
    const idx = options.findIndex((option) => option.value === value);
    setHighlightIdx(idx >= 0 ? idx : options.length > 0 ? 0 : -1);
    setSearch("");
    setOpen(true);
  }, [disabled, options, portal, updatePortalPosition, value]);

  const handleSelect = useCallback(
    (nextValue: string) => {
      onChange(nextValue);
      closeDropdown(true);
    },
    [closeDropdown, onChange],
  );

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (disabled) return;

    if (!open) {
      if (
        event.key === "Enter" ||
        event.key === " " ||
        event.key === "ArrowDown" ||
        event.key === "ArrowUp"
      ) {
        event.preventDefault();
        openDropdown();
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (filtered.length > 0) {
          setHighlightIdx((prev) => (prev >= 0 && prev < filtered.length - 1 ? prev + 1 : 0));
        }
        break;
      case "ArrowUp":
        event.preventDefault();
        if (filtered.length > 0) {
          setHighlightIdx((prev) => (prev > 0 ? prev - 1 : filtered.length - 1));
        }
        break;
      case "Home":
        if (!isSearchable) {
          event.preventDefault();
          if (filtered.length > 0) setHighlightIdx(0);
        }
        break;
      case "End":
        if (!isSearchable) {
          event.preventDefault();
          if (filtered.length > 0) setHighlightIdx(filtered.length - 1);
        }
        break;
      case "Enter":
        event.preventDefault();
        if (highlightIdx >= 0 && filtered[highlightIdx]) {
          handleSelect(filtered[highlightIdx].value);
        }
        break;
      case " ":
        if (!isSearchable) {
          event.preventDefault();
          if (highlightIdx >= 0 && filtered[highlightIdx]) {
            handleSelect(filtered[highlightIdx].value);
          }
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

  const dropdown = (
    <div
      ref={dropdownRef}
      data-modal-layer="true"
      style={portal ? portalStyle : undefined}
      className={cn(
        portal ? "fixed" : "absolute z-50 mt-2 w-full",
        "overflow-hidden rounded-2xl border border-border/70 bg-card/95 shadow-2xl shadow-slate-950/20 backdrop-blur-xl",
        "animate-scale-in",
      )}
    >
      {isSearchable && (
        <div className="flex items-center gap-2 border-b border-border/70 bg-muted/30 px-3 py-2.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={searchRef}
            type="text"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setHighlightIdx(0);
            }}
            placeholder="Cari..."
            aria-label="Cari opsi"
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/50"
          />
        </div>
      )}

      <div
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel || placeholder}
        style={portal ? { maxHeight: portalListHeight } : undefined}
        className={cn(!portal && "max-h-56", "overflow-y-auto overscroll-contain p-1.5")}
      >
        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-center text-sm text-muted-foreground">
            Tidak ditemukan
          </div>
        ) : (
          filtered.map((option, idx) => {
            const isSelected = option.value === value;
            const isHighlighted = idx === highlightIdx;
            return (
              <button
                key={option.value}
                id={`${listboxId}-option-${idx}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                data-option
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleSelect(option.value)}
                onMouseEnter={() => setHighlightIdx(idx)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition-colors duration-100",
                  isSelected
                    ? "bg-primary/[0.08] font-semibold text-primary"
                    : isHighlighted
                      ? "bg-muted/70 text-foreground"
                      : "text-foreground",
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {option.color && (
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-card"
                      style={{ backgroundColor: option.color }}
                    />
                  )}
                  <span className="truncate">{option.label}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {option.selectedLabel && (
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {option.selectedLabel}
                    </span>
                  )}
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={containerRef}
      className={cn("relative", className)}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => {
          if (disabled) return;
          if (open) {
            closeDropdown(false);
          } else {
            openDropdown();
          }
        }}
        className={cn(
          "flex w-full items-center justify-between gap-2 border text-left shadow-sm outline-none transition-all duration-200",
          compact
            ? "min-h-[34px] rounded-lg px-2 py-1.5 text-xs"
            : "min-h-[42px] rounded-xl px-3 py-2.5 text-sm",
          disabled
            ? "cursor-not-allowed border-border/70 bg-muted/40 text-muted-foreground opacity-60 shadow-none"
            : hasError
              ? open
                ? "border-danger bg-danger/[0.03] ring-4 ring-danger/10"
                : "border-danger/70 bg-danger/[0.03] hover:border-danger"
              : open
                ? "border-primary bg-card ring-4 ring-primary/10"
                : "border-border/80 bg-card hover:border-primary/40",
        )}
      >
        <span
          className={cn(
            "flex min-w-0 items-center text-left",
            compact ? "gap-1.5" : "gap-2",
            !selected && "text-muted-foreground/60",
            selected ? "font-medium text-foreground" : "",
          )}
        >
          {selected ? (
            <>
              {selected.color && (
                <span
                  className={cn(
                    "shrink-0 rounded-full ring-2 ring-card",
                    compact ? "h-1.5 w-1.5" : "h-2 w-2",
                  )}
                  style={{ backgroundColor: selected.color }}
                />
              )}
              <span className="truncate">{selected.selectedLabel || selected.label}</span>
            </>
          ) : (
            <span className="truncate font-normal">{placeholder}</span>
          )}
        </span>
        <span
          className={cn(
            "flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors",
            open && "text-primary",
          )}
        >
          <ChevronDown
            className={cn(
              "transition-transform duration-200",
              compact ? "h-3 w-3" : "h-4 w-4",
              open && "rotate-180",
            )}
          />
        </span>
      </button>

      {open && (portal ? createPortal(dropdown, document.body) : dropdown)}
    </div>
  );
}
