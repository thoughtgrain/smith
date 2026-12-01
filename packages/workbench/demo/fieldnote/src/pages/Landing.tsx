import { CollectionCard } from "../components/CollectionCard";

export function Landing() {
  return (
    <main className="flex flex-col bg-paper">
      <header className="flex items-center justify-between border-b border-rule px-12 py-5">
        <a href="/" className="font-display text-2xl text-ink">Fieldnote</a>
        <nav aria-label="Main" className="flex items-center gap-8 text-meta text-ink-soft">
          <a href="/collection">Collection</a>
          <a href="/places">Places</a>
          <a href="/about">About</a>
          <a href="/sign-in" className="rounded-full bg-ink px-4 py-2 text-paper">Sign in</a>
        </nav>
      </header>

      <section className="flex flex-col gap-6 px-12 pb-16 pt-20">
        <p className="text-meta font-semibold text-red">A notebook for objects</p>
        <h1 className="max-w-3xl font-display text-7xl leading-none text-ink">Spot good design, and remember where.</h1>
        <p className="max-w-xl text-body text-ink-soft">
          Save the chair in a café, the type on a train ticket, the handle on a hotel door. Fieldnote keeps the photo, the place and why it caught your eye.
        </p>
        <div className="flex items-center gap-3">
          <a href="/start" className="rounded-full bg-red px-5 py-3 text-body font-semibold text-paper">Start a notebook</a>
          <a href="/collection" className="rounded-full px-5 py-3 text-body text-ink ring-1 ring-rule">See a collection</a>
        </div>
      </section>

      <section aria-labelledby="recent" className="flex flex-col gap-6 border-t border-rule px-12 py-12">
        <h2 id="recent" className="font-display text-3xl text-ink">Recently saved</h2>
        <div className="grid grid-cols-3 gap-6">
          <CollectionCard title="Café chair" place="Tokyo" note="Bent ash, one bolt, and it stacks ten high." featured />
          <CollectionCard title="Ticket stub" place="Zürich" note="Two weights of one grotesque do all the work." />
          <CollectionCard title="Door pull" place="Lisbon" note="Cast brass, worn bright exactly where hands go." />
        </div>
      </section>

      <footer className="px-12 py-8 text-meta text-ink-soft">Made with care in a notebook.</footer>
    </main>
  );
}
