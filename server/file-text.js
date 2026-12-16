import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';

/**
 * Проверяет сигнатуру файла, чтобы не полагаться только на расширение.
 */
export function detectFileKind(buffer, filename = '') {
  const ext = (filename.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
    return { kind: 'docx', ext };
  }
  const head = buffer.slice(0, 5).toString('latin1');
  if (head.startsWith('%PDF')) {
    return { kind: 'pdf', ext };
  }
  return { kind: null, ext };
}

export function normalizeExtractedText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .trim();
}

export async function extractDocxText(buffer) {
  const result = await mammoth.extractRawText({ buffer });
  return normalizeExtractedText(result.value);
}

export async function extractPdfText(buffer) {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    const text = String(result.text || '').replace(/-- \d+ of \d+ --/g, '');
    return normalizeExtractedText(text);
  } finally {
    try {
      await parser.destroy();
    } catch {
      // ignore
    }
  }
}

export async function extractTextFromFile(buffer, filename) {
  const { kind } = detectFileKind(buffer, filename);
  if (kind === 'docx') return extractDocxText(buffer);
  if (kind === 'pdf') return extractPdfText(buffer);
  const err = new Error('Поддерживаются только файлы docx и pdf');
  err.code = 'UNSUPPORTED_FORMAT';
  throw err;
}
