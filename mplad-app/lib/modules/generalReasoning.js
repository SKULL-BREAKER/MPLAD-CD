/**
 * ZUDO AI General Arithmetic & Logical Reasoning Engine
 * Safe, deterministic, zero-eval mathematical parser and deductive/inductive logic solver.
 */

const SCALE_WORDS = {
  thousand: 1e3,
  k: 1e3,
  lakh: 1e5,
  lakhs: 1e5,
  lac: 1e5,
  lacs: 1e5,
  million: 1e6,
  millions: 1e6,
  crore: 1e7,
  crores: 1e7,
  cr: 1e7,
  billion: 1e9,
  billions: 1e9,
};

function fmtNum(n) {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return n.toLocaleString('en-IN');
  const rounded = Math.round(n * 1e6) / 1e6;
  return rounded.toLocaleString('en-IN', { maximumFractionDigits: 6 });
}

function fmtWithIndianScale(n) {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  const base = fmtNum(n);
  if (abs >= 1e7) return `${base} (${(n / 1e7).toFixed(2)} Crore)`;
  if (abs >= 1e5) return `${base} (${(n / 1e5).toFixed(2)} Lakh)`;
  return base;
}

function normalizeMathText(raw) {
  let s = raw.toLowerCase();
  // Strip Indian/international currency symbols and thousands commas inside numbers
  s = s.replace(/[₹$]/g, ' ');
  s = s.replace(/(?<=\d),(?=\d)/g, '');
  // Convert "5 lakh", "2.5 crore", etc. into explicit multiplication
  s = s.replace(/(\d+(?:\.\d+)?)\s*(crores?|cr\b|lakhs?|lacs?|thousands?|millions?|billions?)/gi, (_, num, unit) => {
    const u = unit.toLowerCase().replace(/s$/, '');
    const mult = SCALE_WORDS[u] || SCALE_WORDS[unit.toLowerCase()] || 1;
    return `(${num}*${mult})`;
  });
  // Word operators
  s = s
    .replace(/\bmultiplied by\b/g, '*')
    .replace(/\bdivided by\b/g, '/')
    .replace(/\btimes\b/g, '*')
    .replace(/\binto\b/g, '*')
    .replace(/\bover\b/g, '/')
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\bmodulo\b|\bmod\b/g, '%')
    .replace(/\bto the power of\b|\braised to\b/g, '^')
    .replace(/\*\*/g, '^')
    .replace(/×/g, '*')
    .replace(/÷/g, '/');
  return s;
}

function tokenizeMath(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) return null;
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-z]/i.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-z]/i.test(expr[i])) {
        id += expr[i++];
      }
      if (id === 'pi') { tokens.push({ type: 'num', value: Math.PI }); continue; }
      if (id === 'e') { tokens.push({ type: 'num', value: Math.E }); continue; }
      if (['sqrt', 'abs', 'round', 'floor', 'ceil'].includes(id)) {
        tokens.push({ type: 'fn', value: id });
        continue;
      }
      return null;
    }
    if ('+-*/%^()!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

export function evaluateMathExpression(rawExpr) {
  const normalized = normalizeMathText(rawExpr)
    .replace(/square root of\s*\(?\s*([-+]?\d+(?:\.\d+)?)\s*\)?/g, 'sqrt($1)')
    .replace(/square of\s*\(?\s*([-+]?\d+(?:\.\d+)?)\s*\)?/g, '(($1)^2)')
    .replace(/cube of\s*\(?\s*([-+]?\d+(?:\.\d+)?)\s*\)?/g, '(($1)^3)')
    .replace(/[^0-9a-z+\-*/%^().!\s]/g, ' ')
    .trim();

  if (!normalized || !/\d/.test(normalized)) return null;
  const tokens = tokenizeMath(normalized);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseExpr() {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = next().value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/' || peek().value === '%')) {
      const op = next().value;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero is undefined.');
        left /= right;
      } else {
        if (right === 0) throw new Error('Modulo by zero is undefined.');
        left %= right;
      }
    }
    return left;
  }

  function parsePower() {
    const base = parseUnary();
    if (peek()?.type === 'op' && peek().value === '^') {
      next();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = next().value;
      const v = parseUnary();
      return op === '-' ? -v : v;
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let val = parsePrimary();
    while (peek()?.type === 'op' && peek().value === '!') {
      next();
      if (!Number.isInteger(val) || val < 0 || val > 170) {
        throw new Error('Factorial is supported for integers from 0 to 170.');
      }
      let f = 1;
      for (let k = 2; k <= val; k++) f *= k;
      val = f;
    }
    return val;
  }

  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression.');
    if (t.type === 'num') { next(); return t.value; }
    if (t.type === 'fn') {
      next();
      if (peek()?.value !== '(') throw new Error(`Expected '(' after ${t.value}.`);
      next();
      const arg = parseExpr();
      if (peek()?.value !== ')') throw new Error('Mismatched parentheses.');
      next();
      if (t.value === 'sqrt') {
        if (arg < 0) throw new Error('Square root of a negative number is not real.');
        return Math.sqrt(arg);
      }
      if (t.value === 'abs') return Math.abs(arg);
      if (t.value === 'round') return Math.round(arg);
      if (t.value === 'floor') return Math.floor(arg);
      if (t.value === 'ceil') return Math.ceil(arg);
    }
    if (t.type === 'op' && t.value === '(') {
      next();
      const val = parseExpr();
      if (peek()?.value !== ')') throw new Error('Mismatched parentheses.');
      next();
      return val;
    }
    throw new Error('Invalid syntax.');
  }

  try {
    const val = parseExpr();
    if (pos !== tokens.length || Number.isNaN(val)) return null;
    return { value: val, normalized };
  } catch (err) {
    return { error: err.message };
  }
}

function parseScaledNumber(str) {
  const cleaned = String(str).replace(/[₹$,\s]/g, '').toLowerCase();
  const m = cleaned.match(/^([-+]?\d+(?:\.\d+)?)(crores?|cr|lakhs?|lacs?|thousands?|millions?|billions?|k)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (Number.isNaN(num)) return null;
  const unit = (m[2] || '').replace(/s$/, '');
  const mult = unit ? (SCALE_WORDS[unit] || SCALE_WORDS[m[2]] || 1) : 1;
  return num * mult;
}

function extractScaledNumRegex() {
  return '(?:[-+]?\\d[\\d,]*(?:\\.\\d+)?(?:\\s*(?:crores?|cr|lakhs?|lacs?|thousands?|millions?|billions?))?)';
}

function isPrimeNumber(n) {
  if (!Number.isInteger(n) || n < 2) return false;
  if (n === 2 || n === 3) return true;
  if (n % 2 === 0 || n % 3 === 0) return false;
  for (let i = 5; i * i <= n; i += 6) {
    if (n % i === 0 || n % (i + 2) === 0) return false;
  }
  return true;
}

function parseNumberList(raw) {
  const nums = raw
    .split(/[,\s]+|\band\b/gi)
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => parseScaledNumber(s))
    .filter(n => n !== null);
  return nums;
}

export function trySolveArithmetic(msg) {
  const m = msg.toLowerCase().trim();
  const numPat = extractScaledNumRegex();

  // 1. Percentage of base: "15% of 5 crore", "what is 20 percent of 250"
  const pctOfMatch = m.match(new RegExp(`([-+]?\\d+(?:\\.\\d+)?)\\s*(?:%|percent)\\s+of\\s+(${numPat})`, 'i'));
  if (pctOfMatch) {
    const pct = Number(pctOfMatch[1]);
    const base = parseScaledNumber(pctOfMatch[2]);
    if (base !== null) {
      const res = (pct / 100) * base;
      return {
        reply: `### Percentage Calculation\n\n- **Formula:** ${pct}% x ${fmtNum(base)}\n- **Result:** **${fmtWithIndianScale(res)}**`,
        suggestions: ['What is 7.5% of 5 crore?', 'Compare 50 lakh vs 1 crore', 'View national scheme statistics'],
      };
    }
  }

  // 2. X is what percent of Y / what percentage is X of Y
  const whatPctMatch = m.match(new RegExp(`(?:what\\s+(?:percent|percentage)\\s+is\\s+(${numPat})\\s+(?:of|out of)\\s+(${numPat}))|(?:(${numPat})\\s+is\\s+what\\s+(?:percent|percentage)\\s+of\\s+(${numPat}))`, 'i'));
  if (whatPctMatch) {
    const part = parseScaledNumber(whatPctMatch[1] || whatPctMatch[3]);
    const whole = parseScaledNumber(whatPctMatch[2] || whatPctMatch[4]);
    if (part !== null && whole !== null && whole !== 0) {
      const pct = (part / whole) * 100;
      return {
        reply: `### Percentage Share Result\n\n- **Formula:** (${fmtNum(part)} / ${fmtNum(whole)}) x 100\n- **Result:** **${fmtNum(pct)}%**`,
        suggestions: ['What is 15% of 5 crore?', 'View national scheme statistics'],
      };
    }
  }

  // 3. Increase / decrease X by P%
  const incDecMatch = m.match(new RegExp(`(increase|add|decrease|reduce|discount)\\s+(${numPat})\\s+by\\s+([-+]?\\d+(?:\\.\\d+)?)\\s*(?:%|percent)`, 'i'));
  if (incDecMatch) {
    const isInc = incDecMatch[1] === 'increase' || incDecMatch[1] === 'add';
    const base = parseScaledNumber(incDecMatch[2]);
    const pct = Number(incDecMatch[3]);
    if (base !== null) {
      const delta = base * (pct / 100);
      const finalVal = isInc ? base + delta : base - delta;
      return {
        reply: `### Percentage ${isInc ? 'Increase' : 'Decrease'}\n\n- **Base Value:** ${fmtNum(base)}\n- **Change (${isInc ? '+' : '-'}${pct}%):** ${fmtNum(delta)}\n- **Final Result:** **${fmtWithIndianScale(finalVal)}**`,
        suggestions: ['What is 15% of 5 crore?'],
      };
    }
  }

  // 4. Average / Mean / Sum / Product / Sort / Max / Min of list
  const aggMatch = m.match(/\b(average|mean|sum|total|median|sort|arrange|max|maximum|largest|min|minimum|smallest)\b.*?\bof\s+([\d,.\s]+(?:and\s+[\d,.]+)?)/i)
    || m.match(/^(sort|arrange)\s+([\d,.\s]+)/i);
  if (aggMatch && /\d+,\s*\d+|\d+\s+\d+/.test(aggMatch[2])) {
    const op = aggMatch[1].toLowerCase();
    const nums = parseNumberList(aggMatch[2]);
    if (nums.length >= 2) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const sorted = [...nums].sort((a, b) => a - b);
      let label = 'Result';
      let out = '';
      if (op === 'average' || op === 'mean') { label = 'Average (Mean)'; out = `**${fmtNum(sum / nums.length)}**`; }
      else if (op === 'sum' || op === 'total') { label = 'Sum'; out = `**${fmtNum(sum)}**`; }
      else if (op === 'median') {
        const mid = Math.floor(sorted.length / 2);
        const med = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
        label = 'Median'; out = `**${fmtNum(med)}**`;
      } else if (op === 'max' || op === 'maximum' || op === 'largest') { label = 'Maximum'; out = `**${fmtNum(sorted[sorted.length - 1])}**`; }
      else if (op === 'min' || op === 'minimum' || op === 'smallest') { label = 'Minimum'; out = `**${fmtNum(sorted[0])}**`; }
      else { label = 'Ascending Order'; out = `**${sorted.map(fmtNum).join(', ')}**`; }
      return {
        reply: `### Quantitative Analysis (${nums.length} numbers)\n\n- **Input:** ${nums.map(fmtNum).join(', ')}\n- **${label}:** ${out}`,
        suggestions: ['What is the next number in 2, 4, 8, 16?', 'Is 17 a prime number?'],
      };
    }
  }

  // 5. Numeric properties: prime, even/odd, factors, factorial, leap year
  const primeMatch = m.match(/\bis\s+(\d+)\s+(?:a\s+)?prime(?:\s+number)?\b/);
  if (primeMatch) {
    const n = Number(primeMatch[1]);
    if (n <= 1e10) {
      const prime = isPrimeNumber(n);
      let note = prime ? 'It has exactly two positive divisors: 1 and itself.' : 'It can be divided evenly by numbers other than 1 and itself.';
      if (n < 2) note = 'Prime numbers are integers greater than 1 with no positive divisors other than 1 and themselves.';
      else if (!prime) {
        for (let d = 2; d * d <= n; d++) {
          if (n % d === 0) { note = `For example, ${n} = ${d} x ${n / d}.`; break; }
        }
      }
      return {
        reply: `### Prime Check: ${n}\n\n- **Answer:** **${prime ? 'Yes, it is prime' : 'No, it is not prime'}**\n- **Explanation:** ${note}`,
        suggestions: ['What are the factors of 36?', 'Is 2024 a leap year?'],
      };
    }
  }

  const parityMatch = m.match(/\bis\s+(-?\d+)\s+(?:an\s+)?(even|odd)(?:\s+or\s+(?:odd|even))?(?:\s+number)?\b/);
  if (parityMatch) {
    const n = Number(parityMatch[1]);
    const isEven = n % 2 === 0;
    return {
      reply: `### Parity Check: ${n}\n\n- **Result:** **${n} is ${isEven ? 'Even' : 'Odd'}** (remainder modulo 2 is ${Math.abs(n % 2)}).`,
      suggestions: ['Is 17 a prime number?'],
    };
  }

  const factorMatch = m.match(/\bfactors?\s+of\s+(\d+)\b/);
  if (factorMatch) {
    const n = Number(factorMatch[1]);
    if (n >= 1 && n <= 100000) {
      const small = [];
      const large = [];
      for (let i = 1; i * i <= n; i++) {
        if (n % i === 0) {
          small.push(i);
          if (i !== n / i) large.unshift(n / i);
        }
      }
      const all = [...small, ...large];
      return {
        reply: `### Factors of ${n}\n\n- **Divisors (${all.length}):** **${all.join(', ')}**`,
        suggestions: ['Is 17 a prime number?'],
      };
    }
  }

  const factWord = m.match(/\bfactorial\s+of\s+(\d+)\b/);
  if (factWord) {
    const res = evaluateMathExpression(`${factWord[1]}!`);
    if (res && !res.error) {
      return {
        reply: `### Factorial Calculation\n\n- **${factWord[1]}! =** **${fmtNum(res.value)}**`,
        suggestions: ['What is 2^10?'],
      };
    }
  }

  const leapMatch = m.match(/\bis\s+(\d{4})\s+(?:a\s+)?leap\s+year\b/);
  if (leapMatch) {
    const yr = Number(leapMatch[1]);
    const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
    return {
      reply: `### Leap Year Check: ${yr}\n\n- **Answer:** **${isLeap ? `Yes, ${yr} is a leap year (366 days)` : `No, ${yr} is a common year (365 days)`}**\n- **Rule:** A year is a leap year if divisible by 4, except century years which must be divisible by 400.`,
      suggestions: ['If today is Monday, what day is 10 days later?'],
    };
  }

  // 6. Scale & unit conversions: "1 crore in lakhs", "5 km in meters", "25 C in F"
  const unitPat = 'km|kilometers?|kilometres?|m|meters?|metres?|cm|centimeters?|kg|kilograms?|g|grams?|hours?|hrs?|minutes?|mins?|seconds?|secs?|days?|c|celsius|f|fahrenheit|crores?|cr|lakhs?|lacs?|millions?';
  const unitConv = m.match(new RegExp(`(${numPat})\\s*(${unitPat})\\s+(?:in|to|into|equals)\\s+(${unitPat})\\b`, 'i'));
  if (unitConv) {
    const val = parseScaledNumber(unitConv[1]);
    const normUnit = (u) => {
      const x = u.toLowerCase();
      if (['km', 'kilometer', 'kilometers', 'kilometre', 'kilometres'].includes(x)) return 'km';
      if (['m', 'meter', 'meters', 'metre', 'metres'].includes(x)) return 'm';
      if (['cm', 'centimeter', 'centimeters'].includes(x)) return 'cm';
      if (['kg', 'kilogram', 'kilograms'].includes(x)) return 'kg';
      if (['g', 'gram', 'grams'].includes(x)) return 'g';
      if (['hour', 'hours', 'hr', 'hrs'].includes(x)) return 'hr';
      if (['minute', 'minutes', 'min', 'mins'].includes(x)) return 'min';
      if (['second', 'seconds', 'sec', 'secs'].includes(x)) return 'sec';
      if (['day', 'days'].includes(x)) return 'day';
      if (['c', 'celsius'].includes(x)) return 'c';
      if (['f', 'fahrenheit'].includes(x)) return 'f';
      if (['crore', 'crores', 'cr'].includes(x)) return 'crore';
      if (['lakh', 'lakhs', 'lac', 'lacs'].includes(x)) return 'lakh';
      if (['million', 'millions'].includes(x)) return 'million';
      return x;
    };
    const u1 = normUnit(unitConv[2]);
    const u2 = normUnit(unitConv[3]);
    // Avoid misreading "5 lakh in 1 crore" when u1 already included inside val: parse plain number if scale target
    const rawNumOnly = Number(String(unitConv[1]).replace(/[,\s]/g, '').match(/^[-+]?\d+(?:\.\d+)?/)?.[0]);
    const LENGTH = { km: 1000, m: 1, cm: 0.01 };
    const MASS = { kg: 1000, g: 1 };
    const TIME = { day: 86400, hr: 3600, min: 60, sec: 1 };
    const SCALE = { crore: 1e7, lakh: 1e5, million: 1e6 };
    let converted = null;
    if (LENGTH[u1] && LENGTH[u2] && val !== null) converted = (rawNumOnly * LENGTH[u1]) / LENGTH[u2];
    else if (MASS[u1] && MASS[u2] && val !== null) converted = (rawNumOnly * MASS[u1]) / MASS[u2];
    else if (TIME[u1] && TIME[u2] && val !== null) converted = (rawNumOnly * TIME[u1]) / TIME[u2];
    else if (SCALE[u1] && SCALE[u2] && !Number.isNaN(rawNumOnly)) converted = (rawNumOnly * SCALE[u1]) / SCALE[u2];
    else if (u1 === 'c' && u2 === 'f' && !Number.isNaN(rawNumOnly)) converted = (rawNumOnly * 9) / 5 + 32;
    else if (u1 === 'f' && u2 === 'c' && !Number.isNaN(rawNumOnly)) converted = ((rawNumOnly - 32) * 5) / 9;

    if (converted !== null) {
      return {
        reply: `### Unit Conversion\n\n- **${fmtNum(rawNumOnly)} ${unitConv[2]}** = **${fmtNum(converted)} ${unitConv[3]}**`,
        suggestions: ['Convert 1 crore to lakhs', 'Convert 120 minutes to hours'],
      };
    }
  }

  // 7. Number comparisons: "which is greater 50 lakh or 1 crore", "compare 50 lakh vs 1 crore", "is 2+3 equal to 5"
  const cmpMatch = m.match(new RegExp(`(?:which is|is)\\s+(${numPat}|[0-9+\\-*/().\\s]+)\\s+(greater|larger|bigger|more|less|smaller|equal to|=)\\s+(?:than\\s+|or\\s+)?(${numPat}|[0-9+\\-*/().\\s]+)`, 'i'))
    || m.match(new RegExp(`which is (?:greater|larger|bigger|smaller)\\s*[:,]?\\s*(${numPat})\\s+(?:or|vs)\\s+(${numPat})`, 'i'))
    || m.match(new RegExp(`^compare\\s+(${numPat})\\s+(?:and|with|vs|to)\\s+(${numPat})[?!.,\\s]*$`, 'i'));
  if (cmpMatch) {
    let aStr, opStr, bStr;
    if (cmpMatch.length === 4) { aStr = cmpMatch[1]; opStr = cmpMatch[2]; bStr = cmpMatch[3]; }
    else { aStr = cmpMatch[1]; opStr = m.includes('smaller') ? 'smaller' : 'greater'; bStr = cmpMatch[2]; }
    const va = parseScaledNumber(aStr) ?? evaluateMathExpression(aStr)?.value;
    const vb = parseScaledNumber(bStr) ?? evaluateMathExpression(bStr)?.value;
    if (typeof va === 'number' && typeof vb === 'number' && Number.isFinite(va) && Number.isFinite(vb)) {
      if (opStr.includes('equal') || opStr === '=') {
        const eq = Math.abs(va - vb) < 1e-9;
        return {
          reply: `### Comparison Result\n\n- **Left:** ${fmtNum(va)}\n- **Right:** ${fmtNum(vb)}\n- **Answer:** **${eq ? 'Yes, they are equal' : 'No, they are not equal'}**`,
          suggestions: ['What is 15% of 5 crore?'],
        };
      }
      const winner = (opStr.includes('less') || opStr.includes('small')) ? Math.min(va, vb) : Math.max(va, vb);
      return {
        reply: `### Numeric Comparison\n\n- **Values:** ${fmtWithIndianScale(va)} vs ${fmtWithIndianScale(vb)}\n- **${opStr.includes('less') || opStr.includes('small') ? 'Smaller' : 'Greater'} Value:** **${fmtWithIndianScale(winner)}**`,
        suggestions: ['Convert 1 crore to lakhs'],
      };
    }
  }

  // 8. Pure or natural-language arithmetic expressions: "what is 2 + 2", "15 * 4", "sqrt(144)", "square root of 169"
  const stripped = m
    .replace(/^(?:what is|what's|calculate|compute|evaluate|solve|find)\s+/i, '')
    .replace(/[?]+$/g, '')
    .trim();

  const hasOperatorOrFn = /[+\-*/%^!]|sqrt\(|square root|square of|cube of|\b(?:plus|minus|times|multiplied by|divided by|into)\b/.test(stripped);
  if (hasOperatorOrFn) {
    const evalRes = evaluateMathExpression(stripped);
    if (evalRes) {
      if (evalRes.error) {
        return { reply: `### Arithmetic Error\n\n- **Details:** ${evalRes.error}`, suggestions: ['What is (12 + 8) * 3?', 'What is 15% of 5 crore?'] };
      }
      return {
        reply: `### Arithmetic Calculation\n\n- **Expression:** \`${stripped}\`\n- **Result:** **${fmtWithIndianScale(evalRes.value)}**`,
        suggestions: ['What is 15% of 5 crore?', 'Is 17 a prime number?'],
      };
    }
  }

  return null;
}

// ── Logical & Analytical Reasoning Solver ────────────────────────────────────
function evalBooleanLogic(raw) {
  let s = raw.toLowerCase().trim()
    .replace(/^(?:what is|evaluate|solve|is)\s+/i, '')
    .replace(/[?]+$/g, '')
    .trim();

  if (!/\b(true|false)\b/.test(s) || !/\b(and|or|not|xor|implies|nand|nor)\b/.test(s)) {
    return null;
  }

  // Tokenize boolean expressions cleanly (zero eval!)
  const tokens = [];
  const words = s.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').split(/\s+/).filter(Boolean);
  for (const w of words) {
    if (w === 'true') tokens.push({ type: 'bool', value: true });
    else if (w === 'false') tokens.push({ type: 'bool', value: false });
    else if (['and', 'or', 'not', 'xor', 'implies', 'nand', 'nor', '(', ')'].includes(w)) {
      tokens.push({ type: 'op', value: w });
    } else {
      return null;
    }
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseImplies() {
    let left = parseOr();
    while (peek()?.value === 'implies') {
      next();
      const right = parseImplies();
      left = (!left) || right;
    }
    return left;
  }
  function parseOr() {
    let left = parseAnd();
    while (peek()?.value === 'or' || peek()?.value === 'xor' || peek()?.value === 'nor') {
      const op = next().value;
      const right = parseAnd();
      if (op === 'or') left = left || right;
      else if (op === 'xor') left = left !== right;
      else left = !(left || right);
    }
    return left;
  }
  function parseAnd() {
    let left = parseNot();
    while (peek()?.value === 'and' || peek()?.value === 'nand') {
      const op = next().value;
      const right = parseNot();
      left = op === 'and' ? (left && right) : !(left && right);
    }
    return left;
  }
  function parseNot() {
    if (peek()?.value === 'not') { next(); return !parseNot(); }
    const t = peek();
    if (!t) throw new Error('Incomplete logical expression.');
    if (t.type === 'bool') { next(); return t.value; }
    if (t.value === '(') {
      next();
      const v = parseImplies();
      if (peek()?.value !== ')') throw new Error('Mismatched parentheses.');
      next();
      return v;
    }
    throw new Error('Invalid boolean syntax.');
  }

  try {
    const val = parseImplies();
    if (pos !== tokens.length) return null;
    return {
      reply: `### Boolean Logic Evaluation\n\n- **Expression:** \`${s}\`\n- **Truth Value:** **${val ? 'TRUE' : 'FALSE'}**`,
      suggestions: ['If A > B and B > C, is A > C?', 'What comes next in 1, 1, 2, 3, 5, 8?'],
    };
  } catch {
    return null;
  }
}

function solveOrderingChain(msg) {
  const m = msg.toLowerCase();
  // Match symbolic or comparative relations like "A > B and B > C", "Ram is taller than Shyam and Shyam is taller than Mohan"
  const relWordsGreater = 'greater than|larger than|bigger than|taller than|older than|heavier than|faster than|higher than|richer than|longer than|stronger than|more than|>';
  const relWordsLess = 'less than|smaller than|shorter than|younger than|lighter than|slower than|lower than|<';
  const relRegex = new RegExp(`\\b([a-zA-Z][a-zA-Z0-9_]*)\\s+(?:is\\s+)?(${relWordsGreater}|${relWordsLess})\\s+([a-zA-Z][a-zA-Z0-9_]*)\\b`, 'gi');

  // Split premises from final question clause
  const qSplit = msg.split(/(?:\?|(?:,|\s+then|\.)\s*(?:who|which|what|is|are|can)\b)/i);
  const premisePart = qSplit[0] || msg;
  const questionPart = msg.slice(premisePart.length).toLowerCase() || m;

  const edges = []; // [higher, lower] meaning higher > lower
  const nodes = new Set();

  let match;
  while ((match = relRegex.exec(premisePart)) !== null) {
    const lhs = match[1].trim();
    const rel = match[2].toLowerCase();
    const rhs = match[3].trim();
    if (['who', 'what', 'which', 'where', 'if', 'and', 'then', 'that'].includes(lhs.toLowerCase())) continue;
    if (['who', 'what', 'which', 'where', 'if', 'and', 'then', 'that'].includes(rhs.toLowerCase())) continue;

    nodes.add(lhs);
    nodes.add(rhs);
    if (rel === '>' || /greater|larger|bigger|taller|older|heavier|faster|higher|richer|longer|stronger|more/.test(rel)) {
      edges.push([lhs, rhs]);
    } else {
      edges.push([rhs, lhs]);
    }
  }

  if (edges.length < 2) return null;

  // Compute transitive reachability & detect cycles
  const adj = {};
  for (const n of nodes) adj[n] = new Set();
  for (const [u, v] of edges) adj[u].add(v);

  const canReach = (start, target) => {
    const seen = new Set();
    const stack = [...(adj[start] || [])];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (cur === target) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const nxt of adj[cur] || []) stack.push(nxt);
    }
    return false;
  };

  for (const n of nodes) {
    if (canReach(n, n)) {
      return {
        reply: `### Logical Consistency Check\n\n- **Result:** **Contradiction detected.** The stated ordering relations form a cycle around **${n}**, which cannot hold simultaneously.`,
        suggestions: ['If A > B and B > C, is A > C?'],
      };
    }
  }

  // Topological sort (unique extrema)
  const indeg = {};
  const outdeg = {};
  for (const n of nodes) { indeg[n] = 0; outdeg[n] = 0; }
  for (const [u, v] of edges) { indeg[v]++; outdeg[u]++; }

  const tops = [...nodes].filter(n => indeg[n] === 0);
  const bottoms = [...nodes].filter(n => outdeg[n] === 0);

  // Check pairwise question: "is X > Y" / "is X taller than Y"
  const pairQ = questionPart.match(new RegExp(`is\\s+([a-zA-Z][a-zA-Z0-9_]*)\\s+(?:${relWordsGreater}|${relWordsLess})\\s+([a-zA-Z][a-zA-Z0-9_]*)`, 'i'));
  if (pairQ) {
    const q1 = [...nodes].find(n => n.toLowerCase() === pairQ[1].toLowerCase());
    const q2 = [...nodes].find(n => n.toLowerCase() === pairQ[2].toLowerCase());
    if (q1 && q2) {
      const askLess = /less|smaller|shorter|younger|lighter|slower|lower|</.test(pairQ[0]);
      const yes = askLess ? canReach(q2, q1) : canReach(q1, q2);
      const inverse = askLess ? canReach(q1, q2) : canReach(q2, q1);
      const verdict = yes
        ? '**Yes (True)** by transitive deduction.'
        : inverse
        ? `**No (False)** - in fact, ${q2} ranks ahead of ${q1} in that direction.`
        : '**Cannot be determined** solely from the given statements.';
      return {
        reply: `### Deductive Ordering Analysis\n\n- **Relations Identified:** ${edges.map(([u, v]) => `${u} > ${v}`).join(', ')}\n- **Conclusion:** ${verdict}`,
        suggestions: ['All dogs are animals. Rex is a dog. Is Rex an animal?'],
      };
    }
  }

  // Check extremum question: tallest / oldest / greatest / shortest / youngest / smallest
  const askMin = /\b(shortest|youngest|smallest|lowest|least|lightest|slowest)\b/.test(m);
  const askMax = /\b(tallest|oldest|largest|biggest|greatest|highest|heaviest|fastest|richest|longest)\b/.test(m);
  const chosen = askMin ? bottoms : askMax ? tops : null;

  let summary = `**Deduced Hierarchy (Highest to Lowest):** ${edges.map(([u, v]) => `${u} > ${v}`).join(', ')}`;
  if (chosen && chosen.length === 1) {
    summary = `- **Answer:** **${chosen[0]}**\n- **Derived Order:** ${edges.map(([u, v]) => `${u} > ${v}`).join(', ')}`;
  } else if (chosen && chosen.length > 1) {
    summary = `- **Result:** Ambiguous between **${chosen.join(' and ')}** (insufficient comparison links to determine a single winner).\n- **Known Relations:** ${edges.map(([u, v]) => `${u} > ${v}`).join(', ')}`;
  }

  return {
    reply: `### Transitive Ordering Logic\n\n${summary}`,
    suggestions: ['True and (false or true)', 'What comes next in 1, 1, 2, 3, 5, 8?'],
  };
}

function solveSequence(msg) {
  const m = msg.toLowerCase();
  if (!/\b(next|sequence|series|pattern|missing)\b/.test(m)) return null;
  const nums = m.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
  if (!nums || nums.length < 4) return null;

  // 1. Arithmetic progression
  const diffs = [];
  for (let i = 1; i < nums.length; i++) diffs.push(nums[i] - nums[i - 1]);
  if (diffs.every(d => Math.abs(d - diffs[0]) < 1e-9)) {
    const nextVal = nums[nums.length - 1] + diffs[0];
    return {
      reply: `### Sequence Pattern Solver\n\n- **Series:** ${nums.join(', ')}\n- **Pattern:** Constant difference of **${diffs[0] >= 0 ? `+${diffs[0]}` : diffs[0]}**\n- **Next Number:** **${fmtNum(nextVal)}**`,
      suggestions: ['What comes next in 1, 1, 2, 3, 5, 8?', 'If 5 machines take 5 minutes to make 5 widgets, how long for 100 machines?'],
    };
  }

  // 2. Second-order constant differences (e.g., squares 1,4,9,16 or triangular 1,3,6,10)
  const d2 = [];
  for (let i = 1; i < diffs.length; i++) d2.push(diffs[i] - diffs[i - 1]);
  if (d2.length >= 2 && d2.every(d => Math.abs(d - d2[0]) < 1e-9)) {
    const nextDiff = diffs[diffs.length - 1] + d2[0];
    const nextVal = nums[nums.length - 1] + nextDiff;
    return {
      reply: `### Sequence Pattern Solver\n\n- **Series:** ${nums.join(', ')}\n- **Pattern:** Step differences increase by **${d2[0] >= 0 ? `+${d2[0]}` : d2[0]}** each term (next step = +${fmtNum(nextDiff)})\n- **Next Number:** **${fmtNum(nextVal)}**`,
      suggestions: ['What comes next in 2, 4, 8, 16?'],
    };
  }

  // 3. Geometric progression
  if (nums.every(n => n !== 0)) {
    const ratios = [];
    for (let i = 1; i < nums.length; i++) ratios.push(nums[i] / nums[i - 1]);
    if (ratios.every(r => Math.abs(r - ratios[0]) < 1e-9)) {
      const nextVal = nums[nums.length - 1] * ratios[0];
      return {
        reply: `### Sequence Pattern Solver\n\n- **Series:** ${nums.join(', ')}\n- **Pattern:** Geometric multiplier of **x ${fmtNum(ratios[0])}**\n- **Next Number:** **${fmtNum(nextVal)}**`,
        suggestions: ['What comes next in 1, 1, 2, 3, 5, 8?'],
      };
    }
  }

  // 4. Fibonacci-like sum of previous two
  let isFib = true;
  for (let i = 2; i < nums.length; i++) {
    if (Math.abs(nums[i] - (nums[i - 1] + nums[i - 2])) > 1e-9) { isFib = false; break; }
  }
  if (isFib) {
    const nextVal = nums[nums.length - 1] + nums[nums.length - 2];
    return {
      reply: `### Sequence Pattern Solver\n\n- **Series:** ${nums.join(', ')}\n- **Pattern:** Fibonacci rule (each number equals the sum of the two before it)\n- **Next Number:** **${fmtNum(nextVal)}**`,
      suggestions: ['What comes next in 2, 3, 5, 7, 11?'],
    };
  }

  // 5. Prime sequence
  if (nums.every(n => Number.isInteger(n) && isPrimeNumber(n))) {
    let allConsecutive = true;
    for (let i = 0; i < nums.length - 1; i++) {
      let cand = nums[i] + 1;
      while (!isPrimeNumber(cand)) cand++;
      if (cand !== nums[i + 1]) { allConsecutive = false; break; }
    }
    if (allConsecutive) {
      let nxt = nums[nums.length - 1] + 1;
      while (!isPrimeNumber(nxt)) nxt++;
      return {
        reply: `### Sequence Pattern Solver\n\n- **Series:** ${nums.join(', ')}\n- **Pattern:** Consecutive prime numbers\n- **Next Number:** **${nxt}**`,
        suggestions: ['Is 97 a prime number?'],
      };
    }
  }

  return null;
}

function solveSyllogismOrConditional(msg) {
  const m = msg.toLowerCase().trim();

  // Pattern A: Universal instantiation / Barbara syllogism ("All A are B. All B are C. Are all A C?" / "All dogs are animals. Rex is a dog. Is Rex an animal?")
  const allMatches = [...m.matchAll(/\ball\s+([a-z]+)\s+are\s+([a-z]+)\b/g)].map(x => [x[1], x[2]]);
  if (allMatches.length >= 1) {
    const normPlural = (w) => w.replace(/s$/, '');
    const edges = allMatches.map(([a, b]) => [normPlural(a), normPlural(b)]);

    const reaches = (src, dst) => {
      const seen = new Set();
      const st = [src];
      while (st.length) {
        const cur = st.pop();
        if (cur === dst) return true;
        if (seen.has(cur)) continue;
        seen.add(cur);
        for (const [u, v] of edges) if (u === cur) st.push(v);
      }
      return false;
    };

    const inst = m.match(/\b([a-z]+)\s+is\s+(?:a|an)\s+([a-z]+)\b/);
    const qInst = m.match(/\bis\s+([a-z]+)\s+(?:a|an)\s+([a-z]+)\b/);
    if (inst && qInst && inst[1] === qInst[1]) {
      const cls = normPlural(inst[2]);
      const target = normPlural(qInst[2]);
      const ok = reaches(cls, target);
      const subjCap = inst[1][0].toUpperCase() + inst[1].slice(1);
      const art = /^[aeiou]/i.test(qInst[2]) ? 'an' : 'a';
      return {
        reply: `### Syllogism Deduction\n\n- **Rule:** Universal Instantiation\n- **Conclusion:** **${ok ? `Yes, ${subjCap} is ${art} ${qInst[2]}.` : `Cannot be concluded strictly from the stated premises.`}**`,
        suggestions: ['All A are B and all B are C. Are all A C?'],
      };
    }

    const qAll = m.match(/\b(?:are|is)\s+(?:all\s+)?([a-z]+)\s+(?:are\s+)?([a-z]+)\??\s*$/);
    if (qAll) {
      const src = normPlural(qAll[1]);
      const dst = normPlural(qAll[2]);
      const ok = reaches(src, dst);
      return {
        reply: `### Categorical Syllogism Analysis\n\n- **Premises:** ${allMatches.map(([a, b]) => `All ${a} are ${b}`).join('; ')}\n- **Conclusion:** **${ok ? `Yes, all ${qAll[1]} are ${qAll[2]} (valid transitive deduction).` : `No, this cannot be validly concluded (possible undistributed middle or missing link).`}**`,
        suggestions: ['If it rains, the road gets wet. It rained. Does the road get wet?'],
      };
    }
  }

  // Pattern B: Classic Modus Ponens / Modus Tollens ("If X, then Y. ...")
  const condMatch = m.match(/\bif\s+([^,.]+?)\s*(?:,|\bthen\b)\s*(?:then\s+)?([^.?!]+)[.?]\s*([^?]+)\??/);
  if (condMatch && !/\d+\s*(?:>|greater|taller|older|machine|km|day)/.test(m)) {
    const ant = condMatch[1].trim();
    const con = condMatch[2].trim();
    const rest = condMatch[3].trim();
    const normVerb = (s) => s.replace(/\b(?:does|did|is|are|the|a|an)\b/g, '').replace(/(?:s|ed|ing)\b/g, '').replace(/\s+/g, ' ').trim();
    const antCore = normVerb(ant);
    const conCore = normVerb(con);
    if (antCore.length >= 2 && conCore.length >= 2) {
      const hasNeg = /\b(not|no|never|didn't|doesn't|isn't)\b/.test(rest.split(/\b(?:does|is|then|will)\b/i)[0]);
      const statesAnt = rest.includes(antCore);
      const statesCon = rest.includes(conCore);
      if (statesAnt && !hasNeg) {
        return {
          reply: `### Propositional Deduction (Modus Ponens)\n\n- **Rule:** If \`${ant}\`, then \`${con}\`.\n- **Given Fact:** \`${ant}\` holds.\n- **Conclusion:** **Yes, "${con}" necessarily follows.**`,
          suggestions: ['True and (false or true)'],
        };
      }
      if (statesCon && hasNeg && !statesAnt) {
        return {
          reply: `### Propositional Deduction (Modus Tollens)\n\n- **Rule:** If \`${ant}\`, then \`${con}\`.\n- **Given Fact:** \`${con}\` does **not** hold.\n- **Conclusion:** **No, "${ant}" cannot be true.**`,
          suggestions: ['True and (false or true)'],
        };
      }
    }
  }

  return null;
}

function solveWordRatesAndCalendar(msg) {
  const m = msg.toLowerCase();

  // 1. Classic parallel rate trap ("5 machines take 5 minutes to make 5 widgets -> 100 machines for 100 widgets")
  const parallelTrap = m.match(/(\d+)\s+([a-z]+)\s+take\s+(\d+)\s+(minutes?|hours?|days?|seconds?)\s+to\s+(?:make|produce|build|complete|paint)\s+(\d+)\s+([a-z]+).*?(\d+)\s+\2.*?(\d+)\s+\6/i);
  if (parallelTrap) {
    const n1 = Number(parallelTrap[1]);
    const t1 = Number(parallelTrap[3]);
    const unit = parallelTrap[4];
    const items1 = Number(parallelTrap[5]);
    const n2 = Number(parallelTrap[7]);
    const items2 = Number(parallelTrap[8]);
    if (n1 > 0 && items1 > 0 && n2 > 0) {
      // Rate per worker = (items1 / n1) / t1 => time needed = items2 / (n2 * rate_per_worker)
      const timeNeeded = (items2 * n1 * t1) / (items1 * n2);
      return {
        reply: `### Rate & Parallel Work Logic\n\n- **Single-Unit Rate:** ${n1} ${parallelTrap[2]} make ${items1} ${parallelTrap[6]} in ${t1} ${unit}, so **1** takes **${fmtNum((n1 * t1) / items1)} ${unit}** per item.\n- **For ${n2} ${parallelTrap[2]} making ${items2} ${parallelTrap[6]} in parallel:** **${fmtNum(timeNeeded)} ${unit}**`,
        suggestions: ['If a car travels 120 km in 2 hours, what is its speed?'],
      };
    }
  }

  // 2. Speed / Distance / Time
  const speedQ = m.match(/travels?\s+(\d+(?:\.\d+)?)\s*(km|miles?|m)\s+in\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?).*?\bspeed\b/i);
  if (speedQ) {
    const dist = Number(speedQ[1]);
    const time = Number(speedQ[3]);
    if (time > 0) {
      return {
        reply: `### Speed Calculation\n\n- **Formula:** Speed = Distance / Time = ${dist} ${speedQ[2]} / ${time} ${speedQ[4]}\n- **Speed:** **${fmtNum(dist / time)} ${speedQ[2]} per ${speedQ[4].replace(/s$/, '')}**`,
        suggestions: ['What is 15% of 5 crore?'],
      };
    }
  }

  // 3. Direct proportionality ("if 3 pens cost 30, how much do 7 pens cost")
  const propMatch = m.match(/if\s+(\d+(?:\.\d+)?)\s+([a-z]+)\s+(?:cost|costs|weigh|weighs|hold|holds)\s+(?:₹|\$)?(\d+(?:\.\d+)?).*?(\d+(?:\.\d+)?)\s+\2/i);
  if (propMatch) {
    const q1 = Number(propMatch[1]);
    const total1 = Number(propMatch[3]);
    const q2 = Number(propMatch[4]);
    if (q1 > 0) {
      const unitRate = total1 / q1;
      return {
        reply: `### Unitary Method Calculation\n\n- **Unit Value:** ${fmtNum(total1)} / ${q1} = **${fmtNum(unitRate)} per ${propMatch[2].replace(/s$/, '')}**\n- **Total for ${q2} ${propMatch[2]}:** **${fmtNum(unitRate * q2)}**`,
        suggestions: ['If 5 machines take 5 minutes to make 5 widgets, how long do 100 machines take for 100 widgets?'],
      };
    }
  }

  // 4. Calendar / Day arithmetic ("Monday ... 10 days later", "3 days before Friday")
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const dayFound = m.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
  const offsetFound = m.match(/\b(\d+)\s+days?\b/i);
  if (dayFound && offsetFound && /\b(after|from now|later|before|ago|from)\b/i.test(m)) {
    const dayName = dayFound[1].toLowerCase();
    const n = Number(offsetFound[1]);
    const isBack = /\b(before|ago)\b/i.test(m);
    const idx = DAYS.indexOf(dayName);
    const delta = isBack ? -n : n;
    const target = DAYS[((idx + delta) % 7 + 7) % 7];
    const cap = target[0].toUpperCase() + target.slice(1);
    const startCap = dayName[0].toUpperCase() + dayName.slice(1);
    return {
      reply: `### Calendar Day Logic\n\n- **Starting Day:** ${startCap}\n- **Offset:** ${delta >= 0 ? `+${n}` : `-${n}`} days (${delta >= 0 ? '+' : '-'}${n % 7} mod 7)\n- **Resulting Day:** **${cap}**`,
      suggestions: ['Is 2024 a leap year?'],
    };
  }

  const nextPrevDay = m.match(/\bwhat\s+day\s+(?:comes|is)\s+(after|before)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
  if (nextPrevDay) {
    const idx = DAYS.indexOf(nextPrevDay[2].toLowerCase());
    const step = nextPrevDay[1].toLowerCase() === 'before' ? -1 : 1;
    const res = DAYS[(idx + step + 7) % 7];
    return {
      reply: `### Calendar Logic\n\n- **Day ${nextPrevDay[1].toLowerCase()} ${nextPrevDay[2]}:** **${res[0].toUpperCase() + res.slice(1)}**`,
      suggestions: ['If today is Monday, what day is 10 days later?'],
    };
  }

  return null;
}

export function trySolveGeneralArithmeticOrLogic(msg) {
  return (
    evalBooleanLogic(msg) ||
    solveOrderingChain(msg) ||
    solveSyllogismOrConditional(msg) ||
    solveSequence(msg) ||
    solveWordRatesAndCalendar(msg) ||
    trySolveArithmetic(msg)
  );
}
