import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useStableOrder } from "@/lib/stableOrder";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  WifiOff,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const typeLabels: Record<string, string> = {
  printer: "Impressora",
  network: "Switch",
  router: "Roteador",
  access_point: "Access point",
  ups: "Nobreak",
  server: "Servidor",
  hyper_v: "Hyper-V",
  vmware: "VMware",
  desktop: "Desktop",
  notebook: "Notebook",
  qemu: "QEMU",
  docking_station: "Docking Station",
  rack_mount_chassis: "Rack Mount Chassis",
  facial: "iDFace Facial",
  thermostat: "Termostato",
  other: "Outro dispositivo",
};

type Device = {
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
  snmpProfileMode: "automatic" | "manual";
  manualSnmpProfileKey: string | null;
  topologyRole:
    | "automatic"
    | "core"
    | "access_point"
    | "wireless_client";
  status: string;
  monitoringIntervalSec: number;
};

export default function Groups() {
  const devicesQuery = trpc.devices.list.useQuery(undefined, {
    refetchInterval: 15000,
  });
  const utils = trpc.useUtils();
  const devices = devicesQuery.data ?? [];
  const stableDevices = useStableOrder(devices, device => device.id, "devices");
  const [search, setSearch] = useState("");
  const [offlineOnly, setOfflineOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [newLocation, setNewLocation] = useState("");
  const [addedLocations, setAddedLocations] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingLocation, setEditingLocation] = useState("");
  const update = trpc.devices.update.useMutation({
    onSuccess: () => {
      toast.success("Localização atualizada");
      setEditingId(null);
      void utils.devices.list.invalidate();
    },
    onError: error =>
      toast.error(error.message || "Não foi possível atualizar a localização"),
  });

  const knownLocations = useMemo(() => {
    const values = devices
      .map(device => device.location?.trim())
      .filter((location): location is string => Boolean(location));
    return [...new Set([...values, ...addedLocations])].sort((left, right) =>
      left.localeCompare(right, "pt-BR")
    );
  }, [devices, addedLocations]);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredDevices = stableDevices.filter(device => {
    const text = [
      device.name,
      device.ipAddress,
      device.location,
      device.department,
      device.model,
      device.manufacturer,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase();
    return (
      (!normalizedSearch || text.includes(normalizedSearch)) &&
      (!offlineOnly || device.status === "offline")
    );
  });
  const groups = useMemo(() => {
    const grouped = new Map<string, Device[]>();
    for (const device of filteredDevices) {
      const location = device.location?.trim() || "Sem localização";
      const items = grouped.get(location) ?? [];
      items.push(device);
      grouped.set(location, items);
    }
    return [...grouped.entries()];
  }, [filteredDevices]);

  const addLocation = () => {
    const location = newLocation.trim();
    if (!location) return;
    if (!knownLocations.includes(location))
      setAddedLocations(current => [...current, location]);
    setNewLocation("");
    toast.success(`Localização “${location}” disponível para atribuição`);
  };
  const startEditing = (device: Device) => {
    setEditingId(device.id);
    setEditingLocation(device.location ?? "");
  };
  const saveLocation = (device: Device) => {
    update.mutate({
      id: device.id,
      name: device.name,
      ipAddress: device.ipAddress,
      port: device.port,
      deviceType: device.deviceType as
        | "printer"
        | "network"
        | "router"
        | "access_point"
        | "ups"
        | "server"
        | "facial"
        | "thermostat"
        | "other",
      snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
      snmpProfileMode: device.snmpProfileMode,
      manualSnmpProfileKey: device.manualSnmpProfileKey,
      topologyRole: device.topologyRole,
      manufacturer: device.manufacturer ?? undefined,
      model: device.model ?? undefined,
      location: editingLocation.trim() || undefined,
      department: device.department ?? undefined,
      monitoringIntervalSec: device.monitoringIntervalSec,
    });
  };
  const toggleGroup = (location: string) => {
    setCollapsed(current => {
      const next = new Set(current);
      if (next.has(location)) next.delete(location);
      else next.add(location);
      return next;
    });
  };

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1440px] px-5 py-7 lg:px-9 lg:py-9">
        <header className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />{" "}
              Organização operacional
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground lg:text-[38px]">
              Grupos e setores
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Agrupe os dispositivos pela localização cadastrada para localizar
              rapidamente cada ponto da infraestrutura.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => devicesQuery.refetch()}
            className="h-11 rounded-xl border-[#bcd2cf] text-primary"
          >
            <RefreshCw
              className={`mr-2 h-4 w-4 ${devicesQuery.isFetching ? "animate-spin" : ""}`}
            />{" "}
            Atualizar lista
          </Button>
        </header>

        <Card className="mb-5 rounded-2xl border-border bg-card shadow-[0_8px_24px_rgba(28,46,49,0.03)]">
          <CardContent className="space-y-4 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                  placeholder="Pesquisar por nome, IP ou localização..."
                  className="h-10 rounded-xl border-border pl-9"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOfflineOnly(current => !current)}
                className={`h-10 rounded-xl ${offlineOnly ? "border-[#b94b42] bg-destructive/10 text-[#b94b42]" : "border-border text-muted-foreground"}`}
              >
                <WifiOff className="mr-2 h-4 w-4" /> Apenas Offline
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs font-medium text-muted-foreground">
                Localizações:
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSearch("")}
                className={`rounded-full ${!search ? "border-primary bg-[#edf3f1] text-primary" : "border-border text-muted-foreground"}`}
              >
                Todas
              </Button>
              {knownLocations.map(location => (
                <Button
                  key={location}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSearch(location)}
                  className={`rounded-full ${search === location ? "border-primary bg-[#edf3f1] text-primary" : "border-border text-muted-foreground"}`}
                >
                  <MapPin className="mr-1 h-3 w-3" /> {location}
                </Button>
              ))}
            </div>
            <div className="flex flex-col gap-2 border-t border-muted pt-3 sm:flex-row sm:items-center">
              <span className="text-xs font-medium text-muted-foreground">
                Nova localização:
              </span>
              <Input
                value={newLocation}
                onChange={event => setNewLocation(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Enter") addLocation();
                }}
                placeholder="Ex.: Almoxarifado"
                className="h-9 max-w-sm rounded-lg border-border"
              />
              <Button
                type="button"
                size="sm"
                onClick={addLocation}
                disabled={!newLocation.trim()}
                className="rounded-lg bg-primary text-white hover:bg-primary/90"
              >
                <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar local
              </Button>
              <span className="text-xs text-[#9aa39f]">
                Depois, atribua o local no card do dispositivo.
              </span>
            </div>
          </CardContent>
        </Card>

        {devicesQuery.isLoading ? (
          <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
            Carregando dispositivos…
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <MapPin className="mx-auto h-8 w-8 text-primary" />
            <p className="mt-4 text-sm font-semibold text-foreground">
              Nenhum dispositivo encontrado
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Ajuste a busca ou remova o filtro de Offline.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {groups.map(([location, items]) => {
              const online = items.filter(
                item => item.status === "online"
              ).length;
              const offline = items.filter(
                item => item.status === "offline"
              ).length;
              const unknown = items.length - online - offline;
              const isCollapsed = collapsed.has(location);
              return (
                <Card
                  key={location}
                  className="overflow-hidden rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]"
                >
                  <CardHeader className="flex-row items-center justify-between border-b border-muted px-5 py-4">
                    <button
                      type="button"
                      onClick={() => toggleGroup(location)}
                      className="flex min-w-0 items-center gap-3 text-left"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
                        <MapPin className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="truncate text-base text-foreground">
                          {location}
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {items.length} dispositivo
                          {items.length === 1 ? "" : "s"} ·{" "}
                          <span className="text-[#2d7a45]">
                            {online} Online
                          </span>
                          {offline ? (
                            <span className="text-[#b94b42]">
                              {" "}
                              · {offline} Offline
                            </span>
                          ) : null}
                          {unknown ? (
                            <span className="text-muted-foreground">
                              {offline ? " · " : ""}
                              {unknown} Sem coleta
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => toggleGroup(location)}
                      className="h-9 w-9 text-muted-foreground"
                    >
                      {isCollapsed ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronUp className="h-4 w-4" />
                      )}
                    </Button>
                  </CardHeader>
                  {!isCollapsed && (
                    <CardContent className="grid gap-2 p-3 md:grid-cols-2 xl:grid-cols-3">
                      {items.map(device => (
                        <DeviceLocationCard
                          key={device.id}
                          device={device}
                          editing={editingId === device.id}
                          editingLocation={editingLocation}
                          setEditingLocation={setEditingLocation}
                          onEdit={() => startEditing(device)}
                          onCancel={() => setEditingId(null)}
                          onSave={() => saveLocation(device)}
                          locations={knownLocations}
                          saving={
                            update.isPending &&
                            update.variables?.id === device.id
                          }
                        />
                      ))}
                    </CardContent>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

function DeviceLocationCard({
  device,
  editing,
  editingLocation,
  setEditingLocation,
  onEdit,
  onCancel,
  onSave,
  saving,
  locations,
}: {
  device: Device;
  editing: boolean;
  editingLocation: string;
  setEditingLocation: (value: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
  locations: string[];
}) {
  return (
    <div className="rounded-xl border border-muted bg-card p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold leading-5 text-foreground">
            {device.name}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {typeLabels[device.deviceType] || "Dispositivo"} ·{" "}
            <a
              href={`http://${device.ipAddress}`}
              target="_blank"
              rel="noreferrer"
              onClick={event => event.stopPropagation()}
              title="Abrir interface do equipamento para verificação"
              className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
            >
              {device.ipAddress}:{device.port}
              <ExternalLink className="h-3 w-3" />
            </a>
          </p>
        </div>
        <StatusBadge status={device.status} />
      </div>
      {editing ? (
        <div className="mt-3 space-y-2">
          <select
            value={editingLocation}
            onChange={event => setEditingLocation(event.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-card px-2 text-sm text-foreground"
          >
            <option value="">Sem localização</option>
            {Array.from(
              new Set([...locations, editingLocation, device.location ?? ""])
            )
              .filter(Boolean)
              .map(location => (
                <option key={location} value={location}>
                  {location}
                </option>
              ))}
          </select>
          <Input
            value={editingLocation}
            onChange={event => setEditingLocation(event.target.value)}
            placeholder="Digite outra localização"
            className="h-9 rounded-lg border-border"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={onSave}
              disabled={saving}
              className="rounded-lg bg-primary text-white hover:bg-primary/90"
            >
              {saving ? "Salvando…" : "Salvar local"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={onCancel}
              className="rounded-lg text-muted-foreground"
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onEdit}
          className="mt-2 h-8 px-2 text-xs text-primary hover:bg-[#eaf2f0]"
        >
          <Pencil className="mr-1.5 h-3 w-3" /> Editar localização
        </Button>
      )}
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
      className={`rounded-full px-2 py-1 text-[10px] ${item.className}`}
    >
      {item.label}
    </Badge>
  );
}
