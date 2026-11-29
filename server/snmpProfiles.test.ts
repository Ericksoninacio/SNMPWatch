import { describe, expect, it } from "vitest";
import {
  DELL_EMC_N2048_PROFILE,
  GENERIC_NETWORK_PROFILE,
  detectAutomaticSnmpProfile,
  resolveSnmpProfile,
} from "./snmpProfiles";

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
