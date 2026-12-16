import type {
  ForeshadowingOccurrenceRole,
  ForeshadowingStatus
} from '../types/domain';

export function statusAfterOccurrence(
  currentStatus: ForeshadowingStatus,
  role: ForeshadowingOccurrenceRole
): ForeshadowingStatus {
  return statusFromOccurrences(currentStatus, [role]);
}

export function statusFromOccurrences(
  currentStatus: ForeshadowingStatus,
  roles: ForeshadowingOccurrenceRole[]
): ForeshadowingStatus {
  if (currentStatus === 'abandoned') {
    return currentStatus;
  }

  if (roles.includes('recover')) {
    return 'recovered';
  }

  if (currentStatus === 'pending_recovery' && roles.length > 0) {
    return currentStatus;
  }

  if (roles.some((role) => role === 'hint' || role === 'develop' || role === 'reveal')) {
    return 'developing';
  }

  if (roles.includes('plant')) {
    return 'planted';
  }

  return currentStatus === 'idea' || currentStatus === 'pending' ? currentStatus : 'pending';
}

export function chapterDistance(
  currentChapterId: string,
  targetChapterId: string,
  chapterOrder: Map<string, number>
): number | undefined {
  const currentOrder = chapterOrder.get(currentChapterId);
  const targetOrder = chapterOrder.get(targetChapterId);
  return currentOrder === undefined || targetOrder === undefined ? undefined : targetOrder - currentOrder;
}
