import { router } from "../_core/trpc";
import { AI_PROVIDER_DEFAULTS, encryptAiToken, listAiProvidersForClient, testAiConnection } from "../infrastructure/integrations/aiProviders";
import { deleteAiProvider, getAiProvider, removeAiProviderToken, saveAiProvider, setAiProviderActive, setDefaultAiProvider } from "../infrastructure/repositories/ai";

import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure } from "./shared";

export const aiRouter = router({
  /** Lista todos os provedores cadastrados (sem expor tokens). */
  providers: localAdminProcedure.query(() => listAiProvidersForClient()),
  /** Presets disponíveis para adicionar um novo provedor. */
  presets: localAdminProcedure.query(() => AI_PROVIDER_DEFAULTS),
  /** Lista modelos disponíveis baseado no endereço da API. */
  listModels: localAdminProcedure
    .input(z.object({ 
      apiBaseUrl: z.string().url(), 
      token: z.string().optional(),
      hasStoredToken: z.boolean().optional()
    }))
    .query(async ({ input }) => {
      const baseUrl = input.apiBaseUrl.replace(/\/chat\/completions\/?$/, "").replace(/\/$/, "");
      
      // Determinar tipo de API baseado na URL
      const isNvidia = baseUrl.includes("integrate.api.nvidia.com");
      const isGroq = baseUrl.includes("api.groq.com");
      
      // Groq requer token (novo ou armazenado)
      if (isGroq && !input.token && !input.hasStoredToken) {
        return { models: [], source: "groq", requiresToken: true };
      }
      
      try {
        const headers: Record<string, string> = { "Accept": "application/json" };
        
        // Adicionar token se fornecido
        if (input.token) {
          headers["Authorization"] = `Bearer ${input.token}`;
        }
        
        const response = await fetch(`${baseUrl}/models`, {
          headers,
          signal: AbortSignal.timeout(10_000),
        });
        
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        const data = await response.json() as { 
          data?: Array<{ 
            id: string;
            context_window?: number;
            model_type?: string;
            supports_thinking?: boolean;
            supports_tools?: boolean;
          }> 
        };
        
        // Retorna modelos com sugestões de configuração baseadas nas informações da API
        return {
          models: (data.data || []).map(model => ({
            id: model.id,
            name: model.id,
            suggestedConfig: getSuggestedConfig(model, isNvidia, isGroq),
          })).sort((a, b) => a.id.localeCompare(b.id)),
          source: isNvidia ? "nvidia" : isGroq ? "groq" : "unknown",
          requiresToken: false,
        };
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Erro ao buscar modelos: ${error instanceof Error ? error.message : "erro desconhecido"}`,
        });
      }
    }),
  /** Salva/cria um provedor. Token vazio mantém o já armazenado. */
  save: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        id: z.number().int().positive().optional(),
        name: z.string().trim().min(1).max(120),
        provider: z.string().trim().min(1).max(60),
        apiBaseUrl: z.string().trim().url().max(300),
        model: z.string().trim().min(1).max(160),
        token: z.string().trim().max(1000).optional(),
        temperature: z.number().min(0).max(2),
        maxCompletionTokens: z.number().int().min(128).max(8192),
        topP: z.number().min(0).max(1).optional(),
        extraPayloadJson: z.string().max(4000).nullable().optional(),
        isActive: z.boolean(),
        isDefault: z.boolean().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const current = input.id ? await getAiProvider(input.id) : undefined;
      if (input.isActive && !input.token && !current?.apiTokenEncrypted)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Informe um token válido antes de ativar o provedor",
        });
      await saveAiProvider({
        id: input.id,
        name: input.name,
        provider: input.provider,
        apiBaseUrl: input.apiBaseUrl,
        model: input.model,
        apiTokenEncrypted: input.token
          ? encryptAiToken(input.token)
          : undefined,
        temperature: input.temperature,
        maxCompletionTokens: input.maxCompletionTokens,
        topP: input.topP,
        extraPayloadJson: input.extraPayloadJson ?? null,
        isActive: input.isActive,
        isDefault: input.isDefault,
      });
      return { success: true as const };
    }),
  /** Define qual provedor é o ativo/padrão para explicar alertas. */
  setDefault: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      await setDefaultAiProvider(input.id);
      return { success: true as const };
    }),
  /** Ativa/desativa individualmente um provedor. */
  setActive: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({ id: z.number().int().positive(), isActive: z.boolean() })
    )
    .mutation(async ({ input }) => {
      await setAiProviderActive(input.id, input.isActive);
      return { success: true as const };
    }),
  /** Remove a credencial (token) de um provedor sem excluí-lo. */
  removeToken: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      await removeAiProviderToken(input.id);
      return { success: true as const };
    }),
  /** Exclui um provedor cadastrado. */
  remove: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      await deleteAiProvider(input.id);
      return { success: true as const };
    }),
  /** Testa a conexão de um provedor específico. */
  test: localAdminProcedure
    .input(
      z.object({
        providerId: z.number().int().positive().optional(),
        apiBaseUrl: z.string().trim().url().max(300).optional(),
        model: z.string().trim().min(1).max(160).optional(),
        token: z.string().trim().max(1000).optional(),
        temperature: z.number().min(0).max(2).optional(),
        maxCompletionTokens: z.number().int().min(128).max(8192).optional(),
        topP: z.number().min(0).max(1).optional(),
        extraPayloadJson: z.string().max(4000).nullable().optional(),
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await testAiConnection(input);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Falha no teste de conexão",
        });
      }
    }),
});


interface ModelInfo {
  id: string;
  context_window?: number;
  model_type?: string;
  supports_thinking?: boolean;
  supports_tools?: boolean;
}

function getSuggestedConfig(model: ModelInfo, isNvidia: boolean, isGroq: boolean) {
  const lowerId = model.id.toLowerCase();
  const modelType = model.model_type?.toLowerCase() || "";
  
  // Se a API fornece informações estruturadas, use-as
  if (model.context_window || model.model_type) {
    const extraPayload: Record<string, unknown> = {};
    
    // Adicionar enable_thinking se suportado
    if (model.supports_thinking) {
      extraPayload.chat_template_kwargs = { enable_thinking: true };
    }
    
    // Adicionar parallel_tool_calls se suportado e for NVIDIA
    if (model.supports_tools && isNvidia) {
      extraPayload.parallel_tool_calls = true;
    }
    
    // Determinar maxTokens baseado no context_window
    let maxTokens = 2048;
    if (model.context_window) {
      // Usar 50% do context_window, mas máximo de 8192
      maxTokens = Math.min(Math.floor(model.context_window * 0.5), 8192);
      maxTokens = Math.max(maxTokens, 512); // Mínimo de 512
    }
    
    // Determinar temperatura baseado no tipo de modelo
    let temperature = 0.5;
    if (modelType === "vlm" || lowerId.includes("vision") || lowerId.includes("vl")) {
      temperature = isNvidia ? 1 : 0.5;
    } else if (modelType === "reasoning" || lowerId.includes("reason") || lowerId.includes("nemotron")) {
      temperature = 1;
    } else if (lowerId.includes("embed")) {
      temperature = 0;
      maxTokens = Math.min(maxTokens, 512);
    }
    
    return {
      temperature,
      topP: isNvidia && (modelType === "vlm" || modelType === "reasoning") ? 0.95 : 1,
      maxCompletionTokens: maxTokens,
      extraPayloadJson: Object.keys(extraPayload).length > 0 ? JSON.stringify(extraPayload) : null,
    };
  }
  
  // Fallback: usar heurísticas baseadas no nome do modelo
  if (isNvidia) {
    // Modelos de visão (VLM)
    if (lowerId.includes("vl") || lowerId.includes("vision")) {
      return {
        temperature: 1,
        topP: 0.95,
        maxCompletionTokens: 4096,
        extraPayloadJson: JSON.stringify({
          chat_template_kwargs: { enable_thinking: true },
          parallel_tool_calls: true,
        }),
      };
    }
    
    // Modelos de raciocínio (reasoning)
    if (lowerId.includes("reason") || lowerId.includes("nemotron")) {
      return {
        temperature: 1,
        topP: 0.95,
        maxCompletionTokens: 8192,
        extraPayloadJson: JSON.stringify({
          chat_template_kwargs: { enable_thinking: true },
        }),
      };
    }
    
    // Modelos de embedding
    if (lowerId.includes("embed")) {
      return {
        temperature: 0,
        topP: 1,
        maxCompletionTokens: 512,
        extraPayloadJson: null,
      };
    }
  }
  
  if (isGroq) {
    // Modelos Llama grandes
    if (lowerId.includes("llama-3.3") || lowerId.includes("70b")) {
      return {
        temperature: 0.5,
        topP: 1,
        maxCompletionTokens: 8192,
        extraPayloadJson: null,
      };
    }
    
    // Modelos de visão
    if (lowerId.includes("vision")) {
      return {
        temperature: 0.5,
        topP: 1,
        maxCompletionTokens: 4096,
        extraPayloadJson: null,
      };
    }
    
    // Modelos menores/rápidos
    if (lowerId.includes("8b") || lowerId.includes("9b")) {
      return {
        temperature: 0.7,
        topP: 1,
        maxCompletionTokens: 4096,
        extraPayloadJson: null,
      };
    }
  }
  
  // Configuração padrão
  return {
    temperature: 0.5,
    topP: 1,
    maxCompletionTokens: 2048,
    extraPayloadJson: null,
  };
}