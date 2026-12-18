const BRAZIL_DDD = /^[1-9][0-9]$/;

export function normalizeBrazilianPhone(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || !/^[+\d\s().-]+$/.test(trimmed)) {
    throw new Error("Informe um telefone brasileiro válido com DDD");
  }
  const digits = trimmed.replace(/\D/g, "");
  const hasCountryCode = trimmed.startsWith("+")
    ? digits.startsWith("55")
    : digits.length >= 12 && digits.startsWith("55");
  const national = hasCountryCode ? digits.slice(2) : digits;
  const ddd = national.slice(0, 2);
  const subscriber = national.slice(2);
  const validSubscriber = /^9\d{8}$/.test(subscriber) || /^[2-9]\d{7}$/.test(subscriber);
  if (!BRAZIL_DDD.test(ddd) || !validSubscriber) {
    throw new Error("Informe um telefone brasileiro válido com DDD (ex.: (65) 99999-9999)");
  }
  return `55${national}`;
}

export function normalizeBrazilianAlertPhone(value: string): string {
  const normalized = normalizeBrazilianPhone(value);
  const national = normalized.slice(2);
  const ddd = national.slice(0, 2);
  const subscriber = national.slice(2);
  if (subscriber.length === 8 && !subscriber.startsWith("9")) {
    return `55${ddd}9${subscriber}`;
  }
  return normalized;
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "telefone ausente";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "telefone ****";
  return `${digits.slice(0, 4)}••••${digits.slice(-2)}`;
}

export function isValidBrazilianPhone(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    normalizeBrazilianPhone(value);
    return true;
  } catch {
    return false;
  }
}
