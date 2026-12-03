import {
  authResponseSchema,
  userSchema,
  type LoginRequest,
  type RegisterRequest,
  type UpdateProfileRequest,
  type User,
} from '@theatre-buddy/contracts';
import { z } from 'zod';
import { applyAuthResponse, clearSession, CSRF_HEADERS, setUser } from '../auth/session';
import { apiRequest } from './client';

export async function register(input: RegisterRequest): Promise<User> {
  const response = await apiRequest('/api/v1/auth/register', authResponseSchema, {
    method: 'POST',
    body: input,
  });
  applyAuthResponse(response);
  return response.user;
}

export async function login(input: LoginRequest): Promise<User> {
  const response = await apiRequest('/api/v1/auth/login', authResponseSchema, {
    method: 'POST',
    body: input,
  });
  applyAuthResponse(response);
  return response.user;
}

/** Ends the session on the server, then locally. Signs out locally even if the server is unreachable. */
export async function logout(): Promise<void> {
  try {
    await apiRequest('/api/v1/auth/logout', z.unknown(), { method: 'POST', headers: CSRF_HEADERS });
  } finally {
    clearSession();
  }
}

export async function updateProfile(input: UpdateProfileRequest): Promise<User> {
  const user = await apiRequest('/api/v1/me', userSchema, { method: 'PATCH', body: input });
  setUser(user);
  return user;
}
