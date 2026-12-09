import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Pagination from './Pagination';

describe('Pagination', () => {
  it('disables Précédente on the first page and calls onChange(page + 1) on Suivante', async () => {
    const onChange = jest.fn();
    render(<Pagination page={1} totalPages={3} onChange={onChange} />);

    expect(screen.getByRole('button', { name: 'Page précédente' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Page suivante' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('disables Suivante on the last page and calls onChange(page - 1) on Précédente', async () => {
    const onChange = jest.fn();
    render(<Pagination page={3} totalPages={3} onChange={onChange} />);

    expect(screen.getByRole('button', { name: 'Page suivante' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Page précédente' }));

    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('enables both buttons in the middle', () => {
    render(<Pagination page={2} totalPages={3} onChange={() => {}} />);

    expect(screen.getByRole('button', { name: 'Page précédente' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Page suivante' })).toBeEnabled();
  });

  it('disables both buttons when there is a single page', () => {
    render(<Pagination page={1} totalPages={1} onChange={() => {}} />);

    expect(screen.getByRole('button', { name: 'Page précédente' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Page suivante' })).toBeDisabled();
  });

  it('shows the current page and the total in both layouts', () => {
    render(<Pagination page={2} totalPages={5} />);

    expect(screen.getByText('2/5')).toBeInTheDocument();
    expect(screen.getByText(/sur 5/)).toBeInTheDocument();
  });

  it('does not crash without onChange', async () => {
    render(<Pagination page={2} totalPages={3} />);

    await userEvent.click(screen.getByRole('button', { name: 'Page suivante' }));
  });

  it('defaults to a single page', () => {
    render(<Pagination />);

    expect(screen.getByText('1/1')).toBeInTheDocument();
  });
});
