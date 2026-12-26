"""Fills README.md, docs/ACCURACY.md and src/app/accuracy.json from docs/accuracy.json
(the output of `npm run evaluate`), so every number in the docs comes from one measurement.
Usage: python3 scripts/fill-docs.py <artifact url> <unit tests> <e2e tests> <line coverage %>"""
import json, math, sys, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = json.load(open(os.path.join(root, 'docs/accuracy.json')))
url, unit, e2e, cov = sys.argv[1:5]
R = A['reading']; n = A['photos']; sq = R['autoLegal']['boards'] * 64
p = R['autoLegal']['wrongSquares'] / sq
# Wilson 95% interval for the error rate
z = 1.96; mid = (p + z * z / (2 * sq)) / (1 + z * z / sq); h = z * math.sqrt(p * (1 - p) / sq + z * z / (4 * sq * sq)) / (1 + z * z / sq)
f2 = lambda v: f'{v:.2f}'
cls = A['classes']; cm = A['confusion']
rows = ['| | ' + ' | '.join('empty' if c == '.' else c for c in cls) + ' |', '|' + ' --- |' * (len(cls) + 1)]
for i, c in enumerate(cls):
    rows.append(f"| **{'empty' if c == '.' else c}** | " + ' | '.join((f'**{v}**' if i == j else (str(v) if v else '·')) for j, v in enumerate(cm[i])) + ' |')
V = {
    'PHOTOS': n, 'FOUND': A['boardFinding']['found'], 'W01': A['boardFinding']['within01'], 'W02': A['boardFinding']['within02'],
    'CE_MED': f"{A['boardFinding']['medianSquares']:.3f}", 'CE_P90': f"{A['boardFinding']['p90Squares']:.3f}", 'CE_MAX': f"{A['boardFinding']['maxSquares']:.3f}",
    'SQ_ACC': f"{R['autoLegal']['squareAccuracy']:.3f}", 'WRONG': R['autoLegal']['wrongSquares'], 'EXACT': R['autoLegal']['boardsExact'], 'ONEOFF': R['autoLegal']['boardsAtMostOneWrong'],
    'SQ_RAW': f2(R['auto']['squareAccuracy']), 'WRONG_RAW': R['auto']['wrongSquares'], 'EXACT_RAW': R['auto']['boardsExact'], 'ONEOFF_RAW': R['auto']['boardsAtMostOneWrong'],
    'SQ_REFL': f"{R['refLegal']['squareAccuracy']:.3f}", 'WRONG_REFL': R['refLegal']['wrongSquares'], 'EXACT_REFL': R['refLegal']['boardsExact'], 'ONEOFF_REFL': R['refLegal']['boardsAtMostOneWrong'],
    'SQ_REF': f2(R['ref']['squareAccuracy']), 'WRONG_REF': R['ref']['wrongSquares'], 'EXACT_REF': R['ref']['boardsExact'], 'ONEOFF_REF': R['ref']['boardsAtMostOneWrong'],
    'SQUARES': f'{sq:,}', 'FIXED': A['decoder']['fixed'], 'BROKE': A['decoder']['broke'],
    'ORIENT': A['orientation']['right'], 'GUESSED': A['orientation']['flaggedAsGuess'],
    'TIME': f"{A['msPerPhotoMedian'] / 1000:.1f}", 'DATE': '20 December 2026',
    'CI': f'{100 * max(0, mid - h):.3f} % to {100 * (mid + h):.3f} %', 'CONFUSION': '\n'.join(rows),
    'RIGHT': f"{sq - R['autoLegal']['wrongSquares']:,}",
    'ORIENT_MISS': A['orientation']['of'] - A['orientation']['right'],
    'SQ_GUESS': f2(R['autoGuess']['squareAccuracy']), 'WRONG_GUESS': R['autoGuess']['wrongSquares'], 'EXACT_GUESS': R['autoGuess']['boardsExact'], 'ONEOFF_GUESS': R['autoGuess']['boardsAtMostOneWrong'],
    'ARTIFACT_URL': url, 'UNIT': unit, 'E2E': e2e, 'COVERAGE': cov,
}
for src, dst in (('docs/templates/README.md', 'README.md'), ('docs/templates/ACCURACY.md', 'docs/ACCURACY.md')):
    s = open(os.path.join(root, src)).read()
    for k, v in V.items(): s = s.replace('{{' + k + '}}', str(v))
    assert '{{' not in s, (dst, s[s.index('{{'):s.index('{{') + 30])
    open(os.path.join(root, dst), 'w').write(s)
json.dump({'photos': n, 'squareAccuracy': R['autoLegal']['squareAccuracy'], 'boardsExact': R['autoLegal']['boardsExact'],
           'boardsAtMostOneWrong': R['autoLegal']['boardsAtMostOneWrong'], 'orientationRight': A['orientation']['right']}, open(os.path.join(root, 'src/app/accuracy.json'), 'w'), indent=2)
open(os.path.join(root, 'src/app/accuracy.json'), 'a').write('\n')
print('filled', {k: V[k] for k in ('SQ_ACC', 'EXACT', 'ONEOFF', 'CE_MED', 'TIME', 'CI')})
