import type { ApiError, ApiResult } from '../../shared/types/api';

export class DomainError extends Error {
  code: string;
  details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof DomainError) {
    return {
      code: error.code,
      message: /[\u3400-\u9fff]/.test(error.message)
        ? error.message
        : error.code.endsWith('NOT_FOUND')
          ? '未找到相关记录，请刷新后重试。'
          : '操作未完成，请检查输入内容和数据状态。',
      details: error.details
    };
  }

  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (['ENOSPC', 'SQLITE_FULL'].includes(code))
      return { code: 'STORAGE_FULL', message: '磁盘空间不足，请释放空间后重试' };
    if (['EACCES', 'EPERM', 'SQLITE_READONLY'].includes(code))
      return { code: 'ACCESS_DENIED', message: '无法写入，请检查目录权限或文件占用' };
    if (code === 'SQLITE_BUSY') return { code: 'BUSY', message: '数据库正被使用，请稍后重试' };
    if (code.startsWith('SQLITE_'))
      return { code: 'DATABASE_ERROR', message: '数据库操作失败，请检查数据安全中心或恢复点' };
    return {
      code: 'OPERATION_FAILED',
      message: /[\u3400-\u9fff]/.test(error.message) ? error.message : '操作失败，请检查输入内容和存储位置后重试'
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: '未知错误，请重试'
  };
}

export function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data };
}

export function fail<T = never>(error: unknown): ApiResult<T> {
  console.error(error);
  return { ok: false, error: toApiError(error) };
}
