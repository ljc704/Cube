import { CFOP_COUNTS } from '../data/cfop';
import type { ProgressMap, SolveRecord } from '../types/cube';
import { computeSessionStats, formatSolveDisplay, formatTime } from './stats';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawMiniSolvedCube(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  const cx = x + s / 2;
  const cy = y + s / 2;
  const r = s * 0.44;
  const dx = r * 0.866;
  const dy = r * 0.5;

  // Top White
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + dx, cy - dy);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx - dx, cy - dy);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Left Blue
  ctx.beginPath();
  ctx.moveTo(cx - dx, cy - dy);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - dx, cy + dy);
  ctx.closePath();
  ctx.fillStyle = '#2563EB';
  ctx.fill();
  ctx.stroke();

  // Right Orange
  ctx.beginPath();
  ctx.moveTo(cx + dx, cy - dy);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx + dx, cy + dy);
  ctx.closePath();
  ctx.fillStyle = '#F97316';
  ctx.fill();
  ctx.stroke();
}

async function exportCanvasAsPng(canvas: HTMLCanvasElement, filename: string): Promise<'shared' | 'downloaded'> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('無法產生圖片');

  // Try native Web Share API with file on supported mobile/tablet browsers
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & {
    canShare?: (data: { files?: File[] }) => boolean;
  };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'CubeFlow 戰績卡' });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
      // Fall back to download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}

export async function generateCompShareCard(params: {
  ao5: number | null;
  sb: number | null;
  solves: SolveRecord[];
  bestIdx: number;
  worstIdx: number;
  cfopLearned: number;
}): Promise<'shared' | 'downloaded'> {
  const W = 1080;
  const H = 860;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Warm alabaster studio background
  ctx.fillStyle = '#F5F4F0';
  ctx.fillRect(0, 0, W, H);

  // Outer card
  roundRect(ctx, 48, 48, W - 96, H - 96, 32);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 21, 24, 0.1)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header brand
  drawMiniSolvedCube(ctx, 92, 88, 52);
  ctx.fillStyle = '#141518';
  ctx.font = '700 34px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  ctx.fillText('CubeFlow', 158, 126);

  ctx.fillStyle = '#6B7280';
  ctx.font = '600 22px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  ctx.textAlign = 'right';
  const dateStr = new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  ctx.fillText(`WCA 5 轉比賽結算 · ${dateStr}`, W - 92, 122);
  ctx.textAlign = 'left';

  // Hero Ao5 & SB cards
  const boxY = 180;
  const boxH = 210;
  const boxW = (W - 96 - 88 - 24) / 2;

  // Ao5 card
  roundRect(ctx, 92, boxY, boxW, boxH, 24);
  ctx.fillStyle = '#F5F4F0';
  ctx.fill();
  ctx.fillStyle = '#6B7280';
  ctx.font = '600 24px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  ctx.fillText('本輪 Ao5', 124, boxY + 54);
  ctx.fillStyle = '#141518';
  ctx.font = '700 84px "JetBrains Mono", monospace';
  ctx.fillText(formatTime(params.ao5), 124, boxY + 158);

  // SB card
  const sbX = 92 + boxW + 24;
  roundRect(ctx, sbX, boxY, boxW, boxH, 24);
  ctx.fillStyle = 'rgba(21, 128, 61, 0.08)';
  ctx.fill();
  ctx.fillStyle = '#15803D';
  ctx.font = '600 24px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  ctx.fillText('本輪 SB（單次最佳）', sbX + 32, boxY + 54);
  ctx.font = '700 84px "JetBrains Mono", monospace';
  ctx.fillText(params.sb !== null ? formatTime(params.sb) : '—', sbX + 32, boxY + 158);

  // 5 Solves strip
  const stripY = 430;
  ctx.fillStyle = '#6B7280';
  ctx.font = '600 22px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  ctx.fillText('5 轉成績明細（括號為去頭去尾剔除成績）', 92, stripY);

  const slotW = (W - 184 - 4 * 16) / 5;
  params.solves.slice(0, 5).forEach((sv, idx) => {
    const sx = 92 + idx * (slotW + 16);
    const sy = stripY + 24;
    const isTrim = idx === params.bestIdx || idx === params.worstIdx;
    roundRect(ctx, sx, sy, slotW, 118, 18);
    ctx.fillStyle = isTrim ? '#F5F4F0' : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = isTrim ? 'rgba(20,21,24,0.08)' : 'rgba(20,21,24,0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#6B7280';
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`#${idx + 1}`, sx + slotW / 2, sy + 38);

    const tStr = formatSolveDisplay(sv);
    ctx.fillStyle = isTrim ? '#6B7280' : '#141518';
    ctx.font = '700 32px "JetBrains Mono", monospace';
    ctx.fillText(isTrim ? `(${tStr})` : tStr, sx + slotW / 2, sy + 88);
  });
  ctx.textAlign = 'left';

  // Footer CFOP progress & URL
  const footY = 640;
  roundRect(ctx, 92, footY, W - 184, 110, 20);
  ctx.fillStyle = '#F5F4F0';
  ctx.fill();

  const cfopPct = Math.round((params.cfopLearned / CFOP_COUNTS.ALL) * 100);
  ctx.fillStyle = '#141518';
  ctx.font = '700 26px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  ctx.fillText(`CFOP 公式進度：${params.cfopLearned} / ${CFOP_COUNTS.ALL} (${cfopPct}%)`, 124, footY + 48);

  // Progress bar
  roundRect(ctx, 124, footY + 66, W - 248, 14, 7);
  ctx.fillStyle = '#E5E3DC';
  ctx.fill();
  if (cfopPct > 0) {
    roundRect(ctx, 124, footY + 66, Math.max(14, ((W - 248) * cfopPct) / 100), 14, 7);
    ctx.fillStyle = '#15803D';
    ctx.fill();
  }

  return exportCanvasAsPng(canvas, `cubeflow-ao5-${new Date().toISOString().slice(0, 10)}.png`);
}

export async function generateOverviewShareCard(params: {
  solves: SolveRecord[];
  progress: ProgressMap;
}): Promise<'shared' | 'downloaded'> {
  const stats = computeSessionStats(params.solves);
  const learnedAll = Object.values(params.progress).filter((p) => p?.status === 'learned').length;
  const f2lLearned = Object.entries(params.progress).filter(
    ([id, p]) => id.startsWith('F2L-') && p?.status === 'learned'
  ).length;
  const ollLearned = Object.entries(params.progress).filter(
    ([id, p]) => id.startsWith('OLL-') && p?.status === 'learned'
  ).length;
  const pllLearned = Object.entries(params.progress).filter(
    ([id, p]) => id.startsWith('PLL-') && p?.status === 'learned'
  ).length;

  const W = 1080;
  const H = 820;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#F5F4F0';
  ctx.fillRect(0, 0, W, H);

  roundRect(ctx, 48, 48, W - 96, H - 96, 32);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20, 21, 24, 0.1)';
  ctx.lineWidth = 2;
  ctx.stroke();

  drawMiniSolvedCube(ctx, 92, 88, 52);
  ctx.fillStyle = '#141518';
  ctx.font = '700 34px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  ctx.fillText('CubeFlow 魔術方塊戰績卡', 158, 126);

  ctx.fillStyle = '#6B7280';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(new Date().toISOString().slice(0, 10), W - 92, 122);
  ctx.textAlign = 'left';

  // 4 KPI boxes
  const kpis = [
    { label: '單次最佳 PB', val: stats.bestSingle !== null ? formatTime(stats.bestSingle) : '—', green: true },
    { label: '最佳 Ao5', val: stats.bestAo5 === undefined ? '—' : formatTime(stats.bestAo5), green: false },
    { label: '最佳 Ao12', val: stats.bestAo12 === undefined ? '—' : formatTime(stats.bestAo12), green: false },
    { label: '累積復原次數', val: String(stats.count), green: false },
  ];

  const kW = (W - 184 - 3 * 18) / 4;
  kpis.forEach((k, i) => {
    const kx = 92 + i * (kW + 18);
    const ky = 186;
    roundRect(ctx, kx, ky, kW, 152, 20);
    ctx.fillStyle = k.green ? 'rgba(21, 128, 61, 0.08)' : '#F5F4F0';
    ctx.fill();

    ctx.fillStyle = k.green ? '#15803D' : '#6B7280';
    ctx.font = '600 20px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
    ctx.fillText(k.label, kx + 22, ky + 44);

    ctx.fillStyle = k.green ? '#15803D' : '#141518';
    ctx.font = '700 44px "JetBrains Mono", monospace';
    ctx.fillText(k.val, kx + 22, ky + 114);
  });

  // CFOP Progress Card
  const cfopY = 382;
  roundRect(ctx, 92, cfopY, W - 184, 326, 24);
  ctx.fillStyle = '#F5F4F0';
  ctx.fill();

  const overallPct = Math.round((learnedAll / CFOP_COUNTS.ALL) * 100);
  ctx.fillStyle = '#141518';
  ctx.font = '700 30px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
  ctx.fillText(`CFOP 學習總進度：${learnedAll} / ${CFOP_COUNTS.ALL} (${overallPct}%)`, 128, cfopY + 58);

  const rows = [
    { name: 'F2L 前兩層', cur: f2lLearned, total: CFOP_COUNTS.F2L, color: '#1D4ED8' },
    { name: 'OLL 頂層翻色', cur: ollLearned, total: CFOP_COUNTS.OLL, color: '#B45309' },
    { name: 'PLL 頂層換位', cur: pllLearned, total: CFOP_COUNTS.PLL, color: '#15803D' },
  ];

  rows.forEach((r, idx) => {
    const ry = cfopY + 112 + idx * 68;
    ctx.fillStyle = '#141518';
    ctx.font = '600 22px "Plus Jakarta Sans", "Noto Sans TC", sans-serif';
    ctx.fillText(r.name, 128, ry);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#47505E';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText(`${r.cur} / ${r.total}`, W - 128, ry);
    ctx.textAlign = 'left';

    roundRect(ctx, 128, ry + 14, W - 256, 16, 8);
    ctx.fillStyle = '#E2E0D8';
    ctx.fill();
    if (r.cur > 0) {
      roundRect(ctx, 128, ry + 14, Math.max(16, ((W - 256) * r.cur) / r.total), 16, 8);
      ctx.fillStyle = r.color;
      ctx.fill();
    }
  });

  return exportCanvasAsPng(canvas, `cubeflow-stats-${new Date().toISOString().slice(0, 10)}.png`);
}
