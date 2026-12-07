export const NAME_MAX_LENGTH = 200;
export const CODE_MAX_LENGTH = 50;
export const DESCRIPTION_MAX_LENGTH = 1000;
export const ADDRESS_MAX_LENGTH = 500;

/**
 * Mirrors the backend `add` validator (entity-management module/entities/validator/v1.js):
 * externalId is required, has no spaces and must not be a 24-char hex string (Mongo ObjectId).
 */
export const getCodeError = (code: string): { key: string; fallback: string } | null => {
  const value = code.trim();
  if (!value) return { key: 'admin.locations.errors.codeRequired', fallback: 'Code is required' };
  if (/\s/.test(value)) return { key: 'admin.locations.errors.codeNoSpaces', fallback: 'Code must not contain spaces' };
  if (/^[0-9a-fA-F]{24}$/.test(value)) {
    return { key: 'admin.locations.errors.codeInvalid', fallback: 'Code cannot be a 24-character hex value' };
  }
  return null;
};
