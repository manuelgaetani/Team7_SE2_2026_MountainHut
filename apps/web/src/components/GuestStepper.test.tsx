import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GuestStepper } from './GuestStepper.tsx';

describe('GuestStepper', () => {
  it('has no upper bound when max is undefined', () => {
    render(<GuestStepper value={99} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'More guests' })).toBeEnabled();
  });

  it('disables More guests at max and Fewer guests at the minimum', () => {
    render(<GuestStepper value={1} max={1} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'More guests' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Fewer guests' })).toBeDisabled();
  });

  it('calls onChange with the new value', () => {
    const onChange = vi.fn();
    render(<GuestStepper value={2} max={5} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'More guests' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fewer guests' }));
    expect(onChange).toHaveBeenNthCalledWith(1, 3);
    expect(onChange).toHaveBeenNthCalledWith(2, 1);
  });

  it('labels the value with the default label and shows the default hint', () => {
    render(<GuestStepper value={3} onChange={vi.fn()} />);
    expect(screen.getByLabelText('How many people are in your party?')).toHaveTextContent('3');
    expect(screen.getByText('Children included')).toBeInTheDocument();
  });

  it('accepts a custom label and hides the hint when null', () => {
    render(<GuestStepper value={3} onChange={vi.fn()} label="Party size" hint={null} />);
    expect(screen.getByLabelText('Party size')).toHaveTextContent('3');
    expect(screen.queryByText('Children included')).not.toBeInTheDocument();
  });

  // MH-23: the party size of a hike cannot go below the members already given, plus the hiker.
  describe('min', () => {
    it('disables Fewer guests at the given minimum, not at 1', () => {
      render(<GuestStepper value={3} min={3} onChange={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Fewer guests' })).toBeDisabled();
    });

    it('allows going down while above the given minimum', () => {
      const onChange = vi.fn();
      render(<GuestStepper value={4} min={3} onChange={onChange} />);
      fireEvent.click(screen.getByRole('button', { name: 'Fewer guests' }));
      expect(onChange).toHaveBeenCalledWith(3);
    });

    it('keeps 1 as the minimum when none is given', () => {
      render(<GuestStepper value={2} onChange={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Fewer guests' })).toBeEnabled();
    });
  });

  it('still announces the number when it can be typed', () => {
    const { container } = render(<GuestStepper value={3} editable onChange={vi.fn()} />);
    expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent('3');
  });
});

// MH-13: the staff can also type the number of people of a reservation.
describe('GuestStepper, typed number', () => {
  const field = () => screen.getByRole('textbox', { name: 'People' });
  const type = (value: string) => fireEvent.change(field(), { target: { value } });

  function renderEditable(min?: number) {
    const onChange = vi.fn();
    render(
      <GuestStepper value={4} min={min} max={8} editable label="People" onChange={onChange} />,
    );
    return onChange;
  }

  it('shows no text field unless it is editable', () => {
    render(<GuestStepper value={4} onChange={vi.fn()} />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it.each([
    ['a number in the range', '6', 6],
    ['the maximum', '8', 8],
    ['more than the maximum', '9', 8],
    ['zero, below the minimum', '0', 1],
    ['a number mixed with other characters', '5 people', 5],
  ])('takes %s', (_case, text, expected) => {
    const onChange = renderEditable();
    type(text);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it('keeps the number at the given minimum', () => {
    const onChange = renderEditable(3);
    type('2');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(3);
  });

  it('has no upper bound without a maximum', () => {
    const onChange = vi.fn();
    render(<GuestStepper value={4} editable label="People" onChange={onChange} />);
    type('500');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(500);
  });

  it('ignores a text without digits', () => {
    const onChange = renderEditable();
    type('abc');
    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue('4');
  });

  it('stays empty while it is retyped and shows the number again when it is left', () => {
    const onChange = renderEditable();
    type('');
    expect(field()).toHaveValue('');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(1);
    fireEvent.blur(field());
    expect(field()).toHaveValue('4');
  });

  it('selects the number on focus, so typing replaces it', () => {
    renderEditable();
    const input = field() as HTMLInputElement;
    input.setSelectionRange(1, 1);
    fireEvent.focus(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 1]);
  });
});
