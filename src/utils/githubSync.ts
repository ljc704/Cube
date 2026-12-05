import type { AppSettings, CompRound, ProgressMap, SolveRecord } from '../types/cube';

export const BACKUP_FILENAME = 'cubeflow-backup.json';
const GIST_DESCRIPTION = 'CubeFlow Cloud Backup — CFOP 學習進度與計時紀錄';

export interface CloudBackupPayload {
  app: 'CubeFlow';
  version: 2;
  exportedAt: string;
  solves: SolveRecord[];
  compRounds: CompRound[];
  progress: ProgressMap;
  settings: AppSettings;
}

export interface GithubSyncConfig {
  token: string;
  gistId?: string;
  gistUrl?: string;
  username?: string;
  avatarUrl?: string;
  autoSync: boolean;
  lastSyncedAt?: number;
}

export interface GithubUser {
  login: string;
  avatar_url: string;
}

function authHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
  };
}

export async function verifyGithubToken(token: string): Promise<GithubUser> {
  const res = await fetch('https://api.github.com/user', {
    headers: authHeaders(token),
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error('Token 無效或已過期，請重新產生。');
    throw new Error(`無法驗證 GitHub 帳號（HTTP ${res.status}）`);
  }
  return (await res.json()) as GithubUser;
}

export async function findExistingBackupGist(
  token: string
): Promise<{ id: string; html_url: string; updated_at: string } | null> {
  const res = await fetch('https://api.github.com/gists?per_page=100', {
    headers: authHeaders(token),
  });
  if (!res.ok) {
    if (res.status === 403) throw new Error('Token 缺少 gist 權限，請勾選 gist 權限後再試。');
    throw new Error(`讀取 Gist 清單失敗（HTTP ${res.status}）`);
  }
  const list = (await res.json()) as Array<{
    id: string;
    html_url: string;
    updated_at: string;
    files: Record<string, unknown>;
  }>;
  const found = list.find((g) => g.files && BACKUP_FILENAME in g.files);
  return found ? { id: found.id, html_url: found.html_url, updated_at: found.updated_at } : null;
}

export async function uploadBackupToGithub(
  token: string,
  payload: CloudBackupPayload,
  existingGistId?: string
): Promise<{ id: string; html_url: string }> {
  const body = JSON.stringify({
    description: GIST_DESCRIPTION,
    public: false,
    files: {
      [BACKUP_FILENAME]: {
        content: JSON.stringify(payload, null, 2),
      },
    },
  });

  if (existingGistId) {
    const patchRes = await fetch(`https://api.github.com/gists/${existingGistId}`, {
      method: 'PATCH',
      headers: authHeaders(token),
      body,
    });
    if (patchRes.ok) {
      const data = (await patchRes.json()) as { id: string; html_url: string };
      return { id: data.id, html_url: data.html_url };
    }
    if (patchRes.status !== 404) {
      if (patchRes.status === 401) throw new Error('Token 無效或已過期。');
      if (patchRes.status === 403) throw new Error('Token 缺少 gist 寫入權限。');
      throw new Error(`雲端上傳失敗（HTTP ${patchRes.status}）`);
    }
    // If 404 (gist was manually deleted on GitHub), fall through to create a fresh one
  }

  const postRes = await fetch('https://api.github.com/gists', {
    method: 'POST',
    headers: authHeaders(token),
    body,
  });
  if (!postRes.ok) {
    if (postRes.status === 401) throw new Error('Token 無效或已過期。');
    if (postRes.status === 403) throw new Error('Token 缺少 gist 權限，請確認已勾選 gist。');
    throw new Error(`建立雲端備份失敗（HTTP ${postRes.status}）`);
  }
  const created = (await postRes.json()) as { id: string; html_url: string };
  return { id: created.id, html_url: created.html_url };
}

export async function downloadBackupFromGithub(
  token: string,
  gistId: string
): Promise<CloudBackupPayload> {
  const res = await fetch(`https://api.github.com/gists/${gistId}`, {
    headers: authHeaders(token),
  });
  if (!res.ok) {
    if (res.status === 404) throw new Error('找不到雲端備份檔案（可能已在 GitHub 上被刪除）。');
    throw new Error(`下載雲端備份失敗（HTTP ${res.status}）`);
  }
  const data = (await res.json()) as {
    files?: Record<string, { content?: string; truncated?: boolean; raw_url?: string }>;
  };
  const file = data.files?.[BACKUP_FILENAME];
  if (!file) throw new Error('此 Gist 中找不到 cubeflow-backup.json。');

  let rawText = file.content ?? '';
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url);
    if (!rawRes.ok) throw new Error('下載完整備份內容失敗。');
    rawText = await rawRes.text();
  }

  const parsed = JSON.parse(rawText) as CloudBackupPayload;
  if (!parsed || (typeof parsed.progress !== 'object' && !Array.isArray(parsed.solves))) {
    throw new Error('雲端備份格式不正確。');
  }
  return parsed;
}
