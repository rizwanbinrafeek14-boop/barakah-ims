import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Combine, FilePen, FileImage, FileStack, Images, Minimize2, ScanText, Scissors, ShieldCheck, type LucideIcon } from 'lucide-react';
import { Button, Card, PageHeader } from '@/components/ui';
import { EditorTool } from './editor/Editor';
import { CompressTool, ImagesToPdfTool, MergeTool, OcrTool, OrganiseTool, PdfToImagesTool, SplitTool } from './tools';

type ToolKey = 'edit' | 'ocr' | 'compress' | 'pdf-to-images' | 'images-to-pdf' | 'merge' | 'split' | 'organise';

const TOOLS: { key: ToolKey; title: string; desc: string; icon: LucideIcon; Comp: () => React.ReactElement }[] = [
  { key: 'edit', title: 'Edit & sign PDF', desc: 'Change text, add text, signatures, stamps, white-out and highlights', icon: FilePen, Comp: EditorTool },
  { key: 'ocr', title: 'Scan to text', desc: 'Read text from scans and photos; make a searchable PDF', icon: ScanText, Comp: OcrTool },
  { key: 'compress', title: 'Compress PDF', desc: 'Make a PDF smaller for email and WhatsApp', icon: Minimize2, Comp: CompressTool },
  { key: 'pdf-to-images', title: 'PDF to images', desc: 'Turn each page into a JPG or PNG', icon: FileImage, Comp: PdfToImagesTool },
  { key: 'images-to-pdf', title: 'Images to PDF', desc: 'Combine photos or scans into one PDF', icon: Images, Comp: ImagesToPdfTool },
  { key: 'merge', title: 'Merge PDFs', desc: 'Join several PDFs into one file', icon: Combine, Comp: MergeTool },
  { key: 'split', title: 'Split PDF', desc: 'Break a PDF into parts or pull out pages', icon: Scissors, Comp: SplitTool },
  { key: 'organise', title: 'Rotate, delete & reorder', desc: 'Fix sideways pages and tidy up a PDF', icon: FileStack, Comp: OrganiseTool },
];

export default function PdfTools() {
  const [params, setParams] = useSearchParams();
  const tool = TOOLS.find((t) => t.key === params.get('tool'));

  if (tool) {
    return (
      <div>
        <PageHeader title={tool.title} subtitle={tool.desc}
          actions={<Button variant="ghost" onClick={() => setParams({})}><ArrowLeft className="rtl:rotate-180" />All tools</Button>} />
        <tool.Comp key={tool.key} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="PDF Tools" subtitle="Edit, sign, read scans, compress, convert, merge and split PDFs" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TOOLS.map((t) => (
          <button key={t.key} onClick={() => setParams({ tool: t.key })} className="text-start">
            <Card className="flex h-full items-center gap-3 p-4 transition hover:border-gold active:scale-[.99]">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gold-soft text-gold-ink"><t.icon className="size-6" /></span>
              <div className="min-w-0">
                <p className="text-[14.5px] font-semibold text-ink">{t.title}</p>
                <p className="text-xs text-muted">{t.desc}</p>
              </div>
            </Card>
          </button>
        ))}
      </div>
      <p className="mt-5 flex items-center gap-2 text-xs text-muted">
        <ShieldCheck className="size-4 shrink-0 text-ok" />
        Files are processed on this device and are not uploaded, unless you choose “Save to Documents”.
      </p>
    </div>
  );
}
