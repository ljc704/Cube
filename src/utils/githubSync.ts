import type { AppSettings, CompRound, ProgressMap, SolveRecord } from '../types/cube';
import { computeSessionStats } from './stats';

export const BACKUP_FILENAME = 'cubeflow-backup.json';
export const HISTORY_FILENAME = 'cubeflow-history.json';
const GIST_DESCRIPTION = 'CubeFlow Cloud Backup — CFOP 學習進度與計時紀錄';

export interface CloudBackupPayload {
  app: 'CubeFlow';
  version: 2;
  exportedAt: string;
  solves: SolveRecord[];
  compRounds: CompRound[];
  activeCompSolveIds?: string[];
  activeCompSolveIds2x2?: string[];
  progress: ProgressMap;
  settings: AppSettings;
}

export interface BackupLogEntry {
  createdAt: number;
  source: 'manual' | 'auto';
  cfopLearned: number;
  solveCount: number;
  compSolveCount?: number;
  compRoundCount: number;
  bestSingleMs: number | null;
  bestCompSbMs?: number | null;
}

export interface CloudBackupRevision {
  version: string; // Gist commit SHA
  committedAt: string;
  log?: BackupLogEntry;
}

export interface GithubSyncConfig {
  token: string;
  gistId?: string;
  gistUrl?: string;
  username?: string;
  avatarUrl?: string;
  autoSync: boolean;
  autoRestore?: boolean;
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

export function buildLogEntry(
  payload: CloudBackupPayload,
  source: 'manual' | 'auto'
): BackupLogEntry {
  const cfopLearned = Object.values(payload.progress || {}).filter(
    (p) => p?.status === 'learned'
  ).length;
  const allSolves = payload.solves || [];
  const rounds = payload.compRounds || [];
  const compIds = new Set([
    ...rounds.flatMap((r) => r.solves.map((s) => s.id)),
    ...(payload.activeCompSolveIds || []),
  ]);
  const compSolves = allSolves.filter(
    (s) => s.mode === 'competition' || (s.mode === undefined && compIds.has(s.id))
  );
  const practiceSolves = allSolves.filter(
    (s) => !(s.mode === 'competition' || (s.mode === undefined && compIds.has(s.id)))
  );
  const practiceStats = computeSessionStats(practiceSolves);
  const compStats = computeSessionStats(compSolves);
  return {
    createdAt: Date.now(),
    source,
    cfopLearned,
    solveCount: allSolves.length,
    compSolveCount: compSolves.length,
    compRoundCount: rounds.length,
    bestSingleMs: practiceStats.bestSingle,
    bestCompSbMs: compStats.bestSingle,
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

async function fetchExistingHistoryLog(
  token: string,
  gistId: string
): Promise<BackupLogEntry[]> {
  try {
    const res = await fetch(`https://api.github.com/gists/${gistId}`, {
      headers: authHeaders(token),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      files?: Record<string, { content?: string }>;
    };
    const raw = data.files?.[HISTORY_FILENAME]?.content;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BackupLogEntry[]) : [];
  } catch {
    return [];
  }
}

export async function uploadBackupToGithub(
  token: string,
  payload: CloudBackupPayload,
  existingGistId?: string,
  source: 'manual' | 'auto' = 'manual'
): Promise<{ id: string; html_url: string; updatedAt: number }> {
  const prevLogs = existingGistId ? await fetchExistingHistoryLog(token, existingGistId) : [];
  const nextLogs = [buildLogEntry(payload, source), ...prevLogs].slice(0, 30);

  const body = JSON.stringify({
    description: GIST_DESCRIPTION,
    public: false,
    files: {
      [BACKUP_FILENAME]: {
        content: JSON.stringify(payload, null, 2),
      },
      [HISTORY_FILENAME]: {
        content: JSON.stringify(nextLogs, null, 2),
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
      const data = (await patchRes.json()) as {
        id: string;
        html_url: string;
        updated_at?: string;
      };
      const updatedAt = data.updated_at ? Date.parse(data.updated_at) || Date.now() : Date.now();
      return { id: data.id, html_url: data.html_url, updatedAt };
    }
    if (patchRes.status !== 404) {
      if (patchRes.status === 401) throw new Error('Token 無效或已過期。');
      if (patchRes.status === 403) throw new Error('Token 缺少 gist 寫入權限。');
      throw new Error(`雲端上傳失敗（HTTP ${patchRes.status}）`);
    }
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
  const created = (await postRes.json()) as {
    id: string;
    html_url: string;
    updated_at?: string;
  };
  const updatedAt = created.updated_at ? Date.parse(created.updated_at) || Date.now() : Date.now();
  return { id: created.id, html_url: created.html_url, updatedAt };
}

export async function listCloudBackupRevisions(
  token: string,
  gistId: string
): Promise<CloudBackupRevision[]> {
  const [commitsRes, logs] = await Promise.all([
    fetch(`https://api.github.com/gists/${gistId}/commits?per_page=20`, {
      headers: authHeaders(token),
    }),
    fetchExistingHistoryLog(token, gistId),
  ]);

  if (!commitsRes.ok) {
    if (commitsRes.status === 404) return [];
    throw new Error(`無法載入備份紀錄（HTTP ${commitsRes.status}）`);
  }

  const commits = (await commitsRes.json()) as Array<{
    version: string;
    committed_at: string;
  }>;

  return commits.map((c, idx) => ({
    version: c.version,
    committedAt: c.committed_at,
    log: logs[idx],
  }));
}

export async function downloadBackupWithMeta(
  token: string,
  gistId: string,
  versionSha?: string
): Promise<{ payload: CloudBackupPayload; updatedAt: number }> {
  const url = versionSha
    ? `https://api.github.com/gists/${gistId}/${versionSha}`
    : `https://api.github.com/gists/${gistId}`;
  const res = await fetch(url, {
    headers: authHeaders(token),
  });
  if (!res.ok) {
    if (res.status === 404) throw new Error('找不到該筆雲端備份版本。');
    throw new Error(`下載雲端備份失敗（HTTP ${res.status}）`);
  }
  const data = (await res.json()) as {
    updated_at?: string;
    files?: Record<string, { content?: string; truncated?: boolean; raw_url?: string }>;
  };
  const file = data.files?.[BACKUP_FILENAME];
  if (!file) throw new Error('此備份版本中找不到 cubeflow-backup.json。');

  let rawText = file.content ?? '';
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url);
    if (!rawRes.ok) throw new Error('下載完整備份內容失敗。');
    rawText = await rawRes.text();
  }

  const parsed = JSON.parse(rawText) as CloudBackupPayload;
  if (
    !parsed ||
    (typeof parsed.progress !== 'object' &&
      !Array.isArray(parsed.solves) &&
      !Array.isArray(parsed.compRounds))
  ) {
    throw new Error('雲端備份格式不正確。');
  }
  const gistMs = data.updated_at ? Date.parse(data.updated_at) : NaN;
  const exportedMs = parsed.exportedAt ? Date.parse(parsed.exportedAt) : NaN;
  const updatedAt = Math.max(
    Number.isFinite(gistMs) ? gistMs : 0,
    Number.isFinite(exportedMs) ? exportedMs : 0
  );
  return { payload: parsed, updatedAt: updatedAt || Date.now() };
}

export async function downloadBackupFromGithub(
  token: string,
  gistId: string,
  versionSha?: string
): Promise<CloudBackupPayload> {
  const { payload } = await downloadBackupWithMeta(token, gistId, versionSha);
  return payload;
}
