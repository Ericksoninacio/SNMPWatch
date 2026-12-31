import { ENV } from "../../_core/env";

type IdFaceResponse = {
  session?: string;
  actions?: Array<{ action?: string; status?: string }>;
  error?: string;
  code?: number;
};

function deviceBaseUrl(ipAddress: string) {
  const port = Number(ENV.idfaceApiPort);
  return `${ENV.idfaceApiProtocol}://${ipAddress}${port === 80 ? "" : `:${port}`}`;
}

async function requestJson(
  url: string,
  body: Record<string, unknown>,
  signal: AbortSignal
): Promise<IdFaceResponse> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const text = await response.text();
  let data: IdFaceResponse = {};
  if (text) {
    try {
      data = JSON.parse(text) as IdFaceResponse;
    } catch {
      throw new Error(`Resposta inválida do iDFace (HTTP ${response.status})`);
    }
  }
  if (!response.ok)
    throw new Error(data.error || `iDFace respondeu HTTP ${response.status}`);
  return data;
}

export async function openIdFaceDoor(ipAddress: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ENV.idfaceApiTimeoutMs);
  const baseUrl = deviceBaseUrl(ipAddress);
  let session: string | undefined;
  try {
    const login = await requestJson(
      `${baseUrl}/login.fcgi`,
      { login: ENV.idfaceApiUsername, password: ENV.idfaceApiPassword },
      controller.signal
    );
    session = login.session;
    if (!session) throw new Error("O iDFace não retornou uma sessão válida");

    const result = await requestJson(
      `${baseUrl}/execute_actions.fcgi?session=${encodeURIComponent(session)}`,
      {
        actions: [{ action: "sec_box", parameters: "id=65793, reason=3" }],
      },
      controller.signal
    );
    const action = result.actions?.[0];
    if (action?.status === "denied")
      throw new Error("O iDFace recusou a abertura da porta");
    return { success: true as const, status: action?.status ?? "executed" };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError")
      throw new Error("Tempo limite excedido ao comunicar com o iDFace");
    throw error;
  } finally {
    clearTimeout(timeout);
    if (session) {
      void fetch(
        `${baseUrl}/logout.fcgi?session=${encodeURIComponent(session)}`,
        { method: "POST" }
      ).catch(() => undefined);
    }
  }
}
