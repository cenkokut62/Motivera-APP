import { t } from "@motivera/ui/i18n";
import { Button, cn } from "@motivera/ui";
import { Markdown } from "@tiptap/markdown";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading2, Heading3, Italic, ListOrdered, Quote, Strikethrough } from "lucide-react";
import { Link2, List, Minus, Redo2, Undo2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { BODY_MAX, safeUrl } from "./announcements";
import { plainMarkdown } from "./policy-diff";

// The body is stored as Markdown, a small subset every client can render: ## and ### headings, bold, italic,
// strikethrough, bullet and numbered lists, quotes, links, rules. A single line break is a line break.
const PROSE =
  "text-sm leading-relaxed text-foreground [&_.tiptap>*:first-child]:mt-0 [&_h2]:mt-4 [&_h2]:mb-1.5 [&_h2]:font-heading [&_h2]:text-base [&_h2]:font-semibold " +
  "[&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:font-heading [&_h3]:text-sm [&_h3]:font-semibold [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 " +
  "[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-primary/40 " +
  "[&_blockquote]:pl-3 [&_blockquote]:text-foreground-muted [&_a]:text-primary [&_a]:underline [&_hr]:my-4 [&_hr]:border-border";

export const LINK = {
  openOnClick: false,
  autolink: true,
  isAllowedUri: (url: string) => safeUrl(url) !== null,
  HTMLAttributes: { target: "_blank", rel: "noopener noreferrer nofollow" },
};

const extensions = (placeholder?: string, basic?: boolean) => [
  StarterKit.configure({
    heading: { levels: basic ? [2] : [2, 3] },
    ...(basic ? { italic: false as const, strike: false as const } : {}),
    code: false,
    codeBlock: false,
    underline: false,
    // Basic clients do not render links, so a typed address stays plain text.
    link: basic ? false : LINK,
  }),
  Markdown.configure({ markedOptions: { breaks: true } }),
  ...(placeholder ? [Placeholder.configure({ placeholder })] : []),
];

/** Read-only rendering of an announcement body (Markdown). Unknown markup is dropped by the editor schema. */
export function RichText({ markdown, className }: { markdown: string; className?: string }) {
  const editor = useEditor({
    extensions: extensions(),
    content: markdown,
    contentType: "markdown",
    editable: false,
    immediatelyRender: true,
  });
  useEffect(() => {
    if (editor && editor.getMarkdown() !== markdown)
      editor.commands.setContent(markdown, { contentType: "markdown" });
  }, [editor, markdown]);
  return <EditorContent editor={editor} className={cn(PROSE, className)} />;
}

export function Tool({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn("text-foreground-muted", active && "bg-accent-soft text-on-accent-soft")}
    >
      {children}
    </Button>
  );
}

/** Address field under the toolbar. */
export function LinkRow({
  onApply,
  onClose,
}: {
  onApply: (href: string) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  const apply = () => {
    const safe = safeUrl(url);
    if (!safe) return;
    onApply(safe);
    onClose();
  };
  return (
    <div className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2">
      <input
        autoFocus
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            apply();
          }
          if (e.key === "Escape") onClose();
        }}
        placeholder={t("https://… ya da ornek@firma.com için mailto:")}
        aria-label={t("Bağlantı adresi")}
        className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm outline-none focus:border-primary"
      />
      <Button type="button" size="sm" onClick={apply} disabled={!safeUrl(url)}>
        {t("Ekle")}
      </Button>
    </div>
  );
}

/** Rich text editor for announcements: toolbar, keyboard shortcuts, link field, character counter. */
export function RichEditor({
  value,
  onChange,
  placeholder,
  label = t("Duyuru metni"),
  max = BODY_MAX,
  basic = false,
}: {
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  label?: string;
  max?: number;
  /** Only headings, bold and bullet lists: what the policy screens of every client render. */
  basic?: boolean;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const read = (markdown: string) => (basic ? plainMarkdown(markdown) : markdown);
  const editor = useEditor({
    extensions: extensions(placeholder, basic),
    content: value,
    contentType: "markdown",
    immediatelyRender: true,
    editorProps: {
      attributes: { class: "min-h-48 px-4 py-3 outline-none", "aria-label": label },
    },
    onUpdate: ({ editor: e }) => onChange(read(e.getMarkdown())),
  });
  // The draft loads after the editor exists.
  useEffect(() => {
    if (editor && value !== read(editor.getMarkdown()))
      editor.commands.setContent(value, { contentType: "markdown", emitUpdate: false });
  }, [editor, value]);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h2: e?.isActive("heading", { level: 2 }) ?? false,
      h3: e?.isActive("heading", { level: 3 }) ?? false,
      bold: e?.isActive("bold") ?? false,
      italic: e?.isActive("italic") ?? false,
      strike: e?.isActive("strike") ?? false,
      ul: e?.isActive("bulletList") ?? false,
      ol: e?.isActive("orderedList") ?? false,
      quote: e?.isActive("blockquote") ?? false,
      link: e?.isActive("link") ?? false,
      undo: e?.can().undo() ?? false,
      redo: e?.can().redo() ?? false,
    }),
  });
  if (!editor || !s) return null;
  const chain = () => editor.chain().focus();
  const over = value.length > max;

  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-border bg-background focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
      <div
        role="toolbar"
        aria-label={t("Metin biçimi")}
        className="flex flex-wrap items-center gap-0.5 border-b border-border bg-surface px-2 py-1.5"
      >
        <Tool
          label={t("Başlık")}
          active={s.h2}
          onClick={() => chain().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 />
        </Tool>
        {!basic && (
          <Tool
            label={t("Alt başlık")}
            active={s.h3}
            onClick={() => chain().toggleHeading({ level: 3 }).run()}
          >
            <Heading3 />
          </Tool>
        )}
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <Tool
          label={t("Kalın (Ctrl+B)")}
          active={s.bold}
          onClick={() => chain().toggleBold().run()}
        >
          <Bold />
        </Tool>
        {!basic && (
          <>
            <Tool
              label={t("İtalik (Ctrl+I)")}
              active={s.italic}
              onClick={() => chain().toggleItalic().run()}
            >
              <Italic />
            </Tool>
            <Tool
              label={t("Üstü çizili")}
              active={s.strike}
              onClick={() => chain().toggleStrike().run()}
            >
              <Strikethrough />
            </Tool>
          </>
        )}
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <Tool
          label={t("Madde listesi")}
          active={s.ul}
          onClick={() => chain().toggleBulletList().run()}
        >
          <List />
        </Tool>
        {!basic && (
          <>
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
            <Tool label={t("Ayraç")} onClick={() => chain().setHorizontalRule().run()}>
              <Minus />
            </Tool>
            <Tool
              label={s.link ? t("Bağlantıyı kaldır") : t("Bağlantı ekle")}
              active={s.link || linkOpen}
              onClick={() => (s.link ? chain().unsetLink().run() : setLinkOpen((o) => !o))}
            >
              <Link2 />
            </Tool>
          </>
        )}
        <span className="flex-1" />
        <Tool label={t("Geri al (Ctrl+Z)")} disabled={!s.undo} onClick={() => chain().undo().run()}>
          <Undo2 />
        </Tool>
        <Tool
          label={t("Yinele (Ctrl+Shift+Z)")}
          disabled={!s.redo}
          onClick={() => chain().redo().run()}
        >
          <Redo2 />
        </Tool>
      </div>
      {linkOpen && (
        <LinkRow
          onClose={() => setLinkOpen(false)}
          onApply={(href) => chain().extendMarkRange("link").setLink({ href }).run()}
        />
      )}
      <EditorContent
        editor={editor}
        className={cn(
          PROSE,
          "[&_.is-editor-empty:first-child::before]:pointer-events-none [&_.is-editor-empty:first-child::before]:float-left [&_.is-editor-empty:first-child::before]:h-0 [&_.is-editor-empty:first-child::before]:text-foreground-muted [&_.is-editor-empty:first-child::before]:content-[attr(data-placeholder)]",
        )}
      />
      <div
        className={cn(
          "border-t border-border px-4 py-1.5 text-right text-xs",
          over ? "text-danger" : "text-foreground-muted",
        )}
      >
        {value.length} / {max}
      </div>
    </div>
  );
}
