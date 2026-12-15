/// <reference types="vite/client" />

import type { NovelWorkshopApi } from '@shared/types/api';

declare global {
  interface Window {
    novelWorkshop: NovelWorkshopApi;
  }
}
