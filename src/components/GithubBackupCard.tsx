import React, { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { CloudBackupPayload, GithubSyncConfig } from '../utils/githubSync';
import {
  downloadBackupFromGithub,
  findExistingBackupGist,
  uploadBackupToGithub,
  verifyGithubToken,
} from '../utils/githubSync';
import { ConfirmModal } from './ConfirmModal';

interface GithubBackupCardProps {
  config: GithubSyncConfig | null;
  syncing: boolean;
  onUpdateConfig: (next: GithubSyncConfig | null) => void;
  onBuildPayload: () => CloudBackupPayload;
  onApplyPayload: (payload: CloudBackupPayload) => void;
  onSyncNow: () => Promise<void>;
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
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setStatusMsg({ type, text });
    if (type === 'ok') {
      window.setTimeout(() => setStatusMsg(null), 4000);
    }
  };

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
        onUpdateConfig({
          token: cleaned,
          gistId: existing.id,
          gistUrl: existing.html_url,
          username: user.login,
          avatarUrl: user.avatar_url,
          autoSync: true,
          lastSyncedAt: Date.now(),
        });
        setTokenInput('');
        showNotice(
          'ok',
          `已連線 @${user.login}，並偵測到既有雲端備份！可按「從雲端還原」或「立即備份」。`
        );
      } else {
        // First time: upload current data to create the private backup gist
        const created = await uploadBackupToGithub(cleaned, onBuildPayload());
        onUpdateConfig({
          token: cleaned,
          gistId: created.id,
          gistUrl: created.html_url,
          username: user.login,
          avatarUrl: user.avatar_url,
          autoSync: true,
          lastSyncedAt: Date.now(),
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
      await onSyncNow();
      showNotice('ok', '已成功備份到 GitHub 雲端！');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : '雲端備份失敗。');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFromCloud = async () => {
    if (!config) return;
    setRestoreConfirmOpen(false);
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
      const payload = await downloadBackupFromGithub(config.token, gistId);
      onApplyPayload(payload);
      onUpdateConfig({
        ...config,
        gistId,
        gistUrl,
        lastSyncedAt: Date.now(),
      });
      showNotice(
        'ok',
        `已從 GitHub 還原完成（共 ${payload.solves?.length ?? 0} 筆成績、CFOP 進度已同步）！`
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
            <h2 className="panel-card__title">GitHub 雲端備份（私密 Gist）</h2>
            <p className="gh-backup-sub">
              直接同步至你個人帳號的私密 GitHub Gist，跨手機與電腦皆可一鍵備份還原。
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
              只需 2 步：點擊右側按鈕建立僅含 <code>gist</code> 權限的 Token，貼上即可啟用自動雲端備份（Token 僅儲存在你的本機瀏覽器中）。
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
                        查看私密 Gist
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>

            <label className="gh-autosync-toggle">
              <input
                type="checkbox"
                checked={config.autoSync}
                onChange={(e) => onUpdateConfig({ ...config, autoSync: e.target.checked })}
              />
              <span>變更時自動備份</span>
            </label>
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
              <span>{isLoading ? '同步中...' : '立即備份到 GitHub'}</span>
            </button>
            <button
              id="btn-gh-restore"
              type="button"
              className="btn-secondary"
              disabled={isLoading}
              onClick={() => setRestoreConfirmOpen(true)}
            >
              <CloudDownload size={15} />
              <span>從 GitHub 下載還原</span>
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
        </div>
      )}

      {statusMsg && (
        <p className={`gh-status-msg ${statusMsg.type === 'err' ? 'gh-status-msg--err' : ''}`}>
          {statusMsg.text}
        </p>
      )}

      <ConfirmModal
        open={restoreConfirmOpen}
        title="從 GitHub 雲端還原備份？"
        description="將下載你 GitHub 私密 Gist 中的最新備份，並覆蓋目前瀏覽器的 CFOP 進度與所有計時成績。"
        confirmLabel="確定還原"
        onCancel={() => setRestoreConfirmOpen(false)}
        onConfirm={handleRestoreFromCloud}
      />

      <ConfirmModal
        open={disconnectConfirmOpen}
        title="中斷 GitHub 雲端連線？"
        description="這只會清除本機儲存的 Token，不會刪除你的本機資料或 GitHub 上的備份檔案。"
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
