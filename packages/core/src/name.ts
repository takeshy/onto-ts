import { InputError } from "./language.ts";
const LOCAL_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

export function assertName(value: unknown): string {
  if (typeof value === "string" && LOCAL_NAME_RE.test(value)) {
    return value;
  }
  throw new InputError(`名前は英数字・_・- からなる文字列で、先頭の - は使えません: ${JSON.stringify(value)}`, `Invalid name ${JSON.stringify(value)}. Use letters, digits, _ and - without a leading hyphen.`);
}

export function pairKey(a: string, b: string): string {
  return a <= b ? `${a}\0${b}` : `${b}\0${a}`;
}

export function sortedPair(a: string, b: string): readonly [string, string] {
  return a <= b ? [a, b] : [b, a];
}
