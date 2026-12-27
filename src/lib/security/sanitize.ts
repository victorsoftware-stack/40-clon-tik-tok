/**
 * Input sanitization & content parsing utilities (OWASP XSS & Injection defense).
 * Strips dangerous HTML tags, control bytes, script vectors, and extracts #hashtags / @mentions safely.
 */

const CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SCRIPT_STYLE_BLOCK_REGEX = /<(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\/\1>/gi;
const ANY_HTML_TAG_REGEX = /<\/?[a-zA-Z][^>]*>/g;
const DANGEROUS_PROTOCOL_REGEX = /\b(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi;

export function sanitizeText(input: string, maxLength = 2000): string {
  if (!input) return '';
  const cleaned = input
    .replace(CONTROL_CHARS_REGEX, '')
    .replace(SCRIPT_STYLE_BLOCK_REGEX, '')
    .replace(ANY_HTML_TAG_REGEX, '')
    .replace(DANGEROUS_PROTOCOL_REGEX, '')
    .trim();

  return cleaned.slice(0, maxLength);
}

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 30);
}

/**
 * Extracts unique lowercase hashtags (without leading '#') from caption text.
 * Supports Unicode letters/accents (Spanish & English) and numbers.
 */
export function extractHashtags(text: string): string[] {
  if (!text) return [];
  const matches = text.matchAll(/(?:^|[\s.,!?;:()[\]])#([\p{L}\p{N}_]{2,40})/gu);
  const seen = new Set<string>();
  for (const match of matches) {
    const tag = match[1]?.toLowerCase().trim();
    if (tag && seen.size < 15) {
      seen.add(tag);
    }
  }
  return Array.from(seen);
}

/**
 * Extracts unique @mentions (lowercase usernames without '@') from text.
 */
export function extractMentions(text: string): string[] {
  if (!text) return [];
  const matches = text.matchAll(/(?:^|[\s.,!?;:()[\]])@([a-zA-Z0-9_.]{3,30})/g);
  const seen = new Set<string>();
  for (const match of matches) {
    const username = match[1]?.toLowerCase().trim();
    if (username && seen.size < 10) {
      seen.add(username);
    }
  }
  return Array.from(seen);
}
