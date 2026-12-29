import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { auth } from '@/firebase';

// Longer than the proxy timeout in next.config.mjs, so its answer arrives first.
export const api = axios.create({ baseURL: '/api/v1', timeout: 130_000 });

// Swaps the Firebase login for our own API token, which lasts one hour.
export async function exchangeToken() {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  const { data } = await axios.post('/api/v1/auth/exchange', { token: await user.getIdToken() }, { timeout: 30_000 });
  localStorage.setItem('apiToken', data.apiToken);
}

// Requests that expire together share one exchange.
let renewing: Promise<void> | null = null;

api.interceptors.request.use((config) => {
  config.headers.Authorization = `Bearer ${localStorage.getItem('apiToken')}`;
  return config;
});

api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const config = error.config as (InternalAxiosRequestConfig & { retried?: boolean }) | undefined;
  if (error.response?.status !== 401 || !config || config.retried) throw error;
  config.retried = true;
  renewing ??= exchangeToken().finally(() => { renewing = null; });
  await renewing;
  return api(config);
});

// The server's own explanation when it sent one.
export function errorMessage(error: unknown, fallback: string): string {
  const message = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
  return typeof message === 'string' ? message : fallback;
}

export function errorCode(error: unknown): string | undefined {
  return axios.isAxiosError(error) ? error.response?.data?.code : undefined;
}
