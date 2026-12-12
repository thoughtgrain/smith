import styles from "./CollectionCard.module.css";

interface CollectionCardProps {
  title: string;
  place: string;
  note: string;
  featured?: boolean;
}

// One saved object on the collection grid. Keep the meta row compact.
export function CollectionCard({ title, place, note, featured = false }: CollectionCardProps) {
  return (
    <article className={featured ? `${styles.card} ${styles.featured}` : styles.card}>
      <div className={styles.photo} aria-hidden />
      <h3 className={styles.title}>{title}</h3>
      <p className={styles.note}>{note}</p>
      <p className={styles.meta}>
        <span className={styles.dot} aria-hidden />
        {place}
      </p>
    </article>
  );
}
