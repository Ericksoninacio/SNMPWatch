import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { Check, Pencil, ShieldCheck, UserRound, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

function formatPhone(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function isValidPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return /^(?:[1-9][0-9])(?:9[0-9]{8}|[2-5][0-9]{7})$/.test(digits);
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
  phone: string | null;
  whatsappAlerts: number;
  lastSignedIn: Date;
};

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
  const [editing, setEditing] = useState<UserRecord | null>(null);
  const [editPassword, setEditPassword] = useState("");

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

  const openEdit = (user: UserRecord) => {
    setEditing({ ...user, phone: user.phone ? formatPhone(user.phone.slice(2)) : null });
    setEditPassword("");
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
            Controle de acesso
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
            Usuários e permissões
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Administre o acesso ao SNMPWatch, altere dados de login e mantenha
            contas inativas sem apagar o histórico operacional.
          </p>
        </div>

        {!me.data ? (
          <Card className="rounded-2xl border-border">
            <CardContent className="p-6 text-sm text-muted-foreground">
              Faça login para administrar usuários.
            </CardContent>
          </Card>
        ) : me.data.role !== "admin" ? (
          <Card className="rounded-2xl border-border">
            <CardContent className="p-6 text-sm text-muted-foreground">
              Seu usuário não possui permissão de administrador para acessar
              esta tela.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            <Card className="rounded-2xl border-border shadow-sm">
              <CardHeader className="border-b border-border/70">
                <CardTitle className="text-base">Cadastrar usuário</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_1fr_auto] md:items-end"
                  onSubmit={event => {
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
                  }}
                >
                  <input className="h-9 rounded-lg border border-border bg-background px-3 text-sm" placeholder="Nome" value={name} onChange={event => setName(event.target.value)} />
                  <input className="h-9 rounded-lg border border-border bg-background px-3 text-sm" placeholder="Usuário" value={username} onChange={event => setUsername(event.target.value)} required />
                  <input className="h-9 rounded-lg border border-border bg-background px-3 text-sm" placeholder="Senha" type="password" value={password} onChange={event => setPassword(event.target.value)} required />
                  <div className="space-y-1">
                    <input className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm" placeholder="Telefone (DDD + número)" value={phone} onChange={event => { setPhone(formatPhone(event.target.value)); if (!isValidPhone(event.target.value)) setWhatsappAlerts(false); }} inputMode="tel" />
                    <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={whatsappAlerts} disabled={!isValidPhone(phone)} onChange={event => setWhatsappAlerts(event.target.checked)} /> Receber alertas por WhatsApp</label>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 whitespace-nowrap text-sm text-foreground">
                      <input type="checkbox" checked={isAdmin} onChange={event => setIsAdmin(event.target.checked)} />
                      Administrador
                    </label>
                    <Button type="submit" disabled={create.isPending} size="sm">Cadastrar</Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {editing && (
              <Card className="rounded-2xl border-primary/30 shadow-sm">
                <CardHeader className="flex-row items-center justify-between border-b border-border/70">
                  <CardTitle className="text-base">Editar usuário</CardTitle>
                  <Button variant="ghost" size="icon" onClick={() => setEditing(null)} aria-label="Cancelar edição"><X className="h-4 w-4" /></Button>
                </CardHeader>
                <CardContent>
                  <form className="grid gap-3 md:grid-cols-2" onSubmit={event => {
                    event.preventDefault();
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
                  }}>
                    <label className="space-y-1 text-sm text-foreground">Nome<input className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm" value={editing.name ?? ""} onChange={event => setEditing({ ...editing, name: event.target.value })} /></label>
                    <label className="space-y-1 text-sm text-foreground">Usuário<input className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm" value={editing.username ?? ""} onChange={event => setEditing({ ...editing, username: event.target.value })} required /></label>
                    <label className="space-y-1 text-sm text-foreground">Telefone (DDD + número)<input className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm" value={editing.phone ?? ""} onChange={event => { const next = formatPhone(event.target.value); setEditing({ ...editing, phone: next, whatsappAlerts: isValidPhone(next) ? editing.whatsappAlerts : 0 }); }} inputMode="tel" /><span className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={Boolean(editing.whatsappAlerts)} disabled={!isValidPhone(editing.phone ?? "")} onChange={event => setEditing({ ...editing, whatsappAlerts: event.target.checked ? 1 : 0 })} /> Receber alertas por WhatsApp</span></label>
                    <label className="space-y-1 text-sm text-foreground">Nova senha <span className="text-xs text-muted-foreground">(deixe vazio para manter)</span><input className="h-9 w-full rounded-lg border border-border bg-background px-3 text-sm" type="password" value={editPassword} onChange={event => setEditPassword(event.target.value)} /></label>
                    <div className="flex flex-wrap items-end gap-4 pb-1">
                      <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={editing.role === "admin"} onChange={event => setEditing({ ...editing, role: event.target.checked ? "admin" : "user" })} disabled={editing.id === me.data.id} /> Administrador</label>
                      <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={Boolean(editing.isActive)} onChange={event => setEditing({ ...editing, isActive: event.target.checked ? 1 : 0 })} disabled={editing.id === me.data.id} /> Usuário ativo</label>
                      <Button type="submit" disabled={update.isPending}><Check className="mr-2 h-4 w-4" />Salvar alterações</Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}

            <Card className="rounded-2xl border-border shadow-sm">
              <CardHeader className="border-b border-border/70">
                <CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4 text-primary" />Usuários cadastrados</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {users.isLoading ? <p className="p-6 text-sm text-muted-foreground">Carregando usuários…</p> : users.data?.length ? (
                  <div className="divide-y divide-border/70">
                    {(users.data as UserRecord[]).map(user => (
                      <div key={user.id} className="grid gap-4 px-6 py-4 md:grid-cols-[1fr_1fr_auto] md:items-center">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><UserRound className="h-4 w-4" /></div>
                          <div className="min-w-0"><div className="flex items-center gap-2"><p className="truncate text-sm font-semibold text-foreground">{user.name || "Usuário sem nome"}</p><Badge variant={user.isActive ? "outline" : "secondary"}>{user.isActive ? "Ativo" : "Inativo"}</Badge></div><p className="truncate text-xs text-muted-foreground">@{user.username || user.email || user.openId}</p></div>
                        </div>
                        <div className="text-xs text-muted-foreground"><Badge variant="outline" className="mr-2">{user.role === "admin" ? "Administrador" : "Usuário"}</Badge><span className="mr-2">Tel.: {user.phone ? formatPhone(user.phone.slice(2)) : "não informado"}</span><span className="mr-2">WhatsApp: {user.whatsappAlerts && user.phone ? "Ativo" : "Desativado"}</span>Último acesso: {user.lastSignedIn.toLocaleString("pt-BR")}</div>
                        <Button variant="outline" size="sm" onClick={() => openEdit(user)}><Pencil className="mr-2 h-3.5 w-3.5" />Editar</Button>
                      </div>
                    ))}
                  </div>
                ) : <p className="p-6 text-sm text-muted-foreground">Nenhum usuário local foi registrado ainda.</p>}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
