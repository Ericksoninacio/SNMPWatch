import type { Express, Request, Response } from "express";
import { getServerNetworkInfo, refreshServerNetworkInfo } from "../infrastructure/integrations/networkInfo";
import { sdk } from "../_core/sdk";

/**
 * Rotas REST para o card "Endereços de rede do servidor" da tela de
 * Configurações. Toda a obtenção de IPs é feita aqui no servidor, de forma
 * assíncrona e não-bloqueante, evitando que a página trave ao abrir.
 *
 * As rotas são protegidas pela mesma autenticação por cookie de sessão usada
 * pelo restante da API (sdk.authenticateRequest), com suporte ao fallback
 * Bearer para navegadores que bloqueiam cookies.
 */

async function isAuthenticated(req: Request): Promise<boolean> {
  try {
    await sdk.authenticateRequest(req);
    return true;
  } catch {
    return false;
  }
}

export function registerServerNetworkRoutes(app: Express) {
  /**
   * GET /api/server-network
   * Retorna imediatamente o último IP público em cache (ou null enquanto
   * carrega pela primeira vez), a data/hora da última consulta, a fonte
   * (api.ipify.org), o booleano `updating` e a lista de IPs privados locais.
   * Se o cache estiver expirado (> 5 min), a atualização é disparada em
   * background sem ser aguardada nesta resposta.
   */
  app.get("/api/server-network", async (req: Request, res: Response) => {
    if (!(await isAuthenticated(req))) {
      res.status(401).json({ error: "Não autenticado" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json(getServerNetworkInfo());
  });

  /**
   * POST /api/server-network/refresh
   * Força a reconsulta imediata do IP público (mesmo timeout curto de 3s) e
   * devolve os dados atualizados. Se a consulta externa falhar ou der
   * timeout, mantém o último IP público válido em cache.
   */
  app.post(
    "/api/server-network/refresh",
    async (req: Request, res: Response) => {
      if (!(await isAuthenticated(req))) {
        res.status(401).json({ error: "Não autenticado" });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      try {
        res.json(await refreshServerNetworkInfo());
      } catch (error) {
        res.status(502).json({
          error:
            error instanceof Error
              ? error.message
              : "Falha ao atualizar o IP público",
        });
      }
    }
  );
}
