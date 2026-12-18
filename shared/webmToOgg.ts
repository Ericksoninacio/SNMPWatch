/**
 * Converte áudio Opus gravado em WebM (formato padrão do MediaRecorder do
 * Chrome/Edge) para Ogg Opus, que é o formato aceito pelo WhatsApp para
 * mensagens de voz (PTT). O remux preserva os pacotes Opus originais, sem
 * recodificação, e não depende de binários externos como o ffmpeg.
 */

const EBML_HEADER_ID = 0x1a45dfa3;
const SEGMENT_ID = 0x18538067;
const INFO_ID = 0x1549a966;
const TRACKS_ID = 0x1654ae6b;
const TRACK_ENTRY_ID = 0xae;
const TRACK_NUMBER_ID = 0xd7;
const TRACK_TYPE_ID = 0x83;
const CODEC_ID_ID = 0x86;
const CODEC_PRIVATE_ID = 0x63a2;
const CODEC_DELAY_ID = 0x56aa;
const SEEK_PRE_ROLL_ID = 0x56bb;
const AUDIO_ID = 0xe1;
const CHANNELS_ID = 0x9f;
const CLUSTER_ID = 0x1f43b675;
const TIMECODE_ID = 0xe7;
const SIMPLE_BLOCK_ID = 0xa3;
const BLOCK_GROUP_ID = 0xa0;
const BLOCK_ID = 0xa1;
const DISCARD_PADDING_ID = 0x75a2;

// Elementos que ficam no nível do Segment. Usados para encerrar um Cluster de
// tamanho desconhecido (comum em gravações feitas ao vivo pelo Chrome).
const SEGMENT_LEVEL_IDS = new Set([
  SEGMENT_ID,
  INFO_ID,
  TRACKS_ID,
  CLUSTER_ID,
  0x1c53bb6b, // Cues
  0x1254c367, // Tags
  0x114d9b74, // SeekHead
  0x1043a770, // Chapters
  0x1941a469, // Attachments
]);

type EbmlVint = {
  value: number;
  length: number;
  unknown: boolean;
};

type EbmlElement = {
  id: number;
  dataOffset: number;
  dataSize: number | null;
  nextOffset: number;
};

type OpusTrack = {
  trackNumber: number;
  codecPrivate: Uint8Array | null;
  channels: number;
};

type AudioPacket = {
  data: Uint8Array;
  discardPaddingNs: number;
};

function readVint(
  data: Uint8Array,
  offset: number,
  keepMarker: boolean
): EbmlVint | null {
  if (offset >= data.length) return null;
  const first = data[offset];
  if (first === 0) return null;

  let length = 1;
  let marker = 0x80;
  while ((first & marker) === 0) {
    marker >>= 1;
    length += 1;
    if (length > 8) return null;
  }
  if (offset + length > data.length) return null;

  const maxLength = keepMarker ? 4 : 8;
  if (length > maxLength) return null;

  let value = keepMarker ? first : first & (marker - 1);
  let allOnes = (first & (marker - 1)) === marker - 1;
  for (let i = 1; i < length; i += 1) {
    const byte = data[offset + i];
    if (byte !== 0xff) allOnes = false;
    value = value * 256 + byte;
  }
  if (!keepMarker && allOnes) {
    return { value: 0, length, unknown: true };
  }
  if (!Number.isSafeInteger(value)) return null;

  return {
    value,
    length,
    unknown: false,
  };
}

function readElement(data: Uint8Array, offset: number): EbmlElement | null {
  const id = readVint(data, offset, true);
  if (!id) return null;
  const size = readVint(data, offset + id.length, false);
  if (!size) return null;
  const dataOffset = offset + id.length + size.length;
  if (dataOffset > data.length) return null;
  if (!size.unknown && size.value > data.length - dataOffset) return null;
  return {
    id: id.value,
    dataOffset,
    dataSize: size.unknown ? null : size.value,
    nextOffset: dataOffset + (size.unknown ? 0 : size.value),
  };
}

function readUint(data: Uint8Array, offset: number, size: number): number {
  let value = 0;
  for (let i = 0; i < size; i += 1) value = value * 256 + data[offset + i];
  return value;
}

function readSignedUint(data: Uint8Array, offset: number, size: number): number {
  const value = readUint(data, offset, size);
  if (size > 0 && data[offset] & 0x80) {
    return value - 2 ** (size * 8);
  }
  return value;
}

function readFloat(data: Uint8Array, offset: number, size: number): number {
  const view = new DataView(data.buffer, data.byteOffset + offset, size);
  if (size === 4) return view.getFloat32(0, false);
  if (size === 8) return view.getFloat64(0, false);
  return 0;
}

function readAscii(data: Uint8Array, offset: number, size: number): string {
  let result = "";
  for (let i = 0; i < size; i += 1) {
    result += String.fromCharCode(data[offset + i]);
  }
  return result;
}

function parseTrackEntry(
  data: Uint8Array,
  start: number,
  end: number
): OpusTrack | null {
  let trackNumber = 0;
  let trackType = 0;
  let codecId = "";
  let codecPrivate: Uint8Array | null = null;
  let channels = 1;

  let pos = start;
  while (pos < end) {
    const element = readElement(data, pos);
    if (!element || element.dataOffset > end) break;
    if (element.dataSize === null) break;
    const elementEnd = element.dataOffset + element.dataSize;
    if (elementEnd > end) break;

    if (element.id === TRACK_NUMBER_ID) {
      trackNumber = readUint(data, element.dataOffset, element.dataSize);
    } else if (element.id === TRACK_TYPE_ID) {
      trackType = readUint(data, element.dataOffset, element.dataSize);
    } else if (element.id === CODEC_ID_ID) {
      codecId = readAscii(data, element.dataOffset, element.dataSize).replace(
        /\0+$/g,
        ""
      );
    } else if (element.id === CODEC_PRIVATE_ID) {
      codecPrivate = data.slice(
        element.dataOffset,
        element.dataOffset + element.dataSize
      );
    } else if (element.id === AUDIO_ID) {
      let audioPos = element.dataOffset;
      while (audioPos < elementEnd) {
        const child = readElement(data, audioPos);
        if (!child || child.dataSize === null) break;
        const childEnd = child.dataOffset + child.dataSize;
        if (childEnd > elementEnd) break;
        if (child.id === CHANNELS_ID) {
          const parsed = readUint(data, child.dataOffset, child.dataSize);
          if (parsed > 0) channels = parsed;
        }
        audioPos = childEnd;
      }
    }

    pos = elementEnd;
  }

  if (trackType !== 2 || codecId !== "A_OPUS" || trackNumber <= 0) return null;
  return { trackNumber, codecPrivate, channels };
}

function parseTracks(data: Uint8Array, element: EbmlElement): OpusTrack | null {
  if (element.dataSize === null) return null;
  const end = element.dataOffset + element.dataSize;
  let pos = element.dataOffset;
  while (pos < end) {
    const child = readElement(data, pos);
    if (!child || child.dataSize === null) break;
    const childEnd = child.dataOffset + child.dataSize;
    if (childEnd > end) break;
    if (child.id === TRACK_ENTRY_ID) {
      const track = parseTrackEntry(data, child.dataOffset, childEnd);
      if (track) return track;
    }
    pos = childEnd;
  }
  return null;
}

const OPUS_FRAME_SAMPLES = [120, 240, 480, 960]; // 2.5, 5, 10, 20 ms @ 48 kHz
const OPUS_SILK_FRAME_SAMPLES = [480, 960, 1920, 2880]; // 10, 20, 40, 60 ms

/** Duração do pacote Opus em amostras de 48 kHz, lida do TOC (RFC 6716). */
function opusPacketSamples(packet: Uint8Array): number {
  if (packet.length < 1) return 0;
  const toc = packet[0];
  const config = toc >> 3;
  const frameCountCode = toc & 0x03;

  let frameSamples: number;
  if (config < 12) {
    frameSamples = OPUS_SILK_FRAME_SAMPLES[config % 4];
  } else if (config < 16) {
    frameSamples = config % 2 === 0 ? 480 : 960;
  } else {
    frameSamples = OPUS_FRAME_SAMPLES[config % 4];
  }

  let frames = 1;
  if (frameCountCode === 1 || frameCountCode === 2) {
    frames = 2;
  } else if (frameCountCode === 3) {
    if (packet.length < 2) return 0;
    frames = packet[1] & 0x3f;
  }
  if (frames < 1) return 0;
  return frameSamples * frames;
}

function extractLacedFrames(
  lacing: number,
  payload: Uint8Array
): Uint8Array[] | null {
  if (payload.length < 1) return null;
  const frameCount = payload[0] + 1;
  let offset = 1;
  const sizes: number[] = [];

  if (lacing === 1) {
    // Xiph lacing
    for (let frame = 0; frame < frameCount - 1; frame += 1) {
      let size = 0;
      let byte = 0;
      do {
        if (offset >= payload.length) return null;
        byte = payload[offset];
        offset += 1;
        size += byte;
      } while (byte === 0xff);
      sizes.push(size);
    }
  } else if (lacing === 2) {
    // Fixed-size lacing
    const remaining = payload.length - 1;
    if (remaining % frameCount !== 0) return null;
    const size = remaining / frameCount;
    for (let frame = 0; frame < frameCount; frame += 1) sizes.push(size);
  } else if (lacing === 3) {
    // EBML lacing
    let previousSize = 0;
    for (let frame = 0; frame < frameCount - 1; frame += 1) {
      const vint = readVint(payload, offset, false);
      if (!vint || vint.unknown) return null;
      offset += vint.length;
      let size: number;
      if (frame === 0) {
        size = vint.value;
      } else {
        const bias = 2 ** (7 * vint.length - 1) - 1;
        size = previousSize + (vint.value - bias);
      }
      if (size < 0) return null;
      sizes.push(size);
      previousSize = size;
    }
  } else {
    return null;
  }

  if (lacing !== 2) {
    const used = sizes.reduce((total, size) => total + size, 0);
    if (used > payload.length - offset) return null;
    sizes.push(payload.length - offset - used);
  }

  const frames: Uint8Array[] = [];
  for (const size of sizes) {
    if (offset + size > payload.length) return null;
    frames.push(payload.slice(offset, offset + size));
    offset += size;
  }
  return frames;
}

function parseBlock(
  payload: Uint8Array,
  track: OpusTrack,
  packets: AudioPacket[],
  discardPaddingNs: number
) {
  const trackVint = readVint(payload, 0, false);
  if (!trackVint || trackVint.unknown) return;
  if (trackVint.value !== track.trackNumber) return;
  const offset = trackVint.length + 3;
  if (offset > payload.length) return;

  const flags = payload[trackVint.length + 2];
  const lacing = (flags & 0x06) >> 1;
  const framesData = payload.slice(offset);
  const frames =
    lacing === 0 ? [framesData] : extractLacedFrames(lacing, framesData);
  if (!frames) return;

  frames.forEach((frame, index) => {
    if (!frame.length) return;
    const isLast = index === frames.length - 1;
    packets.push({
      data: frame,
      discardPaddingNs: isLast && discardPaddingNs > 0 ? discardPaddingNs : 0,
    });
  });
}

function parseBlockGroup(
  data: Uint8Array,
  element: EbmlElement,
  track: OpusTrack,
  packets: AudioPacket[]
) {
  if (element.dataSize === null) return;
  const end = element.dataOffset + element.dataSize;
  let blockPayload: Uint8Array | null = null;
  let discardPaddingNs = 0;

  let pos = element.dataOffset;
  while (pos < end) {
    const child = readElement(data, pos);
    if (!child || child.dataSize === null) break;
    const childEnd = child.dataOffset + child.dataSize;
    if (childEnd > end) break;
    if (child.id === BLOCK_ID) {
      blockPayload = data.slice(child.dataOffset, childEnd);
    } else if (child.id === DISCARD_PADDING_ID) {
      discardPaddingNs = readSignedUint(
        data,
        child.dataOffset,
        child.dataSize
      );
    }
    pos = childEnd;
  }

  if (blockPayload) {
    parseBlock(blockPayload, track, packets, discardPaddingNs);
  }
}

function parseCluster(
  data: Uint8Array,
  start: number,
  endLimit: number | null,
  track: OpusTrack,
  packets: AudioPacket[]
): { packets: AudioPacket[]; nextOffset: number } {
  const limit = Math.min(endLimit ?? data.length, data.length);
  let pos = start;
  while (pos < limit) {
    const child = readElement(data, pos);
    if (!child) break;
    if (endLimit === null && SEGMENT_LEVEL_IDS.has(child.id)) break;
    if (child.dataSize === null) break;
    const childEnd = child.dataOffset + child.dataSize;
    if (childEnd > limit) break;

    if (child.id === SIMPLE_BLOCK_ID) {
      parseBlock(
        data.slice(child.dataOffset, childEnd),
        track,
        packets,
        0
      );
    } else if (child.id === BLOCK_GROUP_ID) {
      parseBlockGroup(data, child, track, packets);
    }
    pos = childEnd;
  }
  return { packets, nextOffset: pos };
}

function buildOpusHead(
  channels: number,
  inputSampleRate: number,
  preSkip: number
): Uint8Array {
  const head = new Uint8Array(19);
  head.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0); // OpusHead
  head[8] = 1; // version
  head[9] = channels;
  head[10] = preSkip & 0xff;
  head[11] = (preSkip >> 8) & 0xff;
  const rate = inputSampleRate > 0 ? inputSampleRate : 48000;
  head[12] = rate & 0xff;
  head[13] = (rate >> 8) & 0xff;
  head[14] = (rate >> 16) & 0xff;
  head[15] = (rate >> 24) & 0xff;
  head[16] = 0; // output gain
  head[17] = 0;
  head[18] = 0; // mapping family
  return head;
}

function buildOpusTags(vendor: string): Uint8Array {
  const vendorBytes = new TextEncoder().encode(vendor);
  const tags = new Uint8Array(8 + 4 + vendorBytes.length + 4);
  tags.set([0x4f, 0x70, 0x75, 0x73, 0x54, 0x61, 0x67, 0x73], 0); // OpusTags
  const view = new DataView(tags.buffer);
  view.setUint32(8, vendorBytes.length, true);
  tags.set(vendorBytes, 12);
  view.setUint32(12 + vendorBytes.length, 0, true); // sem comentários
  return tags;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i << 24;
    for (let bit = 0; bit < 8; bit += 1) {
      value =
        value & 0x80000000
          ? ((value << 1) ^ 0x04c11db7) >>> 0
          : (value << 1) >>> 0;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

function oggCrc(data: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < data.length; i += 1) {
    crc = (((crc << 8) >>> 0) ^ CRC_TABLE[((crc >>> 24) ^ data[i]) & 0xff]) >>> 0;
  }
  return crc >>> 0;
}

function buildOggPage(
  headerType: number,
  granulePosition: bigint,
  serial: number,
  sequence: number,
  packet: Uint8Array
): Uint8Array {
  const segments: number[] = [];
  let remaining = packet.length;
  while (remaining >= 255) {
    segments.push(255);
    remaining -= 255;
  }
  segments.push(remaining);
  if (segments.length > 255) {
    throw new Error("Pacote Opus grande demais para uma página Ogg");
  }

  const page = new Uint8Array(27 + segments.length + packet.length);
  page.set([0x4f, 0x67, 0x67, 0x53], 0); // OggS
  page[4] = 0; // versão
  page[5] = headerType;
  const view = new DataView(page.buffer);
  view.setBigUint64(6, granulePosition, true);
  view.setUint32(14, serial >>> 0, true);
  view.setUint32(18, sequence >>> 0, true);
  // CRC (bytes 22-25) fica zerado durante o cálculo.
  page[26] = segments.length;
  page.set(segments, 27);
  page.set(packet, 27 + segments.length);
  view.setUint32(22, oggCrc(page), true);
  return page;
}

export type WebmToOggOptions = {
  /** Serial Ogg determinístico (útil em testes). */
  serial?: number;
  /** String de fornecedor gravada na página OpusTags. */
  vendor?: string;
};

/**
 * Converte um arquivo WebM com faixa de áudio Opus para Ogg Opus.
 * Retorna `null` quando os dados não são um WebM com áudio Opus válido.
 */
export function convertWebmOpusToOgg(
  data: Uint8Array,
  options: WebmToOggOptions = {}
): Uint8Array | null {
  if (data.length < 4) return null;
  const header = readElement(data, 0);
  if (!header || header.id !== EBML_HEADER_ID) return null;

  let pos = header.nextOffset;
  let segment: EbmlElement | null = null;
  while (pos < data.length) {
    const element = readElement(data, pos);
    if (!element) return null;
    if (element.id === SEGMENT_ID) {
      segment = element;
      break;
    }
    if (element.dataSize === null) return null;
    pos = element.nextOffset;
  }
  if (!segment) return null;

  const segmentEnd =
    segment.dataSize === null
      ? data.length
      : Math.min(segment.dataOffset + segment.dataSize, data.length);

  let track: OpusTrack | null = null;
  const packets: AudioPacket[] = [];

  let cursor = segment.dataOffset;
  while (cursor < segmentEnd) {
    const element = readElement(data, cursor);
    if (!element) break;
    if (element.id === TRACKS_ID && !track) {
      track = parseTracks(data, element);
    } else if (element.id === CLUSTER_ID && track) {
      const clusterEnd =
        element.dataSize === null ? null : element.dataOffset + element.dataSize;
      const cluster = parseCluster(
        data,
        element.dataOffset,
        clusterEnd,
        track,
        packets
      );
      cursor = cluster.nextOffset;
      if (element.dataSize === null) continue;
      cursor = element.nextOffset;
      continue;
    }

    if (element.dataSize === null) {
      if (element.id === CLUSTER_ID) break;
      cursor = element.dataOffset;
      continue;
    }
    cursor = element.nextOffset;
  }

  if (!track || !packets.length) return null;

  const codecPrivate = track.codecPrivate;
  const hasOpusHead =
    codecPrivate &&
    codecPrivate.length >= 19 &&
    readAscii(codecPrivate, 0, 8) === "OpusHead";
  const opusHead = hasOpusHead
    ? codecPrivate
    : buildOpusHead(track.channels, 48000, 0);
  const preSkip = opusHead[10] | (opusHead[11] << 8);

  const serial =
    options.serial !== undefined
      ? options.serial
      : Math.floor(Math.random() * 0xffffffff);
  const vendor = options.vendor ?? "SNMPWatch";

  const pages: Uint8Array[] = [];
  let sequence = 0;
  pages.push(
    buildOggPage(0x02, 0n, serial, sequence, opusHead) // BOS
  );
  sequence += 1;
  pages.push(buildOggPage(0x00, 0n, serial, sequence, buildOpusTags(vendor)));
  sequence += 1;

  let cumulativeSamples = 0;
  let previousGranule = BigInt(preSkip);

  packets.forEach((packet, index) => {
    const duration = opusPacketSamples(packet.data);
    cumulativeSamples += duration;
    const isLast = index === packets.length - 1;
    let granule = BigInt(preSkip + cumulativeSamples);
    if (isLast && packet.discardPaddingNs > 0) {
      const discardSamples = Math.round(
        (packet.discardPaddingNs * 48000) / 1_000_000_000
      );
      const trimmed = granule - BigInt(discardSamples);
      granule = trimmed > previousGranule ? trimmed : previousGranule;
    }
    if (granule > previousGranule) previousGranule = granule;
    pages.push(
      buildOggPage(isLast ? 0x04 : 0x00, granule, serial, sequence, packet.data)
    );
    sequence += 1;
  });

  const totalLength = pages.reduce((sum, page) => sum + page.length, 0);
  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const page of pages) {
    output.set(page, offset);
    offset += page.length;
  }
  return output;
}
