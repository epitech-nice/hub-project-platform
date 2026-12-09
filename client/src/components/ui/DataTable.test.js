import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DataTable from './DataTable';

const columns = [
  { key: 'name', label: 'Nom', sortable: true },
  { key: 'credits', label: 'Crédits', align: 'right', render: (v, row) => `${v} cr. (${row.name})` },
  { key: 'note', label: 'Note' },
];
const rows = [
  { id: 'r1', name: 'Alice', credits: 2, note: 'ok' },
  { id: 'r2', name: 'Bob', credits: 0.5, note: 'à revoir' },
];

describe('DataTable', () => {
  it('renders a header per column and a row per record', () => {
    render(<DataTable columns={columns} rows={rows} rowKey="id" />);

    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Nom', 'Crédits', 'Note']);
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('à revoir')).toBeInTheDocument();
  });

  it('uses the render function of a column with the value and the whole row', () => {
    render(<DataTable columns={columns} rows={rows} rowKey="id" />);

    expect(screen.getByText('2 cr. (Alice)')).toBeInTheDocument();
    expect(screen.getByText('0.5 cr. (Bob)')).toBeInTheDocument();
  });

  it('accepts a function as rowKey', () => {
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => `k-${r.id}`} />);

    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('shows the empty label, spanning every column', () => {
    render(<DataTable columns={columns} rows={[]} rowKey="id" emptyLabel="Rien ici" />);

    expect(screen.getByText('Rien ici').closest('td')).toHaveAttribute('colspan', '3');
  });

  it('defaults the empty label', () => {
    render(<DataTable columns={columns} rows={[]} rowKey="id" />);

    expect(screen.getByText('Aucune donnée')).toBeInTheDocument();
  });

  it('shows five hidden placeholder rows instead of data while loading', () => {
    const { container } = render(<DataTable columns={columns} rows={rows} rowKey="id" loading />);

    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
    expect(screen.queryByText('Aucune donnée')).not.toBeInTheDocument();
    expect(container.querySelectorAll('tbody tr[aria-hidden="true"]')).toHaveLength(5);
    expect(container.querySelectorAll('tbody tr:first-child td')).toHaveLength(3);
  });

  describe('sorting', () => {
    it('exposes aria-sort only on sortable columns, with the current direction', () => {
      const { rerender } = render(<DataTable columns={columns} rows={rows} rowKey="id" sortKey="name" sortDir="desc" />);
      const [name, credits] = screen.getAllByRole('columnheader');

      expect(name).toHaveAttribute('aria-sort', 'descending');
      expect(credits).not.toHaveAttribute('aria-sort');

      rerender(<DataTable columns={columns} rows={rows} rowKey="id" sortKey="name" sortDir="asc" />);
      expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-sort', 'ascending');

      rerender(<DataTable columns={columns} rows={rows} rowKey="id" sortKey="credits" />);
      expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-sort', 'none');
    });

    it('calls onSort with the key of a sortable header, never for a plain one', async () => {
      const onSort = jest.fn();
      render(<DataTable columns={columns} rows={rows} rowKey="id" onSort={onSort} />);

      await userEvent.click(screen.getByRole('columnheader', { name: 'Note' }));
      expect(onSort).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole('columnheader', { name: 'Nom' }));
      expect(onSort).toHaveBeenCalledWith('name');
    });

    it('does not crash when a sortable header is clicked without onSort', async () => {
      render(<DataTable columns={columns} rows={rows} rowKey="id" />);

      await userEvent.click(screen.getByRole('columnheader', { name: 'Nom' }));
    });
  });

  describe('row click', () => {
    it('makes rows focusable and clickable, with Enter and Space as keyboard equivalents', async () => {
      const onRowClick = jest.fn();
      render(<DataTable columns={columns} rows={rows} rowKey="id" onRowClick={onRowClick} />);
      const row = screen.getByText('Alice').closest('tr');

      expect(row).toHaveAttribute('tabindex', '0');
      await userEvent.click(row);
      row.focus();
      await userEvent.keyboard('{Enter}');
      await userEvent.keyboard(' ');
      await userEvent.keyboard('a');

      expect(onRowClick).toHaveBeenCalledTimes(3);
      expect(onRowClick).toHaveBeenCalledWith(rows[0]);
    });

    it('leaves rows inert without onRowClick', () => {
      render(<DataTable columns={columns} rows={rows} rowKey="id" />);

      expect(screen.getByText('Alice').closest('tr')).not.toHaveAttribute('tabindex');
    });
  });

  it('puts the cells of a row in column order', () => {
    render(<DataTable columns={columns} rows={rows} rowKey="id" />);
    const cells = within(screen.getByText('Bob').closest('tr')).getAllByRole('cell');

    expect(cells.map((c) => c.textContent)).toEqual(['Bob', '0.5 cr. (Bob)', 'à revoir']);
  });
});
