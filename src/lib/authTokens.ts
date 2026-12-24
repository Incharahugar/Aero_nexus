/**
 * In-memory token store for JWT Bearer access tokens and CSRF tokens.
 * Kept strictly in JavaScript memory — never written to localStorage or sessionStorage.
 */

let inMemoryAccessToken: string | null = null;
let inMemoryCsrfToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token && token.trim() ? token.trim() : null;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
}

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token && token.trim() ? token.trim() : null;
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

export function clearCsrfToken(): void {
  inMemoryCsrfToken = null;
}

export function clearAuthTokens(): void {
  inMemoryAccessToken = null;
  inMemoryCsrfToken = null;
}
