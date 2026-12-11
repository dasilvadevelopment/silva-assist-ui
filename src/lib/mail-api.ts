import { jsonBody, request } from '@/lib/assistant-api';

/** Mail (read-only): Gmail and Proton, downloaded and organized by Silva. */

export interface MailSummary {
  id: number;
  account: string;
  from_name: string | null;
  from_address: string | null;
  subject: string | null;
  date: string | null;
  snippet: string | null;
  seen: boolean;
  category: string | null;
  important: boolean;
  attachments: { filename: string; mime: string; size: number; file_id?: string }[];
}

export interface MailFull extends MailSummary {
  to: string | null;
  cc: string | null;
  body: string | null;
}

export interface MailSender {
  id: number;
  address: string;
  name: string | null;
  category: string | null;
  important: boolean;
  important_override: boolean | null;
  decided_by: 'model' | 'user' | null;
  message_count: number;
  last_seen: string | null;
}

export interface MailOverview {
  accounts: {
    name: string;
    address: string | null;
    configured: boolean;
    stored: number;
    on_server: number | null;
    complete: boolean;
    last_sync_at: string | null;
    error: string | null;
  }[];
  categories: Record<string, number>;
  top_senders: MailSender[];
  still_indexing: number;
  senders_to_sort: number;
  category_names: string[];
}

export const getMailOverview = () => request<MailOverview>('/api/mail/overview');

export function getMail(params: {
  q?: string;
  category?: string;
  important?: boolean;
  before?: string;
  limit?: number;
}): Promise<MailSummary[]> {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');
  return request<MailSummary[]>(`/api/mail/messages${query ? `?${query}` : ''}`);
}

export const getMailMessage = (id: number) => request<MailFull>(`/api/mail/messages/${id}`);

export const getMailSenders = (params: { category?: string; q?: string } = {}) =>
  request<MailSender[]>(
    `/api/mail/senders?limit=200${params.category ? `&category=${params.category}` : ''}${
      params.q ? `&q=${encodeURIComponent(params.q)}` : ''
    }`,
  );

export const updateMailSender = (id: number, fields: { category?: string; important?: boolean }) =>
  request<MailSender>(`/api/mail/senders/${id}`, { method: 'PATCH', ...jsonBody(fields) });

export const syncMail = () => request<{ status: string }>('/api/mail/sync', { method: 'POST' });

export function mailDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}
