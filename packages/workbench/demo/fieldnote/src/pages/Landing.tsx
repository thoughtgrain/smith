import { CollectionCard } from "../components/CollectionCard";
import styles from "./Landing.module.css";

export function Landing() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <a href="/" className={styles.brand}>Fieldnote</a>
        <nav aria-label="Main" className={styles.nav}>
          <a href="/collection">Collection</a>
          <a href="/places">Places</a>
          <a href="/about">About</a>
          <a href="/sign-in" className={`pill ${styles.signIn}`}>Sign in</a>
        </nav>
      </header>

      <section className={styles.hero}>
        <p className={styles.eyebrow}>A notebook for objects</p>
        <h1 className={styles.title}>Spot good design, and remember where.</h1>
        <p className={styles.lead}>
          Save the chair in a café, the type on a train ticket, the handle on a hotel door. Fieldnote keeps the photo, the place and why it caught your eye.
        </p>
        <div className={styles.actions}>
          <a href="/start" className={`pill ${styles.primary}`}>Start a notebook</a>
          <a href="/collection" className={`pill ${styles.secondary}`}>See a collection</a>
        </div>
      </section>

      <section aria-labelledby="recent" className={styles.recent}>
        <h2 id="recent" className={styles.heading}>Recently saved</h2>
        <div className={styles.grid}>
          <CollectionCard title="Café chair" place="Tokyo" note="Bent ash, one bolt, and it stacks ten high." featured />
          <CollectionCard title="Ticket stub" place="Zürich" note="Two weights of one grotesque do all the work." />
          <CollectionCard title="Door pull" place="Lisbon" note="Cast brass, worn bright exactly where hands go." />
        </div>
      </section>

      <footer className={styles.footer}>Made with care in a notebook.</footer>
    </main>
  );
}
