/**
 * Tipos definidos no servidor - devem corresponder à estrutura de dados real
 */
export interface UserFromServer {
  id: string;
  username: string;
  role: "admin" | "user" | "preview";
  createdAt: string;
}

export type MaybeUser = UserFromServer | null;

export interface AuthState {
  user: MaybeUser;
  loading: boolean;
  error: Error | null;
  isAuthenticated: boolean;
}

export interface UseAuthOptions {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
}

export interface UseAuthReturn extends AuthState {
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}
