import { describe, expect, it } from "vitest";
import {
  CISCO_CATALYST_1300_PROFILE,
  DELL_EMC_N2048_PROFILE,
  DELL_EMC_N2024_PROFILE,
  DELL_EMC_N1524_PROFILE,
  DELL_EMC_N1524P_PROFILE,
  DELL_EMC_N1548P_PROFILE,
  GENERIC_NETWORK_PROFILE,
  GENERIC_SG1002_PROFILE,
  INTELBRAS_S2352G_PROFILE,
  detectAutomaticSnmpProfile,
  resolveSnmpProfile,
} from "./snmpProfiles";
import {
  parseIntelbrasSg1002InterfaceNames,
  parseIntelbrasSg1002StpRows,
  parseMikrotikTableRows,
} from "../infrastructure/integrations/snmp/snmp";

describe("SNMP profiles", () => {
  it("detects Dell EMC Networking N2048 by sysObjectID", () => {
    expect(
      detectAutomaticSnmpProfile({
        sysObjectID: ".1.3.6.1.4.1.674.10895.3054",
        sysDescr: "Dell Networking N2048",
      })
    ).toEqual(DELL_EMC_N2048_PROFILE);
  });

  it("gives a valid manual profile priority over automatic detection", () => {
    expect(
      resolveSnmpProfile({
        mode: "manual",
        manualProfileKey: DELL_EMC_N2048_PROFILE.key,
        sysObjectID: "1.3.6.1.4.1.999.1",
        sysDescr: "unidentified switch",
      })
    ).toMatchObject({
      source: "manual",
      profile: { key: DELL_EMC_N2048_PROFILE.key },
    });
  });

  it("uses automatic detection when automatic mode is selected", () => {
    expect(
      resolveSnmpProfile({
        mode: "automatic",
        sysObjectID: "1.3.6.1.4.1.674.10895.3054",
      })
    ).toMatchObject({
      source: "automatic",
      profile: { key: DELL_EMC_N2048_PROFILE.key },
    });
  });

  it("detects other network families present in the legacy backup", () => {
    expect(
      resolveSnmpProfile({ model: "Dell Networking N2024, 6.6.3.17" }).profile
    ).toBe(DELL_EMC_N2024_PROFILE);
    expect(
      resolveSnmpProfile({ model: "Dell Networking N1524, 6.8.1.9" }).profile
    ).toBe(DELL_EMC_N1524_PROFILE);
    expect(
      resolveSnmpProfile({ model: "Dell Networking N1548P, 6.8.1.0" }).profile
    ).toBe(DELL_EMC_N1548P_PROFILE);
    expect(
      resolveSnmpProfile({ model: "Dell Networking N1524P, 6.3.3.14" }).profile
    ).toBe(DELL_EMC_N1524P_PROFILE);
    expect(resolveSnmpProfile({ model: "INTELBRAS S2352G-PB" }).profile).toBe(
      INTELBRAS_S2352G_PROFILE
    );
    expect(
      resolveSnmpProfile({ model: "SG 1002 PoE L2+ Gigabit Ethernet Switch" })
        .profile
    ).toBe(GENERIC_SG1002_PROFILE);
    expect(
      resolveSnmpProfile({ model: "Catalyst 1300 Series Managed Switch" })
        .profile
    ).toBe(CISCO_CATALYST_1300_PROFILE);
  });

  it("detects Intelbras SG 1002 by its enterprise sysObjectID", () => {
    expect(
      detectAutomaticSnmpProfile({
        sysObjectID: ".1.3.6.1.4.1.26138.10.1.47.101",
        sysDescr: "SG 1002 PoE L2+ Gigabit Ethernet Switch",
        sysName: "SW-TI",
      })
    ).toBe(GENERIC_SG1002_PROFILE);
  });

  it("parses the confirmed Intelbras interface names", () => {
    const names = parseIntelbrasSg1002InterfaceNames([
      { oid: "1.3.6.1.4.1.26138.10.1.47.101.1.2.1.1.2.1", value: "gi0/1" },
      { oid: "1.3.6.1.4.1.26138.10.1.47.101.1.2.1.1.2.11", value: "gi0/11" },
    ]);
    expect(names.get(1)).toBe("gi0/1");
    expect(names.get(11)).toBe("gi0/11");
  });

  it("parses Intelbras proprietary STP state, port ID and cost", () => {
    const ports = parseIntelbrasSg1002StpRows(
      [
        {
          oid: "1.3.6.1.4.1.26138.10.1.47.101.1.1.7.1.1.1.3",
          value: "disabled",
        },
      ],
      [{ oid: "1.3.6.1.4.1.26138.10.1.47.101.1.1.7.1.1.2.3", value: "128.3" }],
      [{ oid: "1.3.6.1.4.1.26138.10.1.47.101.1.1.7.1.1.4.3", value: "20000" }]
    );
    expect(ports).toEqual([
      { portIndex: 3, state: "Disabled", portId: "128.3", pathCost: 20000 },
    ]);
  });

  it("normalizes MikroTik table columns by row index", () => {
    const rows = parseMikrotikTableRows([
      {
        column: {
          key: "name",
          oid: "1.3.6.1.4.1.14988.1.1.2.1.1.2",
          kind: "text",
        },
        rows: [
          { oid: "1.3.6.1.4.1.14988.1.1.2.1.1.2.7", value: "WAN" },
          { oid: "1.3.6.1.4.1.14988.1.1.2.1.1.2.2", value: "LAN" },
        ],
      },
      {
        column: {
          key: "droppedOut",
          oid: "1.3.6.1.4.1.14988.1.1.2.1.1.15",
          kind: "number",
        },
        rows: [
          { oid: "1.3.6.1.4.1.14988.1.1.2.1.1.15.2", value: 3 },
          { oid: "1.3.6.1.4.1.14988.1.1.2.1.1.15.7", value: 0 },
        ],
      },
    ]);
    expect(rows).toEqual([
      { index: 2, name: "LAN", droppedOut: 3 },
      { index: 7, name: "WAN", droppedOut: 0 },
    ]);
  });

  it("falls back to the generic profile without a match", () => {
    expect(resolveSnmpProfile({})).toEqual({
      source: "default",
      profile: GENERIC_NETWORK_PROFILE,
    });
  });

  it("does not let an unknown manual key disable the default collector", () => {
    expect(
      resolveSnmpProfile({
        mode: "manual",
        manualProfileKey: "does-not-exist",
      }).profile.key
    ).toBe(GENERIC_NETWORK_PROFILE.key);
  });
});
