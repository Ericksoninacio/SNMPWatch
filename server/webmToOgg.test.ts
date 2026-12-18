import { describe, expect, it } from "vitest";
import { convertWebmOpusToOgg } from "@shared/webmToOgg";

function bytes(values: number[]): Uint8Array {
  return new Uint8Array(values);
}

function idBytes(id: number): number[] {
  const result: number[] = [];
  let value = id;
  while (value > 0) {
    result.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  return result;
}

function sizeBytes(size: number): number[] {
  if (size < 0x7f) return [0x80 | size];
  if (size < 0x3fff) return [0x40 | (size >> 8), size & 0xff];
  if (size < 0x1fffff) {
    return [0x20 | (size >> 16), (size >> 8) & 0xff, size & 0xff];
  }
  return [
    0x10 | (size >> 24),
    (size >> 16) & 0xff,
    (size >> 8) & 0xff,
    size & 0xff,
  ];
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function element(id: number, payload: Uint8Array | Uint8Array[]): Uint8Array {
  const data = Array.isArray(payload) ? concat(payload) : payload;
  return concat([
    bytes(idBytes(id)),
    bytes(sizeBytes(data.length)),
    data,
  ]);
}

function unknownSizeElement(id: number, children: Uint8Array[]): Uint8Array {
  return concat([
    bytes(idBytes(id)),
    bytes([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
    ...children,
  ]);
}

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, char => char.charCodeAt(0));
}

function buildWebmFixture() {
  const opusHead = concat([
    ascii("OpusHead"),
    bytes([1, 1]), // versão, canais
    bytes([0x38, 0x01]), // pre-skip 312
    bytes([0x80, 0xbb, 0x00, 0x00]), // 48000 Hz
    bytes([0, 0, 0]), // gain, mapping family
  ]);
  const trackEntry = element(0xae, [
    element(0xd7, bytes([1])),
    element(0x83, bytes([2])),
    element(0x86, ascii("A_OPUS")),
    element(0x63a2, opusHead),
    element(0xe1, element(0x9f, bytes([1]))),
  ]);
  const tracks = element(0x1654ae6b, trackEntry);

  // Pacotes Opus de 20 ms (TOC 0xF8 -> CELT FB 20 ms, 1 quadro).
  const packet1 = bytes([0xf8, 1, 2, 3, 4]);
  const packet2 = bytes([0xf8, 5, 6, 7, 8]);
  const block = (packet: Uint8Array, timecode: number) =>
    element(
      0xa3,
      concat([
        bytes([0x81, (timecode >> 8) & 0xff, timecode & 0xff, 0x00]),
        packet,
      ])
    );

  const cluster = unknownSizeElement(0x1f43b675, [
    element(0xe7, bytes([0])),
    block(packet1, 0),
    block(packet2, 20),
  ]);
  const cues = element(0x1c53bb6b, bytes([]));

  const segment = unknownSizeElement(0x18538067, [tracks, cluster, cues]);
  return concat([
    element(0x1a45dfa3, bytes([])),
    segment,
  ]);
}

function parseOggPages(data: Uint8Array) {
  const pages: {
    headerType: number;
    granule: bigint;
    sequence: number;
    packet: Uint8Array;
  }[] = [];
  let offset = 0;
  while (offset < data.length) {
    expect(String.fromCharCode(...data.slice(offset, offset + 4))).toBe("OggS");
    const headerType = data[offset + 5];
    const view = new DataView(data.buffer, data.byteOffset + offset);
    const granule = view.getBigUint64(6, true);
    const sequence = view.getUint32(18, true);
    const segmentCount = data[offset + 26];
    const segments = data.slice(offset + 27, offset + 27 + segmentCount);
    const payloadSize = segments.reduce((sum, value) => sum + value, 0);
    const payloadStart = offset + 27 + segmentCount;
    const packet = data.slice(payloadStart, payloadStart + payloadSize);
    pages.push({ headerType, granule, sequence, packet });
    offset = payloadStart + payloadSize;
  }
  return pages;
}

describe("WebM Opus para Ogg Opus", () => {
  it("faz o remux de WebM com Cluster de tamanho desconhecido para Ogg válido", () => {
    const ogg = convertWebmOpusToOgg(buildWebmFixture(), {
      serial: 1234,
      vendor: "SNMPWatch",
    });
    expect(ogg).not.toBeNull();
    if (!ogg) return;

    const pages = parseOggPages(ogg);
    expect(pages).toHaveLength(4);
    expect(pages[0].headerType).toBe(0x02);
    expect(String.fromCharCode(...pages[0].packet.slice(0, 8))).toBe("OpusHead");
    expect(pages[0].packet[10] | (pages[0].packet[11] << 8)).toBe(312);

    expect(pages[1].headerType).toBe(0x00);
    expect(String.fromCharCode(...pages[1].packet.slice(0, 8))).toBe("OpusTags");

    expect(pages[2].granule).toBe(312n + 960n);
    expect(Array.from(pages[2].packet)).toEqual([0xf8, 1, 2, 3, 4]);
    expect(pages[3].headerType).toBe(0x04);
    expect(pages[3].granule).toBe(312n + 1920n);
    expect(Array.from(pages[3].packet)).toEqual([0xf8, 5, 6, 7, 8]);
  });

  it("retorna null para dados que não sejam WebM", () => {
    expect(convertWebmOpusToOgg(bytes([1, 2, 3, 4]))).toBeNull();
    expect(convertWebmOpusToOgg(bytes([]))).toBeNull();
  });
});
