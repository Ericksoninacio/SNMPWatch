import { listUsers } from "../infrastructure/repositories/users";

import { isLocalUserLoggedIn } from "../_core/localAuth";
import { isValidBrazilianPhone, normalizeBrazilianAlertPhone } from "../domain/phone";
import { whatsappService } from "./service";

export type WhatsAppAlertRecipient = {
  id: number;
  username: string | null;
  name: string | null;
  phone: string | null;
  whatsappAlerts: number;
  isActive: number;
};

export function isEligibleForWhatsAppAlert(
  user: WhatsAppAlertRecipient,
  isLoggedIn: boolean
): boolean {
  return (
    user.isActive === 1 &&
    user.whatsappAlerts === 1 &&
    isValidBrazilianPhone(user.phone) &&
    isLoggedIn
  );
}

export async function notifyWhatsAppUsers(content: string): Promise<void> {
  const users = await listUsers();
  const audioPath = process.env.WHATSAPP_ALERT_AUDIO_FILE?.trim();
  const deliveries = users
    .filter(user =>
      isEligibleForWhatsAppAlert(
        user,
        isLocalUserLoggedIn(user.username)
      )
    )
    .map(user =>
      (async () => {
        const phoneNumber = normalizeBrazilianAlertPhone(user.phone!);
        await whatsappService.sendAlertMessage({
          phoneNumber,
          message: content,
          userId: user.id,
          userName: user.name,
        });
        if (audioPath) {
          await whatsappService.sendAlertAudio({
            phoneNumber,
            audioPath,
            userId: user.id,
            userName: user.name,
          });
        }
      })().catch(() => undefined)
    );
  await Promise.all(deliveries);
}
