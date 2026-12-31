/**
 * Conjunto de IDs de dispositivos em processo de exclusão. Compartilhado entre
 * `deleteDevice` (que marca/desmarca) e `openOperationalAlert` (que consulta)
 * para impedir que um alerta seja recriado durante a exclusão de um device.
 */
export const deletingDeviceIds = new Set<number>();