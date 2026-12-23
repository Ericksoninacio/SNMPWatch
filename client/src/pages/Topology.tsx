import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { ArrowLeft, ArrowRight, Cable, CircleAlert, Columns3, Download, Maximize2, Minus, Minimize2, Plus, Radio, RefreshCw, Router, ShieldCheck, Wifi } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent, WheelEvent } from "react";

type Point = { x: number; y: number };
type LinkHoverDetails = {
  x: number;
  y: number;
  originName: string;
  originIp: string;
  localPort: string;
  remoteName: string;
  remoteIp: string;
  remotePort: string;
  systemName: string;
  chassisId: string;
  matchMethod: string;
  status: string;
};
const WIDTH = 1800;
const HEIGHT = 920;
const NODE_W = 150;
const NODE_H = 112;
const LINK_COLORS = ["#38bdf8", "#a78bfa", "#f472b6", "#fb923c", "#facc15", "#4ade80", "#2dd4bf", "#818cf8", "#e879f9", "#84cc16", "#22d3ee", "#fb7185"];

function statusColor(status: string) {
  if (status === "online") return "#21c968";
  if (status === "offline") return "#ef4444";
  return "#d8a63a";
}

function labelForPort(port: number | null, remotePort: string | null) {
  const local = port ? `Gi${port}` : "porta local";
  return `${local} ↔ ${remotePort || "porta remota"}`;
}

function ipSortKey(ip: string | null) {
  const parts = (ip ?? "").split(".").map(Number);
  return parts.length === 4 && parts.every(Number.isFinite) ? parts.reduce((value, part) => value * 256 + part, 0) : Number.MAX_SAFE_INTEGER;
}

function normalizeTopologyIdentity(value: string | null | undefined) {
  return (value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function topologyIdentityKeys(value: string | null | undefined) {
  const raw = (value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9._-]/g, "");
  if (!raw) return [];
  const keys = new Set([normalizeTopologyIdentity(raw), normalizeTopologyIdentity(raw.split(".")[0])]);
  return [...keys].filter(Boolean);
}

const TOPOLOGY_DEVICE_TYPES = ["network", "router", "access_point"] as const;

function isTopologyDevice(deviceType: string) {
  return TOPOLOGY_DEVICE_TYPES.includes(deviceType as (typeof TOPOLOGY_DEVICE_TYPES)[number]);
}

function visualForDevice(device: { deviceType: string; topologyRole: string }) {
  if (device.deviceType === "access_point" && device.topologyRole === "wireless_client")
    return { label: "Cliente sem fio", color: "#c084fc", Icon: Radio };
  if (device.deviceType === "access_point" || device.topologyRole === "access_point")
    return { label: "Access point (AP)", color: "#38bdf8", Icon: Wifi };
  if (device.deviceType === "router")
    return { label: "Roteador", color: "#fb923c", Icon: Router };
  return { label: "Switch", color: "#4ade80", Icon: Router };
}

function topologyRank(device: { deviceType: string }) {
  if (device.deviceType === "router") return 0;
  if (device.deviceType === "network") return 1;
  return 2;
}

export default function Topology() {
  const query = trpc.devices.topology.useQuery(undefined, { refetchInterval: 30000 });
  const graph = query.data;
  // Equipamentos offline permanecem no mapa para preservar o último caminho
  // conhecido e deixar o rompimento visível entre o nó e seus vizinhos.
  const allNetworkDevices = useMemo(() => graph?.devices.filter(device => isTopologyDevice(device.deviceType)) ?? [], [graph?.devices]);
  const topologyIds = useMemo(() => new Set(allNetworkDevices.map(device => device.id)), [allNetworkDevices]);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<Set<number> | null>(null);
  const selectedTopologyIds = selectedDeviceIds ?? topologyIds;
  const networkDevices = useMemo(() => allNetworkDevices.filter(device => selectedTopologyIds.has(device.id)), [allNetworkDevices, selectedTopologyIds]);
  useEffect(() => {
    setSelectedDeviceIds(current => {
      if (current === null) return null;
      return new Set(Array.from(current).filter(id => topologyIds.has(id)));
    });
  }, [topologyIds]);
  const stpByDevice = useMemo(() => new Map((graph?.stp ?? []).map(snapshot => [snapshot.deviceId, snapshot])), [graph?.stp]);
  const [positions, setPositions] = useState<Map<number, Point>>(new Map());
  const [zoom, setZoom] = useState(0.82);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [layoutMode, setLayoutMode] = useState<"map" | "tower">("tower");
  const [hoveredLink, setHoveredLink] = useState<LinkHoverDetails | null>(null);
  const dragRef = useRef<{ kind: "node" | "canvas"; id?: number; start: Point; origin?: Point } | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const syncFullscreenState = () => setIsFullscreen(document.fullscreenElement === mapContainerRef.current);
    document.addEventListener("fullscreenchange", syncFullscreenState);
    return () => document.removeEventListener("fullscreenchange", syncFullscreenState);
  }, []);
  async function toggleMapFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await mapContainerRef.current?.requestFullscreen();
  }

  const rootId = networkDevices.find(device => {
    const snapshot = stpByDevice.get(device.id);
    return snapshot?.bridgeId && snapshot.bridgeId === snapshot.rootBridgeId;
  })?.id;
  const manualCore = networkDevices.find(device => device.topologyRole === "core");
  const routerDevice = networkDevices.find(device => device.deviceType === "router");
  const switchDevice = networkDevices.find(device => device.deviceType === "network");
  const stpCore = rootId === undefined ? undefined : networkDevices.find(device => device.id === rootId);
  // A hierarquia do equipamento vem antes do IP: core manual, roteador,
  // evidência STP e switch. O IP só desempata equipamentos do mesmo tipo.
  const coreDevice = manualCore ?? routerDevice ?? stpCore ?? switchDevice ?? [...networkDevices].sort((a, b) => topologyRank(a) - topologyRank(b) || ipSortKey(a.ipAddress) - ipSortKey(b.ipAddress))[0];
  const towerAnchorId = coreDevice?.id;

  const topologyLevels = useMemo(() => {
    const deviceByName = new Map<string, number>();
    const deviceByIp = new Map<string, number>();
    networkDevices.forEach(device => {
      topologyIdentityKeys(device.name).forEach(key => deviceByName.set(key, device.id));
      topologyIdentityKeys(device.ipAddress).forEach(key => deviceByIp.set(key, device.id));
    });
    const neighbors = new Map<number, Set<number>>();
    networkDevices.forEach(device => neighbors.set(device.id, new Set()));
    (graph?.links ?? []).forEach(link => {
      if (!topologyIds.has(link.deviceId)) return;
      const remoteId = link.remoteDeviceId ?? topologyIdentityKeys(link.remoteSystemName).map(key => deviceByName.get(key)).find(Boolean) ?? topologyIdentityKeys(link.remoteManagementAddress).map(key => deviceByIp.get(key)).find(Boolean);
      if (remoteId === undefined || remoteId === link.deviceId) return;
      neighbors.get(link.deviceId)?.add(remoteId);
      neighbors.get(remoteId)?.add(link.deviceId);
    });
    const levels = new Map<number, number>();
    const parentById = new Map<number, number>();
    if (towerAnchorId === undefined) return { levels, neighbors, parentById };
    const queue = [towerAnchorId];
    levels.set(towerAnchorId, 0);
    while (queue.length) {
      const current = queue.shift()!;
      const nextLevel = (levels.get(current) ?? 0) + 1;
      for (const neighbor of neighbors.get(current) ?? []) {
        if (levels.has(neighbor)) continue;
        levels.set(neighbor, nextLevel);
        parentById.set(neighbor, current);
        queue.push(neighbor);
      }
    }
    // Quando o equipamento não possui LLDP suficiente para formar um caminho,
    // o mapa ainda respeita a hierarquia física esperada: roteador, switch,
    // access point/cliente. Não usamos o menor IP para decidir a camada.
    const anchor = networkDevices.find(device => device.id === towerAnchorId);
    const anchorRank = anchor ? topologyRank(anchor) : 0;
    for (const device of networkDevices) {
      if (levels.has(device.id)) continue;
      levels.set(device.id, Math.max(1, topologyRank(device) - anchorRank));
    }
    return { levels, neighbors, parentById };
  }, [graph?.links, networkDevices, topologyIds, towerAnchorId]);

  const computedPositions = useMemo(() => {
    if (layoutMode === "map" && positions.size === networkDevices.length && networkDevices.every(device => positions.has(device.id))) return positions;
    const next = new Map<number, Point>();
    const anchor = towerAnchorId ? networkDevices.find(device => device.id === towerAnchorId) : undefined;
    const ordered = [...networkDevices].sort((left, right) => {
      const leftLevel = topologyLevels.levels.get(left.id) ?? Number.MAX_SAFE_INTEGER;
      const rightLevel = topologyLevels.levels.get(right.id) ?? Number.MAX_SAFE_INTEGER;
      return leftLevel - rightLevel || topologyRank(left) - topologyRank(right) || ipSortKey(left.ipAddress) - ipSortKey(right.ipAddress);
    });
    if (layoutMode === "map") {
      const layerSize = Math.max(1, Math.ceil(Math.sqrt(ordered.length)));
      ordered.forEach((device, index) => {
        const column = index % layerSize;
        const row = Math.floor(index / layerSize);
        next.set(device.id, { x: 170 + column * 300, y: 145 + row * 190 });
      });
      return next;
    }
    // Fat-tree: a largura de cada ramo é calculada pelos seus próprios
    // descendentes. Assim, cada pai fica acima do centro dos seus filhos,
    // em vez de todos os níveis serem centralizados no mapa inteiro.
    if (!anchor) return next;
    const childrenByParent = new Map<number, typeof ordered>();
    const knownIds = new Set(networkDevices.map(device => device.id));
    const isolatedDevices: typeof ordered = [];
    for (const device of ordered) {
      if (device.id === anchor.id) continue;
      const parentId = topologyLevels.parentById.get(device.id);
      if (parentId === undefined || !knownIds.has(parentId)) {
        isolatedDevices.push(device);
        continue;
      }
      const children = childrenByParent.get(parentId) ?? [];
      children.push(device);
      childrenByParent.set(parentId, children);
    }
    childrenByParent.forEach((children, parentId) => {
      const neighborOrder = [...(topologyLevels.neighbors.get(parentId) ?? [])];
      const orderOf = (deviceId: number) => {
        const index = neighborOrder.indexOf(deviceId);
        return index === -1 ? Number.MAX_SAFE_INTEGER : index;
      };
      children.sort((left, right) => orderOf(left.id) - orderOf(right.id) || topologyRank(left) - topologyRank(right));
    });
    const leafGap = 185;
    const leafCount = (deviceId: number): number => {
      const children = childrenByParent.get(deviceId) ?? [];
      if (children.length === 0) return 1;
      return children.reduce((total, child) => total + leafCount(child.id), 0);
    };
    const placeSubtree = (device: typeof ordered[number], left: number, depth: number): { right: number; center: number } => {
      const children = childrenByParent.get(device.id) ?? [];
      if (children.length === 0) {
        const center = left + leafGap / 2;
        next.set(device.id, { x: center, y: 95 + depth * 185 });
        return { right: left + leafGap, center };
      }
      let cursor = left;
      const centers: number[] = [];
      children.forEach(child => {
        const result = placeSubtree(child, cursor, depth + 1);
        cursor = result.right;
        centers.push(result.center);
      });
      const center = (centers[0] + centers[centers.length - 1]) / 2;
      next.set(device.id, { x: center, y: 95 + depth * 185 });
      return { right: cursor, center };
    };
    const treeWidth = Math.max(leafGap, leafCount(anchor.id) * leafGap);
    placeSubtree(anchor, WIDTH / 2 - treeWidth / 2, 0);
    const isolatedY = 95 + (Math.max(...topologyLevels.levels.values(), 0) + 1) * 185;
    const isolatedStart = WIDTH / 2 - ((isolatedDevices.length - 1) * leafGap) / 2;
    isolatedDevices.forEach((device, index) => {
      next.set(device.id, { x: isolatedStart + index * leafGap, y: isolatedY });
    });
    return next;
  }, [layoutMode, networkDevices, positions, topologyLevels, towerAnchorId]);

  const linksForRender = useMemo(() => {
    const seen = new Set<string>();
    const deviceByName = new Map<string, (typeof networkDevices)[number]>();
    const deviceByIp = new Map<string, (typeof networkDevices)[number]>();
    networkDevices.forEach(device => {
      topologyIdentityKeys(device.name).forEach(key => deviceByName.set(key, device));
      topologyIdentityKeys(device.ipAddress).forEach(key => deviceByIp.set(key, device));
    });
    return (graph?.links ?? []).flatMap(link => {
      if (!topologyIds.has(link.deviceId)) return [];
      const remote = (link.remoteDeviceId ? networkDevices.find(device => device.id === link.remoteDeviceId) : undefined)
        ?? topologyIdentityKeys(link.remoteSystemName).map(key => deviceByName.get(key)).find(Boolean)
        ?? topologyIdentityKeys(link.remoteManagementAddress).map(key => deviceByIp.get(key)).find(Boolean);
      if (!remote || remote.id === link.deviceId) return [];
      const key = [link.deviceId, remote.id].sort((a, b) => a - b).join(":");
      if (seen.has(key)) return [];
      seen.add(key);
      const port = (graph?.ports ?? []).find(item => item.deviceId === link.deviceId && item.portIndex === link.localPort);
      return [{ link, remote, port }];
    });
  }, [graph?.links, graph?.ports, networkDevices, topologyIds]);

  function handleMapWheel(event: WheelEvent<SVGSVGElement>) {
    event.preventDefault();
    setZoom(value => Math.min(1.6, Math.max(0.45, value - event.deltaY * 0.001)));
  }

  function svgPoint(event: PointerEvent<SVGElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * (WIDTH / rect.width), y: (event.clientY - rect.top) * (HEIGHT / rect.height) };
  }

  function beginNodeDrag(event: PointerEvent<SVGGElement>, id: number) {
    event.stopPropagation();
    const point = svgPoint(event);
    dragRef.current = { kind: "node", id, start: point, origin: computedPositions.get(id) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function beginCanvasDrag(event: PointerEvent<SVGSVGElement>) {
    const point = svgPoint(event);
    dragRef.current = { kind: "canvas", start: point, origin: pan };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const point = svgPoint(event);
    if (drag.kind === "canvas") {
      setPan({ x: (drag.origin?.x ?? 0) + point.x - drag.start.x, y: (drag.origin?.y ?? 0) + point.y - drag.start.y });
      return;
    }
    if (drag.id === undefined || !drag.origin) return;
    const origin = drag.origin;
    setPositions(current => new Map(current).set(drag.id!, { x: origin.x + (point.x - drag.start.x) / zoom, y: origin.y + (point.y - drag.start.y) / zoom }));
  }

  function endDrag() { dragRef.current = null; }

  function downloadJson(filename: string, data: unknown) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportTopology() {
    if (!graph) return;
    const exportedAt = new Date().toISOString();
    const stamp = exportedAt.replace(/[:.]/g, "-");
    const prefix = `snmpwatch-topologia-${stamp}`;
    const devices = graph.devices.filter(device => selectedTopologyIds.has(device.id));
    const spanningTree = graph.stp.filter(snapshot => selectedTopologyIds.has(snapshot.deviceId));
    const ports = graph.ports.filter(port => selectedTopologyIds.has(port.deviceId));
    const links = graph.links.filter(link => selectedTopologyIds.has(link.deviceId));
    const layout = {
      mode: layoutMode,
      zoom,
      pan,
      positions: Object.fromEntries(Array.from(computedPositions.entries()).map(([id, point]) => [String(id), point])),
    };
    const files = {
      devices: `${prefix}-01-dispositivos.json`,
      spanningTree: `${prefix}-02-spanning-tree.json`,
      ports: `${prefix}-03-portas-stp.json`,
      links: `${prefix}-04-enlaces-lldp.json`,
      layout: `${prefix}-05-layout.json`,
    };
    // Cada arquivo usa o mesmo exportId e o manifest informa como remontar o conjunto.
    // Credenciais SNMP e comunidades nunca são retornadas por devices.topology.
    downloadJson(`${prefix}-00-manifest.json`, {
      format: "snmpwatch-topology-parts",
      version: 1,
      exportId: prefix,
      exportedAt,
      scope: "switches-only",
      files,
      counts: { devices: devices.length, spanningTree: spanningTree.length, ports: ports.length, links: links.length },
    });
    const parts = [
      [files.devices, { exportId: prefix, type: "devices", data: devices }],
      [files.spanningTree, { exportId: prefix, type: "spanningTree", data: spanningTree }],
      [files.ports, { exportId: prefix, type: "ports", data: ports }],
      [files.links, { exportId: prefix, type: "links", data: links }],
      [files.layout, { exportId: prefix, type: "layout", data: layout }],
    ] as const;
    parts.forEach(([filename, data], index) => window.setTimeout(() => downloadJson(filename, data), (index + 1) * 180));
  }

  function exportTopologyJson() {
    if (!graph) return;
    type ExportNeighbor = {
      deviceId: number;
      name: string;
      ipAddress: string;
      macAddress: string | null;
      localPort: string | null;
      localPortIndex: number | null;
      remotePort: string | null;
      source: string;
      matchMethod: string | null;
    };
    type UnresolvedNeighbor = {
      deviceId: null;
      name: string | null;
      ipAddress: string | null;
      macAddress: string | null;
      localPort: string | null;
      localPortIndex: number;
      remotePort: string | null;
      source: string;
      matchMethod: null;
      resolved: false;
    };

    const devicesById = new Map(allNetworkDevices.map(device => [device.id, device]));
    const devicesByName = new Map<string, number>();
    const devicesByIp = new Map<string, number>();
    allNetworkDevices.forEach(device => {
      topologyIdentityKeys(device.name).forEach(key => devicesByName.set(key, device.id));
      topologyIdentityKeys(device.ipAddress).forEach(key => devicesByIp.set(key, device.id));
    });
    const neighborsByDevice = new Map<number, Map<string, ExportNeighbor>>();
    const unresolvedByDevice = new Map<number, Map<string, UnresolvedNeighbor>>();
    allNetworkDevices.forEach(device => {
      neighborsByDevice.set(device.id, new Map());
      unresolvedByDevice.set(device.id, new Map());
    });
    const addResolvedNeighbor = (
      deviceId: number,
      neighborId: number,
      localPort: string | null,
      localPortIndex: number | null,
      remotePort: string | null,
      source: string,
      matchMethod: string | null,
    ) => {
      const neighbor = devicesById.get(neighborId);
      if (!neighbor || neighborId === deviceId) return;
      const key = [neighborId, localPortIndex ?? "", localPort ?? "", remotePort ?? ""].join(":");
      neighborsByDevice.get(deviceId)?.set(key, {
        deviceId: neighbor.id,
        name: neighbor.name,
        ipAddress: neighbor.ipAddress,
        macAddress: neighbor.macAddress,
        localPort,
        localPortIndex,
        remotePort,
        source,
        matchMethod,
      });
    };

    for (const link of graph.links) {
      if (!topologyIds.has(link.deviceId)) continue;
      const remoteId = link.remoteDeviceId
        ?? topologyIdentityKeys(link.remoteSystemName).map(key => devicesByName.get(key)).find(id => id !== undefined)
        ?? topologyIdentityKeys(link.remoteManagementAddress).map(key => devicesByIp.get(key)).find(id => id !== undefined);
      const localPort = link.localPortName?.trim() || (link.localPort > 0 ? `ifIndex ${link.localPort}` : null);
      const remotePort = link.remotePortId?.trim() || null;

      if (remoteId !== undefined && devicesById.has(remoteId)) {
        addResolvedNeighbor(link.deviceId, remoteId, localPort, link.localPort || null, remotePort, link.source, link.matchMethod);
        // O LLDP é direcionado no banco, mas no mapa o enlace representa uma conexão
        // entre dois equipamentos; registre a mesma conexão nos dois lados.
        addResolvedNeighbor(remoteId, link.deviceId, remotePort, null, localPort, link.source, link.matchMethod);
        continue;
      }

      const unresolvedKey = [link.remoteSystemName ?? "", link.remoteManagementAddress ?? "", link.remoteChassisId ?? "", link.localPort, link.remotePortId ?? ""].join(":");
      unresolvedByDevice.get(link.deviceId)?.set(unresolvedKey, {
        deviceId: null,
        name: link.remoteSystemName,
        ipAddress: link.remoteManagementAddress,
        macAddress: link.remoteChassisId,
        localPort,
        localPortIndex: link.localPort,
        remotePort,
        source: link.source,
        matchMethod: null,
        resolved: false,
      });
    }

    const exportedAt = new Date().toISOString();
    const stamp = exportedAt.replace(/[:.]/g, "-");
    downloadJson(`snmpwatch-topologia-dispositivos-${stamp}.json`, {
      format: "snmpwatch-topology-json",
      version: 1,
      exportedAt,
      counts: {
        devices: allNetworkDevices.length,
        resolvedNeighborEntries: [...neighborsByDevice.values()].reduce((total, entries) => total + entries.size, 0),
        unresolvedNeighborEntries: [...unresolvedByDevice.values()].reduce((total, entries) => total + entries.size, 0),
      },
      devices: allNetworkDevices.map(device => ({
        id: device.id,
        name: device.name,
        ipAddress: device.ipAddress,
        macAddress: device.macAddress,
        deviceType: device.deviceType,
        neighbors: [...(neighborsByDevice.get(device.id)?.values() ?? [])],
        unresolvedNeighbors: [...(unresolvedByDevice.get(device.id)?.values() ?? [])],
      })),
    });
  }

  function toggleDeviceSelection(id: number) {
    setSelectedDeviceIds(current => {
      const next = new Set(current ?? topologyIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllDevices() { setSelectedDeviceIds(new Set(topologyIds)); }
  function clearDeviceSelection() { setSelectedDeviceIds(new Set()); }

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Descoberta operacional"
        title="Topologia de rede"
        fullWidthDescription
        actionsPosition="below"
        description={
          <>
            Mapa dinâmico de evidências STP e LLDP, com portas locais e remotas. Âncora:{" "}
            <strong className="font-medium text-foreground">
              {coreDevice?.name ?? "não identificado"}
            </strong>{" "}
            {manualCore
              ? "(definida no dispositivo)"
              : routerDevice
                ? "(roteador identificado pelo tipo)"
                : stpCore
                  ? "(Root Bridge confirmado por STP)"
                  : switchDevice
                    ? "(switch identificado pelo tipo)"
                    : ""}
            . Hierarquia: roteador → switch → access point/cliente.
          </>
        }
        actions={
          <>
            <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1">
              <Button
                variant={layoutMode === "tower" ? "default" : "ghost"}
                size="sm"
                onClick={() => { setLayoutMode("tower"); setPan({ x: 0, y: 0 }); }}
                className="h-8 rounded-lg"
              >
                <Columns3 className="mr-1.5 h-4 w-4" />
                Torre
              </Button>
              <Button
                variant={layoutMode === "map" ? "default" : "ghost"}
                size="sm"
                onClick={() => { setLayoutMode("map"); setPan({ x: 0, y: 0 }); }}
                className="h-8 rounded-lg"
              >
                <Cable className="mr-1.5 h-4 w-4" />
                Mapa livre
              </Button>
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setZoom(value => Math.max(0.45, value - 0.12))}
                className="h-8 w-8 rounded-lg"
                title="Reduzir zoom"
                aria-label="Reduzir zoom"
              >
                <Minus className="h-4 w-4" />
              </Button>
              <span className="min-w-[3.25rem] text-center font-mono text-xs text-muted-foreground tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setZoom(value => Math.min(1.6, value + 0.12))}
                className="h-8 w-8 rounded-lg"
                title="Aumentar zoom"
                aria-label="Aumentar zoom"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              <Button
                variant="outline"
                size="sm"
                onClick={exportTopology}
                disabled={!graph}
                className="h-10 rounded-xl"
              >
                <Download className="mr-1.5 h-4 w-4" />
                Exportar em partes
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={exportTopologyJson}
                disabled={!graph}
                className="h-10 rounded-xl"
                title="Baixar equipamentos, vizinhos e portas em um único JSON"
              >
                <Download className="mr-1.5 h-4 w-4" />
                Baixar JSON
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => query.refetch()}
                disabled={query.isFetching}
                className="h-10 rounded-xl"
              >
                <RefreshCw
                  className={`mr-1.5 h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`}
                />
                Atualizar
              </Button>
            </div>
          </>
        }
      />

        <div className="grid gap-[var(--card-gap)] md:grid-cols-4"><Card className="rounded-2xl"><CardContent className="p-[var(--card-padding)]"><p className="text-xs uppercase tracking-wider text-muted-foreground">Equipamentos</p><p className="mt-2 text-3xl font-semibold">{networkDevices.length}</p></CardContent></Card><Card className="rounded-2xl"><CardContent className="p-[var(--card-padding)]"><p className="text-xs uppercase tracking-wider text-muted-foreground">Root Bridge</p><p className="mt-2 truncate text-lg font-semibold">{networkDevices.find(device => device.id === rootId)?.name ?? "Não identificado"}</p></CardContent></Card><Card className="rounded-2xl"><CardContent className="p-[var(--card-padding)]"><p className="text-xs uppercase tracking-wider text-muted-foreground">Enlaces LLDP</p><p className="mt-2 text-3xl font-semibold">{graph?.links.length ?? 0}</p></CardContent></Card><Card className="rounded-2xl"><CardContent className="p-[var(--card-padding)]"><p className="text-xs uppercase tracking-wider text-muted-foreground">Zoom</p><p className="mt-2 text-lg font-semibold">{Math.round(zoom * 100)}%</p></CardContent></Card></div>

        <div ref={mapContainerRef} className="bg-[#202522]"><Card className="overflow-hidden rounded-2xl border-[#26322d] bg-[#202522] text-white shadow-2xl"><CardHeader className="flex-row items-center justify-between border-b border-white/10"><CardTitle className="flex items-center gap-2"><Cable className="h-5 w-5 text-[#58c878]" />Mapa dinâmico</CardTitle><div className="flex flex-wrap items-center justify-end gap-2 text-xs"><button type="button" className="rounded-lg border border-white/15 p-2 text-white/70 transition hover:bg-white/10 hover:text-white" title={isFullscreen ? "Sair da tela cheia" : "Expandir mapa para tela cheia"} aria-label={isFullscreen ? "Sair da tela cheia" : "Expandir mapa para tela cheia"} onClick={toggleMapFullscreen}>{isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button><Badge variant="outline" className="gap-1 border-white/20 text-white"><ShieldCheck className="h-3 w-3 text-[#58c878]" />Root Bridge</Badge><Badge variant="outline" className="gap-1 border-white/20 text-white"><Router className="h-3 w-3 text-[#4ade80]" />Switch</Badge><Badge variant="outline" className="gap-1 border-white/20 text-white"><Router className="h-3 w-3 text-[#fb923c]" />Roteador</Badge><Badge variant="outline" className="gap-1 border-white/20 text-white"><Wifi className="h-3 w-3 text-[#38bdf8]" />AP</Badge><Badge variant="outline" className="gap-1 border-white/20 text-white"><Radio className="h-3 w-3 text-[#c084fc]" />Cliente</Badge><Badge variant="outline" className="gap-1 border-white/20 text-white"><span className="h-2 w-2 rounded-full bg-[#21c968]" />Ativo</Badge><Badge variant="outline" className="gap-1 border-white/20 text-white"><span className="h-2 w-2 rounded-full bg-[#d8a63a]" />Bloqueado</Badge><Badge variant="outline" className="gap-1 border-white/20 text-white"><span className="h-2 w-2 rounded-full bg-[#ef4444]" />Problema</Badge></div></CardHeader><CardContent className="overflow-hidden p-0">          {networkDevices.length === 0 ? <div className="flex min-h-[520px] items-center justify-center px-6 text-sm text-white/60">Nenhum switch, roteador ou access point cadastrado para a topologia.</div> : <div className="relative"><svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-[min(72vh,820px)] min-h-[520px] w-full touch-none select-none bg-[#202522]" role="img" aria-label="Mapa dinâmico da topologia de rede" onPointerDown={beginCanvasDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onWheel={handleMapWheel}>
            <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
              <g opacity="0.12">{Array.from({ length: 40 }, (_, index) => <line key={`grid-${index}`} x1={index * 50} y1="0" x2={index * 50} y2={HEIGHT} stroke="#9db3a4" />)}{Array.from({ length: 20 }, (_, index) => <line key={`grid-y-${index}`} x1="0" y1={index * 50} x2={WIDTH} y2={index * 50} stroke="#9db3a4" />)}</g>
              {linksForRender.map(({ link, remote, port }, linkIndex) => { const source = computedPositions.get(link.deviceId); const target = computedPositions.get(remote.id); const origin = graph?.devices.find(device => device.id === link.deviceId); if (!source || !target || !origin) return null; const blocked = port?.state.includes("Blocking") || port?.role === "Alternate"; const down = origin.status === "offline" || remote.status === "offline"; const color = down ? "#ef4444" : blocked ? "#d8a63a" : LINK_COLORS[linkIndex % LINK_COLORS.length]; const label = labelForPort(link.localPort, link.remotePortId); const status = !link.matchMethod ? "Vizinho não encontrado no inventário" : !port ? "Ancorado via LLDP · porta não mapeada" : "Ancorado via LLDP"; const details: LinkHoverDetails = { x: (source.x + target.x) / 2, y: (source.y + target.y) / 2, originName: origin.name, originIp: origin.ipAddress, localPort: link.localPortName || String(link.localPort), remoteName: remote.name, remoteIp: remote.ipAddress, remotePort: link.remotePortId || "não informado", systemName: link.remoteSystemName || "não informado", chassisId: link.remoteChassisId || "não informado", matchMethod: link.matchMethod === "chassis-mac" ? "Chassis ID / MAC" : link.matchMethod === "management-ip" ? "IP de gerência" : link.matchMethod === "system-name" ? "System Name" : link.matchMethod === "reverse-lldp" ? "LLDP (lado oposto)" : "LLDP", status }; return <g key={link.id} onMouseEnter={() => setHoveredLink(details)} onMouseLeave={() => setHoveredLink(null)}>{down ? <line x1={source.x} y1={source.y} x2={target.x} y2={target.y} stroke="#ef4444" strokeWidth="10" opacity="0.22" /> : null}<line x1={source.x} y1={source.y} x2={target.x} y2={target.y} stroke={color} strokeWidth={down ? 5.5 : 1.8} strokeDasharray={blocked && !down ? "8 6" : undefined} opacity="0.95" /><line x1={source.x} y1={source.y} x2={target.x} y2={target.y} stroke="transparent" strokeWidth="16" /><title>{`${label} · ${status}${down ? " · Caminho rompido" : blocked ? " · Blocking/Alternate" : " · Enlace ativo"}`}</title></g>; })}
              {networkDevices.map(device => { const position = computedPositions.get(device.id) ?? { x: 100, y: 100 }; const snapshot = stpByDevice.get(device.id); const isRoot = rootId === device.id; const isOffline = device.status === "offline"; const hasTopologyPath = topologyLevels.levels.has(device.id); const visual = visualForDevice(device); const latency = device.snmpLatencyMs; const latencyColor = latency === null ? "#a9b8ac" : latency >= 1500 ? "#ef4444" : latency >= 500 ? "#fbbf24" : "#58c878"; const border = isRoot ? "#58c878" : isOffline ? "#ef4444" : visual.color; const NodeIcon = visual.Icon; return <g key={device.id} transform={`translate(${position.x} ${position.y})`} onPointerDown={event => beginNodeDrag(event, device.id)} className="cursor-grab active:cursor-grabbing"><rect x={-NODE_W / 2} y={-NODE_H / 2} width={NODE_W} height={NODE_H} rx="8" fill="#2b312e" stroke={border} strokeWidth={isRoot || isOffline ? 3 : 1.5} /><circle cx={-58} cy={-39} r="5" fill={statusColor(device.status)} /><NodeIcon x={-12} y={-46} width="24" height="24" stroke={visual.color} /><text x="0" y="10" textAnchor="middle" fill="#f0f6f0" fontSize="12" fontWeight="600">{device.name.slice(0, 22)}</text><text x="0" y="25" textAnchor="middle" fill="#a9b8ac" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, monospace">{device.ipAddress}</text><text x="0" y="41" textAnchor="middle" fill={latencyColor} fontSize="9" fontFamily="ui-monospace, SFMono-Regular, monospace">{latency === null ? "SNMP —" : `SNMP ${Math.round(latency)} ms`}</text><text x="0" y="55" textAnchor="middle" fill={isOffline ? "#ef4444" : isRoot ? "#58c878" : visual.color} fontSize="9">{isOffline ? `${visual.label} · OFFLINE` : isRoot ? "ROOT BRIDGE" : visual.label}</text><title>{`${device.name} · ${visual.label}${device.model ? ` · ${device.model}` : ""}${latency === null ? "" : ` · Latência SNMP ${Math.round(latency)} ms`}`}</title></g>; })}
            </g>
          </svg>{hoveredLink ? <div className="pointer-events-none absolute z-10 w-80 -translate-x-1/2 -translate-y-full rounded-xl border border-white/20 bg-[#111613]/95 p-3 text-xs text-white shadow-2xl" style={{ left: `${(hoveredLink.x / WIDTH) * 100}%`, top: `${(hoveredLink.y / HEIGHT) * 100}%` }}><p className="mb-2 font-semibold text-[#58c878]">Diagnóstico do vínculo LLDP</p><p><strong>Origem:</strong> {hoveredLink.originName} ({hoveredLink.originIp}) · porta {hoveredLink.localPort}</p><p><strong>Destino:</strong> {hoveredLink.remoteName} ({hoveredLink.remoteIp}) · porta {hoveredLink.remotePort}</p><div className="mt-2 space-y-0.5 border-t border-white/10 pt-2 text-white/70"><p>System Name: <span className="text-white">{hoveredLink.systemName}</span></p><p>Chassis ID / MAC: <span className="font-mono text-white">{hoveredLink.chassisId}</span></p><p>Match utilizado: <span className="text-white">{hoveredLink.matchMethod}</span></p><p className="mt-1 font-medium text-[#58c878]">Status: {hoveredLink.status}</p></div></div> : null}<div className="flex h-12 w-full shrink-0 items-center justify-center gap-3 border-t border-white/10 bg-[#1a201d] px-3"><span className="[writing-mode:horizontal-tb] font-mono text-[9px] uppercase tracking-[0.2em] text-white/35">Navegação</span><button type="button" className="rounded-lg border border-white/15 p-2 text-white/70 transition hover:bg-white/10 hover:text-white" title="Mover o mapa para a esquerda" onClick={() => setPan(value => ({ ...value, x: value.x - 120 }))}><ArrowLeft className="h-4 w-4" /></button><button type="button" className="rounded-lg border border-white/15 p-2 text-white/70 transition hover:bg-white/10 hover:text-white" title="Mover o mapa para a direita" onClick={() => setPan(value => ({ ...value, x: value.x + 120 }))}><ArrowRight className="h-4 w-4" /></button></div></div>}
        </CardContent></Card></div>

        <Card className="rounded-2xl"><CardHeader className="flex-row flex-wrap items-center justify-between gap-3"><div><CardTitle>Dispositivos para exportar e visualizar</CardTitle><p className="mt-1 text-sm text-muted-foreground">Marque os equipamentos de rede que deseja compartilhar e visualizar no mapa.</p></div><div className="flex items-center gap-2"><Button variant="outline" size="sm" onClick={selectAllDevices}>Selecionar todos</Button><Button variant="ghost" size="sm" onClick={clearDeviceSelection}>Limpar seleção</Button><Badge variant="secondary">{selectedTopologyIds.size} de {allNetworkDevices.length}</Badge></div></CardHeader><CardContent><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{allNetworkDevices.map(device => { const visual = visualForDevice(device); const NodeIcon = visual.Icon; return <label key={device.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-border px-3 py-3 transition hover:bg-muted/60"><input type="checkbox" checked={selectedTopologyIds.has(device.id)} onChange={() => toggleDeviceSelection(device.id)} className="h-4 w-4 accent-primary" /><NodeIcon className="h-4 w-4 shrink-0" style={{ color: visual.color }} /><span className="min-w-0"><span className="block truncate text-sm font-medium">{device.name}</span><span className="block truncate text-xs text-muted-foreground">{visual.label} · <span className="font-mono">{device.ipAddress}</span></span></span></label>; })}</div>{allNetworkDevices.length > 0 && selectedTopologyIds.size === 0 ? <p className="mt-3 text-sm text-amber-600">Nenhum equipamento selecionado. O mapa ficará vazio e a exportação ficará vazia até você marcar um equipamento.</p> : null}</CardContent></Card>

        <Card className="rounded-2xl"><CardHeader><CardTitle className="flex items-center gap-2"><CircleAlert className="h-4 w-4 text-amber-600" />Como usar o mapa</CardTitle></CardHeader><CardContent className="space-y-3 text-sm text-muted-foreground"><p>Arraste o fundo para mover o mapa e arraste qualquer equipamento para reorganizar a topologia.</p><p>Use os botões + e − para aproximar ou afastar. As linhas exibem a porta local e a porta remota quando o LLDP fornece essa informação.</p><p>Verde representa enlace ativo; âmbar tracejado representa Blocking/Alternate; vermelho forte representa caminho rompido ou equipamento indisponível. Gateway e caminho de internet continuam separados do STP.</p></CardContent></Card>
    </DashboardLayout>
  );
}
