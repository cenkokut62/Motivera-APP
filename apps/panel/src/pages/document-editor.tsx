import { t } from "@motivera/ui/i18n";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  toast,
} from "@motivera/ui";
import { Link2, List, Minus, Plus, Redo2, Trash2, Undo2 } from "@motivera/ui/icons";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import {
  type Editor,
  EditorContent,
  type JSONContent,
  Node,
  mergeAttributes,
  useEditor,
  useEditorState,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Image as ImageIcon,
  Italic,
  ListOrdered,
  Quote,
  SeparatorHorizontal,
  Strikethrough,
  Table as TableIcon,
  Underline,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { pictureDataUrl } from "./document-pdf";
import { LINK, LinkRow, Tool } from "./rich-editor";

// Only what document-pdf.ts can print. Pictures live inside the document as data URLs, never as links.
const Picture = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: 100,
        parseHTML: (el) => Number(el.dataset.width) || 100,
        renderHTML: ({ width }) => ({ "data-width": width, style: `width:${width}%` }),
      },
      align: {
        default: "center",
        parseHTML: (el) => el.dataset.align ?? "center",
        renderHTML: ({ align }) => ({ "data-align": align }),
      },
    };
  },
  parseHTML: () => [{ tag: 'img[src^="data:image/png;"], img[src^="data:image/jpeg;"]' }],
});

const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  parseHTML: () => [{ tag: "div[data-page-break]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "div",
    mergeAttributes(HTMLAttributes, { "data-page-break": "" }),
    t("Yeni sayfa"),
  ],
});

const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    code: false,
    codeBlock: false,
    link: LINK,
  }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  TableKit.configure({ table: { resizable: false } }),
  Placeholder.configure({
    placeholder: t(
      "Yazmaya başlayın ya da Word'den yapıştırın. Resmi sürükleyip bırakabilirsiniz.",
    ),
  }),
  Picture,
  PageBreak,
];

const SHEET =
  "text-[0.9375rem] leading-relaxed text-foreground [&_.tiptap]:min-h-[34rem] [&_.tiptap]:outline-none " +
  "[&_h1]:mt-6 [&_h1]:mb-2 [&_h1]:text-[1.375rem] [&_h1]:font-semibold [&_h1]:leading-snug " +
  "[&_h2]:mt-5 [&_h2]:mb-1.5 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:mb-1 [&_h3]:text-base [&_h3]:font-semibold " +
  "[&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li>p]:my-0.5 " +
  "[&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-border-strong/50 [&_blockquote]:pl-4 [&_blockquote]:text-foreground-muted " +
  "[&_a]:text-primary [&_a]:underline [&_hr]:my-5 [&_hr]:border-border " +
  "[&_img]:my-3 [&_img]:block [&_img]:rounded-sm [&_img[data-align=center]]:mx-auto [&_img[data-align=right]]:ml-auto " +
  "[&_img.ProseMirror-selectednode]:outline-2 [&_img.ProseMirror-selectednode]:outline-offset-2 [&_img.ProseMirror-selectednode]:outline-primary " +
  "[&_.tableWrapper]:my-3 [&_.tableWrapper]:overflow-x-auto [&_table]:w-full [&_table]:table-fixed [&_table]:border-collapse " +
  "[&_:is(td,th)]:border [&_:is(td,th)]:border-border-strong/40 [&_:is(td,th)]:px-2.5 [&_:is(td,th)]:py-1.5 [&_:is(td,th)]:text-left [&_:is(td,th)]:align-top [&_:is(td,th)>p]:my-0 " +
  "[&_th]:bg-surface-muted [&_th]:font-semibold [&_.selectedCell]:bg-accent-soft " +
  "[&_[data-page-break]]:my-6 [&_[data-page-break]]:border-t [&_[data-page-break]]:border-dashed [&_[data-page-break]]:border-border-strong [&_[data-page-break]]:pt-1 [&_[data-page-break]]:text-center [&_[data-page-break]]:text-xs [&_[data-page-break]]:text-foreground-muted " +
  "[&_[data-page-break].ProseMirror-selectednode]:border-primary [&_[data-page-break].ProseMirror-selectednode]:text-primary " +
  "[&_.is-editor-empty:first-child::before]:pointer-events-none [&_.is-editor-empty:first-child::before]:float-left [&_.is-editor-empty:first-child::before]:h-0 [&_.is-editor-empty:first-child::before]:text-foreground-muted [&_.is-editor-empty:first-child::before]:content-[attr(data-placeholder)]";

const STYLES = [
  { value: "0", label: t("Metin") },
  { value: "1", label: t("Büyük başlık") },
  { value: "2", label: t("Başlık") },
  { value: "3", label: t("Alt başlık") },
];
const ALIGNMENTS = [
  { value: "left", label: t("Sola yasla"), icon: <AlignLeft /> },
  { value: "center", label: t("Ortala"), icon: <AlignCenter /> },
  { value: "right", label: t("Sağa yasla"), icon: <AlignRight /> },
  { value: "justify", label: t("İki yana yasla"), icon: <AlignJustify /> },
];
const SIZES = [
  { value: 35, label: t("Küçük") },
  { value: 65, label: t("Orta") },
  { value: 100, label: t("Tam genişlik") },
];

async function addPictures(editor: Editor, files: File[], at?: number) {
  let pos = at;
  for (const file of files) {
    try {
      const src = await pictureDataUrl(file);
      const image = { type: "image", attrs: { src, alt: file.name } };
      if (pos === undefined) editor.chain().focus().insertContent(image).run();
      else editor.chain().focus().insertContentAt(pos, image).run();
      pos = undefined;
    } catch {
      toast.error(`${file.name} eklenemedi`, { description: t("PNG, JPG ya da WebP deneyin.") });
    }
  }
}
const pictures = (list?: FileList | null) =>
  [...(list ?? [])].filter((f) => f.type.startsWith("image/"));

const Gap = () => <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />;

/** The A4 sheet with its toolbar. `head` is drawn at the top of the sheet (letterhead, title). */
export function DocumentEditor({
  initial,
  head,
  onChange,
}: {
  initial: JSONContent | null;
  head: ReactNode;
  onChange: (doc: JSONContent, empty: boolean) => void;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const live = useRef<Editor | null>(null);
  const editor = useEditor({
    extensions,
    content: initial,
    immediatelyRender: true,
    editorProps: {
      attributes: { "aria-label": t("Evrak metni"), role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, e) => {
        const files = pictures(e.clipboardData?.files);
        // Word and Excel put a picture of the text next to the text; a copied web picture comes with bare HTML.
        const html = e.clipboardData?.getData("text/html") ?? "";
        const hasText = new DOMParser().parseFromString(html, "text/html").body.textContent?.trim();
        if (!files.length || hasText) return false;
        if (live.current) void addPictures(live.current, files);
        return true;
      },
      handleDrop: (view, e, _slice, moved) => {
        if (moved) return false;
        const files = pictures(e.dataTransfer?.files);
        if (!files.length || !live.current) return false;
        const at = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos;
        void addPictures(live.current, files, at);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.getJSON(), e.isEmpty),
  });
  live.current = editor;
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      style: String(e.isActive("heading") ? e.getAttributes("heading").level : 0),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      ul: e.isActive("bulletList"),
      ol: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      link: e.isActive("link"),
      table: e.isActive("table"),
      image: e.isActive("image")
        ? (e.getAttributes("image") as { width: number; align: string })
        : null,
      align: ALIGNMENTS.find((a) => e.isActive({ textAlign: a.value }))?.value ?? "left",
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();

  return (
    <div className="min-w-0 rounded-shell border border-border bg-card shadow-shell">
      <div className="sticky top-0 z-10 rounded-t-shell border-b border-border bg-card">
        <div
          role="toolbar"
          aria-label={t("Metin araçları")}
          className="flex flex-wrap items-center gap-px px-2 py-2"
        >
          <Select
            value={s.style}
            onValueChange={(v) => {
              const level = Number(v) as 0 | 1 | 2 | 3;
              if (level) chain().setHeading({ level }).run();
              else chain().setParagraph().run();
            }}
          >
            <SelectTrigger aria-label={t("Metin stili")} className="mr-1 h-8 w-32 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STYLES.map((x) => (
                <SelectItem key={x.value} value={x.value}>
                  {x.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Tool
            label={t("Kalın (Ctrl+B)")}
            active={s.bold}
            onClick={() => chain().toggleBold().run()}
          >
            <Bold />
          </Tool>
          <Tool
            label={t("İtalik (Ctrl+I)")}
            active={s.italic}
            onClick={() => chain().toggleItalic().run()}
          >
            <Italic />
          </Tool>
          <Tool
            label={t("Altı çizili (Ctrl+U)")}
            active={s.underline}
            onClick={() => chain().toggleUnderline().run()}
          >
            <Underline />
          </Tool>
          <Tool
            label={t("Üstü çizili")}
            active={s.strike}
            onClick={() => chain().toggleStrike().run()}
          >
            <Strikethrough />
          </Tool>
          <Gap />
          {ALIGNMENTS.map((a) => (
            <Tool
              key={a.value}
              label={a.label}
              active={s.align === a.value}
              disabled={s.image !== null}
              onClick={() => chain().setTextAlign(a.value).run()}
            >
              {a.icon}
            </Tool>
          ))}
          <Gap />
          <Tool
            label={t("Madde listesi")}
            active={s.ul}
            onClick={() => chain().toggleBulletList().run()}
          >
            <List />
          </Tool>
          <Tool
            label={t("Numaralı liste")}
            active={s.ol}
            onClick={() => chain().toggleOrderedList().run()}
          >
            <ListOrdered />
          </Tool>
          <Tool
            label={t("Alıntı")}
            active={s.quote}
            onClick={() => chain().toggleBlockquote().run()}
          >
            <Quote />
          </Tool>
          <Gap />
          <Tool label={t("Resim ekle")} onClick={() => picker.current?.click()}>
            <ImageIcon />
          </Tool>
          <Tool
            label={t("Tablo ekle")}
            disabled={s.table}
            onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          >
            <TableIcon />
          </Tool>
          <Tool
            label={s.link ? t("Bağlantıyı kaldır") : t("Bağlantı ekle")}
            active={s.link || linkOpen}
            onClick={() => (s.link ? chain().unsetLink().run() : setLinkOpen((o) => !o))}
          >
            <Link2 />
          </Tool>
          <Tool label={t("Ayraç çizgisi")} onClick={() => chain().setHorizontalRule().run()}>
            <Minus />
          </Tool>
          <Tool
            label={t("Buradan yeni sayfaya geç")}
            onClick={() =>
              chain()
                .insertContent([{ type: "pageBreak" }, { type: "paragraph" }])
                .run()
            }
          >
            <SeparatorHorizontal />
          </Tool>
          <span className="ml-auto flex gap-px">
            <Tool
              label={t("Geri al (Ctrl+Z)")}
              disabled={!s.undo}
              onClick={() => chain().undo().run()}
            >
              <Undo2 />
            </Tool>
            <Tool
              label={t("Yinele (Ctrl+Shift+Z)")}
              disabled={!s.redo}
              onClick={() => chain().redo().run()}
            >
              <Redo2 />
            </Tool>
          </span>
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            hidden
            onChange={(e) => {
              void addPictures(editor, pictures(e.target.files));
              e.target.value = "";
            }}
          />
        </div>
        {linkOpen && (
          <LinkRow
            onClose={() => setLinkOpen(false)}
            onApply={(href) =>
              editor.state.selection.empty
                ? chain()
                    .insertContent({
                      type: "text",
                      text: href,
                      marks: [{ type: "link", attrs: { href } }],
                    })
                    .run()
                : chain().extendMarkRange("link").setLink({ href }).run()
            }
          />
        )}
        {s.table && !s.image && (
          <Extras label={t("Tablo")}>
            <Small onClick={() => chain().addRowAfter().run()}>
              <Plus /> {t("Satır")}
            </Small>
            <Small onClick={() => chain().addColumnAfter().run()}>
              <Plus /> {t("Sütun")}
            </Small>
            <Small onClick={() => chain().deleteRow().run()}>
              <Minus /> {t("Satır")}
            </Small>
            <Small onClick={() => chain().deleteColumn().run()}>
              <Minus /> {t("Sütun")}
            </Small>
            <Small onClick={() => chain().toggleHeaderRow().run()}>{t("Başlık satırı")}</Small>
            <Small onClick={() => chain().deleteTable().run()}>
              <Trash2 /> {t("Tabloyu sil")}
            </Small>
          </Extras>
        )}
        {s.image && (
          <Extras label={t("Resim")}>
            {SIZES.map((x) => (
              <Small
                key={x.value}
                active={s.image?.width === x.value}
                onClick={() => chain().updateAttributes("image", { width: x.value }).run()}
              >
                {x.label}
              </Small>
            ))}
            <Gap />
            {ALIGNMENTS.slice(0, 3).map((a) => (
              <Tool
                key={a.value}
                label={t("Resmi {x}", { x: a.label.toLocaleLowerCase("tr") })}
                active={s.image?.align === a.value}
                onClick={() => chain().updateAttributes("image", { align: a.value }).run()}
              >
                {a.icon}
              </Tool>
            ))}
            <Gap />
            <Small onClick={() => chain().deleteSelection().run()}>
              <Trash2 /> {t("Resmi sil")}
            </Small>
          </Extras>
        )}
      </div>
      <div className="px-3 py-5 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[49.5rem] rounded-sm border border-border/70 bg-background px-5 py-7 shadow-(--shadow-control) sm:px-[4.5rem] sm:py-16">
          {head}
          <EditorContent editor={editor} className={SHEET} />
        </div>
      </div>
    </div>
  );
}

function Extras({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="toolbar"
      aria-label={t("{label} araçları", { label })}
      className="flex flex-wrap items-center gap-1 border-t border-border px-3.5 py-1.5"
    >
      <span className="mr-1.5 text-[0.8125rem] font-medium text-foreground-muted">{label}</span>
      {children}
    </div>
  );
}

function Small({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(active && "bg-accent-soft text-on-accent-soft")}
    >
      {children}
    </Button>
  );
}
