import { type VariantProps, cva } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { X } from "lucide-react";
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, useEffect, useId, useRef } from "react";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-10 text-sm px-4 py-2",
  {
    variants: {
      variant: {
        primary: "bg-[#0d1015] text-white hover:bg-[#1e2430]",
        secondary: "bg-[#e2eaf2] text-[#0c1118] hover:bg-[#d3dfec]",
        outline: "border border-[#cdd9e6] bg-white text-[#0c1118] hover:bg-[#f5f8fb]",
        ghost: "bg-transparent text-[#334155] hover:bg-[#e2eaf2]",
        danger: "bg-[#b42318] text-white hover:bg-[#911c13]",
        inverted: "bg-white text-[#0d1015] hover:bg-[#eef2f6]",
      },
      size: {
        sm: "min-h-9 px-3 py-1.5 text-xs rounded-lg",
        md: "min-h-10 px-4 py-2 text-sm rounded-xl",
        lg: "min-h-11 px-5 py-2.5 text-sm rounded-xl",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight",
  {
    variants: {
      tone: {
        neutral: "bg-[#e2eaf2] text-[#334155]",
        pass: "bg-[#d9f3e7] text-[#0f7a4e]",
        fail: "bg-[#fee4e2] text-[#b42318]",
        warn: "bg-[#fef0c7] text-[#9a5a00]",
        dark: "bg-[#0d1015] text-white",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export function Badge({
  children,
  tone,
  className,
}: {
  children: ReactNode;
  tone?: VariantProps<typeof badgeVariants>["tone"];
  className?: string;
}) {
  return <span className={cn(badgeVariants({ tone }), className)}>{children}</span>;
}

export function statusTone(status: string): VariantProps<typeof badgeVariants>["tone"] {
  if (status === "passed" || status === "matched" || status === "approved" || status === "valid") return "pass";
  if (status === "failed" || status === "crashed" || status === "timed_out" || status === "diff_detected" || status === "expired" || status === "changes_requested") {
    return "fail";
  }
  if (status === "running" || status === "claimed" || status === "queued" || status === "pending" || status === "no_baseline") {
    return "warn";
  }
  return "neutral";
}

export function Card({
  children,
  className,
  surface = "white",
}: {
  children: ReactNode;
  className?: string;
  surface?: "white" | "soft" | "dark";
}) {
  return (
    <div
      className={cn(
        "rounded-[20px] p-5",
        surface === "white" && "bg-white border border-[#d8e2ec]",
        surface === "soft" && "bg-[#e3ebf3] border border-[#d5e0eb]",
        surface === "dark" && "dark-surface bg-[#0d1015] text-white border border-[#1f2633]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-[#0c1118]">
        {label}
      </label>
      {hint && <p className="text-xs text-[#526275] m-0">{hint}</p>}
      {children}
    </div>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "w-full min-h-10 rounded-xl border border-[#cdd9e6] bg-white px-3.5 py-2 text-sm text-[#0c1118] placeholder:text-[#7c8da1]",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "w-full rounded-xl border border-[#cdd9e6] bg-white px-3.5 py-2.5 text-sm text-[#0c1118] placeholder:text-[#7c8da1]",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "w-full min-h-10 rounded-xl border border-[#cdd9e6] bg-white px-3 py-2 text-sm text-[#0c1118]",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

/**
 * Native HTML <dialog> modal following Modern Web Guidance (showModal, ::backdrop, Esc handling,
 * overscroll containment, native focus return).
 */
export function ModalDialog({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      className="tm-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        const dialog = ref.current;
        if (!dialog) return;
        const rect = dialog.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (outside) onClose();
      }}
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h1 id={titleId} className="text-lg font-semibold text-[#0c1118] m-0">
              {title}
            </h1>
            {description && <p className="text-sm text-[#526275] mt-1 mb-0">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-[#526275] hover:bg-[#ebf0f5] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[#c5d3e2] bg-[#f5f8fc] p-8 text-center">
      <h3 className="text-base font-semibold text-[#0c1118] m-0">{title}</h3>
      <p className="text-sm text-[#526275] mt-2 mb-0 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
