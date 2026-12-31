export type TokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'fn'
  | 'type'
  | 'operator';

export interface CodeToken {
  kind: TokenKind;
  text: string;
}

const JS_KEYWORDS = new Set([
  'import', 'export', 'from', 'as', 'default', 'const', 'let', 'var', 'function',
  'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break',
  'continue', 'try', 'catch', 'finally', 'throw', 'new', 'class', 'extends',
  'implements', 'interface', 'type', 'enum', 'async', 'await', 'of', 'in',
  'typeof', 'instanceof', 'void', 'null', 'undefined', 'true', 'false', 'this',
  'super', 'readonly', 'private', 'public', 'protected', 'static', 'yield',
]);

const PY_KEYWORDS = new Set([
  'def', 'class', 'import', 'from', 'as', 'return', 'if', 'elif', 'else', 'for',
  'while', 'try', 'except', 'finally', 'raise', 'with', 'pass', 'break',
  'continue', 'and', 'or', 'not', 'in', 'is', 'None', 'True', 'False', 'lambda',
  'yield', 'async', 'await', 'global', 'nonlocal', 'assert', 'del',
]);

const GO_KEYWORDS = new Set([
  'package', 'import', 'func', 'var', 'const', 'type', 'struct', 'interface',
  'map', 'chan', 'return', 'if', 'else', 'for', 'range', 'switch', 'case',
  'default', 'defer', 'go', 'select', 'break', 'continue', 'nil', 'true', 'false',
]);

const RS_KEYWORDS = new Set([
  'fn', 'let', 'mut', 'pub', 'use', 'mod', 'struct', 'enum', 'impl', 'trait',
  'match', 'if', 'else', 'for', 'while', 'loop', 'return', 'where', 'async',
  'await', 'move', 'ref', 'self', 'Self', 'true', 'false', 'Some', 'None', 'Ok', 'Err',
]);

function getKeywords(language: string): Set<string> {
  switch (language.toLowerCase()) {
    case 'python':
    case 'py':
      return PY_KEYWORDS;
    case 'go':
      return GO_KEYWORDS;
    case 'rust':
    case 'rs':
      return RS_KEYWORDS;
    default:
      return JS_KEYWORDS;
  }
}

/**
 * Pure line-by-line syntax tokenizer returning safe typed tokens (no HTML strings).
 */
export function tokenizeLine(line: string, language = 'typescript'): CodeToken[] {
  const lang = language.toLowerCase();
  const keywords = getKeywords(lang);
  const tokens: CodeToken[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];
    const next = line[i + 1];

    // Comments
    if ((lang === 'python' || lang === 'bash' || lang === 'yaml') && ch === '#') {
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }
    if (ch === '/' && next === '/') {
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }
    if (ch === '/' && next === '*') {
      const end = line.indexOf('*/', i + 2);
      const stop = end === -1 ? line.length : end + 2;
      tokens.push({ kind: 'comment', text: line.slice(i, stop) });
      i = stop;
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      tokens.push({ kind: 'string', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9a-fA-FxXoObB._]/.test(line[j])) j += 1;
      tokens.push({ kind: 'number', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j += 1;
      const word = line.slice(i, j);
      if (keywords.has(word)) {
        tokens.push({ kind: 'keyword', text: word });
      } else if (line[j] === '(') {
        tokens.push({ kind: 'fn', text: word });
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && word.length > 1) {
        tokens.push({ kind: 'type', text: word });
      } else {
        tokens.push({ kind: 'plain', text: word });
      }
      i = j;
      continue;
    }

    // Operators & punctuation
    if (/[=+\-*/<>!&|?:;.,(){}[\]]/.test(ch)) {
      tokens.push({ kind: 'operator', text: ch });
      i += 1;
      continue;
    }

    // Whitespace or other characters
    let j = i + 1;
    while (j < line.length && /[\s]/.test(line[j])) j += 1;
    tokens.push({ kind: 'plain', text: line.slice(i, j) });
    i = j;
  }

  return tokens;
}

export function tokenColorClass(kind: TokenKind): string {
  switch (kind) {
    case 'keyword':
      return 'text-[#e6a829]';
    case 'string':
      return 'text-[#7fd3a6]';
    case 'comment':
      return 'text-[#878073] italic';
    case 'number':
      return 'text-[#f0b978]';
    case 'fn':
      return 'text-[#6ea5df]';
    case 'type':
      return 'text-[#d9d0bd]';
    case 'operator':
      return 'text-[#a69f90]';
    default:
      return 'text-[#f3ecdc]';
  }
}
