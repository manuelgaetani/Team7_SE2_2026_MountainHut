import './HutHero.css';

interface HutHeroProps {
  eyebrow: string;
  title: string;
  subtitle: string;
}

// The photo header of the pages of the hut: short, so the actions of the page come first.
export function HutHero({ eyebrow, title, subtitle }: HutHeroProps) {
  return (
    <section className="hero">
      <div className="hero__inner">
        <p className="hero__eyebrow">{eyebrow}</p>
        <h1 className="hero__title">{title}</h1>
        <p className="hero__subtitle">{subtitle}</p>
      </div>
    </section>
  );
}
