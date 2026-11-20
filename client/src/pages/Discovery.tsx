import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { Check, Radar, RefreshCw, ShieldCheck, Square } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const labels: Record<string, string> = {
  printer: "Impressora",
  network: "Switch",
  router: "Roteador",
  access_point: "Access point",
  ups: "Nobreak",
  server: "Servidor",
  facial: "iDFace Facial",
  thermostat: "Termostato",
  other: "Outro dispositivo",
};

export default function Discovery() {
  const ranges = trpc.networkRanges.list.useQuery();
  const [rangeId, setRangeId] = useState("");
  const [community, setCommunity] = useState("public");
  const [version, setVersion] = useState<"v1" | "v2c">("v2c");
  const [port, setPort] = useState("161");
  const [timeoutMs, setTimeoutMs] = useState("1200");
  const [retries, setRetries] = useState("0");
  const [selected, setSelected] = useState<string[]>([]);
  const discovery = trpc.discovery.scan.useMutation({
    onError: error => toast.error(error.message),
  });
  const register = trpc.discovery.register.useMutation({
    onSuccess: data => {
      toast.success(
        `${data.count} dispositivo(s) cadastrado(s)${data.skipped ? ` · ${data.skipped} duplicado(s) ignorado(s)` : ""}`
      );
      setSelected([]);
      discovery.reset();
    },
    onError: error => toast.error(error.message),
  });
  const results = discovery.data?.results ?? [];
  const toggle = (ip: string) =>
    setSelected(current =>
      current.includes(ip)
        ? current.filter(item => item !== ip)
        : [...current, ip]
    );
  const scan = (event: React.FormEvent) => {
    event.preventDefault();
    if (!rangeId) return toast.error("Selecione uma rede autorizada");
    setSelected([]);
    discovery.mutate({
      networkRangeId: Number(rangeId),
      community,
      snmpVersion: version,
      port: Number(port),
      timeoutMs: Number(timeoutMs),
      retries: Number(retries),
    });
  };
  const selectedResults = results.filter(item =>
    selected.includes(item.ipAddress)
  );
  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1280px] px-5 py-7 lg:px-9 lg:py-9">
        <header className="mb-8">
          <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-[#0e5a63]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0e5a63]" />{" "}
            Descoberta autorizada
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#203033] lg:text-[38px]">
            Descoberta de dispositivos
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#6d7975]">
            Varra somente as redes cadastradas, identifique os equipamentos via
            SNMP e encaminhe cada seleção ao módulo correto.
          </p>
        </header>
        <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
          <Card className="h-fit rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <CardHeader className="border-b border-[#edf0eb] px-6 py-5">
              <CardTitle className="flex items-center gap-2 text-lg text-[#203033]">
                <ShieldCheck className="h-5 w-5 text-[#0e5a63]" /> Parâmetros
                SNMP
              </CardTitle>
            </CardHeader>
            <CardContent className="px-6 py-5">
              <form onSubmit={scan} className="space-y-4">
                <Field label="Rede autorizada">
                  <select
                    value={rangeId}
                    onChange={e => setRangeId(e.target.value)}
                    className="h-9 w-full rounded-md border border-[#dce0d9] bg-white px-3 text-sm"
                    required
                  >
                    <option value="">Selecione em /redes</option>
                    {ranges.data?.map(range => (
                      <option key={range.id} value={range.id}>
                        {range.cidr}
                        {range.name ? ` · ${range.name}` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Comunidade SNMP">
                  <select
                    value={
                      community === "public" || community === "zabbix"
                        ? community
                        : "custom"
                    }
                    onChange={e =>
                      setCommunity(
                        e.target.value === "custom" ? "" : e.target.value
                      )
                    }
                    className="h-9 w-full rounded-md border border-[#dce0d9] bg-white px-3 text-sm"
                  >
                    <option value="public">public</option>
                    <option value="zabbix">zabbix</option>
                    <option value="custom">Outra comunidade…</option>
                  </select>
                  {community !== "public" && community !== "zabbix" && (
                    <Input
                      value={community}
                      onChange={e => setCommunity(e.target.value)}
                      placeholder="Digite a comunidade SNMP"
                      className="mt-2"
                      required
                    />
                  )}
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Versão">
                    <select
                      value={version}
                      onChange={e => setVersion(e.target.value as "v1" | "v2c")}
                      className="h-9 w-full rounded-md border border-[#dce0d9] bg-white px-3 text-sm"
                    >
                      <option value="v1">SNMPv1</option>
                      <option value="v2c">SNMPv2c</option>
                    </select>
                  </Field>
                  <Field label="Porta">
                    <Input
                      type="number"
                      min="1"
                      max="65535"
                      value={port}
                      onChange={e => setPort(e.target.value)}
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Timeout (ms)">
                    <Input
                      type="number"
                      min="250"
                      max="10000"
                      value={timeoutMs}
                      onChange={e => setTimeoutMs(e.target.value)}
                    />
                  </Field>
                  <Field label="Tentativas">
                    <Input
                      type="number"
                      min="0"
                      max="3"
                      value={retries}
                      onChange={e => setRetries(e.target.value)}
                    />
                  </Field>
                </div>
                <Button
                  disabled={discovery.isPending}
                  className="h-11 w-full rounded-xl bg-[#0e5a63] text-white hover:bg-[#0a4750]"
                >
                  <Radar className="mr-2 h-4 w-4" />
                  {discovery.isPending
                    ? "Varredura em andamento…"
                    : "Iniciar varredura"}
                </Button>
              </form>
              <p className="mt-4 text-xs leading-5 text-[#87918d]">
                A descoberta ignora rede, broadcast e hosts fora da faixa
                cadastrada e não exibe IPs já cadastrados. O limite por
                varredura é de 4.096 endereços.
              </p>
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <CardHeader className="flex-row items-center justify-between border-b border-[#edf0eb] px-6 py-5">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#87918d]">
                  Resultados encontrados
                </p>
                <CardTitle className="mt-2 text-lg text-[#203033]">
                  Equipamentos SNMP{" "}
                  <span className="ml-2 font-mono text-sm font-normal text-[#87918d]">
                    {results.length}
                  </span>
                </CardTitle>
              </div>
              {results.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setSelected(
                      selected.length === results.length
                        ? []
                        : results.map(item => item.ipAddress)
                    )
                  }
                  className="rounded-lg"
                >
                  {selected.length === results.length
                    ? "Limpar seleção"
                    : "Selecionar todos"}
                </Button>
              )}
            </CardHeader>
            <CardContent className="p-0">
              {discovery.isPending ? (
                <div className="flex flex-col items-center px-6 py-16 text-center">
                  <RefreshCw className="h-7 w-7 animate-spin text-[#0e5a63]" />
                  <p className="mt-4 text-sm font-semibold text-[#203033]">
                    Consultando os IPs autorizados…
                  </p>
                  <p className="mt-2 text-xs text-[#87918d]">
                    A velocidade é limitada para não sobrecarregar a rede.
                  </p>
                </div>
              ) : results.length === 0 ? (
                <div className="flex flex-col items-center px-6 py-16 text-center">
                  <Radar className="h-8 w-8 text-[#0e5a63]" />
                  <p className="mt-4 text-sm font-semibold text-[#203033]">
                    Nenhum resultado nesta sessão
                  </p>
                  <p className="mt-2 max-w-md text-sm leading-6 text-[#87918d]">
                    Escolha uma rede cadastrada em /redes e execute uma
                    varredura para começar.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#edf0eb]">
                  {results.map(item => (
                    <button
                      type="button"
                      key={item.ipAddress}
                      onClick={() => toggle(item.ipAddress)}
                      className={`flex w-full items-center gap-4 px-6 py-4 text-left transition hover:bg-[#fbfbf9] ${selected.includes(item.ipAddress) ? "bg-[#f0f8f6]" : ""}`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${selected.includes(item.ipAddress) ? "border-[#0e5a63] bg-[#0e5a63] text-white" : "border-[#dce0d9] text-transparent"}`}
                      >
                        <Check className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[#203033]">
                          {item.name}
                        </span>
                        <span className="mt-1 block truncate font-mono text-xs text-[#87918d]">
                          {item.ipAddress} ·{" "}
                          {item.manufacturer || "Fabricante não identificado"}
                          {item.model ? ` · ${item.model}` : ""}
                        </span>
                      </span>
                      <Badge
                        variant="outline"
                        className="rounded-full border-[#bcd2cf] bg-[#f4faf8] text-[11px] text-[#0e5a63]"
                      >
                        {labels[item.deviceType] || labels.other}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
            {selectedResults.length > 0 && (
              <div className="flex flex-col gap-3 border-t border-[#edf0eb] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-[#6d7975]">
                  <strong className="text-[#203033]">
                    {selectedResults.length}
                  </strong>{" "}
                  selecionado(s); o tipo define a rota do cadastro.
                </p>
                <Button
                  disabled={register.isPending}
                  onClick={() =>
                    register.mutate({
                      devices: selectedResults.map(item => ({
                        ...item,
                        port: Number(port),
                        snmpVersion: version,
                        snmpCommunity: community,
                      })),
                    })
                  }
                  className="rounded-xl bg-[#0e5a63] text-white hover:bg-[#0a4750]"
                >
                  {register.isPending
                    ? "Cadastrando…"
                    : "Cadastrar selecionados"}
                </Button>
              </div>
            )}
          </Card>
        </div>
        <p className="mt-5 text-xs leading-5 text-[#87918d]">
          Impressoras vão para /impressoras; switches, roteadores e access
          points para /rede; nobreaks para /nobreaks; servidores para
          /servidores; demais equipamentos para /outros.
        </p>
      </div>
    </DashboardLayout>
  );
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-xs font-medium text-[#55635e]">{label}</Label>
      {children}
    </div>
  );
}
