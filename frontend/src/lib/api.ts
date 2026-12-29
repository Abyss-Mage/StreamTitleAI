import axios, { AxiosError } from 'axios';

// The session is a cookie that scripts cannot read. The browser sends it by itself.
// The timeout is longer than the slowest AI answer.
export const api = axios.create({ baseURL: '/api/v1', timeout: 130_000 });

// Tells AuthProvider that the session has ended, whichever request noticed it.
export const SESSION_ENDED = 'session-ended';

api.interceptors.response.use(undefined, (error: AxiosError) => {
  if (error.response?.status === 401 && !error.config?.url?.startsWith('/auth/')) {
    window.dispatchEvent(new Event(SESSION_ENDED));
  }
  throw error;
});

// The server's own explanation when it sent one.
export function errorMessage(error: unknown, fallback: string): string {
  const message = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
  return typeof message === 'string' ? message : fallback;
}

export function errorCode(error: unknown): string | undefined {
  return axios.isAxiosError(error) ? error.response?.data?.code : undefined;
}
