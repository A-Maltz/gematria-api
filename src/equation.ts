// Gematria arithmetic: "משה + ? = 700", "דוד + שרה", "(אהבה + אחד) * 2 = ?". Hebrew terms count by standard gematria.
// One "?" may appear; the equation must be linear in it. Pure functions, no I/O.

import { normalizeHebrew, standardValue } from "./gematria";
import { transliterate } from "./transliterate";

export class EquationError extends Error {}

/** a + b·x */
type Lin = [number, number];

interface Term {
  text: string; // as written
  hebrew?: string; // the Hebrew it was counted as
  value: number;
}

function tokenize(src: string): (string | Term)[] {
  const out: (string | Term)[] = [];
  const re = /\s*(?:(\d+)|([+\-*/×÷()=?])|([^\d+\-*/×÷()=?]+))/gy;
  let m: RegExpExecArray | null;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    if (m[1]) out.push({ text: m[1], value: Number(m[1]) });
    else if (m[2]) out.push(m[2] === "×" ? "*" : m[2] === "÷" ? "/" : m[2]);
    else if (m[3] && m[3].trim()) {
      const text = m[3].trim();
      const hebrew = /[\u05D0-\u05EA]/.test(text) ? normalizeHebrew(text) : /[A-Za-z]/.test(text) ? normalizeHebrew(transliterate(text)) : "";
      if (!hebrew) throw new EquationError(`Could not read "${text}"`);
      out.push({ text, hebrew, value: standardValue(hebrew) });
    }
  }
  return out;
}

export function solveEquation(expr: string) {
  const tokens = tokenize(expr);
  const terms: Term[] = tokens.filter((t): t is Term => typeof t === "object");
  let i = 0;
  const peek = () => tokens[i];
  const unknowns = tokens.filter((t) => t === "?").length;
  if (unknowns > 1) throw new EquationError("Use at most one ?");

  const expression = (): Lin => {
    let left = product();
    while (peek() === "+" || peek() === "-") {
      const op = tokens[i++];
      const r = product();
      left = op === "+" ? [left[0] + r[0], left[1] + r[1]] : [left[0] - r[0], left[1] - r[1]];
    }
    return left;
  };
  const product = (): Lin => {
    let left = factor();
    while (peek() === "*" || peek() === "/") {
      const op = tokens[i++];
      const r = factor();
      if (op === "*") {
        if (left[1] && r[1]) throw new EquationError("? can't be multiplied by itself");
        left = [left[0] * r[0], left[0] * r[1] + left[1] * r[0]];
      } else {
        if (r[1]) throw new EquationError("? can't be in a divisor");
        if (r[0] === 0) throw new EquationError("Division by zero");
        left = [left[0] / r[0], left[1] / r[0]];
      }
    }
    return left;
  };
  const factor = (): Lin => {
    const t = tokens[i++];
    if (t === "?") return [0, 1];
    if (t === "(") {
      const v = expression();
      if (tokens[i++] !== ")") throw new EquationError("Missing )");
      return v;
    }
    if (t === "-") {
      const v = factor();
      return [-v[0], -v[1]];
    }
    if (t && typeof t === "object") return [t.value, 0];
    throw new EquationError("Expected a word, a number, ? or (");
  };

  const lhs = expression();
  let rhs: Lin | null = null;
  if (peek() === "=") {
    i++;
    rhs = expression();
  }
  if (i < tokens.length) throw new EquationError(`Unexpected "${typeof tokens[i] === "string" ? tokens[i] : (tokens[i] as Term).text}"`);
  if (!rhs && unknowns) throw new EquationError('An equation with ? needs "=", e.g. משה + ? = 700');
  if (!rhs && !unknowns) {
    return { expression: expr, terms, result: lhs[0], unknown: null as number | null };
  }
  if (!unknowns) {
    const a = lhs[0], b = rhs![0];
    return { expression: expr, terms, result: a, right_side: b, equal: a === b, difference: a - b, unknown: null as number | null };
  }
  // lhs = rhs  →  (l0 - r0) + (l1 - r1)·x = 0
  const coef = lhs[1] - rhs![1];
  if (coef === 0) throw new EquationError("The ? cancels out");
  const x = (rhs![0] - lhs[0]) / coef;
  return { expression: expr, terms, unknown: x, whole_number: Number.isInteger(x) && x > 0 };
}
