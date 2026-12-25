// ─────────────────────────────────────────────────────────────────────────────
// The band-path conventions written out for people (documentation page) and as numbers
// (so a test can check, for every variant, that the page says exactly what bandPath.js does).
//
// Source: W. Setyawan and S. Curtarolo, Comput. Mater. Sci. 49, 299–312 (2010),
// doi:10.1016/j.commatsci.2010.05.010 — Tables 2–24 and the definitions in its appendix.
// Coordinates are fractions of the reciprocal vectors of the paper's standard primitive cell.
// ─────────────────────────────────────────────────────────────────────────────

const R = Math.PI / 180;
const h = 1 / 2, q = 1 / 4;

/**
 * Each entry: { lattice, variant, name, condition, conventional, primitive (html rows), params: [{ sym, html, fn }],
 *               points: [{ label, html: [x, y, z], fn(p, v) → [x, y, z] }], path, sample (parameters for the check) }.
 */
export const BAND_PATH_DOCS = [
  { lattice: 'CUB', variant: 'CUB', name: 'Simple cubic', conventional: 'a = b = c, α = β = γ = 90°', primitive: ['(a, 0, 0)', '(0, a, 0)', '(0, 0, a)'],
    params: [], sample: { a: 4 },
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('M', 'M', '½ ½ 0', () => [h, h, 0]), P('R', 'R', '½ ½ ½', () => [h, h, h]), P('X', 'X', '0 ½ 0', () => [0, h, 0])],
    path: 'Γ–X–M–Γ–R–X | M–R' },
  { lattice: 'FCC', variant: 'FCC', name: 'Face-centred cubic', conventional: 'a = b = c, α = β = γ = 90°', primitive: ['(0, a/2, a/2)', '(a/2, 0, a/2)', '(a/2, a/2, 0)'],
    params: [], sample: { a: 4 },
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('K', 'K', '⅜ ⅜ ¾', () => [3 / 8, 3 / 8, 3 / 4]), P('L', 'L', '½ ½ ½', () => [h, h, h]), P('U', 'U', '⅝ ¼ ⅝', () => [5 / 8, q, 5 / 8]),
      P('W', 'W', '½ ¼ ¾', () => [h, q, 3 / 4]), P('X', 'X', '½ 0 ½', () => [h, 0, h])],
    path: 'Γ–X–W–K–Γ–L–U–W–L–K | U–X' },
  { lattice: 'BCC', variant: 'BCC', name: 'Body-centred cubic', conventional: 'a = b = c, α = β = γ = 90°', primitive: ['(−a/2, a/2, a/2)', '(a/2, −a/2, a/2)', '(a/2, a/2, −a/2)'],
    params: [], sample: { a: 4 },
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('H', 'H', '½ −½ ½', () => [h, -h, h]), P('P', 'P', '¼ ¼ ¼', () => [q, q, q]), P('N', 'N', '0 0 ½', () => [0, 0, h])],
    path: 'Γ–H–N–Γ–P–H | P–N' },
  { lattice: 'TET', variant: 'TET', name: 'Tetragonal', conventional: 'a = b ≠ c, α = β = γ = 90°', primitive: ['(a, 0, 0)', '(0, a, 0)', '(0, 0, c)'],
    params: [], sample: { a: 4, c: 6 },
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('A', 'A', '½ ½ ½', () => [h, h, h]), P('M', 'M', '½ ½ 0', () => [h, h, 0]), P('R', 'R', '0 ½ ½', () => [0, h, h]),
      P('X', 'X', '0 ½ 0', () => [0, h, 0]), P('Z', 'Z', '0 0 ½', () => [0, 0, h])],
    path: 'Γ–X–M–Γ–Z–R–A–Z | X–R | M–A' },
  { lattice: 'BCT', variant: 'BCT1', name: 'Body-centred tetragonal, c < a', conventional: 'a = b ≠ c, α = β = γ = 90°', primitive: ['(−a/2, a/2, c/2)', '(a/2, −a/2, c/2)', '(a/2, a/2, −c/2)'],
    condition: 'c < a', sample: { a: 5, c: 4 },
    params: [V('η', 'η = (1 + c²/a²) / 4', p => (1 + p.c ** 2 / p.a ** 2) / 4)],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('M', 'M', '−½ ½ ½', () => [-h, h, h]), P('N', 'N', '0 ½ 0', () => [0, h, 0]), P('P', 'P', '¼ ¼ ¼', () => [q, q, q]),
      P('X', 'X', '0 0 ½', () => [0, 0, h]), P('Z', 'Z', 'η η −η', (p, v) => [v.η, v.η, -v.η]), P('Z₁', 'Z1', '−η 1−η η', (p, v) => [-v.η, 1 - v.η, v.η])],
    path: 'Γ–X–M–Γ–Z–P–N–Z₁–M | X–P' },
  { lattice: 'BCT', variant: 'BCT2', name: 'Body-centred tetragonal, c > a', conventional: 'a = b ≠ c, α = β = γ = 90°', primitive: ['(−a/2, a/2, c/2)', '(a/2, −a/2, c/2)', '(a/2, a/2, −c/2)'],
    condition: 'c > a', sample: { a: 4, c: 6 },
    params: [V('η', 'η = (1 + a²/c²) / 4', p => (1 + p.a ** 2 / p.c ** 2) / 4), V('ζ', 'ζ = a² / (2c²)', p => p.a ** 2 / (2 * p.c ** 2))],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('N', 'N', '0 ½ 0', () => [0, h, 0]), P('P', 'P', '¼ ¼ ¼', () => [q, q, q]), P('Σ', 'S', '−η η η', (p, v) => [-v.η, v.η, v.η]),
      P('Σ₁', 'S1', 'η 1−η −η', (p, v) => [v.η, 1 - v.η, -v.η]), P('X', 'X', '0 0 ½', () => [0, 0, h]), P('Y', 'Y', '−ζ ζ ½', (p, v) => [-v.ζ, v.ζ, h]),
      P('Y₁', 'Y1', '½ ½ −ζ', (p, v) => [h, h, -v.ζ]), P('Z', 'Z', '½ ½ −½', () => [h, h, -h])],
    path: 'Γ–X–Y–Σ–Γ–Z–Σ₁–N–P–Y₁–Z | X–P' },
  { lattice: 'ORC', variant: 'ORC', name: 'Orthorhombic', conventional: 'a < b < c, α = β = γ = 90°', primitive: ['(a, 0, 0)', '(0, b, 0)', '(0, 0, c)'],
    params: [], sample: { a: 3, b: 4, c: 5 },
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('R', 'R', '½ ½ ½', () => [h, h, h]), P('S', 'S', '½ ½ 0', () => [h, h, 0]), P('T', 'T', '0 ½ ½', () => [0, h, h]),
      P('U', 'U', '½ 0 ½', () => [h, 0, h]), P('X', 'X', '½ 0 0', () => [h, 0, 0]), P('Y', 'Y', '0 ½ 0', () => [0, h, 0]), P('Z', 'Z', '0 0 ½', () => [0, 0, h])],
    path: 'Γ–X–S–Y–Γ–Z–U–R–T–Z | Y–T | U–X | S–R' },
  ...['ORCF1', 'ORCF3'].map(variant => ({
    lattice: 'ORCF', variant, name: `Face-centred orthorhombic, ${variant === 'ORCF1' ? '1/a² > 1/b² + 1/c²' : '1/a² = 1/b² + 1/c²'}`, conventional: 'a < b < c, α = β = γ = 90°',
    primitive: ['(0, b/2, c/2)', '(a/2, 0, c/2)', '(a/2, b/2, 0)'], condition: variant === 'ORCF1' ? '1/a² > 1/b² + 1/c²' : '1/a² = 1/b² + 1/c²',
    sample: variant === 'ORCF1' ? { a: 3, b: 5, c: 6 } : { a: 1 / Math.sqrt(1 / 25 + 1 / 49), b: 5, c: 7 },
    params: [V('ζ', 'ζ = (1 + a²/b² − a²/c²) / 4', p => (1 + p.a ** 2 / p.b ** 2 - p.a ** 2 / p.c ** 2) / 4), V('η', 'η = (1 + a²/b² + a²/c²) / 4', p => (1 + p.a ** 2 / p.b ** 2 + p.a ** 2 / p.c ** 2) / 4)],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('A', 'A', '½ ½+ζ ζ', (p, v) => [h, h + v.ζ, v.ζ]), P('A₁', 'A1', '½ ½−ζ 1−ζ', (p, v) => [h, h - v.ζ, 1 - v.ζ]), P('L', 'L', '½ ½ ½', () => [h, h, h]),
      P('T', 'T', '1 ½ ½', () => [1, h, h]), P('X', 'X', '0 η η', (p, v) => [0, v.η, v.η]), P('X₁', 'X1', '1 1−η 1−η', (p, v) => [1, 1 - v.η, 1 - v.η]), P('Y', 'Y', '½ 0 ½', () => [h, 0, h]), P('Z', 'Z', '½ ½ 0', () => [h, h, 0])],
    path: variant === 'ORCF1' ? 'Γ–Y–T–Z–Γ–X–A₁–Y | T–X₁ | X–A–Z | L–Γ' : 'Γ–Y–T–Z–Γ–X–A₁–Y | X–A–Z | L–Γ' })),
  { lattice: 'ORCF', variant: 'ORCF2', name: 'Face-centred orthorhombic, 1/a² < 1/b² + 1/c²', conventional: 'a < b < c, α = β = γ = 90°', primitive: ['(0, b/2, c/2)', '(a/2, 0, c/2)', '(a/2, b/2, 0)'],
    condition: '1/a² < 1/b² + 1/c²', sample: { a: 4, b: 5, c: 6 },
    params: [V('η', 'η = (1 + a²/b² − a²/c²) / 4', p => (1 + p.a ** 2 / p.b ** 2 - p.a ** 2 / p.c ** 2) / 4), V('φ', 'φ = (1 + c²/b² − c²/a²) / 4', p => (1 + p.c ** 2 / p.b ** 2 - p.c ** 2 / p.a ** 2) / 4),
      V('δ', 'δ = (1 + b²/a² − b²/c²) / 4', p => (1 + p.b ** 2 / p.a ** 2 - p.b ** 2 / p.c ** 2) / 4)],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('C', 'C', '½ ½−η 1−η', (p, v) => [h, h - v.η, 1 - v.η]), P('C₁', 'C1', '½ ½+η η', (p, v) => [h, h + v.η, v.η]),
      P('D', 'D', '½−δ ½ 1−δ', (p, v) => [h - v.δ, h, 1 - v.δ]), P('D₁', 'D1', '½+δ ½ δ', (p, v) => [h + v.δ, h, v.δ]), P('L', 'L', '½ ½ ½', () => [h, h, h]),
      P('H', 'H', '1−φ ½−φ ½', (p, v) => [1 - v.φ, h - v.φ, h]), P('H₁', 'H1', 'φ ½+φ ½', (p, v) => [v.φ, h + v.φ, h]), P('X', 'X', '0 ½ ½', () => [0, h, h]), P('Y', 'Y', '½ 0 ½', () => [h, 0, h]), P('Z', 'Z', '½ ½ 0', () => [h, h, 0])],
    path: 'Γ–Y–C–D–X–Γ–Z–D₁–H–C | C₁–Z | X–H₁ | H–Y | L–Γ' },
  { lattice: 'ORCI', variant: 'ORCI', name: 'Body-centred orthorhombic', conventional: 'a < b < c, α = β = γ = 90°', primitive: ['(−a/2, b/2, c/2)', '(a/2, −b/2, c/2)', '(a/2, b/2, −c/2)'],
    sample: { a: 3, b: 4, c: 5 },
    params: [V('ζ', 'ζ = (1 + a²/c²) / 4', p => (1 + p.a ** 2 / p.c ** 2) / 4), V('η', 'η = (1 + b²/c²) / 4', p => (1 + p.b ** 2 / p.c ** 2) / 4),
      V('δ', 'δ = (b² − a²) / (4c²)', p => (p.b ** 2 - p.a ** 2) / (4 * p.c ** 2)), V('μ', 'μ = (a² + b²) / (4c²)', p => (p.a ** 2 + p.b ** 2) / (4 * p.c ** 2))],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('L', 'L', '−μ μ ½−δ', (p, v) => [-v.μ, v.μ, h - v.δ]), P('L₁', 'L1', 'μ −μ ½+δ', (p, v) => [v.μ, -v.μ, h + v.δ]),
      P('L₂', 'L2', '½−δ ½+δ −μ', (p, v) => [h - v.δ, h + v.δ, -v.μ]), P('R', 'R', '0 ½ 0', () => [0, h, 0]), P('S', 'S', '½ 0 0', () => [h, 0, 0]), P('T', 'T', '0 0 ½', () => [0, 0, h]),
      P('W', 'W', '¼ ¼ ¼', () => [q, q, q]), P('X', 'X', '−ζ ζ ζ', (p, v) => [-v.ζ, v.ζ, v.ζ]), P('X₁', 'X1', 'ζ 1−ζ −ζ', (p, v) => [v.ζ, 1 - v.ζ, -v.ζ]),
      P('Y', 'Y', 'η −η η', (p, v) => [v.η, -v.η, v.η]), P('Y₁', 'Y1', '1−η η −η', (p, v) => [1 - v.η, v.η, -v.η]), P('Z', 'Z', '½ ½ −½', () => [h, h, -h])],
    path: 'Γ–X–L–T–W–R–X₁–Z–Γ–Y–S–W | L₁–Y | Y₁–Z' },
  { lattice: 'ORCC', variant: 'ORCC', name: 'C-centred orthorhombic', conventional: 'a < b, α = β = γ = 90°', primitive: ['(a/2, −b/2, 0)', '(a/2, b/2, 0)', '(0, 0, c)'],
    sample: { a: 3, b: 5, c: 4 },
    params: [V('ζ', 'ζ = (1 + a²/b²) / 4', p => (1 + p.a ** 2 / p.b ** 2) / 4)],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('A', 'A', 'ζ ζ ½', (p, v) => [v.ζ, v.ζ, h]), P('A₁', 'A1', '−ζ 1−ζ ½', (p, v) => [-v.ζ, 1 - v.ζ, h]), P('R', 'R', '0 ½ ½', () => [0, h, h]),
      P('S', 'S', '0 ½ 0', () => [0, h, 0]), P('T', 'T', '−½ ½ ½', () => [-h, h, h]), P('X', 'X', 'ζ ζ 0', (p, v) => [v.ζ, v.ζ, 0]), P('X₁', 'X1', '−ζ 1−ζ 0', (p, v) => [-v.ζ, 1 - v.ζ, 0]),
      P('Y', 'Y', '−½ ½ 0', () => [-h, h, 0]), P('Z', 'Z', '0 0 ½', () => [0, 0, h])],
    path: 'Γ–X–S–R–A–Z–Γ–Y–X₁–A₁–T–Y | Z–T' },
  { lattice: 'HEX', variant: 'HEX', name: 'Hexagonal', conventional: 'a = b ≠ c, α = β = 90°, γ = 120°', primitive: ['(a/2, −a√3/2, 0)', '(a/2, a√3/2, 0)', '(0, 0, c)'],
    params: [], sample: { a: 3, c: 5 },
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('A', 'A', '0 0 ½', () => [0, 0, h]), P('H', 'H', '⅓ ⅓ ½', () => [1 / 3, 1 / 3, h]), P('K', 'K', '⅓ ⅓ 0', () => [1 / 3, 1 / 3, 0]),
      P('L', 'L', '½ 0 ½', () => [h, 0, h]), P('M', 'M', '½ 0 0', () => [h, 0, 0])],
    path: 'Γ–M–K–Γ–A–L–H–A | L–M | K–H' },
  { lattice: 'RHL', variant: 'RHL1', name: 'Rhombohedral, α < 90°', conventional: 'a = b = c, α = β = γ ≠ 90°', condition: 'α < 90°',
    primitive: ['(a cos(α/2), −a sin(α/2), 0)', '(a cos(α/2), a sin(α/2), 0)', '(a cos α / cos(α/2), 0, a √(1 − cos²α / cos²(α/2)))'], sample: { a: 4, alpha: 70 },
    params: [V('η', 'η = (1 + 4 cos α) / (2 + 4 cos α)', p => (1 + 4 * Math.cos(p.alpha * R)) / (2 + 4 * Math.cos(p.alpha * R))), V('ν', 'ν = ¾ − η/2', (p, v) => 3 / 4 - v.η / 2)],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('B', 'B', 'η ½ 1−η', (p, v) => [v.η, h, 1 - v.η]), P('B₁', 'B1', '½ 1−η η−1', (p, v) => [h, 1 - v.η, v.η - 1]), P('F', 'F', '½ ½ 0', () => [h, h, 0]),
      P('L', 'L', '½ 0 0', () => [h, 0, 0]), P('L₁', 'L1', '0 0 −½', () => [0, 0, -h]), P('P', 'P', 'η ν ν', (p, v) => [v.η, v.ν, v.ν]), P('P₁', 'P1', '1−ν 1−ν 1−η', (p, v) => [1 - v.ν, 1 - v.ν, 1 - v.η]),
      P('P₂', 'P2', 'ν ν η−1', (p, v) => [v.ν, v.ν, v.η - 1]), P('Q', 'Q', '1−ν ν 0', (p, v) => [1 - v.ν, v.ν, 0]), P('X', 'X', 'ν 0 −ν', (p, v) => [v.ν, 0, -v.ν]), P('Z', 'Z', '½ ½ ½', () => [h, h, h])],
    path: 'Γ–L–B₁ | B–Z–Γ–X | Q–F–P₁–Z | L–P' },
  { lattice: 'RHL', variant: 'RHL2', name: 'Rhombohedral, α > 90°', conventional: 'a = b = c, α = β = γ ≠ 90°', condition: 'α > 90°',
    primitive: ['(a cos(α/2), −a sin(α/2), 0)', '(a cos(α/2), a sin(α/2), 0)', '(a cos α / cos(α/2), 0, a √(1 − cos²α / cos²(α/2)))'], sample: { a: 4, alpha: 105 },
    params: [V('η', 'η = 1 / (2 tan²(α/2))', p => 1 / (2 * Math.tan(p.alpha * R / 2) ** 2)), V('ν', 'ν = ¾ − η/2', (p, v) => 3 / 4 - v.η / 2)],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('F', 'F', '½ −½ 0', () => [h, -h, 0]), P('L', 'L', '½ 0 0', () => [h, 0, 0]), P('P', 'P', '1−ν −ν 1−ν', (p, v) => [1 - v.ν, -v.ν, 1 - v.ν]),
      P('P₁', 'P1', 'ν ν−1 ν−1', (p, v) => [v.ν, v.ν - 1, v.ν - 1]), P('Q', 'Q', 'η η η', (p, v) => [v.η, v.η, v.η]), P('Q₁', 'Q1', '1−η −η −η', (p, v) => [1 - v.η, -v.η, -v.η]), P('Z', 'Z', '½ −½ ½', () => [h, -h, h])],
    path: 'Γ–P–Z–Q–Γ–F–P₁–Q₁–L–Z' },
  { lattice: 'MCL', variant: 'MCL', name: 'Monoclinic', conventional: 'unique axis a; b ≤ c, α < 90°, β = γ = 90°', primitive: ['(a, 0, 0)', '(0, b, 0)', '(0, c cos α, c sin α)'],
    sample: { a: 4, b: 5, c: 6, alpha: 75 },
    params: [V('η', 'η = (1 − b cos α / c) / (2 sin²α)', p => (1 - p.b * Math.cos(p.alpha * R) / p.c) / (2 * Math.sin(p.alpha * R) ** 2)), V('ν', 'ν = ½ − η c cos α / b', (p, v) => h - v.η * p.c * Math.cos(p.alpha * R) / p.b)],
    points: [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('A', 'A', '½ ½ 0', () => [h, h, 0]), P('C', 'C', '0 ½ ½', () => [0, h, h]), P('D', 'D', '½ 0 ½', () => [h, 0, h]), P('D₁', 'D1', '½ 0 −½', () => [h, 0, -h]),
      P('E', 'E', '½ ½ ½', () => [h, h, h]), P('H', 'H', '0 η 1−ν', (p, v) => [0, v.η, 1 - v.ν]), P('H₁', 'H1', '0 1−η ν', (p, v) => [0, 1 - v.η, v.ν]), P('H₂', 'H2', '0 η −ν', (p, v) => [0, v.η, -v.ν]),
      P('M', 'M', '½ η 1−ν', (p, v) => [h, v.η, 1 - v.ν]), P('M₁', 'M1', '½ 1−η ν', (p, v) => [h, 1 - v.η, v.ν]), P('M₂', 'M2', '½ η −ν', (p, v) => [h, v.η, -v.ν]), P('X', 'X', '0 ½ 0', () => [0, h, 0]),
      P('Y', 'Y', '0 0 ½', () => [0, 0, h]), P('Y₁', 'Y1', '0 0 −½', () => [0, 0, -h]), P('Z', 'Z', '½ 0 0', () => [h, 0, 0])],
    path: 'Γ–Y–H–C–E–M₁–A–X–H₁ | M–D–Z | Y–D' },
  ...mclcDocs(),
  ...['TRI1a', 'TRI1b'].map(variant => ({
    lattice: 'TRI', variant, name: variant === 'TRI1a' ? 'Triclinic, reciprocal angles all > 90°' : 'Triclinic, reciprocal angles all < 90°',
    conventional: 'any a, b, c, α, β, γ', primitive: ['the reduced cell'],
    condition: variant === 'TRI1a' ? 'k<sub>α</sub>, k<sub>β</sub>, k<sub>γ</sub> > 90°, k<sub>γ</sub> the smallest (TRI2a: k<sub>γ</sub> = 90°, same points)' : 'k<sub>α</sub>, k<sub>β</sub>, k<sub>γ</sub> < 90°, k<sub>γ</sub> the largest (TRI2b: k<sub>γ</sub> = 90°, same points)',
    params: [], sample: null,
    points: variant === 'TRI1a'
      ? [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('L', 'L', '½ ½ 0', () => [h, h, 0]), P('M', 'M', '0 ½ ½', () => [0, h, h]), P('N', 'N', '½ 0 ½', () => [h, 0, h]), P('R', 'R', '½ ½ ½', () => [h, h, h]),
        P('X', 'X', '½ 0 0', () => [h, 0, 0]), P('Y', 'Y', '0 ½ 0', () => [0, h, 0]), P('Z', 'Z', '0 0 ½', () => [0, 0, h])]
      : [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('L', 'L', '½ −½ 0', () => [h, -h, 0]), P('M', 'M', '0 0 ½', () => [0, 0, h]), P('N', 'N', '−½ −½ ½', () => [-h, -h, h]), P('R', 'R', '0 −½ ½', () => [0, -h, h]),
        P('X', 'X', '0 −½ 0', () => [0, -h, 0]), P('Y', 'Y', '½ 0 0', () => [h, 0, 0]), P('Z', 'Z', '−½ 0 ½', () => [-h, 0, h])],
    path: 'X–Γ–Y | L–Γ–Z | N–Γ–M | R–Γ' })),
];

function P(name, label, html, fn) { return { name, label, html: html.split(' '), fn }; }
function V(sym, html, fn) { return { sym, html, fn }; }

function mclcDocs() {
  const base = { lattice: 'MCLC', conventional: 'unique axis a; b ≤ c, α < 90°, β = γ = 90°', primitive: ['(a/2, b/2, 0)', '(−a/2, b/2, 0)', '(0, c cos α, c sin α)'] };
  const cs = p => [Math.cos(p.alpha * R), Math.sin(p.alpha * R)];
  const pts12 = [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('N', 'N', '½ 0 0', () => [h, 0, 0]), P('N₁', 'N1', '0 −½ 0', () => [0, -h, 0]), P('F', 'F', '1−ζ 1−ζ 1−η', (p, v) => [1 - v.ζ, 1 - v.ζ, 1 - v.η]),
    P('F₁', 'F1', 'ζ ζ η', (p, v) => [v.ζ, v.ζ, v.η]), P('F₂', 'F2', '−ζ −ζ 1−η', (p, v) => [-v.ζ, -v.ζ, 1 - v.η]), P('F₃', 'F3', '1−ζ −ζ 1−η', (p, v) => [1 - v.ζ, -v.ζ, 1 - v.η]),
    P('I', 'I', 'φ 1−φ ½', (p, v) => [v.φ, 1 - v.φ, h]), P('I₁', 'I1', '1−φ φ−1 ½', (p, v) => [1 - v.φ, v.φ - 1, h]), P('L', 'L', '½ ½ ½', () => [h, h, h]), P('M', 'M', '½ 0 ½', () => [h, 0, h]),
    P('X', 'X', '1−ψ ψ−1 0', (p, v) => [1 - v.ψ, v.ψ - 1, 0]), P('X₁', 'X1', 'ψ 1−ψ 0', (p, v) => [v.ψ, 1 - v.ψ, 0]), P('X₂', 'X2', 'ψ−1 −ψ 0', (p, v) => [v.ψ - 1, -v.ψ, 0]),
    P('Y', 'Y', '½ ½ 0', () => [h, h, 0]), P('Y₁', 'Y1', '−½ −½ 0', () => [-h, -h, 0]), P('Z', 'Z', '0 0 ½', () => [0, 0, h])];
  const par12 = [V('ζ', 'ζ = (2 − b cos α / c) / (4 sin²α)', p => (2 - p.b * cs(p)[0] / p.c) / (4 * cs(p)[1] ** 2)), V('η', 'η = ½ + 2ζ c cos α / b', (p, v) => h + 2 * v.ζ * p.c * cs(p)[0] / p.b),
    V('ψ', 'ψ = ¾ − a² / (4 b² sin²α)', p => 3 / 4 - p.a ** 2 / (4 * p.b ** 2 * cs(p)[1] ** 2)), V('φ', 'φ = ψ + (¾ − ψ) b cos α / c', (p, v) => v.ψ + (3 / 4 - v.ψ) * p.b * cs(p)[0] / p.c)];
  const pts34 = [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('F', 'F', '1−φ 1−φ 1−ψ', (p, v) => [1 - v.φ, 1 - v.φ, 1 - v.ψ]), P('F₁', 'F1', 'φ φ−1 ψ', (p, v) => [v.φ, v.φ - 1, v.ψ]),
    P('F₂', 'F2', '1−φ −φ 1−ψ', (p, v) => [1 - v.φ, -v.φ, 1 - v.ψ]), P('H', 'H', 'ζ ζ η', (p, v) => [v.ζ, v.ζ, v.η]), P('H₁', 'H1', '1−ζ −ζ 1−η', (p, v) => [1 - v.ζ, -v.ζ, 1 - v.η]),
    P('H₂', 'H2', '−ζ −ζ 1−η', (p, v) => [-v.ζ, -v.ζ, 1 - v.η]), P('I', 'I', '½ −½ ½', () => [h, -h, h]), P('M', 'M', '½ 0 ½', () => [h, 0, h]), P('N', 'N', '½ 0 0', () => [h, 0, 0]),
    P('N₁', 'N1', '0 −½ 0', () => [0, -h, 0]), P('X', 'X', '½ −½ 0', () => [h, -h, 0]), P('Y', 'Y', 'μ μ δ', (p, v) => [v.μ, v.μ, v.δ]), P('Y₁', 'Y1', '1−μ −μ −δ', (p, v) => [1 - v.μ, -v.μ, -v.δ]),
    P('Y₂', 'Y2', '−μ −μ −δ', (p, v) => [-v.μ, -v.μ, -v.δ]), P('Y₃', 'Y3', 'μ μ−1 δ', (p, v) => [v.μ, v.μ - 1, v.δ]), P('Z', 'Z', '0 0 ½', () => [0, 0, h])];
  const par34 = [V('μ', 'μ = (1 + b²/a²) / 4', p => (1 + p.b ** 2 / p.a ** 2) / 4), V('δ', 'δ = b c cos α / (2a²)', p => p.b * p.c * cs(p)[0] / (2 * p.a ** 2)),
    V('ζ', 'ζ = μ − ¼ + (1 − b cos α / c) / (4 sin²α)', (p, v) => v.μ - q + (1 - p.b * cs(p)[0] / p.c) / (4 * cs(p)[1] ** 2)), V('η', 'η = ½ + 2ζ c cos α / b', (p, v) => h + 2 * v.ζ * p.c * cs(p)[0] / p.b),
    V('φ', 'φ = 1 + ζ − 2μ', (p, v) => 1 + v.ζ - 2 * v.μ), V('ψ', 'ψ = η − 2δ', (p, v) => v.η - 2 * v.δ)];
  const par5 = [V('ζ', 'ζ = [b²/a² + (1 − b cos α / c) / sin²α] / 4', p => (p.b ** 2 / p.a ** 2 + (1 - p.b * cs(p)[0] / p.c) / cs(p)[1] ** 2) / 4), V('η', 'η = ½ + 2ζ c cos α / b', (p, v) => h + 2 * v.ζ * p.c * cs(p)[0] / p.b),
    V('μ', 'μ = η/2 + b²/(4a²) − b c cos α / (2a²)', (p, v) => v.η / 2 + p.b ** 2 / (4 * p.a ** 2) - p.b * p.c * cs(p)[0] / (2 * p.a ** 2)), V('ν', 'ν = 2μ − ζ', (p, v) => 2 * v.μ - v.ζ),
    V('ω', 'ω = (4ν − 1 − b² sin²α / a²) c / (2 b cos α)', (p, v) => (4 * v.ν - 1 - p.b ** 2 * cs(p)[1] ** 2 / p.a ** 2) * p.c / (2 * p.b * cs(p)[0])),
    V('δ', 'δ = ζ c cos α / b + ω/2 − ¼', (p, v) => v.ζ * p.c * cs(p)[0] / p.b + v.ω / 2 - q), V('ρ', 'ρ = 1 − ζ a²/b²', (p, v) => 1 - v.ζ * p.a ** 2 / p.b ** 2)];
  const pts5 = [P('Γ', 'G', '0 0 0', () => [0, 0, 0]), P('F', 'F', 'ν ν ω', (p, v) => [v.ν, v.ν, v.ω]), P('F₁', 'F1', '1−ν 1−ν 1−ω', (p, v) => [1 - v.ν, 1 - v.ν, 1 - v.ω]),
    P('F₂', 'F2', 'ν ν−1 ω', (p, v) => [v.ν, v.ν - 1, v.ω]), P('H', 'H', 'ζ ζ η', (p, v) => [v.ζ, v.ζ, v.η]), P('H₁', 'H1', '1−ζ −ζ 1−η', (p, v) => [1 - v.ζ, -v.ζ, 1 - v.η]),
    P('H₂', 'H2', '−ζ −ζ 1−η', (p, v) => [-v.ζ, -v.ζ, 1 - v.η]), P('I', 'I', 'ρ 1−ρ ½', (p, v) => [v.ρ, 1 - v.ρ, h]), P('I₁', 'I1', '1−ρ ρ−1 ½', (p, v) => [1 - v.ρ, v.ρ - 1, h]),
    P('L', 'L', '½ ½ ½', () => [h, h, h]), P('M', 'M', '½ 0 ½', () => [h, 0, h]), P('N', 'N', '½ 0 0', () => [h, 0, 0]), P('N₁', 'N1', '0 −½ 0', () => [0, -h, 0]), P('X', 'X', '½ −½ 0', () => [h, -h, 0]),
    P('Y', 'Y', 'μ μ δ', (p, v) => [v.μ, v.μ, v.δ]), P('Y₁', 'Y1', '1−μ −μ −δ', (p, v) => [1 - v.μ, -v.μ, -v.δ]), P('Y₂', 'Y2', '−μ −μ −δ', (p, v) => [-v.μ, -v.μ, -v.δ]),
    P('Y₃', 'Y3', 'μ μ−1 δ', (p, v) => [v.μ, v.μ - 1, v.δ]), P('Z', 'Z', '0 0 ½', () => [0, 0, h])];
  return [
    { ...base, variant: 'MCLC1', name: 'C-centred monoclinic, k<sub>γ</sub> > 90°', condition: 'k<sub>γ</sub> > 90° (angle between the first two reciprocal vectors)', params: par12, points: pts12, sample: { a: 2.8062, b: 7.0846, c: 8.5475, alpha: 37.6 }, path: 'Γ–Y–F–L–I | I₁–Z–F₁ | Y–X₁ | X–Γ–N | M–Γ' },
    { ...base, variant: 'MCLC2', name: 'C-centred monoclinic, k<sub>γ</sub> = 90°', condition: 'k<sub>γ</sub> = 90°', params: par12, points: pts12, sample: null, path: 'Γ–Y–F–L–I | I₁–Z–F₁ | N–Γ–M' },
    { ...base, variant: 'MCLC3', name: 'C-centred monoclinic, k<sub>γ</sub> < 90°, b cos α / c + b² sin²α / a² < 1', condition: 'k<sub>γ</sub> < 90° and b cos α / c + b² sin²α / a² < 1', params: par34, points: pts34, sample: { a: 4.9726, b: 4.6969, c: 7.5008, alpha: 74.422 }, path: 'Γ–Y–F–H–Z–I–F₁ | H₁–Y₁–X–Γ–N | M–Γ' },
    { ...base, variant: 'MCLC4', name: 'C-centred monoclinic, k<sub>γ</sub> < 90°, b cos α / c + b² sin²α / a² = 1', condition: 'k<sub>γ</sub> < 90° and b cos α / c + b² sin²α / a² = 1', params: par34, points: pts34, sample: null, path: 'Γ–Y–F–H–Z–I | H₁–Y₁–X–Γ–N | M–Γ' },
    { ...base, variant: 'MCLC5', name: 'C-centred monoclinic, k<sub>γ</sub> < 90°, b cos α / c + b² sin²α / a² > 1', condition: 'k<sub>γ</sub> < 90° and b cos α / c + b² sin²α / a² > 1', params: par5, points: pts5, sample: { a: 3.3726, b: 7.6716, c: 8.8691, alpha: 22.111 }, path: 'Γ–Y–F–L–I | I₁–Z–H–F₁ | H₁–Y₁–X–Γ–N | M–Γ' },
  ];
}

/** Evaluate an entry's parameters and points for a parameter set: { values: {sym: number}, points: {label: [x, y, z]} }. */
export function evaluateDocs(entry, p) {
  const values = {};
  for (const v of entry.params) values[v.sym] = v.fn(p, values);
  return { values, points: Object.fromEntries(entry.points.map(pt => [pt.label, pt.fn(p, values)])) };
}

/** pw.x primitive vectors (rows) in the notation of INPUT_PW, for the documentation page. */
export const QE_IBRAV_DOCS = [
  [1, 'cubic P (sc)', 'v1 = a(1, 0, 0), v2 = a(0, 1, 0), v3 = a(0, 0, 1)'],
  [2, 'cubic F (fcc)', 'v1 = (a/2)(−1, 0, 1), v2 = (a/2)(0, 1, 1), v3 = (a/2)(−1, 1, 0)'],
  [3, 'cubic I (bcc)', 'v1 = (a/2)(1, 1, 1), v2 = (a/2)(−1, 1, 1), v3 = (a/2)(−1, −1, 1)'],
  [-3, 'cubic I (bcc), symmetric axes', 'v1 = (a/2)(−1, 1, 1), v2 = (a/2)(1, −1, 1), v3 = (a/2)(1, 1, −1)'],
  [4, 'hexagonal and trigonal P', 'v1 = a(1, 0, 0), v2 = a(−1/2, √3/2, 0), v3 = a(0, 0, c/a)'],
  [5, 'trigonal R, 3-fold axis c', 'v1 = a(tx, −ty, tz), v2 = a(0, 2ty, tz), v3 = a(−tx, −ty, tz)'],
  [-5, 'trigonal R, 3-fold axis ⟨111⟩', 'v1 = a′(u, v, v), v2 = a′(v, u, v), v3 = a′(v, v, u)'],
  [6, 'tetragonal P', 'v1 = a(1, 0, 0), v2 = a(0, 1, 0), v3 = a(0, 0, c/a)'],
  [7, 'tetragonal I (bct)', 'v1 = (a/2)(1, −1, c/a), v2 = (a/2)(1, 1, c/a), v3 = (a/2)(−1, −1, c/a)'],
  [8, 'orthorhombic P', 'v1 = (a, 0, 0), v2 = (0, b, 0), v3 = (0, 0, c)'],
  [9, 'orthorhombic base-centred (C)', 'v1 = (a/2, b/2, 0), v2 = (−a/2, b/2, 0), v3 = (0, 0, c)'],
  [-9, 'orthorhombic base-centred, other choice', 'v1 = (a/2, −b/2, 0), v2 = (a/2, b/2, 0), v3 = (0, 0, c)'],
  [91, 'orthorhombic one-face base-centred (A)', 'v1 = (a, 0, 0), v2 = (0, b/2, −c/2), v3 = (0, b/2, c/2)'],
  [10, 'orthorhombic face-centred', 'v1 = (a/2, 0, c/2), v2 = (a/2, b/2, 0), v3 = (0, b/2, c/2)'],
  [11, 'orthorhombic body-centred', 'v1 = (a/2, b/2, c/2), v2 = (−a/2, b/2, c/2), v3 = (−a/2, −b/2, c/2)'],
  [12, 'monoclinic P, unique axis c', 'v1 = (a, 0, 0), v2 = (b cos γ, b sin γ, 0), v3 = (0, 0, c)'],
  [-12, 'monoclinic P, unique axis b', 'v1 = (a, 0, 0), v2 = (0, b, 0), v3 = (c cos β, 0, c sin β)'],
  [13, 'monoclinic base-centred, unique axis c', 'v1 = (a/2, 0, −c/2), v2 = (b cos γ, b sin γ, 0), v3 = (a/2, 0, c/2)'],
  [-13, 'monoclinic base-centred, unique axis b', 'v1 = (a/2, b/2, 0), v2 = (−a/2, b/2, 0), v3 = (c cos β, 0, c sin β)'],
  [14, 'triclinic', 'v1 = (a, 0, 0), v2 = (b cos γ, b sin γ, 0), v3 = (c cos β, c(cos α − cos β cos γ)/sin γ, c√(1 + 2 cos α cos β cos γ − cos²α − cos²β − cos²γ)/sin γ)'],
];
