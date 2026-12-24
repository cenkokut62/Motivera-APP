import { autocompletion, type CompletionContext, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { html } from "@codemirror/lang-html";
import { HighlightStyle, bracketMatching, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "0.8125rem", color: "var(--foreground)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6", overflow: "auto" },
  ".cm-content": { caretColor: "var(--foreground)", paddingBlock: "0.75rem" },
  ".cm-gutters": {
    backgroundColor: "var(--surface)",
    color: "var(--foreground-muted)",
    borderRight: "1px solid var(--border)",
  },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--surface-muted)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--tint)" },
  ".cm-field": {
    borderRadius: "4px",
    backgroundColor: "var(--accent-soft)",
    color: "var(--on-accent-soft)",
    fontWeight: "600",
  },
  ".cm-field *": { color: "inherit" },
  ".cm-field-unknown": { textDecoration: "underline wavy var(--danger)", color: "var(--danger)" },
  ".cm-field-unknown *": { color: "inherit" },
  ".cm-tooltip": {
    border: "1px solid var(--border)",
    borderRadius: "var(--mv-radius-control)",
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
    boxShadow: "var(--shadow-pop)",
    overflow: "hidden",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "inherit", maxHeight: "16rem" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "0.375rem 0.625rem" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--accent-soft)",
    color: "var(--on-accent-soft)",
  },
  ".cm-completionDetail": { fontStyle: "normal", color: "var(--foreground-muted)" },
});

const colors = HighlightStyle.define([
  { tag: tags.tagName, color: "var(--on-accent-soft)", fontWeight: "600" },
  { tag: tags.attributeName, color: "var(--warning)" },
  { tag: [tags.attributeValue, tags.string], color: "var(--success)" },
  { tag: [tags.comment, tags.angleBracket, tags.documentMeta], color: "var(--foreground-muted)" },
]);

/** Marks {{fields}}, and those this e-mail does not know. */
function fieldMarks(fields: Record<string, string>) {
  const known = Decoration.mark({ class: "cm-field" });
  const unknown = Decoration.mark({ class: "cm-field-unknown" });
  const matcher = new MatchDecorator({
    regexp: /\{\{\s*([^{}]*?)\s*\}\}/g,
    decoration: (m) => (Object.hasOwn(fields, m[1]!) ? known : unknown),
  });
  return ViewPlugin.define(
    (view) => ({
      marks: matcher.createDeco(view),
      update(u: ViewUpdate) {
        this.marks = matcher.updateDeco(u, this.marks);
      },
    }),
    { decorations: (v) => v.marks },
  );
}

export interface CodeEditorHandle {
  insert: (text: string) => void;
}

/** `value` is the starting text; give a new `key` to load another one. */
export function CodeEditor({
  value,
  onChange,
  onFocus,
  fields,
  isHtml,
  label,
  describedBy,
  ref,
}: {
  value: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  /** Placeholder name and what it means. */
  fields: Record<string, string>;
  isHtml: boolean;
  label: string;
  describedBy?: string;
  ref: Ref<CodeEditorHandle>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const latest = useRef({ onChange, onFocus });
  useEffect(() => {
    latest.current = { onChange, onFocus };
  });

  useImperativeHandle(ref, () => ({
    insert(text) {
      const v = view.current;
      if (!v) return;
      v.dispatch(v.state.replaceSelection(text), { scrollIntoView: true });
      v.focus();
    },
  }));

  useEffect(() => {
    // Typing "{{" lists the fields of this e-mail.
    const complete = (ctx: CompletionContext) => {
      const typed = ctx.matchBefore(/\{\{\s*\w*/);
      if (!typed) return null;
      const closed = ctx.state.sliceDoc(ctx.pos, ctx.pos + 2) === "}}";
      return {
        from: typed.from,
        to: closed ? ctx.pos + 2 : undefined,
        options: Object.entries(fields).map(([name, detail]) => ({ label: `{{${name}}}`, detail })),
        validFor: /^\{\{\s*\w*$/,
      };
    };
    const v = new EditorView({
      parent: box.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          EditorView.lineWrapping,
          highlightActiveLine(),
          isHtml ? [lineNumbers(), html(), bracketMatching(), syntaxHighlighting(colors)] : [],
          EditorState.languageData.of(() => [{ autocomplete: complete }]),
          autocompletion({ icons: false }),
          fieldMarks(fields),
          // Tab stays free for moving on with the keyboard.
          keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap]),
          theme,
          EditorState.phrases.of({ Completions: "Alanlar" }),
          EditorView.contentAttributes.of({
            "aria-label": label,
            spellcheck: "false",
            ...(describedBy ? { "aria-describedby": describedBy } : {}),
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) latest.current.onChange(u.state.doc.toString());
            if (u.focusChanged && u.view.hasFocus) latest.current.onFocus();
          }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // The editor owns its text after the start; a new key starts it again.
  }, []);

  return (
    <div
      ref={box}
      className="h-[26rem] overflow-hidden rounded-control border border-border-input bg-background focus-within:border-ring focus-within:ring-1 focus-within:ring-ring"
    />
  );
}
