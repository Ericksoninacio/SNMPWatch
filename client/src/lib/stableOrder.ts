import { useMemo, useRef } from "react";

type StableKey = string | number;

/**
 * Mantém a ordem dos itens já conhecidos entre refetches.
 * Itens novos entram na ordem em que chegam ao final da lista.
 * A ordem só é recalculada quando resetKey muda (por exemplo, ao trocar
 * explicitamente o critério de ordenação).
 */
export function useStableOrder<T>(
  items: readonly T[],
  getKey: (item: T) => StableKey,
  resetKey: string,
  compare?: (left: T, right: T) => number
) {
  const orderRef = useRef<StableKey[]>([]);
  const resetRef = useRef(resetKey);

  return useMemo(() => {
    const byKey = new Map(items.map(item => [getKey(item), item]));

    if (resetRef.current !== resetKey || orderRef.current.length === 0) {
      const ordered = [...items].sort(compare);
      orderRef.current = ordered.map(getKey);
      resetRef.current = resetKey;
      return ordered;
    }

    const existingKeys = orderRef.current.filter(key => byKey.has(key));
    const existing = new Set(existingKeys);
    const newKeys = items
      .map(getKey)
      .filter(key => !existing.has(key));
    orderRef.current = [...existingKeys, ...newKeys];

    return orderRef.current
      .map(key => byKey.get(key))
      .filter((item): item is T => item !== undefined);
  }, [compare, getKey, items, resetKey]);
}
