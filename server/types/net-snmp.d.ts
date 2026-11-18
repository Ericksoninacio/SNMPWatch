declare module "net-snmp" {
  export const Version1: number;
  export const Version2c: number;
  export function createSession(
    target: string,
    community: string,
    options?: Record<string, unknown>
  ): {
    get(
      oids: string[],
      callback: (
        error: Error | null,
        varbinds: Array<{ oid: string; value: unknown }>
      ) => void
    ): void;
    close(): void;
  };
}
