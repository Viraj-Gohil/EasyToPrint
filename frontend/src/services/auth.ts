/**
 * Centralized Frontend Authentication Service
 */

import { apiClient } from './api';

export interface LoginCredentials {
  email: string;
  password: string;
  mfaCode?: string;
}

export interface RegisterShopPayload {
  shopName: string;
  ownerName: string;
  email: string;
  password: string;
  phone?: string;
  city?: string;
}

export const authService = {
  async login(credentials: LoginCredentials) {
    const res = await apiClient.post('/api/auth/login', credentials, { authenticated: true });
    if (res.ok && res.data?.accessToken) {
      apiClient.setAccessToken(res.data.accessToken);
    }
    return res;
  },

  async registerShop(payload: RegisterShopPayload) {
    const res = await apiClient.post('/api/auth/register', payload, { authenticated: true });
    if (res.ok && res.data?.accessToken) {
      apiClient.setAccessToken(res.data.accessToken);
    }
    return res;
  },

  async restoreSession() {
    return apiClient.get('/api/auth/session', { authenticated: true });
  },

  async logout() {
    try {
      await apiClient.post('/api/auth/logout', {}, { authenticated: true });
    } finally {
      apiClient.setAccessToken(null);
    }
  },

  async requestPasswordReset(email: string) {
    return apiClient.post('/api/auth/forgot-password', { email }, { authenticated: false });
  },

  async resetPassword(token: string, newPassword: string) {
    return apiClient.post('/api/auth/reset-password', { token, newPassword }, { authenticated: false });
  },
};
