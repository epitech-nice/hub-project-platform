import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FilterChips from './FilterChips';

const options = [
  { value: 'all', label: 'Tous', count: 12 },
  { value: 'pending', label: 'En attente', count: 0 },
  { value: 'done', label: 'Terminés' },
];

describe('FilterChips', () => {
  it('marks only the active chip as pressed', () => {
    render(<FilterChips options={options} value="pending" onChange={() => {}} />);

    expect(screen.getByRole('button', { name: /Tous/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /En attente/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Terminés/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('calls onChange with the value of the clicked chip', async () => {
    const onChange = jest.fn();
    render(<FilterChips options={options} value="all" onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: /Terminés/ }));

    expect(onChange).toHaveBeenCalledWith('done');
  });

  it('shows a count of 0 but no badge when count is undefined', () => {
    render(<FilterChips options={options} value="all" onChange={() => {}} />);

    expect(screen.getByRole('button', { name: 'En attente 0' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Terminés' })).toBeInTheDocument();
  });

  it('renders nothing but the group without options', () => {
    render(<FilterChips onChange={() => {}} />);

    expect(screen.getByRole('group', { name: 'Filtres' })).toBeEmptyDOMElement();
  });
});
