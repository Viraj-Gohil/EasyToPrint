/**
 * Centralized Frontend Printer & Queue Management Service
 */

import { apiClient } from './api';

export const printerService = {
  async listShopPrinters(shopId: string) {
    return apiClient.get(`/api/shop/${encodeURIComponent(shopId)}/printers`);
  },

  async updatePrinterRegistration(shopId: string, printerId: string, registered: boolean) {
    return apiClient.post(`/api/shop/${encodeURIComponent(shopId)}/printers/register`, {
      printerId,
      registered,
    });
  },

  async getPublicShopCapabilities(shopSlug: string) {
    return apiClient.get(`/api/public/shop/${encodeURIComponent(shopSlug)}/capabilities`, {
      authenticated: false,
    });
  },

  async getTrackingStatus(jobIdOrToken: string) {
    return apiClient.get(`/api/public/print-tracking/${encodeURIComponent(jobIdOrToken)}`, {
      authenticated: false,
    });
  },
};
