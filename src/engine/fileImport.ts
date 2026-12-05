import JSZip from 'jszip';
import { parseSrtContent } from './scriptEngine';

/**
 * Imports narration scripts from .txt, .md, .srt, or .docx files cleanly.
 */
export async function parseImportedScriptFile(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'docx') {
    const buffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const docXml = zip.file('word/document.xml');
    if (!docXml) {
      throw new Error('Invalid DOCX archive: missing word/document.xml.');
    }
    const xmlStr = await docXml.async('string');
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = Array.from(doc.getElementsByTagName('w:p'));
    const lines = paragraphs
      .map((p) => {
        const texts = Array.from(p.getElementsByTagName('w:t')).map((t) => t.textContent ?? '');
        return texts.join('').trim();
      })
      .filter(Boolean);
    return lines.join('\n\n');
  }

  const text = await file.text();
  if (ext === 'srt') {
    return parseSrtContent(text);
  }
  return text;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
