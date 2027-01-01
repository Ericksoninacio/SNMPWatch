import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { ShiftsPanel } from "@/components/ShiftsPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { trpc } from "@/lib/trpc";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MessageCircle,
  Pencil,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserPlus,
  UserRound,
  Users as UsersIcon,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

function stripBrazilCountryCode(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length > 11 && digits.startsWith("55")) {
    return digits.slice(2);
  }
  return digits;
}

function formatPhone(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10)
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function formatStoredPhone(value: string | null) {
  if (!value) return "";
  return formatPhone(stripBrazilCountryCode(value));
}

function isValidPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return /^(?:[1-9][0-9])(?:9[0-9]{8}|[2-9][0-9]{7})$/.test(digits);
}

function isValidStoredPhone(value: string | null) {
  if (!value) return false;
  return isValidPhone(stripBrazilCountryCode(value));
}

function initials(name: string | null, username: string | null) {
  const source = name?.trim() || username?.trim() || "U";
  return source
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || "")
    .join("");
}

function formatLastAccess(value: Date | string | null | undefined) {
  if (!value) return { primary: "Nunca acessou", secondary: "Sem registro" };
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() <= 0) {
    return { primary: "Nunca acessou", secondary: "Sem registro" };
  }

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMs / 3_600_000);

  const timeStr = date.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const dateStr = date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  if (diffMs >= 0 && diffMin < 1) {
    return { primary: "Agora mesmo", secondary: `${dateStr} · ${timeStr}` };
  }
  if (diffMs >= 0 && diffMin < 60) {
    return {
      primary: `Há ${diffMin} min`,
      secondary: `${dateStr} · ${timeStr}`,
    };
  }
  if (diffMs >= 0 && diffHours < 24 && date.getDate() === now.getDate()) {
    return { primary: `Hoje, ${timeStr}`, secondary: dateStr };
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return { primary: `Ontem, ${timeStr}`, secondary: dateStr };
  }

  return { primary: dateStr, secondary: timeStr };
}

function twoFactorMeta(status: "enabled" | "pending" | "disabled") {
  if (status === "enabled") {
    return {
      label: "2FA ativo",
      shortLabel: "Ativo",
      className:
        "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      icon: ShieldCheck,
    };
  }
  if (status === "pending") {
    return {
      label: "2FA pendente",
      shortLabel: "Pendente",
      className:
        "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      icon: Clock3,
    };
  }
  return {
    label: "Sem 2FA",
    shortLabel: "Sem 2FA",
    className:
      "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
    icon: ShieldAlert,
  };
}

type UserRecord = {
  id: number;
  username: string | null;
  name: string | null;
  email: string | null;
  openId: string;
  loginMethod: string | null;
  role: "user" | "admin";
  isActive: number;
  twoFactorStatus: "enabled" | "pending" | "disabled";
  phone: string | null;
  whatsappAlerts: number;
  glpiUserId: number | null;
  hasGlpiUserToken: number;
  lastSignedIn: Date;
};

type StatusFilter = "all" | "active" | "inactive";
type RoleFilter = "all" | "admin" | "user";
type TwoFactorFilter = "all" | "enabled" | "pending" | "disabled";

const inputClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none transition placeholder:text-muted-foreground/80 focus:border-primary focus:ring-2 focus:ring-primary/20 autofill:bg-background autofill:text-foreground";
const selectClass =
  "h-10 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";
const labelClass =
  "block space-y-1.5 text-xs font-medium text-muted-foreground";
const sectionBoxClass =
  "space-y-4 rounded-xl border border-border/70 bg-muted/25 p-4";

/**
 * Vínculo com o GLPI: escolha o usuário correspondente (pelo ID, numa lista
 * com busca — o e-mail pode não vir da API) e, opcionalmente, o User-Token
 * individual dele. O token de Configurações continua sendo do sistema; o
 * individual permite agir como o usuário no GLPI. O ID vinculado é o que a
 * Assistência usa para filtrar os chamados observados.
 */
function GlpiUserLinkField({
  glpiUserId,
  hasGlpiUserToken,
  tokenValue,
  onSelectUser,
  onTokenChange,
}: {
  glpiUserId: number | null;
  hasGlpiUserToken: boolean;
  tokenValue: string;
  onSelectUser: (id: number | null) => void;
  onTokenChange: (token: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const directory = trpc.glpi.userDirectory.useQuery(undefined, {
    retry: 0,
    staleTime: 5 * 60_000,
  });
  const query = search.trim().toLocaleLowerCase("pt-BR");
  const filtered = (directory.data ?? []).filter(user => {
    if (!query) return true;
    return (
      (user.name ?? "").toLocaleLowerCase("pt-BR").includes(query) ||
      (user.email ?? "").toLocaleLowerCase("pt-BR").includes(query)
    );
  });
  const linked =
    glpiUserId !== null
      ? (directory.data ?? []).find(user => user.id === glpiUserId)
      : undefined;
  const linkedLabel =
    glpiUserId === null
      ? "Selecionar usuário do GLPI…"
      : linked
        ? `${linked.name ?? `Usuário GLPI #${linked.id}`}${
            linked.email ? ` · ${linked.email}` : ""
          }`
        : `Usuário GLPI #${glpiUserId}`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          Usuário do GLPI
        </span>
        {glpiUserId !== null && (
          <button
            type="button"
            onClick={() => onSelectUser(null)}
            className="rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            Remover vínculo
          </button>
        )}
      </div>
      <Popover
        open={pickerOpen}
        onOpenChange={open => {
          setPickerOpen(open);
          if (!open) setSearch("");
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-input bg-background px-3 text-left text-sm text-foreground outline-none transition hover:bg-muted/40 focus:border-primary focus:ring-2 focus:ring-primary/20"
          >
            <span className="truncate">{linkedLabel}</span>
            <UsersIcon className="h-4 w-4 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[var(--radix-popover-trigger-width)] p-0"
        >
          <Command className="rounded-lg border-none">
            <CommandInput
              placeholder="Buscar por nome ou e-mail…"
              value={search}
              onValueChange={setSearch}
            />
            <CommandList className="max-h-64">
              {directory.isError ? (
                <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                  {directory.error.message}
                </p>
              ) : directory.isLoading ? (
                <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                  Carregando usuários do GLPI…
                </p>
              ) : (
                <>
                  {filtered.slice(0, 60).map(user => (
                    <CommandItem
                      key={user.id}
                      value={`${user.name ?? ""} ${user.email ?? ""} ${user.id}`}
                      onSelect={() => {
                        onSelectUser(user.id);
                        setPickerOpen(false);
                      }}
                      className="gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {user.name ?? `Usuário GLPI #${user.id}`}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {user.email
                            ? `${user.email} · #${user.id}`
                            : `#${user.id}`}
                        </p>
                      </div>
                      {user.id === glpiUserId && (
                        <Check className="h-4 w-4 shrink-0 text-primary" />
                      )}
                    </CommandItem>
                  ))}
                  {filtered.length === 0 && (
                    <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                      {search
                        ? "Nenhum usuário encontrado."
                        : "Nenhum usuário retornado pelo GLPI."}
                    </p>
                  )}
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <span className="block text-[11px] text-muted-foreground">
        Vincula este cadastro ao usuário do GLPI (usado nos chamados observados
        da Assistência). A lista é buscada no GLPI.
      </span>

      <div className="space-y-1.5 pt-2">
        <span className="block text-xs font-medium text-muted-foreground">
          User-Token individual do GLPI
        </span>
        <Input
          type="password"
          placeholder={
            hasGlpiUserToken
              ? "Token salvo — digite um novo para substituir"
              : "Cole o User-Token pessoal (opcional)"
          }
          value={tokenValue}
          onChange={event => onTokenChange(event.target.value)}
          autoComplete="new-password"
        />
        <span className="block text-[11px] text-muted-foreground">
          Opcional. Permite agir como esse usuário no GLPI; o token de
          Configurações continua sendo do sistema.
        </span>
      </div>
    </div>
  );
}

function UserAvatar({
  user,
  size = "md",
}: {
  user: Pick<UserRecord, "name" | "username" | "role" | "isActive">;
  size?: "md" | "lg";
}) {
  const isActive = user.isActive === 1;
  const isAdmin = user.role === "admin";
  const boxClass =
    size === "lg"
      ? "h-12 w-12 rounded-2xl text-sm"
      : "h-10 w-10 rounded-xl text-xs";
  const toneClass = !isActive
    ? "bg-muted text-muted-foreground ring-1 ring-border"
    : isAdmin
      ? "bg-primary/15 text-primary ring-1 ring-primary/25"
      : "bg-secondary text-secondary-foreground ring-1 ring-border/80";

  return (
    <div className="relative shrink-0">
      <div
        className={`flex items-center justify-center font-semibold tracking-tight ${boxClass} ${toneClass}`}
      >
        {initials(user.name, user.username)}
      </div>
      <span
        className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card ${
          isActive ? "bg-emerald-500" : "bg-muted-foreground/50"
        }`}
        aria-hidden="true"
      />
    </div>
  );
}

function SummaryCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  active = false,
  progress,
  onClick,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: typeof UsersIcon;
  tone: "teal" | "emerald" | "amber" | "slate";
  active?: boolean;
  progress?: number;
  onClick?: () => void;
}) {
  const styles = {
    teal: {
      border: "border-l-primary",
      gradient: "from-primary/[0.08] via-card to-card",
      icon: "bg-primary text-primary-foreground",
      bar: "bg-primary",
      ring: "ring-2 ring-primary/40 border-primary/50",
    },
    emerald: {
      border: "border-l-emerald-500",
      gradient: "from-emerald-500/[0.09] via-card to-card",
      icon: "bg-emerald-500 text-white",
      bar: "bg-emerald-500",
      ring: "ring-2 ring-emerald-500/40 border-emerald-500/50",
    },
    amber: {
      border: "border-l-amber-500",
      gradient: "from-amber-500/[0.1] via-card to-card",
      icon: "bg-amber-500 text-white",
      bar: "bg-amber-500",
      ring: "ring-2 ring-amber-500/40 border-amber-500/50",
    },
    slate: {
      border: "border-l-slate-400 dark:border-l-slate-500",
      gradient: "from-muted/60 via-card to-card",
      icon: "bg-slate-600 text-white dark:bg-slate-500",
      bar: "bg-slate-500",
      ring: "ring-2 ring-primary/35 border-primary/40",
    },
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex w-full flex-col justify-between rounded-2xl border border-l-4 border-border bg-gradient-to-br p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${styles.border} ${styles.gradient} ${active ? styles.ring : ""}`}
    >
      <div className="flex w-full items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {value}
          </p>
        </div>
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-sm transition-transform group-hover:scale-105 ${styles.icon}`}
        >
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <div className="mt-3 w-full space-y-1.5">
        {typeof progress === "number" && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-all duration-500 ${styles.bar}`}
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
        )}
        <p className="truncate text-[11px] text-muted-foreground">{hint}</p>
      </div>
    </button>
  );
}

function UsersSkeletonRows() {
  return (
    <div className="divide-y divide-border/70">
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          className="grid items-center gap-4 px-5 py-4 xl:grid-cols-[minmax(230px,1.5fr)_140px_100px_136px_minmax(190px,1fr)_145px_124px] xl:px-6"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-xl" />
            <div className="space-y-2">
              <Skeleton className="h-3.5 w-36" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-16 rounded-full" />
          <Skeleton className="h-6 w-24 rounded-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3 w-16" />
          </div>
          <div className="flex justify-end gap-2">
            <Skeleton className="h-8 w-20 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Users() {
  const me = trpc.auth.me.useQuery();
  const users = trpc.users.list.useQuery(undefined, {
    enabled: me.data?.role === "admin",
  });
  const utils = trpc.useUtils();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [phone, setPhone] = useState("");
  const [whatsappAlerts, setWhatsappAlerts] = useState(false);
  const [glpiUserId, setGlpiUserId] = useState<number | null>(null);
  const [glpiUserToken, setGlpiUserToken] = useState("");
  const [editGlpiToken, setEditGlpiToken] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"usuarios" | "escalas">(() => {
    try {
      return new URLSearchParams(window.location.search).get("tab") ===
        "escalas"
        ? "escalas"
        : "usuarios";
    } catch {
      return "usuarios";
    }
  });

  const [editing, setEditing] = useState<UserRecord | null>(null);
  const [editPassword, setEditPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [testingUserId, setTestingUserId] = useState<number | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [twoFactorFilter, setTwoFactorFilter] =
    useState<TwoFactorFilter>("all");
  const [whatsappOnly, setWhatsappOnly] = useState(false);

  const [twoFactorSetup, setTwoFactorSetup] = useState<{
    account: string;
    secret: string;
    otpauthUrl: string;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [twoFactorRecoveryCodes, setTwoFactorRecoveryCodes] = useState<
    string[]
  >([]);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  const refreshUsers = async () => {
    await utils.users.list.invalidate();
    await utils.auth.me.invalidate();
  };

  const resetCreateForm = () => {
    setUsername("");
    setPassword("");
    setName("");
    setEmail("");
    setIsAdmin(false);
    setPhone("");
    setWhatsappAlerts(false);
    setGlpiUserId(null);
    setGlpiUserToken("");
    setShowPassword(false);
  };

  const closeEditDialog = () => {
    setEditing(null);
    setEditPassword("");
    setEditGlpiToken("");
    setShowEditPassword(false);
    setTwoFactorSetup(null);
    setTwoFactorCode("");
    setTwoFactorRecoveryCodes([]);
    setCopiedSecret(false);
    setCopiedRecovery(false);
  };

  const create = trpc.users.create.useMutation({
    onSuccess: async () => {
      resetCreateForm();
      setCreateOpen(false);
      await refreshUsers();
      toast.success("Usuário cadastrado com sucesso");
    },
    onError: error => toast.error(error.message),
  });

  const update = trpc.users.update.useMutation({
    onSuccess: async () => {
      closeEditDialog();
      await refreshUsers();
      toast.success("Alterações salvas");
    },
    onError: error => toast.error(error.message),
  });

  const testWhatsApp = trpc.users.testWhatsApp.useMutation({
    onSuccess: () => toast.success("Mensagem de teste enviada pelo WhatsApp"),
    onError: error => toast.error(error.message),
    onSettled: () => setTestingUserId(null),
  });

  const setupTwoFactor = trpc.users.twoFactorSetup.useMutation({
    onSuccess: result => {
      setTwoFactorSetup(result);
      setTwoFactorCode("");
      setTwoFactorRecoveryCodes([]);
      setCopiedSecret(false);
      toast.success(
        "Escaneie o QR Code e informe o código de 6 dígitos para ativar o 2FA."
      );
    },
    onError: error => toast.error(error.message),
  });

  const confirmTwoFactor = trpc.users.twoFactorConfirm.useMutation({
    onSuccess: async result => {
      setTwoFactorSetup(null);
      setTwoFactorCode("");
      setTwoFactorRecoveryCodes(result.codes);
      setEditing(prev =>
        prev ? { ...prev, twoFactorStatus: "enabled" } : prev
      );
      await refreshUsers();
      toast.success("Código validado e 2FA ativado para o usuário.");
    },
    onError: error => toast.error(error.message),
  });

  const allUsers = (users.data ?? []) as UserRecord[];

  const stats = useMemo(() => {
    const total = allUsers.length;
    const active = allUsers.filter(u => u.isActive === 1).length;
    const inactive = total - active;
    const admins = allUsers.filter(u => u.role === "admin").length;
    const twoFactorEnabled = allUsers.filter(
      u => u.twoFactorStatus === "enabled"
    ).length;
    const twoFactorPending = allUsers.filter(
      u => u.twoFactorStatus === "pending"
    ).length;
    const twoFactorMissing = total - twoFactorEnabled - twoFactorPending;
    const twoFactorPct =
      total > 0 ? Math.round((twoFactorEnabled / total) * 100) : 0;
    const whatsappReady = allUsers.filter(
      u => u.whatsappAlerts === 1 && isValidStoredPhone(u.phone)
    ).length;
    return {
      total,
      active,
      inactive,
      admins,
      twoFactorEnabled,
      twoFactorPending,
      twoFactorMissing,
      twoFactorPct,
      whatsappReady,
    };
  }, [allUsers]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    statusFilter !== "all" ||
    roleFilter !== "all" ||
    twoFactorFilter !== "all" ||
    whatsappOnly;

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setRoleFilter("all");
    setTwoFactorFilter("all");
    setWhatsappOnly(false);
  };

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const queryDigits = search.replace(/\D/g, "");
    return [...allUsers]
      .filter(user => {
        const displayPhone = formatStoredPhone(user.phone);
        const matchesQuery =
          !query ||
          `${user.name ?? ""} @${user.username ?? ""} ${user.email ?? ""} ${displayPhone}`
            .toLocaleLowerCase()
            .includes(query) ||
          (queryDigits.length >= 3 &&
            stripBrazilCountryCode(user.phone ?? "").includes(queryDigits));
        const matchesStatus =
          statusFilter === "all" ||
          (statusFilter === "active"
            ? user.isActive === 1
            : user.isActive !== 1);
        const matchesRole = roleFilter === "all" || user.role === roleFilter;
        const matchesTwoFactor =
          twoFactorFilter === "all" || user.twoFactorStatus === twoFactorFilter;
        const matchesWhatsApp =
          !whatsappOnly ||
          (user.whatsappAlerts === 1 && isValidStoredPhone(user.phone));
        return (
          matchesQuery &&
          matchesStatus &&
          matchesRole &&
          matchesTwoFactor &&
          matchesWhatsApp
        );
      })
      .sort((left, right) => left.id - right.id);
  }, [
    allUsers,
    roleFilter,
    search,
    statusFilter,
    twoFactorFilter,
    whatsappOnly,
  ]);

  const openEdit = (user: UserRecord) => {
    setEditing({
      ...user,
      phone: user.phone ? formatStoredPhone(user.phone) : null,
    });
    setEditPassword("");
    setEditGlpiToken("");
    setShowEditPassword(false);
    setTwoFactorSetup(null);
    setTwoFactorCode("");
    setTwoFactorRecoveryCodes([]);
    setCopiedSecret(false);
    setCopiedRecovery(false);
  };

  const handleTestWhatsApp = (userId: number) => {
    setTestingUserId(userId);
    testWhatsApp.mutate({ userId });
  };

  const copyText = async (
    text: string,
    onDone: (value: boolean) => void,
    message: string
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone(true);
      toast.success(message);
      window.setTimeout(() => onDone(false), 2000);
    } catch {
      toast.error("Não foi possível copiar para a área de transferência.");
    }
  };

  const downloadRecoveryCodes = () => {
    if (!editing || twoFactorRecoveryCodes.length === 0) return;
    const content = [
      `SNMPWatch - Códigos de recuperação 2FA`,
      `Usuário: @${editing.username || editing.id}`,
      `Gerado em: ${new Date().toLocaleString("pt-BR")}`,
      "",
      ...twoFactorRecoveryCodes,
      "",
      "Guarde em local seguro. Cada código pode ser usado uma única vez.",
    ].join("\n");
    const url = URL.createObjectURL(
      new Blob([content], { type: "text/plain;charset=utf-8" })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `snmpwatch-2fa-${editing.username || editing.id}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Arquivo de códigos baixado");
  };

  const submitCreate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phone && !isValidPhone(phone)) {
      toast.error("Informe um telefone brasileiro válido com DDD");
      return;
    }
    create.mutate({
      username,
      password,
      name: name || undefined,
      email: email.trim() || undefined,
      role: isAdmin ? "admin" : "user",
      phone: phone || undefined,
      whatsappAlerts,
      glpiUserId: glpiUserId ?? undefined,
      glpiUserToken: glpiUserToken.trim() || undefined,
    });
  };

  const submitUpdate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    if (editing.phone && !isValidPhone(editing.phone)) {
      toast.error("Informe um telefone brasileiro válido com DDD");
      return;
    }
    update.mutate({
      userId: editing.id,
      username: editing.username || "",
      name: editing.name || undefined,
      email: editing.email?.trim() || undefined,
      role: editing.role,
      isActive: Boolean(editing.isActive),
      phone: editing.phone || undefined,
      whatsappAlerts: Boolean(editing.whatsappAlerts),
      glpiUserId: editing.glpiUserId ?? undefined,
      glpiUserToken: editGlpiToken.trim() || undefined,
      password: editPassword || undefined,
    });
  };

  const originalEditingUser = editing
    ? allUsers.find(u => u.id === editing.id)
    : undefined;
  const canTestEditingWhatsApp = Boolean(
    originalEditingUser &&
      originalEditingUser.whatsappAlerts === 1 &&
      isValidStoredPhone(originalEditingUser.phone)
  );
  const isEditingSelf = Boolean(
    editing && me.data && editing.id === me.data.id
  );

  const editView: "form" | "2fa-setup" | "2fa-codes" =
    twoFactorRecoveryCodes.length > 0
      ? "2fa-codes"
      : twoFactorSetup
        ? "2fa-setup"
        : "form";

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Controle de acesso"
        title="Usuários e permissões"
        description="Administre o acesso ao SNMPWatch, a adoção de 2FA, os canais de alerta e o estado operacional das contas."
        actions={
          me.data?.role === "admin" ? (
            <>
              <Button
                variant="outline"
                className="h-10 rounded-xl"
                onClick={() => void users.refetch()}
                disabled={users.isFetching}
              >
                <RefreshCw
                  className={`mr-2 h-4 w-4 ${users.isFetching ? "animate-spin" : ""}`}
                />
                Atualizar
              </Button>
              <Button
                className="h-10 rounded-xl px-4 shadow-sm"
                onClick={() => setCreateOpen(true)}
              >
                <UserPlus className="mr-2 h-4 w-4" />
                Novo usuário
              </Button>
            </>
          ) : undefined
        }
      />

      {!me.data ? (
        <Card className="rounded-2xl border-border bg-card shadow-sm">
          <CardContent className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Lock className="h-5 w-5" />
            </div>
            <p className="text-base font-semibold text-foreground">
              Autenticação necessária
            </p>
            <p className="max-w-md text-sm text-muted-foreground">
              Faça login para administrar usuários, permissões e autenticação em
              dois fatores.
            </p>
          </CardContent>
        </Card>
      ) : me.data.role !== "admin" ? (
        <Card className="rounded-2xl border-border bg-card shadow-sm">
          <CardContent className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <p className="text-base font-semibold text-foreground">
              Acesso restrito a administradores
            </p>
            <p className="max-w-md text-sm text-muted-foreground">
              Seu usuário não possui permissão de administrador para acessar a
              gestão de contas.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-[var(--section-gap)]">
          <div
            className="flex w-fit items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-sm"
            role="tablist"
            aria-label="Seções da tela de usuários"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "usuarios"}
              onClick={() => setActiveTab("usuarios")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                activeTab === "usuarios"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <UsersIcon className="h-4 w-4" />
              Usuários
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "escalas"}
              onClick={() => setActiveTab("escalas")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                activeTab === "escalas"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <CalendarDays className="h-4 w-4" />
              Escalas
            </button>
          </div>

          {activeTab === "escalas" ? (
            <ShiftsPanel />
          ) : (
            <>
              <section
                aria-label="Resumo de usuários"
                className="grid gap-[var(--card-gap)] sm:grid-cols-2 xl:grid-cols-4"
              >
                <SummaryCard
                  label="Contas cadastradas"
                  value={users.isLoading ? "…" : stats.total}
                  hint={`${stats.active} ${stats.active === 1 ? "ativa" : "ativas"} · ${stats.inactive} ${stats.inactive === 1 ? "inativa" : "inativas"}`}
                  icon={UsersIcon}
                  tone="teal"
                  active={!hasActiveFilters}
                  onClick={clearFilters}
                />
                <SummaryCard
                  label="Administradores"
                  value={users.isLoading ? "…" : stats.admins}
                  hint={
                    stats.total > 0
                      ? `${Math.round((stats.admins / stats.total) * 100)}% com acesso total`
                      : "Nenhum administrador"
                  }
                  icon={Shield}
                  tone="slate"
                  active={roleFilter === "admin"}
                  onClick={() =>
                    setRoleFilter(prev => (prev === "admin" ? "all" : "admin"))
                  }
                />
                <SummaryCard
                  label="Cobertura de 2FA"
                  value={
                    users.isLoading
                      ? "…"
                      : `${stats.twoFactorEnabled}/${stats.total}`
                  }
                  hint={
                    stats.twoFactorMissing > 0
                      ? `${stats.twoFactorMissing} sem 2FA · ${stats.twoFactorPct}% protegido`
                      : `${stats.twoFactorPct}% das contas protegidas`
                  }
                  icon={ShieldCheck}
                  tone={
                    stats.total > 0 && stats.twoFactorEnabled === stats.total
                      ? "emerald"
                      : "amber"
                  }
                  progress={stats.twoFactorPct}
                  active={twoFactorFilter === "disabled"}
                  onClick={() =>
                    setTwoFactorFilter(prev =>
                      prev === "disabled" ? "all" : "disabled"
                    )
                  }
                />
                <SummaryCard
                  label="Alertas por WhatsApp"
                  value={users.isLoading ? "…" : stats.whatsappReady}
                  hint={
                    stats.whatsappReady === 1
                      ? "1 conta pronta para receber alertas"
                      : `${stats.whatsappReady} contas prontas para receber alertas`
                  }
                  icon={MessageCircle}
                  tone="emerald"
                  active={whatsappOnly}
                  onClick={() => setWhatsappOnly(prev => !prev)}
                />
              </section>

              {/* Modal de criação */}
              <Dialog
                open={createOpen}
                onOpenChange={open => {
                  setCreateOpen(open);
                  if (!open) resetCreateForm();
                }}
              >
                <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-border bg-card p-6 sm:max-w-[580px]">
                  <DialogHeader className="space-y-2 pb-1">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/25">
                        <UserPlus className="h-5 w-5" />
                      </div>
                      <div>
                        <DialogTitle className="text-lg font-semibold text-foreground">
                          Cadastrar usuário
                        </DialogTitle>
                        <DialogDescription className="text-xs sm:text-sm">
                          Crie um novo acesso ao SNMPWatch com permissões e
                          notificações configuradas.
                        </DialogDescription>
                      </div>
                    </div>
                  </DialogHeader>

                  <form
                    className="space-y-4 pt-2"
                    onSubmit={submitCreate}
                    autoComplete="off"
                  >
                    <div className={sectionBoxClass}>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        Identidade e acesso
                      </p>
                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <label className={labelClass}>
                          Nome completo
                          <input
                            className={inputClass}
                            placeholder="Ex.: Maria Silva"
                            value={name}
                            onChange={event => setName(event.target.value)}
                            autoComplete="off"
                          />
                        </label>
                        <label className={labelClass}>
                          Usuário *
                          <input
                            className={inputClass}
                            placeholder="ex.: operador.ti"
                            value={username}
                            onChange={event => setUsername(event.target.value)}
                            required
                            autoComplete="off"
                          />
                        </label>
                      </div>
                      <label className={labelClass}>
                        E-mail corporativo
                        <input
                          className={inputClass}
                          type="email"
                          placeholder="nome@empresa.com.br"
                          value={email}
                          onChange={event => setEmail(event.target.value)}
                          autoComplete="off"
                        />
                      </label>
                      <GlpiUserLinkField
                        glpiUserId={glpiUserId}
                        hasGlpiUserToken={false}
                        tokenValue={glpiUserToken}
                        onSelectUser={setGlpiUserId}
                        onTokenChange={setGlpiUserToken}
                      />
                      <label className={labelClass}>
                        Senha *
                        <div className="relative">
                          <input
                            className={`${inputClass} pr-10`}
                            placeholder="Defina uma senha forte"
                            type={showPassword ? "text" : "password"}
                            value={password}
                            onChange={event => setPassword(event.target.value)}
                            required
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                            onClick={() => setShowPassword(value => !value)}
                            aria-label={
                              showPassword ? "Ocultar senha" : "Mostrar senha"
                            }
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          Recomendado: 8 ou mais caracteres com letras e
                          números.
                        </span>
                      </label>
                    </div>

                    <div className={sectionBoxClass}>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        Contato e notificações
                      </p>
                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <label className={labelClass}>
                          Telefone com DDD
                          <input
                            className={`${inputClass} tabular-nums`}
                            placeholder="(65) 99999-9999"
                            value={phone}
                            onChange={event => {
                              const next = formatPhone(event.target.value);
                              setPhone(next);
                              if (!isValidPhone(next)) setWhatsappAlerts(false);
                            }}
                            inputMode="tel"
                            autoComplete="off"
                          />
                          <span className="text-[11px] text-muted-foreground">
                            Celular ou fixo brasileiro.
                          </span>
                        </label>
                        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground">
                              Alertas WhatsApp
                            </p>
                            <p className="text-[11px] leading-4 text-muted-foreground">
                              {isValidPhone(phone)
                                ? "Receberá avisos neste número."
                                : "Informe um telefone válido."}
                            </p>
                          </div>
                          <Switch
                            checked={whatsappAlerts}
                            disabled={!isValidPhone(phone)}
                            onCheckedChange={setWhatsappAlerts}
                            aria-label="Receber alertas por WhatsApp"
                          />
                        </div>
                      </div>
                    </div>

                    <div className={sectionBoxClass}>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                        Permissões
                      </p>
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                        <div>
                          <p className="text-sm font-medium text-foreground">
                            Perfil administrador
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Acesso completo a usuários, segurança e auditoria.
                          </p>
                        </div>
                        <Switch
                          checked={isAdmin}
                          onCheckedChange={setIsAdmin}
                          aria-label="Definir como administrador"
                        />
                      </div>
                    </div>

                    <DialogFooter className="gap-2 pt-2">
                      <Button
                        type="button"
                        variant="ghost"
                        className="rounded-xl"
                        onClick={() => setCreateOpen(false)}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-xl"
                        onClick={resetCreateForm}
                        disabled={create.isPending}
                      >
                        Limpar
                      </Button>
                      <Button
                        type="submit"
                        className="rounded-xl"
                        disabled={create.isPending}
                      >
                        {create.isPending ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Cadastrando…
                          </>
                        ) : (
                          <>
                            <UserPlus className="mr-2 h-4 w-4" />
                            Cadastrar
                          </>
                        )}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>

              {/* Modal de edição + 2FA integrado */}
              <Dialog
                open={Boolean(editing)}
                onOpenChange={open => {
                  if (!open) closeEditDialog();
                }}
              >
                <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-border bg-card p-6 sm:max-w-[600px]">
                  {editing && (
                    <>
                      <DialogHeader className="space-y-3 pb-1">
                        <div className="flex items-start gap-3.5 pr-6">
                          <UserAvatar user={editing} size="lg" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <DialogTitle className="truncate text-lg font-semibold text-foreground">
                                {editView === "2fa-setup"
                                  ? "Configurar autenticação 2FA"
                                  : editView === "2fa-codes"
                                    ? "Códigos de recuperação"
                                    : editing.name || "Editar usuário"}
                              </DialogTitle>
                              {isEditingSelf && editView === "form" && (
                                <Badge
                                  variant="outline"
                                  className="border-primary/30 bg-primary/10 px-2 py-0 text-[10px] font-semibold text-primary"
                                >
                                  Você
                                </Badge>
                              )}
                            </div>
                            <DialogDescription className="mt-0.5 truncate text-xs sm:text-sm">
                              @
                              {editing.username ||
                                editing.email ||
                                editing.openId}
                            </DialogDescription>
                            {editView === "form" && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant="outline"
                                  className={
                                    editing.role === "admin"
                                      ? "border-primary/30 bg-primary/10 text-[11px] text-primary"
                                      : "border-border bg-muted/60 text-[11px] text-muted-foreground"
                                  }
                                >
                                  {editing.role === "admin"
                                    ? "Administrador"
                                    : "Assistente"}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`text-[11px] ${
                                    editing.isActive
                                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                      : "border-border bg-muted text-muted-foreground"
                                  }`}
                                >
                                  {editing.isActive ? "Ativo" : "Inativo"}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`text-[11px] ${twoFactorMeta(editing.twoFactorStatus).className}`}
                                >
                                  {twoFactorMeta(editing.twoFactorStatus).label}
                                </Badge>
                              </div>
                            )}
                          </div>
                        </div>
                      </DialogHeader>

                      {editView === "form" && (
                        <form
                          className="space-y-4 pt-2"
                          onSubmit={submitUpdate}
                          autoComplete="off"
                        >
                          <div className={sectionBoxClass}>
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                              Identidade e acesso
                            </p>
                            <div className="grid gap-3.5 sm:grid-cols-2">
                              <label className={labelClass}>
                                Nome completo
                                <input
                                  className={inputClass}
                                  value={editing.name ?? ""}
                                  onChange={event =>
                                    setEditing({
                                      ...editing,
                                      name: event.target.value,
                                    })
                                  }
                                  autoComplete="off"
                                />
                              </label>
                              <label className={labelClass}>
                                Usuário *
                                <input
                                  className={inputClass}
                                  value={editing.username ?? ""}
                                  onChange={event =>
                                    setEditing({
                                      ...editing,
                                      username: event.target.value,
                                    })
                                  }
                                  required
                                  autoComplete="off"
                                />
                              </label>
                            </div>
                            <label className={labelClass}>
                              E-mail corporativo
                              <input
                                className={inputClass}
                                type="email"
                                placeholder="nome@empresa.com.br"
                                value={editing.email ?? ""}
                                onChange={event =>
                                  setEditing({
                                    ...editing,
                                    email: event.target.value,
                                  })
                                }
                                autoComplete="off"
                              />
                            </label>
                            <GlpiUserLinkField
                              glpiUserId={editing.glpiUserId ?? null}
                              hasGlpiUserToken={Boolean(
                                editing.hasGlpiUserToken
                              )}
                              tokenValue={editGlpiToken}
                              onSelectUser={value =>
                                setEditing({ ...editing, glpiUserId: value })
                              }
                              onTokenChange={setEditGlpiToken}
                            />
                            <label className={labelClass}>
                              Nova senha
                              <div className="relative">
                                <input
                                  className={`${inputClass} pr-10`}
                                  placeholder="Deixe vazio para manter a atual"
                                  type={showEditPassword ? "text" : "password"}
                                  value={editPassword}
                                  onChange={event =>
                                    setEditPassword(event.target.value)
                                  }
                                  autoComplete="new-password"
                                />
                                <button
                                  type="button"
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                  onClick={() =>
                                    setShowEditPassword(value => !value)
                                  }
                                  aria-label={
                                    showEditPassword
                                      ? "Ocultar senha"
                                      : "Mostrar senha"
                                  }
                                >
                                  {showEditPassword ? (
                                    <EyeOff className="h-4 w-4" />
                                  ) : (
                                    <Eye className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            </label>
                          </div>

                          <div className={sectionBoxClass}>
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                                Contato e notificações
                              </p>
                              {canTestEditingWhatsApp && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 rounded-lg px-2.5 text-xs text-primary hover:bg-primary/10 hover:text-primary"
                                  disabled={
                                    testWhatsApp.isPending &&
                                    testingUserId === editing.id
                                  }
                                  onClick={() => handleTestWhatsApp(editing.id)}
                                >
                                  {testWhatsApp.isPending &&
                                  testingUserId === editing.id ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Send className="mr-1.5 h-3.5 w-3.5" />
                                  )}
                                  Testar WhatsApp
                                </Button>
                              )}
                            </div>
                            <div className="grid gap-3.5 sm:grid-cols-2">
                              <label className={labelClass}>
                                Telefone com DDD
                                <input
                                  className={`${inputClass} tabular-nums`}
                                  placeholder="(65) 99999-9999"
                                  value={editing.phone ?? ""}
                                  onChange={event => {
                                    const next = formatPhone(
                                      event.target.value
                                    );
                                    setEditing({
                                      ...editing,
                                      phone: next,
                                      whatsappAlerts: isValidPhone(next)
                                        ? editing.whatsappAlerts
                                        : 0,
                                    });
                                  }}
                                  inputMode="tel"
                                  autoComplete="off"
                                />
                              </label>
                              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-foreground">
                                    Alertas WhatsApp
                                  </p>
                                  <p className="text-[11px] leading-4 text-muted-foreground">
                                    {isValidPhone(editing.phone ?? "")
                                      ? "Envia avisos para este telefone."
                                      : "Informe um telefone válido."}
                                  </p>
                                </div>
                                <Switch
                                  checked={Boolean(editing.whatsappAlerts)}
                                  disabled={!isValidPhone(editing.phone ?? "")}
                                  onCheckedChange={checked =>
                                    setEditing({
                                      ...editing,
                                      whatsappAlerts: checked ? 1 : 0,
                                    })
                                  }
                                  aria-label="Receber alertas por WhatsApp"
                                />
                              </div>
                            </div>
                          </div>

                          <div className={sectionBoxClass}>
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                              Permissões e segurança
                            </p>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                                <div>
                                  <p className="text-sm font-medium text-foreground">
                                    Administrador
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {isEditingSelf
                                      ? "Não pode ser alterado por você."
                                      : "Acesso total ao sistema."}
                                  </p>
                                </div>
                                <Switch
                                  checked={editing.role === "admin"}
                                  disabled={isEditingSelf}
                                  onCheckedChange={checked =>
                                    setEditing({
                                      ...editing,
                                      role: checked ? "admin" : "user",
                                    })
                                  }
                                  aria-label="Definir como administrador"
                                />
                              </div>
                              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                                <div>
                                  <p className="text-sm font-medium text-foreground">
                                    Usuário ativo
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {isEditingSelf
                                      ? "Você não pode se desativar."
                                      : "Bloqueia login sem excluir."}
                                  </p>
                                </div>
                                <Switch
                                  checked={Boolean(editing.isActive)}
                                  disabled={isEditingSelf}
                                  onCheckedChange={checked =>
                                    setEditing({
                                      ...editing,
                                      isActive: checked ? 1 : 0,
                                    })
                                  }
                                  aria-label="Usuário ativo"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-3">
                              <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                  <ShieldCheck className="h-4 w-4" />
                                </div>
                                <div>
                                  <p className="text-sm font-medium text-foreground">
                                    Autenticação em dois fatores
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    Status atual:{" "}
                                    {twoFactorMeta(
                                      editing.twoFactorStatus
                                    ).label.toLowerCase()}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-xl"
                                disabled={setupTwoFactor.isPending}
                                onClick={() =>
                                  setupTwoFactor.mutate({ userId: editing.id })
                                }
                              >
                                {setupTwoFactor.isPending ? (
                                  <>
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                    Gerando…
                                  </>
                                ) : editing.twoFactorStatus === "enabled" ? (
                                  "Renovar 2FA"
                                ) : (
                                  "Configurar 2FA"
                                )}
                              </Button>
                            </div>
                          </div>

                          <DialogFooter className="gap-2 pt-2">
                            <Button
                              type="button"
                              variant="ghost"
                              className="rounded-xl"
                              onClick={closeEditDialog}
                            >
                              Cancelar
                            </Button>
                            <Button
                              type="submit"
                              className="rounded-xl"
                              disabled={update.isPending}
                            >
                              {update.isPending ? (
                                <>
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                  Salvando…
                                </>
                              ) : (
                                <>
                                  <Check className="mr-2 h-4 w-4" />
                                  Salvar alterações
                                </>
                              )}
                            </Button>
                          </DialogFooter>
                        </form>
                      )}

                      {editView === "2fa-setup" && twoFactorSetup && (
                        <div className="space-y-5 pt-2">
                          <div className="flex flex-col items-center gap-5 rounded-xl border border-border/70 bg-muted/25 p-5 sm:flex-row sm:items-start">
                            <div className="shrink-0 rounded-2xl border border-border bg-white p-3 shadow-sm">
                              <QRCodeSVG
                                value={twoFactorSetup.otpauthUrl}
                                size={160}
                              />
                            </div>
                            <div className="min-w-0 flex-1 space-y-3">
                              <p className="text-sm leading-6 text-foreground">
                                Escaneie o QR Code no aplicativo autenticador
                                (Google Authenticator, Authy, 1Password…) e
                                digite o código de 6 dígitos gerado.
                              </p>
                              <div className="space-y-1.5">
                                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                  Chave manual
                                </span>
                                <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
                                  <code className="min-w-0 flex-1 break-all font-mono text-xs text-foreground">
                                    {twoFactorSetup.secret}
                                  </code>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 shrink-0 rounded-lg"
                                    onClick={() =>
                                      void copyText(
                                        twoFactorSetup.secret,
                                        setCopiedSecret,
                                        "Chave secreta copiada"
                                      )
                                    }
                                    aria-label="Copiar chave secreta"
                                  >
                                    {copiedSecret ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label
                              htmlFor="user-2fa-confirm-code"
                              className="text-xs font-medium text-muted-foreground"
                            >
                              Código de verificação (6 dígitos)
                            </label>
                            <div className="flex flex-wrap items-center gap-3">
                              <Input
                                id="user-2fa-confirm-code"
                                value={twoFactorCode}
                                onChange={event =>
                                  setTwoFactorCode(
                                    event.target.value
                                      .replace(/\D/g, "")
                                      .slice(0, 6)
                                  )
                                }
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                autoFocus
                                placeholder="000000"
                                className="h-11 max-w-[200px] rounded-xl text-center font-mono text-lg tracking-[0.35em]"
                              />
                              <Button
                                type="button"
                                className="h-11 rounded-xl px-5"
                                disabled={
                                  twoFactorCode.length !== 6 ||
                                  confirmTwoFactor.isPending
                                }
                                onClick={() =>
                                  confirmTwoFactor.mutate({
                                    userId: editing.id,
                                    code: twoFactorCode,
                                  })
                                }
                              >
                                {confirmTwoFactor.isPending ? (
                                  <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Validando…
                                  </>
                                ) : (
                                  "Confirmar e ativar"
                                )}
                              </Button>
                            </div>
                            {confirmTwoFactor.error?.message && (
                              <p
                                className="text-xs text-destructive"
                                role="alert"
                              >
                                {confirmTwoFactor.error.message}
                              </p>
                            )}
                          </div>

                          <DialogFooter className="justify-between sm:justify-between">
                            <Button
                              type="button"
                              variant="ghost"
                              className="rounded-xl"
                              onClick={() => {
                                setTwoFactorSetup(null);
                                setTwoFactorCode("");
                              }}
                            >
                              <ArrowLeft className="mr-2 h-4 w-4" />
                              Voltar para edição
                            </Button>
                          </DialogFooter>
                        </div>
                      )}

                      {editView === "2fa-codes" && (
                        <div className="space-y-4 pt-2">
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm text-amber-800 dark:text-amber-200">
                            Entregue estes códigos ao usuário por um canal
                            seguro. Cada código funciona uma única vez e{" "}
                            <strong>não será exibido novamente</strong>.
                          </div>
                          <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-3.5">
                            {twoFactorRecoveryCodes.map(code => (
                              <code
                                key={code}
                                className="rounded-lg border border-border/70 bg-background px-3 py-2 text-center font-mono text-xs font-medium tracking-wider text-foreground"
                              >
                                {code}
                              </code>
                            ))}
                          </div>
                          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-xl"
                                onClick={() =>
                                  void copyText(
                                    twoFactorRecoveryCodes.join("\n"),
                                    setCopiedRecovery,
                                    "Códigos copiados"
                                  )
                                }
                              >
                                {copiedRecovery ? (
                                  <Check className="mr-2 h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="mr-2 h-3.5 w-3.5" />
                                )}
                                {copiedRecovery ? "Copiado" : "Copiar todos"}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-xl"
                                onClick={downloadRecoveryCodes}
                              >
                                <Download className="mr-2 h-3.5 w-3.5" />
                                Baixar .txt
                              </Button>
                            </div>
                            <Button
                              type="button"
                              className="rounded-xl"
                              onClick={() => setTwoFactorRecoveryCodes([])}
                            >
                              Concluir
                            </Button>
                          </DialogFooter>
                        </div>
                      )}
                    </>
                  )}
                </DialogContent>
              </Dialog>

              {/* Tabela / Lista principal */}
              <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-sm">
                <CardHeader className="gap-4 border-b border-border/70 px-5 pb-4 pt-5 xl:px-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CardTitle className="flex items-center gap-2 text-base font-semibold">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      Usuários cadastrados
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      {hasActiveFilters && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
                          onClick={clearFilters}
                        >
                          <X className="mr-1 h-3.5 w-3.5" />
                          Limpar filtros
                        </Button>
                      )}
                      <Badge
                        variant="secondary"
                        className="rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums"
                      >
                        {filteredUsers.length} de {allUsers.length}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                    <label className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <input
                        className={`${inputClass} pl-9 pr-9`}
                        placeholder="Buscar por nome, @usuário, e-mail ou telefone"
                        value={search}
                        onChange={event => setSearch(event.target.value)}
                      />
                      {search && (
                        <button
                          type="button"
                          onClick={() => setSearch("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                          aria-label="Limpar busca"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </label>

                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        className="flex shrink-0 rounded-xl border border-input bg-background p-1"
                        role="group"
                        aria-label="Filtrar usuários por status"
                      >
                        {(
                          [
                            ["all", "Todos", stats.total],
                            ["active", "Ativos", stats.active],
                            ["inactive", "Inativos", stats.inactive],
                          ] as const
                        ).map(([value, label, count]) => (
                          <button
                            key={value}
                            type="button"
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                              statusFilter === value
                                ? "bg-primary text-primary-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                            onClick={() => setStatusFilter(value)}
                          >
                            {label}
                            <span
                              className={`text-[10px] tabular-nums ${
                                statusFilter === value
                                  ? "text-primary-foreground/80"
                                  : "text-muted-foreground/75"
                              }`}
                            >
                              {count}
                            </span>
                          </button>
                        ))}
                      </div>

                      <select
                        className={selectClass}
                        value={roleFilter}
                        onChange={event =>
                          setRoleFilter(event.target.value as RoleFilter)
                        }
                        aria-label="Filtrar por perfil"
                      >
                        <option value="all">Todos os perfis</option>
                        <option value="admin">Administradores</option>
                        <option value="user">Assistentes</option>
                      </select>

                      <select
                        className={selectClass}
                        value={twoFactorFilter}
                        onChange={event =>
                          setTwoFactorFilter(
                            event.target.value as TwoFactorFilter
                          )
                        }
                        aria-label="Filtrar por status de 2FA"
                      >
                        <option value="all">Todo status 2FA</option>
                        <option value="enabled">2FA ativo</option>
                        <option value="pending">2FA pendente</option>
                        <option value="disabled">Sem 2FA</option>
                      </select>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-0">
                  {/* Cabeçalho da tabela desktop */}
                  <div className="hidden grid-cols-[minmax(230px,1.5fr)_140px_100px_136px_minmax(190px,1fr)_145px_124px] gap-4 border-b border-border/70 bg-muted/30 px-6 py-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground xl:grid">
                    <span>Usuário</span>
                    <span>Perfil</span>
                    <span>Status</span>
                    <span>Segurança 2FA</span>
                    <span>Contato / WhatsApp</span>
                    <span>Último acesso</span>
                    <span className="text-right">Ações</span>
                  </div>

                  {users.isLoading ? (
                    <UsersSkeletonRows />
                  ) : filteredUsers.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                        <UsersIcon className="h-5 w-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          {hasActiveFilters
                            ? "Nenhum usuário encontrado"
                            : "Nenhum usuário cadastrado"}
                        </p>
                        <p className="max-w-sm text-xs text-muted-foreground">
                          {hasActiveFilters
                            ? "Ajuste a busca ou limpe os filtros para visualizar todas as contas."
                            : "Cadastre o primeiro usuário para liberar o acesso ao console."}
                        </p>
                      </div>
                      {hasActiveFilters ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-1 rounded-xl"
                          onClick={clearFilters}
                        >
                          Limpar filtros
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          className="mt-1 rounded-xl"
                          onClick={() => setCreateOpen(true)}
                        >
                          <UserPlus className="mr-2 h-4 w-4" />
                          Novo usuário
                        </Button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Visualização em tabela (xl+) */}
                      <div className="hidden divide-y divide-border/70 xl:block">
                        {filteredUsers.map(user => {
                          const tfa = twoFactorMeta(user.twoFactorStatus);
                          const TfaIcon = tfa.icon;
                          const displayPhone = formatStoredPhone(user.phone);
                          const hasValidPhone = isValidStoredPhone(user.phone);
                          const whatsappOn =
                            user.whatsappAlerts === 1 && hasValidPhone;
                          const access = formatLastAccess(user.lastSignedIn);
                          const isSelf = user.id === me.data?.id;
                          const isTestingThis =
                            testWhatsApp.isPending && testingUserId === user.id;

                          return (
                            <div
                              key={user.id}
                              className={`grid grid-cols-[minmax(230px,1.5fr)_140px_100px_136px_minmax(190px,1fr)_145px_124px] items-center gap-4 px-6 py-4 transition-colors hover:bg-muted/35 ${
                                user.isActive === 1 ? "" : "opacity-75"
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <UserAvatar user={user} />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <p className="truncate text-sm font-semibold text-foreground">
                                      {user.name || "Usuário sem nome"}
                                    </p>
                                    {isSelf && (
                                      <Badge
                                        variant="outline"
                                        className="shrink-0 border-primary/30 bg-primary/10 px-1.5 py-0 text-[10px] font-semibold text-primary"
                                      >
                                        Você
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="truncate text-xs text-muted-foreground">
                                    @
                                    {user.username || user.email || user.openId}
                                  </p>
                                </div>
                              </div>

                              <div>
                                <Badge
                                  variant="outline"
                                  className={`gap-1 rounded-full font-medium ${
                                    user.role === "admin"
                                      ? "border-primary/30 bg-primary/10 text-primary"
                                      : "border-border bg-muted/60 text-muted-foreground"
                                  }`}
                                >
                                  {user.role === "admin" ? (
                                    <Shield className="h-3 w-3" />
                                  ) : (
                                    <UserRound className="h-3 w-3" />
                                  )}
                                  {user.role === "admin"
                                    ? "Administrador"
                                    : "Assistente"}
                                </Badge>
                              </div>

                              <div>
                                <Badge
                                  variant="outline"
                                  className={`gap-1.5 rounded-full font-medium ${
                                    user.isActive === 1
                                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                      : "border-border bg-muted text-muted-foreground"
                                  }`}
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      user.isActive === 1
                                        ? "bg-emerald-500"
                                        : "bg-muted-foreground/60"
                                    }`}
                                  />
                                  {user.isActive === 1 ? "Ativo" : "Inativo"}
                                </Badge>
                              </div>

                              <div>
                                <Badge
                                  variant="outline"
                                  className={`gap-1 rounded-full font-medium ${tfa.className}`}
                                >
                                  <TfaIcon className="h-3 w-3" />
                                  {tfa.label}
                                </Badge>
                              </div>

                              <div className="min-w-0 text-xs">
                                <p className="flex items-center gap-1.5 truncate text-foreground tabular-nums">
                                  <Smartphone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                  {displayPhone || (
                                    <span className="text-muted-foreground">
                                      Não informado
                                    </span>
                                  )}
                                </p>
                                <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      whatsappOn
                                        ? "bg-emerald-500"
                                        : "bg-muted-foreground/40"
                                    }`}
                                  />
                                  {whatsappOn
                                    ? "WhatsApp ativo"
                                    : "Alertas desativados"}
                                </p>
                              </div>

                              <div className="text-xs tabular-nums">
                                <p className="font-medium text-foreground">
                                  {access.primary}
                                </p>
                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                  {access.secondary}
                                </p>
                              </div>

                              <div className="flex items-center justify-end gap-1.5">
                                {user.whatsappAlerts === 1 && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 rounded-lg text-emerald-600 hover:bg-emerald-500/10 hover:text-emerald-700 dark:text-emerald-400"
                                        disabled={
                                          !hasValidPhone || isTestingThis
                                        }
                                        onClick={() =>
                                          handleTestWhatsApp(user.id)
                                        }
                                        aria-label={`Enviar teste de WhatsApp para ${user.name || user.username}`}
                                      >
                                        {isTestingThis ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Send className="h-3.5 w-3.5" />
                                        )}
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      {hasValidPhone
                                        ? "Enviar mensagem de teste"
                                        : "Configure um telefone válido"}
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-8 rounded-lg px-3"
                                  onClick={() => openEdit(user)}
                                >
                                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                                  Editar
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Visualização em cards responsivos (< xl) */}
                      <div className="grid gap-3 p-4 md:grid-cols-2 xl:hidden">
                        {filteredUsers.map(user => {
                          const tfa = twoFactorMeta(user.twoFactorStatus);
                          const TfaIcon = tfa.icon;
                          const displayPhone = formatStoredPhone(user.phone);
                          const hasValidPhone = isValidStoredPhone(user.phone);
                          const whatsappOn =
                            user.whatsappAlerts === 1 && hasValidPhone;
                          const access = formatLastAccess(user.lastSignedIn);
                          const isSelf = user.id === me.data?.id;
                          const isTestingThis =
                            testWhatsApp.isPending && testingUserId === user.id;

                          return (
                            <div
                              key={user.id}
                              className={`flex flex-col justify-between gap-4 rounded-xl border border-border bg-background/60 p-4 transition hover:border-primary/35 hover:shadow-sm ${
                                user.isActive === 1 ? "" : "opacity-80"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-3">
                                  <UserAvatar user={user} />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <p className="truncate text-sm font-semibold text-foreground">
                                        {user.name || "Usuário sem nome"}
                                      </p>
                                      {isSelf && (
                                        <Badge
                                          variant="outline"
                                          className="shrink-0 border-primary/30 bg-primary/10 px-1.5 py-0 text-[10px] font-semibold text-primary"
                                        >
                                          Você
                                        </Badge>
                                      )}
                                    </div>
                                    <p className="truncate text-xs text-muted-foreground">
                                      @
                                      {user.username ||
                                        user.email ||
                                        user.openId}
                                    </p>
                                  </div>
                                </div>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-8 shrink-0 rounded-lg px-2.5"
                                  onClick={() => openEdit(user)}
                                >
                                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                                  Editar
                                </Button>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                <Badge
                                  variant="outline"
                                  className={`gap-1 rounded-full text-[11px] font-medium ${
                                    user.role === "admin"
                                      ? "border-primary/30 bg-primary/10 text-primary"
                                      : "border-border bg-muted/60 text-muted-foreground"
                                  }`}
                                >
                                  {user.role === "admin" ? (
                                    <Shield className="h-3 w-3" />
                                  ) : (
                                    <UserRound className="h-3 w-3" />
                                  )}
                                  {user.role === "admin"
                                    ? "Administrador"
                                    : "Assistente"}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`gap-1.5 rounded-full text-[11px] font-medium ${
                                    user.isActive === 1
                                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                      : "border-border bg-muted text-muted-foreground"
                                  }`}
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      user.isActive === 1
                                        ? "bg-emerald-500"
                                        : "bg-muted-foreground/60"
                                    }`}
                                  />
                                  {user.isActive === 1 ? "Ativo" : "Inativo"}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`gap-1 rounded-full text-[11px] font-medium ${tfa.className}`}
                                >
                                  <TfaIcon className="h-3 w-3" />
                                  {tfa.label}
                                </Badge>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                                <div className="space-y-0.5 tabular-nums">
                                  <p className="flex items-center gap-1.5 text-foreground">
                                    <Smartphone className="h-3.5 w-3.5 text-muted-foreground" />
                                    {displayPhone || "Sem telefone"}
                                  </p>
                                  <p className="text-[11px]">
                                    Último acesso: {access.primary}
                                  </p>
                                </div>
                                {user.whatsappAlerts === 1 && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 rounded-lg border-emerald-500/30 text-xs text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                                    disabled={!hasValidPhone || isTestingThis}
                                    onClick={() => handleTestWhatsApp(user.id)}
                                  >
                                    {isTestingThis ? (
                                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Send className="mr-1.5 h-3.5 w-3.5" />
                                    )}
                                    {whatsappOn ? "Testar" : "WhatsApp off"}
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}
    </DashboardLayout>
  );
}
