import { Button } from "@/components/ui/button";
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
import { trpc } from "@/lib/trpc";
import { TestTube2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export const typeOptions = [
  ["printer", "Impressora"],
  ["network", "Switch"],
  ["router", "Roteador"],
  ["access_point", "Access point"],
  ["ups", "Nobreak"],
  ["server", "Servidor"],
  ["hyper_v", "Hyper-V"],
  ["vmware", "VMware"],
  ["desktop", "Desktop"],
  ["notebook", "Notebook"],
  ["qemu", "QEMU"],
  ["docking_station", "Docking Station"],
  ["rack_mount_chassis", "Rack Mount Chassis"],
  ["facial", "iDFace Facial"],
  ["thermostat", "Termostato"],
  ["other", "Outro dispositivo"],
] as const;

const snmpCommunityPresets = ["public", "zabbix"] as const;

export type DeviceFormState = {
  name: string;
  ipAddress: string;
  port: string;
  deviceType: string;
  snmpVersion: "v1" | "v2c";
  snmpCommunity: string;
  snmpProfileMode: "automatic" | "manual";
  manualSnmpProfileKey: string;
  manufacturer: string;
  model: string;
  location: string;
  department: string;
  topologyRole: "automatic" | "core" | "access_point" | "wireless_client";
  ignoreAlerts: boolean;
  monitoringIntervalSec: string;
};

export const blankDeviceForm = (): DeviceFormState => ({
  name: "",
  ipAddress: "",
  port: "161",
  deviceType: "ups",
  snmpVersion: "v2c",
  snmpCommunity: "public",
  snmpProfileMode: "automatic",
  manualSnmpProfileKey: "",
  manufacturer: "",
  model: "",
  location: "",
  department: "",
  topologyRole: "automatic",
  ignoreAlerts: false,
  monitoringIntervalSec: "300",
});

export function DeviceDialog({
  state,
  onClose,
  onSaved,
}: {
  state: { id?: number; form: DeviceFormState };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(state.form);
  const [result, setResult] = useState<string | null>(null);
  const configQuery = trpc.devices.config.useQuery(
    { id: state.id ?? 0 },
    { enabled: Boolean(state.id) }
  );
  const profilesQuery = trpc.devices.profiles.useQuery();
  useEffect(() => {
    if (configQuery.data && state.id) {
      setForm(current => ({
        ...current,
        snmpCommunity: configQuery.data.snmpCommunity || "public",
        snmpProfileMode: configQuery.data.snmpProfileMode ?? "automatic",
        manualSnmpProfileKey: configQuery.data.manualSnmpProfileKey ?? "",
      }));
    }
  }, [configQuery.data, state.id]);
  const update = (key: keyof DeviceFormState, value: string | boolean) =>
    setForm(current => ({ ...current, [key]: value }));
  const test = trpc.devices.test.useMutation({
    onSuccess: data =>
      setResult(
        data.partial
          ? "Resposta SNMP parcial recebida; o equipamento respondeu, mas um OID padrão retornou um valor inválido."
          : `Resposta recebida${data.sysName ? ` · ${data.sysName}` : ""}`
      ),
    onError: error => setResult(`Falha: ${error.message}`),
  });
  const create = trpc.devices.create.useMutation({
    onSuccess: onSaved,
    onError: error => toast.error(error.message),
  });
  const edit = trpc.devices.update.useMutation({
    onSuccess: onSaved,
    onError: error => toast.error(error.message),
  });
  const basePayload = {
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
      | "facial"
      | "thermostat"
      | "other",
    snmpVersion: form.snmpVersion,
    snmpProfileMode: form.snmpProfileMode,
    manualSnmpProfileKey:
      form.snmpProfileMode === "manual" && form.manualSnmpProfileKey
        ? form.manualSnmpProfileKey
        : null,
    manufacturer: form.manufacturer || undefined,
    model: form.model || undefined,
    location: form.location || undefined,
    department: form.department || undefined,
    topologyRole: form.topologyRole,
    ignoreAlerts: form.ignoreAlerts,
    monitoringIntervalSec: Number(form.monitoringIntervalSec),
  };
  const createPayload = {
    ...basePayload,
    snmpCommunity: form.snmpCommunity.trim(),
  };
  const editPayload = {
    ...basePayload,
    ...(form.snmpCommunity.trim()
      ? { snmpCommunity: form.snmpCommunity.trim() }
      : {}),
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (state.id) edit.mutate({ id: state.id, ...editPayload });
    else create.mutate(createPayload);
  };
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-border bg-card sm:max-w-2xl">
        <DialogHeader>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            {state.id ? "Editar dispositivo" : "Cadastro com teste"}
          </p>
          <DialogTitle className="text-xl text-foreground">
            {state.id ? "Ajustar equipamento" : "Novo dispositivo"}
          </DialogTitle>
          <DialogDescription>
            Teste a resposta SNMP antes de salvar. Para um equipamento Zabbix,
            use a comunidade zabbix.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" required>
              <Input
                value={form.name}
                onChange={e => update("name", e.target.value)}
                required
              />
            </Field>
            <Field label="IP ou hostname" required>
              <Input
                value={form.ipAddress}
                onChange={e => update("ipAddress", e.target.value)}
                placeholder="172.15.20.2"
                required
              />
            </Field>
            <Field label="Porta UDP">
              <Input
                type="number"
                min="1"
                max="65535"
                value={form.port}
                onChange={e => update("port", e.target.value)}
              />
            </Field>
            <Field label="Tipo">
              <select
                value={form.deviceType}
                onChange={e => update("deviceType", e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-transparent px-3 text-sm"
              >
                {typeOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {["network", "router", "access_point"].includes(
              form.deviceType
            ) && (
              <Field label="Papel na topologia">
                <select
                  value={form.topologyRole}
                  onChange={e =>
                    update(
                      "topologyRole",
                      e.target.value as
                        | "automatic"
                        | "core"
                        | "access_point"
                        | "wireless_client"
                    )
                  }
                  className="h-9 w-full rounded-md border border-border bg-transparent px-3 text-sm"
                >
                  <option value="automatic">
                    Automático pelos dados STP/IP
                  </option>
                  {form.deviceType !== "access_point" && (
                    <option value="core">Equipamento principal / Core</option>
                  )}
                  {form.deviceType === "access_point" && (
                    <>
                      <option value="access_point">Access point (AP)</option>
                      <option value="wireless_client">Cliente sem fio</option>
                    </>
                  )}
                </select>
              </Field>
            )}
            <Field label="Versão SNMP">
              <select
                value={form.snmpVersion}
                onChange={e =>
                  update("snmpVersion", e.target.value as "v1" | "v2c")
                }
                className="h-9 w-full rounded-md border border-border bg-transparent px-3 text-sm"
              >
                <option value="v1">SNMPv1</option>
                <option value="v2c">SNMPv2c</option>
              </select>
            </Field>
            <Field label="Comunidade SNMP" required={!state.id}>
              <div className="space-y-2">
                <Input
                  type="text"
                  list="snmp-community-presets"
                  value={form.snmpCommunity}
                  onChange={e => update("snmpCommunity", e.target.value)}
                  placeholder={
                    state.id
                      ? "Deixe em branco para manter"
                      : "public ou zabbix"
                  }
                  required={!state.id}
                  disabled={Boolean(state.id) && configQuery.isLoading}
                />
                <datalist id="snmp-community-presets">
                  {snmpCommunityPresets.map(community => (
                    <option key={community} value={community} />
                  ))}
                </datalist>
                <p className="text-[11px] leading-4 text-muted-foreground">
                  Sugestões: public e zabbix. Você também pode digitar outra
                  comunidade.
                  {state.id && configQuery.isLoading
                    ? " Carregando o valor salvo…"
                    : ""}
                </p>
              </div>
            </Field>
            <Field label="Intervalo (segundos)">
              <Input
                type="number"
                min="30"
                max="86400"
                value={form.monitoringIntervalSec}
                onChange={e => update("monitoringIntervalSec", e.target.value)}
              />
            </Field>
            <Field label="Modo do perfil SNMP">
              <select
                value={form.snmpProfileMode}
                onChange={e =>
                  update(
                    "snmpProfileMode",
                    e.target.value as "automatic" | "manual"
                  )
                }
                className="h-9 w-full rounded-md border border-border bg-transparent px-3 text-sm"
              >
                <option value="automatic">Automático</option>
                <option value="manual">Manual</option>
              </select>
            </Field>
            {form.snmpProfileMode === "manual" && (
              <Field label="Perfil manual">
                <select
                  value={form.manualSnmpProfileKey}
                  onChange={e => update("manualSnmpProfileKey", e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-transparent px-3 text-sm"
                  required
                >
                  <option value="">Selecione um perfil</option>
                  {(profilesQuery.data ?? []).map(profile => (
                    <option key={profile.key} value={profile.key}>
                      {profile.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
            <input
              type="checkbox"
              checked={form.ignoreAlerts}
              onChange={event => update("ignoreAlerts", event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border text-primary accent-primary"
            />
            <span className="space-y-1">
              <span className="block text-sm font-medium text-foreground">
                Ignorar alertas deste dispositivo
              </span>
              <span className="block text-xs leading-5 text-muted-foreground">
                Quando ativo, não gera notificações, alertas sonoros ou
                registros de alerta para este equipamento. O status continua
                sendo monitorado normalmente.
              </span>
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fabricante">
              <Input
                value={form.manufacturer}
                onChange={e => update("manufacturer", e.target.value)}
              />
            </Field>
            <Field label="Modelo">
              <Input
                value={form.model}
                onChange={e => update("model", e.target.value)}
              />
            </Field>
            <Field label="Localização">
              <Input
                value={form.location}
                onChange={e => update("location", e.target.value)}
              />
            </Field>
            <Field label="Setor">
              <Input
                value={form.department}
                onChange={e => update("department", e.target.value)}
              />
            </Field>
          </div>
          {result && (
            <div
              className={`rounded-xl border px-4 py-3 text-sm ${result.startsWith("Falha") ? "border-[#f0c4c0] bg-destructive/10 text-[#b94b42]" : "border-[#b8ddc1] bg-[#edf8ef] text-[#2d7a45]"}`}
            >
              {result}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-xl"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={test.isPending}
              onClick={() => {
                setResult(null);
                test.mutate({
                  ipAddress: form.ipAddress,
                  port: Number(form.port),
                  snmpVersion: form.snmpVersion,
                  snmpCommunity: form.snmpCommunity,
                });
              }}
              className="rounded-xl border-[#bcd2cf] text-primary"
            >
              <TestTube2 className="mr-2 h-4 w-4" />
              {test.isPending ? "Testando…" : "Testar conexão"}
            </Button>
            <Button
              type="submit"
              disabled={create.isPending || edit.isPending}
              className="rounded-xl bg-primary text-white hover:bg-primary/90"
            >
              {create.isPending || edit.isPending
                ? "Salvando…"
                : state.id
                  ? "Salvar alterações"
                  : "Salvar dispositivo"}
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
