import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RequirementLine } from './RequirementLine.tsx';

describe('RequirementLine', () => {
  it('marks the needs that exclude an ingredient apart from the others', () => {
    render(
      <RequirementLine
        requirement={{
          restrictions: ['GLUTEN_FREE', 'VEGAN'],
          allergies: false,
          description: '',
        }}
      />,
    );

    expect(screen.getByText('Gluten-free').closest('span')).toHaveClass('diet-tag--without');
    expect(screen.getByText('Vegan').closest('span')).not.toHaveClass('diet-tag--without');
  });
});
