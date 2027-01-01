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

export type SolveMode = 'practice' | 'competition';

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

export type GhostMode = 'off' | 'pb' | 'custom';

export interface AppSettings {
  inspectionEnabled: boolean;
  inspectionVoice: boolean;
  hideTimeWhileRunning: boolean;
  theme: 'light' | 'dark';
  showScramblePreview: boolean;
  activeEvent?: PuzzleEvent;
  ghostMode?: GhostMode;
  ghostTargetMs?: number;
  ghostTargetMs2x2?: number;
}
