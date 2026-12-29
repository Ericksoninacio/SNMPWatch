import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { TemperatureHistoryModal } from "@/components/TemperatureHistoryModal";
import { DeviceBackupManager } from "@/components/DeviceBackupManager";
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
import { useNowTick } from "@/hooks/useNowTick";
import {
  formatDowntime,
  isSnmpUnreachable,
  offlineDurationMs,
} from "@/lib/duration";
import { trpc } from "@/lib/trpc";
import { useStableOrder } from "@/lib/stableOrder";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  DoorOpen,
  Droplets,
  ArrowDownAZ,
  ArrowUpAZ,
  BatteryCharging,
  BellOff,
  ExternalLink,
  Gauge,
  LineChart,
  MapPin,
  Pencil,
  Plus,
  Printer,
  RadioTower,
  RefreshCw,
  Search,
  ServerCog,
  TestTube2,
  Activity,
  Route,
  Thermometer,
  Trash2,
  Archive,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";

const typeOptions = [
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
const typeLabels = Object.fromEntries(typeOptions);
const snmpCommunityPresets = ["public", "zabbix"] as const;
type FormState = {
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
const blankForm = (): FormState => ({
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

type DeviceTypeFilter =
  | "all"
  | "printer"
  | "network"
  | "ups"
  | "server"
  | "hyper_v"
  | "vmware"
  | "desktop"
  | "notebook"
  | "qemu"
  | "docking_station"
  | "rack_mount_chassis"
  | "facial"
  | "thermostat"
  | "other";

type StatusFilter = "all" | "online" | "offline";

type TrafficSummary = {
  deviceId: number;
  rxBps: number | null;
  txBps: number | null;
  peakBps: number | null;
  interfaceName: string | null;
  observedAt: Date | string | null;
  uptimeText: string | null;
  interfacesTotal: number | null;
  interfacesUp: number | null;
  hasRate: boolean;
  maxMbps: number | null;
  peakUtilization?: number | null;
  peakUtilizationInterface?: string | null;
};

// Alerta de tráfego: usa a utilização da porta mais carregada (% da velocidade
// negociada) quando disponível; sem ela, cai no limite absoluto em Mbps.
const TRAFFIC_UTILIZATION_ALERT_PERCENT = 80;
function isTrafficAlert(
  summary: TrafficSummary | undefined,
  thresholdMbps: number
) {
  if (!summary) return false;
  if (summary.peakUtilization !== null && summary.peakUtilization !== undefined)
    return summary.peakUtilization >= TRAFFIC_UTILIZATION_ALERT_PERCENT;
  return (summary.maxMbps ?? 0) >= thresholdMbps;
}

function formatRate(value: number | null) {
  if (value === null) return "—";
  if (value >= 1_000_000_000)
    return `${(value / 1_000_000_000).toFixed(1)} Gbps`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} Mbps`;
  return `${(value / 1_000).toFixed(1)} Kbps`;
}

function DeviceIpLink({
  ipAddress,
  port,
}: {
  ipAddress: string;
  port: number;
}) {
  return (
    <a
      href={`http://${ipAddress}`}
      target="_blank"
      rel="noreferrer"
      title="Abrir interface do equipamento para verificação"
      className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
    >
      {ipAddress}:{port}
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}

type OfflineCopyDevice = {
  name: string;
  ipAddress: string;
  deviceType?: string;
  location?: string | null;
  department?: string | null;
  lastCheckedAt?: Date | string | null;
  lastSeenAt?: Date | string | null;
  offlineSince?: Date | string | null;
  status: string;
  ignoreAlerts?: boolean;
};

function formatOfflineDateTime(value?: Date | string | null) {
  if (!value) return "Não informada";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Não informada";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

async function copyOfflineMessage(device: OfflineCopyDevice) {
  const location = device.location || device.department || "Não informada";
  // O aviso para o WhatsApp reporta o início real do downtime, não a última
  // tentativa de coleta (que o coletor atualiza a cada ciclo).
  const message = [
    `Equipamento: ${device.name}`,
    `IP: ${device.ipAddress}`,
    `Localização: ${location}`,
    `Offline desde: ${formatOfflineDateTime(
      device.offlineSince ?? device.lastSeenAt ?? device.lastCheckedAt
    )}`,
  ].join("\n");

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(message);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = message;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      if (!copied)
        throw new Error("Não foi possível acessar a área de transferência");
    }
    toast.success("Aviso copiado para o WhatsApp");
  } catch {
    toast.error("Não foi possível copiar o aviso");
  }
}

function OfflineSinceLabel({
  device,
  now,
  className,
}: {
  device: {
    status: string;
    offlineSince?: Date | string | null;
    lastSeenAt?: Date | string | null;
    lastReachableAt?: Date | string | null;
  };
  now: number;
  className?: string;
}) {
  const downtimeMs = offlineDurationMs(device, now);
  if (downtimeMs === null) return null;
  const source = device.offlineSince ?? device.lastSeenAt;
  const snmpDown = isSnmpUnreachable(device, now);
  return (
    <span
      className={`font-mono text-[10px] font-semibold ${
        snmpDown
          ? "text-amber-700 dark:text-amber-300"
          : "text-[#b94b42] dark:text-[#f28b82]"
      } ${className ?? ""}`}
      title={
        source
          ? snmpDown
            ? `Host alcançável via ping · SNMP indisponível desde ${new Date(source).toLocaleString("pt-BR")}`
            : `Fora do ar desde ${new Date(source).toLocaleString("pt-BR")}`
          : undefined
      }
    >
      {snmpDown
        ? `SNMP indisponível há ${formatDowntime(downtimeMs)}`
        : `fora do ar há ${formatDowntime(downtimeMs)}`}
    </span>
  );
}

function CopyOfflineButton({ device }: { device: OfflineCopyDevice }) {
  if (device.status !== "offline") return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      onClick={() => void copyOfflineMessage(device)}
      className="h-10 w-full rounded-lg border-[#ead59a] text-[#a46b00] hover:bg-[#fff9e8]"
      aria-label={`Copiar aviso de ${device.name}`}
      title="Copiar aviso para WhatsApp"
    >
      <Copy className="h-3.5 w-3.5" />
    </Button>
  );
}

function CompactActionColumn({
  device,
  onDiagnostic,
  onMetrics,
  onRefresh,
  onEdit,
  onDelete,
  onOpenDoor,
  onTemperatureHistory,
  onBackup,
  opening = false,
  refreshing,
}: {
  device: OfflineCopyDevice;
  onDiagnostic: () => void;
  onMetrics: () => void;
  onRefresh: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenDoor?: () => void;
  onTemperatureHistory?: () => void;
  onBackup?: () => void;
  opening?: boolean;
  refreshing: boolean;
}) {
  const isFacial = device.deviceType === "facial";
  const isThermostat = device.deviceType === "thermostat";
  const isNetwork = device.deviceType === "network";
  return (
    <div className="col-span-2 grid w-full grid-cols-4 gap-2 md:col-span-1 md:w-44 md:flex md:flex-col md:justify-self-end">
      <Button
        variant="outline"
        size="sm"
        onClick={onDiagnostic}
        className="col-span-2 h-10 w-full justify-center rounded-lg border-[#bcd2cf] text-primary md:col-span-1"
        aria-label={`Executar diagnóstico de ${device.name}`}
        title="Executar diagnóstico"
      >
        <Activity className="mr-2 h-3.5 w-3.5" /> Diagnóstico
      </Button>
      {isNetwork && onBackup && (
        <Button
          variant="outline"
          size="sm"
          onClick={onBackup}
          className="col-span-2 h-10 w-full justify-center rounded-lg border-[#bcd2cf] text-primary md:col-span-1"
          aria-label={`Fazer backup de ${device.name}`}
          title="Fazer backup da configuração"
        >
          <Archive className="mr-2 h-3.5 w-3.5" /> Backup
        </Button>
      )}
      {isFacial && (
        <Button
          variant="outline"
          size="sm"
          onClick={onOpenDoor}
          disabled={opening}
          className="col-span-2 h-10 w-full justify-center rounded-lg border-primary/40 text-primary hover:bg-primary/10 md:col-span-1"
          aria-label={`Abrir porta de ${device.name}`}
          title="Abrir porta"
        >
          <DoorOpen className="mr-2 h-3.5 w-3.5" />
          {opening ? "Enviando…" : "Abrir porta"}
        </Button>
      )}
      <CopyOfflineButton device={device} />
      <Button
        variant="outline"
        size="icon"
        onClick={onRefresh}
        disabled={refreshing}
        className="h-10 w-full rounded-lg border-[#bcd2cf] text-primary"
        aria-label={`Forçar coleta de ${device.name}`}
        title="Forçar coleta SNMP"
      >
        <RefreshCw
          className={refreshing ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"}
        />
      </Button>
      <Button
        variant="outline"
        size="icon"
        onClick={onEdit}
        className="h-10 w-full rounded-lg border-border"
        aria-label={`Editar ${device.name}`}
        title="Editar"
      >
        <Pencil className="h-3.5 w-3.5" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        onClick={onDelete}
        className="h-10 w-full rounded-lg border-[#f0c4c0] text-[#b94b42] hover:bg-destructive/10"
        aria-label={`Excluir ${device.name}`}
        title="Excluir"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={onMetrics}
        className="col-span-2 h-10 w-full justify-center rounded-lg border-[#bcd2cf] text-primary md:col-span-1"
        aria-label={`Ver métricas de ${device.name}`}
        title="Ver métricas"
      >
        <Gauge className="mr-2 h-3.5 w-3.5" /> Métricas
      </Button>
      {isThermostat && onTemperatureHistory && (
        <Button
          variant="outline"
          size="sm"
          onClick={onTemperatureHistory}
          className="col-span-2 h-10 w-full justify-center rounded-lg border-primary/40 text-primary hover:bg-primary/10 md:col-span-1"
          aria-label={`Ver histórico de temperatura de ${device.name}`}
          title="Histórico de temperatura (últimas 12 horas)"
        >
          <LineChart className="mr-2 h-3.5 w-3.5" /> Histórico 12h
        </Button>
      )}
    </div>
  );
}

function compareIpv4(left: string, right: string) {
  const toNumber = (value: string) =>
    value
      .split(".")
      .map(Number)
      .reduce(
        (total, octet) => total * 256 + (Number.isFinite(octet) ? octet : 0),
        0
      );
  return toNumber(left) - toNumber(right);
}

function isNetworkDevice(device: {
  deviceType: string;
  manufacturer: string | null;
  model: string | null;
  name: string;
}) {
  if (["network", "router", "access_point"].includes(device.deviceType))
    return true;
  if (
    ["printer", "ups", "server", "facial", "thermostat"].includes(
      device.deviceType
    )
  )
    return false;
  const text = [device.manufacturer, device.model, device.name]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase();
  const knownNetworkBrand =
    /cisco|catalyst|dell(?: networking)?|intelbras/.test(text);
  const knownNetworkModel = /\b(?:sg[- ]?\d+|n[12]\d{3}|c1300)\b/.test(text);
  return (
    knownNetworkModel || (knownNetworkBrand && /switch|catalyst/.test(text))
  );
}

type DevicePriorityMetric = {
  category: string;
  metricKey: string;
  valueNumeric: number | null;
  valueText: string | null;
};

function getDevicePriority(
  device: { deviceType: string; status: string },
  metrics: DevicePriorityMetric[],
  trafficSummary: TrafficSummary | undefined,
  trafficThresholdMbps: number
) {
  if (device.status === "offline") return 0;

  if (
    trafficSummary?.hasRate &&
    isTrafficAlert(trafficSummary, trafficThresholdMbps)
  )
    return 0;

  if (device.deviceType === "printer") {
    const supplies = metrics.filter(
      metric => metric.category === "supplies" && metric.valueNumeric !== null
    );
    if (supplies.some(metric => (metric.valueNumeric ?? 0) <= 10)) return 0;
    if (supplies.some(metric => (metric.valueNumeric ?? 0) <= 25)) return 1;
  }

  if (device.deviceType === "ups") {
    const battery = metrics.find(
      metric => metric.metricKey === "ups_charge"
    )?.valueNumeric;
    const source = metrics.find(
      metric => metric.metricKey === "ups_output_source"
    )?.valueText;
    if (battery !== null && battery !== undefined && battery <= 20) return 0;
    if (source === "Bateria" || source === "Em bateria") return 1;
  }

  if (["network", "router", "access_point"].includes(device.deviceType)) {
    const health = getNetworkHealthState(metrics, device.status);
    if (health.hasCritical) return 0;
    if (health.hasAttention) return 1;
  }

  if (device.status === "unknown") return 1;
  return 2;
}

export default function Devices({
  deviceTypeFilter = "all",
}: {
  deviceTypeFilter?: DeviceTypeFilter;
}) {
  const [location] = useLocation();
  const now = useNowTick(10_000);
  const query = trpc.devices.list.useQuery(undefined, {
    refetchInterval: 15000,
  });
  const utils = trpc.useUtils();
  const [dialog, setDialog] = useState<{ id?: number; form: FormState } | null>(
    null
  );
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [focusedDeviceId, setFocusedDeviceId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [locatorTerm, setLocatorTerm] = useState("");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [trafficSort, setTrafficSort] = useState<"ip" | "traffic">("ip");
  const [trafficFilter, setTrafficFilter] = useState<"all" | "alert">("all");
  const locatorQuery = trpc.devices.locate.useQuery(
    { query: locatorTerm },
    { enabled: locatorTerm.trim().length >= 2, staleTime: 30_000 }
  );
  const [trafficThreshold, setTrafficThreshold] = useState("100");
  const remove = trpc.devices.delete.useMutation({
    onSuccess: () => {
      toast.success("Dispositivo removido");
      void query.refetch();
      void utils.overview.summary.invalidate();
      void utils.alerts.list.invalidate();
    },
    onError: error =>
      toast.error(error.message || "Não foi possível remover o dispositivo"),
  });
  const [backupDialog, setBackupDialog] = useState<{ id: number; name: string; type: string } | null>(null);
  const allDevices = query.data ?? [];
  const moduleDevices =
    deviceTypeFilter === "all"
      ? allDevices
      : allDevices.filter(device => {
          if (deviceTypeFilter === "printer")
            return device.deviceType === "printer";
          if (deviceTypeFilter === "network") return isNetworkDevice(device);
          return device.deviceType === deviceTypeFilter;
        });
  const isNetworkModule = deviceTypeFilter === "network";
  const networkDevices = moduleDevices.filter(isNetworkDevice);
  const priorityMetricQueries = trpc.useQueries(t =>
    moduleDevices.map(device =>
      t.devices.metrics(
        { deviceId: device.id },
        { refetchInterval: false, refetchOnWindowFocus: true }
      )
    )
  );
  const priorityMetricsByDevice = useMemo(
    () =>
      new Map(
        moduleDevices.map((device, index) => [
          device.id,
          priorityMetricQueries[index]?.data ?? [],
        ])
      ),
    [moduleDevices, priorityMetricQueries]
  );
  const trafficQuery = trpc.devices.networkTraffic.useQuery(
    { deviceIds: networkDevices.map(device => device.id) },
    {
      enabled: isNetworkModule && networkDevices.length > 0,
      refetchInterval: 5000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
    }
  );
  const parsedTrafficThreshold = Number(trafficThreshold);
  const trafficThresholdMbps =
    Number.isFinite(parsedTrafficThreshold) && parsedTrafficThreshold > 0
      ? parsedTrafficThreshold
      : 100;
  const trafficByDevice = useMemo(
    () =>
      new Map(
        (trafficQuery.data ?? []).map(summary => [
          summary.deviceId,
          {
            ...summary,
            hasRate: summary.rxBps !== null || summary.txBps !== null,
            maxMbps:
              summary.peakBps === null ? null : summary.peakBps / 1_000_000,
          },
        ])
      ),
    [trafficQuery.data]
  );
  const stableModuleDevices = useStableOrder(
    moduleDevices,
    device => device.id,
    `${deviceTypeFilter}:${sortDirection}:${trafficSort}`,
    (left, right) => {
      const priorityDifference =
        getDevicePriority(
          left,
          priorityMetricsByDevice.get(left.id) ?? [],
          trafficByDevice.get(left.id),
          trafficThresholdMbps
        ) -
        getDevicePriority(
          right,
          priorityMetricsByDevice.get(right.id) ?? [],
          trafficByDevice.get(right.id),
          trafficThresholdMbps
        );
      if (priorityDifference !== 0) return priorityDifference;
      if (isNetworkModule && trafficSort === "traffic") {
        const leftTraffic = trafficByDevice.get(left.id)?.maxMbps ?? -1;
        const rightTraffic = trafficByDevice.get(right.id)?.maxMbps ?? -1;
        return rightTraffic - leftTraffic;
      }
      const comparison = compareIpv4(left.ipAddress, right.ipAddress);
      if (comparison !== 0)
        return sortDirection === "asc" ? comparison : -comparison;
      return left.name.localeCompare(right.name, "pt-BR");
    }
  );
  const latestTrafficAt = (trafficQuery.data ?? [])
    .map(summary => summary.observedAt)
    .filter(Boolean)
    .sort(
      (left, right) =>
        new Date(right ?? 0).getTime() - new Date(left ?? 0).getTime()
    )[0];
  const normalizedSearch = searchTerm.trim().toLocaleLowerCase();
  const searchedDevices = stableModuleDevices.filter(device => {
    if (!normalizedSearch) return true;
    const searchableText = [
      device.ipAddress,
      device.name,
      device.manufacturer,
      device.model,
      device.location,
      device.department,
      device.groupName,
      device.lastError,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase();
    return searchableText.includes(normalizedSearch);
  });
  const devices = searchedDevices.filter(device => {
    const summary = trafficByDevice.get(device.id);
    const isAlert =
      summary?.hasRate === true &&
      isTrafficAlert(summary, trafficThresholdMbps);
    return (
      (statusFilter === "all" || device.status === statusFilter) &&
      (!isNetworkModule || trafficFilter === "all" || isAlert)
    );
  });
  useEffect(() => {
    const rawDeviceId = new URLSearchParams(window.location.search).get(
      "deviceId"
    );
    const deviceId = rawDeviceId ? Number(rawDeviceId) : NaN;
    if (
      !Number.isInteger(deviceId) ||
      !moduleDevices.some(device => device.id === deviceId)
    )
      return;

    setSearchTerm("");
    setStatusFilter("all");
    setTrafficFilter("all");
    setTrafficSort("ip");
    setExpandedId(deviceId);
    setFocusedDeviceId(deviceId);

    const scrollTimer = window.setTimeout(() => {
      document
        .getElementById(`device-${deviceId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 150);
    const focusTimer = window.setTimeout(() => setFocusedDeviceId(null), 3500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(focusTimer);
    };
  }, [location, query.data, deviceTypeFilter]);
  const isPrinterModule = deviceTypeFilter === "printer";
  const moduleTitle = isPrinterModule
    ? "Impressoras"
    : isNetworkModule
      ? "Equipamentos de rede"
      : deviceTypeFilter === "ups"
        ? "Nobreaks"
        : deviceTypeFilter === "server"
          ? "Servidores"
          : deviceTypeFilter === "facial"
            ? "Facial"
            : deviceTypeFilter === "thermostat"
              ? "Termostatos"
              : deviceTypeFilter === "other"
                ? "Outros dispositivos"
                : "Dispositivos";
  const moduleDescription = isPrinterModule
    ? "Acompanhe suprimentos e informações das impressoras cadastradas."
    : isNetworkModule
      ? "Acompanhe switches, roteadores e access points cadastrados."
      : deviceTypeFilter === "ups"
        ? "Acompanhe estado da bateria, autonomia, carga e energia dos nobreaks."
        : deviceTypeFilter === "server"
          ? "Acompanhe os servidores cadastrados no inventário SNMP."
          : deviceTypeFilter === "facial"
            ? "Acompanhe os dispositivos iDFace Facial cadastrados."
            : deviceTypeFilter === "thermostat"
              ? "Acompanhe temperatura e umidade coletadas dos termostatos."
              : deviceTypeFilter === "other"
                ? "Acompanhe equipamentos que ainda não possuem um módulo específico."
                : "Teste o SNMP antes de salvar e edite o equipamento quando a configuração mudar.";
  const newDeviceType =
    deviceTypeFilter === "printer"
      ? "printer"
      : deviceTypeFilter === "network"
        ? "network"
        : deviceTypeFilter === "ups"
          ? "ups"
          : deviceTypeFilter === "server"
            ? "server"
            : deviceTypeFilter === "facial"
              ? "facial"
              : deviceTypeFilter === "thermostat"
                ? "thermostat"
                : deviceTypeFilter === "other"
                  ? "other"
                  : "ups";
  const inventoryLabel = isPrinterModule ? "cadastradas" : "cadastrados";
  const refreshDevice = trpc.devices.refresh.useMutation({
    onSuccess: data => {
      toast.success(
        `Coleta concluída às ${new Date(data.checkedAt).toLocaleTimeString("pt-BR")}`
      );
      void query.refetch();
      void utils.devices.metrics.invalidate();
    },
    onError: error =>
      toast.error(error.message || "Falha ao consultar o dispositivo"),
  });
  const openFacialDoor = trpc.facial.openDoor.useMutation({
    onSuccess: () => toast.success("Comando Abrir Porta enviado ao iDFace"),
    onError: error =>
      toast.error(error.message || "Falha ao abrir a porta do iDFace"),
  });
  const openEdit = (device: (typeof devices)[number]) =>
    setDialog({
      id: device.id,
      form: {
        name: device.name,
        ipAddress: device.ipAddress,
        port: String(device.port),
        deviceType: device.deviceType,
        snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
        snmpCommunity: "public",
        snmpProfileMode: device.snmpProfileMode ?? "automatic",
        manualSnmpProfileKey: device.manualSnmpProfileKey ?? "",
        manufacturer: device.manufacturer ?? "",
        model: device.model ?? "",
        location: device.location ?? "",
        department: device.department ?? "",
        topologyRole: device.topologyRole ?? "automatic",
        ignoreAlerts: device.ignoreAlerts ?? false,
        monitoringIntervalSec: String(device.monitoringIntervalSec),
      },
    });
  return (
    <DashboardLayout>
      <div className="screen-only flex min-w-0 max-w-full flex-col gap-[var(--section-gap)] max-md:overflow-x-hidden">
        <PageHeader
          kicker={
            deviceTypeFilter === "all"
              ? "Inventário operacional"
              : "Módulo especializado"
          }
          title={moduleTitle}
          description={moduleDescription}
          actions={
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              {isNetworkModule && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => window.print()}
                  className="h-10 w-full rounded-xl sm:w-auto"
                >
                  <Printer className="mr-2 h-4 w-4" />
                  Imprimir relatório
                </Button>
              )}
              <Button
                onClick={() =>
                  setDialog({
                    form: {
                      ...blankForm(),
                      deviceType: newDeviceType,
                    },
                  })
                }
                className="h-10 w-full rounded-xl bg-primary px-4 text-white hover:bg-primary/90 sm:w-auto"
              >
                <Plus className="mr-2 h-4 w-4" />
                {deviceTypeFilter === "printer"
                  ? "Nova impressora"
                  : deviceTypeFilter === "ups"
                    ? "Novo nobreak"
                    : deviceTypeFilter === "server"
                      ? "Novo servidor"
                      : deviceTypeFilter === "facial"
                        ? "Novo iDFace Facial"
                        : deviceTypeFilter === "thermostat"
                          ? "Novo termostato"
                          : "Novo dispositivo"}
              </Button>
            </div>
          }
        />
        <div className="grid grid-cols-1 gap-2 rounded-2xl border border-border bg-card p-3 shadow-[0_8px_24px_rgba(28,46,49,0.03)] sm:flex sm:flex-wrap sm:items-center sm:gap-3 sm:p-4">
          <div className="relative min-w-0 flex-1 sm:w-auto">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchTerm}
              onChange={event => setSearchTerm(event.target.value)}
              placeholder="Pesquisar por IP ou descrição..."
              className="h-10 rounded-xl border-border pl-9"
              aria-label="Pesquisar dispositivos por IP ou descrição"
            />
          </div>
          <div className="relative min-w-0 flex-1 sm:w-auto sm:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={locatorTerm}
              onChange={event => setLocatorTerm(event.target.value)}
              placeholder="Onde está IP ou MAC?"
              className="h-10 rounded-xl border-[#bcd2cf] pl-9"
              aria-label="Localizar IP ou MAC na rede"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setSortDirection(current => (current === "asc" ? "desc" : "asc"))
            }
            className="h-10 w-full shrink-0 justify-center rounded-xl border-[#bcd2cf] text-primary sm:w-auto"
          >
            {sortDirection === "asc" ? (
              <ArrowDownAZ className="mr-2 h-4 w-4" />
            ) : (
              <ArrowUpAZ className="mr-2 h-4 w-4" />
            )}
            IP {sortDirection === "asc" ? "menor → maior" : "maior → menor"}
          </Button>
          {isNetworkModule && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setTrafficSort(current =>
                    current === "ip" ? "traffic" : "ip"
                  )
                }
                className={`h-10 w-full shrink-0 justify-center rounded-xl sm:w-auto ${trafficSort === "traffic" ? "border-primary bg-[#edf3f1] text-primary" : "border-border text-muted-foreground"}`}
                title="Ordena pelos maiores valores de taxa disponíveis; itens sem leitura ficam no fim"
              >
                <Gauge className="mr-2 h-4 w-4" />
                {trafficSort === "traffic"
                  ? "Ordenado por tráfego"
                  : "Ordenar por tráfego"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setTrafficFilter(current =>
                    current === "all" ? "alert" : "all"
                  )
                }
                className={`h-10 w-full shrink-0 justify-center rounded-xl sm:w-auto ${trafficFilter === "alert" ? "border-[#b94b42] bg-destructive/10 text-[#b94b42]" : "border-border text-muted-foreground"}`}
                title="Exibe somente equipamentos com taxa acima do limite configurado"
              >
                Alto tráfego
              </Button>
              <label className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-border px-3 text-xs text-muted-foreground sm:w-auto">
                Limite
                <Input
                  type="number"
                  min="0"
                  step="1"
                  value={trafficThreshold}
                  onChange={event => setTrafficThreshold(event.target.value)}
                  className="h-7 w-20 border-0 p-0 text-right font-mono text-xs shadow-none focus-visible:ring-0"
                  aria-label="Limite de alerta de tráfego em Mbps"
                />
                Mbps
              </label>
              <span
                className="flex items-center justify-center gap-1 text-xs text-muted-foreground sm:justify-start"
                title="A atualização é pausada quando a aba fica inativa"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${trafficQuery.isFetching ? "animate-spin text-primary" : ""}`}
                />
                {trafficQuery.isFetching
                  ? "Atualizando…"
                  : latestTrafficAt
                    ? `Amostra ${new Date(latestTrafficAt).toLocaleTimeString("pt-BR")}`
                    : "Aguardando amostra"}
              </span>
            </>
          )}
        </div>
        {locatorTerm.trim().length >= 2 && (
          <Card className="border-[#bcd2cf]">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Localizador de rede</CardTitle>
            </CardHeader>
            <CardContent>
              {locatorQuery.isFetching ? (
                <p className="text-sm text-muted-foreground">
                  Consultando ARP e tabelas MAC…
                </p>
              ) : (locatorQuery.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma correspondência encontrada ou MIB não suportada.
                </p>
              ) : (
                <div className="space-y-2">
                  {locatorQuery.data?.map((row, index) => (
                    <div
                      key={`${row.device}-${row.mac}-${index}`}
                      className="flex flex-wrap justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                    >
                      <span>
                        <b>{row.ip}</b> ·{" "}
                        <span className="font-mono">{row.mac}</span>
                      </span>
                      <span>
                        {row.device} · porta {row.port ?? "uplink/desconhecida"}{" "}
                        · {row.source}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}
        {isNetworkModule && (
          <p className="-mt-2 text-xs leading-5 text-muted-foreground">
            O alerta usa somente uma taxa de entrada/saída fornecida pela coleta
            SNMP. Ele aponta o equipamento e a interface; não identifica o
            processo, aplicativo ou arquivo transferido.
          </p>
        )}
        {isPrinterModule && (
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "online", "offline"] as const).map(filter => {
              const count =
                filter === "all"
                  ? searchedDevices.length
                  : searchedDevices.filter(device => device.status === filter)
                      .length;
              const label =
                filter === "all"
                  ? "Todas"
                  : filter === "online"
                    ? "Online"
                    : "Offline";
              return (
                <Button
                  key={filter}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setStatusFilter(filter)}
                  className={`rounded-full ${statusFilter === filter ? "border-primary bg-[#edf3f1] text-primary" : "border-border text-muted-foreground"}`}
                >
                  {label} <span className="ml-1 font-mono">{count}</span>
                </Button>
              );
            })}
          </div>
        )}
        <Card className="rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
          <CardHeader className="flex-row items-center justify-between border-b border-muted px-6 py-5">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                Inventário persistido
              </p>
              <CardTitle className="mt-2 flex items-center gap-2 text-lg text-foreground">
                <span>
                  {moduleTitle} {inventoryLabel}
                </span>
                <span className="inline-flex min-w-7 items-center justify-center rounded-full bg-[#edf3f1] px-2 py-0.5 font-mono text-sm font-normal text-primary">
                  {devices.length}
                </span>
              </CardTitle>
            </div>
            <Button
              variant="outline"
              size="icon"
              onClick={() => query.refetch()}
              className="h-9 w-9 rounded-lg border-border text-muted-foreground"
            >
              <RefreshCw
                className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`}
              />
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {deviceTypeFilter === "ups" && devices.length > 0 && (
              <div className="hidden gap-4 border-b border-muted bg-card px-4 py-3 font-mono md:px-7 text-[9px] font-bold uppercase tracking-[0.13em] text-muted-foreground md:grid md:grid-cols-[1.35fr_1fr_1.05fr_0.85fr_1fr_auto]">
                <span>Equipamento / local</span>
                <span>IP & protocolo</span>
                <span>Saúde / energia</span>
                <span>Bateria & autonomia</span>
                <span>Carga (load)</span>
                <span>Ações</span>
              </div>
            )}
            {deviceTypeFilter === "printer" && devices.length > 0 && (
              <div className="hidden gap-4 border-b border-muted bg-card px-4 py-3 font-mono md:px-7 text-[9px] font-bold uppercase tracking-[0.13em] text-muted-foreground md:grid md:grid-cols-[1.35fr_1fr_1.25fr_1.05fr_auto]">
                <span>Impressora / local</span>
                <span>IP & protocolo</span>
                <span>Suprimentos</span>
                <span>Saúde / contato</span>
                <span>Ações</span>
              </div>
            )}
            {deviceTypeFilter === "network" && devices.length > 0 && (
              <div className="hidden gap-4 border-b border-muted bg-card px-4 py-3 font-mono md:px-7 text-[9px] font-bold uppercase tracking-[0.13em] text-muted-foreground md:grid md:grid-cols-[1.35fr_1fr_1fr_0.9fr_1.15fr_auto]">
                <span>Equipamento / local</span>
                <span>IP & protocolo</span>
                <span>Sistema / uptime</span>
                <span>Portas ativas</span>
                <span>Tráfego atual (RX / TX)</span>
                <span>Ações</span>
              </div>
            )}
            {deviceTypeFilter === "thermostat" && devices.length > 0 && (
              <div className="hidden gap-4 border-b border-muted bg-card px-4 py-3 font-mono md:px-7 text-[9px] font-bold uppercase tracking-[0.13em] text-muted-foreground md:grid md:grid-cols-[1.35fr_1fr_1.15fr_auto]">
                <span>Termostato / local</span>
                <span>IP & protocolo</span>
                <span>Ambiente atual</span>
                <span>Ações</span>
              </div>
            )}
            {query.isLoading ? (
              <div className="px-6 py-14 text-center text-sm text-muted-foreground">
                Carregando dispositivos…
              </div>
            ) : devices.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-16 text-center">
                <ServerCog className="h-8 w-8 text-primary" />
                <p className="mt-4 text-sm font-semibold text-foreground">
                  O inventário está vazio
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  {isPrinterModule
                    ? "Cadastre uma impressora e aguarde a coleta da Printer-MIB."
                    : isNetworkModule
                      ? "Cadastre um switch, roteador ou access point para iniciar o monitoramento."
                      : `Adicione ${moduleTitle.toLowerCase()} e teste a resposta SNMP antes de salvar.`}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2 rounded-b-2xl bg-muted/30 p-2 sm:gap-3 sm:p-3">
                {devices.map(device => (
                  <DeviceRow
                    key={device.id}
                    device={device}
                    now={now}
                    focused={focusedDeviceId === device.id}
                    trafficSummary={trafficByDevice.get(device.id)}
                    trafficThresholdMbps={trafficThresholdMbps}
                    expanded={expandedId === device.id}
                    onToggle={() =>
                      setExpandedId(current =>
                        current === device.id ? null : device.id
                      )
                    }
                    onEdit={() => openEdit(device)}
                    onDelete={() => {
                      if (
                        window.confirm(
                          `Excluir o dispositivo “${device.name}” do inventário?`
                        )
                      ) {
                        remove.mutate({ id: device.id });
                      }
                    }}
                    onRefresh={() =>
                      refreshDevice.mutate({ deviceId: device.id })
                    }
                    onBackup={() => {
                      if (device.deviceType === "network") {
                        setBackupDialog({ id: device.id, name: device.name, type: device.deviceType });
                      }
                    }}
                    onOpenDoor={() => {
                      if (
                        window.confirm(
                          `Confirmar abertura da porta do dispositivo “${device.name}”?`
                        )
                      ) {
                        openFacialDoor.mutate({ deviceId: device.id });
                      }
                    }}
                    opening={
                      openFacialDoor.isPending &&
                      openFacialDoor.variables?.deviceId === device.id
                    }
                    refreshing={
                      refreshDevice.isPending &&
                      refreshDevice.variables?.deviceId === device.id
                    }
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <p className="mt-5 text-xs leading-5 text-muted-foreground">
          A comunidade SNMP fica protegida no backend e nunca é exibida na
          lista.
        </p>
      </div>
      {isNetworkModule && (
        <NetworkPrintReport
          devices={devices}
          trafficByDevice={trafficByDevice}
          generatedAt={new Date()}
        />
      )}
      {dialog && (
        <DeviceDialog
          state={dialog}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void utils.devices.list.invalidate();
            void utils.overview.summary.invalidate();
          }}
        />
      )}
    </DashboardLayout>
  );
}

function NetworkPrintReport({
  devices,
  trafficByDevice,
  generatedAt,
}: {
  devices: Array<{
    id: number;
    name: string;
    ipAddress: string;
    port: number;
    manufacturer: string | null;
    model: string | null;
    location: string | null;
    department: string | null;
    snmpVersion: string;
    status: string;
    lastCheckedAt: Date | string | null;
  }>;
  trafficByDevice: Map<number, TrafficSummary>;
  generatedAt: Date;
}) {
  return (
    <main className="network-print-report">
      <header className="mb-6 border-b-2 border-black pb-4">
        <h1 className="text-2xl font-bold">
          Relatório de equipamentos de rede
        </h1>
        <p className="mt-1 text-sm">
          SNMPWatch · Gerado em {generatedAt.toLocaleString("pt-BR")}
        </p>
        <p className="mt-2 text-xs">
          Inventário atual de switches, roteadores e access points monitorados.
        </p>
      </header>
      <section className="mb-6 grid grid-cols-4 gap-3 text-sm">
        <div className="border border-black p-2">
          <b>Total</b>
          <br />
          {devices.length}
        </div>
        <div className="border border-black p-2">
          <b>Online</b>
          <br />
          {devices.filter(device => device.status === "online").length}
        </div>
        <div className="border border-black p-2">
          <b>Offline</b>
          <br />
          {devices.filter(device => device.status === "offline").length}
        </div>
        <div className="border border-black p-2">
          <b>Com tráfego</b>
          <br />
          {
            devices.filter(device => trafficByDevice.get(device.id)?.hasRate)
              .length
          }
        </div>
      </section>
      <div className="space-y-6">
        {devices.map(device => (
          <NetworkPrintDevice
            key={device.id}
            device={device}
            traffic={trafficByDevice.get(device.id)}
          />
        ))}
      </div>
      <footer className="mt-8 border-t border-black pt-2 text-[10px]">
        Relatório gerado pelo SNMPWatch. Os valores representam a última coleta
        disponível no momento da impressão.
      </footer>
    </main>
  );
}

function NetworkPrintDevice({
  device,
  traffic,
}: {
  device: {
    id: number;
    name: string;
    ipAddress: string;
    port: number;
    manufacturer: string | null;
    model: string | null;
    location: string | null;
    department: string | null;
    snmpVersion: string;
    status: string;
    lastCheckedAt: Date | string | null;
  };
  traffic?: TrafficSummary;
}) {
  const metricsQuery = trpc.devices.metrics.useQuery({ deviceId: device.id });
  const metrics = metricsQuery.data ?? [];
  const byKey = new Map(metrics.map(metric => [metric.metricKey, metric]));
  const ports = new Map<
    string,
    {
      name: string;
      status: string;
      speed: string;
      errors: string;
      discards: string;
    }
  >();
  for (const metric of metrics) {
    const match = /^port_(\d+)_(.+)$/.exec(metric.metricKey);
    if (!match) continue;
    const [, index, field] = match;
    const port = ports.get(index) ?? {
      name: metric.label.split(" · ")[0] || `Interface ${index}`,
      status: "—",
      speed: "—",
      errors: "0",
      discards: "0",
    };
    const value =
      metric.valueNumeric !== null
        ? `${metric.valueNumeric}${metric.unit ? ` ${metric.unit}` : ""}`
        : metric.valueText || "—";
    if (field === "status") port.status = value;
    if (field === "speed") port.speed = value;
    if (field === "in_errors") port.errors = value;
    if (field === "out_discards") port.discards = value;
    ports.set(index, port);
  }
  const uptime =
    byKey.get("network_uptime")?.valueText || traffic?.uptimeText || "—";
  return (
    <section className="break-inside-avoid border border-black p-3">
      <div className="flex items-start justify-between gap-4 border-b border-black pb-2">
        <div>
          <h2 className="text-lg font-bold">{device.name}</h2>
          <p className="text-xs">
            {device.manufacturer || "Fabricante não informado"}
            {device.model ? ` · ${device.model}` : ""} ·{" "}
            {device.location || device.department || "Local não informado"}
          </p>
        </div>
        <div className="text-right text-xs">
          <b>{device.status.toUpperCase()}</b>
          <br />
          Última verificação:{" "}
          {device.lastCheckedAt
            ? new Date(device.lastCheckedAt).toLocaleString("pt-BR")
            : "—"}
        </div>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-3 text-xs">
        <p>
          <b>IP / porta</b>
          <br />
          {device.ipAddress}:{device.port}
        </p>
        <p>
          <b>Protocolo</b>
          <br />
          SNMP {device.snmpVersion}
        </p>
        <p>
          <b>Uptime</b>
          <br />
          {uptime}
        </p>
        <p>
          <b>Tráfego</b>
          <br />
          RX {formatRate(traffic?.rxBps ?? null)} · TX{" "}
          {formatRate(traffic?.txBps ?? null)}
        </p>
      </div>
      <table className="mt-3 w-full border-collapse text-[10px]">
        <thead>
          <tr className="border-y border-black text-left">
            <th className="p-1">Interface</th>
            <th className="p-1">Estado</th>
            <th className="p-1">Velocidade</th>
            <th className="p-1">Erros</th>
            <th className="p-1">Descartes</th>
          </tr>
        </thead>
        <tbody>
          {[...ports.entries()]
            .sort(([left], [right]) => Number(left) - Number(right))
            .map(([index, port]) => (
              <tr key={index} className="border-b border-gray-300">
                <td className="p-1 font-mono">{port.name}</td>
                <td className="p-1">{port.status}</td>
                <td className="p-1">{port.speed}</td>
                <td className="p-1">{port.errors}</td>
                <td className="p-1">{port.discards}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {ports.size === 0 && (
        <p className="mt-3 text-xs">
          Nenhuma interface registrada na última coleta.
        </p>
      )}
    </section>
  );
}

function DeviceRow({
  device,
  now,
  focused,
  trafficSummary,
  trafficThresholdMbps,
  expanded,
  onToggle,
  onEdit,
  onDelete,
  onRefresh,
  onBackup,
  onOpenDoor,
  opening,
  refreshing,
}: {
  device: {
    id: number;
    name: string;
    ipAddress: string;
    port: number;
    deviceType: string;
    manufacturer: string | null;
    model: string | null;
    location: string | null;
    department: string | null;
    snmpVersion: string;
    status: string;
    lastCheckedAt: Date | string | null;
    lastSeenAt: Date | string | null;
    offlineSince: Date | string | null;
    lastReachableAt: Date | string | null;
    ignoreAlerts: boolean;
  };
  now: number;
  focused: boolean;
  trafficSummary?: TrafficSummary;
  trafficThresholdMbps?: number;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRefresh: () => void;
  onBackup?: () => void;
  onOpenDoor: () => void;
  opening: boolean;
  refreshing: boolean;
}) {
  const isUps = device.deviceType === "ups";
  const isPrinter = device.deviceType === "printer";
  const isThermostat = device.deviceType === "thermostat";
  const isFacial = device.deviceType === "facial";
  const isNetworkDevice = ["network", "router", "access_point"].includes(
    device.deviceType
  );
  const metricsQuery = trpc.devices.metrics.useQuery(
    { deviceId: device.id },
    {
      enabled: true,
      refetchInterval: isThermostat ? 30_000 : false,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
    }
  );
  const metrics = metricsQuery.data ?? [];
  const snmpLatency = metrics.find(
    item => item.metricKey === "device_snmp_latency"
  )?.valueNumeric;
  const hasHighLatency =
    snmpLatency !== null && snmpLatency !== undefined && snmpLatency >= 500;
  const supplies = metrics.filter(item => item.category === "supplies");
  const trays = metrics.filter(item => item.category === "trays");
  const identification = metrics.filter(
    item => item.category === "identification"
  );
  const status = metrics.filter(item => item.category === "status");
  const battery = metrics.filter(item => item.category === "battery");
  const energy = metrics.filter(item => item.category === "energy");
  const system = metrics.filter(item => item.category === "system");
  const interfaces = metrics.filter(item => item.category === "interfaces");
  const mikrotikIdentity = metrics.filter(
    item => item.category === "mikrotik_identity"
  );
  const mikrotikHealth = metrics.filter(
    item => item.category === "mikrotik_health"
  );
  const mikrotikDhcp = metrics.filter(
    item => item.category === "mikrotik_dhcp"
  );
  const mikrotikQueues = metrics.filter(
    item => item.category === "mikrotik_queues"
  );
  const mikrotikNeighbors = metrics.filter(
    item => item.category === "mikrotik_neighbors"
  );
  const mikrotikInterfaceStats = metrics.filter(
    item => item.category === "mikrotik_interface_stats"
  );
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [tempHistoryOpen, setTempHistoryOpen] = useState(false);
  const [diagnosticOpen, setDiagnosticOpen] = useState(false);
  const [diagnosticOutput, setDiagnosticOutput] = useState("");
  const diagnostic = trpc.devices.diagnostic.useMutation({
    onSuccess: result => setDiagnosticOutput(result.output),
    onError: error => setDiagnosticOutput(`Falha: ${error.message}`),
  });
  const runDiagnostic = (kind: "ping" | "traceroute" | "mtr") => {
    setDiagnosticOutput("Executando no servidor…");
    diagnostic.mutate({ deviceId: device.id, kind });
  };

  return (
    <div
      id={`device-${device.id}`}
      data-device-id={device.id}
      className={`relative min-w-0 rounded-xl border px-3 py-3 transition-all duration-500 sm:px-4 sm:py-4 md:px-4 md:py-4 ${focused ? "z-10 border-[#d6a63d] bg-[#fff8df] ring-2 ring-[#d6a63d] shadow-[0_0_0_6px_rgba(214,166,61,0.18),0_16px_34px_rgba(166,111,20,0.22)] motion-safe:animate-pulse dark:bg-[#3a301d]" : "border-border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.05)]"}`}
    >
      {/* Em telas menores os badges ficam no fluxo (própria linha acima do
          nome), evitando cobrir a descrição; em md+ voltam a ser absolutos
          nos cantos do card (wrapper com display:contents não gera caixa). */}
      {(snmpLatency !== null && snmpLatency !== undefined) ||
      device.ignoreAlerts ? (
        <div className="mb-2 flex flex-wrap items-center gap-2 md:contents">
          {snmpLatency !== null && snmpLatency !== undefined && (
            <div
              className="relative flex w-fit items-center gap-1.5 rounded-full bg-card/95 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shadow-sm ring-1 ring-border md:absolute md:left-3 md:top-3 md:z-20"
              title={`Latência SNMP: ${Math.round(snmpLatency)} ms`}
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${hasHighLatency ? "bg-[#eab308] shadow-[0_0_0_3px_rgba(234,179,8,0.2)]" : "bg-[#4c9a62]"}`}
                aria-label={
                  hasHighLatency
                    ? "Latência SNMP elevada"
                    : "Latência SNMP normal"
                }
              />
              <span>SNMP {Math.round(snmpLatency)} ms</span>
            </div>
          )}
          {device.ignoreAlerts && (
            <Badge
              variant="outline"
              className="relative w-fit gap-1 border-amber-300 bg-amber-50 text-[10px] font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 md:absolute md:right-4 md:top-3 md:z-20"
              title="Alertas ignorados para este dispositivo"
            >
              <BellOff className="h-3 w-3" />
              Alertas ignorados
            </Badge>
          )}
        </div>
      ) : null}
      {isUps ? (
        <UpsSummaryRow
          device={device}
          now={now}
          metrics={metrics}
          loading={metricsQuery.isLoading}
          expanded={false}
          onToggle={() => setMetricsOpen(true)}
          onDiagnostic={() => {
            setDiagnosticOpen(true);
            setDiagnosticOutput("");
          }}
          onEdit={onEdit}
          onDelete={onDelete}
          onRefresh={onRefresh}
          refreshing={refreshing}
        />
      ) : isPrinter ? (
        <PrinterSummaryRow
          device={device}
          now={now}
          supplies={supplies}
          trays={trays}
          expanded={false}
          onToggle={() => setMetricsOpen(true)}
          onDiagnostic={() => {
            setDiagnosticOpen(true);
            setDiagnosticOutput("");
          }}
          onEdit={onEdit}
          onDelete={onDelete}
          onRefresh={onRefresh}
          refreshing={refreshing}
        />
      ) : isNetworkDevice ? (
        <NetworkSummaryRow
          device={device}
          now={now}
          trafficSummary={trafficSummary}
          trafficThresholdMbps={trafficThresholdMbps ?? 100}
          metrics={metrics}
          expanded={false}
          onToggle={() => setMetricsOpen(true)}
          onDiagnostic={() => {
            setDiagnosticOpen(true);
            setDiagnosticOutput("");
          }}
          onEdit={onEdit}
          onDelete={onDelete}
          onRefresh={onRefresh}
          refreshing={refreshing}
        />
      ) : isThermostat ? (
        <ThermostatSummaryRow
          device={device}
          now={now}
          metrics={metrics}
          loading={metricsQuery.isLoading}
          onToggle={() => setMetricsOpen(true)}
          onDiagnostic={() => {
            setDiagnosticOpen(true);
            setDiagnosticOutput("");
          }}
          onEdit={onEdit}
          onDelete={onDelete}
          onRefresh={onRefresh}
          onTemperatureHistory={() => setTempHistoryOpen(true)}
          refreshing={refreshing}
        />
      ) : (
        <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto] md:items-center md:gap-4">
          <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f0f3f0] text-primary">
              <RadioTower className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {device.name}
              </p>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {device.manufacturer || "Fabricante não informado"}
                {device.model ? ` · ${device.model}` : ""}
              </p>
            </div>
          </div>
          <div>
            <DeviceIpLink ipAddress={device.ipAddress} port={device.port} />
            <p className="mt-1 text-xs text-muted-foreground">
              SNMP {device.snmpVersion}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Tipo</p>
            <p className="mt-1 text-sm text-foreground">
              {typeLabels[device.deviceType] || "Dispositivo"}
            </p>
          </div>
          <div className="flex flex-col items-start gap-1">
            <StatusBadge
              status={device.status}
              snmpUnreachable={isSnmpUnreachable(device, now)}
            />
            <OfflineSinceLabel device={device} now={now} />
          </div>
          <CompactActionColumn
            device={device}
            onDiagnostic={() => {
              setDiagnosticOpen(true);
              setDiagnosticOutput("");
            }}
            onMetrics={onToggle}
            onRefresh={onRefresh}
            onEdit={onEdit}
            onDelete={onDelete}
            onOpenDoor={onOpenDoor}
            opening={opening}
            refreshing={refreshing}
          />
        </div>
      )}
      {isThermostat && (
        <TemperatureHistoryModal
          deviceId={device.id}
          deviceName={device.name}
          deviceIp={device.ipAddress}
          open={tempHistoryOpen}
          onOpenChange={setTempHistoryOpen}
        />
      )}
      <Dialog open={metricsOpen} onOpenChange={setMetricsOpen}>
        <DialogContent className="h-[92vh] max-h-[92vh] w-[96vw] max-w-[96vw] sm:max-w-[96vw] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Métricas · {device.name}</DialogTitle>
            <DialogDescription>
              Informações da última coleta disponível para {device.ipAddress}.
            </DialogDescription>
          </DialogHeader>
          {isNetworkDevice && (
            <ExecutiveNetworkSummary device={device} metrics={metrics} />
          )}
          <div className="rounded-xl border border-border bg-card p-3">
            {metricsQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">
                Carregando métricas do{" "}
                {isUps
                  ? "nobreak"
                  : isNetworkDevice
                    ? "equipamento de rede"
                    : "dispositivo"}
                …
              </p>
            ) : metrics.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Nenhuma métrica registrada ainda. Aguarde o próximo ciclo de
                  polling.
                </p>
                {isNetworkDevice && (
                  <NetworkInterfaceMetrics deviceId={device.id} metrics={[]} />
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {isUps ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <MetricGroup title="Identificação" columns="two">
                        {identification.map(item => (
                          <MetricTile key={item.metricKey} metric={item} />
                        ))}
                      </MetricGroup>
                      <MetricGroup title="Estado" columns="two">
                        {status.map(item => (
                          <MetricTile key={item.metricKey} metric={item} />
                        ))}
                      </MetricGroup>
                    </div>
                    <MetricGroup title="Bateria" columns="three">
                      {battery.map(item => (
                        <MetricTile
                          key={item.metricKey}
                          metric={item}
                          percent={item.metricKey === "ups_charge"}
                        />
                      ))}
                    </MetricGroup>
                    <MetricGroup title="Energia de saída" columns="five">
                      {energy.map(item => (
                        <MetricTile
                          key={item.metricKey}
                          metric={item}
                          percent={item.metricKey === "ups_output_load"}
                        />
                      ))}
                    </MetricGroup>
                  </>
                ) : isNetworkDevice ? (
                  <>
                    <MetricGroup title="Sistema" columns="two">
                      {system.map(item => (
                        <MetricTile key={item.metricKey} metric={item} />
                      ))}
                    </MetricGroup>
                    {mikrotikIdentity.length > 0 && (
                      <MetricGroup
                        title="MikroTik · identificação"
                        columns="three"
                      >
                        {mikrotikIdentity.map(item => (
                          <MetricTile key={item.metricKey} metric={item} />
                        ))}
                      </MetricGroup>
                    )}
                    {mikrotikHealth.length > 0 && (
                      <MetricGroup
                        title="MikroTik · saúde e energia"
                        columns="four"
                      >
                        {mikrotikHealth.map(item => (
                          <MetricTile key={item.metricKey} metric={item} />
                        ))}
                      </MetricGroup>
                    )}
                    {mikrotikDhcp.length > 0 && (
                      <MetricGroup title="MikroTik · DHCP" columns="two">
                        {mikrotikDhcp.map(item => (
                          <MetricTile key={item.metricKey} metric={item} />
                        ))}
                      </MetricGroup>
                    )}
                    {mikrotikNeighbors.length > 0 && (
                      <MetricGroup
                        title="MikroTik · vizinhos"
                        columns="three"
                        defaultOpen={false}
                      >
                        <MetricEntityGroups
                          metrics={mikrotikNeighbors}
                          prefix="mikrotik_neighbor"
                          emptyLabel="Vizinho"
                          preferNetworkIdentity
                        />
                      </MetricGroup>
                    )}
                    {mikrotikQueues.length > 0 && (
                      <MetricGroup
                        title="MikroTik · filas"
                        columns="four"
                        defaultOpen={false}
                      >
                        <MetricEntityGroups
                          metrics={mikrotikQueues}
                          prefix="mikrotik_(?:simple_queue|queue_tree)"
                          emptyLabel="Fila"
                        />
                      </MetricGroup>
                    )}
                    {mikrotikInterfaceStats.length > 0 && (
                      <MetricGroup
                        title="MikroTik · estatísticas de interfaces"
                        columns="four"
                        defaultOpen={false}
                      >
                        <MetricEntityGroups
                          metrics={mikrotikInterfaceStats}
                          prefix="mikrotik_interface_stats"
                          emptyLabel="Interface"
                        />
                      </MetricGroup>
                    )}
                    <NetworkInterfaceMetrics
                      deviceId={device.id}
                      metrics={[
                        ...interfaces,
                        ...metrics.filter(item => item.category === "traffic"),
                      ]}
                    />
                  </>
                ) : (
                  <>
                    <MetricGroup title="Suprimentos" columns="five">
                      {supplies.map(item => (
                        <MetricTile
                          key={item.metricKey}
                          metric={item}
                          percent
                        />
                      ))}
                    </MetricGroup>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <MetricGroup title="Identificação" columns="two">
                        {identification.map(item => (
                          <MetricTile key={item.metricKey} metric={item} />
                        ))}
                      </MetricGroup>
                      <MetricGroup title="Estado e papel" columns="two">
                        {status.map(item => (
                          <MetricTile key={item.metricKey} metric={item} />
                        ))}
                      </MetricGroup>
                    </div>
                    {trays.length > 0 && (
                      <MetricGroup title="Bandejas" columns="two">
                        {normalizeTrays(trays).map(tray => (
                          <TrayCard key={tray.index} tray={tray} />
                        ))}
                      </MetricGroup>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={diagnosticOpen} onOpenChange={setDiagnosticOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Action Center · {device.name}</DialogTitle>
            <DialogDescription>
              Testes executados no servidor SNMPWatch contra {device.ipAddress}.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => runDiagnostic("ping")}
              disabled={diagnostic.isPending}
            >
              <Activity className="mr-2 h-4 w-4" />
              Ping
            </Button>
            <Button
              onClick={() => runDiagnostic("traceroute")}
              disabled={diagnostic.isPending}
              variant="outline"
            >
              <Route className="mr-2 h-4 w-4" />
              Traceroute
            </Button>
            <Button
              onClick={() => runDiagnostic("mtr")}
              disabled={diagnostic.isPending}
              variant="outline"
            >
              <TestTube2 className="mr-2 h-4 w-4" />
              MTR
            </Button>
          </div>
          <pre className="max-h-80 overflow-auto rounded-lg bg-[#182225] p-4 text-xs text-[#d7e8e4]">
            {diagnosticOutput || "Escolha um teste para iniciar."}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ThermostatSummaryRow({
  device,
  now,
  metrics,
  loading,
  onToggle,
  onDiagnostic,
  onEdit,
  onDelete,
  onRefresh,
  onTemperatureHistory,
  refreshing,
}: {
  device: {
    name: string;
    ipAddress: string;
    port: number;
    manufacturer: string | null;
    model: string | null;
    location: string | null;
    department: string | null;
    snmpVersion: string;
    status: string;
    offlineSince: Date | string | null;
    lastReachableAt: Date | string | null;
  };
  now: number;
  metrics: Array<{
    category: string;
    metricKey: string;
    label: string;
    valueNumeric: number | null;
    valueText: string | null;
    unit: string | null;
  }>;
  loading: boolean;
  onToggle: () => void;
  onDiagnostic: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRefresh: () => void;
  onTemperatureHistory: () => void;
  refreshing: boolean;
}) {
  const environment = metrics.filter(item => item.category === "environment");
  const temperature = environment.find(item =>
    /temperature|temperatura/i.test(`${item.metricKey} ${item.label}`)
  );
  const humidity = environment.find(item =>
    /humidity|umidade/i.test(`${item.metricKey} ${item.label}`)
  );
  const dewPoint = environment.find(item =>
    /dew.*point|orvalho/i.test(`${item.metricKey} ${item.label}`)
  );
  const formatValue = (metric: typeof temperature) => {
    if (!metric) return "Aguardando leitura";
    if (metric.valueNumeric !== null)
      return `${Number(metric.valueNumeric.toFixed(2))}${metric.unit ?? ""}`;
    return metric.valueText || "Aguardando leitura";
  };
  const location =
    device.location || device.department || "Local não informado";
  return (
    <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-[1.35fr_1fr_1.15fr_auto] md:items-center md:gap-4">
      <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
          <Thermometer className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold leading-5 text-foreground">
            {device.name}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {location}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {device.manufacturer || "DCM Tecnologia"}
            {device.model ? ` · ${device.model}` : " · Termostato"}
          </p>
        </div>
      </div>
      <div>
        <DeviceIpLink ipAddress={device.ipAddress} port={device.port} />
        <p className="mt-1 text-xs text-muted-foreground">
          SNMP {device.snmpVersion}
        </p>
        <div className="mt-1 flex flex-col items-start gap-1">
          <StatusBadge
            status={device.status}
            snmpUnreachable={isSnmpUnreachable(device, now)}
          />
          <OfflineSinceLabel device={device} now={now} />
        </div>
      </div>
      <div className="col-span-2 grid grid-cols-2 gap-2 md:col-span-1 md:grid-cols-3">
        <div className="rounded-xl border border-border bg-[#fbfcfa] px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Temperatura
          </p>
          <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-foreground">
            <Thermometer className="h-3.5 w-3.5 text-primary" />
            {loading ? "…" : formatValue(temperature)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-[#fbfcfa] px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Umidade
          </p>
          <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-foreground">
            <Droplets className="h-3.5 w-3.5 text-primary" />
            {loading ? "…" : formatValue(humidity)}
          </p>
        </div>
        <div className="col-span-2 rounded-xl border border-border bg-[#fbfcfa] px-3 py-2 md:col-span-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Ponto de orvalho
          </p>
          <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-foreground">
            <Droplets className="h-3.5 w-3.5 text-primary" />
            {loading ? "…" : formatValue(dewPoint)}
          </p>
        </div>
      </div>
      <CompactActionColumn
        device={device}
        onDiagnostic={onDiagnostic}
        onMetrics={onToggle}
        onRefresh={onRefresh}
        onEdit={onEdit}
        onDelete={onDelete}
        onTemperatureHistory={onTemperatureHistory}
        refreshing={refreshing}
      />
    </div>
  );
}

function NetworkSummaryRow({
  device,
  now,
  trafficSummary,
  trafficThresholdMbps,
  metrics,
  expanded,
  onToggle,
  onDiagnostic,
  onEdit,
  onDelete,
  onRefresh,
  refreshing,
}: {
  device: {
    name: string;
    ipAddress: string;
    port: number;
    manufacturer: string | null;
    model: string | null;
    location: string | null;
    department: string | null;
    snmpVersion: string;
    status: string;
    offlineSince: Date | string | null;
    lastReachableAt: Date | string | null;
  };
  now: number;
  trafficSummary?: TrafficSummary;
  trafficThresholdMbps: number;
  metrics: Array<{
    metricKey: string;
    valueNumeric: number | null;
    valueText: string | null;
    unit: string | null;
  }>;
  expanded: boolean;
  onToggle: () => void;
  onDiagnostic: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const byKey = new Map(metrics.map(metric => [metric.metricKey, metric]));
  const uptime =
    byKey.get("network_uptime")?.valueText ||
    trafficSummary?.uptimeText ||
    "Sem leitura";
  const total =
    byKey.get("network_interfaces_total")?.valueNumeric ??
    trafficSummary?.interfacesTotal;
  const active =
    byKey.get("network_interfaces_up")?.valueNumeric ??
    trafficSummary?.interfacesUp;
  const location =
    device.location || device.department || "Local não informado";
  const generalState = getNetworkHealthState(
    metrics,
    device.status
  ).generalState;
  return (
    <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-[1.35fr_1fr_1fr_0.9fr_1.15fr_auto] md:items-center md:gap-4">
      <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0f3f0] text-primary">
          <RadioTower className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold leading-5 text-foreground">
            {device.name}
          </p>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" /> {location}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {device.manufacturer || "Fabricante não informado"}
            {device.model ? ` · ${device.model}` : ""}
          </p>
        </div>
      </div>
      <div>
        <DeviceIpLink ipAddress={device.ipAddress} port={device.port} />
        <p className="mt-1 text-xs text-muted-foreground">
          SNMP {device.snmpVersion}
        </p>
      </div>
      <div>
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Sistema / uptime
        </p>
        <p
          className="line-clamp-2 break-words text-xs font-semibold leading-4 text-foreground md:line-clamp-none md:text-sm md:leading-normal"
          title={uptime}
        >
          {uptime}
        </p>
        <details className="mt-1 text-[10px] leading-4 text-muted-foreground md:hidden">
          <summary className="cursor-pointer">Ver texto completo</summary>
          <p className="mt-1 break-words">{uptime}</p>
        </details>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <span
            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.08em] ${networkHealthStateClass(generalState)}`}
          >
            {generalState}
          </span>
          <StatusBadge
            status={device.status}
            snmpUnreachable={isSnmpUnreachable(device, now)}
          />
          <OfflineSinceLabel device={device} now={now} />
        </div>
      </div>
      <div className="min-w-0">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Portas ativas
        </p>
        <p className="text-sm font-semibold text-foreground">
          {active === undefined ? "—" : `${active}/${total ?? "—"}`}{" "}
          <span className="font-normal text-muted-foreground">UP</span>
        </p>
      </div>
      <div
        title="O SNMP associa a taxa ao equipamento e à interface. Não identifica o processo, aplicativo ou arquivo transferido."
        className={
          trafficSummary?.hasRate &&
          isTrafficAlert(trafficSummary, trafficThresholdMbps)
            ? "min-w-0 rounded-lg border border-[#f0c4c0] bg-destructive/10 px-2 py-1.5"
            : "min-w-0"
        }
      >
        <p className="mb-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
          Tráfego atual
        </p>
        {trafficSummary?.hasRate ? (
          <>
            <p
              className={`flex flex-wrap items-center gap-x-1 text-xs font-medium leading-5 ${isTrafficAlert(trafficSummary, trafficThresholdMbps) ? "text-[#b94b42]" : "text-foreground"}`}
            >
              <span className="whitespace-nowrap text-primary">
                ↓ {formatRate(trafficSummary.rxBps)}
              </span>
              <span className="text-muted-foreground">|</span>
              <span className="whitespace-nowrap text-[#a76c16]">
                ↑ {formatRate(trafficSummary.txBps)}
              </span>
            </p>
            <p className="mt-1 line-clamp-2 break-words text-[10px] leading-4 text-muted-foreground md:line-clamp-none">
              <span className="font-medium">Maior:</span>{" "}
              {trafficSummary.interfaceName || "interface não identificada"} ·
              pico {formatRate(trafficSummary.peakBps)}
              {trafficSummary.peakUtilization !== null &&
              trafficSummary.peakUtilization !== undefined
                ? ` · mais cheia: ${trafficSummary.peakUtilizationInterface ?? "porta"} ${trafficSummary.peakUtilization.toFixed(0)}%`
                : ""}
              {isTrafficAlert(trafficSummary, trafficThresholdMbps)
                ? " · acima do limite"
                : ""}
            </p>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Aguardando próxima amostra
          </p>
        )}
      </div>
      <CompactActionColumn
        device={device}
        onDiagnostic={onDiagnostic}
        onMetrics={onToggle}
        onRefresh={onRefresh}
        onEdit={onEdit}
        onDelete={onDelete}
        refreshing={refreshing}
      />
    </div>
  );
}

function PrinterSummaryRow({
  device,
  now,
  supplies,
  trays,
  expanded,
  onToggle,
  onDiagnostic,
  onEdit,
  onDelete,
  onRefresh,
  refreshing,
}: {
  device: {
    name: string;
    ipAddress: string;
    port: number;
    manufacturer: string | null;
    model: string | null;
    location: string | null;
    department: string | null;
    snmpVersion: string;
    status: string;
    lastCheckedAt: Date | string | null;
    lastSeenAt: Date | string | null;
    offlineSince: Date | string | null;
    lastReachableAt: Date | string | null;
  };
  now: number;
  supplies: Array<{
    metricKey: string;
    label: string;
    valueNumeric: number | null;
    valueText: string | null;
    unit: string | null;
  }>;
  trays: Array<{
    metricKey: string;
    label: string;
    valueNumeric: number | null;
    valueText: string | null;
    unit: string | null;
  }>;
  expanded: boolean;
  onToggle: () => void;
  onDiagnostic: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const visibleSupplies = supplies
    .filter(item => item.valueNumeric !== null)
    .sort((left, right) => (left.valueNumeric ?? 0) - (right.valueNumeric ?? 0))
    .slice(0, 3);
  const visibleTrays = trays
    .filter(item => item.valueNumeric !== null)
    .slice(0, 2);
  const location =
    device.location || device.department || "Local não informado";
  const formatContact = () => {
    if (device.status === "offline") {
      // Downtime real (início do período offline), não a última tentativa.
      const downtimeMs = offlineDurationMs(device, now);
      if (downtimeMs !== null)
        return isSnmpUnreachable(device, now)
          ? `SNMP indisponível há ${formatDowntime(downtimeMs)}`
          : `Offline há ${formatDowntime(downtimeMs)}`;
      return device.lastCheckedAt
        ? "Offline (início não registrado)"
        : "Sem contato registrado";
    }
    if (!device.lastCheckedAt) return "Sem contato registrado";
    const date = new Date(device.lastCheckedAt);
    if (Number.isNaN(date.getTime())) return "Último contato não informado";
    return `Último contato às ${date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  };
  const supplyTone = (value: number) =>
    value <= 10
      ? "border-[#f0c4c0] bg-destructive/10 text-[#b94b42]"
      : value <= 25
        ? "border-[#ead59a] bg-[#fff9e8] text-[#a46b00]"
        : "border-[#b8ddc1] bg-[#edf8ef] text-[#2d7a45]";
  const supplyDotColor = (label: string) => {
    const normalized = translatePrinterText(label).toLocaleLowerCase();
    if (normalized.includes("preto") || normalized.includes("black"))
      return "#1f2933";
    if (normalized.includes("amarelo") || normalized.includes("yellow"))
      return "#ca8a04";
    if (normalized.includes("ciano") || normalized.includes("cyan"))
      return "#0891b2";
    if (normalized.includes("magenta")) return "#c026d3";
    if (normalized.includes("tinta") || normalized.includes("toner"))
      return "#64748b";
    return "#94a3b8";
  };
  const supplyStatus =
    visibleSupplies.length === 0
      ? null
      : visibleSupplies.some(item => (item.valueNumeric ?? 0) <= 10)
        ? "Crítico"
        : visibleSupplies.some(item => (item.valueNumeric ?? 0) <= 25)
          ? "Atenção"
          : "OK";

  return (
    <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-[1.35fr_1fr_1.25fr_1.05fr_auto] md:items-center md:gap-4">
      <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0f3f0] text-primary">
          <RadioTower className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold leading-5 text-foreground">
            {device.name}
          </p>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" /> {location}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {device.model || device.manufacturer || "Modelo não informado"}
          </p>
        </div>
      </div>
      <div>
        <DeviceIpLink ipAddress={device.ipAddress} port={device.port} />
        <p className="mt-1 text-xs text-muted-foreground">
          SNMP {device.snmpVersion}
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {formatContact()}
        </p>
      </div>
      <div>
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Suprimentos
        </p>
        {visibleSupplies.length > 0 ? (
          <div className="flex items-center gap-2">
            <div
              className="flex items-center gap-1"
              aria-label="Status dos toners"
            >
              {visibleSupplies.map(item => (
                <span
                  key={item.metricKey}
                  title={`${translatePrinterText(item.label)}: ${item.valueNumeric}${item.unit === "%" ? "%" : item.unit ? ` ${item.unit}` : ""}`}
                  className="toner-ponto h-3.5 w-3.5 rounded-full border border-white shadow-sm ring-1 ring-border"
                  style={{ backgroundColor: supplyDotColor(item.label) }}
                >
                  <span className="sr-only">
                    {translatePrinterText(item.label)}
                  </span>
                </span>
              ))}
            </div>
            <span
              className={`toner-text text-xs font-semibold ${supplyStatus === "Crítico" ? "text-[#b94b42]" : supplyStatus === "Atenção" ? "text-[#a46b00]" : "text-[#2d7a45]"}`}
            >
              {supplyStatus}
            </span>
            {supplies.length > visibleSupplies.length && (
              <span className="self-center text-[11px] text-muted-foreground">
                +{supplies.length - visibleSupplies.length}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">
            Sem leitura de suprimentos
          </span>
        )}
        {visibleTrays.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {visibleTrays.map(item => (
              <span
                key={item.metricKey}
                title={translatePrinterText(item.label)}
                className="rounded-full border border-border bg-muted px-2 py-1 text-[11px] font-medium text-foreground"
              >
                Papel {item.valueNumeric} {item.unit || "folhas"}
              </span>
            ))}
          </div>
        )}
        {device.status === "offline" && (
          <p className="mt-1 text-xs font-medium text-[#b94b42]">
            Atenção: equipamento offline
          </p>
        )}
      </div>
      <div>
        <StatusBadge
          status={device.status}
          snmpUnreachable={isSnmpUnreachable(device, now)}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          {device.status === "offline" ? formatContact() : "SNMP respondendo"}
        </p>
      </div>
      <CompactActionColumn
        device={device}
        onDiagnostic={onDiagnostic}
        onMetrics={onToggle}
        onRefresh={onRefresh}
        onEdit={onEdit}
        onDelete={onDelete}
        refreshing={refreshing}
      />
    </div>
  );
}

function UpsSummaryRow({
  device,
  now,
  metrics,
  loading,
  expanded,
  onToggle,
  onDiagnostic,
  onEdit,
  onDelete,
  onRefresh,
  refreshing,
}: {
  device: {
    name: string;
    ipAddress: string;
    port: number;
    manufacturer: string | null;
    model: string | null;
    location: string | null;
    department: string | null;
    snmpVersion: string;
    status: string;
    offlineSince: Date | string | null;
    lastReachableAt: Date | string | null;
  };
  now: number;
  metrics: Array<{
    metricKey: string;
    valueNumeric: number | null;
    valueText: string | null;
    unit: string | null;
  }>;
  loading: boolean;
  expanded: boolean;
  onToggle: () => void;
  onDiagnostic: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const byKey = new Map(metrics.map(metric => [metric.metricKey, metric]));
  const source = byKey.get("ups_output_source")?.valueText;
  const battery = byKey.get("ups_charge")?.valueNumeric;
  const runtime = byKey.get("ups_runtime")?.valueNumeric;
  const load = byKey.get("ups_output_load")?.valueNumeric;
  const onBattery = source === "Bateria" || source === "Em bateria";
  const lowBattery = battery !== undefined && battery !== null && battery <= 20;
  const sourceLabel = source || (loading ? "Carregando…" : "Sem leitura");
  const sourceTone = lowBattery
    ? "red"
    : onBattery
      ? "amber"
      : source === "Rede elétrica"
        ? "green"
        : "muted";
  const toneClasses = {
    green: "border-[#b8ddc1] bg-[#edf8ef] text-[#2d7a45]",
    amber: "border-[#ead59a] bg-[#fff9e8] text-[#a46b00]",
    red: "border-[#f0c4c0] bg-destructive/10 text-[#b94b42]",
    muted: "border-border bg-[#f4f5f3] text-muted-foreground",
  }[sourceTone];
  const displayNumber = (value: number | null | undefined) =>
    value === null || value === undefined ? "—" : `${value}`;
  const location =
    device.location || device.department || "Local não informado";

  return (
    <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-[1.35fr_1fr_1.05fr_0.85fr_1fr_auto] md:items-center md:gap-4">
      <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0f3f0] text-primary">
          <BatteryCharging className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold leading-5 text-foreground">
            {device.name}
          </p>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" />
            {location}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {device.manufacturer || "Fabricante não informado"}
            {device.model ? ` · ${device.model}` : ""}
          </p>
        </div>
      </div>
      <div>
        <DeviceIpLink ipAddress={device.ipAddress} port={device.port} />
        <p className="mt-1 text-xs text-muted-foreground">
          SNMP {device.snmpVersion}
        </p>
      </div>
      <div>
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Saúde / energia
        </p>
        <div
          className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${toneClasses}`}
        >
          {sourceLabel}
        </div>
        <div className="mt-1 flex flex-col items-start gap-1">
          <StatusBadge
            status={device.status}
            snmpUnreachable={isSnmpUnreachable(device, now)}
          />
          <OfflineSinceLabel device={device} now={now} />
        </div>
      </div>
      <div>
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Bateria & autonomia
        </p>
        <p
          className={`text-sm font-semibold ${lowBattery ? "text-[#b94b42]" : "text-foreground"}`}
        >
          {lowBattery ? "🔴" : "🟢"} {displayNumber(battery)}%
          <span className="font-normal text-muted-foreground">
            {runtime === null || runtime === undefined
              ? ""
              : ` (${runtime} min)`}
          </span>
        </p>
      </div>
      <div>
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Carga (load)
        </p>
        <p className="text-sm font-semibold text-foreground">
          <Gauge className="mr-1 inline h-4 w-4 text-primary" />
          {displayNumber(load)}%
        </p>
      </div>
      <CompactActionColumn
        device={device}
        onDiagnostic={onDiagnostic}
        onMetrics={onToggle}
        onRefresh={onRefresh}
        onEdit={onEdit}
        onDelete={onDelete}
        refreshing={refreshing}
      />
    </div>
  );
}

function NetworkInterfaceMetrics({
  deviceId,
  metrics,
}: {
  deviceId: number;
  metrics: Array<{
    metricKey: string;
    label: string;
    valueNumeric: number | null;
    valueText: string | null;
    unit: string | null;
  }>;
}) {
  const investigate = trpc.devices.investigateInterface.useMutation({
    onSuccess: result =>
      toast.success(
        `Investigação ifIndex ${result.ifIndex}: ${result.diagnosis.problem}`
      ),
    onError: error => toast.error(error.message),
  });
  type PortMetric = (typeof metrics)[number];
  const ports = new Map<
    string,
    { name: string; description: string; metrics: Map<string, PortMetric> }
  >();
  for (const metric of metrics) {
    const match = /^port_(\d+)_(.+)$/.exec(metric.metricKey);
    if (!match) continue;
    const [, index, field] = match;
    const name = metric.label.split(" · ")[0] || `Interface ${index}`;
    const port = ports.get(index) ?? {
      name,
      description: "—",
      metrics: new Map(),
    };
    if (field === "alias") port.description = metric.valueText || "—";
    port.metrics.set(field, metric);
    ports.set(index, port);
  }
  const fieldLabels: Record<string, string> = {
    status: "Estado",
    speed: "Velocidade",
    in_rate: "RX",
    out_rate: "TX",
    in_errors: "Erros de entrada",
    out_discards: "Descartes de saída",
  };
  const fieldOrder = [
    "status",
    "speed",
    "in_rate",
    "out_rate",
    "in_errors",
    "out_discards",
  ];
  const groupedPorts = [...ports.entries()].sort(
    ([left], [right]) => Number(left) - Number(right)
  );

  const formatMetricValue = (metric?: PortMetric) => {
    if (!metric) return "—";
    if (metric.valueNumeric !== null) {
      return `${metric.valueNumeric}${metric.unit ? ` ${metric.unit}` : ""}`;
    }
    return translatePrinterText(metric.valueText || "Não informado");
  };

  const statusTone = (metric?: PortMetric) => {
    const value =
      `${metric?.valueText ?? ""} ${metric?.valueNumeric ?? ""}`.toLowerCase();
    if (/up|ativo|online|operacional|1/.test(value)) return "text-[#2d7a45]";
    if (/down|inativo|offline|falha|0/.test(value)) return "text-[#b94b42]";
    return "text-muted-foreground";
  };

  return (
    <div className="space-y-3">
      <MetricGroup title="Interfaces" columns="two">
        <div className="col-span-full space-y-2">
          <div className="flex justify-end">
            <span className="font-mono text-[10px] text-muted-foreground">
              {groupedPorts.length}{" "}
              {groupedPorts.length === 1 ? "porta" : "portas"}
            </span>
          </div>
          <div className="overflow-hidden rounded-lg border border-muted bg-card">
            <div>
              <div className="grid grid-cols-[minmax(90px,1.2fr)_minmax(110px,1.5fr)_repeat(6,minmax(60px,1fr))] gap-2 border-b border-muted bg-muted/35 px-3 py-2 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                <span>Porta</span>
                <span>Descrição</span>
                {fieldOrder.map(field => (
                  <span key={field}>{fieldLabels[field]}</span>
                ))}
              </div>
              <div className="divide-y divide-muted/70">
                {groupedPorts.length === 0 && (
                  <p className="px-3 py-3 text-xs text-muted-foreground">
                    Nenhuma interface registrada na última coleta.
                  </p>
                )}
                {groupedPorts.map(([index, port]) =>
                  (() => {
                    const hasErrors = ["in_errors", "out_discards"].some(
                      field => (port.metrics.get(field)?.valueNumeric ?? 0) > 0
                    );
                    const rowClass = hasErrors
                      ? "bg-[#FFE4E1] text-[#7f1d1d] hover:bg-[#FFE4E1]"
                      : "text-foreground hover:bg-muted/20";
                    return (
                      <div
                        key={index}
                        className={`grid grid-cols-[minmax(90px,1.2fr)_minmax(110px,1.5fr)_repeat(6,minmax(60px,1fr))] items-center gap-2 px-3 py-2 text-xs ${rowClass}`}
                      >
                        <span
                          className="flex min-w-0 items-center gap-1 truncate font-mono font-semibold"
                          title={port.name}
                        >
                          <span className="truncate">{port.name}</span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 shrink-0 rounded-md"
                            title={`Investigar ${port.name}`}
                            disabled={investigate.isPending}
                            onClick={() =>
                              void investigate.mutate({
                                deviceId,
                                ifIndex: Number(index),
                                windowMinutes: "60",
                              })
                            }
                          >
                            {investigate.isPending &&
                            investigate.variables?.ifIndex === Number(index) ? (
                              <RefreshCw className="h-3 w-3 animate-spin" />
                            ) : (
                              <Activity className="h-3 w-3" />
                            )}
                          </Button>
                        </span>
                        <span className="truncate" title={port.description}>
                          {port.description}
                        </span>
                        {fieldOrder.map(field => {
                          const metric = port.metrics.get(field);
                          return (
                            <span
                              key={`${index}-${field}`}
                              className={`truncate ${hasErrors ? "text-[#7f1d1d]" : field === "status" ? `font-semibold ${statusTone(metric)}` : "text-foreground"}`}
                              title={formatMetricValue(metric)}
                            >
                              {formatMetricValue(metric)}
                            </span>
                          );
                        })}
                      </div>
                    );
                  })()
                )}
              </div>
            </div>
          </div>
        </div>
      </MetricGroup>
      <NetworkNeighborMetrics deviceId={deviceId} metrics={metrics} />
    </div>
  );
}

function NetworkNeighborMetrics({
  deviceId,
  metrics,
}: {
  deviceId: number;
  metrics: Array<{
    metricKey: string;
    label: string;
    valueNumeric: number | null;
    valueText: string | null;
  }>;
}) {
  const topologyQuery = trpc.devices.topology.useQuery(undefined, {
    enabled: deviceId > 0,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });
  const graph = topologyQuery.data;
  const ownLinks = (graph?.links ?? []).filter(
    link => link.deviceId === deviceId
  );
  const ownNeighborIds = new Set(
    ownLinks
      .map(link => link.remoteDeviceId)
      .filter((id): id is number => id !== null)
  );
  const inboundOnlyLinks = (graph?.links ?? []).filter(
    link =>
      link.remoteDeviceId === deviceId && !ownNeighborIds.has(link.deviceId)
  );
  const ports = new Map(
    metrics.flatMap(metric => {
      const match = /^port_(\d+)_(.+)$/.exec(metric.metricKey);
      return match
        ? [
            [
              match[1],
              metric.label.split(" · ")[0] || `ifIndex ${match[1]}`,
            ] as const,
          ]
        : [];
    })
  );
  const rows = [
    ...ownLinks.map(link => {
      const remote = graph?.devices.find(
        device => device.id === link.remoteDeviceId
      );
      const portIndex = link.localPort > 0 ? String(link.localPort) : null;
      return {
        key: `local-${link.id}`,
        localPortIndex: portIndex,
        localPortName:
          link.localPortName ||
          (portIndex ? ports.get(portIndex) : undefined) ||
          (link.localPort > 0
            ? `ifIndex ${link.localPort}`
            : "porta não informada"),
        remoteName:
          remote?.name ||
          link.remoteSystemName ||
          link.remoteManagementAddress ||
          link.remoteChassisId ||
          "Vizinho não identificado",
        remotePortName: link.remotePortId || "porta não informada",
        observedAt: link.observedAt,
        source: link.source,
      };
    }),
    ...inboundOnlyLinks.map(link => {
      const remote = graph?.devices.find(device => device.id === link.deviceId);
      const remoteLocalPort =
        link.localPortName ||
        (link.localPort > 0
          ? `ifIndex ${link.localPort}`
          : "porta não informada");
      const localPortName = link.remotePortId || "porta local não informada";
      const matchingPort = [...ports.entries()].find(
        ([, name]) =>
          name.toLocaleLowerCase() === localPortName.toLocaleLowerCase()
      );
      return {
        key: `remote-${link.id}`,
        localPortIndex: matchingPort?.[0] ?? null,
        localPortName: matchingPort?.[1] ?? localPortName,
        remoteName:
          remote?.name ||
          link.remoteSystemName ||
          link.remoteManagementAddress ||
          link.remoteChassisId ||
          "Vizinho não identificado",
        remotePortName: remoteLocalPort,
        observedAt: link.observedAt,
        source: link.source,
      };
    }),
  ];
  const selectedDevice = graph?.devices.find(device => device.id === deviceId);
  const deviceName = selectedDevice?.name ?? "Este equipamento";
  const deviceIdentity = `${selectedDevice?.manufacturer ?? ""} ${selectedDevice?.model ?? ""}`;
  const isAruba = /aruba/i.test(deviceIdentity);
  const isAccessPoint =
    selectedDevice?.deviceType === "access_point" ||
    (isAruba && /\b(?:ap|iap)\b/i.test(selectedDevice?.model ?? ""));
  const deviceKindLabel = isAccessPoint
    ? isAruba
      ? "Aruba · Access point"
      : "Access point"
    : (typeLabels[selectedDevice?.deviceType ?? ""] ?? "Equipamento de rede");
  const formatObservedAt = (value: Date | string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "horário não informado"
      : date.toLocaleString("pt-BR");
  };
  const rateFor = (portIndex: string | null, direction: "in" | "out") => {
    if (!portIndex) return "Sem leitura";
    const metric = metrics.find(
      item => item.metricKey === `port_${portIndex}_${direction}_rate`
    );
    return (
      metric?.valueText ||
      (metric?.valueNumeric === 0 ? "0 bps" : "Sem leitura")
    );
  };
  const mapCenter = { x: 500, y: 380 };
  const innerRingCount = Math.min(rows.length, 7);
  const mapNodes = rows.map((row, index) => {
    const isInnerRing = index < innerRingCount;
    const ringIndex = isInnerRing ? index : index - innerRingCount;
    const ringCount = isInnerRing
      ? innerRingCount
      : rows.length - innerRingCount;
    const angleOffset = isInnerRing ? 0 : Math.PI / 6;
    const angle =
      -Math.PI / 2 + angleOffset + (ringIndex * 2 * Math.PI) / ringCount;
    const radius = isInnerRing ? 165 : 330;
    return {
      row,
      x: mapCenter.x + Math.cos(angle) * radius,
      y: mapCenter.y + Math.sin(angle) * radius,
      isWireless: /\b(?:wlan|wireless|wi-?fi)\b/i.test(
        `${row.localPortName} ${row.remotePortName}`
      ),
    };
  });
  const compactMapLabel = (value: string, maxLength: number) =>
    value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;

  return (
    <MetricGroup
      title="Relação de enlaces · recebendo e enviando"
      columns="two"
    >
      <div className="col-span-full space-y-2">
        <div className="flex flex-wrap items-center justify-end gap-2">
          {rows.length > 0 && (
            <span className="font-mono text-[10px] text-muted-foreground">
              {rows.length} {rows.length === 1 ? "enlace" : "enlaces"} observado
              {rows.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
        {!topologyQuery.isLoading &&
          !topologyQuery.isError &&
          rows.length > 0 && (
            <section
              aria-label="Mini mapa de enlaces observados"
              className="overflow-hidden rounded-lg border border-muted bg-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-muted px-3 py-2">
                <div>
                  <p className="text-xs font-semibold">Mini mapa de enlaces</p>
                  <p className="text-[10px] text-muted-foreground">
                    Vizinhos e portas anunciados pelo equipamento
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-muted-foreground">
                  {mapNodes.some(node => node.isWireless) && (
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#8b5cf6]" />
                      Enlace WLAN / sem fio
                    </span>
                  )}
                  <span className="flex items-center gap-1.5">
                    <RefreshCw
                      className={`h-3 w-3 ${topologyQuery.isFetching ? "animate-spin" : ""}`}
                    />
                    Atualiza a cada 30 s
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto px-2 py-1">
                <svg
                  viewBox="0 0 1000 760"
                  className="mx-auto block h-auto w-full min-w-[720px] max-w-[1000px]"
                  role="img"
                  aria-label={`Mapa com ${rows.length} enlaces observados para ${deviceName}`}
                >
                  <title>Mini mapa de enlaces de {deviceName}</title>
                  <desc>
                    O equipamento monitorado aparece no centro, conectado aos
                    vizinhos encontrados por LLDP ou MikroTik.
                  </desc>
                  {mapNodes.map(({ row, x, y, isWireless }) => (
                    <line
                      key={`edge-${row.key}`}
                      x1={mapCenter.x}
                      y1={mapCenter.y}
                      x2={x}
                      y2={y}
                      stroke={isWireless ? "#8b5cf6" : "var(--primary)"}
                      strokeOpacity="0.55"
                      strokeWidth="2"
                      strokeDasharray={isWireless ? "3 6" : "5 5"}
                    />
                  ))}
                  {mapNodes.map(({ row, x, y, isWireless }) => {
                    const sourceColor = isWireless
                      ? "#8b5cf6"
                      : row.source === "mikrotik-neighbor"
                        ? "#c084fc"
                        : "#38bdf8";
                    const portPair = `${row.localPortName} ↔ ${row.remotePortName}`;
                    return (
                      <g key={`node-${row.key}`}>
                        <title>
                          {`${row.remoteName} · ${portPair} · ${isWireless ? "WLAN sem fio" : row.source === "mikrotik-neighbor" ? "MikroTik" : "LLDP"} · ${formatObservedAt(row.observedAt)}`}
                        </title>
                        <rect
                          x={x - 70}
                          y={y - 29}
                          width="140"
                          height="58"
                          rx="10"
                          fill="var(--card)"
                          stroke="var(--border)"
                          strokeWidth="1.5"
                        />
                        <circle
                          cx={x - 56}
                          cy={y - 9}
                          r="4"
                          fill={sourceColor}
                        />
                        <text
                          x={x + 7}
                          y={y - 5}
                          textAnchor="middle"
                          fill="var(--foreground)"
                          fontSize="11"
                          fontWeight="600"
                        >
                          {compactMapLabel(row.remoteName, 18)}
                        </text>
                        <text
                          x={x}
                          y={y + 14}
                          textAnchor="middle"
                          fill="var(--muted-foreground)"
                          fontSize="8"
                          fontFamily="ui-monospace, SFMono-Regular, monospace"
                        >
                          {compactMapLabel(portPair, 23)}
                        </text>
                      </g>
                    );
                  })}
                  <g>
                    <rect
                      x={mapCenter.x - 88}
                      y={mapCenter.y - 37}
                      width="176"
                      height="74"
                      rx="14"
                      fill="var(--primary)"
                    />
                    <text
                      x={mapCenter.x}
                      y={mapCenter.y - 13}
                      textAnchor="middle"
                      fill="var(--primary-foreground)"
                      fontSize="13"
                      fontWeight="700"
                    >
                      {compactMapLabel(deviceName, 22)}
                    </text>
                    <text
                      x={mapCenter.x}
                      y={mapCenter.y + 4}
                      textAnchor="middle"
                      fill="var(--primary-foreground)"
                      fillOpacity="0.85"
                      fontSize="10"
                    >
                      {deviceKindLabel}
                    </text>
                    <text
                      x={mapCenter.x}
                      y={mapCenter.y + 22}
                      textAnchor="middle"
                      fill="var(--primary-foreground)"
                      fillOpacity="0.85"
                      fontSize="9"
                    >
                      {rows.length} {rows.length === 1 ? "enlace" : "enlaces"}{" "}
                      observados
                    </text>
                  </g>
                </svg>
              </div>
              <p className="border-t border-muted px-3 py-2 text-[10px] text-muted-foreground">
                Cada linha representa uma vizinhança anunciada; o desenho não
                implica caminho roteado nem identifica o fluxo de tráfego.
              </p>
            </section>
          )}
        <div className="overflow-hidden rounded-lg border border-muted bg-card">
          {topologyQuery.isLoading ? (
            <p className="px-3 py-3 text-xs text-muted-foreground">
              Consultando enlaces LLDP…
            </p>
          ) : topologyQuery.isError ? (
            <p className="px-3 py-3 text-xs text-destructive">
              Não foi possível consultar os enlaces agora. Atualize as métricas
              e tente novamente.
            </p>
          ) : rows.length === 0 ? (
            <p className="px-3 py-3 text-xs text-amber-700 dark:text-amber-300">
              Sem resposta de enlace: nenhuma relação de vizinhança foi
              registrada para este equipamento na última coleta.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-xs">
                <thead className="bg-muted/35 font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Interface local</th>
                    <th className="px-3 py-2">Recebendo de</th>
                    <th className="px-3 py-2">Enviando para</th>
                    <th className="px-3 py-2">RX local</th>
                    <th className="px-3 py-2">TX local</th>
                    <th className="px-3 py-2">Fonte / última observação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-muted/70">
                  {rows.map(row => (
                    <tr key={row.key} className="align-top text-foreground">
                      <td className="px-3 py-2 font-mono font-semibold">
                        {row.localPortName}
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-medium">{row.remoteName}</span>
                        <span className="block text-muted-foreground">
                          {row.remotePortName} → {deviceName} ·{" "}
                          {row.localPortName}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-medium">
                          {deviceName} · {row.localPortName}
                        </span>
                        <span className="block text-muted-foreground">
                          → {row.remoteName} · {row.remotePortName}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-primary">
                        ↓ {rateFor(row.localPortIndex, "in")}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-[#a76c16]">
                        ↑ {rateFor(row.localPortIndex, "out")}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        <span>
                          {row.source === "mikrotik-neighbor"
                            ? "MikroTik"
                            : "LLDP"}
                        </span>
                        <span className="block text-[10px]">
                          {formatObservedAt(row.observedAt)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="text-[10px] leading-4 text-muted-foreground">
          “Recebendo de” e “Enviando para” descrevem o enlace anunciado pelo
          vizinho; RX/TX são taxas medidas nesta interface local. O enlace não
          identifica qual aplicação ou fluxo gerou o tráfego.
        </p>
      </div>
    </MetricGroup>
  );
}

type NetworkHealthMetric = {
  metricKey: string;
  valueNumeric: number | null;
};

function getNetworkHealthState(
  metrics: NetworkHealthMetric[],
  deviceStatus: string
) {
  const failedFans = metrics.filter(
    item =>
      item.metricKey.startsWith("device_fan_") && (item.valueNumeric ?? 0) <= 0
  );
  const failedPower = metrics.filter(
    item =>
      item.metricKey.startsWith("device_power_") &&
      (item.valueNumeric ?? 0) <= 0
  );
  const interfaceProblems = metrics.some(
    item =>
      (item.metricKey.endsWith("_in_errors") ||
        item.metricKey.endsWith("_out_discards")) &&
      (item.valueNumeric ?? 0) > 0
  );
  const hasCritical =
    deviceStatus === "offline" ||
    failedFans.length > 0 ||
    failedPower.length > 0;
  const hasAttention = !hasCritical && interfaceProblems;
  return {
    generalState: hasCritical ? "CRÍTICO" : hasAttention ? "ATENÇÃO" : "NORMAL",
    hasCritical,
    hasAttention,
  } as const;
}

function networkHealthStateClass(state: string) {
  return state === "CRÍTICO"
    ? "border-[#f0c4c0] bg-[#fff1f0] text-[#9f2f25]"
    : state === "ATENÇÃO"
      ? "border-[#ead59a] bg-[#fff9e8] text-[#9a6500]"
      : "border-[#b8ddc1] bg-[#edf8ef] text-[#2d7a45]";
}

function ExecutiveNetworkSummary({
  device,
  metrics,
}: {
  device: {
    name: string;
    manufacturer: string | null;
    model: string | null;
    status: string;
  };
  metrics: Array<{
    category: string;
    metricKey: string;
    label: string;
    valueNumeric: number | null;
    valueText: string | null;
    unit: string | null;
  }>;
}) {
  const uptime = metrics.find(item => item.metricKey === "network_uptime");
  const temperatures = metrics.filter(item =>
    /temperature|temperatura/i.test(`${item.metricKey} ${item.label}`)
  );
  const fans = metrics.filter(item => item.metricKey.startsWith("device_fan_"));
  const power = metrics.filter(item =>
    item.metricKey.startsWith("device_power_")
  );
  const interfaceProblems = metrics.filter(
    item =>
      (item.metricKey.endsWith("_in_errors") ||
        item.metricKey.endsWith("_out_discards")) &&
      (item.valueNumeric ?? 0) > 0
  );
  const failedFans = fans.filter(item => (item.valueNumeric ?? 0) <= 0);
  const failedPower = power.filter(item => (item.valueNumeric ?? 0) <= 0);
  const isOffline = device.status === "offline";
  const { generalState, hasCritical, hasAttention } = getNetworkHealthState(
    metrics,
    device.status
  );
  const stateClass = networkHealthStateClass(generalState);
  const display = (metric: (typeof metrics)[number]) =>
    metric.valueText ||
    (metric.valueNumeric === null
      ? "Não informado"
      : `${metric.valueNumeric}${metric.unit ?? ""}`);
  const sensorState = (metric: (typeof metrics)[number], failure: boolean) =>
    failure ? "FAILURE" : "OK";
  const sensorTitle = (metric: (typeof metrics)[number], prefix: string) => {
    const index = metric.metricKey.match(/_(\d+)$/)?.[1];
    return index ? `${prefix}-${index}` : prefix;
  };

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            Resumo executivo
          </p>
          <div className="mt-2 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
            <p>
              <span className="font-semibold">Equipamento:</span> {device.name}
            </p>
            <p>
              <span className="font-semibold">Fabricante:</span>{" "}
              {device.manufacturer || "Não informado"}
            </p>
            <p>
              <span className="font-semibold">Modelo:</span>{" "}
              {device.model || "Não informado"}
            </p>
            <p>
              <span className="font-semibold">Uptime:</span>{" "}
              {display(
                uptime ??
                  ({
                    valueText: "Não informado",
                    valueNumeric: null,
                    unit: null,
                  } as (typeof metrics)[number])
              )}
            </p>
          </div>
        </div>
        <div
          className={`rounded-full border px-3 py-1.5 text-xs font-bold tracking-[0.12em] ${stateClass}`}
        >
          ESTADO GERAL: {generalState}
        </div>
      </div>
      <div className="mt-3">
        <MetricGroup title="Hardware" columns="two">
          <div className="col-span-full grid gap-x-8 gap-y-1 text-sm md:grid-cols-2">
            {temperatures.map(metric => (
              <p key={metric.metricKey}>
                <span className="font-semibold">
                  {sensorTitle(metric, "Temperatura")}:
                </span>{" "}
                {display(metric)} –{" "}
                {metric.valueNumeric === null
                  ? "NÃO INFORMADO"
                  : "VALOR COLETADO"}
                .
              </p>
            ))}
            {fans.map(metric => (
              <p key={metric.metricKey}>
                <span className="font-semibold">
                  {sensorTitle(metric, "Ventoinha")}:
                </span>{" "}
                {display(metric)} –{" "}
                {sensorState(metric, failedFans.includes(metric))}.
              </p>
            ))}
            {power.map(metric => (
              <p key={metric.metricKey}>
                <span className="font-semibold">
                  {sensorTitle(metric, "Fonte")}:
                </span>{" "}
                {display(metric)} –{" "}
                {sensorState(metric, failedPower.includes(metric))}.
              </p>
            ))}
            {temperatures.length === 0 &&
              fans.length === 0 &&
              power.length === 0 && (
                <p className="text-muted-foreground md:col-span-2">
                  Nenhum sensor de hardware compatível foi informado pelo
                  equipamento.
                </p>
              )}
          </div>
        </MetricGroup>
      </div>
      {(failedFans.length > 0 ||
        failedPower.length > 0 ||
        isOffline ||
        interfaceProblems.length > 0) && (
        <div className="mt-3 rounded-lg border border-[#ead59a] bg-[#fff9e8] px-3 py-2 text-sm">
          <span className="font-semibold">Análise:</span>{" "}
          {isOffline
            ? "O equipamento está offline. "
            : "O equipamento permanece respondendo. "}
          {failedFans.length > 0
            ? `Há ${failedFans.length} ventoinha(s) indicando falha. `
            : ""}
          {failedPower.length > 0
            ? `Há ${failedPower.length} sensor(es) de alimentação indicando falha. `
            : ""}
          {interfaceProblems.length > 0
            ? "Existem erros ou descartes acumulados em interfaces; confirme a taxa atual antes de intervir."
            : ""}
        </div>
      )}
      <div className="mt-3 border-t border-border pt-3 text-sm">
        <span className="font-semibold">Recomendação:</span>{" "}
        {hasCritical
          ? "Priorizar a verificação de conectividade e dos componentes indicados antes de qualquer intervenção operacional."
          : hasAttention
            ? "Acompanhar as interfaces com contadores de erro ou descarte e validar a causa no próximo ciclo de coleta."
            : "Manter o monitoramento ativo. Não há falha confirmada pelos sensores disponibilizados nesta coleta."}
      </div>
    </section>
  );
}

function MetricGroup({
  title,
  columns = "four",
  defaultOpen = true,
  children,
}: {
  title: string;
  columns?: "two" | "three" | "four" | "five";
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const gridColumns = {
    two: "sm:grid-cols-2",
    three: "sm:grid-cols-2 lg:grid-cols-3",
    four: "sm:grid-cols-2 lg:grid-cols-4",
    five: "sm:grid-cols-2 lg:grid-cols-5",
  }[columns];
  return (
    <section className="overflow-hidden rounded-xl border border-border/70 bg-card">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-muted/40"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`}
          />
          <span className="truncate font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            {title}
          </span>
        </span>
        <span className="shrink-0 text-[10px] text-muted-foreground">
          {open ? "recolher" : "abrir"}
        </span>
      </button>
      {open && (
        <div
          className={`grid gap-1.5 border-t border-border/60 p-2 ${gridColumns}`}
        >
          {children}
        </div>
      )}
    </section>
  );
}

type MetricTileData = {
  metricKey: string;
  label: string;
  valueNumeric: number | null;
  valueText: string | null;
  unit: string | null;
};

type TrayData = {
  index: number;
  name: string;
  level: { value: number | null; max: number | null; unit: string | null } | null;
  media: string | null;
};

function normalizeTrays(metrics: MetricTileData[]): TrayData[] {
  const traysMap = new Map<number, TrayData & { levels: Array<{ value: number; max: number | null }>; medias: string[] }>();
  
  for (const metric of metrics) {
    const match = metric.metricKey.match(/^tray_(\d+)_(level|media)$/);
    if (!match) continue;
    
    const index = parseInt(match[1], 10);
    const field = match[2];
    
    if (!traysMap.has(index)) {
      traysMap.set(index, {
        index,
        name: metric.label.split(' · ')[0] || `Bandeja ${index}`,
        level: null,
        media: null,
        levels: [],
        medias: [],
      });
    }
    
    const tray = traysMap.get(index)!;
    
    if (field === 'level') {
      const level = metric.valueNumeric;
      const max = metric.valueText?.includes('máx.') 
        ? parseInt(metric.valueText.replace(/[^\d]/g, ''), 10) || null
        : null;
      if (level !== null) {
        tray.levels.push({ value: level, max });
      }
    } else if (field === 'media') {
      if (metric.valueText) {
        tray.medias.push(metric.valueText);
      }
    }
  }
  
  // Para cada bandeja, aggrega os níveis
  const result: TrayData[] = [];
  for (const tray of traysMap.values()) {
    if (tray.levels.length > 0) {
      // Usa o primeiro nível como principal (ou o maior se preferir)
      const primary = tray.levels[0];
      const totalValue = tray.levels.reduce((sum, l) => sum + l.value, 0);
      const totalMax = tray.levels.reduce((sum, l) => sum + (l.max || 0), 0);
      
      result.push({
        index: tray.index,
        name: tray.name,
        level: {
          value: totalValue || primary.value,
          max: totalMax > 0 ? totalMax : primary.max,
          unit: 'folhas',
        },
        media: tray.medias.length > 0 ? tray.medias.join(', ') : null,
      });
    }
  }
  
  return result.sort((a, b) => a.index - b.index);
}

function metricDisplayValue(metric: MetricTileData) {
  return (
    metric.valueText ||
    (metric.valueNumeric === null
      ? "Não informado"
      : `${metric.valueNumeric}${metric.unit ?? ""}`)
  );
}

function MetricEntityGroups({
  metrics,
  prefix,
  emptyLabel,
  preferNetworkIdentity = false,
}: {
  metrics: MetricTileData[];
  prefix: string;
  emptyLabel: string;
  preferNetworkIdentity?: boolean;
}) {
  const groups = new Map<string, MetricTileData[]>();
  const pattern = new RegExp(`^${prefix}_(\\d+)_`);
  for (const metric of metrics) {
    const index = metric.metricKey.match(pattern)?.[1] ?? metric.metricKey;
    groups.set(index, [...(groups.get(index) ?? []), metric]);
  }

  return (
    <div className="col-span-full grid gap-1.5">
      {[...groups.entries()].map(([index, group]) => {
        const ip = group.find(item => /_ip$/.test(item.metricKey));
        const mac = group.find(item => /_mac$/.test(item.metricKey));
        const identity = group.find(item => /_identity$/.test(item.metricKey));
        const fallback =
          group[0]?.label.split(" · ")[0] || `${emptyLabel} ${index}`;
        const networkTitle = [ip, mac]
          .filter(item => item && metricDisplayValue(item) !== "0.0.0.0")
          .map(item => metricDisplayValue(item!))
          .filter(value => value !== "Não informado")
          .join(" · ");
        const title = preferNetworkIdentity
          ? networkTitle || metricDisplayValue(mac ?? identity ?? group[0])
          : fallback;
        return (
          <MetricEntityGroup
            key={index}
            title={title || `${emptyLabel} ${index}`}
            metrics={group}
          />
        );
      })}
    </div>
  );
}

function MetricEntityGroup({
  title,
  metrics,
}: {
  title: string;
  metrics: MetricTileData[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg border border-border/60 bg-background">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted/30"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`}
          />
          <span className="truncate text-xs font-semibold text-foreground">
            {title}
          </span>
        </span>
        <span className="shrink-0 text-[10px] text-muted-foreground">
          {metrics.length} {metrics.length === 1 ? "métrica" : "métricas"}
        </span>
      </button>
      {open && (
        <div className="grid gap-1.5 border-t border-border/60 p-2 sm:grid-cols-2 lg:grid-cols-4">
          {metrics.map(item => (
            <MetricTile key={item.metricKey} metric={item} />
          ))}
        </div>
      )}
    </div>
  );
}

function TrayCard({ tray }: { tray: TrayData }) {
  const level = tray.level?.value;
  const max = tray.level?.max;
  const unit = tray.level?.unit || 'folhas';
  const isEmpty = level === 0;
  const isUnknown = level === null || level === undefined;
  
  const percentage = level !== null && max !== null && max > 0
    ? Math.round((level / max) * 100)
    : null;
  
  const statusColor = isUnknown
    ? 'text-muted-foreground'
    : isEmpty
      ? 'text-destructive'
      : percentage !== null && percentage <= 20
        ? 'text-[#a46b00]'
        : 'text-[#2d7a45]';
  
  return (
    <div className="rounded-lg border border-muted bg-card px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-medium text-foreground">
            {tray.name}
          </p>
          <div className="mt-1.5 space-y-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] text-muted-foreground">Quantidade:</span>
              <span className={`font-mono text-[13px] font-semibold ${statusColor}`}>
                {isUnknown ? '—' : `${level} ${unit}`}
              </span>
              {max !== null && max > 0 && (
                <span className="text-[10px] text-muted-foreground">
                  / {max}
                </span>
              )}
            </div>
            {tray.media && (
              <div className="flex items-baseline gap-1.5">
                <span className="text-[10px] text-muted-foreground">Mídia:</span>
                <span className="text-[11px] text-foreground">{tray.media}</span>
              </div>
            )}
          </div>
        </div>
        {percentage !== null && (
          <div className="shrink-0">
            <span className={`font-mono text-[11px] font-bold ${statusColor}`}>
              {percentage}%
            </span>
          </div>
        )}
      </div>
      {percentage !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={`h-full rounded-full transition-all ${
              isEmpty
                ? 'bg-destructive'
                : percentage <= 20
                  ? 'bg-[#d6a126]'
                  : 'bg-[#4c9a62]'
            }`}
            style={{ width: `${percentage}%` }}
          />
        </div>
      )}
    </div>
  );
}

function MetricTile({
  metric,
  percent = false,
}: {
  metric: MetricTileData;
  percent?: boolean;
}) {
  const label = translatePrinterText(metric.label);
  const value =
    metric.valueNumeric !== null
      ? `${metric.valueNumeric}${metric.unit === "%" ? "%" : metric.unit ? ` ${metric.unit}` : percent ? "%" : ""}`
      : translatePrinterText(metric.valueText || "Não informado");
  const low =
    percent && metric.valueNumeric !== null && metric.valueNumeric <= 20;
  const percentage =
    percent && metric.valueNumeric !== null
      ? Math.max(0, Math.min(100, metric.valueNumeric))
      : null;
  const critical = percentage !== null && percentage <= 10;
  return (
    <div
      className={`rounded-lg border px-2.5 py-2 ${critical ? "border-[#f0c4c0] bg-destructive/10" : low ? "border-[#e5c77d] bg-[#fff9e8]" : "border-muted bg-card"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[11px] text-muted-foreground">{label}</p>
        {percentage !== null && (
          <span
            className={`font-mono text-[11px] font-bold ${critical ? "text-[#b94b42]" : low ? "text-[#a46b00]" : "text-[#2d7a45]"}`}
          >
            {Math.round(percentage)}%
          </span>
        )}
      </div>
      <p
        className={`mt-0.5 line-clamp-2 break-words text-[13px] font-semibold ${critical ? "text-[#b94b42]" : low ? "text-[#a46b00]" : "text-foreground"}`}
        title={value}
      >
        {value}
      </p>
      {percentage !== null && (
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
          aria-label={`${Math.round(percentage)}% disponível`}
        >
          <div
            className={`h-full rounded-full ${critical ? "bg-[#b94b42]" : low ? "bg-[#d6a126]" : "bg-[#4c9a62]"}`}
            style={{ width: `${percentage}%` }}
          />
        </div>
      )}
    </div>
  );
}

function translatePrinterText(value: string) {
  const translations: Array<[string, string]> = [
    ["Maintenance Kit", "Kit de manutenção"],
    ["PaperFeeding", "Alimentação de papel"],
    ["Transfer Roller", "Rolo de transferência"],
    ["Fuser Unit", "Unidade do fusor"],
    ["ADF", "Alimentador automático"],
    ["Roller Unit", "Unidade do rolo"],
    ["Tray", "Bandeja"],
    ["Supply", "Suprimento"],
    ["Black", "Preto"],
    ["Cyan", "Ciano"],
    ["Magenta", "Magenta"],
    ["Yellow", "Amarelo"],
    ["Unit", "Unidade"],
    ["Media", "Mídia"],
    ["Paper", "Papel"],
  ];
  return translations.reduce(
    (translated, [english, portuguese]) =>
      translated.replace(new RegExp(english, "gi"), portuguese),
    value
  );
}

function DeviceDialog({
  state,
  onClose,
  onSaved,
}: {
  state: { id?: number; form: FormState };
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
  const update = (key: keyof FormState, value: string | boolean) =>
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
function StatusBadge({
  status,
  snmpUnreachable = false,
}: {
  status: string;
  snmpUnreachable?: boolean;
}) {
  if (status === "offline" && snmpUnreachable) {
    return (
      <Badge
        variant="outline"
        className="rounded-full border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
        title="Host alcançável via ping, mas o SNMP está desativado, sem comunidade válida ou com a porta bloqueada"
      >
        SNMP indisponível
      </Badge>
    );
  }
  const map: Record<string, { label: string; className: string }> = {
    online: {
      label: "Online",
      className: "border-[#b8ddc1] bg-[#edf8ef} text-[#2d7a45]",
    },
    offline: {
      label: "Offline",
      className: "border-[#f0c4c0] bg-destructive/10 text-[#b94b42]",
    },
    unknown: {
      label: "Sem coleta",
      className: "border-border bg-[#f4f5f3] text-muted-foreground",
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
