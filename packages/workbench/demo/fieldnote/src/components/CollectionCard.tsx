import { cn } from "../lib/cn";

interface CollectionCardProps {
  title: string;
  place: string;
  note: string;
  featured?: boolean;
}

// One saved object on the collection grid. Keep the meta row compact.
export function CollectionCard({ title, place, note, featured = false }: CollectionCardProps) {
  return (
    <article className={cn("flex flex-col gap-3 rounded-card bg-card p-5 ring-1 ring-rule", featured && "ring-2 ring-red")}>
      <div className="aspect-[4/3] w-full rounded-lg bg-rule" aria-hidden />
      <h3 className="font-display text-2xl text-ink">{title}</h3>
      <p className="text-body text-ink-soft">{note}</p>
      <p className="flex items-center gap-2 text-meta text-ink-soft">
        <span className="h-1.5 w-1.5 rounded-full bg-red" aria-hidden />
        {place}
      </p>
    </article>
  );
}
