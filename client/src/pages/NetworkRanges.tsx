import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import {
  Cable,
  CheckCircle2,
  Globe2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Wifi,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const examples = [
  "192.168.1.0/24",
  "172.15.30.0/24",
  "172.15.20.0/24",
  "172.15.10.0/24",
  "172.5.10.0/24",
];

export default function NetworkRanges() {
  const rangesQuery = trpc.networkRanges.list.useQuery();
  const utils = trpc.useUtils();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRange, setEditingRange] = useState<{
    id: number;
    cidr: string;
    name: string | null;
    description: string | null;
    scope: "local" | "remoto";
  } | null>(null);
  const deleteMutation = trpc.networkRanges.delete.useMutation({
    onSuccess: async () => {
      await utils.networkRanges.list.invalidate();
      toast.success("Rede excluída");
    },
    onError: error =>
      toast.error(error.message || "Não foi possível excluir a rede"),
  });

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Configuração de monitoramento"
        title="Redes monitoradas"
        description="Ao adicionar uma nova rede autorizada, o SNMPWatch inicia a descoberta SNMP e cadastra os equipamentos encontrados como “Outro dispositivo” em /outros."
        actions={
          <Button
            onClick={() => {
              setEditingRange(null);
              setDialogOpen(true);
            }}
            className="h-10 rounded-xl bg-primary px-4 text-white hover:bg-primary/90"
          >
            <Plus className="mr-2 h-4 w-4" />
            Adicionar rede
          </Button>
        }
      />

      <Card className="rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
        <CardHeader className="flex-row items-center justify-between border-b border-muted px-6 py-5">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Faixas autorizadas
            </p>
            <CardTitle className="mt-2 text-lg text-foreground">
              Redes cadastradas{" "}
              <span className="ml-2 font-mono text-sm font-normal text-muted-foreground">
                {rangesQuery.data?.length ?? 0}
              </span>
            </CardTitle>
          </div>
          <Button
            variant="outline"
            size="icon"
            onClick={() => rangesQuery.refetch()}
            className="h-9 w-9 rounded-lg border-border text-muted-foreground"
            aria-label="Atualizar redes"
          >
            <RefreshCw
              className={`h-4 w-4 ${rangesQuery.isFetching ? "animate-spin" : ""}`}
            />
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {rangesQuery.isLoading ? (
            <div className="px-6 py-14 text-center text-sm text-muted-foreground">
              Carregando redes…
            </div>
          ) : rangesQuery.data?.length ? (
            <div className="divide-y divide-border">
              {rangesQuery.data.map(range => (
                <div
                  key={range.id}
                  className="flex flex-col gap-3 px-6 py-5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-primary">
                      <Cable className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="font-mono text-sm font-semibold text-foreground">
                        {range.cidr}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {range.name || "Rede sem identificação"}
                        {range.description ? ` · ${range.description}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="outline"
                      className="w-fit rounded-full border-[#b8ddc1] bg-[#edf8ef] px-2.5 py-1 text-[11px] text-[#2d7a45]"
                    >
                      <CheckCircle2 className="mr-1 h-3 w-3" /> Ativa
                    </Badge>
                    <Badge
                      variant="outline"
                      className={
                        range.scope === "remoto"
                          ? "w-fit rounded-full border-violet-300 bg-violet-50 px-2.5 py-1 text-[11px] text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300"
                          : "w-fit rounded-full border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
                      }
                      title={
                        range.scope === "remoto"
                          ? "Faixa Remoto (VPN): IPs aqui contam no contador VPN"
                          : "Faixa Local: IPs aqui contam no contador Rede local"
                      }
                    >
                      {range.scope === "remoto" ? (
                        <Globe2 className="mr-1 h-3 w-3" />
                      ) : (
                        <Wifi className="mr-1 h-3 w-3" />
                      )}
                      {range.scope === "remoto" ? "Remoto / VPN" : "Local"}
                    </Badge>
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-lg"
                      onClick={() => {
                        setEditingRange(range);
                        setDialogOpen(true);
                      }}
                    >
                      <Pencil className="mr-1.5 h-3.5 w-3.5" /> Editar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Excluir a faixa ${range.cidr}? Esta ação não pode ser desfeita.`
                          )
                        )
                          deleteMutation.mutate({ id: range.id });
                      }}
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Excluir
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-primary">
                <Cable className="h-5 w-5" />
              </div>
              <p className="mt-4 text-sm font-semibold text-foreground">
                Nenhuma rede cadastrada
              </p>
              <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                Adicione as faixas CIDR autorizadas antes de ativar a descoberta
                automática.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
      <p className="mt-5 text-xs leading-5 text-muted-foreground">
        Somente as redes cadastradas aqui são varridas. A descoberta automática
        usa SNMPv2c, comunidade “public” e porta 161; para outra comunidade ou
        versão, use /descoberta.
      </p>
      <NetworkRangeDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        range={editingRange}
        onSaved={() => {
          void utils.networkRanges.list.invalidate();
          setEditingRange(null);
        }}
      />
    </DashboardLayout>
  );
}

function NetworkRangeDialog({
  open,
  onOpenChange,
  range,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  range: {
    id: number;
    cidr: string;
    name: string | null;
    description: string | null;
    scope: "local" | "remoto";
  } | null;
  onSaved: () => void;
}) {
  const [cidr, setCidr] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [scope, setScope] = useState<"local" | "remoto">("local");
  const automaticScan = trpc.discovery.scan.useMutation();
  const registerDiscovered = trpc.discovery.register.useMutation();
  const createMutation = trpc.networkRanges.create.useMutation({
    onSuccess: async createdRange => {
      toast.success("Rede cadastrada; iniciando descoberta SNMP automática");
      onSaved();
      onOpenChange(false);
      setCidr("");
      setName("");
      setDescription("");
      setScope("local");
      try {
        const scan = await automaticScan.mutateAsync({
          networkRangeId: createdRange.id,
          community: "public",
          snmpVersion: "v2c",
          port: 161,
          timeoutMs: 1200,
          retries: 0,
        });
        const devices = scan.results.map(item => {
          const snmpLocation = item.sysLocation?.trim();
          return {
            ipAddress: item.ipAddress,
            name: item.name || item.ipAddress,
            deviceType: "other" as const,
            manufacturer: item.manufacturer,
            model: item.model,
            port: 161,
            snmpVersion: "v2c" as const,
            snmpCommunity: "public",
            location: snmpLocation ? snmpLocation.slice(0, 200) : null,
          };
        });
        if (devices.length === 0) {
          toast(
            "Descoberta concluída; nenhum novo IP respondeu ao SNMP public."
          );
          return;
        }
        const registered = await registerDiscovered.mutateAsync({ devices });
        toast.success(
          `${registered.count} dispositivo(s) cadastrado(s) em /outros${registered.skipped ? ` · ${registered.skipped} duplicado(s) ignorado(s)` : ""}`
        );
      } catch (error) {
        toast.error(
          `A rede foi cadastrada, mas a descoberta automática falhou: ${error instanceof Error ? error.message : "erro desconhecido"}. Você ainda pode tentar em /descoberta.`
        );
      }
    },
    onError: error =>
      toast.error(error.message || "Não foi possível cadastrar a rede"),
  });
  const updateMutation = trpc.networkRanges.update.useMutation({
    onSuccess: () => {
      toast.success("Rede atualizada");
      onSaved();
      onOpenChange(false);
    },
    onError: error =>
      toast.error(error.message || "Não foi possível atualizar a rede"),
  });
  useEffect(() => {
    if (range) {
      setCidr(range.cidr);
      setName(range.name ?? "");
      setDescription(range.description ?? "");
      setScope(range.scope ?? "local");
    } else {
      setCidr("");
      setName("");
      setDescription("");
      setScope("local");
    }
  }, [range]);
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const values = {
      cidr,
      name: name || undefined,
      description: description || undefined,
      scope,
    };
    if (range) updateMutation.mutate({ id: range.id, ...values });
    else createMutation.mutate(values);
  };
  return (
    <div
      className={`fixed inset-0 z-50 ${open ? "flex" : "hidden"} items-center justify-center bg-foreground/30 p-5`}
    >
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
          Cadastro manual
        </p>
        <h2 className="mt-2 text-xl font-semibold text-foreground">
          {range ? "Editar rede monitorada" : "Adicionar rede monitorada"}
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Informe uma rede IPv4 em formato CIDR. Exemplos:{" "}
          {examples.slice(0, 2).join(" e ")}.
        </p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div className="space-y-2">
            <Label>Rede CIDR *</Label>
            <Input
              value={cidr}
              onChange={event => setCidr(event.target.value)}
              placeholder="192.168.1.0/24"
              required
            />
          </div>
          <div className="space-y-2">
            <Label>Tipo da faixa *</Label>
            <div
              className="grid grid-cols-2 gap-2"
              role="group"
              aria-label="Tipo da faixa de rede"
            >
              <button
                type="button"
                onClick={() => setScope("local")}
                aria-pressed={scope === "local"}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border text-sm font-medium transition ${
                  scope === "local"
                    ? "border-sky-400 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-300"
                    : "border-border text-muted-foreground hover:border-sky-300 hover:text-foreground"
                }`}
              >
                <Wifi className="h-3.5 w-3.5" /> Local
              </button>
              <button
                type="button"
                onClick={() => setScope("remoto")}
                aria-pressed={scope === "remoto"}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border text-sm font-medium transition ${
                  scope === "remoto"
                    ? "border-violet-400 bg-violet-50 text-violet-700 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-300"
                    : "border-border text-muted-foreground hover:border-violet-300 hover:text-foreground"
                }`}
              >
                <Globe2 className="h-3.5 w-3.5" /> Remoto (VPN)
              </button>
            </div>
            <p className="text-[11px] leading-4 text-muted-foreground">
              Computadores com IP nesta faixa entram no contador{" "}
              <strong className="text-foreground">
                {scope === "remoto" ? "VPN" : "Rede local"}
              </strong>{" "}
              (página Computadores e painel da TV). A mudança vale na próxima
              atualização, sem reiniciar o servidor.
            </p>
          </div>
          <div className="space-y-2">
            <Label>Nome da rede</Label>
            <Input
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder="Ex.: Matriz - Administrativo"
            />
          </div>
          <div className="space-y-2">
            <Label>Descrição</Label>
            <Input
              value={description}
              onChange={event => setDescription(event.target.value)}
              placeholder="Ex.: VLAN dos escritórios"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-xl"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={createMutation.isPending || updateMutation.isPending}
              className="rounded-xl bg-primary text-white hover:bg-primary/90"
            >
              {createMutation.isPending || updateMutation.isPending
                ? "Salvando…"
                : range
                  ? "Salvar alterações"
                  : "Salvar rede"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
