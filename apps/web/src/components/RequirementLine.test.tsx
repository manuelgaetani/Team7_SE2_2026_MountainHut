import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RequirementLine } from './RequirementLine.tsx';

describe('RequirementLine', () => {
  it('marks the needs that exclude an ingredient with allergy colours and no text badge', () => {
    render(
      <RequirementLine
        requirement={{
          restrictions: ['GLUTEN_FREE', 'VEGAN'],
          allergies: false,
          description: '',
        }}
      />,
    );

    expect(screen.getByText('Gluten-free').closest('span')).toHaveClass(
      'diet-tag',
      'diet-tag--without',
    );
    expect(screen.getByText('Vegan').closest('span')).toHaveClass('diet-tag');
    expect(screen.getByText('Vegan').closest('span')).not.toHaveClass('diet-tag--without');
    expect(screen.queryByText('Allergies')).not.toBeInTheDocument();
  });

  it('wraps free-text Other requirements in a pill and styles allergy ones apart', () => {
    render(
      <>
        <RequirementLine
          requirement={{ restrictions: [], allergies: true, description: 'Sesame seeds' }}
        />
        <RequirementLine
          requirement={{ restrictions: [], allergies: false, description: 'Low salt' }}
        />
      </>,
    );

    expect(screen.getByText('Sesame seeds').closest('span')).toHaveClass(
      'diet-tag',
      'diet-tag--without',
    );
    expect(screen.getByText('Low salt').closest('span')).toHaveClass('diet-tag');
    expect(screen.getByText('Low salt').closest('span')).not.toHaveClass('diet-tag--without');
  });
});
