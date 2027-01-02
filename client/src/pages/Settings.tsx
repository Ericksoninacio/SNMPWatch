import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import WhatsAppSettingsPanel from "@/components/WhatsAppSettingsPanel";
import { BackupSettingsPanel } from "@/components/BackupSettingsPanel";
import { useTheme } from "@/contexts/ThemeContext";
import { trpc } from "@/lib/trpc";
import {
  DEFAULT_ENVIRONMENT_ALERT_SETTINGS,
  useEnvironmentAlertSettings,
} from "@/lib/environmentAlertSettings";
import { AI_PRESETS, type AiProviderKind } from "@shared/aiPresets";
import { QRCodeSVG } from "qrcode.react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Bot,
  BrainCircuit,
  Check,
  ChevronsUpDown,
  Database,
  Download,
  Droplets,
  Globe,
  LayoutGrid,
  LocateFixed,
  Mail,
  MapPin,
  MessageCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Thermometer,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useEffect, useState } from "react";
import { toast } from "sonner";

function TargetAvatar({
  name,
  photoUrl,
}: {
  name: string;
  photoUrl?: string | null;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part.charAt(0).toLocaleUpperCase())
    .join("");
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt=""
        loading="lazy"
        className="h-7 w-7 shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
      {initials || "?"}
    </span>
  );
}

function TargetCommandItem({
  target,
  photoUrl,
  selected,
  onSelect,
}: {
  target: { conversationId: string; label: string };
  photoUrl?: string | null;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <CommandItem
      // O valor inclui o identificador para permitir buscar também por número.
      value={`${target.label} ${target.conversationId}`}
      onSelect={onSelect}
      className="gap-2"
    >
      <TargetAvatar name={target.label} photoUrl={photoUrl} />
      <span className="min-w-0 flex-1 truncate">{target.label}</span>
      {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
    </CommandItem>
  );
}

function EnvironmentAlertSettingsCard() {
  const { settings, saveSettings } = useEnvironmentAlertSettings();
  const [temperatureHigh, setTemperatureHigh] = useState(
    String(settings.temperatureHigh)
  );
  const [humidityHigh, setHumidityHigh] = useState(
    String(settings.humidityHigh)
  );
  const configQuery = trpc.environmentAlerts.config.useQuery();
  const targetsQuery = trpc.environmentAlerts.targets.useQuery();
  const saveMutation = trpc.environmentAlerts.save.useMutation({
    onSuccess: () => {
      void configQuery.refetch();
      toast.success("Configurações de alerta do ambiente salvas");
    },
    onError: error => toast.error(error.message),
  });
  const [whatsappEnabled, setWhatsappEnabled] = useState(false);
  const [whatsappTarget, setWhatsappTarget] = useState("");
  const [repeatInterval, setRepeatInterval] = useState("10");
  const [targetPickerOpen, setTargetPickerOpen] = useState(false);
  const [targetSearch, setTargetSearch] = useState("");

  useEffect(() => {
    setTemperatureHigh(String(settings.temperatureHigh));
    setHumidityHigh(String(settings.humidityHigh));
  }, [settings]);

  useEffect(() => {
    const config = configQuery.data;
    if (!config) return;
    setWhatsappEnabled(config.enabled);
    setWhatsappTarget(config.targetConversationId);
    setRepeatInterval(String(config.repeatIntervalMinutes));
  }, [configQuery.data]);

  const temperatureValue = Number(temperatureHigh);
  const humidityValue = Number(humidityHigh);
  const validValues =
    temperatureHigh.trim() !== "" &&
    Number.isFinite(temperatureValue) &&
    temperatureValue >= -50 &&
    temperatureValue <= 150 &&
    humidityHigh.trim() !== "" &&
    Number.isFinite(humidityValue) &&
    humidityValue >= 0 &&
    humidityValue <= 100;
  const repeatIntervalValue = Number(repeatInterval);
  const validInterval =
    repeatInterval.trim() !== "" &&
    Number.isInteger(repeatIntervalValue) &&
    repeatIntervalValue >= 1 &&
    repeatIntervalValue <= 720;
  const savedTargets = targetsQuery.data ?? [];
  const savedTargetFallback =
    whatsappTarget &&
    !savedTargets.some(target => target.conversationId === whatsappTarget)
      ? {
          conversationId: whatsappTarget,
          label: configQuery.data?.targetLabel?.trim() || whatsappTarget,
          isGroup: whatsappTarget.endsWith("@g.us"),
        }
      : null;
  const allTargets = savedTargetFallback
    ? [savedTargetFallback, ...savedTargets]
    : savedTargets;
  const groupTargets = allTargets.filter(target => target.isGroup);
  const contactTargets = allTargets.filter(target => !target.isGroup);
  const whatsappConnected = configQuery.data?.whatsappConnected ?? false;
  const selectedTargetLabel =
    allTargets.find(target => target.conversationId === whatsappTarget)
      ?.label ??
    configQuery.data?.targetLabel ??
    undefined;
  const targetPhotoIds = useMemo(
    () =>
      Array.from(
        new Set(allTargets.map(target => target.conversationId))
      ).slice(0, 900),
    [allTargets]
  );
  const targetPhotosQuery = trpc.whatsapp.getProfilePhotos.useQuery(
    { conversationIds: targetPhotoIds },
    {
      enabled: targetPhotoIds.length > 0,
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
      placeholderData: previousData => previousData,
    }
  );
  const targetPhotosById = useMemo(
    () =>
      new Map(
        (targetPhotosQuery.data?.photos ?? []).map(photo => [
          photo.conversationId,
          photo.photoUrl,
        ])
      ),
    [targetPhotosQuery.data?.photos]
  );
  const selectedTargetPhoto = whatsappTarget
    ? targetPhotosById.get(whatsappTarget)
    : undefined;

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validValues || !validInterval) return;
    if (whatsappEnabled && !whatsappTarget) {
      toast.error(
        "Escolha para quem enviar os alertas (contato ou grupo do WhatsApp)."
      );
      return;
    }
    if (
      !saveSettings({
        temperatureHigh: temperatureValue,
        humidityHigh: humidityValue,
      })
    ) {
      toast.error("Não foi possível salvar os limites neste navegador");
    }
    saveMutation.mutate({
      enabled: whatsappEnabled,
      targetConversationId: whatsappTarget || undefined,
      targetLabel: selectedTargetLabel,
      temperatureHigh: temperatureValue,
      humidityHigh: humidityValue,
      repeatIntervalMinutes: repeatIntervalValue,
    });
  };

  const reset = () => {
    setTemperatureHigh(
      String(DEFAULT_ENVIRONMENT_ALERT_SETTINGS.temperatureHigh)
    );
    setHumidityHigh(String(DEFAULT_ENVIRONMENT_ALERT_SETTINGS.humidityHigh));
    saveSettings(DEFAULT_ENVIRONMENT_ALERT_SETTINGS);
    saveMutation.mutate({
      enabled: whatsappEnabled,
      targetConversationId: whatsappTarget || undefined,
      targetLabel: selectedTargetLabel,
      temperatureHigh: DEFAULT_ENVIRONMENT_ALERT_SETTINGS.temperatureHigh,
      humidityHigh: DEFAULT_ENVIRONMENT_ALERT_SETTINGS.humidityHigh,
      repeatIntervalMinutes: validInterval ? repeatIntervalValue : 10,
    });
  };

  return (
    <Card className="rounded-2xl border-border bg-card">
      <CardHeader className="border-b border-muted px-6 py-5">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Thermometer className="h-5 w-5 text-primary" /> Alertas do ambiente
        </CardTitle>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Defina os limites exibidos na barra “Ambiente monitorado”. Ao atingir
          ou ultrapassar um limite, a barra recebe um contorno vermelho luminoso
          e indica qual leitura está elevada. Você também pode enviar esses
          alertas para um contato ou grupo do WhatsApp.
        </p>
      </CardHeader>
      <CardContent className="p-6">
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="environment-temperature-limit">
              Temperatura elevada a partir de (°C)
            </Label>
            <div className="relative">
              <Thermometer className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="environment-temperature-limit"
                type="number"
                min="-50"
                max="150"
                step="0.1"
                required
                value={temperatureHigh}
                onChange={event => setTemperatureHigh(event.target.value)}
                className="pl-9"
                aria-describedby="environment-temperature-help"
              />
            </div>
            <p
              id="environment-temperature-help"
              className="text-xs text-muted-foreground"
            >
              Faixa permitida: −50 a 150 °C. Padrão: 29 °C.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="environment-humidity-limit">
              Umidade elevada a partir de (%)
            </Label>
            <div className="relative">
              <Droplets className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="environment-humidity-limit"
                type="number"
                min="0"
                max="100"
                step="0.1"
                required
                value={humidityHigh}
                onChange={event => setHumidityHigh(event.target.value)}
                className="pl-9"
                aria-describedby="environment-humidity-help"
              />
            </div>
            <p
              id="environment-humidity-help"
              className="text-xs text-muted-foreground"
            >
              Faixa permitida: 0 a 100%. Padrão: 70%.
            </p>
          </div>
          <div className="space-y-3 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3">
              <div className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-primary" />
                <Label
                  htmlFor="environment-whatsapp-enabled"
                  className="text-sm font-medium"
                >
                  Notificação por WhatsApp
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="environment-whatsapp-enabled"
                  checked={whatsappEnabled}
                  onCheckedChange={setWhatsappEnabled}
                  aria-label="Enviar alertas de ambiente pelo WhatsApp"
                />
                <span
                  className={`w-12 text-xs font-semibold ${whatsappEnabled ? "text-primary" : "text-muted-foreground"}`}
                >
                  {whatsappEnabled ? "Ativo" : "Inativo"}
                </span>
              </div>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              Enquanto a temperatura ou a umidade ultrapassar os limites, o
              SNMPWatch envia uma mensagem ao destino escolhido e repete a cada
              intervalo informado. Quando o ambiente normalizar, uma última
              mensagem confirma que está tudo sob controle. O envio só acontece
              com o WhatsApp conectado.
            </p>
            {!whatsappConnected && (
              <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                WhatsApp desconectado: as mensagens ficam suspensas até a
                conexão ser restabelecida.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="environment-whatsapp-target">
                  Enviar para (contato ou grupo)
                </Label>
                <Popover
                  open={targetPickerOpen}
                  onOpenChange={open => {
                    setTargetPickerOpen(open);
                    if (!open) setTargetSearch("");
                  }}
                >
                  <PopoverTrigger asChild>
                    <Button
                      id="environment-whatsapp-target"
                      type="button"
                      role="combobox"
                      aria-expanded={targetPickerOpen}
                      variant="outline"
                      className="h-10 w-full justify-between rounded-xl border-border px-3 font-normal"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {whatsappTarget ? (
                          <>
                            <TargetAvatar
                              name={selectedTargetLabel ?? whatsappTarget}
                              photoUrl={selectedTargetPhoto}
                            />
                            <span className="truncate">
                              {selectedTargetLabel ?? whatsappTarget}
                            </span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">
                            {targetsQuery.isLoading
                              ? "Carregando destinos…"
                              : "Selecione um contato ou grupo"}
                          </span>
                        )}
                      </span>
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    className="w-[var(--radix-popover-trigger-width)] p-0"
                    align="start"
                  >
                    <Command className="rounded-lg border-none">
                      <CommandInput
                        placeholder="Buscar contato ou grupo…"
                        value={targetSearch}
                        onValueChange={setTargetSearch}
                      />
                      <CommandList className="max-h-72">
                        <CommandEmpty>
                          {targetSearch
                            ? `Nenhum destino encontrado para "${targetSearch}".`
                            : "Nenhum destino disponível. Sincronize os contatos do WhatsApp primeiro."}
                        </CommandEmpty>
                        {groupTargets.length > 0 && (
                          <CommandGroup heading="Grupos">
                            {groupTargets.map(target => (
                              <TargetCommandItem
                                key={target.conversationId}
                                target={target}
                                photoUrl={targetPhotosById.get(
                                  target.conversationId
                                )}
                                selected={
                                  target.conversationId === whatsappTarget
                                }
                                onSelect={() => {
                                  setWhatsappTarget(target.conversationId);
                                  setTargetPickerOpen(false);
                                }}
                              />
                            ))}
                          </CommandGroup>
                        )}
                        {contactTargets.length > 0 && (
                          <CommandGroup heading="Contatos">
                            {contactTargets.map(target => (
                              <TargetCommandItem
                                key={target.conversationId}
                                target={target}
                                photoUrl={targetPhotosById.get(
                                  target.conversationId
                                )}
                                selected={
                                  target.conversationId === whatsappTarget
                                }
                                onSelect={() => {
                                  setWhatsappTarget(target.conversationId);
                                  setTargetPickerOpen(false);
                                }}
                              />
                            ))}
                          </CommandGroup>
                        )}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                <p className="text-xs text-muted-foreground">
                  Grupos e contatos vêm das conversas do WhatsApp sincronizadas
                  neste servidor.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="environment-whatsapp-repeat">
                  Repetir a cada (minutos)
                </Label>
                <Input
                  id="environment-whatsapp-repeat"
                  type="number"
                  min={1}
                  max={720}
                  step={1}
                  value={repeatInterval}
                  onChange={event => setRepeatInterval(event.target.value)}
                  className="rounded-xl"
                  aria-describedby="environment-whatsapp-repeat-help"
                />
                <p
                  id="environment-whatsapp-repeat-help"
                  className="text-xs text-muted-foreground"
                >
                  Intervalo entre reenvios enquanto o ambiente estiver fora do
                  limite. Faixa: 1 a 720 minutos. Padrão: 10.
                </p>
              </div>
            </div>
            {configQuery.data?.alertActive && (
              <p className="text-xs text-muted-foreground">
                Estado atual: alerta ativo
                {configQuery.data.lastAlertAt
                  ? ` · último envio em ${new Date(configQuery.data.lastAlertAt).toLocaleString("pt-BR")}`
                  : ""}
                .
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button
              type="submit"
              disabled={
                !validValues || !validInterval || saveMutation.isPending
              }
              className="rounded-xl"
            >
              {saveMutation.isPending ? "Salvando…" : "Salvar configurações"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={reset}
              disabled={saveMutation.isPending}
              className="rounded-xl"
            >
              Restaurar padrões
            </Button>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Os limites continuam salvos neste navegador e as notificações do
            WhatsApp ficam salvas no servidor. Os alertas sonoros e a coleta
            SNMP não são alterados.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * Endereços de rede do servidor (IP público + interfaces privadas). Os dados
 * vêm das rotas REST `/api/server-network`, que consultam o IP externo no
 * backend com cache e timeout curtos. O card é carregado de forma
 * independente: enquanto a primeira resposta não chega, exibe apenas um
 * placeholder leve dentro do próprio card, sem bloquear o resto da tela.
 */
type ServerNetworkInfo = {
  publicIp: string | null;
  publicIpSource: string | null;
  publicIpCheckedAt: number | null;
  updating: boolean;
  localAddresses: Array<{
    interface: string;
    address: string;
    netmask: string;
    mac: string;
  }>;
};

function ServerNetworkInfoCard() {
  const [info, setInfo] = useState<ServerNetworkInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch("/api/server-network", {
          credentials: "include",
          signal: controller.signal,
        });
        if (!response.ok)
          throw new Error(
            `Falha ao carregar os endereços (HTTP ${response.status})`
          );
        const data = (await response.json()) as ServerNetworkInfo;
        setInfo(data);
        setError(null);
      } catch (fetchError) {
        if (controller.signal.aborted) return;
        setError(
          fetchError instanceof Error
            ? fetchError.message
            : "Não foi possível carregar os endereços de rede"
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const response = await fetch("/api/server-network/refresh", {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok)
        throw new Error(
          `Falha ao atualizar o IP público (HTTP ${response.status})`
        );
      const data = (await response.json()) as ServerNetworkInfo;
      setInfo(data);
      setError(null);
    } catch (fetchError) {
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : "Não foi possível atualizar o IP público"
      );
    } finally {
      setRefreshing(false);
    }
  };

  const localAddresses = info?.localAddresses ?? [];
  const busy = loading || refreshing;
  return (
    <Card className="rounded-2xl border-border bg-card">
      <CardHeader className="flex-row items-start justify-between gap-4 border-b border-muted px-6 py-5">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Globe className="h-5 w-5 text-primary" /> Endereços de rede do
            servidor
          </CardTitle>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            O IP público é o endereço que a internet vê para este servidor
            (consultado em serviço externo e reconsultado no máximo a cada 5
            minutos); os IPs privados são as interfaces de rede locais. Útil
            para liberar acessos, configurar firewall ou acesso remoto.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 rounded-xl"
          disabled={busy}
          onClick={() => void refresh()}
        >
          <RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </CardHeader>
      <CardContent className="grid gap-4 p-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-muted/20 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            IP público
          </p>
          {loading && !info ? (
            <p className="mt-2 text-sm text-muted-foreground">Consultando…</p>
          ) : info?.publicIp ? (
            <>
              <p className="mt-1 font-mono text-xl font-semibold text-foreground">
                {info.publicIp}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Fonte: {info.publicIpSource} · consultado às{" "}
                {info.publicIpCheckedAt
                  ? new Date(info.publicIpCheckedAt).toLocaleTimeString(
                      "pt-BR",
                      { hour: "2-digit", minute: "2-digit" }
                    )
                  : "—"}
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
              Indisponível: {error ?? "sem resposta"} — verifique a saída à
              Internet do servidor.
            </p>
          )}
        </div>
        <div className="rounded-xl border border-border bg-muted/20 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            IPs privados (rede local)
          </p>
          {loading && !info ? (
            <p className="mt-2 text-sm text-muted-foreground">Carregando…</p>
          ) : localAddresses.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Nenhuma interface IPv4 local encontrada.
            </p>
          ) : (
            <ul className="mt-1 divide-y divide-border">
              {localAddresses.map(address => (
                <li
                  key={`${address.interface}-${address.address}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                >
                  <span className="font-mono text-sm font-medium text-foreground">
                    {address.address}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {address.interface} · máscara {address.netmask}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

type AiProviderFormState = {
  id?: number;
  name: string;
  provider: string;
  apiBaseUrl: string;
  model: string;
  token: string;
  temperature: string;
  maxCompletionTokens: string;
  topP: string;
  extraPayloadJson: string;
  isActive: boolean;
  isDefault: boolean;
};

function emptyAiProviderForm(): AiProviderFormState {
  return {
    name: "",
    provider: "",
    apiBaseUrl: "",
    model: "",
    token: "",
    temperature: "0.3",
    maxCompletionTokens: "2048",
    topP: "1",
    extraPayloadJson: "",
    isActive: false,
    isDefault: false,
  };
}

function AiProvidersSettingsCard() {
  const providersQuery = trpc.ai.providers.useQuery();
  const presetsQuery = trpc.ai.presets.useQuery();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [form, setForm] = useState<AiProviderFormState>(emptyAiProviderForm);
  const [addOpen, setAddOpen] = useState(false);
  const [newForm, setNewForm] =
    useState<AiProviderFormState>(emptyAiProviderForm);
  const [testResult, setTestResult] = useState<{
    provider: string;
    model: string;
    durationMs: number;
    response: string;
  } | null>(null);

  const providers = providersQuery.data ?? [];
  const selected = providers.find(item => item.id === selectedId) ?? null;

  useEffect(() => {
    if (!providers.length) return;
    if (selectedId !== null && providers.some(item => item.id === selectedId))
      return;
    const defaultProvider =
      providers.find(item => item.isDefault) ?? providers[0];
    setSelectedId(defaultProvider.id);
  }, [providers, selectedId]);

  useEffect(() => {
    if (!selected) return;
    setForm({
      id: selected.id,
      name: selected.name,
      provider: selected.provider,
      apiBaseUrl: selected.apiBaseUrl,
      model: selected.model,
      token: "",
      temperature: String(selected.temperature),
      maxCompletionTokens: String(selected.maxCompletionTokens),
      topP: String(selected.topP),
      extraPayloadJson: selected.extraPayloadJson ?? "",
      isActive: selected.isActive,
      isDefault: selected.isDefault,
    });
    setTestResult(null);
  }, [selected?.id]);

  const saveMutation = trpc.ai.save.useMutation({
    onSuccess: async () => {
      await providersQuery.refetch();
      setForm(current => ({ ...current, token: "" }));
      toast.success("Configuração de IA salva com segurança");
    },
    onError: error => toast.error(error.message),
  });
  const setDefaultMutation = trpc.ai.setDefault.useMutation({
    onSuccess: async () => {
      await providersQuery.refetch();
      toast.success("Provedor definido como padrão");
    },
    onError: error => toast.error(error.message),
  });
  const setActiveMutation = trpc.ai.setActive.useMutation({
    onSuccess: async () => {
      await providersQuery.refetch();
      toast.success("Situação do provedor atualizada");
    },
    onError: error => toast.error(error.message),
  });
  const removeTokenMutation = trpc.ai.removeToken.useMutation({
    onSuccess: async () => {
      await providersQuery.refetch();
      setForm(current => ({ ...current, token: "", isActive: false }));
      toast.success("Credencial removida");
    },
    onError: error => toast.error(error.message),
  });
  const removeMutation = trpc.ai.remove.useMutation({
    onSuccess: async () => {
      setSelectedId(null);
      await providersQuery.refetch();
      toast.success("Provedor removido");
    },
    onError: error => toast.error(error.message),
  });
  const testMutation = trpc.ai.test.useMutation({
    onSuccess: result => {
      setTestResult(result);
      toast.success(
        `Conexão aprovada · ${result.model} · ${result.durationMs} ms`
      );
    },
    onError: error => toast.error(`Falha na conexão: ${error.message}`),
  });
  const createMutation = trpc.ai.save.useMutation({
    onSuccess: async () => {
      setAddOpen(false);
      setNewForm(emptyAiProviderForm());
      await providersQuery.refetch();
      toast.success("Provedor adicionado");
    },
    onError: error => toast.error(error.message),
  });

  const applyPreset = (presetId: "groq" | "nvidia" | "custom") => {
    if (presetId === "custom") {
      setNewForm(emptyAiProviderForm());
      return;
    }
    const preset = presetsQuery.data?.[presetId];
    if (!preset) return;
    setNewForm({
      name: preset.name,
      provider: preset.provider,
      apiBaseUrl: preset.apiBaseUrl,
      model: preset.model,
      token: "",
      temperature: String(preset.temperature),
      maxCompletionTokens: String(preset.maxCompletionTokens),
      topP: String(preset.topP),
      extraPayloadJson: preset.extraPayloadJson ?? "",
      isActive: false,
      isDefault: false,
    });
  };

  const submitExisting = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    saveMutation.mutate({
      id: selected.id,
      name: form.name,
      provider: form.provider,
      apiBaseUrl: form.apiBaseUrl,
      model: form.model,
      token: form.token || undefined,
      temperature: Number(form.temperature),
      maxCompletionTokens: Number(form.maxCompletionTokens),
      topP: Number(form.topP),
      extraPayloadJson: form.extraPayloadJson || null,
      isActive: form.isActive,
      isDefault: form.isDefault,
    });
  };

  const submitNew = (event: React.FormEvent) => {
    event.preventDefault();
    createMutation.mutate({
      name: newForm.name,
      provider: newForm.provider,
      apiBaseUrl: newForm.apiBaseUrl,
      model: newForm.model,
      token: newForm.token || undefined,
      temperature: Number(newForm.temperature),
      maxCompletionTokens: Number(newForm.maxCompletionTokens),
      topP: Number(newForm.topP),
      extraPayloadJson: newForm.extraPayloadJson || null,
      isActive: newForm.isActive,
      isDefault: newForm.isDefault,
    });
  };

  return (
    <Card className="rounded-2xl border-border bg-card">
      <CardHeader className="border-b border-muted px-6 py-5">
        <CardTitle className="flex items-center gap-2 text-lg">
          <BrainCircuit className="h-5 w-5 text-primary" /> Inteligência
          Artificial
        </CardTitle>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Cadastre provedores de IA para explicar alertas e diagnósticos já
          coletados pelo SNMPWatch. O monitoramento SNMP continua funcionando
          sem IA. Você pode alternar qual provedor está ativo e qual é o padrão.
        </p>
      </CardHeader>
      <CardContent className="space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-foreground">
            Provedores cadastrados
          </p>
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button type="button" className="rounded-xl">
                <Plus className="mr-2 h-4 w-4" /> Adicionar provedor
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Adicionar provedor de IA</DialogTitle>
                <DialogDescription>
                  Escolha um preset pronto ou configure um provedor
                  personalizado compatível com chat/completions.
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => applyPreset("groq")}
                >
                  Groq
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => applyPreset("nvidia")}
                >
                  NVIDIA — Qwen
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => applyPreset("custom")}
                >
                  Personalizado
                </Button>
              </div>
              <form className="grid gap-4 md:grid-cols-2" onSubmit={submitNew}>
                <div className="space-y-2 md:col-span-2">
                  <Label>Nome</Label>
                  <Input
                    value={newForm.name}
                    onChange={event =>
                      setNewForm(current => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    placeholder="Ex.: NVIDIA (Qwen)"
                    required
                  />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label>Endereço da API</Label>
                  <Input
                    value={newForm.apiBaseUrl}
                    onChange={event =>
                      setNewForm(current => ({
                        ...current,
                        apiBaseUrl: event.target.value,
                      }))
                    }
                    placeholder="https://integrate.api.nvidia.com/v1/chat/completions"
                    required
                  />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label>Modelo</Label>
                  <Input
                    value={newForm.model}
                    onChange={event =>
                      setNewForm(current => ({
                        ...current,
                        model: event.target.value,
                      }))
                    }
                    placeholder="qwen/qwen4-35b-a3b"
                    required
                  />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label>Token de autenticação</Label>
                  <Input
                    type="password"
                    value={newForm.token}
                    onChange={event =>
                      setNewForm(current => ({
                        ...current,
                        token: event.target.value,
                      }))
                    }
                    placeholder={
                      newForm.provider === "nvidia" ? "nvapi-…" : "gsk_…"
                    }
                    autoComplete="new-password"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Temperatura</Label>
                  <Input
                    type="number"
                    min="0"
                    max="2"
                    step="0.1"
                    value={newForm.temperature}
                    onChange={event =>
                      setNewForm(current => ({
                        ...current,
                        temperature: event.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Limite de tokens</Label>
                  <Input
                    type="number"
                    min="128"
                    max="8192"
                    step="1"
                    value={newForm.maxCompletionTokens}
                    onChange={event =>
                      setNewForm(current => ({
                        ...current,
                        maxCompletionTokens: event.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>top_p</Label>
                  <Input
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    value={newForm.topP}
                    onChange={event =>
                      setNewForm(current => ({
                        ...current,
                        topP: event.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Parâmetros extras (JSON)</Label>
                  <Input
                    value={newForm.extraPayloadJson}
                    onChange={event =>
                      setNewForm(current => ({
                        ...current,
                        extraPayloadJson: event.target.value,
                      }))
                    }
                    placeholder='{"chat_template_kwargs":{"enable_thinking":true}}'
                  />
                </div>
                <div className="flex items-center gap-2 md:col-span-2">
                  <Switch
                    id="new-ai-active"
                    checked={newForm.isActive}
                    onCheckedChange={checked =>
                      setNewForm(current => ({ ...current, isActive: checked }))
                    }
                    aria-label="Ativar provedor ao salvar"
                  />
                  <Label htmlFor="new-ai-active" className="text-sm">
                    Ativar este provedor
                  </Label>
                </div>
                <DialogFooter className="md:col-span-2">
                  <Button
                    type="submit"
                    disabled={createMutation.isPending}
                    className="rounded-xl"
                  >
                    {createMutation.isPending ? "Salvando…" : "Salvar provedor"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {providers.length === 0 ? (
            <p className="text-sm text-muted-foreground sm:col-span-2 lg:col-span-3">
              Nenhum provedor cadastrado ainda. Use “Adicionar provedor” para
              começar.
            </p>
          ) : (
            providers.map(provider => {
              const isSelected = provider.id === selectedId;
              return (
                <button
                  key={provider.id}
                  type="button"
                  onClick={() => setSelectedId(provider.id)}
                  className={`rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-muted/20 hover:bg-muted/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {provider.name}
                    </span>
                    <div className="flex shrink-0 gap-1">
                      {provider.isDefault && (
                        <Badge
                          variant="outline"
                          className="border-primary/40 text-[10px] text-primary"
                        >
                          Padrão
                        </Badge>
                      )}
                      {provider.isActive && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 text-[10px] text-emerald-600"
                        >
                          Ativo
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                    {provider.model}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {provider.hasToken ? "Configurado" : "Sem token"} ·{" "}
                    {provider.requestCount} requisição(ões)
                  </p>
                </button>
              );
            })
          )}
        </div>

        {selected && (
          <form
            className="grid gap-5 rounded-xl border border-border bg-muted/10 p-5 md:grid-cols-2"
            onSubmit={submitExisting}
          >
            <div className="space-y-2 md:col-span-2">
              <Label>Provedor</Label>
              <Input
                value={form.name}
                onChange={event =>
                  setForm(current => ({ ...current, name: event.target.value }))
                }
                required
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Endereço da API</Label>
              <Input
                value={form.apiBaseUrl}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    apiBaseUrl: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Modelo</Label>
              <Input
                value={form.model}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    model: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div className="space-y-2">
              <Label>
                Token de autenticação{" "}
                {selected.hasToken ? "(deixe em branco para manter)" : "*"}
              </Label>
              <Input
                type="password"
                value={form.token}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    token: event.target.value,
                  }))
                }
                placeholder={
                  selected.hasToken ? "Token armazenado com segurança" : "gsk_…"
                }
                autoComplete="new-password"
              />
            </div>
            <div className="space-y-2">
              <Label>Temperatura</Label>
              <Input
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={form.temperature}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    temperature: event.target.value,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Limite de tokens de resposta</Label>
              <Input
                type="number"
                min="128"
                max="8192"
                step="1"
                value={form.maxCompletionTokens}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    maxCompletionTokens: event.target.value,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>top_p</Label>
              <Input
                type="number"
                min="0"
                max="1"
                step="0.05"
                value={form.topP}
                onChange={event =>
                  setForm(current => ({ ...current, topP: event.target.value }))
                }
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Parâmetros extras (JSON)</Label>
              <Input
                value={form.extraPayloadJson}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    extraPayloadJson: event.target.value,
                  }))
                }
                placeholder='{"chat_template_kwargs":{"enable_thinking":true}}'
              />
            </div>
            <div className="flex items-center gap-2 md:col-span-2">
              <Switch
                id="ai-active"
                checked={form.isActive}
                onCheckedChange={checked =>
                  setForm(current => ({ ...current, isActive: checked }))
                }
                aria-label="Ativar provedor"
              />
              <Label htmlFor="ai-active" className="text-sm">
                Ativo
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="ml-4 rounded-xl"
                disabled={
                  setDefaultMutation.isPending ||
                  selected.isDefault ||
                  !selected.hasToken
                }
                onClick={() => setDefaultMutation.mutate({ id: selected.id })}
              >
                {setDefaultMutation.isPending
                  ? "Definindo…"
                  : "Definir como padrão"}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2 md:col-span-2">
              <Button
                type="submit"
                disabled={saveMutation.isPending}
                className="rounded-xl"
              >
                {saveMutation.isPending ? "Salvando…" : "Salvar configuração"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={
                  testMutation.isPending || (!form.token && !selected.hasToken)
                }
                onClick={() =>
                  testMutation.mutate({
                    providerId: selected.id,
                    apiBaseUrl: form.apiBaseUrl,
                    model: form.model,
                    token: form.token || undefined,
                    temperature: Number(form.temperature),
                    maxCompletionTokens: Number(form.maxCompletionTokens),
                    topP: Number(form.topP),
                    extraPayloadJson: form.extraPayloadJson || null,
                  })
                }
              >
                {testMutation.isPending ? "Testando…" : "Testar conexão"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={removeTokenMutation.isPending || !selected.hasToken}
                onClick={() => removeTokenMutation.mutate({ id: selected.id })}
              >
                {removeTokenMutation.isPending
                  ? "Removendo…"
                  : "Remover credencial"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={removeMutation.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      `Excluir o provedor "${selected.name}"? Esta ação não pode ser desfeita.`
                    )
                  )
                    removeMutation.mutate({ id: selected.id });
                }}
              >
                {removeMutation.isPending ? "Excluindo…" : "Excluir provedor"}
              </Button>
            </div>
            {testResult && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 md:col-span-2">
                <p className="font-semibold">Conexão estabelecida</p>
                <p className="mt-1">
                  Provedor: {testResult.provider} · Modelo: {testResult.model} ·
                  Tempo: {testResult.durationMs} ms
                </p>
                <p className="mt-2 whitespace-pre-line">
                  Resposta recebida: {testResult.response}
                </p>
              </div>
            )}
            <div className="rounded-xl border border-muted bg-muted/20 p-4 text-xs text-muted-foreground md:col-span-2">
              O token nunca é exibido, enviado ao navegador após salvar ou
              registrado nos logs.
              {selected.requestCount
                ? ` ${selected.requestCount} requisição(ões) registrada(s)`
                : " Nenhuma requisição de IA registrada ainda."}
              {selected.lastRequestAt
                ? ` · última: ${new Date(selected.lastRequestAt).toLocaleString("pt-BR")}`
                : ""}
              {selected.lastError
                ? ` · último erro: ${selected.lastError}`
                : ""}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default function Settings() {
  const requestedTab = new URLSearchParams(window.location.search).get("tab");
  const defaultTab =
    requestedTab === "whatsapp"
      ? "whatsapp"
      : requestedTab === "email"
        ? "email"
        : "general";
  const query = trpc.emailNotifications.config.useQuery();
  const twoFactorStatus = trpc.auth.twoFactorStatus.useQuery();
  const weatherQuery = trpc.weather.config.useQuery();
  const identitySyncQuery = trpc.deviceIdentitySync.config.useQuery();
  const glpiQuery = trpc.glpi.config.useQuery();
  const backupQuery = trpc.backup.export.useQuery(undefined, {
    enabled: false,
  });
  const cleanupMutation = trpc.backup.cleanup.useMutation({
    onSuccess: data => {
      toast.success(
        `Limpeza concluída: ${data.metricsDeleted} métricas, ${data.alertsDeleted} alertas e ${data.occurrencesDeleted} ocorrências removidos`
      );
    },
    onError: error => {
      toast.error(`Erro na limpeza: ${error.message}`);
    },
  });
  const vacuumMutation = trpc.backup.vacuum.useMutation({
    onSuccess: () => {
      toast.success("Banco de dados compactado com sucesso");
    },
    onError: error => {
      toast.error(`Erro ao compactar: ${error.message}`);
    },
  });
  const databaseSizeQuery = trpc.backup.size.useQuery();
  const utils = trpc.useUtils();
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [host, setHost] = useState("smtp.gmail.com");
  const [port, setPort] = useState<465 | 587>(465);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [identityAutoUpdate, setIdentityAutoUpdate] = useState(true);
  const [recipient, setRecipient] = useState("");
  const [weatherEnabled, setWeatherEnabled] = useState(true);
  const [weatherSearch, setWeatherSearch] = useState("");
  const [locationName, setLocationName] = useState("Rondonópolis, MT");
  const [displayName, setDisplayName] = useState("");
  const [latitude, setLatitude] = useState("-16.701356");
  const [longitude, setLongitude] = useState("-54.683864");
  const [timezone, setTimezone] = useState("America/Cuiaba");
  const [refreshMinutes, setRefreshMinutes] = useState<15 | 30 | 60>(30);
  const [glpiBaseUrl, setGlpiBaseUrl] = useState("");
  const [glpiAppToken, setGlpiAppToken] = useState("");
  const [glpiUserToken, setGlpiUserToken] = useState("");
  const [glpiEnabled, setGlpiEnabled] = useState(false);
  const [glpiRefreshMinutes, setGlpiRefreshMinutes] = useState<15 | 30 | 60>(
    30
  );
  const [twoFactorSetup, setTwoFactorSetup] = useState<{
    secret: string;
    otpauthUrl: string;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  useEffect(() => {
    if (!query.data) return;
    setHost(query.data.smtpHost);
    setPort(query.data.smtpPort as 465 | 587);
    setEmail(query.data.senderEmail);
    setEnabled(query.data.enabled);
  }, [query.data]);

  useEffect(() => {
    if (identitySyncQuery.data)
      setIdentityAutoUpdate(identitySyncQuery.data.autoUpdate);
  }, [identitySyncQuery.data]);

  useEffect(() => {
    if (!weatherQuery.data) return;
    setWeatherEnabled(weatherQuery.data.enabled);
    setLocationName(weatherQuery.data.locationName);
    setDisplayName(weatherQuery.data.displayName ?? "");
    setLatitude(String(weatherQuery.data.latitude));
    setLongitude(String(weatherQuery.data.longitude));
    setTimezone(weatherQuery.data.timezone);
    setRefreshMinutes(weatherQuery.data.refreshIntervalMinutes as 15 | 30 | 60);
  }, [weatherQuery.data]);

  useEffect(() => {
    if (!glpiQuery.data) return;
    setGlpiBaseUrl(glpiQuery.data.baseUrl);
    setGlpiEnabled(glpiQuery.data.enabled);
    setGlpiRefreshMinutes(glpiQuery.data.syncIntervalMinutes as 15 | 30 | 60);
  }, [glpiQuery.data]);

  const save = trpc.emailNotifications.save.useMutation({
    onSuccess: async () => {
      setPassword("");
      await query.refetch();
      toast.success("Configuração de e-mail salva com segurança");
    },
    onError: error => toast.error(error.message),
  });
  const add = trpc.emailNotifications.addRecipient.useMutation({
    onSuccess: async () => {
      setRecipient("");
      await utils.emailNotifications.config.invalidate();
      toast.success("Destinatário adicionado");
    },
    onError: error => toast.error(error.message),
  });
  const remove = trpc.emailNotifications.removeRecipient.useMutation({
    onSuccess: () => void utils.emailNotifications.config.invalidate(),
    onError: error => toast.error(error.message),
  });
  const test = trpc.emailNotifications.test.useMutation({
    onSuccess: result =>
      toast.success(`E-mail de teste enviado para ${result.recipient}`),
    onError: error => toast.error(`Falha no teste SMTP: ${error.message}`),
  });
  const geocode = trpc.weather.geocode.useQuery(
    { query: weatherSearch },
    { enabled: weatherSearch.trim().length >= 2 }
  );
  const weatherSave = trpc.weather.save.useMutation({
    onSuccess: async () => {
      await utils.weather.config.invalidate();
      toast.success("Configuração climática salva");
    },
    onError: error => toast.error(error.message),
  });
  const identitySyncSave = trpc.deviceIdentitySync.save.useMutation({
    onSuccess: async () => {
      await utils.deviceIdentitySync.config.invalidate();
      toast.success("Atualização automática do inventário salva");
    },
    onError: error => {
      setIdentityAutoUpdate(identitySyncQuery.data?.autoUpdate ?? true);
      toast.error(error.message);
    },
  });
  const glpiSave = trpc.glpi.save.useMutation({
    onSuccess: async () => {
      setGlpiAppToken("");
      setGlpiUserToken("");
      await glpiQuery.refetch();
      toast.success("Configuração do GLPI salva");
    },
    onError: error => toast.error(error.message),
  });
  const glpiTest = trpc.glpi.test.useMutation({
    onSuccess: result =>
      toast.success(
        `Conexão com GLPI aprovada · ${result.profiles} perfil(is)`
      ),
    onError: error =>
      toast.error(`Falha na conexão com GLPI: ${error.message}`),
  });
  const glpiSync = trpc.glpi.sync.useMutation({
    onSuccess: async result => {
      await glpiQuery.refetch();
      toast.success(
        `${result.imported} computador(es) sincronizado(s) · ${result.classified} classificado(s) · ${result.typesCreated} tipo(s) cadastrado(s)`
      );
    },
    onError: error => toast.error(`Falha na sincronização: ${error.message}`),
  });
  const startTwoFactorSetup = trpc.auth.twoFactorSetup.useMutation({
    onSuccess: result => {
      setTwoFactorSetup(result);
      setTwoFactorCode("");
      setRecoveryCodes([]);
      toast.success("Escaneie o QR Code e confirme o código do aplicativo");
    },
    onError: error => toast.error(error.message),
  });
  const confirmTwoFactor = trpc.auth.twoFactorConfirm.useMutation({
    onSuccess: async result => {
      setTwoFactorSetup(null);
      setTwoFactorCode("");
      setRecoveryCodes(result.codes);
      await twoFactorStatus.refetch();
      toast.success("Autenticação em dois fatores ativada");
    },
    onError: error => toast.error(error.message),
  });
  const resetTwoFactor = trpc.auth.twoFactorReset.useMutation({
    onSuccess: async () => {
      setTwoFactorSetup(null);
      setTwoFactorCode("");
      setRecoveryCodes([]);
      await twoFactorStatus.refetch();
      toast.success("Configuração 2FA removida");
    },
    onError: error => toast.error(error.message),
  });
  const restore = trpc.backup.restore.useMutation({
    onSuccess: () => {
      toast.success("Backup restaurado com sucesso");
      window.location.reload();
    },
    onError: error =>
      toast.error(`Não foi possível restaurar o backup: ${error.message}`),
  });

  const downloadBackup = async () => {
    try {
      const backup = await backupQuery.refetch();
      if (!backup.data) throw new Error("O servidor não retornou o backup");
      const blob = new Blob([JSON.stringify(backup.data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `snmpwatch-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Backup baixado com sucesso");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível gerar o backup"
      );
    }
  };

  const readBackupFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const backup = JSON.parse(String(reader.result)) as {
          version?: number;
          tables?: unknown;
        };
        if (
          ![1, 2, 3, 4].includes(backup.version ?? 0) ||
          !backup.tables ||
          typeof backup.tables !== "object"
        )
          throw new Error("Arquivo de backup incompatível");
        if (
          !window.confirm(
            "A restauração substituirá os dispositivos, métricas, alertas, redes e configurações atuais. Deseja continuar?"
          )
        )
          return;
        restore.mutate(backup as never);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Arquivo de backup inválido"
        );
      }
    };
    reader.onerror = () =>
      toast.error("Não foi possível ler o arquivo selecionado");
    reader.readAsText(file);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    save.mutate({
      smtpHost: host as "smtp.gmail.com",
      smtpPort: port,
      security: port === 465 ? "ssl" : "starttls",
      senderEmail: email,
      appPassword: password || undefined,
      enabled,
    });
  };

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Parâmetros do sistema"
        title="Configurações"
        description="Ajuste os canais de notificação sem interromper o monitoramento operacional."
      />

      <Tabs defaultValue={defaultTab} className="space-y-6">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl bg-muted/60 p-1 overflow-x-auto">
          <TabsTrigger value="general" className="rounded-lg shrink-0">
            Geral
          </TabsTrigger>
          <TabsTrigger value="email" className="rounded-lg shrink-0">
            Notificações por E-mail
          </TabsTrigger>
          <TabsTrigger value="weather" className="rounded-lg shrink-0">
            Clima Local
          </TabsTrigger>
          <TabsTrigger value="glpi" className="rounded-lg shrink-0">
            GLPI e computadores
          </TabsTrigger>
          <TabsTrigger value="ai" className="rounded-lg shrink-0">
            Inteligência Artificial
          </TabsTrigger>
          <TabsTrigger value="whatsapp" className="rounded-lg shrink-0">
            WhatsApp
          </TabsTrigger>
          <TabsTrigger value="backup" className="rounded-lg shrink-0">
            <Archive className="mr-2 h-4 w-4" />
            Backup de Switches
          </TabsTrigger>
        </TabsList>
        <TabsContent value="general">
          <div className="space-y-6">
            <ServerNetworkInfoCard />
            <LiquidGlassSettingsCard />
            <EnvironmentAlertSettingsCard />
            <Card className="rounded-2xl border-border bg-card">
              <CardHeader className="flex-row items-start justify-between gap-4 border-b border-muted px-6 py-5">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <ShieldCheck className="h-5 w-5 text-primary" />{" "}
                    Autenticação em dois fatores
                  </CardTitle>
                  <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
                    Proteja seu login com um código temporário do aplicativo
                    autenticador. O setup só passa a valer depois de confirmado.
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    twoFactorStatus.data?.enabled
                      ? "border-emerald-500/40 text-emerald-600"
                      : ""
                  }
                >
                  {twoFactorStatus.isLoading
                    ? "Verificando…"
                    : twoFactorStatus.data?.enabled
                      ? "Ativo"
                      : twoFactorStatus.data?.setupPending
                        ? "Pendente"
                        : "Desativado"}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-4 p-6">
                {twoFactorStatus.data?.setupPending && !twoFactorSetup && (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
                    Há um cadastro iniciado que ainda não foi confirmado. Ele
                    não altera seu login. Gere um novo QR Code para continuar.
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={startTwoFactorSetup.isPending}
                    onClick={() => startTwoFactorSetup.mutate()}
                  >
                    <ShieldCheck className="mr-2 h-4 w-4" />
                    {twoFactorStatus.data?.enabled
                      ? "Configurar novo autenticador"
                      : "Configurar 2FA"}
                  </Button>
                  {(twoFactorStatus.data?.enabled ||
                    twoFactorStatus.data?.setupPending) && (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={resetTwoFactor.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Isso removerá o 2FA e os códigos de recuperação desta conta. Deseja continuar?"
                          )
                        )
                          resetTwoFactor.mutate();
                      }}
                    >
                      Desativar / reiniciar 2FA
                    </Button>
                  )}
                </div>
                {twoFactorSetup && (
                  <div className="flex flex-col gap-5 rounded-xl border border-primary/20 bg-primary/[0.03] p-4 sm:flex-row sm:items-center">
                    <QRCodeSVG
                      value={twoFactorSetup.otpauthUrl}
                      size={176}
                      includeMargin
                      aria-label="QR Code para configurar autenticação em dois fatores"
                    />
                    <div className="min-w-0 flex-1 space-y-3">
                      <p className="text-sm text-muted-foreground">
                        Escaneie o QR Code no Google Authenticator, Microsoft
                        Authenticator ou outro app TOTP. Se o 2FA já estava
                        ativo, o código atual continua sendo exigido até
                        confirmar este novo cadastro.
                      </p>
                      <p className="break-all font-mono text-xs text-foreground">
                        Chave manual: {twoFactorSetup.secret}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Input
                          value={twoFactorCode}
                          onChange={event =>
                            setTwoFactorCode(
                              event.target.value.replace(/\D/g, "").slice(0, 6)
                            )
                          }
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder="Código de 6 dígitos"
                          className="max-w-[220px]"
                          aria-label="Código do aplicativo autenticador"
                        />
                        <Button
                          type="button"
                          disabled={
                            twoFactorCode.length !== 6 ||
                            confirmTwoFactor.isPending
                          }
                          onClick={() =>
                            confirmTwoFactor.mutate({ code: twoFactorCode })
                          }
                        >
                          {confirmTwoFactor.isPending
                            ? "Validando…"
                            : "Confirmar e ativar"}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
                {recoveryCodes.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
                    <p className="font-medium text-foreground">
                      Guarde estes códigos de recuperação agora
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Cada código pode ser usado uma única vez. Eles não serão
                      exibidos novamente.
                    </p>
                    <pre className="overflow-x-auto rounded-lg bg-background p-3 font-mono text-xs">
                      {recoveryCodes.join("\n")}
                    </pre>
                  </div>
                )}
              </CardContent>
            </Card>
            <Card className="rounded-2xl border-border bg-card">
              <CardHeader className="flex-row items-start justify-between border-b border-muted px-6 py-5">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <RefreshCw className="h-5 w-5 text-primary" />
                    Atualização automática do cadastro SNMP
                  </CardTitle>
                  <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
                    Em cada coleta bem-sucedida, compara a identificação
                    anunciada pelo equipamento no IP cadastrado. Atualiza
                    fabricante e modelo quando detectar uma alteração — por
                    exemplo, ao substituir um switch Dell por um Intelbras.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge
                    variant="outline"
                    className={
                      identityAutoUpdate
                        ? "border-emerald-300 text-emerald-700"
                        : ""
                    }
                  >
                    {identityAutoUpdate ? "Ativo" : "Desativado"}
                  </Badge>
                  <Switch
                    checked={identityAutoUpdate}
                    disabled={
                      identitySyncQuery.isLoading || identitySyncSave.isPending
                    }
                    onCheckedChange={checked => {
                      setIdentityAutoUpdate(checked);
                      identitySyncSave.mutate({ autoUpdate: checked });
                    }}
                    aria-label="Atualizar automaticamente o cadastro SNMP"
                  />
                </div>
              </CardHeader>
              <CardContent className="p-6 text-sm text-muted-foreground">
                O nome do cadastro, tipo definido manualmente (por exemplo,
                “Servidor” ou “iDFace Facial”), IP, localização, comunidade e
                demais configurações são preservados. A atualização ocorre no
                próximo ciclo de monitoramento; se desativada, fabricante e
                modelo deixam de ser atualizados automaticamente.
              </CardContent>
            </Card>
            <Card className="rounded-2xl border-border bg-card">
              <CardHeader className="border-b border-muted px-6 py-5">
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ArchiveRestore className="h-5 w-5 text-primary" /> Backup e
                  restauração
                </CardTitle>
                <p className="mt-2 text-sm text-muted-foreground">
                  Exporte os dados persistidos do SNMPWatch para um arquivo ou
                  restaure uma cópia anterior.
                </p>
              </CardHeader>
              <CardContent className="space-y-4 p-6">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  O backup inclui dispositivos, métricas, alertas, redes,
                  estados e configurações. A senha SMTP não é exportada por
                  segurança; uma restauração mantém a senha já cadastrada no
                  servidor.
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    className="rounded-xl"
                    onClick={() => void downloadBackup()}
                    disabled={backupQuery.isFetching}
                  >
                    <Download className="mr-2 h-4 w-4" />
                    {backupQuery.isFetching
                      ? "Gerando backup…"
                      : "Baixar backup"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => restoreInputRef.current?.click()}
                    disabled={restore.isPending}
                  >
                    <Upload className="mr-2 h-4 w-4" />
                    {restore.isPending ? "Restaurando…" : "Restaurar backup"}
                  </Button>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={event => {
                      const file = event.target.files?.[0];
                      if (file) readBackupFile(file);
                      event.target.value = "";
                    }}
                  />
                </div>
                
                <div className="mt-6 space-y-4">
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
                    <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-blue-900 dark:text-blue-200">
                      <Database className="h-4 w-4" />
                      Limpeza e otimização do banco de dados
                    </h4>
                    <p className="mb-3 text-xs text-blue-800 dark:text-blue-300">
                      Remova dados antigos para manter o banco de dados rápido e eficiente.
                    </p>
                    <div className="mb-3 rounded-lg bg-white/50 p-3 text-xs dark:bg-black/20">
                      <div className="flex items-center justify-between">
                        <span className="text-blue-700 dark:text-blue-400">Tamanho atual do banco:</span>
                        <span className="font-mono font-semibold text-blue-900 dark:text-blue-200">
                          {databaseSizeQuery.data?.sizeFormatted || "Calculando..."}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="rounded-lg"
                        onClick={() => {
                          cleanupMutation.mutate({
                            metricsRetentionDays: 90,
                            alertsRetentionDays: 30,
                            occurrencesRetentionDays: 90,
                          });
                        }}
                        disabled={cleanupMutation.isPending}
                      >
                        <Trash2 className="mr-2 h-3 w-3" />
                        {cleanupMutation.isPending ? "Limpando..." : "Limpar dados antigos"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="rounded-lg"
                        onClick={() => {
                          vacuumMutation.mutate();
                        }}
                        disabled={vacuumMutation.isPending}
                      >
                        <Database className="mr-2 h-3 w-3" />
                        {vacuumMutation.isPending ? "Compactando..." : "Compactar banco"}
                      </Button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value="email" className="space-y-6">
          <Card className="rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <CardHeader className="flex-row items-start justify-between border-b border-muted px-6 py-5">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Mail className="h-5 w-5 text-primary" /> Notificações por
                  E-mail
                </CardTitle>
                <p className="mt-2 text-sm text-muted-foreground">
                  Envio adicional pelo Gmail SMTP. Use uma senha de aplicativo,
                  nunca a senha normal da conta.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className={
                    enabled ? "border-emerald-300 text-emerald-700" : ""
                  }
                >
                  {enabled ? "Ativo" : "Desativado"}
                </Badge>
                <Switch
                  checked={enabled}
                  onCheckedChange={setEnabled}
                  aria-label="Ativar notificações por e-mail"
                />
              </div>
            </CardHeader>
            <CardContent className="p-6">
              <form onSubmit={submit} className="grid gap-5 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Servidor SMTP</Label>
                  <Input
                    value={host}
                    onChange={event => setHost(event.target.value)}
                    placeholder="smtp.gmail.com"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Porta e segurança</Label>
                  <select
                    value={port}
                    onChange={event =>
                      setPort(Number(event.target.value) as 465 | 587)
                    }
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value={465}>465 — SSL/TLS</option>
                    <option value={587}>587 — STARTTLS</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <Label>E-mail remetente Gmail</Label>
                  <Input
                    type="email"
                    required
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                    placeholder="monitoramento@gmail.com"
                  />
                </div>
                <div className="space-y-2">
                  <Label>
                    Senha de aplicativo{" "}
                    {query.data?.hasAppPassword
                      ? "(deixe em branco para manter)"
                      : "*"}
                  </Label>
                  <Input
                    type="password"
                    minLength={8}
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    placeholder="16 caracteres"
                    autoComplete="new-password"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-2 md:col-span-2">
                  <Button
                    type="submit"
                    disabled={save.isPending}
                    className="rounded-xl bg-primary text-white hover:bg-primary/90"
                  >
                    {save.isPending ? "Salvando…" : "Salvar configuração"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={test.isPending || !query.data?.hasAppPassword}
                    onClick={() => test.mutate({})}
                    className="rounded-xl"
                  >
                    <ShieldCheck className="mr-2 h-4 w-4" />
                    {test.isPending ? "Testando…" : "Testar configuração SMTP"}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    A senha nunca é exibida nem retornada pela API.
                  </span>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-border bg-card">
            <CardHeader className="border-b border-muted px-6 py-5">
              <CardTitle className="text-lg">Destinatários ativos</CardTitle>
              <p className="mt-2 text-sm text-muted-foreground">
                A mesma notificação será enviada a todos os destinatários
                cadastrados.
              </p>
            </CardHeader>
            <CardContent className="p-6">
              <div className="flex gap-2">
                <Input
                  type="email"
                  value={recipient}
                  onChange={event => setRecipient(event.target.value)}
                  placeholder="alertas@empresa.com.br"
                />
                <Button
                  type="button"
                  disabled={add.isPending || !recipient}
                  onClick={() => add.mutate({ email: recipient })}
                  className="shrink-0 rounded-xl"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Adicionar
                </Button>
              </div>
              <div className="mt-5 divide-y divide-border">
                {query.data?.recipients.length ? (
                  query.data.recipients.map(item => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between py-3"
                    >
                      <span className="text-sm text-foreground">
                        {item.email}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remover ${item.email}`}
                        onClick={() => remove.mutate({ id: item.id })}
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </div>
                  ))
                ) : (
                  <p className="py-5 text-sm text-muted-foreground">
                    Nenhum destinatário cadastrado.
                  </p>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void query.refetch()}
                className="mt-3 text-muted-foreground"
              >
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                Atualizar lista
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="weather">
          <Card className="rounded-2xl border-border bg-card">
            <CardHeader className="flex-row items-start justify-between border-b border-muted px-6 py-5">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <MapPin className="h-5 w-5 text-primary" /> Monitoramento
                  climático
                </CardTitle>
                <p className="mt-2 text-sm text-muted-foreground">
                  Configure o local usado pelo card de clima do Dashboard.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Badge variant="outline">
                  {weatherEnabled ? "Ativo" : "Desativado"}
                </Badge>
                <Switch
                  checked={weatherEnabled}
                  onCheckedChange={setWeatherEnabled}
                  aria-label="Habilitar monitoramento climático no Dashboard"
                />
              </div>
            </CardHeader>
            <CardContent className="p-6">
              <form
                className="space-y-6"
                onSubmit={event => {
                  event.preventDefault();
                  weatherSave.mutate({
                    enabled: weatherEnabled,
                    latitude: Number(latitude),
                    longitude: Number(longitude),
                    locationName,
                    displayName: displayName || undefined,
                    timezone,
                    refreshIntervalMinutes: refreshMinutes,
                  });
                }}
              >
                <div className="space-y-2">
                  <Label>Buscar cidade ou município</Label>
                  <Input
                    value={weatherSearch}
                    onChange={event => setWeatherSearch(event.target.value)}
                    placeholder="Rondonópolis, MT"
                  />
                  {geocode.data?.length ? (
                    <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                      {geocode.data.map(item => (
                        <button
                          type="button"
                          key={item.id}
                          className="block w-full px-3 py-2 text-left text-sm hover:bg-accent"
                          onClick={() => {
                            setLocationName(
                              `${item.name}${item.region ? `, ${item.region}` : ""}`
                            );
                            setLatitude(String(item.latitude));
                            setLongitude(String(item.longitude));
                            setTimezone(item.timezone);
                            setWeatherSearch("");
                          }}
                        >
                          {item.name}
                          {item.region ? `, ${item.region}` : ""}{" "}
                          <span className="text-muted-foreground">
                            · {item.country}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="grid gap-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Nome da localidade</Label>
                    <Input
                      value={locationName}
                      onChange={event => setLocationName(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Nome de exibição (opcional)</Label>
                    <Input
                      value={displayName}
                      onChange={event => setDisplayName(event.target.value)}
                      placeholder="Pátio Rondonópolis"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Latitude</Label>
                    <Input
                      inputMode="decimal"
                      value={latitude}
                      onChange={event => setLatitude(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Longitude</Label>
                    <Input
                      inputMode="decimal"
                      value={longitude}
                      onChange={event => setLongitude(event.target.value)}
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => {
                    if (!navigator.geolocation)
                      return toast.error(
                        "Geolocalização indisponível neste navegador"
                      );
                    navigator.geolocation.getCurrentPosition(
                      position => {
                        setLatitude(String(position.coords.latitude));
                        setLongitude(String(position.coords.longitude));
                        toast.success("Coordenadas atuais preenchidas");
                      },
                      error =>
                        toast.error(
                          error.message ||
                            "Não foi possível obter sua localização"
                        )
                    );
                  }}
                >
                  <LocateFixed className="mr-2 h-4 w-4" /> Usar minha
                  localização atual
                </Button>
                <div className="grid gap-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Intervalo de atualização</Label>
                    <select
                      value={refreshMinutes}
                      onChange={event =>
                        setRefreshMinutes(
                          Number(event.target.value) as 15 | 30 | 60
                        )
                      }
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value={15}>A cada 15 minutos</option>
                      <option value={30}>A cada 30 minutos</option>
                      <option value={60}>A cada 1 hora</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label>Fuso horário</Label>
                    <Input
                      value={timezone}
                      onChange={event => setTimezone(event.target.value)}
                    />
                  </div>
                </div>
                <Button
                  type="submit"
                  disabled={weatherSave.isPending}
                  className="rounded-xl"
                >
                  {weatherSave.isPending ? "Salvando…" : "Salvar configurações"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="glpi">
          <Card className="rounded-2xl border-border bg-card">
            <CardHeader className="flex-row items-start justify-between border-b border-muted px-6 py-5">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Database className="h-5 w-5 text-primary" /> GLPI e
                  computadores Windows
                </CardTitle>
                <p className="mt-2 text-sm text-muted-foreground">
                  Importe o inventário do GLPI para o SNMPWatch. O GLPI
                  permanece responsável pelo patrimônio; as métricas e alertas
                  ficam no SNMPWatch.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Badge variant="outline">
                  {glpiEnabled ? "Ativo" : "Desativado"}
                </Badge>
                <Switch
                  checked={glpiEnabled}
                  onCheckedChange={setGlpiEnabled}
                  aria-label="Ativar sincronização com GLPI"
                />
              </div>
            </CardHeader>
            <CardContent className="p-6">
              <form
                className="grid gap-5 md:grid-cols-2"
                onSubmit={event => {
                  event.preventDefault();
                  glpiSave.mutate({
                    baseUrl: glpiBaseUrl,
                    appToken: glpiAppToken || undefined,
                    userToken: glpiUserToken || undefined,
                    enabled: glpiEnabled,
                    syncIntervalMinutes: glpiRefreshMinutes,
                  });
                }}
              >
                <div className="space-y-2 md:col-span-2">
                  <Label>URL base da API do GLPI</Label>
                  <Input
                    value={glpiBaseUrl}
                    onChange={event => setGlpiBaseUrl(event.target.value)}
                    placeholder="http://192.168.100.7/glpi/apirest.php"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label>App-Token</Label>
                  <Input
                    type="password"
                    value={glpiAppToken}
                    onChange={event => setGlpiAppToken(event.target.value)}
                    placeholder={
                      glpiQuery.data?.hasAppToken
                        ? "Deixe em branco para manter"
                        : "Token da aplicação"
                    }
                    autoComplete="new-password"
                  />
                </div>
                <div className="space-y-2">
                  <Label>User-Token</Label>
                  <Input
                    type="password"
                    value={glpiUserToken}
                    onChange={event => setGlpiUserToken(event.target.value)}
                    placeholder={
                      glpiQuery.data?.hasUserToken
                        ? "Deixe em branco para manter"
                        : "Token do usuário"
                    }
                    autoComplete="new-password"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Intervalo de sincronização</Label>
                  <select
                    value={glpiRefreshMinutes}
                    onChange={event =>
                      setGlpiRefreshMinutes(
                        Number(event.target.value) as 15 | 30 | 60
                      )
                    }
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value={15}>A cada 15 minutos</option>
                    <option value={30}>A cada 30 minutos</option>
                    <option value={60}>A cada 1 hora</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-2 md:col-span-2">
                  <Button
                    type="submit"
                    disabled={glpiSave.isPending}
                    className="rounded-xl"
                  >
                    {glpiSave.isPending ? "Salvando…" : "Salvar configuração"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      glpiTest.isPending ||
                      !glpiQuery.data?.hasAppToken ||
                      !glpiQuery.data?.hasUserToken
                    }
                    onClick={() => glpiTest.mutate()}
                    className="rounded-xl"
                  >
                    {glpiTest.isPending ? "Testando…" : "Testar conexão"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      glpiSync.isPending ||
                      !glpiQuery.data?.hasAppToken ||
                      !glpiQuery.data?.hasUserToken
                    }
                    onClick={() => glpiSync.mutate()}
                    className="rounded-xl"
                  >
                    {glpiSync.isPending
                      ? "Sincronizando…"
                      : "Sincronizar computadores"}
                  </Button>
                </div>
                <div className="text-xs text-muted-foreground md:col-span-2">
                  {glpiQuery.data?.lastSyncAt
                    ? `Última sincronização: ${new Date(glpiQuery.data.lastSyncAt).toLocaleString("pt-BR")}`
                    : "Nenhuma sincronização realizada ainda."}
                  {glpiQuery.data?.lastError
                    ? ` · Erro: ${glpiQuery.data.lastError}`
                    : ""}
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="ai">
          <AiSettingsPanel />
        </TabsContent>
        <TabsContent value="whatsapp">
          <WhatsAppSettingsPanel />
        </TabsContent>
        <TabsContent value="backup">
          <BackupSettingsPanel />
        </TabsContent>
      </Tabs>
    </DashboardLayout>
  );
}

type AiProviderRow = {
  id: number;
  name: string;
  provider: string;
  apiBaseUrl: string;
  model: string;
  temperature: number;
  topP: number;
  maxCompletionTokens: number;
  extraPayloadJson: string | null;
  isActive: boolean;
  isDefault: boolean;
  hasToken: boolean;
  requestCount: number;
  lastRequestAt: Date | null;
  lastError: string | null;
};

type AiFormValues = {
  id?: number;
  name: string;
  provider: string;
  apiBaseUrl: string;
  model: string;
  token: string;
  temperature: string;
  topP: string;
  maxTokens: string;
  extraPayloadJson: string;
  isActive: boolean;
};

function presetOf(kind: AiProviderKind | "custom") {
  return AI_PRESETS[kind as keyof typeof AI_PRESETS] ?? AI_PRESETS.custom;
}

function ProviderRow({ p, onEdit }: { p: AiProviderRow; onEdit: () => void }) {
  const isActive = p.isActive && p.isDefault;
  return (
    <div
      className={`flex items-center gap-4 rounded-xl border px-4 py-3 transition-colors ${
        isActive
          ? "border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/20"
          : "border-border bg-card hover:bg-muted/50"
      }`}
    >
      {/* Ícone e nome */}
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Bot className="h-5 w-5" />
      </div>

      {/* Informações principais */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-sm text-foreground">
            {p.name}
          </span>
          {p.isDefault && (
            <Badge variant="outline" className="text-[9px] px-1.5 py-0.5">
              Padrão
            </Badge>
          )}
          {p.isActive && (
            <Badge
              variant={isActive ? "default" : "secondary"}
              className={`text-[9px] px-1.5 py-0.5 ${
                isActive ? "bg-emerald-600 hover:bg-emerald-700" : ""
              }`}
            >
              {isActive ? "Ativo" : "Inativo"}
            </Badge>
          )}
        </div>
        <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
          <span className="uppercase tracking-wide font-medium">
            {p.provider}
          </span>
          <span className="truncate max-w-[300px]">{p.apiBaseUrl}</span>
        </div>
      </div>

      {/* Status e ações */}
      <div className="flex items-center gap-4">
        <div className="text-right">
          <div
            className={`text-xs font-semibold ${
              p.hasToken
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-muted-foreground"
            }`}
          >
            {p.hasToken ? "✓ Token" : "○ Sem token"}
          </div>
          {p.requestCount > 0 && (
            <div className="text-[10px] text-muted-foreground">
              {p.requestCount} req.
            </div>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onEdit}
          className="h-8 w-8 p-0"
          aria-label={`Editar provedor ${p.name}`}
        >
          <svg
            className="h-4 w-4"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"></path>
            <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"></path>
          </svg>
        </Button>
      </div>
    </div>
  );
}

function AddProviderButton({
  onAdd,
}: {
  onAdd: (kind: AiProviderKind | "custom") => void;
}) {
  return (
    <Button
      onClick={() => onAdd("custom")}
      variant="outline"
      className="w-full min-w-[150px] rounded-xl border-dashed p-3 text-sm transition-colors"
    >
      <Plus className="h-4 w-4 mr-2" />+ Adicionar provedor
    </Button>
  );
}

function AiSettingsPanel() {
  const aiList = trpc.ai.providers.useQuery();
  const utils = trpc.useUtils();

  const [editingProvider, setEditingProvider] = useState<AiProviderRow | null>(
    null
  );
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [availableModels, setAvailableModels] = useState<
    Array<{
      id: string;
      name: string;
      suggestedConfig?: {
        temperature: number;
        topP: number;
        maxCompletionTokens: number;
        extraPayloadJson: string | null;
      };
    }>
  >([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);

  const saveAi = trpc.ai.save.useMutation({
    onSuccess: async () => {
      await utils.ai.providers.invalidate();
      toast.success("Configuração do provedor salva com segurança");
    },
    onError: error => toast.error(error.message),
  });
  const setActiveAi = trpc.ai.setActive.useMutation({
    onSuccess: async () => {
      await utils.ai.providers.invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const setDefaultAi = trpc.ai.setDefault.useMutation({
    onSuccess: async () => {
      await utils.ai.providers.invalidate();
      toast.success("Provedor padrão atualizado");
    },
    onError: error => toast.error(error.message),
  });
  const removeTokenAi = trpc.ai.removeToken.useMutation({
    onSuccess: async () => {
      await utils.ai.providers.invalidate();
      toast.success("Credencial removida");
    },
    onError: error => toast.error(error.message),
  });
  const deleteAi = trpc.ai.remove.useMutation({
    onSuccess: async () => {
      await utils.ai.providers.invalidate();
      toast.success("Provedor excluído");
    },
    onError: error => toast.error(error.message),
  });
  const testAi = trpc.ai.test.useMutation({
    onSuccess: result => {
      setTestResult(result);
      setTestError(null);
      toast.success(
        `Conexão aprovada · ${result.provider} · ${result.durationMs} ms`
      );
    },
    onError: error => {
      setTestError(error.message);
      setTestResult(null);
      toast.error(`Falha na conexão: ${error.message}`);
    },
  });

  const [providers, setProviders] = useState<AiProviderRow[]>([]);
  useEffect(() => {
    if (aiList.data) setProviders(aiList.data);
  }, [aiList.data]);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [form, setForm] = useState<AiFormValues>({
    id: undefined,
    name: "",
    provider: "custom",
    apiBaseUrl: "",
    model: "",
    token: "",
    temperature: "0.5",
    topP: "1",
    maxTokens: "1024",
    extraPayloadJson: "",
    isActive: false,
  });
  const [testResult, setTestResult] = useState<{
    provider: string;
    model: string;
    durationMs: number;
    response: string;
  } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);

  const selected = providers.find(p => p.id === selectedId);
  const preset = selected
    ? presetOf(selected.provider as AiProviderKind)
    : presetOf(form.provider as AiProviderKind);
  const defaultProvider = providers.find(p => p.isDefault);

  const fetchModels = async (
    apiBaseUrl: string,
    token?: string,
    hasStoredToken?: boolean
  ) => {
    if (!apiBaseUrl.trim()) {
      setAvailableModels([]);
      return;
    }

    console.log("Buscando modelos para:", apiBaseUrl);
    setIsLoadingModels(true);
    try {
      const url = new URL("/api/trpc/ai.listModels", window.location.origin);
      url.searchParams.set(
        "input",
        JSON.stringify({
          apiBaseUrl: apiBaseUrl.trim(),
          token: token?.trim(),
          hasStoredToken,
        })
      );

      const response = await fetch(url.toString(), {
        headers: { Accept: "application/json" },
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        result?: {
          data?: {
            json?: {
              models?: Array<{
                id: string;
                name: string;
                suggestedConfig?: any;
              }>;
              requiresToken?: boolean;
            };
          };
        };
      };

      const result = data.result?.data?.json;
      console.log("Resultado da busca de modelos:", result);

      if (result?.requiresToken) {
        setAvailableModels([]);
        toast.info(
          "Este provedor requer um token de autenticação para listar os modelos"
        );
        return;
      }

      const models = result?.models || [];
      console.log("Modelos encontrados:", models.length);
      setAvailableModels(models);
    } catch (error) {
      console.error("Erro ao buscar modelos:", error);
      setAvailableModels([]);
      toast.error("Não foi possível carregar a lista de modelos");
    } finally {
      setIsLoadingModels(false);
    }
  };

  const selectProvider = (id: number | null) => {
    setSelectedId(id);
    setIsAdding(false);
    setTestResult(null);
    setTestError(null);
    setDeleteConfirm(null);
    if (!id) return;
    const p = providers.find(x => x.id === id);
    if (!p) return;
    setForm({
      id: p.id,
      name: p.name,
      provider: p.provider,
      apiBaseUrl: p.apiBaseUrl,
      model: p.model,
      token: "",
      temperature: String(p.temperature),
      topP: String(p.topP ?? 1),
      maxTokens: String(p.maxCompletionTokens),
      extraPayloadJson: p.extraPayloadJson ?? "",
      isActive: p.isActive,
    });
  };

  const newProvider = (kind: AiProviderKind | "custom") => {
    const p = presetOf(kind);
    setIsAdding(true);
    setSelectedId(null);
    setTestResult(null);
    setTestError(null);
    setDeleteConfirm(null);
    setForm({
      id: undefined,
      name: p.name,
      provider: p.provider,
      apiBaseUrl: p.apiBaseUrl,
      model: p.model,
      token: "",
      temperature: String(p.temperature),
      topP: String(p.topP ?? 1),
      maxTokens: String(p.maxTokens),
      extraPayloadJson: p.extraPayloadJson ?? "",
      isActive: false,
    });
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    const topPNum = form.topP.trim() === "" ? undefined : Number(form.topP);
    if (topPNum !== undefined && (topPNum < 0 || topPNum > 1)) {
      toast.error("top_p deve estar entre 0 e 1");
      return;
    }
    let extra: string | null = null;
    if (form.extraPayloadJson.trim()) {
      try {
        JSON.parse(form.extraPayloadJson);
        extra = form.extraPayloadJson.trim();
      } catch {
        toast.error("Parâmetros extras devem ser um JSON válido");
        return;
      }
    }
    const temperatureNum = Number(form.temperature);
    const maxTokensNum = Number(form.maxTokens);
    if (Number.isNaN(temperatureNum) || Number.isNaN(maxTokensNum)) {
      toast.error("Temperatura e limite de tokens devem ser números válidos");
      return;
    }
    if (form.isActive && !form.token && !selected?.hasToken) {
      toast.error("Informe um token antes de habilitar o provedor");
      return;
    }
    // Se está criando um novo provedor (sem id) e quer ativar, precisa salvar primeiro
    if (!form.id && form.isActive) {
      toast.error("Salve o provedor primeiro antes de ativá-lo");
      return;
    }
    saveAi.mutate({
      id: form.id,
      name: form.name.trim() || preset.name,
      provider: form.provider.trim() || "custom",
      apiBaseUrl: form.apiBaseUrl.trim() || preset.apiBaseUrl,
      model: form.model.trim() || preset.model,
      token: form.token.trim() || undefined,
      temperature: temperatureNum,
      topP: topPNum,
      maxCompletionTokens: maxTokensNum,
      extraPayloadJson: extra,
      isActive: form.isActive,
    });
  };

  const handleTest = () => {
    setTestResult(null);
    setTestError(null);
    testAi.mutate({
      providerId: selectedId ?? undefined,
      apiBaseUrl: form.apiBaseUrl.trim() || preset.apiBaseUrl,
      model: form.model.trim() || preset.model,
      token: form.token.trim() || undefined,
      temperature: Number(form.temperature) || preset.temperature,
      maxCompletionTokens: Number(form.maxTokens) || preset.maxTokens,
      topP: form.topP.trim() === "" ? undefined : Number(form.topP),
      extraPayloadJson:
        (form.extraPayloadJson.trim() || preset.extraPayloadJson) ?? undefined,
    });
  };

  const handleRemoveToken = () => {
    if (!selected) return;
    removeTokenAi.mutate({ id: selected.id });
  };

  const handleDelete = () => {
    if (!selected) return;
    if (
      window.confirm(
        `Excluir o provedor "${selected.name}"? Esta ação não pode ser desfeita.`
      )
    ) {
      deleteAi.mutate({ id: selected.id });
      setSelectedId(null);
    }
  };

  return (
    <Card className="rounded-2xl border-border bg-card">
      <CardHeader className="flex-row items-start justify-between border-b border-muted px-6 py-5">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <LayoutGrid className="h-5 w-5 text-primary" /> Inteligência
            Artificial
          </CardTitle>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            A IA é usada apenas para explicar alertas e diagnósticos já
            coletados pelo SNMPWatch. O monitoramento SNMP continua funcionando
            sem IA.
            {defaultProvider && (
              <span className="ml-2 text-xs font-medium text-primary">
                · Padrão: {defaultProvider.name}
              </span>
            )}
          </p>
        </div>
      </CardHeader>
      <CardContent className="p-6">
        {/* Lista de provedores */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Provedores cadastrados
              </span>
              {providers.length === 0 && (
                <span className="text-xs text-muted-foreground">
                  Nenhum provedor cadastrado
                </span>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => setIsCreateDialogOpen(true)}
              className="h-8"
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Adicionar provedor
            </Button>
          </div>

          {providers.length > 0 && (
            <div className="space-y-2">
              {providers.map(p => (
                <ProviderRow
                  key={p.id}
                  p={p}
                  onEdit={() => {
                    selectProvider(p.id);
                    setEditingProvider(p);
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Dialog de criação */}
        <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[600px]">
            <DialogHeader>
              <DialogTitle>Adicionar novo provedor de IA</DialogTitle>
              <DialogDescription>
                Configure um novo provedor de inteligência artificial para o
                SNMPWatch
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="grid gap-2">
                <Label>Tipo de provedor</Label>
                <div className="grid grid-cols-3 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => newProvider("groq")}
                    className="h-auto flex-col py-3"
                  >
                    <Bot className="mb-1 h-5 w-5" />
                    <span className="text-xs font-semibold">Groq</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => newProvider("nvidia")}
                    className="h-auto flex-col py-3"
                  >
                    <Bot className="mb-1 h-5 w-5" />
                    <span className="text-xs font-semibold">NVIDIA</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => newProvider("custom")}
                    className="h-auto flex-col py-3"
                  >
                    <Bot className="mb-1 h-5 w-5" />
                    <span className="text-xs font-semibold">Personalizado</span>
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Dialog de edição */}
        <Dialog
          open={Boolean(editingProvider)}
          onOpenChange={open => {
            if (!open) {
              setEditingProvider(null);
              setSelectedId(null);
            }
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[700px]">
            {editingProvider && selected && (
              <>
                <DialogHeader>
                  <DialogTitle>
                    Editar provedor: {editingProvider.name}
                  </DialogTitle>
                  <DialogDescription>
                    Configure as credenciais e parâmetros de inferência deste
                    provedor
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-6 py-4">
                  {/* Status badges */}
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant={selected.isDefault ? "default" : "outline"}>
                      {selected.isDefault ? "Padrão" : "Configurado"}
                    </Badge>
                    <Badge
                      variant={selected.isActive ? "default" : "secondary"}
                    >
                      {selected.isActive ? "Ativo" : "Inativo"}
                    </Badge>
                    <Badge variant="outline">
                      {selected.hasToken ? "Com token" : "Sem token"}
                    </Badge>
                  </div>

                  <form
                    id="ai-form"
                    className="space-y-6"
                    onSubmit={handleSave}
                  >
                    {/* Seção 1: Conexão e credenciais */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2">
                        Conexão e credenciais
                      </h3>
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label>Provedor</Label>
                          <Input
                            value={form.provider}
                            onChange={event =>
                              setForm({ ...form, provider: event.target.value })
                            }
                            required
                          />
                          <p className="text-[10px] text-muted-foreground">
                            groq · nvidia · custom
                          </p>
                        </div>
                        <div className="space-y-2">
                          <Label>Nome de exibição</Label>
                          <Input
                            value={form.name}
                            onChange={event =>
                              setForm({ ...form, name: event.target.value })
                            }
                            placeholder="ex.: Groq ou NVIDIA Qwen"
                            required
                          />
                        </div>
                        <div className="space-y-2 md:col-span-2">
                          <Label>Endereço da API</Label>
                          <Input
                            value={form.apiBaseUrl}
                            onChange={event =>
                              setForm({
                                ...form,
                                apiBaseUrl: event.target.value,
                              })
                            }
                            placeholder={preset.apiBaseUrl}
                            required
                          />
                        </div>
                        <div className="space-y-2 md:col-span-2">
                          <div className="flex items-center justify-between">
                            <Label>Modelo</Label>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={
                                isLoadingModels || !form.apiBaseUrl.trim()
                              }
                              onClick={() =>
                                fetchModels(
                                  form.apiBaseUrl,
                                  form.token.trim() || undefined,
                                  selected?.hasToken
                                )
                              }
                            >
                              {isLoadingModels ? (
                                <>
                                  <div className="mr-2 h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                                  Carregando...
                                </>
                              ) : (
                                "Buscar modelos"
                              )}
                            </Button>
                          </div>
                          {isLoadingModels ? (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                              Carregando modelos...
                            </div>
                          ) : availableModels.length > 0 ? (
                            <>
                              <div className="relative">
                                <select
                                  value={form.model}
                                  onChange={event => {
                                    const selectedModelId = event.target.value;
                                    const selectedModel = availableModels.find(
                                      m => m.id === selectedModelId
                                    );

                                    // Atualiza o modelo e aplica sugestões se disponíveis
                                    setForm(prev => ({
                                      ...prev,
                                      model: selectedModelId,
                                      ...(selectedModel?.suggestedConfig && {
                                        temperature: String(
                                          selectedModel.suggestedConfig
                                            .temperature
                                        ),
                                        topP: String(
                                          selectedModel.suggestedConfig.topP
                                        ),
                                        maxTokens: String(
                                          selectedModel.suggestedConfig
                                            .maxCompletionTokens
                                        ),
                                        extraPayloadJson:
                                          selectedModel.suggestedConfig
                                            .extraPayloadJson || "",
                                      }),
                                    }));
                                  }}
                                  className="flex h-32 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                  required
                                  multiple={false}
                                  size={8}
                                >
                                  <option value="">
                                    Selecione um modelo...
                                  </option>
                                  {availableModels.map(model => (
                                    <option key={model.id} value={model.id}>
                                      {model.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <p className="text-[10px] text-muted-foreground">
                                {availableModels.length} modelos disponíveis ·
                                Sugestões de configuração aplicadas
                                automaticamente
                              </p>
                            </>
                          ) : (
                            <>
                              <Input
                                value={form.model}
                                onChange={event =>
                                  setForm({
                                    ...form,
                                    model: event.target.value,
                                  })
                                }
                                placeholder={preset.model}
                                required
                              />
                              <p className="text-[10px] text-muted-foreground">
                                Digite o nome do modelo ou clique em "Buscar
                                modelos" para ver a lista
                              </p>
                            </>
                          )}
                        </div>
                        <div className="space-y-2 md:col-span-2">
                          <Label>
                            Token de autenticação{" "}
                            {selected.hasToken
                              ? "(deixe em branco para manter)"
                              : "*"}
                          </Label>
                          <div className="flex gap-2">
                            <Input
                              type="password"
                              value={form.token}
                              onChange={event =>
                                setForm({ ...form, token: event.target.value })
                              }
                              placeholder={
                                selected.hasToken
                                  ? "Token armazenado com segurança"
                                  : preset.tokenPlaceholder
                              }
                              autoComplete="new-password"
                              className="flex-1"
                            />
                            {form.token.trim() && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isLoadingModels}
                                onClick={() =>
                                  fetchModels(
                                    form.apiBaseUrl,
                                    form.token.trim(),
                                    selected?.hasToken
                                  )
                                }
                              >
                                {isLoadingModels ? "..." : "Buscar modelos"}
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Seção 2: Parâmetros de inferência */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2">
                        Parâmetros de inferência
                      </h3>
                      <div className="grid gap-4 md:grid-cols-3">
                        <div className="space-y-2">
                          <Label>Temperatura</Label>
                          <Input
                            type="number"
                            min="0"
                            max="2"
                            step="0.1"
                            value={form.temperature}
                            onChange={event =>
                              setForm({
                                ...form,
                                temperature: event.target.value,
                              })
                            }
                          />
                          <p className="text-[10px] text-muted-foreground">
                            0 a 2 (maior = mais criativo)
                          </p>
                        </div>
                        <div className="space-y-2">
                          <Label>top_p</Label>
                          <Input
                            type="number"
                            min="0"
                            max="1"
                            step="0.01"
                            value={form.topP}
                            onChange={event =>
                              setForm({ ...form, topP: event.target.value })
                            }
                            placeholder="1"
                          />
                          <p className="text-[10px] text-muted-foreground">
                            0 a 1 (sampling nucleus)
                          </p>
                        </div>
                        <div className="space-y-2">
                          <Label>Limite de tokens</Label>
                          <Input
                            type="number"
                            min="128"
                            max="8192"
                            step="1"
                            value={form.maxTokens}
                            onChange={event =>
                              setForm({
                                ...form,
                                maxTokens: event.target.value,
                              })
                            }
                          />
                          <p className="text-[10px] text-muted-foreground">
                            128 a 8192 tokens
                          </p>
                        </div>
                        <div className="space-y-2 md:col-span-3">
                          <Label>Parâmetros extras (JSON)</Label>
                          <Textarea
                            value={form.extraPayloadJson}
                            onChange={event =>
                              setForm({
                                ...form,
                                extraPayloadJson: event.target.value,
                              })
                            }
                            placeholder='ex.: { "chat_template_kwargs": { "enable_thinking": true } }'
                            className="h-24 font-mono text-xs"
                          />
                          <p className="text-[10px] text-muted-foreground">
                            Enviado no payload da requisição (ex.:
                            chat_template_kwargs da NVIDIA).
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Seção 3: Status e ações */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2">
                        Status e ações
                      </h3>
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={form.isActive}
                            onCheckedChange={checked =>
                              setForm({ ...form, isActive: checked })
                            }
                            aria-label="Habilitar provedor de IA"
                          />
                          <Label htmlFor="ai-active" className="cursor-pointer">
                            Provedor ativo
                          </Label>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setDefaultAi.mutate({ id: selected.id })
                          }
                          disabled={
                            setDefaultAi.isPending || selected.isDefault
                          }
                        >
                          {setDefaultAi.isPending
                            ? "Definindo…"
                            : "Definir como padrão"}
                        </Button>
                      </div>
                    </div>
                  </form>

                  {/* Barra de ações */}
                  <div className="space-y-4 border-t border-border pt-4">
                    {/* Ações principais */}
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="submit"
                        disabled={saveAi.isPending}
                        className="rounded-xl"
                        form="ai-form"
                      >
                        {saveAi.isPending ? "Salvando…" : "Salvar configuração"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          testAi.isPending ||
                          (!form.token && !selected.hasToken)
                        }
                        onClick={handleTest}
                      >
                        {testAi.isPending ? "Testando…" : "Testar conexão"}
                      </Button>
                    </div>

                    {/* Ações destrutivas */}
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={removeTokenAi.isPending || !selected.hasToken}
                        onClick={handleRemoveToken}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        {removeTokenAi.isPending
                          ? "Removendo…"
                          : "Remover credencial"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={deleteAi.isPending}
                        onClick={handleDelete}
                        className="text-destructive hover:text-destructive hover:bg-destructive/10"
                      >
                        {deleteAi.isPending ? "Excluindo…" : "Excluir provedor"}
                      </Button>
                    </div>

                    {/* Nota de segurança */}
                    <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
                      <strong>Segurança:</strong> O token nunca é exibido,
                      enviado ao navegador após salvar ou registrado nos logs.
                    </div>
                  </div>

                  {/* Resultados do teste de conexão */}
                  {(testResult || testError) && (
                    <div className="space-y-3">
                      {testResult && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-100">
                          <div className="flex items-center gap-2 mb-2">
                            <div className="h-2 w-2 rounded-full bg-emerald-600 animate-pulse" />
                            <p className="font-semibold">
                              Conexão estabelecida
                            </p>
                          </div>
                          <div className="space-y-1 text-xs">
                            <p>
                              <strong>Provedor:</strong> {testResult.provider}
                            </p>
                            <p>
                              <strong>Modelo:</strong> {testResult.model}
                            </p>
                            <p>
                              <strong>Tempo:</strong> {testResult.durationMs} ms
                            </p>
                          </div>
                          <div className="mt-3 rounded-lg bg-white/50 p-3 dark:bg-black/20">
                            <p className="text-xs font-semibold mb-1">
                              Resposta recebida:
                            </p>
                            <p className="whitespace-pre-line text-xs leading-relaxed">
                              {testResult.response}
                            </p>
                          </div>
                        </div>
                      )}
                      {testError && (
                        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-950 dark:border-red-800 dark:bg-red-950/20 dark:text-red-100">
                          <div className="flex items-center gap-2 mb-2">
                            <div className="h-2 w-2 rounded-full bg-red-600" />
                            <p className="font-semibold">Falha na conexão</p>
                          </div>
                          <p className="whitespace-pre-line text-xs leading-relaxed">
                            {testError}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Histórico de uso */}
                  <div className="rounded-xl border border-border bg-muted/30 p-4 text-xs text-muted-foreground">
                    <div className="flex items-center justify-between">
                      <span>
                        {selected.requestCount
                          ? `${selected.requestCount} requisição(ões) registrada(s)`
                          : "Nenhuma requisição de IA registrada ainda."}
                      </span>
                      {selected.lastRequestAt && (
                        <span className="text-[10px]">
                          Última:{" "}
                          {new Date(selected.lastRequestAt).toLocaleString(
                            "pt-BR"
                          )}
                        </span>
                      )}
                    </div>
                    {selected.lastError && (
                      <div className="mt-2 text-[10px] text-red-600 dark:text-red-400">
                        Último erro: {selected.lastError}
                      </div>
                    )}
                  </div>
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setEditingProvider(null);
                      setSelectedId(null);
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    form="ai-form"
                    disabled={saveAi.isPending}
                  >
                    {saveAi.isPending ? "Salvando…" : "Salvar alterações"}
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

const LIQUID_GLASS_PRESETS = [
  { label: "Off", value: 0 },
  { label: "Sutil", value: 25 },
  { label: "Equilibrado", value: 50 },
  { label: "Forte", value: 75 },
  { label: "Máximo", value: 100 },
] as const;

function LiquidGlassSettingsCard() {
  const { glassIntensity, setGlassIntensity } = useTheme();
  const lastEnabledIntensity = useRef(glassIntensity > 0 ? glassIntensity : 50);

  useEffect(() => {
    if (glassIntensity > 0) {
      lastEnabledIntensity.current = glassIntensity;
    }
  }, [glassIntensity]);

  const isEnabled = glassIntensity > 0;
  const approxBlurPx = Math.round((glassIntensity / 100) * 24);

  return (
    <Card className="rounded-2xl border-border bg-card">
      <CardHeader className="flex-row items-start justify-between gap-4 border-b border-muted px-6 py-5">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Sparkles className="h-5 w-5 text-primary" />
            Efeito Liquid Glass
          </CardTitle>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Aplica superfícies translúcidas com desfoque, saturação e brilho
            especular suave em cards, topbar, modais e menus. Funciona nos temas
            claro e escuro.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <Badge
            variant="outline"
            className={
              isEnabled
                ? "border-primary/40 bg-primary/10 font-mono text-primary tabular-nums"
                : "font-mono text-muted-foreground tabular-nums"
            }
          >
            {isEnabled ? `${glassIntensity}%` : "Desativado"}
          </Badge>
          <Switch
            checked={isEnabled}
            onCheckedChange={checked =>
              setGlassIntensity(checked ? lastEnabledIntensity.current : 0)
            }
            aria-label="Ativar efeito Liquid Glass"
          />
        </div>
      </CardHeader>

      <CardContent className="grid gap-6 p-6 lg:grid-cols-[1.25fr_0.95fr]">
        <div className="space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <Label
                htmlFor="liquid-glass-intensity"
                className="text-sm font-medium text-foreground"
              >
                Intensidade do vidro
              </Label>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {glassIntensity}% · blur {approxBlurPx}px
              </span>
            </div>
            <Slider
              id="liquid-glass-intensity"
              value={[glassIntensity]}
              min={0}
              max={100}
              step={5}
              onValueChange={values => {
                const next = values[0];
                if (typeof next === "number") setGlassIntensity(next);
              }}
              aria-label="Intensidade do efeito Liquid Glass"
            />
            <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
              <span>0% (sólido)</span>
              <span>50%</span>
              <span>100% (intenso)</span>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              Predefinições rápidas
            </p>
            <div className="flex flex-wrap gap-2">
              {LIQUID_GLASS_PRESETS.map(preset => {
                const active = glassIntensity === preset.value;
                return (
                  <Button
                    key={preset.label}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    className="h-8 rounded-xl px-3 text-xs"
                    onClick={() => setGlassIntensity(preset.value)}
                  >
                    {preset.label}{" "}
                    <span
                      className={`ml-1 font-mono text-[10px] ${
                        active
                          ? "text-primary-foreground/80"
                          : "text-muted-foreground"
                      }`}
                    >
                      {preset.value}%
                    </span>
                  </Button>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Aplicado em tempo real em todo o console e salvo localmente neste
            navegador. Se o sistema operacional estiver com{" "}
            <em>reduzir transparência</em> ativado, o efeito é suavizado
            automaticamente para preservar a leitura.
          </p>
        </div>

        {/* Pré-visualização ao vivo do efeito */}
        <div
          aria-label="Pré-visualização do efeito Liquid Glass"
          className="relative flex min-h-[180px] items-center justify-center overflow-hidden rounded-2xl border border-border/80 bg-background p-5"
        >
          <div className="pointer-events-none absolute -left-8 -top-8 h-32 w-32 rounded-full bg-teal-400/55 blur-2xl dark:bg-teal-400/45" />
          <div className="pointer-events-none absolute -bottom-8 -right-6 h-36 w-36 rounded-full bg-sky-400/50 blur-2xl dark:bg-sky-500/40" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-400/35 blur-2xl dark:bg-indigo-500/35" />
          <div className="liquid-glass-surface relative z-10 w-full max-w-[260px] rounded-2xl border border-border/80 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                Prévia
              </span>
              <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">
                {glassIntensity}%
              </span>
            </div>
            <p className="mt-2.5 text-sm font-semibold text-foreground">
              Switch Core · Online
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Latência 2 ms · 99,98% disponível
            </p>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${Math.max(12, glassIntensity)}%` }}
              />
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
