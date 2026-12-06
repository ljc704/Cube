// Move counter & TPS calculator for Solve Reconstruction notes

// Matches standard 3x3 face, wide, and slice moves (STM), excluding cube rotations x/y/z
const STM_MOVE_RE = /^([UDLRFB]w|[UDLRFBudlrfbMES])(2'?|'2|'|2)?$/;

/**
 * Counts effective STM (Slice Turn Metric) moves in a solve reconstruction text.
 * Ignores // line comments, /* block comments *\/, parentheses/brackets, and x/y/z rotations.
 */
export function countReconstructionMoves(text: string): number {
  if (!text.trim()) return 0;
  const withoutBlock = text.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const lines = withoutBlock.split(/\r?\n/);
  let count = 0;

  for (const rawLine of lines) {
    const codePart = rawLine.split('//')[0];
    if (!codePart.trim()) continue;
    const cleaned = codePart.replace(/[()[\],;]/g, ' ');
    const tokens = cleaned.trim().split(/\s+/);
    for (const tok of tokens) {
      if (STM_MOVE_RE.test(tok)) {
        count += 1;
      }
    }
  }
  return count;
}

export function computeTps(moveCount: number, effectiveTimeMs: number | null): number | null {
  if (moveCount <= 0 || effectiveTimeMs === null || effectiveTimeMs <= 0) return null;
  return moveCount / (effectiveTimeMs / 1000);
}

export const CFOP_RECON_TEMPLATE = `// Cross


// F2L 1


// F2L 2


// F2L 3


// F2L 4


// OLL


// PLL
`;
