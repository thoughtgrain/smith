import { cn } from "@/lib/cn";
import type { FieldnoteObject } from "@/types";

interface CollectionCardProps {
  object: FieldnoteObject;
  featured?: boolean;
}

// Card used on the collection grid. Keep the meta row compact.
export function CollectionCard({ object, featured = false }: CollectionCardProps) {
  return (
    <article className={cn("flex flex-col overflow-hidden rounded-2xl bg-paper", featured && "ring-2 ring-red")}>
      <img className="aspect-[4/3] w-full object-cover" src={object.image} alt={object.alt} />
      <div className="flex flex-col gap-3 p-4">
        <p className="text-body text-ink">{object.description}</p>
        <div className="flex items-center gap-1.5 text-meta text-ink-soft">
          <span className="h-1.5 w-1.5 rounded-full bg-red" aria-hidden />
          {object.category}
          <span className="ml-auto">{formatDate(object.savedAt)}</span>
        </div>
      </div>
    </article>
  );
}

function formatDate(d: Date) {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
