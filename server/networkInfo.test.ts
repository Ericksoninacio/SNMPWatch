import { describe, expect, it } from "vitest";
import { fetchPublicIpv4, listLocalIpv4Addresses } from "./networkInfo";

const jsonResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

describe("listLocalIpv4Addresses", () => {
  it("retorna apenas IPv4 não-loopback e sem link-local", () => {
    const addresses = listLocalIpv4Addresses();
    expect(Array.isArray(addresses)).toBe(true);
    for (const address of addresses) {
      expect(address.address).toMatch(/^\d{1,3}(\.\d{1,3}){3}$/);
      expect(address.address.startsWith("127.")).toBe(false);
      expect(address.address.startsWith("169.254.")).toBe(false);
      expect(address.interface.length).toBeGreaterThan(0);
    }
  });
});

describe("fetchPublicIpv4", () => {
  it("usa o primeiro serviço quando responde IPv4 válido", async () => {
    const result = await fetchPublicIpv4(async url => {
      expect(url).toContain("api.ipify.org");
      return jsonResponse({ ip: "203.0.113.7" });
    });
    expect(result).toEqual({ ip: "203.0.113.7", source: "api.ipify.org" });
  });

  it("faz fallback para o segundo serviço quando o primeiro falha", async () => {
    const result = await fetchPublicIpv4(async url => {
      if (url.includes("api.ipify.org")) throw new Error("timeout");
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
        text: async () => "198.51.100.9\n",
      };
    });
    expect(result).toEqual({
      ip: "198.51.100.9",
      source: "ipv4.icanhazip.com",
    });
  });

  it("rejeita respostas que não são IPv4 (ex.: IPv6)", async () => {
    const result = await fetchPublicIpv4(async url =>
      url.includes("api.ipify.org")
        ? jsonResponse({ ip: "2001:db8::1" })
        : jsonResponse({ ip: "também-ipv6" })
    );
    expect(result.ip).toBeNull();
    expect("error" in result && result.error).toBeTruthy();
  });

  it("nunca lança quando todos os serviços falham", async () => {
    const result = await fetchPublicIpv4(async () => {
      throw new Error("sem internet");
    });
    expect(result).toEqual({ ip: null, error: "sem internet" });
  });
});
