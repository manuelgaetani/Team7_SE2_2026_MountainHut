import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BookingSentDialog } from './BookingSentDialog.tsx';

describe('BookingSentDialog', () => {
  it('renders summary and title and focuses the Done button', () => {
    const onClose = vi.fn();
    render(<BookingSentDialog summary="Tue 15 Jan · 19:00 · 3 people" onClose={onClose} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Tue 15 Jan · 19:00 · 3 people')).toBeInTheDocument();
    expect(screen.getByText('Booking request sent')).toBeInTheDocument();
    expect(screen.getByText('Awaiting confirmation')).toBeInTheDocument();

    const gotItBtn = screen.getByRole('button', { name: 'Done' });
    expect(gotItBtn).toHaveFocus();
  });

  it('says where the booking can be changed or cancelled', () => {
    render(<BookingSentDialog summary="Test" onClose={vi.fn()} />);

    expect(
      screen.getByText(
        'To change or cancel it later, open the profile icon and choose My bookings.',
      ),
    ).toBeInTheDocument();
  });

  it('shows no requirements section when there are none', () => {
    render(<BookingSentDialog summary="Test" onClose={vi.fn()} />);
    expect(screen.queryByText('Dietary requirements')).not.toBeInTheDocument();
  });

  it('lists the requirements in order and marks only the ones with allergies', () => {
    render(
      <BookingSentDialog
        summary="Test"
        requirements={[
          {
            key: 1,
            restrictions: [],
            other: true,
            allergies: true,
            description: '1 vegan, peanut allergy',
          },
          { key: 2, restrictions: [], other: true, allergies: false, description: '2 vegetarians' },
        ]}
        onClose={vi.fn()}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['1 vegan, peanut allergy', '2 vegetarians']);
    expect(items[0].querySelector('.diet-tag--without')).toHaveTextContent(
      '1 vegan, peanut allergy',
    );
    expect(items[1].querySelector('.diet-tag--without')).toBeNull();
  });

  it('calls onClose when close button or Done button is clicked', () => {
    const onClose = vi.fn();
    const { rerender } = render(<BookingSentDialog summary="Test" onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<BookingSentDialog summary="Test" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('calls onClose when Escape key is pressed, but ignores other keys', () => {
    const onClose = vi.fn();
    render(<BookingSentDialog summary="Test" onClose={onClose} />);

    fireEvent.keyDown(document, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when clicking backdrop directly, but not when clicking inside dialog', () => {
    const onClose = vi.fn();
    render(<BookingSentDialog summary="Test" onClose={onClose} />);

    const backdrop = screen.getByRole('presentation');
    const dialog = screen.getByRole('dialog');

    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
