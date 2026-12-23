import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { useStableOrder } from "@/lib/stableOrder";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  ExternalLink,
  FolderKanban,
  MapPin,
  MapPinOff,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ServerCog,
  WifiOff,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const UNASSIGNED_LABEL = "Sem localização";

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
  topologyRole: "automatic" | "core" | "access_point" | "wireless_client";
  status: string;
  monitoringIntervalSec: number;
};

type GroupSort = "name" | "count_desc" | "offline_first";

type GroupSummary = {
  name: string;
  isUnassigned: boolean;
  items: Device[];
  total: number;
  online: number;
  offline: number;
  unknown: number;
  onlinePct: number;
};

function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

function summarizeGroup(name: string, items: Device[]): GroupSummary {
  const total = items.length;
  const online = items.filter(item => item.status === "online").length;
  const offline = items.filter(item => item.status === "offline").length;
  const unknown = total - online - offline;
  return {
    name,
    isUnassigned: name === UNASSIGNED_LABEL,
    items,
    total,
    online,
    offline,
    unknown,
    onlinePct: total > 0 ? Math.round((online / total) * 100) : 0,
  };
}

function sortGroups(list: GroupSummary[], sortBy: GroupSort) {
  return [...list].sort((left, right) => {
    if (sortBy === "offline_first") {
      if (right.offline !== left.offline) return right.offline - left.offline;
      if (left.isUnassigned !== right.isUnassigned) {
        return left.isUnassigned ? -1 : 1;
      }
      return left.name.localeCompare(right.name, "pt-BR");
    }
    if (sortBy === "count_desc") {
      if (right.total !== left.total) return right.total - left.total;
      return left.name.localeCompare(right.name, "pt-BR");
    }
    if (left.isUnassigned !== right.isUnassigned) {
      return left.isUnassigned ? 1 : -1;
    }
    return left.name.localeCompare(right.name, "pt-BR");
  });
}

export default function Groups() {
  const devicesQuery = trpc.devices.list.useQuery(undefined, {
    refetchInterval: 15000,
  });
  const utils = trpc.useUtils();
  const devices = devicesQuery.data ?? [];
  const stableDevices = useStableOrder(devices, device => device.id, "devices");

  const [search, setSearch] = useState("");
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null);
  const [offlineOnly, setOfflineOnly] = useState(false);
  const [sortBy, setSortBy] = useState<GroupSort>("offline_first");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [showAddLocation, setShowAddLocation] = useState(false);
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

  // Todos os grupos reais (sem filtro de seleção) para o índice visual e KPIs
  const allGroups = useMemo(() => {
    const grouped = new Map<string, Device[]>();
    for (const device of stableDevices) {
      const location = device.location?.trim() || UNASSIGNED_LABEL;
      const items = grouped.get(location) ?? [];
      items.push(device);
      grouped.set(location, items);
    }
    return sortGroups(
      [...grouped.entries()].map(([name, items]) => summarizeGroup(name, items)),
      sortBy
    );
  }, [stableDevices, sortBy]);

  // Inclui localizações recém-criadas ainda sem dispositivos no índice visual
  const emptyAddedLocations = useMemo(() => {
    const existing = new Set(allGroups.map(group => group.name));
    return addedLocations.filter(location => !existing.has(location));
  }, [addedLocations, allGroups]);

  const stats = useMemo(() => {
    const namedGroups = allGroups.filter(group => !group.isUnassigned);
    const groupsWithOffline = allGroups.filter(group => group.offline > 0).length;
    const unassignedGroup = allGroups.find(group => group.isUnassigned);
    return {
      groupCount: namedGroups.length,
      deviceCount: stableDevices.length,
      groupsWithOffline,
      offlineDevices: stableDevices.filter(d => d.status === "offline").length,
      unassignedCount: unassignedGroup?.total ?? 0,
    };
  }, [allGroups, stableDevices]);

  const normalizedSearch = normalizeText(search.trim());

  // Grupos visíveis no índice (filtrados por busca/offline, independente da seleção)
  const indexGroups = useMemo(() => {
    return allGroups.filter(group => {
      if (offlineOnly && group.offline === 0) return false;
      if (!normalizedSearch) return true;
      if (normalizeText(group.name).includes(normalizedSearch)) return true;
      return group.items.some(device => {
        const text = [
          device.name,
          device.ipAddress,
          device.location,
          device.department,
          device.model,
          device.manufacturer,
          typeLabels[device.deviceType] || device.deviceType,
        ]
          .filter(Boolean)
          .join(" ");
        return normalizeText(text).includes(normalizedSearch);
      });
    });
  }, [allGroups, normalizedSearch, offlineOnly]);

  // Dispositivos e grupos exibidos na listagem detalhada
  const filteredDevices = useMemo(() => {
    return stableDevices.filter(device => {
      const location = device.location?.trim() || UNASSIGNED_LABEL;
      if (selectedLocation && location !== selectedLocation) return false;
      if (offlineOnly && device.status !== "offline") return false;
      if (!normalizedSearch) return true;
      const text = [
        location,
        device.name,
        device.ipAddress,
        device.department,
        device.model,
        device.manufacturer,
        typeLabels[device.deviceType] || device.deviceType,
      ]
        .filter(Boolean)
        .join(" ");
      return normalizeText(text).includes(normalizedSearch);
    });
  }, [normalizedSearch, offlineOnly, selectedLocation, stableDevices]);

  const groups = useMemo(() => {
    const grouped = new Map<string, Device[]>();
    for (const device of filteredDevices) {
      const location = device.location?.trim() || UNASSIGNED_LABEL;
      const items = grouped.get(location) ?? [];
      items.push(device);
      grouped.set(location, items);
    }
    return sortGroups(
      [...grouped.entries()].map(([name, items]) => summarizeGroup(name, items)),
      sortBy
    );
  }, [filteredDevices, sortBy]);

  const hasActiveFilters =
    Boolean(search.trim()) || Boolean(selectedLocation) || offlineOnly;

  const clearFilters = () => {
    setSearch("");
    setSelectedLocation(null);
    setOfflineOnly(false);
  };

  const selectGroup = (location: string) => {
    setSelectedLocation(current => {
      const next = current === location ? null : location;
      if (next) {
        setCollapsed(prev => {
          const updated = new Set(prev);
          updated.delete(next);
          return updated;
        });
      }
      return next;
    });
  };

  const allExpanded =
    groups.length > 0 && groups.every(group => !collapsed.has(group.name));

  const toggleAllGroups = () => {
    if (allExpanded) {
      setCollapsed(new Set(groups.map(group => group.name)));
    } else {
      setCollapsed(new Set());
    }
  };

  const addLocation = () => {
    const location = newLocation.trim();
    if (!location) return;
    if (!knownLocations.includes(location)) {
      setAddedLocations(current => [...current, location]);
    }
    setNewLocation("");
    setShowAddLocation(false);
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
      <PageHeader
        kicker="Organização operacional"
        title="Grupos e setores"
        description="Visualize os setores com facilidade, identifique rapidamente onde há equipamentos offline e filtre por grupo, nome, IP ou tipo."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowAddLocation(value => !value)}
              className="h-10 rounded-xl"
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Novo local
            </Button>
            <Button
              variant="outline"
              onClick={() => devicesQuery.refetch()}
              disabled={devicesQuery.isFetching}
              className="h-10 rounded-xl border-[#bcd2cf] text-primary"
            >
              <RefreshCw
                className={`mr-1.5 h-4 w-4 ${devicesQuery.isFetching ? "animate-spin" : ""}`}
              />
              Atualizar
            </Button>
          </>
        }
      />

      {/* Resumo clicável */}
      <section
        aria-label="Resumo dos grupos"
        className="grid gap-[var(--card-gap)] sm:grid-cols-2 xl:grid-cols-4"
      >
        <SummaryCard
          label="Grupos ativos"
          value={devicesQuery.isLoading ? "—" : stats.groupCount}
          hint="Setores com dispositivos atribuídos"
          icon={FolderKanban}
          tone="teal"
          active={!hasActiveFilters}
          onClick={clearFilters}
        />
        <SummaryCard
          label="Dispositivos agrupados"
          value={devicesQuery.isLoading ? "—" : stats.deviceCount}
          hint="Distribuídos entre todos os setores"
          icon={ServerCog}
          tone="slate"
          onClick={() => setSelectedLocation(null)}
        />
        <SummaryCard
          label="Grupos com offline"
          value={devicesQuery.isLoading ? "—" : stats.groupsWithOffline}
          hint={
            stats.offlineDevices > 0
              ? `${stats.offlineDevices} equipamento${stats.offlineDevices === 1 ? "" : "s"} indisponível${stats.offlineDevices === 1 ? "" : "is"}`
              : "Nenhum equipamento offline"
          }
          icon={WifiOff}
          tone={stats.groupsWithOffline > 0 ? "red" : "emerald"}
          active={offlineOnly}
          onClick={() => setOfflineOnly(current => !current)}
        />
        <SummaryCard
          label="Sem localização"
          value={devicesQuery.isLoading ? "—" : stats.unassignedCount}
          hint={
            stats.unassignedCount > 0
              ? "Aguardando atribuição a um grupo"
              : "Todos os dispositivos organizados"
          }
          icon={MapPinOff}
          tone={stats.unassignedCount > 0 ? "amber" : "emerald"}
          active={selectedLocation === UNASSIGNED_LABEL}
          onClick={() =>
            stats.unassignedCount > 0 ? selectGroup(UNASSIGNED_LABEL) : undefined
          }
        />
      </section>

      {/* Barra de pesquisa, filtros e índice visual */}
      <Card className="rounded-2xl border-border bg-card shadow-sm">
        <CardContent className="space-y-4 p-[var(--card-padding)]">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Pesquisar grupo, nome do dispositivo, IP, tipo ou modelo..."
                className="h-10 rounded-xl border-border pl-9 pr-9"
                aria-label="Pesquisar grupos e dispositivos"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  aria-label="Limpar pesquisa"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOfflineOnly(current => !current)}
                className={`h-10 rounded-xl ${
                  offlineOnly
                    ? "border-destructive/50 bg-destructive/10 text-destructive"
                    : "border-border text-muted-foreground"
                }`}
              >
                <WifiOff className="mr-1.5 h-4 w-4" />
                Apenas offline
              </Button>

              <select
                value={sortBy}
                onChange={event => setSortBy(event.target.value as GroupSort)}
                className="h-10 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                aria-label="Ordenar grupos"
              >
                <option value="offline_first">Offline primeiro</option>
                <option value="count_desc">Mais dispositivos</option>
                <option value="name">Nome (A–Z)</option>
              </select>

              {groups.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={toggleAllGroups}
                  className="h-10 rounded-xl"
                >
                  {allExpanded ? (
                    <>
                      <ChevronsDownUp className="mr-1.5 h-4 w-4" />
                      Recolher todos
                    </>
                  ) : (
                    <>
                      <ChevronsUpDown className="mr-1.5 h-4 w-4" />
                      Expandir todos
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>

          {showAddLocation && (
            <div className="flex flex-col gap-2 rounded-xl border border-primary/25 bg-primary/[0.04] p-3 sm:flex-row sm:items-center">
              <span className="shrink-0 text-xs font-medium text-foreground">
                Nova localização:
              </span>
              <Input
                value={newLocation}
                onChange={event => setNewLocation(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Enter") addLocation();
                  if (event.key === "Escape") setShowAddLocation(false);
                }}
                autoFocus
                placeholder="Ex.: Almoxarifado, Recepção 2º andar..."
                className="h-9 max-w-sm rounded-lg border-border bg-background"
              />
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={addLocation}
                  disabled={!newLocation.trim()}
                  className="h-9 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar local
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowAddLocation(false)}
                  className="h-9 rounded-lg text-muted-foreground"
                >
                  Cancelar
                </Button>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Depois, atribua o local no card do dispositivo.
              </span>
            </div>
          )}

          {/* Índice visual dos grupos */}
          <div className="space-y-2.5 border-t border-border/70 pt-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Grupos encontrados
                </span>
                <Badge
                  variant="secondary"
                  className="rounded-full px-2 py-0 font-mono text-[10px] tabular-nums"
                >
                  {indexGroups.length}
                </Badge>
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <X className="h-3 w-3" />
                  Limpar filtros
                </button>
              )}
            </div>

            {devicesQuery.isLoading ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Skeleton key={index} className="h-20 rounded-xl" />
                ))}
              </div>
            ) : indexGroups.length === 0 && emptyAddedLocations.length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground">
                Nenhum grupo corresponde à pesquisa atual.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {indexGroups.map(group => {
                  const isSelected = selectedLocation === group.name;
                  const hasOffline = group.offline > 0;
                  return (
                    <button
                      key={group.name}
                      type="button"
                      onClick={() => selectGroup(group.name)}
                      className={`group flex flex-col justify-between gap-2 rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        isSelected
                          ? "border-primary bg-accent ring-2 ring-primary/30"
                          : hasOffline
                            ? "border-destructive/35 bg-destructive/[0.04] hover:border-destructive/60"
                            : group.isUnassigned
                              ? "border-amber-500/35 bg-amber-500/[0.05] hover:border-amber-500/60"
                              : "border-border bg-muted/25 hover:border-primary/40 hover:bg-muted/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-1 text-sm font-semibold text-foreground">
                          {group.name}
                        </span>
                        <span className="shrink-0 rounded-full bg-background/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground tabular-nums">
                          {group.total}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          {group.online > 0 && (
                            <div
                              className="h-full bg-emerald-500"
                              style={{
                                width: `${(group.online / group.total) * 100}%`,
                              }}
                            />
                          )}
                          {group.unknown > 0 && (
                            <div
                              className="h-full bg-amber-400"
                              style={{
                                width: `${(group.unknown / group.total) * 100}%`,
                              }}
                            />
                          )}
                          {group.offline > 0 && (
                            <div
                              className="h-full bg-destructive"
                              style={{
                                width: `${(group.offline / group.total) * 100}%`,
                              }}
                            />
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px] font-medium tabular-nums">
                          <span className="text-emerald-700 dark:text-emerald-400">
                            {group.online} on
                          </span>
                          {hasOffline ? (
                            <span className="inline-flex items-center gap-1 text-destructive">
                              <span className="sev-ping h-1.5 w-1.5 rounded-full bg-destructive" />
                              {group.offline} off
                            </span>
                          ) : group.unknown > 0 ? (
                            <span className="text-muted-foreground">
                              {group.unknown} s/ coleta
                            </span>
                          ) : (
                            <span className="text-muted-foreground">100%</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
                {!offlineOnly &&
                  !normalizedSearch &&
                  emptyAddedLocations.map(location => (
                    <div
                      key={location}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/[0.03] p-3 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-1 text-sm font-semibold text-foreground">
                          {location}
                        </span>
                        <span className="rounded-full bg-background px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                          0
                        </span>
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        Novo local · pronto p/ atribuir
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Lista detalhada dos grupos */}
      {devicesQuery.isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center shadow-sm">
          <MapPin className="mx-auto h-8 w-8 text-primary" />
          <p className="mt-4 text-sm font-semibold text-foreground">
            Nenhum dispositivo encontrado
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Ajuste a pesquisa, escolha outro grupo ou remova o filtro de Offline.
          </p>
          {hasActiveFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearFilters}
              className="mt-4 rounded-xl"
            >
              Limpar filtros
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(group => {
            const isCollapsed = collapsed.has(group.name);
            const hasOffline = group.offline > 0;
            const accentClass = hasOffline
              ? "border-l-4 border-l-destructive"
              : group.isUnassigned
                ? "border-l-4 border-l-amber-500"
                : "border-l-4 border-l-primary";
            const iconBoxClass = hasOffline
              ? "bg-destructive/15 text-destructive"
              : group.isUnassigned
                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                : "bg-accent text-primary";

            return (
              <Card
                key={group.name}
                className={`overflow-hidden rounded-2xl border-border bg-card shadow-sm ${accentClass}`}
              >
                <CardHeader
                  onClick={() => toggleGroup(group.name)}
                  className="cursor-pointer flex-row items-center justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-4 transition-colors hover:bg-muted/25"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconBoxClass}`}
                    >
                      {hasOffline ? (
                        <AlertTriangle className="h-4 w-4" />
                      ) : group.isUnassigned ? (
                        <MapPinOff className="h-4 w-4" />
                      ) : (
                        <MapPin className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="truncate text-base font-semibold text-foreground">
                          {group.name}
                        </CardTitle>
                        <Badge
                          variant="secondary"
                          className="rounded-full px-2 py-0 font-mono text-[11px] tabular-nums"
                        >
                          {group.total} dispositivo{group.total === 1 ? "" : "s"}
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          {group.online} online
                        </span>
                        {group.offline > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-destructive/35 bg-destructive/10 px-2 py-0.5 font-medium text-destructive">
                            <span className="h-1.5 w-1.5 rounded-full bg-destructive" />
                            {group.offline} offline
                          </span>
                        )}
                        {group.unknown > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 font-medium text-muted-foreground">
                            {group.unknown} sem coleta
                          </span>
                        )}
                        <span className="hidden text-muted-foreground sm:inline">
                          · {group.onlinePct}% disponível
                        </span>
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={event => {
                      event.stopPropagation();
                      toggleGroup(group.name);
                    }}
                    className="h-9 w-9 shrink-0 rounded-lg text-muted-foreground"
                    aria-label={
                      isCollapsed
                        ? `Expandir grupo ${group.name}`
                        : `Recolher grupo ${group.name}`
                    }
                  >
                    {isCollapsed ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronUp className="h-4 w-4" />
                    )}
                  </Button>
                </CardHeader>

                {!isCollapsed && (
                  <CardContent className="grid gap-2.5 p-4 md:grid-cols-2 xl:grid-cols-3">
                    {group.items.map(device => (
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
                          update.isPending && update.variables?.id === device.id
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
    </DashboardLayout>
  );
}

function SummaryCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  active = false,
  onClick,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: typeof MapPin;
  tone: "teal" | "emerald" | "amber" | "red" | "slate";
  active?: boolean;
  onClick?: () => void;
}) {
  const styles = {
    teal: {
      border: "border-l-primary",
      gradient: "from-primary/[0.08] via-card to-card",
      icon: "bg-primary text-primary-foreground",
      ring: "ring-2 ring-primary/40 border-primary/50",
    },
    emerald: {
      border: "border-l-emerald-500",
      gradient: "from-emerald-500/[0.09] via-card to-card",
      icon: "bg-emerald-500 text-white",
      ring: "ring-2 ring-emerald-500/40 border-emerald-500/50",
    },
    amber: {
      border: "border-l-amber-500",
      gradient: "from-amber-500/[0.1] via-card to-card",
      icon: "bg-amber-500 text-white",
      ring: "ring-2 ring-amber-500/40 border-amber-500/50",
    },
    red: {
      border: "border-l-destructive",
      gradient: "from-destructive/[0.09] via-card to-card",
      icon: "bg-destructive text-destructive-foreground",
      ring: "ring-2 ring-destructive/40 border-destructive/50",
    },
    slate: {
      border: "border-l-slate-400 dark:border-l-slate-500",
      gradient: "from-muted/60 via-card to-card",
      icon: "bg-slate-600 text-white dark:bg-slate-500",
      ring: "ring-2 ring-primary/35 border-primary/40",
    },
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex w-full items-start justify-between gap-3 rounded-2xl border border-l-4 border-border bg-gradient-to-br p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${styles.border} ${styles.gradient} ${active ? styles.ring : ""}`}
    >
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
          {value}
        </p>
        <p className="mt-1 truncate text-[11px] text-muted-foreground">{hint}</p>
      </div>
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-sm transition-transform group-hover:scale-105 ${styles.icon}`}
      >
        <Icon className="h-4 w-4" />
      </div>
    </button>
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
    <div
      className={`rounded-xl border p-3.5 transition ${
        device.status === "offline"
          ? "border-destructive/30 bg-destructive/[0.03]"
          : "border-border/70 bg-muted/15 hover:border-border hover:bg-muted/30"
      }`}
    >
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
          {(device.manufacturer || device.model) && (
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground/80">
              {[device.manufacturer, device.model].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <StatusBadge status={device.status} />
      </div>
      {editing ? (
        <div className="mt-3 space-y-2 border-t border-border/60 pt-3">
          <select
            value={editingLocation}
            onChange={event => setEditingLocation(event.target.value)}
            className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
            aria-label="Selecionar localização existente"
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
            onKeyDown={event => {
              if (event.key === "Enter" && !saving) onSave();
              if (event.key === "Escape") onCancel();
            }}
            placeholder="Ou digite uma nova localização"
            className="h-9 rounded-lg border-input bg-background"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={onSave}
              disabled={saving}
              className="h-8 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {saving ? "Salvando…" : "Salvar local"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={onCancel}
              className="h-8 rounded-lg text-muted-foreground"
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
          className="mt-2.5 -ml-2 h-8 rounded-lg px-2 text-xs text-primary hover:bg-accent"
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
      className:
        "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    },
    offline: {
      label: "Offline",
      className:
        "border-destructive/35 bg-destructive/10 text-destructive",
    },
    unknown: {
      label: "Sem coleta",
      className: "border-border bg-muted/60 text-muted-foreground",
    },
  };
  const item = map[status] || map.unknown;
  return (
    <Badge
      variant="outline"
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${item.className}`}
    >
      {item.label}
    </Badge>
  );
}
