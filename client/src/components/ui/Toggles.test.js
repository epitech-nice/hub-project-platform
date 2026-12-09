import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Checkbox from './Checkbox';
import Switch from './Switch';

describe.each([
  ['Checkbox', Checkbox, 'checkbox'],
  ['Switch', Switch, 'switch'],
])('%s', (_name, Component, role) => {
  it('is named by its label and described by its description', () => {
    render(<Component label="Notifications" description="Par email" checked={false} onChange={() => {}} />);

    expect(screen.getByRole(role, { name: /Notifications/ })).toBeInTheDocument();
    expect(screen.getByText('Par email')).toBeInTheDocument();
  });

  it('reflects checked and calls onChange when clicked through its label', async () => {
    const onChange = jest.fn();
    render(<Component label="Option" checked onChange={onChange} />);

    expect(screen.getByRole(role)).toBeChecked();
    await userEvent.click(screen.getByText('Option'));

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not react when disabled', async () => {
    const onChange = jest.fn();
    render(<Component label="Option" checked={false} disabled onChange={onChange} />);

    await userEvent.click(screen.getByText('Option'));

    expect(screen.getByRole(role)).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('forwards extra props to the input', () => {
    render(<Component label="Option" checked={false} onChange={() => {}} name="opt" data-testid="champ" />);

    expect(screen.getByTestId('champ')).toHaveAttribute('name', 'opt');
  });

  it('renders no text block without label nor description', () => {
    const { container } = render(<Component aria-label="Muet" checked={false} onChange={() => {}} />);

    expect(container.querySelector('label > div:not(.relative)')).toBeNull();
  });

  it('gives two instances distinct ids', () => {
    render(<><Component label="A" checked={false} onChange={() => {}} /><Component label="B" checked={false} onChange={() => {}} /></>);
    const [a, b] = screen.getAllByRole(role);

    expect(a.id).not.toBe(b.id);
  });
});

describe('Switch', () => {
  it('exposes its state through aria-checked', () => {
    const { rerender } = render(<Switch label="S" checked onChange={() => {}} />);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');

    rerender(<Switch label="S" checked={false} onChange={() => {}} />);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });
});
