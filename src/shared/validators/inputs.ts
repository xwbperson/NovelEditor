export function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${fieldName} is required`);
  }

  return value.trim();
}

export function optionalString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
