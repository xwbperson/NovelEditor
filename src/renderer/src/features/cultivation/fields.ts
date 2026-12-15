

export function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function hasAnyText(values: string[]): boolean {
  return values.some((value) => value.trim());
}

export function displayText(value: string | undefined, fallback = '未填写'): string {
  return value?.trim() || fallback;
}
