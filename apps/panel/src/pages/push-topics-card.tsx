import { t } from "@motivera/ui/i18n";
import { Block, Switch, blockBodyClass, toast } from "@motivera/ui";
import { BellRing } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

const TOPICS: Record<string, { label: string; hint: string }> = {
  requests: {
    label: t("Taleplerim"),
    hint: t("Talebinizin sonucu, size yazılan mesajlar ve geri çekilen talepler"),
  },
  announcements: { label: t("Duyurular"), hint: t("Yeni duyuru ve hatırlatmalar") },
  celebrations: {
    label: t("Kutlamalar"),
    hint: t("Doğum günü, yeni katılım, yıl dönümü ve size gelen tebrikler"),
  },
  documents: {
    label: t("Evrak ve zimmet"),
    hint: t("Okumanız gereken evrak ve size verilen eşya"),
  },
  tasks: { label: t("Görevler"), hint: t("Size atanan ve geciken görevler") },
};

interface Topic {
  topic: string;
  enabled: boolean;
}

/** Which phone notifications the person wants (doc §12); the ones in the app always arrive. */
export function PushTopicsCard() {
  const [topics, setTopics] = useState<Topic[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("my_push_topics").then(({ data, error }) => {
      if (!cancelled && !error) setTopics(data as Topic[] | null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function show(topic: string, enabled: boolean) {
    setTopics((all) => all && all.map((t) => (t.topic === topic ? { topic, enabled } : t)));
  }
  async function change(topic: string, enabled: boolean) {
    show(topic, enabled);
    const { error } = await supabase.rpc("set_push_topic", { p_topic: topic, p_enabled: enabled });
    if (!error) return;
    show(topic, !enabled);
    toast.error(t("Tercih kaydedilemedi"), { description: t("Tekrar deneyin.") });
  }

  if (!topics) return null;
  return (
    <Block
      title={t("Telefon bildirimleri")}
      icon={BellRing}
      note={t(
        "Onayınızı bekleyen işler her zaman gelir. Kapattığınız bildirimler telefonunuza gönderilmez, uygulamada ve panelde görünmeye devam eder.",
      )}
      bodyClassName={blockBodyClass}
    >
      <ul className="flex flex-col divide-y divide-border">
        {topics.map(({ topic, enabled }) => (
          <li key={topic} className="py-3 first:pt-0 last:pb-0">
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium">{TOPICS[topic]?.label ?? topic}</span>
                <span className="text-[0.8125rem] text-foreground-muted">
                  {TOPICS[topic]?.hint}
                </span>
              </span>
              <Switch checked={enabled} onCheckedChange={(on) => void change(topic, on)} />
            </label>
          </li>
        ))}
      </ul>
    </Block>
  );
}
