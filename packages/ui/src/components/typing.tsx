/** The line above a writing box: who is writing, with three moving dots. text empty: nobody. */
export function TypingLine({ text }: { text: string }) {
  return (
    <p
      aria-live="polite"
      className="flex h-7 shrink-0 items-center gap-2 px-5 text-xs text-foreground-muted"
    >
      {text && (
        <>
          <span
            aria-hidden
            className="flex h-5 shrink-0 items-center gap-1 rounded-full bg-surface-muted px-2"
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-1.5 rounded-full bg-primary motion-safe:animate-[mv-typing_1.2s_ease-in-out_infinite]"
                style={{ animationDelay: `${i * 0.16}s` }}
              />
            ))}
          </span>
          <span className="truncate">{text}</span>
        </>
      )}
    </p>
  );
}
