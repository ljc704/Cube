export type CfopCategory = 'F2L' | 'OLL' | 'PLL';

export type MasteryStatus = 'unlearned' | 'learning' | 'learned';

export interface CfopAlgorithm {
  id: string;
  code: string;
  name: string;
  category: CfopCategory;
  group: string;
  isTwoLook: boolean;
  algorithm: string;
  altAlgorithm?: string;
}

export interface AlgorithmProgress {
  status: MasteryStatus;
  customAlgorithm?: string;
  notes?: string;
  updatedAt: number;
}

export type ProgressMap = Record<string, AlgorithmProgress>;

export type Penalty = 'none' | '+2' | 'DNF';

export type SolveMode = 'competition';

export type PuzzleEvent = '3x3' | '2x2';

export interface SolveRecord {
  id: string;
  timeMs: number;
  penalty: Penalty;
  scramble: string;
  createdAt: number;
  mode?: SolveMode;
  event?: PuzzleEvent;
  note?: string;
  reconstruction?: string;
  inspectionMs?: number;
}

export interface CompRound {
  id: string;
  solves: SolveRecord[];
  ao5: number | null;
  sb: number | null;
  completedAt: number;
  event?: PuzzleEvent;
}

export type ActiveTab = 'cfop' | 'timer' | 'stats';

export type ThemeName = 'light' | 'dark' | 'oled' | 'slate' | 'forest';

export type TimerStripMetricKey =
  | 'pb'
  | 'ao5'
  | 'ao12'
  | 'ao25'
  | 'ao50'
  | 'ao100'
  | 'bestAo5'
  | 'mean'
  | 'todayMean'
  | 'todayCount'
  | 'stdDev'
  | 'count';

export interface AppSettings {
  inspectionEnabled: boolean;
  inspectionVoice: boolean;
  judgeVoice?: boolean;
  soundEffects?: boolean;
  hideTimeWhileRunning: boolean;
  theme: ThemeName;
  showScramblePreview: boolean;
  activeEvent?: PuzzleEvent;
  timerStripMetrics?: TimerStripMetricKey[];
  holdDelayMs?: 0 | 300 | 550;
  timePrecision?: 2 | 3;
  dimThirdDecimal?: boolean;
}
