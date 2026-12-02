import { STORAGE_KEYS } from '@constants/STORAGE_KEYS';

// IDP mode of Sessions & Support saved in sessionStorage (web only) so it survives a refresh and is shared with Session Details
export const idpSessionStore = {
  save: (data: Record<string, any>) => {
    try {
      if (typeof window !== 'undefined') window.sessionStorage?.setItem(STORAGE_KEYS.IDP_ASSIGN_CONTEXT, JSON.stringify(data));
    } catch { /* storage unavailable */ }
  },
  read: (): Record<string, any> | null => {
    try {
      const raw = typeof window !== 'undefined' ? window.sessionStorage?.getItem(STORAGE_KEYS.IDP_ASSIGN_CONTEXT) : null;
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  clear: () => {
    try {
      if (typeof window !== 'undefined') window.sessionStorage?.removeItem(STORAGE_KEYS.IDP_ASSIGN_CONTEXT);
    } catch { /* storage unavailable */ }
  },
};
