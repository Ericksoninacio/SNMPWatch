import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { ShieldCheck, UserRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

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
  const create = trpc.users.create.useMutation({
    onSuccess: async () => {
      setUsername("");
      setPassword("");
      setName("");
      setIsAdmin(false);
      await utils.users.list.invalidate();
      toast.success("Usuário cadastrado");
    },
    onError: error => toast.error(error.message),
  });
  const setRole = trpc.users.setRole.useMutation({
    onSuccess: async () => {
      await utils.users.list.invalidate();
      toast.success("Permissão atualizada");
    },
    onError: error => toast.error(error.message),
  });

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
            Administre quem pode acessar o SNMPWatch e quais usuários podem
            alterar configurações operacionais.
          </p>
        </div>

        {!me.data ? (
          <Card className="rounded-2xl border-border">
            <CardContent className="p-6 text-sm text-muted-foreground">
              A autenticação Manus precisa estar ativa para administrar
              usuários.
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
                  className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end"
                  onSubmit={event => {
                    event.preventDefault();
                    create.mutate({
                      username,
                      password,
                      name: name || undefined,
                      role: isAdmin ? "admin" : "user",
                    });
                  }}
                >
                  <input
                    className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
                    placeholder="Nome"
                    value={name}
                    onChange={event => setName(event.target.value)}
                  />
                  <input
                    className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
                    placeholder="Usuário"
                    value={username}
                    onChange={event => setUsername(event.target.value)}
                    required
                  />
                  <input
                    className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
                    placeholder="Senha"
                    type="password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    required
                  />
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 whitespace-nowrap text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={isAdmin}
                        onChange={event => setIsAdmin(event.target.checked)}
                      />
                      Administrador
                    </label>
                    <Button type="submit" disabled={create.isPending} size="sm">
                      Cadastrar
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
            <Card className="rounded-2xl border-border shadow-sm">
              <CardHeader className="border-b border-border/70">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  Usuários cadastrados
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {users.isLoading ? (
                  <p className="p-6 text-sm text-muted-foreground">
                    Carregando usuários…
                  </p>
                ) : users.data?.length ? (
                  <div className="divide-y divide-border/70">
                    {users.data.map(user => (
                      <div
                        key={user.id}
                        className="grid gap-4 px-6 py-4 md:grid-cols-[1fr_1fr_140px] md:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                            <UserRound className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {user.name || "Usuário sem nome"}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              @{user.username || user.email || user.openId}
                            </p>
                          </div>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <Badge variant="outline" className="mr-2">
                            {user.loginMethod || "Manus"}
                          </Badge>
                          Último acesso:{" "}
                          {user.lastSignedIn.toLocaleString("pt-BR")}
                        </div>
                        <label className="flex items-center gap-2 text-sm text-foreground">
                          <input
                            type="checkbox"
                            aria-label={`Administrador: ${user.name || user.email || user.openId}`}
                            checked={user.role === "admin"}
                            disabled={
                              setRole.isPending || user.id === me.data?.id
                            }
                            onChange={event =>
                              setRole.mutate({
                                userId: user.id,
                                role: event.target.checked ? "admin" : "user",
                              })
                            }
                          />
                          Administrador
                        </label>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="p-6 text-sm text-muted-foreground">
                    Nenhum usuário autenticado foi registrado ainda.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
