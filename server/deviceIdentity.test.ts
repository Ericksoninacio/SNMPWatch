import { describe, expect, it } from "vitest";
import { inferDeviceIdentity } from "./snmp";

describe("inferDeviceIdentity", () => {
  it("detects an Intelbras switch from sysObjectID even if sysDescr omits the vendor", () => {
    expect(
      inferDeviceIdentity({
        sysDescr: "24-Port Gigabit Smart Switch",
        sysName: "SW-COMPRESSOR",
        sysObjectID: "1.3.6.1.4.1.26138.10.1.47",
      })
    ).toEqual({
      manufacturer: "Intelbras",
      model: "24-Port Gigabit Smart Switch",
    });
  });

  it("refreshes identification for a Cisco switch", () => {
    expect(
      inferDeviceIdentity({
        sysDescr: "Cisco Business 220 Series Switch",
        sysName: "CBS220",
        sysObjectID: "1.3.6.1.4.1.9.6.1.300",
      })
    ).toEqual({
      manufacturer: "Cisco",
      model: "Cisco Business 220 Series Switch",
    });
  });

  it("does not invent a manufacturer or model when SNMP has no identity", () => {
    expect(
      inferDeviceIdentity({ sysDescr: null, sysName: null, sysObjectID: null })
    ).toEqual({ manufacturer: null, model: null });
  });
});
