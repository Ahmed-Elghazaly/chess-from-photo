import { describe, expect, it } from 'vitest';
import { PIECES } from '../src/chess/position';
import { pieceName, pieceSvg } from '../src/render/pieces';

describe('piece set', () => {
  it('draws all twelve pieces as labelled SVG', () => {
    for (const p of PIECES) {
      const svg = pieceSvg(p);
      expect(svg).toMatch(/^<svg class="piece piece-[wb]" viewBox="0 0 100 100" role="img"/);
      expect(svg).toContain(`aria-label="${pieceName(p)}"`);
      expect(svg.match(/<path|<circle/g)!.length).toBeGreaterThanOrEqual(3);
    }
    expect(pieceName('N')).toBe('white knight');
    expect(pieceName('q')).toBe('black queen');
    expect(pieceSvg('k', 'custom')).toContain('aria-label="custom"');
    // Black and white share shapes and differ only in class.
    expect(pieceSvg('R').replace('piece-w', 'x').replace('white rook', 'y')).toBe(
      pieceSvg('r').replace('piece-b', 'x').replace('black rook', 'y'),
    );
  });
});
