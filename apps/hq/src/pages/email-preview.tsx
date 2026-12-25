import type { EmailContent } from "@motivera/shared";
import { Tabs, TabsContent, TabsList, TabsTrigger, cn } from "@motivera/ui";
import { FileText, LayoutDashboard, Smartphone } from "@motivera/ui/icons";
import { useEffect, useState } from "react";

type Device = "desktop" | "phone" | "text";

/** A mail as its reader sees it. No script runs in the frame and its links lead nowhere. */
export function EmailFrame({
  subject,
  html,
  text,
  phone = false,
  className,
}: {
  subject: string;
  html: string;
  /** Shown instead of the page. */
  text?: string;
  phone?: boolean;
  className?: string;
}) {
  const base = '<base target="_blank">';
  const doc = /<html[^>]*>/i.test(html)
    ? html.replace(/<html[^>]*>/i, (tag) => tag + base)
    : base + html;
  return (
    <div
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-card border border-border bg-background",
        className,
      )}
    >
      <div className="border-b border-border bg-surface px-4 py-3">
        <p className="text-[0.8125rem] text-foreground-muted">Motivera, no-reply@motivera.app</p>
        <p className="text-sm font-semibold [overflow-wrap:anywhere]">{subject.trim() || "Konu"}</p>
      </div>
      {text === undefined ? (
        <div className="relative flex-1 overflow-hidden bg-white">
          <iframe
            title={`E-postanın görünümü: ${subject.trim() || "konusuz"}`}
            sandbox=""
            srcDoc={doc}
            className={cn(
              "absolute top-0 left-0 size-full",
              // Made smaller, so a half-width column still shows the layout of a computer.
              !phone && "size-[calc(100%/0.75)] origin-top-left scale-75",
            )}
          />
        </div>
      ) : (
        <pre
          tabIndex={0}
          className="flex-1 overflow-y-auto p-4 font-mono text-[0.8125rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          {text}
        </pre>
      )}
    </div>
  );
}

/** The mail on a computer, on a phone and as plain text. */
export function EmailPreview({
  content,
  className = "h-[36rem]",
}: {
  content: EmailContent;
  className?: string;
}) {
  const [device, setDevice] = useState<Device>("desktop");
  const [html, setHtml] = useState(content.html);
  // A frame loads from the start at every change, so wait for a pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setHtml(content.html), 300);
    return () => clearTimeout(t);
  }, [content.html]);
  return (
    <Tabs value={device} onValueChange={(v) => setDevice(v as Device)}>
      <TabsList aria-label="Önizleme türü">
        <TabsTrigger value="desktop" icon={<LayoutDashboard />}>
          Bilgisayar
        </TabsTrigger>
        <TabsTrigger value="phone" icon={<Smartphone />}>
          Telefon
        </TabsTrigger>
        <TabsTrigger value="text" icon={<FileText />}>
          Düz metin
        </TabsTrigger>
      </TabsList>
      <TabsContent value={device}>
        <EmailFrame
          subject={content.subject}
          html={html}
          text={device === "text" ? content.text : undefined}
          phone={device === "phone"}
          className={cn(className, device === "phone" && "mx-auto max-w-[375px]")}
        />
      </TabsContent>
    </Tabs>
  );
}
