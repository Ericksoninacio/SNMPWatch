export const typeOptions = [
  ["printer", "Impressora"],
  ["network", "Switch"],
  ["router", "Roteador"],
  ["access_point", "Access point"],
  ["ups", "Nobreak"],
  ["server", "Servidor"],
  ["hyper_v", "Hyper-V"],
  ["vmware", "VMware"],
  ["desktop", "Desktop"],
  ["notebook", "Notebook"],
  ["qemu", "QEMU"],
  ["docking_station", "Docking Station"],
  ["rack_mount_chassis", "Rack Mount Chassis"],
  ["facial", "iDFace Facial"],
  ["thermostat", "Termostato"],
  ["other", "Outro dispositivo"],
] as const;

export type DeviceTypeValue = (typeof typeOptions)[number][0];

export const snmpCommunityPresets = ["public", "zabbix"] as const;

export type DeviceFormState = {
  name: string;
  ipAddress: string;
  port: string;
  deviceType: string;
  snmpVersion: "v1" | "v2c";
  snmpCommunity: string;
  snmpProfileMode: "automatic" | "manual";
  manualSnmpProfileKey: string;
  manufacturer: string;
  model: string;
  location: string;
  department: string;
  topologyRole: "automatic" | "core" | "access_point" | "wireless_client";
  ignoreAlerts: boolean;
  monitoringIntervalSec: string;
};

export const blankDeviceForm = (): DeviceFormState => ({
  name: "",
  ipAddress: "",
  port: "161",
  deviceType: "ups",
  snmpVersion: "v2c",
  snmpCommunity: "public",
  snmpProfileMode: "automatic",
  manualSnmpProfileKey: "",
  manufacturer: "",
  model: "",
  location: "",
  department: "",
  topologyRole: "automatic",
  ignoreAlerts: false,
  monitoringIntervalSec: "300",
});

export function isDeviceTypeValue(value: string | null): value is DeviceTypeValue {
  return typeOptions.some(([type]) => type === value);
}

export function buildDevicePayload(form: DeviceFormState) {
  const basePayload = {
    name: form.name,
    ipAddress: form.ipAddress,
    port: Number(form.port),
    deviceType: form.deviceType as
      | "printer"
      | "network"
      | "router"
      | "access_point"
      | "ups"
      | "server"
      | "facial"
      | "thermostat"
      | "other",
    snmpVersion: form.snmpVersion,
    snmpProfileMode: form.snmpProfileMode,
    manualSnmpProfileKey:
      form.snmpProfileMode === "manual" && form.manualSnmpProfileKey
        ? form.manualSnmpProfileKey
        : null,
    manufacturer: form.manufacturer || undefined,
    model: form.model || undefined,
    location: form.location || undefined,
    department: form.department || undefined,
    topologyRole: form.topologyRole,
    ignoreAlerts: form.ignoreAlerts,
    monitoringIntervalSec: Number(form.monitoringIntervalSec),
  };
  return {
    basePayload,
    createPayload: {
      ...basePayload,
      snmpCommunity: form.snmpCommunity.trim(),
    },
    editPayload: {
      ...basePayload,
      ...(form.snmpCommunity.trim()
        ? { snmpCommunity: form.snmpCommunity.trim() }
        : {}),
    },
  };
}
