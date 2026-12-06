import { parseRows, parseText, type EnquiryItem } from '@/domain/enquiryParse';

const isImage = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name);

/** Read Excel/CSV files and photos/screenshots into enquiry lines, keeping the customer's exact wording. */
export async function extractItems(files: File[], onStatus: (s: string) => void): Promise<EnquiryItem[]> {
  const all: EnquiryItem[] = [];
  for (const f of files.filter((x) => !isImage(x))) {
    onStatus(`Reading ${f.name}…`);
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
    for (const sn of wb.SheetNames) all.push(...parseRows(XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sn], { header: 1, blankrows: false, defval: '' })));
  }
  const images = files.filter(isImage);
  if (images.length) {
    const { createWorker } = await import('tesseract.js');
    let i = 0;
    // The reader and its English language file are served from /ocr (no outside download).
    const worker = await createWorker('eng', 1, {
      workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', gzip: true,
      logger: (m) => onStatus(m.status === 'recognizing text' ? `Reading image ${i + 1}/${images.length}… ${Math.round(m.progress * 100)}%` : 'Loading text reader…'),
    });
    try {
      for (; i < images.length; i++) all.push(...parseText((await worker.recognize(images[i])).data.text));
    } finally { await worker.terminate(); }
  }
  return all;
}
