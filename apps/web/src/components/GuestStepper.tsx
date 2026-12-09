import { useId } from 'react';

export const MIN_GUESTS = 1;

interface GuestStepperProps {
  value: number;
  /** Lower bound, MIN_GUESTS by default. */
  min?: number;
  /** Lower bound, MIN_GUESTS by default. */
  min?: number;
  /** Upper bound; undefined means no limit. */
  max?: number;
  onChange: (guests: number) => void;
  label?: string;
  hint?: string | null;
  id?: string;
  /** Accessible names of the two buttons. */
  fewerLabel?: string;
  moreLabel?: string;
}

export function GuestStepper({
  value,
  min = MIN_GUESTS,
  max,
  onChange,
  label = 'How many people are in your party?',
  hint = 'Children included',
  id,
  fewerLabel = 'Fewer guests',
  moreLabel = 'More guests',
}: GuestStepperProps) {
  const generated = useId();
  const labelId = `${id ?? generated}-label`;
  return (
    <section className="field field--row" id={id}>
      <div>
        <h3 id={labelId} className="field__label">
          {label}
        </h3>
        {hint && <p className="field__hint">{hint}</p>}
      </div>
      <div className="stepper">
        <button
          type="button"
          className="stepper__btn"
          aria-label={fewerLabel}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </button>
        <output className="stepper__value" aria-live="polite" aria-labelledby={labelId}>
          {value}
        </output>
        <button
          type="button"
          className="stepper__btn"
          aria-label={moreLabel}
          disabled={max !== undefined && value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </button>
      </div>
    </section>
  );
}
