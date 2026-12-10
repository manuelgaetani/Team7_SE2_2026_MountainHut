import { useId, useState } from 'react';
import './Menu.css';

export const MIN_GUESTS = 1;

interface GuestStepperProps {
  value: number;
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
  /** The number can also be typed; it is kept between min and max. */
  editable?: boolean;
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
  editable = false,
}: GuestStepperProps) {
  const generated = useId();
  const labelId = `${id ?? generated}-label`;
  // The typed field stays empty while it is being retyped.
  const [cleared, setCleared] = useState(false);

  function type(text: string) {
    const digits = text.replace(/\D/g, '');
    if (text !== '' && digits === '') return;
    setCleared(digits === '');
    onChange(Math.max(min, Math.min(Number(digits), max ?? Number.MAX_SAFE_INTEGER)));
  }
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
        {editable ? (
          <>
            <input
              type="text"
              inputMode="numeric"
              className="stepper__value stepper__input"
              aria-labelledby={labelId}
              value={cleared ? '' : value}
              onFocus={(e) => e.target.select()}
              onChange={(e) => type(e.target.value)}
              onBlur={() => setCleared(false)}
            />
            {/* A text box does not announce the changes made with the buttons. */}
            <span className="visually-hidden" aria-live="polite">
              {value}
            </span>
          </>
        ) : (
          <output className="stepper__value" aria-live="polite" aria-labelledby={labelId}>
            {value}
          </output>
        )}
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
