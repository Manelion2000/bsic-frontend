import { HttpErrorResponse } from '@angular/common/http';

export function extractErrorMessage(err: any, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string' && err.trim()) return err;

  if (err instanceof HttpErrorResponse) {
    if (err.error instanceof ProgressEvent || err.status === 0) {
      return 'Connexion impossible. Vérifiez votre réseau et réessayez.';
    }
    if (err.status >= 500) {
      return 'Le service est temporairement indisponible. Réessayez dans quelques instants.';
    }
    if (typeof err.error === 'string' && err.error.trim()) return err.error;
    const nested = err.error?.message || err.error?.error || err.error?.detail;
    if (typeof nested === 'string' && nested.trim()) return nested;
    return fallback;
  }

  if (err instanceof ProgressEvent) {
    return 'Connexion impossible. Vérifiez votre réseau et réessayez.';
  }

  const message = err?.error?.message || err?.error?.error || err?.error?.detail || err?.error || err?.message;
  if (typeof message === 'string' && message.trim()) return message;

  return fallback;
}
