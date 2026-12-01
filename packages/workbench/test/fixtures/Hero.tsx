import { Button } from "./Button";
import styles from "./Hero.module.css";

export default function Hero() {
  return (
    <section
      className="
        flex flex-col items-start
        gap-6 px-12 pt-20
        md:flex-row md:gap-12
      "
    >
      {/* Headline stays on two lines at desktop widths */}
      <h1 className="font-display text-7xl leading-none text-ink">Spot good design.</h1>
      <p
        style={{
          maxWidth: 480,
          color: "var(--ink-soft)",
        }}
      >
        Your personal notebook for well-designed objects, and where you found them.
      </p>
      <div className={styles.actions}>
        <Button variant="primary">Start for free</Button>
        <Button variant="ghost" size="medium">
          Explore
        </Button>
      </div>
    </section>
  );
}
