import DashboardLayout from "@/components/DashboardLayout";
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
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { trpc } from "@/lib/trpc";
import {
  Check,
  Eye,
  EyeOff,
  Pencil,
  Search,
  ShieldCheck,
  Smartphone,
  UserPlus,
  UserRound,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";

function formatPhone(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10)
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function isValidPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return /^(?:[1-9][0-9])(?:9[0-9]{8}|[2-9][0-9]{7})$/.test(digits);
}

function initials(name: string | null, username: string | null) {
  const source = name?.trim() || username?.trim() || "U";
  return source
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || "")
    .join("");
}

function twoFactorBadge(status: "enabled" | "pending" | "disabled") {
  if (status === "enabled")
    return { label: "2FA ativo", className: "border-emerald-500/40 text-emerald-500" };
  if (status === "pending")
    return { label: "2FA pendente", className: "border-amber-500/40 text-amber-500" };
  return { label: "Sem 2FA", className: "text-muted-foreground" };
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
  lastSignedIn: Date;
};

type StatusFilter = "all" | "active" | "inactive";

const inputClass =
  "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20 autofill:bg-background autofill:text-foreground";
const labelClass = "space-y-1.5 text-xs font-medium text-muted-foreground";

export default function Users() {
  const me = trpc.auth.me.useQuery();
  const users = trpc.users.list.useQuery(undefined, {
    enabled: me.data?.role === "admin",
  });
  const utils = trpc.useUtils();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [phone, setPhone] = useState("");
  const [whatsappAlerts, setWhatsappAlerts] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<UserRecord | null>(null);
  const [editPassword, setEditPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ account: string; secret: string; otpauthUrl: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [twoFactorRecoveryCodes, setTwoFactorRecoveryCodes] = useState<string[]>([]);

  const refreshUsers = async () => {
    await utils.users.list.invalidate();
    await utils.auth.me.invalidate();
  };

  const create = trpc.users.create.useMutation({
    onSuccess: async () => {
      setUsername("");
      setPassword("");
      setName("");
      setIsAdmin(false);
      setPhone("");
      setWhatsappAlerts(false);
      setCreateOpen(false);
      await refreshUsers();
      toast.success("Usuário cadastrado");
    },
    onError: error => toast.error(error.message),
  });

  const update = trpc.users.update.useMutation({
    onSuccess: async () => {
      setEditing(null);
      setEditPassword("");
      await refreshUsers();
      toast.success("Usuário atualizado");
    },
    onError: error => toast.error(error.message),
  });

  const testWhatsApp = trpc.users.testWhatsApp.useMutation({
    onSuccess: () => toast.success("Mensagem de teste enviada pelo WhatsApp"),
    onError: error => toast.error(error.message),
  });
  const setupTwoFactor = trpc.users.twoFactorSetup.useMutation({
    onSuccess: result => { setTwoFactorSetup(result); setTwoFactorCode(""); setTwoFactorRecoveryCodes([]); toast.success("Escaneie o QR Code e informe um código do aplicativo para confirmar o 2FA."); },
    onError: error => toast.error(error.message),
  });
  const confirmTwoFactor = trpc.users.twoFactorConfirm.useMutation({
    onSuccess: async result => {
      setTwoFactorSetup(null);
      setTwoFactorCode("");
      setTwoFactorRecoveryCodes(result.codes);
      await refreshUsers();
      toast.success("Código validado e 2FA ativado para o usuário.");
    },
    onError: error => toast.error(error.message),
  });

  const resetCreateForm = () => {
    setUsername("");
    setPassword("");
    setName("");
    setIsAdmin(false);
    setPhone("");
    setWhatsappAlerts(false);
  };

  const openEdit = (user: UserRecord) => {
    setEditing({
      ...user,
      phone: user.phone ? formatPhone(user.phone.slice(2)) : null,
    });
    setEditPassword("");
    setTwoFactorSetup(null);
    setTwoFactorCode("");
    setTwoFactorRecoveryCodes([]);
  };

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return [...((users.data ?? []) as UserRecord[])]
      .filter(user => {
        const matchesQuery = !query || `${user.name ?? ""} @${user.username ?? ""}`.toLocaleLowerCase().includes(query);
        const matchesStatus = statusFilter === "all" || (statusFilter === "active" ? user.isActive === 1 : user.isActive !== 1);
        return matchesQuery && matchesStatus;
      })
      .sort((left, right) => left.id - right.id);
  }, [search, statusFilter, users.data]);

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
      role: isAdmin ? "admin" : "user",
      phone: phone || undefined,
      whatsappAlerts,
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
      role: editing.role,
      isActive: Boolean(editing.isActive),
      phone: editing.phone || undefined,
      whatsappAlerts: Boolean(editing.whatsappAlerts),
      password: editPassword || undefined,
    });
  };

  return (
    <DashboardLayout>
      <div className="space-y-6 pt-4 sm:pt-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-primary">Controle de acesso</p>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">Usuários e permissões</h1>
            <p className="max-w-3xl text-sm leading-6 text-muted-foreground">Administre o acesso ao SNMPWatch, os canais de alerta e o estado operacional das contas sem perder o histórico.</p>
          </div>
          {me.data?.role === "admin" && (
            <Button className="shrink-0" onClick={() => setCreateOpen(true)}>
              <UserPlus className="mr-2 h-4 w-4" />
              Novo usuário
            </Button>
          )}
        </div>

        {!me.data ? (
          <Card className="rounded-2xl border-border"><CardContent className="p-6 text-sm text-muted-foreground">Faça login para administrar usuários.</CardContent></Card>
        ) : me.data.role !== "admin" ? (
          <Card className="rounded-2xl border-border"><CardContent className="p-6 text-sm text-muted-foreground">Seu usuário não possui permissão de administrador para acessar esta tela.</CardContent></Card>
        ) : (
          <div className="space-y-5">
            <Dialog open={createOpen} onOpenChange={open => { setCreateOpen(open); if (!open) resetCreateForm(); }}>
              <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-border bg-card sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle className="text-xl text-foreground">Cadastrar usuário</DialogTitle>
                  <DialogDescription>Crie um novo acesso ao SNMPWatch com as permissões e canais de alerta adequados.</DialogDescription>
                </DialogHeader>
                <form className="space-y-6" onSubmit={submitCreate} autoComplete="off">
                  <div className="grid gap-4 md:grid-cols-2">
                    <label className={labelClass}>Nome<input className={inputClass} placeholder="Nome completo" value={name} onChange={event => setName(event.target.value)} autoComplete="off" /></label>
                    <label className={labelClass}>Usuário *<input className={inputClass} placeholder="ex.: operador.ti" value={username} onChange={event => setUsername(event.target.value)} required autoComplete="off" /></label>
                  </div>
                  <label className={labelClass}>Senha *<div className="relative"><input className={`${inputClass} pr-10`} placeholder="Senha de acesso" type={showPassword ? "text" : "password"} value={password} onChange={event => setPassword(event.target.value)} required autoComplete="new-password" /><button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}>{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div><span className="text-[11px] text-muted-foreground">Recomendado: 8 ou mais caracteres, com letras e números.</span></label>

                  <Separator />

                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-foreground">Contato e notificações</p>
                    <div className="grid gap-4 md:grid-cols-2">
                      <label className={labelClass}>Telefone com DDD<input className={inputClass} placeholder="(65) 99999-9999" value={phone} onChange={event => { const next = formatPhone(event.target.value); setPhone(next); if (!isValidPhone(next)) setWhatsappAlerts(false); }} inputMode="tel" autoComplete="off" /><span className="text-[11px] text-muted-foreground">Aceita telefone móvel ou fixo brasileiro.</span></label>
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/50 px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">Alertas por WhatsApp</p>
                          <p className="text-xs text-muted-foreground">{isValidPhone(phone) ? "Envia avisos de alerta para o telefone informado." : "Informe um telefone válido para habilitar."}</p>
                        </div>
                        <Switch checked={whatsappAlerts} disabled={!isValidPhone(phone)} onCheckedChange={setWhatsappAlerts} aria-label="Receber alertas por WhatsApp" />
                      </div>
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-foreground">Permissões</p>
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/50 px-4 py-3">
                      <div>
                        <p className="text-sm font-medium text-foreground">Administrador</p>
                        <p className="text-xs text-muted-foreground">Acesso completo a usuários e auditoria.</p>
                      </div>
                      <Switch checked={isAdmin} onCheckedChange={setIsAdmin} aria-label="Definir como administrador" />
                    </div>
                  </div>

                  <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>Cancelar</Button>
                    <Button type="button" variant="outline" onClick={resetCreateForm} disabled={create.isPending}>Limpar</Button>
                    <Button type="submit" disabled={create.isPending}>{create.isPending ? "Cadastrando…" : "Cadastrar"}</Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>

            {editing && (
              <Card className="rounded-2xl border-primary/30 bg-card shadow-sm">
                <CardHeader className="flex-row items-center justify-between border-b border-border/70 pb-4"><CardTitle className="text-base">Editar usuário</CardTitle><Button variant="ghost" size="icon" onClick={() => setEditing(null)} aria-label="Cancelar edição"><X className="h-4 w-4" /></Button></CardHeader>
                <CardContent className="pt-5"><form className="space-y-6" onSubmit={submitUpdate} autoComplete="off">
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    <label className={labelClass}>Nome<input className={inputClass} value={editing.name ?? ""} onChange={event => setEditing({ ...editing, name: event.target.value })} autoComplete="off" /></label>
                    <label className={labelClass}>Usuário *<input className={inputClass} value={editing.username ?? ""} onChange={event => setEditing({ ...editing, username: event.target.value })} required autoComplete="off" /></label>
                    <label className={labelClass}>Nova senha<div className="relative"><input className={`${inputClass} pr-10`} placeholder="Deixe vazio para manter" type={showEditPassword ? "text" : "password"} value={editPassword} onChange={event => setEditPassword(event.target.value)} autoComplete="new-password" /><button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" onClick={() => setShowEditPassword(value => !value)} aria-label={showEditPassword ? "Ocultar senha" : "Mostrar senha"}>{showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div><span className="text-[11px] text-muted-foreground">Deixe em branco para manter a senha atual.</span></label>
                  </div>

                  <Separator />

                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-foreground">Contato e notificações</p>
                    <div className="grid gap-4 md:grid-cols-2">
                      <label className={labelClass}>Telefone com DDD<input className={inputClass} value={editing.phone ?? ""} onChange={event => { const next = formatPhone(event.target.value); setEditing({ ...editing, phone: next, whatsappAlerts: isValidPhone(next) ? editing.whatsappAlerts : 0 }); }} inputMode="tel" autoComplete="off" /></label>
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/50 px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">Alertas por WhatsApp</p>
                          <p className="text-xs text-muted-foreground">{isValidPhone(editing.phone ?? "") ? "Envia avisos de alerta para o telefone informado." : "Informe um telefone válido para habilitar."}</p>
                        </div>
                        <Switch checked={Boolean(editing.whatsappAlerts)} disabled={!isValidPhone(editing.phone ?? "")} onCheckedChange={checked => setEditing({ ...editing, whatsappAlerts: checked ? 1 : 0 })} aria-label="Receber alertas por WhatsApp" />
                      </div>
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-foreground">Permissões e segurança</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/50 px-4 py-3">
                        <div>
                          <p className="text-sm font-medium text-foreground">Administrador</p>
                          <p className="text-xs text-muted-foreground">Acesso completo a usuários e auditoria.</p>
                        </div>
                        <Switch checked={editing.role === "admin"} disabled={editing.id === me.data.id} onCheckedChange={checked => setEditing({ ...editing, role: checked ? "admin" : "user" })} aria-label="Definir como administrador" />
                      </div>
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/50 px-4 py-3">
                        <div>
                          <p className="text-sm font-medium text-foreground">Usuário ativo</p>
                          <p className="text-xs text-muted-foreground">Desative para bloquear o acesso sem excluir a conta.</p>
                        </div>
                        <Switch checked={Boolean(editing.isActive)} disabled={editing.id === me.data.id} onCheckedChange={checked => setEditing({ ...editing, isActive: checked ? 1 : 0 })} aria-label="Usuário ativo" />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/50 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-primary" />
                        <div>
                          <p className="text-sm font-medium text-foreground">Autenticação em dois fatores</p>
                          <p className="text-xs text-muted-foreground">Status atual: {twoFactorBadge(editing.twoFactorStatus).label.toLowerCase()}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className={twoFactorBadge(editing.twoFactorStatus).className}>{twoFactorBadge(editing.twoFactorStatus).label}</Badge>
                        <Button type="button" variant="outline" size="sm" disabled={setupTwoFactor.isPending} onClick={() => setupTwoFactor.mutate({ userId: editing.id })}>{setupTwoFactor.isPending ? "Gerando…" : "Configurar / renovar"}</Button>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-3">
                    <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
                    <Button type="submit" disabled={update.isPending}><Check className="mr-2 h-4 w-4" />{update.isPending ? "Salvando…" : "Salvar alterações"}</Button>
                  </div>
                </form></CardContent>
              </Card>
            )}

            {twoFactorSetup && editing && (
              <Card className="rounded-2xl border-primary/30 bg-primary/[0.03] shadow-sm"><CardHeader><CardTitle className="text-base">Novo cadastro 2FA para @{editing.username}</CardTitle></CardHeader><CardContent className="flex flex-wrap items-center gap-6"><QRCodeSVG value={twoFactorSetup.otpauthUrl} size={168} includeMargin /><div className="min-w-0 flex-1 space-y-3 text-sm"><p>Escaneie o QR Code no aplicativo autenticador. Para ativar o 2FA, informe abaixo o código de 6 dígitos gerado pelo aplicativo.</p><p className="font-mono text-xs break-all">Chave manual: {twoFactorSetup.secret}</p><div className="flex flex-wrap items-center gap-2"><Input value={twoFactorCode} onChange={event => setTwoFactorCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="Código de 6 dígitos" className="max-w-[220px]" aria-label="Código do aplicativo autenticador" /><Button type="button" disabled={twoFactorCode.length !== 6 || confirmTwoFactor.isPending} onClick={() => confirmTwoFactor.mutate({ userId: editing.id, code: twoFactorCode })}>{confirmTwoFactor.isPending ? "Validando…" : "Confirmar e ativar"}</Button><Button type="button" variant="ghost" size="sm" onClick={() => { setTwoFactorSetup(null); setTwoFactorCode(""); }}>Cancelar</Button></div><p className="min-h-5 text-xs text-destructive" role="alert">{confirmTwoFactor.error?.message || ""}</p></div></CardContent></Card>
            )}
            {twoFactorRecoveryCodes.length > 0 && (
              <Card className="rounded-2xl border-amber-500/30 bg-amber-500/[0.03] shadow-sm"><CardHeader><CardTitle className="text-base">Códigos de recuperação para @{editing?.username}</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm text-muted-foreground">Entregue estes códigos ao usuário por um canal seguro. Cada código pode ser usado uma única vez e não será exibido novamente.</p><pre className="overflow-x-auto rounded-lg bg-background p-3 font-mono text-xs">{twoFactorRecoveryCodes.join("\n")}</pre><Button type="button" variant="outline" onClick={() => setTwoFactorRecoveryCodes([])}>Fechar códigos</Button></CardContent></Card>
            )}

            <Card className="rounded-2xl border-border bg-card shadow-sm">
              <CardHeader className="gap-4 border-b border-border/70 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3"><CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4 text-primary" />Usuários cadastrados</CardTitle><span className="text-xs text-muted-foreground">{filteredUsers.length} de {(users.data ?? []).length}</span></div>
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <label className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input className={`${inputClass} pl-9`} placeholder="Buscar por nome ou @usuário" value={search} onChange={event => setSearch(event.target.value)} /></label>
                  <div className="flex shrink-0 rounded-lg border border-border bg-background p-1" role="group" aria-label="Filtrar usuários por status">{([['all', 'Todos'], ['active', 'Ativos'], ['inactive', 'Inativos']] as const).map(([value, label]) => <button key={value} type="button" className={`rounded-md px-3 py-1.5 text-xs transition ${statusFilter === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`} onClick={() => setStatusFilter(value)}>{label}</button>)}</div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="hidden grid-cols-[minmax(190px,1.2fr)_130px_100px_112px_minmax(170px,1fr)_150px_100px] gap-4 border-b border-border/70 px-6 py-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground xl:grid"><span>Usuário</span><span>Perfil</span><span>Status</span><span>2FA</span><span>WhatsApp / Telefone</span><span>Último acesso</span><span>Ações</span></div>
                {users.isLoading ? <p className="p-6 text-sm text-muted-foreground">Carregando usuários…</p> : filteredUsers.length ? <div className="divide-y divide-border/70">{filteredUsers.map(user => { const canTest = user.whatsappAlerts === 1 && Boolean(user.phone) && isValidPhone(user.phone!.slice(2)); return <div key={user.id} className="grid gap-4 px-6 py-4 xl:grid-cols-[minmax(190px,1.2fr)_130px_100px_112px_minmax(170px,1fr)_150px_100px] xl:items-center">
                  <div className="flex min-w-0 items-center gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-xs font-bold text-primary">{initials(user.name, user.username)}</div><div className="min-w-0"><p className="truncate text-sm font-semibold text-foreground">{user.name || "Usuário sem nome"}</p><p className="truncate text-xs text-muted-foreground">@{user.username || user.email || user.openId}</p></div></div>
                  <div><Badge variant="outline" className={user.role === "admin" ? "border-primary/50 text-primary" : ""}>{user.role === "admin" ? "Administrador" : "Operador"}</Badge></div>
                  <div><Badge variant={user.isActive ? "outline" : "secondary"} className={user.isActive ? "border-emerald-500/40 text-emerald-500" : ""}>{user.isActive ? "Ativo" : "Inativo"}</Badge></div>
                  <div><Badge variant={user.twoFactorStatus === "enabled" ? "outline" : "secondary"} className={twoFactorBadge(user.twoFactorStatus).className}>{twoFactorBadge(user.twoFactorStatus).label}</Badge></div>
                  <div className="text-xs text-muted-foreground"><p className="flex items-center gap-1.5 text-foreground"><Smartphone className="h-3.5 w-3.5 text-primary" />{user.phone ? formatPhone(user.phone.slice(2)) : "Não informado"}</p><p className="mt-1">WhatsApp: <span className={user.whatsappAlerts && user.phone ? "text-emerald-500" : "text-muted-foreground"}>{user.whatsappAlerts && user.phone ? "Ativo" : "Desativado"}</span></p></div>
                  <div className="text-xs text-muted-foreground">{user.lastSignedIn.toLocaleString("pt-BR")}</div>
                  <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => openEdit(user)}><Pencil className="mr-2 h-3.5 w-3.5" />Editar</Button>{user.whatsappAlerts === 1 && <Button variant="ghost" size="sm" disabled={!canTest || testWhatsApp.isPending} onClick={() => testWhatsApp.mutate({ userId: user.id })} title={canTest ? "Enviar mensagem de teste" : "Configure um telefone válido"}><Smartphone className="mr-1.5 h-3.5 w-3.5" />Teste</Button>}</div>
                </div>; })}</div> : <p className="p-6 text-sm text-muted-foreground">Nenhum usuário corresponde aos filtros atuais.</p>}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
