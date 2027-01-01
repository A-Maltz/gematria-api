// Facts about a number, for number_profile. Pure functions, no I/O.

import { toHebrewNumeral } from "./gematria";

export function primeFactors(n: number): number[] {
  const out: number[] = [];
  let m = n;
  for (let p = 2; p * p <= m; p++) while (m % p === 0) { out.push(p); m /= p; }
  if (m > 1) out.push(m);
  return out;
}

export function divisors(n: number): number[] {
  const small: number[] = [], large: number[] = [];
  for (let d = 1; d * d <= n; d++) {
    if (n % d) continue;
    small.push(d);
    if (d * d !== n) large.unshift(n / d);
  }
  return [...small, ...large];
}

const isSquare = (n: number) => Number.isInteger(Math.sqrt(n));

/** k such that n = 1 + 2 + … + k, or null. */
function triangularRoot(n: number): number | null {
  const k = (Math.sqrt(8 * n + 1) - 1) / 2;
  return Number.isInteger(k) ? k : null;
}

function fibonacciIndex(n: number): number | null {
  let a = 1, b = 1, i = 2;
  if (n === 1) return 1;
  while (b < n) { [a, b] = [b, a + b]; i++; }
  return b === n ? i : null;
}

const digitalRoot = (n: number) => ((n - 1) % 9) + 1;

/** The Hebrew year a value stands for: a full year (5787) or, as usually written, without the thousands (787 → 5787). */
function asYear(n: number) {
  const full = n >= 1000 ? n : 5000 + n;
  if (full < 1 || full > 6999) return null;
  return {
    hebrew_year: full,
    written: toHebrewNumeral(full >= 5000 && n < 1000 ? n : full),
    civil_years: full - 3761 > 0 ? `${full - 3761}–${full - 3760} CE` : `${3761 - full}–${3762 - full} BCE`,
  };
}

export function numberProfile(n: number) {
  const factors = primeFactors(n);
  const divs = n <= 10_000_000 ? divisors(n) : [];
  const tri = triangularRoot(n);
  const fib = fibonacciIndex(n);
  const facts: string[] = [];
  if (factors.length === 1) facts.push(`${n} is prime`);
  if (isSquare(n)) facts.push(`${n} = ${Math.sqrt(n)}²`);
  if (Number.isInteger(Math.round(Math.cbrt(n))) && Math.round(Math.cbrt(n)) ** 3 === n) facts.push(`${n} = ${Math.round(Math.cbrt(n))}³`);
  if (tri) facts.push(`${n} is triangular: 1 + 2 + … + ${tri}`);
  if (fib) facts.push(`${n} is a Fibonacci number`);
  if (n % 18 === 0) facts.push(`${n} = ${n / 18} × 18 (חי)`);
  if (n % 26 === 0) facts.push(`${n} = ${n / 26} × 26 (יהוה)`);
  if (n % 7 === 0) facts.push(`${n} = ${n / 7} × 7`);
  const sum = divs.slice(0, -1).reduce((a, b) => a + b, 0);
  if (n > 1 && sum === n) facts.push(`${n} is a perfect number`);
  return {
    number: n,
    hebrew_numeral: n <= 999_999 ? toHebrewNumeral(n) : null,
    prime: n > 1 && factors.length === 1,
    prime_factors: factors,
    factorization: factors.length ? factors.join(" × ") : "1",
    divisors: divs.length <= 64 ? divs : undefined,
    divisor_count: divs.length,
    digit_sum: [...String(n)].reduce((a, d) => a + Number(d), 0),
    katan: digitalRoot(n),
    facts,
    as_hebrew_year: asYear(n),
  };
}
