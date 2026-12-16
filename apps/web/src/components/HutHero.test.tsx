import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HutHero } from './HutHero.tsx';

describe('HutHero', () => {
  it('shows the writings of the page, the title as its heading', () => {
    render(<HutHero eyebrow="At the hut" title="Good food." subtitle="Explore the menu." />);

    expect(screen.getByRole('heading', { level: 1, name: 'Good food.' })).toBeInTheDocument();
    expect(screen.getByText('At the hut')).toBeInTheDocument();
    expect(screen.getByText('Explore the menu.')).toBeInTheDocument();
  });
});
