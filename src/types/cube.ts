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
  practiceTimes?: number[]; // recent execution times in ms (newest first, max 20)
  updatedAt: number;
}

export type ProgressMap = Record<string, AlgorithmProgress>;

export type Penalty = 'none' | '+2' | 'DNF';

export interface SolveRecord {
  id: string;
  timeMs: number;
  penalty: Penalty;
  scramble: string;
  createdAt: number;
  note?: string;
}

export interface CompRound {
  id: string;
  solves: SolveRecord[];
  ao5: number | null;
  sb: number | null;
  completedAt: number;
}

export type ActiveTab = 'cfop' | 'timer' | 'stats';

export interface AppSettings {
  inspectionEnabled: boolean;
  inspectionVoice: boolean;
  tabletStackmatMode: boolean;
  hideTimeWhileRunning: boolean;
  targetSubSeconds: number;
  theme: 'light' | 'dark';
  showScramblePreview: boolean;
}
