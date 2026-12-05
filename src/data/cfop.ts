import type { CfopAlgorithm, CfopCategory } from '../types/cube';
import { F2L_ALGORITHMS } from './f2l';
import { OLL_ALGORITHMS } from './oll';
import { PLL_ALGORITHMS } from './pll';

export const ALL_CFOP_ALGORITHMS: CfopAlgorithm[] = [
  ...F2L_ALGORITHMS,
  ...OLL_ALGORITHMS,
  ...PLL_ALGORITHMS,
];

export const CFOP_COUNTS: Record<CfopCategory | 'ALL' | 'TWO_LOOK', number> = {
  ALL: ALL_CFOP_ALGORITHMS.length,
  F2L: F2L_ALGORITHMS.length,
  OLL: OLL_ALGORITHMS.length,
  PLL: PLL_ALGORITHMS.length,
  TWO_LOOK: ALL_CFOP_ALGORITHMS.filter((a) => a.isTwoLook).length,
};

export { F2L_ALGORITHMS, OLL_ALGORITHMS, PLL_ALGORITHMS };
