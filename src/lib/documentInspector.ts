/**
 * Server-Authoritative Document & Image Inspector
 *
 * Requirements:
 * - Validate binary structure and headers (magic bytes)
 * - Detect and reject encrypted/password-protected PDFs
 * - Reject malformed or truncated PDFs
 * - Extract authoritative PDF page counts (never trust client claims)
 * - Enforce maximum upload size and page count limits
 * - Verify image content and enforce explicit 1-page-per-image print semantics
 * - Compute cryptographic SHA-256 checksums
 */

import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFString, PDFHexString } from 'pdf-lib';
import { verifyFileSignature } from './security';

export interface DocumentInspectionResult {
  isValid: boolean;
  error?: string;
  code?:
    | 'DANGEROUS_PDF_ACTION'
    | 'ENCRYPTED_PDF'
    | 'CORRUPT_PDF'
    | 'PAGE_LIMIT_EXCEEDED'
    | 'UNSUPPORTED_FORMAT'
    | 'FILE_TOO_LARGE'
    | 'INVALID_CONTENT';
  mimeType?: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  pageCount?: number;
  pageCountSource?: 'pdf-lib' | 'heuristic' | 'image-single-page';
  sizeBytes?: number;
  sha256?: string;
  isEncrypted?: boolean;
  detectedActiveFeatures?: string[];
  malwareScanned?: false;
  scanStatus?: 'STRUCTURAL_VALIDATION_ONLY';
}

export const MAX_ALLOWED_PAGES = 500;
export const MAX_DOCUMENT_SIZE_BYTES = 50 * 1024 * 1024; // 50MB

const DANGEROUS_PDF_NAME_TOKENS = [
  'JavaScript',
  'JS',
  'Launch',
  'OpenAction',
  'AA',
  'RichMedia',
  'EmbeddedFile',
  'EmbeddedFiles',
  'Filespec',
  'SubmitForm',
  'ImportData',
  'GoToR',
  'GoToE',
  'XFA'
] as const;

const DANGEROUS_PDF_RAW_PATTERNS: Array<{ token: string; regex: RegExp }> = [
  { token: '/JavaScript', regex: /\/JavaScript(?![A-Za-z0-9_])/ },
  { token: '/JS', regex: /\/JS(?![A-Za-z0-9_])/ },
  { token: '/Launch', regex: /\/Launch(?![A-Za-z0-9_])/ },
  { token: '/OpenAction', regex: /\/OpenAction(?![A-Za-z0-9_])/ },
  { token: '/AA', regex: /\/AA(?![A-Za-z0-9_])/ },
  { token: '/RichMedia', regex: /\/RichMedia(?![A-Za-z0-9_])/ },
  { token: '/EmbeddedFile', regex: /\/EmbeddedFile(?:s)?(?![A-Za-z0-9_])/ },
  { token: '/Filespec', regex: /\/Filespec(?![A-Za-z0-9_])/ },
  { token: '/SubmitForm', regex: /\/SubmitForm(?![A-Za-z0-9_])/ },
  { token: '/ImportData', regex: /\/ImportData(?![A-Za-z0-9_])/ },
  { token: '/GoToR', regex: /\/GoToR(?![A-Za-z0-9_])/ },
  { token: '/GoToE', regex: /\/GoToE(?![A-Za-z0-9_])/ },
  { token: '/XFA', regex: /\/XFA(?![A-Za-z0-9_])/ },
  { token: 'unsafe:/URI', regex: /\/URI\s*\(\s*(?:javascript|file|cmd|powershell|vbscript|data):/i }
];

/**
 * Scans raw or decompressed PDF text for active/executable PDF actions and embedded payloads.
 */
export function detectDangerousPdfTokens(text: string): string[] {
  const hits: string[] = [];
  for (const { token, regex } of DANGEROUS_PDF_RAW_PATTERNS) {
    if (regex.test(text)) {
      hits.push(token);
    }
  }
  return hits;
}

/**
 * Walks parsed pdf-lib indirect objects (catalog, pages, annotations, actions) to catch
 * active PDF actions even when encoded inside compressed object streams (/ObjStm).
 */
function detectDangerousPdfFeaturesFromDocument(pdfDoc: PDFDocument): string[] {
  const hits = new Set<string>();
  const dangerousKeys = new Set<string>(DANGEROUS_PDF_NAME_TOKENS);
  try {
    const context = (pdfDoc as any).context;
    const indirectObjects: Iterable<[any, any]> = context?.enumerateIndirectObjects?.() || [];
    const visited = new Set<any>();

    const inspectValue = (val: any, depth: number) => {
      if (!val || depth > 12) return;
      if (typeof val === 'object') {
        if (visited.has(val)) return;
        visited.add(val);
      }

      if (val instanceof PDFName) {
        const decoded = val.decodeText().replace(/^\//, '');
        if (dangerousKeys.has(decoded)) {
          hits.add(`/${decoded}`);
        }
        return;
      }

      if (val instanceof PDFDict) {
        const entries = val.entries();
        for (const [k, v] of entries) {
          const keyName = k instanceof PDFName ? k.decodeText().replace(/^\//, '') : String(k).replace(/^\//, '');
          if (dangerousKeys.has(keyName)) {
            hits.add(`/${keyName}`);
          }
          if (keyName === 'S' && v instanceof PDFName) {
            const actionType = v.decodeText().replace(/^\//, '');
            if (dangerousKeys.has(actionType)) {
              hits.add(`/${actionType}`);
            }
          }
          if (keyName === 'URI' && (v instanceof PDFString || v instanceof PDFHexString)) {
            const uriStr = v.decodeText().trim().toLowerCase();
            if (/^(javascript|file|cmd|powershell|vbscript|data):/.test(uriStr)) {
              hits.add('unsafe:/URI');
            }
          }
          inspectValue(v, depth + 1);
        }
        return;
      }

      if (val instanceof PDFArray) {
        for (let i = 0; i < val.size(); i++) {
          inspectValue(val.get(i), depth + 1);
        }
      }
    };

    for (const [, obj] of indirectObjects) {
      inspectValue(obj, 0);
      if (hits.size >= 5) break;
    }
  } catch {
    // Non-fatal fallback; raw + decompressed scan still applies
  }
  return Array.from(hits);
}

/**
 * Inspects a PDF buffer synchronously to extract verified page count and structural integrity.
 */
export function inspectPdf(buffer: Buffer): {
  isValid: boolean;
  pageCount?: number;
  error?: string;
  code?: DocumentInspectionResult['code'];
  isEncrypted?: boolean;
  detectedActiveFeatures?: string[];
} {
  if (buffer.length < 32) {
    return {
      isValid: false,
      code: 'CORRUPT_PDF',
      error: 'PDF file is truncated or too small to be a valid document.'
    };
  }

  // 1. Validate %PDF- header within the first 1024 bytes
  const headerSlice = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
  const headerMatch = headerSlice.match(/%PDF-(\d+\.\d+)/);
  if (!headerMatch) {
    return { isValid: false, code: 'CORRUPT_PDF', error: 'Malformed PDF: Missing %PDF- header.' };
  }

  // 2. Validate %%EOF marker within the last 4096 bytes
  const tailLength = Math.min(4096, buffer.length);
  const tailSlice = buffer.subarray(buffer.length - tailLength).toString('latin1');
  if (!tailSlice.includes('%%EOF')) {
    return {
      isValid: false,
      code: 'CORRUPT_PDF',
      error: 'Malformed PDF: Missing %%EOF terminal marker (file may be truncated).'
    };
  }

  const contentStr = buffer.toString('latin1');

  // 3. Detect Encryption (/Encrypt dictionary)
  if (/\/Encrypt\s+(\d+\s+\d+\s+R|<<)/.test(contentStr)) {
    return {
      isValid: false,
      code: 'ENCRYPTED_PDF',
      isEncrypted: true,
      error: 'Password-protected or encrypted PDF documents cannot be processed. Please provide an unencrypted PDF.'
    };
  }

  // 4. Reject dangerous active PDF actions in raw content
  const rawDangerous = detectDangerousPdfTokens(contentStr);
  if (rawDangerous.length > 0) {
    return {
      isValid: false,
      code: 'DANGEROUS_PDF_ACTION',
      detectedActiveFeatures: rawDangerous,
      error: `PDF contains active or scriptable features (${rawDangerous.join(', ')}) that are not permitted for automated printing.`
    };
  }

  // 5. Extract Page Count
  let detectedCount: number | null = null;

  for (const m of contentStr.matchAll(/\/Type\s*\/Pages\b[\s\S]*?\/Count\s+(\d+)/g)) {
    const n = parseInt(m[1], 10);
    if (!isNaN(n) && n > 0) {
      detectedCount = detectedCount === null ? n : Math.max(detectedCount, n);
    }
  }

  if (detectedCount === null) {
    for (const m of contentStr.matchAll(/\/Count\s+(\d+)[\s\S]*?\/Type\s*\/Pages\b/g)) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > 0) {
        detectedCount = detectedCount === null ? n : Math.max(detectedCount, n);
      }
    }
  }

  if (detectedCount === null || detectedCount === 0) {
    let leafCount = 0;
    for (const _ of contentStr.matchAll(/\/Type\s*\/Page\b(?!\s*s)/g)) {
      leafCount++;
    }
    if (leafCount > 0) {
      detectedCount = leafCount;
    }
  }

  // Inspect compressed object streams (/ObjStm) and FlateDecode streams for both page counts and hidden actions
  let maxStreamCount: number | null = null;
  let leafCountInStreams = 0;
  let searchPos = 0;
  const maxDecompressedBytes = MAX_DOCUMENT_SIZE_BYTES;
  let totalDecompressedBytes = 0;

  while (searchPos < buffer.length) {
    const streamMarker = Buffer.from('stream');
    const streamIdx = buffer.indexOf(streamMarker, searchPos);
    if (streamIdx === -1) break;

    let dataStart = streamIdx + 6;
    if (dataStart < buffer.length && buffer[dataStart] === 0x0d) dataStart++;
    if (dataStart < buffer.length && buffer[dataStart] === 0x0a) dataStart++;

    const endstreamMarker = Buffer.from('endstream');
    const endstreamIdx = buffer.indexOf(endstreamMarker, dataStart);
    if (endstreamIdx === -1) break;

    let dataEnd = endstreamIdx;
    while (dataEnd > dataStart && (buffer[dataEnd - 1] === 0x0a || buffer[dataEnd - 1] === 0x0d)) {
      dataEnd--;
    }

    if (dataEnd > dataStart) {
      const streamSlice = buffer.subarray(dataStart, dataEnd);
      let decompressed: Buffer | null = null;
      try {
        decompressed = zlib.inflateSync(streamSlice, { maxOutputLength: 20 * 1024 * 1024 });
      } catch {
        try {
          decompressed = zlib.inflateRawSync(streamSlice, { maxOutputLength: 20 * 1024 * 1024 });
        } catch {
          // Not a deflate stream
        }
      }

      if (decompressed) {
        totalDecompressedBytes += decompressed.length;
        if (totalDecompressedBytes > maxDecompressedBytes) {
          return { isValid: false, code: 'CORRUPT_PDF', error: 'PDF decompressed streams exceed safe memory ceiling.' };
        }
        const decompStr = decompressed.toString('latin1');
        const streamDangerous = detectDangerousPdfTokens(decompStr);
        if (streamDangerous.length > 0) {
          return {
            isValid: false,
            code: 'DANGEROUS_PDF_ACTION',
            detectedActiveFeatures: streamDangerous,
            error: `PDF contains compressed active or scriptable features (${streamDangerous.join(', ')}) that are not permitted.`
          };
        }

        if (detectedCount === null || detectedCount === 0) {
          const sPagesMatches = Array.from(decompStr.matchAll(/\/Type\s*\/Pages\b[\s\S]*?\/Count\s+(\d+)/g));
          for (const m of sPagesMatches) {
            const n = parseInt(m[1], 10);
            if (!isNaN(n) && n > 0) {
              maxStreamCount = maxStreamCount === null ? n : Math.max(maxStreamCount, n);
            }
          }

          const sRevMatches = Array.from(decompStr.matchAll(/\/Count\s+(\d+)[\s\S]*?\/Type\s*\/Pages\b/g));
          for (const m of sRevMatches) {
            const n = parseInt(m[1], 10);
            if (!isNaN(n) && n > 0) {
              maxStreamCount = maxStreamCount === null ? n : Math.max(maxStreamCount, n);
            }
          }

          const sLeafMatches = Array.from(decompStr.matchAll(/\/Type\s*\/Page\b(?!\s*s)/g));
          leafCountInStreams += sLeafMatches.length;
        }
      }
    }

    searchPos = endstreamIdx + 9;
  }

  if (detectedCount === null || detectedCount === 0) {
    if (maxStreamCount !== null && maxStreamCount > 0) {
      detectedCount = maxStreamCount;
    } else if (leafCountInStreams > 0) {
      detectedCount = leafCountInStreams;
    }
  }

  if (detectedCount === null || detectedCount <= 0) {
    return { isValid: false, code: 'CORRUPT_PDF', error: 'Malformed PDF: Could not determine valid page count.' };
  }

  if (detectedCount > MAX_ALLOWED_PAGES) {
    return {
      isValid: false,
      code: 'PAGE_LIMIT_EXCEEDED',
      error: `PDF exceeds maximum allowed page ceiling of ${MAX_ALLOWED_PAGES} pages (document has ${detectedCount} pages).`
    };
  }

  return { isValid: true, pageCount: detectedCount, isEncrypted: false };
}

/**
 * Authoritative async PDF parser backed by `pdf-lib` with structural validation,
 * exact page-tree counting, encryption rejection, and dangerous active action rejection.
 */
export async function inspectPdfWithPdfLib(buffer: Buffer): Promise<{
  isValid: boolean;
  pageCount?: number;
  pageCountSource?: 'pdf-lib' | 'heuristic';
  error?: string;
  code?: DocumentInspectionResult['code'];
  isEncrypted?: boolean;
  detectedActiveFeatures?: string[];
}> {
  if (buffer.length < 32) {
    return {
      isValid: false,
      code: 'CORRUPT_PDF',
      error: 'PDF file is truncated or too small to be a valid document.'
    };
  }

  const headerSlice = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
  if (!/%PDF-(\d+\.\d+)/.test(headerSlice)) {
    return { isValid: false, code: 'CORRUPT_PDF', error: 'Malformed PDF: Missing %PDF- header.' };
  }

  const tailSlice = buffer.subarray(Math.max(0, buffer.length - 4096)).toString('latin1');
  if (!tailSlice.includes('%%EOF')) {
    return {
      isValid: false,
      code: 'CORRUPT_PDF',
      error: 'Malformed PDF: Missing %%EOF terminal marker (file may be truncated).'
    };
  }

  const contentStr = buffer.toString('latin1');
  if (/\/Encrypt\s+(\d+\s+\d+\s+R|<<)/.test(contentStr)) {
    return {
      isValid: false,
      code: 'ENCRYPTED_PDF',
      isEncrypted: true,
      error: 'Password-protected or encrypted PDF documents cannot be processed. Please provide an unencrypted PDF.'
    };
  }

  const rawDangerous = detectDangerousPdfTokens(contentStr);
  if (rawDangerous.length > 0) {
    return {
      isValid: false,
      code: 'DANGEROUS_PDF_ACTION',
      detectedActiveFeatures: rawDangerous,
      error: `PDF contains active or scriptable features (${rawDangerous.join(', ')}) that are not permitted for automated printing.`
    };
  }

  // Parse using pdf-lib for authoritative page count & object-graph inspection
  try {
    const pdfDoc = await PDFDocument.load(buffer, {
      ignoreEncryption: false,
      updateMetadata: false,
      throwOnInvalidObject: false
    });

    const graphDangerous = detectDangerousPdfFeaturesFromDocument(pdfDoc);
    if (graphDangerous.length > 0) {
      return {
        isValid: false,
        code: 'DANGEROUS_PDF_ACTION',
        detectedActiveFeatures: graphDangerous,
        error: `PDF contains active or scriptable features (${graphDangerous.join(', ')}) that are not permitted for automated printing.`
      };
    }

    const pageCount = pdfDoc.getPageCount();
    if (!Number.isInteger(pageCount) || pageCount <= 0) {
      return {
        isValid: false,
        code: 'CORRUPT_PDF',
        error: 'Malformed PDF: Document contains zero printable pages.'
      };
    }

    if (pageCount > MAX_ALLOWED_PAGES) {
      return {
        isValid: false,
        code: 'PAGE_LIMIT_EXCEEDED',
        error: `PDF exceeds maximum allowed page ceiling of ${MAX_ALLOWED_PAGES} pages (document has ${pageCount} pages).`
      };
    }

    return {
      isValid: true,
      pageCount,
      pageCountSource: 'pdf-lib',
      isEncrypted: false
    };
  } catch (err: any) {
    const errMsg = String(err?.message || '');
    if (/encrypt|password/i.test(errMsg)) {
      return {
        isValid: false,
        code: 'ENCRYPTED_PDF',
        isEncrypted: true,
        error: 'Password-protected or encrypted PDF documents cannot be processed. Please provide an unencrypted PDF.'
      };
    }

    // Some minimal/hand-crafted PDFs used in legacy printers omit xref tables that pdf-lib strictly requires;
    // only accept via fallback if structural heuristic check passes cleanly AND contains valid PDF object markers.
    const hasPdfObjects = /\b\d+\s+\d+\s+obj\b/.test(contentStr) && /\bendobj\b/.test(contentStr);
    if (hasPdfObjects) {
      const heuristic = inspectPdf(buffer);
      if (heuristic.isValid && heuristic.pageCount && heuristic.pageCount > 0) {
        return {
          isValid: true,
          pageCount: heuristic.pageCount,
          pageCountSource: 'heuristic',
          isEncrypted: false
        };
      }
      if (heuristic.code === 'DANGEROUS_PDF_ACTION' || heuristic.code === 'ENCRYPTED_PDF' || heuristic.code === 'PAGE_LIMIT_EXCEEDED') {
        return heuristic;
      }
    }

    return {
      isValid: false,
      code: 'CORRUPT_PDF',
      error: 'Unable to parse PDF structure. The file appears damaged or corrupted.'
    };
  }
}

/**
 * Inspects image buffer integrity (JPEG, PNG, WEBP).
 * Explicit rule: Every validated image corresponds to exactly 1 printed page.
 */
export function inspectImage(
  buffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
): { isValid: boolean; error?: string; pageCount: number } {
  if (buffer.length < 16) {
    return { isValid: false, error: 'Image file is too small or truncated.', pageCount: 0 };
  }

  if (mimeType === 'image/png') {
    if (buffer.length < 24) {
      return { isValid: false, error: 'Malformed PNG: File is truncated.', pageCount: 0 };
    }
    const chunkType = buffer.subarray(12, 16).toString('ascii');
    if (chunkType !== 'IHDR') {
      return { isValid: false, error: 'Malformed PNG: Missing IHDR chunk header.', pageCount: 0 };
    }
  } else if (mimeType === 'image/jpeg') {
    if (buffer[0] !== 0xFF || buffer[1] !== 0xD8) {
      return { isValid: false, error: 'Malformed JPEG: Invalid SOI marker.', pageCount: 0 };
    }
    const hasEoi = buffer[buffer.length - 2] === 0xFF && buffer[buffer.length - 1] === 0xD9;
    if (!hasEoi && buffer.length < 64) {
      return { isValid: false, error: 'Malformed JPEG: Missing valid EOI terminal marker.', pageCount: 0 };
    }
  } else if (mimeType === 'image/webp') {
    if (buffer.length < 16) {
      return { isValid: false, error: 'Malformed WEBP: File truncated.', pageCount: 0 };
    }
    const riff = buffer.subarray(0, 4).toString('ascii');
    const webp = buffer.subarray(8, 12).toString('ascii');
    if (riff !== 'RIFF' || webp !== 'WEBP') {
      return { isValid: false, error: 'Malformed WEBP: Invalid RIFF/WEBP container format.', pageCount: 0 };
    }
  }

  return { isValid: true, pageCount: 1 };
}

/**
 * Synchronous document inspector (preserved for backwards compatibility).
 */
export function inspectDocument(
  buffer: Buffer,
  declaredFilename?: string
): DocumentInspectionResult {
  if (!buffer || buffer.length === 0) {
    return { isValid: false, code: 'INVALID_CONTENT', error: 'Uploaded file is empty (0 bytes).' };
  }

  if (buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
    return {
      isValid: false,
      code: 'FILE_TOO_LARGE',
      error: `File size (${(buffer.length / (1024 * 1024)).toFixed(1)}MB) exceeds maximum allowed limit of ${MAX_DOCUMENT_SIZE_BYTES / (1024 * 1024)}MB.`
    };
  }

  const sig = verifyFileSignature(buffer);
  if (!sig.isValid || !sig.mimeType) {
    return {
      isValid: false,
      code: 'UNSUPPORTED_FORMAT',
      error: 'File contents do not match genuine document or image binary signatures (only PDF, JPEG, PNG, WEBP are accepted).'
    };
  }

  const mime = sig.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  if (mime === 'application/pdf') {
    const pdfResult = inspectPdf(buffer);
    if (!pdfResult.isValid) {
      return {
        isValid: false,
        code: pdfResult.code || 'CORRUPT_PDF',
        error: pdfResult.error,
        isEncrypted: pdfResult.isEncrypted,
        detectedActiveFeatures: pdfResult.detectedActiveFeatures,
        mimeType: mime,
        sizeBytes: buffer.length,
        sha256
      };
    }
    return {
      isValid: true,
      mimeType: mime,
      pageCount: pdfResult.pageCount,
      pageCountSource: 'heuristic',
      sizeBytes: buffer.length,
      sha256,
      malwareScanned: false,
      scanStatus: 'STRUCTURAL_VALIDATION_ONLY'
    };
  } else {
    const imgResult = inspectImage(buffer, mime);
    if (!imgResult.isValid) {
      return {
        isValid: false,
        code: 'INVALID_CONTENT',
        error: imgResult.error,
        mimeType: mime,
        sizeBytes: buffer.length,
        sha256
      };
    }
    return {
      isValid: true,
      mimeType: mime,
      pageCount: imgResult.pageCount,
      pageCountSource: 'image-single-page',
      sizeBytes: buffer.length,
      sha256,
      malwareScanned: false,
      scanStatus: 'STRUCTURAL_VALIDATION_ONLY'
    };
  }
}

/**
 * Authoritative async server-side document inspector (uses pdf-lib for PDFs).
 * Preferred for all upload and print-staging endpoints.
 */
export async function inspectDocumentAsync(
  buffer: Buffer,
  declaredFilename?: string
): Promise<DocumentInspectionResult> {
  if (!buffer || buffer.length === 0) {
    return { isValid: false, code: 'INVALID_CONTENT', error: 'Uploaded file is empty (0 bytes).' };
  }

  if (buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
    return {
      isValid: false,
      code: 'FILE_TOO_LARGE',
      error: `File size (${(buffer.length / (1024 * 1024)).toFixed(1)}MB) exceeds maximum allowed limit of ${MAX_DOCUMENT_SIZE_BYTES / (1024 * 1024)}MB.`
    };
  }

  const sig = verifyFileSignature(buffer);
  if (!sig.isValid || !sig.mimeType) {
    return {
      isValid: false,
      code: 'UNSUPPORTED_FORMAT',
      error: 'File contents do not match genuine document or image binary signatures (only PDF, JPEG, PNG, WEBP are accepted).'
    };
  }

  const mime = sig.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  if (mime === 'application/pdf') {
    const pdfResult = await inspectPdfWithPdfLib(buffer);
    if (!pdfResult.isValid) {
      return {
        isValid: false,
        code: pdfResult.code || 'CORRUPT_PDF',
        error: pdfResult.error,
        isEncrypted: pdfResult.isEncrypted,
        detectedActiveFeatures: pdfResult.detectedActiveFeatures,
        mimeType: mime,
        sizeBytes: buffer.length,
        sha256
      };
    }
    return {
      isValid: true,
      mimeType: mime,
      pageCount: pdfResult.pageCount,
      pageCountSource: pdfResult.pageCountSource || 'pdf-lib',
      sizeBytes: buffer.length,
      sha256,
      malwareScanned: false,
      scanStatus: 'STRUCTURAL_VALIDATION_ONLY'
    };
  }

  const imgResult = inspectImage(buffer, mime);
  if (!imgResult.isValid) {
    return {
      isValid: false,
      code: 'INVALID_CONTENT',
      error: imgResult.error,
      mimeType: mime,
      sizeBytes: buffer.length,
      sha256
    };
  }
  return {
    isValid: true,
    mimeType: mime,
    pageCount: imgResult.pageCount,
    pageCountSource: 'image-single-page',
    sizeBytes: buffer.length,
    sha256,
    malwareScanned: false,
    scanStatus: 'STRUCTURAL_VALIDATION_ONLY'
  };
}


