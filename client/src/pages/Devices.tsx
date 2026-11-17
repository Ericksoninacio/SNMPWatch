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
import { Label } from "@/components/ui/label";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Plus, RadioTower, RefreshCw, Search, ServerCog } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const typeOptions = [
  ["printer", "Impressora"],
  ["network", "Switch"],
  ["router", "Roteador"],
  ["access_point", "Access point"],
  ["ups", "Nobreak"],
  ["server", "Servidor"],
  ["other", "Outro dispositivo"],
] as const;

const typeLabels = Object.fromEntries(typeOptions);

export default function Devices() {
  const { user } = useAuth();
  const authDisabled = window.__MANUS_CONFIG__?.authMode === "none";
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const devicesQuery = trpc.devices.list.useQuery(undefined, {
    enabled: authDisabled || Boolean(user),
    refetchInterval: 30_000,
  });
  const utils = trpc.useUtils();
  const devices = devicesQuery.data ?? [];
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return devices;
    return devices.filter(device =>
      `${device.name} ${device.ipAddress} ${device.manufacturer || ""} ${device.model || ""}`
        .toLowerCase()
        .includes(term)
    );
  }, [devices, search]);

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1440px] px-5 py-7 lg:px-9 lg:py-9">
        <header className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-[#0e5a63]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0e5a63]" />
              Inventário operacional
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-[#203033] lg:text-[38px]">
              Dispositivos
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#6d7975]">
              Cadastre equipamentos autorizados e prepare a infraestrutura para
              a coleta SNMP.
            </p>
          </div>
          <Button
            onClick={() => setDialogOpen(true)}
            className="h-11 rounded-xl bg-[#0e5a63] px-5 text-white shadow-sm hover:bg-[#0a4750]"
          >
            <Plus className="mr-2 h-4 w-4" />
            Novo dispositivo
          </Button>
        </header>
        <Card className="rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
          <CardHeader className="flex-row items-center justify-between gap-4 border-b border-[#edf0eb] px-6 py-5">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#87918d]">
                Inventário persistido
              </p>
              <CardTitle className="mt-2 text-lg text-[#203033]">
                Equipamentos cadastrados{" "}
                <span className="ml-2 font-mono text-sm font-normal text-[#87918d]">
                  {devices.length}
                </span>
              </CardTitle>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative hidden sm:block">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9aa39f]" />
                <Input
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                  placeholder="Buscar por nome ou IP"
                  className="h-9 w-56 rounded-lg border-[#dce0d9] pl-9 text-sm"
                />
              </div>
              <Button
                variant="outline"
                size="icon"
                onClick={() => devicesQuery.refetch()}
                className="h-9 w-9 rounded-lg border-[#dce0d9] text-[#6d7975]"
                aria-label="Atualizar lista"
              >
                <RefreshCw
                  className={`h-4 w-4 ${devicesQuery.isFetching ? "animate-spin" : ""}`}
                />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {devicesQuery.isLoading ? (
              <div className="px-6 py-14 text-center text-sm text-[#87918d]">
                Carregando dispositivos…
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e7f1ef] text-[#0e5a63]">
                  <ServerCog className="h-5 w-5" />
                </div>
                <p className="mt-4 text-sm font-semibold text-[#203033]">
                  {devices.length === 0
                    ? "O inventário está vazio"
                    : "Nenhum dispositivo encontrado"}
                </p>
                <p className="mt-2 max-w-sm text-sm leading-6 text-[#87918d]">
                  {devices.length === 0
                    ? "Adicione o primeiro equipamento autorizado. O status ficará como Sem coleta até o coletor SNMP ser ativado."
                    : "Ajuste a busca para localizar outro equipamento."}
                </p>
                {devices.length === 0 && (
                  <Button
                    onClick={() => setDialogOpen(true)}
                    variant="outline"
                    className="mt-5 rounded-xl border-[#bcd2cf] text-[#0e5a63] hover:bg-[#eaf2f0]"
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    Cadastrar dispositivo
                  </Button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#edf0eb]">
                {filtered.map(device => (
                  <div
                    key={device.id}
                    className="grid gap-4 px-6 py-5 md:grid-cols-[1.5fr_1fr_0.8fr_0.8fr] md:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0f3f0] text-[#0e5a63]">
                        <RadioTower className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#203033]">
                          {device.name}
                        </p>
                        <p className="mt-1 truncate text-xs text-[#87918d]">
                          {device.manufacturer || "Fabricante não informado"}
                          {device.model ? ` · ${device.model}` : ""}
                        </p>
                      </div>
                    </div>
                    <div>
                      <p className="font-mono text-xs text-[#203033]">
                        {device.ipAddress}:{device.port}
                      </p>
                      <p className="mt-1 text-xs text-[#87918d]">
                        SNMP {device.snmpVersion}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#87918d]">Tipo</p>
                      <p className="mt-1 text-sm text-[#203033]">
                        {typeLabels[device.deviceType] || "Dispositivo"}
                      </p>
                    </div>
                    <div className="md:justify-self-end">
                      <StatusBadge status={device.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <div className="mt-5 flex items-center gap-2 text-xs text-[#87918d]">
          <RadioTower className="h-3.5 w-3.5 text-[#0e5a63]" />
          As credenciais SNMP não são solicitadas nem exibidas nesta etapa de
          fundação.
        </div>
      </div>
      <NewDeviceDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onCreated={() => {
          void utils.devices.list.invalidate();
          void utils.overview.summary.invalidate();
        }}
      />
    </DashboardLayout>
  );
}

function NewDeviceDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState({
    name: "",
    ipAddress: "",
    port: "161",
    deviceType: "printer",
    snmpVersion: "v2c",
    manufacturer: "",
    model: "",
    location: "",
    department: "",
    monitoringIntervalSec: "300",
  });
  const createMutation = trpc.devices.create.useMutation({
    onSuccess: () => {
      toast.success("Dispositivo cadastrado");
      onCreated();
      onOpenChange(false);
      setForm({
        name: "",
        ipAddress: "",
        port: "161",
        deviceType: "printer",
        snmpVersion: "v2c",
        manufacturer: "",
        model: "",
        location: "",
        department: "",
        monitoringIntervalSec: "300",
      });
    },
    onError: error =>
      toast.error(error.message || "Não foi possível cadastrar o dispositivo"),
  });
  const update = (field: string, value: string) =>
    setForm(current => ({ ...current, [field]: value }));
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    createMutation.mutate({
      name: form.name,
      ipAddress: form.ipAddress,
      port: Number(form.port),
      deviceType: form.deviceType as
        | "printer"
        | "network"
        | "router"
        | "access_point"
        | "ups"
        | "server"
        | "other",
      snmpVersion: form.snmpVersion as "v1" | "v2c" | "v3",
      manufacturer: form.manufacturer || undefined,
      model: form.model || undefined,
      location: form.location || undefined,
      department: form.department || undefined,
      monitoringIntervalSec: Number(form.monitoringIntervalSec),
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-[#dce0d9] bg-[#fbfbf9] sm:max-w-2xl">
        <DialogHeader>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#0e5a63]">
            Cadastro manual
          </p>
          <DialogTitle className="text-xl text-[#203033]">
            Novo dispositivo
          </DialogTitle>
          <DialogDescription className="text-[#6d7975]">
            Registre o equipamento autorizado. A primeira coleta definirá o
            status operacional.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome do dispositivo" required>
              <Input
                value={form.name}
                onChange={event => update("name", event.target.value)}
                placeholder="Ex.: Impressora Financeiro"
                required
              />
            </Field>
            <Field label="Endereço IP" required>
              <Input
                value={form.ipAddress}
                onChange={event => update("ipAddress", event.target.value)}
                placeholder="192.168.1.50"
                required
              />
            </Field>
            <Field label="Tipo" required>
              <select
                value={form.deviceType}
                onChange={event => update("deviceType", event.target.value)}
                className="h-9 w-full rounded-md border border-[#dce0d9] bg-transparent px-3 text-sm text-[#203033] outline-none focus:border-[#0e5a63]"
              >
                {typeOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Versão SNMP" required>
              <select
                value={form.snmpVersion}
                onChange={event => update("snmpVersion", event.target.value)}
                className="h-9 w-full rounded-md border border-[#dce0d9] bg-transparent px-3 text-sm text-[#203033] outline-none focus:border-[#0e5a63]"
              >
                <option value="v1">SNMP v1</option>
                <option value="v2c">SNMP v2c</option>
                <option value="v3">SNMP v3</option>
              </select>
            </Field>
            <Field label="Porta de consulta">
              <Input
                type="number"
                min="1"
                max="65535"
                value={form.port}
                onChange={event => update("port", event.target.value)}
              />
            </Field>
            <Field label="Intervalo (segundos)">
              <Input
                type="number"
                min="30"
                max="86400"
                value={form.monitoringIntervalSec}
                onChange={event =>
                  update("monitoringIntervalSec", event.target.value)
                }
              />
            </Field>
          </div>
          <div className="border-t border-[#edf0eb] pt-5">
            <p className="mb-4 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#87918d]">
              Identificação opcional
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fabricante">
                <Input
                  value={form.manufacturer}
                  onChange={event => update("manufacturer", event.target.value)}
                  placeholder="Ex.: HP"
                />
              </Field>
              <Field label="Modelo">
                <Input
                  value={form.model}
                  onChange={event => update("model", event.target.value)}
                  placeholder="Ex.: LaserJet Pro"
                />
              </Field>
              <Field label="Localização">
                <Input
                  value={form.location}
                  onChange={event => update("location", event.target.value)}
                  placeholder="Ex.: 2º andar"
                />
              </Field>
              <Field label="Setor">
                <Input
                  value={form.department}
                  onChange={event => update("department", event.target.value)}
                  placeholder="Ex.: Financeiro"
                />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-xl border-[#dce0d9]"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-xl bg-[#0e5a63] text-white hover:bg-[#0a4750]"
            >
              {createMutation.isPending ? "Salvando…" : "Salvar dispositivo"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-xs font-medium text-[#55635e]">
        {label}
        {required ? <span className="ml-1 text-[#b94b42]">*</span> : null}
      </Label>
      {children}
    </div>
  );
}
function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; className: string }> = {
    online: {
      label: "Online",
      className: "border-[#b8ddc1] bg-[#edf8ef] text-[#2d7a45]",
    },
    offline: {
      label: "Offline",
      className: "border-[#f0c4c0] bg-[#fff0ee] text-[#b94b42]",
    },
    unknown: {
      label: "Sem coleta",
      className: "border-[#dce0d9] bg-[#f4f5f3] text-[#77837e]",
    },
  };
  const item = map[status] || map.unknown;
  return (
    <Badge
      variant="outline"
      className={`rounded-full px-2.5 py-1 text-[11px] ${item.className}`}
    >
      {item.label}
    </Badge>
  );
}
