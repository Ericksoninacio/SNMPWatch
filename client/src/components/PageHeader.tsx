import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

type PageHeaderProps = {
  kicker: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  leading?: ReactNode;
  actionsPosition?: "inline" | "below";
  fullWidthDescription?: boolean;
  className?: string;
};

export function PageHeader({
  kicker,
  title,
  description,
  actions,
  leading,
  actionsPosition = "inline",
  fullWidthDescription = false,
  className,
}: PageHeaderProps) {
  const isStacked = actionsPosition === "below";

  return (
    <header className={cn("flex w-full flex-col gap-3", className)}>
      {leading ? <div>{leading}</div> : null}
      <div
        className={cn(
          "flex flex-col justify-between gap-4",
          !isStacked && "md:flex-row md:items-end"
        )}
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
              aria-hidden="true"
            />
            <span className="truncate">{kicker}</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground lg:text-[32px]">
            {title}
          </h1>
          {description ? (
            <p
              className={cn(
                "text-sm leading-6 text-muted-foreground",
                fullWidthDescription ? "max-w-none" : "max-w-3xl"
              )}
            >
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div
            className={cn(
              "flex flex-wrap items-center gap-2",
              !isStacked && "md:max-w-[55%] md:justify-end"
            )}
          >
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
