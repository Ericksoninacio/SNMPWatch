import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { ActivityIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type KPITone = "default" | "success" | "destructive" | "warning" | "info";

interface KPIItem {
  label: string;
  value: string | number;
  detail?: string;
  icon?: LucideIcon;
  tone?: KPITone;
  onClick?: () => void;
}

interface KPIStripProps {
  items: KPIItem[];
  loading?: boolean;
  className?: string;
}

/**
 * KPI Strip enxuto e operacional - sem gradientes, sem excesso de cores.
 * Cada KPI é uma unidade plana com hierarquia clara de informação.
 */
export function KPIStrip({ items, loading, className }: KPIStripProps) {
  if (loading) {
    return (
      <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-5", className)}>
        {Array.from({ length: 5 }).map((_, index) => (
          <div
            key={index}
            className="h-20 animate-pulse rounded-lg border border-border bg-card/50"
          />
        ))}
      </div>
    );
  }

  return (
    <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-5", className)}>
      {items.map((item, index) => (
        <KPICard key={index} {...item} />
      ))}
    </div>
  );
}

interface KPICardProps extends KPIItem {}

function KPICard({ label, value, detail, icon: Icon, tone = "default", onClick }: KPICardProps) {
  const toneClasses = {
    default: "text-foreground",
    success: "text-success",
    destructive: "text-destructive",
    warning: "text-warning",
    info: "text-info",
  }[tone];

  const content = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium leading-none text-muted-foreground">
          {label}
        </p>
        {Icon && (
          <Icon className={cn("h-3.5 w-3.5 shrink-0 opacity-60", toneClasses)} />
        )}
      </div>
      <p className={cn("mt-2 text-2xl font-semibold leading-none tracking-tight", toneClasses)}>
        {value}
      </p>
      {detail && (
        <p className="mt-1.5 truncate text-xs leading-none text-muted-foreground">
          {detail}
        </p>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group flex w-full flex-col items-start rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors hover:border-primary/50 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="flex w-full flex-col items-start rounded-lg border border-border bg-card px-4 py-3">
      {content}
    </div>
  );
}

/**
 * StatusStrip - Linha compacta para indicadores de status (coletor, etc).
 */
interface StatusStripProps {
  label: string;
  active: boolean;
  value: string;
  className?: string;
}

export function StatusStrip({ label, active, value, className }: StatusStripProps) {
  return (
    <div className={cn("inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5", className)}>
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          active ? "bg-success animate-pulse" : "bg-muted-foreground"
        )}
      />
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-xs font-mono text-foreground">{value}</span>
    </div>
  );
}