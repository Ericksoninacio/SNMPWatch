import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  blankDeviceForm,
  buildDevicePayload,
  isDeviceTypeValue,
  snmpCommunityPresets,
  typeOptions,
  type DeviceFormState,
} from "@/lib/deviceForm";
import { trpc } from "@/lib/trpc";
import {
  Activity,
  ArrowLeft,
  BellOff,
  CheckCircle2,
  CircleDashed,
  Info,
  Loader2,
  MapPin,
  RadioTower,
  Save,
  ShieldAlert,
  TestTube2,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Link, useLocation } from "wouter";

type SnmpTestState =
  | { status: "idle" }
  | { status: "running"; target: string }
  | {
      status: "success";
      latencyMs: number;
      sysName: string | null;
      sysDescr: string | null;
      sysLocation: string | null;
      sysUpTime: string | null;
      partial: boolean;
      message: string | null;
    }
  | { status: "error"; latencyMs: number | null; message: string };

function initialDeviceType() {
  const requested = new URLSearchParams(window.location.search).get("tipo");
  return isDeviceTypeValue(requested) ? requested : null;
}

function validateTestFields(form: DeviceFormState) {
  if (!form.ipAddress.trim()) return "Informe o IP ou hostname antes de testar.";
  const port = Number(form.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    return "Porta UDP inválida para o teste (use entre 1 e 65535).";
  if (!form.snmpCommunity.trim())
    return "Informe a comunidade SNMP antes de testar.";
  return null;
}

function validateForm(form: DeviceFormState) {
  if (!form.name.trim()) return "Informe um nome para o dispositivo.";
  const testError = validateTestFields(form);
  if (testError) return testError;
  const interval = Number(form.monitoringIntervalSec);
  if (!Number.isInteger(interval) || interval < 30 || interval > 86400)
    return "Intervalo de coleta inválido (use entre 30 e 86400 segundos).";
  if (form.snmpProfileMode === "manual" && !form.manualSnmpProfileKey)
    return "Selecione um perfil SNMP manual ou volte para o modo automático.";
  return null;
}

export default function NewDevice() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [form, setForm] = useState<DeviceFormState>(() => {
    const initialType = initialDeviceType();
    return initialType
      ? { ...blankDeviceForm(), deviceType: initialType }
      : blankDeviceForm();
  });
  const [testState, setTestState] = useState<SnmpTestState>({ status: "idle" });
  const profilesQuery = trpc.devices.profiles.useQuery();
  const testConnection = trpc.devices.test.useMutation();
  const create = trpc.devices.create.useMutation({
    onSuccess: () => {
      toast.success("Dispositivo cadastrado com sucesso");
      void utils.devices.list.invalidate();
      void utils.overview.summary.invalidate();
      setLocation("/dispositivos");
    },
    onError: error =>
      toast.error(error.message || "Não foi possível cadastrar o dispositivo"),
  });

  const update = (key: keyof DeviceFormState, value: string | boolean) =>
    setForm(current => ({ ...current, [key]: value }));

  const runTest = async () => {
    const validationError = validateTestFields(form);
    if (validationError) {
      setTestState({ status: "error", latencyMs: null, message: validationError });
      return;
    }
    const port = Number(form.port);
    const ipAddress = form.ipAddress.trim();
    const snmpCommunity = form.snmpCommunity.trim();
    setTestState({
      status: "running",
      target: `${ipAddress}:${port} · SNMP ${form.snmpVersion}`,
    });
    const startedAt = performance.now();
    try {
      const data = await testConnection.mutateAsync({
        ipAddress,
        port,
        snmpVersion: form.snmpVersion,
        snmpCommunity,
      });
      const latencyMs = Math.round(performance.now() - startedAt);
      setTestState({
        status: "success",
        latencyMs,
        sysName: data.sysName,
        sysDescr: data.sysDescr,
        sysLocation: data.sysLocation,
        sysUpTime: data.sysUpTime,
        partial: data.partial,
        message: data.partial
          ? "Resposta SNMP parcial recebida: o equipamento respondeu, mas um OID padrão retornou um valor inválido."
          : null,
      });
    } catch (error) {
      const latencyMs = Math.round(performance.now() - startedAt);
      setTestState({
        status: "error",
        latencyMs,
        message:
          error instanceof Error
            ? error.message
            : "Falha na consulta SNMP ao dispositivo.",
      });
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const validationError = validateForm(form);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    const { createPayload } = buildDevicePayload(form);
    create.mutate(createPayload);
  };

  const busy = create.isPending || testConnection.isPending;
  const selectedTypeLabel =
    typeOptions.find(([value]) => value === form.deviceType)?.[1] ??
    "Dispositivo";
  const isNetworkDevice = ["network", "router", "access_point"].includes(
    form.deviceType
  );

  return (
    <DashboardLayout>
      <div className="screen-only flex min-w-0 max-w-full flex-col gap-[var(--section-gap)]">
        <PageHeader
          leading={
            <Link
              href="/dispositivos"
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground transition hover:border-primary/40 hover:text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar para dispositivos
            </Link>
          }
          kicker="Inventário operacional · cadastro com teste"
          title="Novo dispositivo"
          description="Teste a resposta SNMP antes de salvar e edite o equipamento quando a configuração mudar. Para um equipamento Zabbix, use a comunidade zabbix."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => void runTest()}
                disabled={busy}
                className="h-10 w-full rounded-xl border-primary/40 text-primary hover:bg-primary/10 sm:w-auto"
              >
                {testConnection.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <TestTube2 className="mr-2 h-4 w-4" />
                )}
                {testConnection.isPending ? "Testando…" : "Testar conexão"}
              </Button>
              <Button
                type="submit"
                form="new-device-form"
                disabled={busy}
                className="h-10 w-full rounded-xl bg-primary px-4 text-primary-foreground hover:bg-primary/90 sm:w-auto"
              >
                {create.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                {create.isPending ? "Salvando…" : "Salvar dispositivo"}
              </Button>
            </>
          }
        />

        <form
          id="new-device-form"
          onSubmit={submit}
          noValidate
          className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]"
        >
          <div className="min-w-0 space-y-4">
            <SectionCard
              icon={<RadioTower className="h-4 w-4" />}
              kicker="Seção 01"
              title="Identificação e rede"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Nome" required>
                  <Input
                    value={form.name}
                    onChange={e => update("name", e.target.value)}
                    placeholder="Ex.: Recepção — Impressora 01"
                    className="h-10 rounded-xl border-border bg-background"
                    required
                  />
                </Field>
                <Field label="IP ou hostname" required>
                  <Input
                    value={form.ipAddress}
                    onChange={e => update("ipAddress", e.target.value)}
                    placeholder="172.15.20.2"
                    className="h-10 rounded-xl border-border bg-background font-mono"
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
                    className="h-10 rounded-xl border-border bg-background font-mono"
                  />
                </Field>
                <Field label="Tipo">
                  <select
                    value={form.deviceType}
                    onChange={e => update("deviceType", e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
                  >
                    {typeOptions.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                {isNetworkDevice && (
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
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="automatic">
                        Automático pelos dados STP/IP
                      </option>
                      {form.deviceType !== "access_point" && (
                        <option value="core">
                          Equipamento principal / Core
                        </option>
                      )}
                      {form.deviceType === "access_point" && (
                        <>
                          <option value="access_point">Access point (AP)</option>
                          <option value="wireless_client">
                            Cliente sem fio
                          </option>
                        </>
                      )}
                    </select>
                  </Field>
                )}
              </div>
            </SectionCard>

            <SectionCard
              icon={<Activity className="h-4 w-4" />}
              kicker="Seção 02"
              title="SNMP e coleta"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Versão SNMP">
                  <select
                    value={form.snmpVersion}
                    onChange={e =>
                      update("snmpVersion", e.target.value as "v1" | "v2c")
                    }
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="v1">SNMPv1</option>
                    <option value="v2c">SNMPv2c</option>
                  </select>
                </Field>
                <Field label="Comunidade SNMP" required>
                  <div className="space-y-2">
                    <Input
                      type="text"
                      list="snmp-community-presets"
                      value={form.snmpCommunity}
                      onChange={e => update("snmpCommunity", e.target.value)}
                      placeholder="public ou zabbix"
                      className="h-10 rounded-xl border-border bg-background font-mono"
                      required
                    />
                    <datalist id="snmp-community-presets">
                      {snmpCommunityPresets.map(community => (
                        <option key={community} value={community} />
                      ))}
                    </datalist>
                    <p className="text-[11px] leading-4 text-muted-foreground">
                      Sugestões: public e zabbix. Você também pode digitar outra
                      comunidade — ela fica protegida no backend e não aparece
                      na listagem.
                    </p>
                  </div>
                </Field>
                <Field label="Intervalo (segundos)">
                  <Input
                    type="number"
                    min="30"
                    max="86400"
                    value={form.monitoringIntervalSec}
                    onChange={e =>
                      update("monitoringIntervalSec", e.target.value)
                    }
                    className="h-10 rounded-xl border-border bg-background font-mono"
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
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="automatic">Automático</option>
                    <option value="manual">Manual</option>
                  </select>
                </Field>
                {form.snmpProfileMode === "manual" && (
                  <Field label="Perfil manual">
                    <select
                      value={form.manualSnmpProfileKey}
                      onChange={e =>
                        update("manualSnmpProfileKey", e.target.value)
                      }
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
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
            </SectionCard>

            <SectionCard
              icon={<MapPin className="h-4 w-4" />}
              kicker="Seção 03"
              title="Localização e inventário"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Fabricante">
                  <Input
                    value={form.manufacturer}
                    onChange={e => update("manufacturer", e.target.value)}
                    className="h-10 rounded-xl border-border bg-background"
                  />
                </Field>
                <Field label="Modelo">
                  <Input
                    value={form.model}
                    onChange={e => update("model", e.target.value)}
                    className="h-10 rounded-xl border-border bg-background"
                  />
                </Field>
                <Field label="Localização">
                  <Input
                    value={form.location}
                    onChange={e => update("location", e.target.value)}
                    className="h-10 rounded-xl border-border bg-background"
                  />
                </Field>
                <Field label="Setor">
                  <Input
                    value={form.department}
                    onChange={e => update("department", e.target.value)}
                    className="h-10 rounded-xl border-border bg-background"
                  />
                </Field>
              </div>
            </SectionCard>

            <Card className="rounded-2xl border-border bg-card shadow-none">
              <CardContent className="p-4 sm:p-5">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={form.ignoreAlerts}
                    onChange={event =>
                      update("ignoreAlerts", event.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 rounded border-border text-primary accent-primary"
                  />
                  <span className="space-y-1">
                    <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <BellOff className="h-4 w-4 text-primary" />
                      Ignorar alertas deste dispositivo
                    </span>
                    <span className="block text-xs leading-5 text-muted-foreground">
                      Quando ativo, este equipamento não gera notificações,
                      alertas sonoros nem registros de alerta. O monitoramento
                      de status continua ativo normalmente: o dispositivo segue
                      sendo coletado e aparece como online/offline no
                      inventário.
                    </span>
                  </span>
                </label>
              </CardContent>
            </Card>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-4">
            <Card className="rounded-2xl border-border bg-card shadow-none">
              <CardHeader className="border-b border-border-subtle px-4 py-3 sm:px-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
                      Diagnóstico SNMP
                    </p>
                    <CardTitle className="mt-1 text-base text-foreground">
                      Status do teste
                    </CardTitle>
                  </div>
                  <TestStatusBadge status={testState.status} />
                </div>
              </CardHeader>
              <CardContent className="space-y-4 p-4 sm:p-5">
                {testState.status === "idle" && (
                  <div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-muted/30 p-4">
                    <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="space-y-1 text-xs leading-5 text-muted-foreground">
                      <p className="font-medium text-foreground">
                        Nenhum teste executado
                      </p>
                      <p>
                        Preencha IP, porta, versão e comunidade SNMP e clique em{" "}
                        <span className="text-primary">Testar conexão</span>.
                        Nada é salvo até você clicar em{" "}
                        <span className="text-primary">Salvar dispositivo</span>
                        .
                      </p>
                    </div>
                  </div>
                )}

                {testState.status === "running" && (
                  <div className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/10 p-4">
                    <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" />
                    <div className="space-y-1 text-xs leading-5">
                      <p className="font-medium text-foreground">
                        Consultando dispositivo…
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {testState.target}
                      </p>
                    </div>
                  </div>
                )}

                {testState.status === "success" && (
                  <>
                    <div
                      className={`flex items-start gap-3 rounded-xl border p-4 ${
                        testState.partial
                          ? "border-warning/40 bg-warning/10"
                          : "border-primary/40 bg-primary/10"
                      }`}
                    >
                      <CheckCircle2
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          testState.partial
                            ? "text-warning"
                            : "text-primary"
                        }`}
                      />
                      <div className="space-y-1 text-xs leading-5">
                        <p className="font-medium text-foreground">
                          {testState.partial
                            ? "Dispositivo respondeu (resposta parcial)"
                            : "Dispositivo online — resposta SNMP recebida"}
                        </p>
                        <p className="text-muted-foreground">
                          {testState.message ??
                            "A consulta SNMP foi concluída com sucesso. Revise os dados e salve o cadastro."}
                        </p>
                      </div>
                    </div>
                    <dl className="divide-y divide-border-subtle text-xs">
                      <ResultRow label="Latência">
                        <span className="font-mono text-primary">
                          {testState.latencyMs} ms
                        </span>
                      </ResultRow>
                      <ResultRow label="Target">
                        <span className="font-mono text-muted-foreground">
                          {form.ipAddress.trim()}:{form.port} ·{" "}
                          {form.snmpVersion.toUpperCase()}
                        </span>
                      </ResultRow>
                      <ResultRow label="sysName">
                        {testState.sysName ? (
                          <span className="break-words font-mono text-foreground">
                            {testState.sysName}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">
                            Não informado
                          </span>
                        )}
                      </ResultRow>
                      <ResultRow label="sysDescr">
                        {testState.sysDescr ? (
                          <span className="break-words whitespace-pre-wrap leading-5 text-foreground">
                            {testState.sysDescr}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">
                            Não informado
                          </span>
                        )}
                      </ResultRow>
                      <ResultRow label="sysLocation">
                        {testState.sysLocation ? (
                          <span className="break-words text-foreground">
                            {testState.sysLocation}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">
                            Não informado
                          </span>
                        )}
                      </ResultRow>
                      {testState.sysUpTime && (
                        <ResultRow label="sysUpTime">
                          <span className="font-mono text-foreground">
                            {testState.sysUpTime}
                          </span>
                        </ResultRow>
                      )}
                    </dl>
                  </>
                )}

                {testState.status === "error" && (
                  <div className="space-y-3">
                    <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                      <div className="space-y-1 text-xs leading-5">
                        <p className="font-medium text-foreground">
                          Falha na conexão SNMP
                        </p>
                        <p className="break-words text-muted-foreground">
                          {testState.message}
                        </p>
                        {testState.latencyMs !== null && (
                          <p className="font-mono text-[11px] text-muted-foreground">
                            Tempo de espera: {testState.latencyMs} ms
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                      <p className="text-xs leading-5 text-muted-foreground">
                        Verifique o IP/hostname, a porta UDP (padrão 161), a
                        versão e a comunidade SNMP. Equipamentos Zabbix
                        normalmente respondem com a comunidade{" "}
                        <span className="font-mono text-foreground">
                          zabbix
                        </span>
                        .
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-border bg-card shadow-none">
              <CardHeader className="border-b border-border-subtle px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2">
                  <Info className="h-4 w-4 text-primary" />
                  <CardTitle className="text-base text-foreground">
                    Orientações
                  </CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 p-4 text-xs leading-5 text-muted-foreground sm:p-5">
                <p>
                  <span className="font-medium text-foreground">
                    Teste antes de salvar.
                  </span>{" "}
                  A conexão usa o IP, a porta, a versão e a comunidade
                  preenchidos agora, sem gravar nada no inventário.
                </p>
                <p>
                  <span className="font-medium text-foreground">
                    Dica para Zabbix:
                  </span>{" "}
                  use a comunidade{" "}
                  <span className="font-mono text-primary">zabbix</span> quando
                  o equipamento estiver configurado assim.
                </p>
                <p>
                  <span className="font-medium text-foreground">
                    Equipamento atual:{" "}
                  </span>
                  {selectedTypeLabel}
                  {form.ipAddress.trim()
                    ? ` · ${form.ipAddress.trim()}:${form.port}`
                    : ""}
                </p>
                <p>
                  Após salvar, você volta para a lista de dispositivos e pode
                  ajustar a configuração a qualquer momento pelo botão de
                  edição.
                </p>
              </CardContent>
            </Card>
          </aside>
        </form>
      </div>
    </DashboardLayout>
  );
}

function SectionCard({
  icon,
  kicker,
  title,
  children,
}: {
  icon: React.ReactNode;
  kicker: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="rounded-2xl border-border bg-card shadow-none">
      <CardHeader className="border-b border-border-subtle px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            {icon}
          </span>
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
              {kicker}
            </p>
            <CardTitle className="mt-0.5 text-base text-foreground">
              {title}
            </CardTitle>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-4 sm:p-5">{children}</CardContent>
    </Card>
  );
}

function TestStatusBadge({ status }: { status: SnmpTestState["status"] }) {
  if (status === "running") {
    return (
      <Badge
        variant="outline"
        className="gap-1.5 rounded-full border-primary/40 bg-primary/10 text-primary"
      >
        <Loader2 className="h-3 w-3 animate-spin" />
        Testando
      </Badge>
    );
  }
  if (status === "success") {
    return (
      <Badge
        variant="outline"
        className="gap-1.5 rounded-full border-primary/40 bg-primary/10 text-primary"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
        Online
      </Badge>
    );
  }
  if (status === "error") {
    return (
      <Badge
        variant="outline"
        className="gap-1.5 rounded-full border-destructive/40 bg-destructive/10 text-destructive"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-destructive" />
        Erro
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="gap-1.5 rounded-full border-border text-muted-foreground"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
      Sem teste
    </Badge>
  );
}

function ResultRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 py-2">
      <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </dt>
      <dd className="min-w-0 text-xs">{children}</dd>
    </div>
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
      <Label className="text-xs font-medium text-muted-foreground">
        {label}
        {required ? <span className="ml-1 text-destructive">*</span> : null}
      </Label>
      {children}
    </div>
  );
}
