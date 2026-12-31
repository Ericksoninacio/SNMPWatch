/**
 * Mantém a tela do celular sempre ligada enquanto o sistema estiver aberto.
 *
 * Usa a Screen Wake Lock API (`navigator.wakeLock`):
 *
 * - `requestWakeLock()` pede o lock de "tela" para o dispositivo não apagar.
 * - `releaseWakeLock()` libera o lock e interrompe as re-solicitações.
 * - Quando a aba fica oculta, o navegador libera o lock automaticamente;
 *   quando a aba volta a ficar visível, este módulo re-solicita sozinho.
 *
 * Suporte: Chrome/Edge (Android e desktop), Safari 16.4+ (iOS e macOS) e
 * Firefox (Android). Em navegadores sem suporte, as funções degradam
 * graciosamente (retornam `false` / não fazem nada) sem quebrar a página.
 */

/** Sentinel do lock devolvido pelo navegador enquanto a tela está travada. */
let sentinel: WakeLockSentinel | null = null;

/**
 * `true` enquanto o app "quer" a tela ligada. É esta bandeira que orienta as
 * re-solicitações automáticas (quando a aba volta a ficar visível ou quando o
 * navegador libera o lock inesperadamente).
 */
let wanted = false;

/** Garante que os listeners globais sejam registrados uma única vez. */
let listenersBound = false;

/** Evita que chamadas simultâneas criem locks duplicados. */
let requestInProgress: Promise<boolean> | null = null;

/** Verifica se o navegador suporta a Screen Wake Lock API. */
export function isWakeLockSupported(): boolean {
  return typeof navigator !== "undefined" && "wakeLock" in navigator;
}

/** Indica se o lock de tela está ativo neste momento. */
export function isWakeLockActive(): boolean {
  return sentinel !== null && !sentinel.released;
}

/**
 * Solicita o lock de tela. Pode ser chamada várias vezes sem problema: se o
 * lock já estiver ativo, apenas retorna `true`.
 *
 * Retorna `false` quando a API não é suportada, quando a aba está oculta (o
 * navegador rejeita o pedido — ele será re-solicitado ao voltar a ficar
 * visível) ou quando o navegador recusa por qualquer motivo.
 */
export async function requestWakeLock(): Promise<boolean> {
  wanted = true;
  bindListeners();
  return acquire();
}

/**
 * Libera o lock de tela e interrompe as re-solicitações automáticas.
 * Chame quando quiser desligar o comportamento (ex.: ao desmontar o app).
 */
export async function releaseWakeLock(): Promise<void> {
  wanted = false;
  const current = sentinel;
  sentinel = null;
  if (!current) return;
  try {
    await current.release();
  } catch (error) {
    // O lock pode já ter sido liberado pelo navegador; para quem chamou,
    // isso não é um erro — apenas registra para depuração.
    console.warn("[wakeLock] Falha ao liberar o lock:", error);
  }
}

/** Tenta obter o lock, evitando requisições duplicadas simultâneas. */
function acquire(): Promise<boolean> {
  if (requestInProgress) return requestInProgress;
  requestInProgress = doAcquire().finally(() => {
    requestInProgress = null;
  });
  return requestInProgress;
}

/** Executa de fato a solicitação ao navegador. */
async function doAcquire(): Promise<boolean> {
  if (!isWakeLockSupported()) return false;

  // O navegador só aceita a solicitação com a aba visível. Quando ela voltar,
  // o listener de "visibilitychange" tenta de novo automaticamente.
  if (document.visibilityState !== "visible") return false;

  // Já está ativo: nada a fazer.
  if (isWakeLockActive()) return true;

  try {
    const lock = await navigator.wakeLock.request("screen");

    // Se `releaseWakeLock()` foi chamada enquanto a solicitação estava em
    // voo, descarta o lock imediatamente para não deixar a tela presa.
    if (!wanted) {
      await lock.release().catch(() => undefined);
      return false;
    }

    sentinel = lock;

    // O navegador pode liberar o lock inesperadamente (aba oculta, economia
    // de bateria etc.). Nesse caso, tenta obter de novo se ainda for desejado.
    lock.addEventListener("release", () => handleSentinelRelease(lock));
    return true;
  } catch (error) {
    sentinel = null;
    // Erros comuns: "NotAllowedError" (documento oculto/sem permissão) e
    // "NotSupportedError" (recurso indisponível). Não lançamos o erro para
    // cima — manter a tela ligada é um recurso de conveniência, nunca deve
    // quebrar o sistema.
    console.warn("[wakeLock] Não foi possível ativar o lock de tela:", error);
    return false;
  }
}

/**
 * Chamado quando o navegador libera o lock inesperadamente. Se o app ainda
 * quiser o lock e a aba estiver visível, tenta obtê-lo novamente.
 */
function handleSentinelRelease(released: WakeLockSentinel): void {
  // Ignora eventos de locks antigos, já substituídos ou liberados
  // explicitamente (nesses casos a bandeira/estado já foi ajustada).
  if (sentinel === released) sentinel = null;
  if (wanted && document.visibilityState === "visible") void acquire();
}

/** Re-solicita o lock quando a aba volta a ficar visível. */
function handleVisibilityChange(): void {
  if (wanted && document.visibilityState === "visible") void acquire();
}

/** Registra os listeners globais uma única vez (duram a vida da página). */
function bindListeners(): void {
  if (listenersBound) return;
  listenersBound = true;
  document.addEventListener("visibilitychange", handleVisibilityChange);
}