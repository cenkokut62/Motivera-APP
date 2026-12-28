import { Button, Input } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";

export type Draft = { id?: string; title: string; weight: string };
const sum = (list: Draft[]) => list.reduce((total, x) => total + Number(x.weight || 0), 0);
export const complete = (list: Draft[]) => sum(list) === 100 && list.every((x) => x.title.trim());

/** Name and weight rows; the weights must add up to 100. */
export function WeightedList({
  noun,
  value,
  onChange,
}: {
  noun: string;
  value: Draft[];
  onChange: (next: Draft[]) => void;
}) {
  const set = (i: number, patch: Partial<Draft>) =>
    onChange(value.map((x, j) => (i === j ? { ...x, ...patch } : x)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">
        {t("{noun} (ağırlık toplamı {sum}/100)", { noun, sum: sum(value) })}
      </legend>
      {value.map((x, i) => (
        <div key={i} className="flex gap-2">
          <Input
            className="min-w-0 flex-1"
            aria-label={t("{x}. satır adı", { x: i + 1 })}
            maxLength={200}
            value={x.title}
            onChange={(e) => set(i, { title: e.target.value })}
          />
          <Input
            className="w-20"
            type="number"
            min={1}
            max={100}
            aria-label={t("{x}. satır ağırlığı", { x: i + 1 })}
            value={x.weight}
            onChange={(e) => set(i, { weight: e.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            {t("Sil")}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => onChange([...value, { title: "", weight: "" }])}
      >
        {t("Satır ekle")}
      </Button>
    </fieldset>
  );
}
