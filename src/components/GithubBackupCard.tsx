import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  History,
  KeyRound,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type {
  CloudBackupPayload,
  CloudBackupRevision,
  GithubSyncConfig,
} from '../utils/githubSync';
import {
  downloadBackupWithMeta,
  findExistingBackupGist,
  listCloudBackupRevisions,
  uploadBackupToGithub,
  verifyGithubToken,
} from '../utils/githubSync';
import { formatTime } from '../utils/stats';
import { ConfirmModal } from './ConfirmModal';

interface GithubBackupCardProps {
  config: GithubSyncConfig | null;
  syncing: boolean;
  onUpdateConfig: (next: GithubSyncConfig | null) => void;
  onBuildPayload: () => CloudBackupPayload;
  onApplyPayload: (payload: CloudBackupPayload) => void;
  onSyncNow: (source?: 'manual' | 'auto') => Promise<void>;
}

const CREATE_TOKEN_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=CubeFlow%20Cloud%20Backup';

export const GithubBackupCard: React.FC<GithubBackupCardProps> = ({
  config,
  syncing,
  onUpdateConfig,
  onBuildPayload,
  onApplyPayload,
  onSyncNow,
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [revisions, setRevisions] = useState<CloudBackupRevision[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<{
    version?: string;
    label: string;
  } | null>(null);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setStatusMsg({ type, text });
    if (type === 'ok') {
      window.setTimeout(() => setStatusMsg(null), 4000);
    }
  };

  const fetchRevisions = useCallback(async (token: string, gistId: string) => {
    setLoadingRevisions(true);
    try {
      const list = await listCloudBackupRevisions(token, gistId);
      setRevisions(list);
    } catch {
      // Non-blocking
    } finally {
      setLoadingRevisions(false);
    }
  }, []);

  useEffect(() => {
    if (config?.token && config.gistId) {
      fetchRevisions(config.token, config.gistId);
    } else {
      setRevisions([]);
    }
  }, [config?.token, config?.gistId, config?.lastSyncedAt, fetchRevisions]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const user = await verifyGithubToken(cleaned);
      const existing = await findExistingBackupGist(cleaned);

      if (existing) {
        const { payload, updatedAt } = await downloadBackupWithMeta(cleaned, existing.id);
        onApplyPayload(payload);
        onUpdateConfig({
          token: cleaned,
          gistId: existing.id,
          gistUrl: existing.html_url,
          username: user.login,
          avatarUrl: user.avatar_url,
          autoSync: true,
          autoRestore: true,
          lastSyncedAt: updatedAt,
        });
        setTokenInput('');
        showNotice(
          'ok',
          `已連線 @${user.login}，並自動還原最新雲端備份（${payload.solves?.length ?? 0} 筆成績${
            (payload.compRounds?.length ?? 0) > 0 ? `、${payload.compRounds.length} 輪比賽` : ''
          }）！`
        );
      } else {
        const created = await uploadBackupToGithub(cleaned, onBuildPayload(), undefined, 'manual');
        onUpdateConfig({
          token: cleaned,
          gistId: created.id,
          gistUrl: created.html_url,
          username: user.login,
          avatarUrl: user.avatar_url,
          autoSync: true,
          autoRestore: true,
          lastSyncedAt: created.updatedAt,
        });
        setTokenInput('');
        showNotice('ok', `已連線 @${user.login} 並建立私密 GitHub Gist 完成首次雲端備份！`);
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : '連線失敗，請檢查 Token。');
    } finally {
      setBusy(false);
    }
  };

  const handleManualUpload = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await onSyncNow('manual');
      showNotice('ok', '已新增一筆雲端備份紀錄到 GitHub！');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : '雲端備份失敗。');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreConfirmed = async () => {
    if (!config || !restoreTarget) return;
    const targetVer = restoreTarget.version;
    setRestoreTarget(null);
    setBusy(true);
    setStatusMsg(null);
    try {
      let gistId = config.gistId;
      let gistUrl = config.gistUrl;
      if (!gistId) {
        const found = await findExistingBackupGist(config.token);
        if (!found) throw new Error('你的 GitHub 帳號中尚未有 CubeFlow 雲端備份。');
        gistId = found.id;
        gistUrl = found.html_url;
      }
      const { payload, updatedAt } = await downloadBackupWithMeta(config.token, gistId, targetVer);
      onApplyPayload(payload);
      onUpdateConfig({
        ...config,
        gistId,
        gistUrl,
        lastSyncedAt: updatedAt,
      });
      showNotice(
        'ok',
        `已還原完成（共 ${payload.solves?.length ?? 0} 筆成績${
          (payload.compRounds?.length ?? 0) > 0 ? `、${payload.compRounds.length} 輪比賽` : ''
        }，CFOP 進度已同步）！`
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : '還原失敗。');
    } finally {
      setBusy(false);
    }
  };

  const isLoading = busy || syncing;

  return (
    <div className="panel-card gh-backup-card">
      <div className="panel-card__header">
        <div className="gh-backup-head">
          <span className="gh-backup-icon" aria-hidden="true">
            <Cloud size={18} />
          </span>
          <div>
            <h2 className="panel-card__title">GitHub 雲端備份紀錄（私密 Gist）</h2>
            <p className="gh-backup-sub">
              每次備份都會保留歷史版本紀錄，隨時可檢視備份明細並還原任一歷史時間點。
            </p>
          </div>
        </div>
        {config && (
          <span className="gh-connected-pill">
            <CheckCircle2 size={13} />
            <span>已連線 @{config.username}</span>
          </span>
        )}
      </div>

      {!config ? (
        <div className="gh-setup">
          <div className="gh-steps">
            <p className="gh-steps__text">
              只需 2 步：點擊右側按鈕建立僅含 <code>gist</code> 權限的 Token，貼上即可啟用雲端備份與歷史版本紀錄（Token 僅儲存在你的本機瀏覽器中）。
            </p>
            <a
              href={CREATE_TOKEN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary gh-token-link"
            >
              <KeyRound size={14} />
              <span>前往 GitHub 建立 Token</span>
              <ExternalLink size={13} />
            </a>
          </div>

          <form className="gh-form" onSubmit={handleConnect}>
            <input
              id="gh-token-input"
              type="password"
              className="text-input mono-input"
              placeholder="貼上你的 GitHub Personal Access Token (ghp_...)"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              disabled={isLoading}
              autoComplete="off"
            />
            <button
              id="btn-gh-connect"
              type="submit"
              className="btn-primary"
              disabled={isLoading || !tokenInput.trim()}
            >
              {isLoading ? <RefreshCw size={14} className="spin" /> : <Cloud size={14} />}
              <span>{isLoading ? '連線中...' : '連線並啟用備份'}</span>
            </button>
          </form>
        </div>
      ) : (
        <div className="gh-connected">
          <div className="gh-account-row">
            <div className="gh-account-info">
              {config.avatarUrl && (
                <img
                  src={config.avatarUrl}
                  alt={config.username ?? 'GitHub'}
                  className="gh-avatar"
                />
              )}
              <div>
                <div className="gh-account-name">@{config.username}</div>
                <div className="gh-account-meta">
                  {config.lastSyncedAt
                    ? `上次同步：${new Date(config.lastSyncedAt).toLocaleString('zh-TW', {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : '尚未同步'}
                  {config.gistUrl && (
                    <>
                      {' · '}
                      <a
                        href={config.gistUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gh-gist-link"
                      >
                        在 GitHub 檢視 Gist
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="gh-toggles-col">
              <label className="gh-autosync-toggle">
                <input
                  type="checkbox"
                  checked={config.autoSync}
                  onChange={(e) => onUpdateConfig({ ...config, autoSync: e.target.checked })}
                />
                <span>變更時自動備份</span>
              </label>
              <label className="gh-autosync-toggle">
                <input
                  type="checkbox"
                  checked={config.autoRestore ?? true}
                  onChange={(e) => onUpdateConfig({ ...config, autoRestore: e.target.checked })}
                />
                <span>開啟時自動還原最新備份</span>
              </label>
            </div>
          </div>

          <div className="gh-actions">
            <button
              id="btn-gh-upload"
              type="button"
              className="btn-primary"
              disabled={isLoading}
              onClick={handleManualUpload}
            >
              {isLoading ? <RefreshCw size={14} className="spin" /> : <CloudUpload size={15} />}
              <span>{isLoading ? '同步中...' : '立即新增雲端備份'}</span>
            </button>
            <button
              id="btn-gh-restore"
              type="button"
              className="btn-secondary"
              disabled={isLoading}
              onClick={() => setRestoreTarget({ label: '最新雲端版本' })}
            >
              <CloudDownload size={15} />
              <span>還原最新備份</span>
            </button>
            <button
              id="btn-gh-disconnect"
              type="button"
              className="btn-ghost-sm gh-disconnect-btn"
              disabled={isLoading}
              onClick={() => setDisconnectConfirmOpen(true)}
            >
              <LogOut size={14} />
              <span>中斷連線</span>
            </button>
          </div>

          {/* Versioned Cloud Backup History List */}
          <div className="gh-history">
            <div className="gh-history__head">
              <span className="gh-history__title">
                <History size={14} />
                <span>雲端備份歷史紀錄（最近 {revisions.length} 筆）</span>
              </span>
              {config.gistId && (
                <button
                  type="button"
                  className="text-btn"
                  disabled={loadingRevisions}
                  onClick={() => fetchRevisions(config.token, config.gistId!)}
                >
                  <RefreshCw size={13} className={loadingRevisions ? 'spin' : ''} />
                  <span>重新整理</span>
                </button>
              )}
            </div>

            {loadingRevisions && revisions.length === 0 ? (
              <p className="gh-history__empty">正在載入 GitHub 雲端備份紀錄...</p>
            ) : revisions.length === 0 ? (
              <p className="gh-history__empty">尚無歷史備份紀錄。</p>
            ) : (
              <div className="gh-history__list">
                {revisions.map((rev, idx) => {
                  const dtStr = new Date(rev.committedAt).toLocaleString('zh-TW', {
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  });
                  return (
                    <div key={rev.version} className="gh-history__row">
                      <div className="gh-history__info">
                        <div className="gh-history__top">
                          <span className="gh-history__time">{dtStr}</span>
                          {idx === 0 && <span className="gh-latest-tag">最新</span>}
                          {rev.log && (
                            <span className="gh-source-tag">
                              {rev.log.source === 'manual' ? '手動備份' : '自動備份'}
                            </span>
                          )}
                          <span className="gh-sha">{rev.version.slice(0, 7)}</span>
                        </div>
                        {rev.log ? (
                          <div className="gh-history__meta">
                            CFOP {rev.log.cfopLearned}/119 · {rev.log.solveCount} 筆成績
                            {rev.log.compRoundCount > 0
                              ? ` · 比賽 ${rev.log.compRoundCount} 輪`
                              : ''}
                            {rev.log.bestSingleMs !== null
                              ? ` · PB ${formatTime(rev.log.bestSingleMs)}`
                              : ''}
                            {rev.log.bestCompSbMs !== undefined && rev.log.bestCompSbMs !== null
                              ? ` · SB ${formatTime(rev.log.bestCompSbMs)}`
                              : ''}
                          </div>
                        ) : (
                          <div className="gh-history__meta">GitHub Gist 歷史快照</div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        disabled={isLoading}
                        onClick={() =>
                          setRestoreTarget({
                            version: rev.version,
                            label: `${dtStr}（${rev.version.slice(0, 7)}）`,
                          })
                        }
                      >
                        還原此版本
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {statusMsg && (
        <p className={`gh-status-msg ${statusMsg.type === 'err' ? 'gh-status-msg--err' : ''}`}>
          {statusMsg.text}
        </p>
      )}

      <ConfirmModal
        open={Boolean(restoreTarget)}
        title="確定還原此雲端備份版本？"
        description={
          restoreTarget
            ? `將從 GitHub 下載「${restoreTarget.label}」並覆蓋目前瀏覽器的 CFOP 進度與所有計時成績。`
            : ''
        }
        confirmLabel="確定還原"
        onCancel={() => setRestoreTarget(null)}
        onConfirm={handleRestoreConfirmed}
      />

      <ConfirmModal
        open={disconnectConfirmOpen}
        title="中斷 GitHub 雲端連線？"
        description="這只會清除本機儲存的 Token，不會刪除你的本機資料或 GitHub 上的所有備份紀錄。"
        confirmLabel="確定中斷"
        onCancel={() => setDisconnectConfirmOpen(false)}
        onConfirm={() => {
          onUpdateConfig(null);
          setDisconnectConfirmOpen(false);
          setStatusMsg(null);
        }}
      />
    </div>
  );
};
