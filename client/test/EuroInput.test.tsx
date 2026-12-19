import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EuroInput } from '../src/components/ui/EuroInput';

function StatefulEuroInput({
  initialCents,
  onChangeSpy,
}: {
  initialCents: number;
  onChangeSpy: (cents: number) => void;
}) {
  const [value, setValue] = useState(initialCents);
  return (
    <EuroInput
      valueCents={value}
      onChangeCents={(cents) => {
        setValue(cents);
        onChangeSpy(cents);
      }}
    />
  );
}

describe('EuroInput', () => {
  it('formats initial cents in German decimal format', () => {
    render(<EuroInput valueCents={125050} onChangeCents={() => {}} />);
    expect(screen.getByRole('textbox')).toHaveValue('1250,50');
  });

  it('parses German thousands integer and decimal values', async () => {
    const user = userEvent.setup();
    const onChangeCents = vi.fn();
    render(<StatefulEuroInput initialCents={0} onChangeSpy={onChangeCents} />);

    const input = screen.getByRole('textbox');
    await user.clear(input);
    await user.type(input, '1.250');
    await user.tab();

    expect(onChangeCents).toHaveBeenLastCalledWith(125000);
    expect(input).toHaveValue('1250,00');

    onChangeCents.mockClear();
    await user.click(input);
    await user.clear(input);
    await user.type(input, '1.250,50');
    await user.tab();

    expect(onChangeCents).toHaveBeenLastCalledWith(125050);
    expect(input).toHaveValue('1250,50');
  });

  it('reverts invalid input on blur and sets 0 when cleared', async () => {
    const user = userEvent.setup();
    const onChangeCents = vi.fn();
    render(<EuroInput valueCents={85000} onChangeCents={onChangeCents} />);

    const input = screen.getByRole('textbox');
    await user.click(input);
    await user.clear(input);
    expect(onChangeCents).toHaveBeenLastCalledWith(0);

    onChangeCents.mockClear();
    await user.type(input, '1.250.50');
    await user.tab();
    expect(input).toHaveValue('850,00');
    expect(onChangeCents).not.toHaveBeenCalledWith(12505000);
  });
});
