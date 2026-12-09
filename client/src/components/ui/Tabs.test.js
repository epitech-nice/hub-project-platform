import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Tabs from './Tabs';

const items = [
  { id: 'a', label: 'Alpha', content: <p>Contenu A</p> },
  { id: 'b', label: 'Beta', content: <p>Contenu B</p> },
  { id: 'c', label: 'Gamma', content: <p>Contenu C</p> },
];

const tab = (name) => screen.getByRole('tab', { name });

describe('Tabs', () => {
  it('opens the first tab by default and shows only its panel', () => {
    render(<Tabs items={items} />);

    expect(tab('Alpha')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Contenu A')).toBeInTheDocument();
    expect(screen.queryByText('Contenu B')).not.toBeInTheDocument();
  });

  it('honours defaultValue', () => {
    render(<Tabs items={items} defaultValue="c" />);

    expect(tab('Gamma')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Contenu C')).toBeInTheDocument();
  });

  it('switches panel on click and links tab and panel by ARIA ids', async () => {
    render(<Tabs items={items} />);

    await userEvent.click(tab('Beta'));

    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('Contenu B');
    expect(panel).toHaveAttribute('aria-labelledby', tab('Beta').id);
    expect(tab('Beta')).toHaveAttribute('aria-controls', panel.id);
  });

  it('keeps only the selected tab in the tab order (roving tabindex)', async () => {
    render(<Tabs items={items} />);

    expect(tab('Alpha')).toHaveAttribute('tabindex', '0');
    expect(tab('Beta')).toHaveAttribute('tabindex', '-1');
  });

  it('moves with the arrow keys, wrapping around, and moves the focus too', async () => {
    render(<Tabs items={items} />);
    tab('Alpha').focus();

    await userEvent.keyboard('{ArrowLeft}');
    expect(tab('Gamma')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Gamma')).toHaveFocus();

    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Alpha')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Alpha')).toHaveFocus();

    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Beta')).toHaveAttribute('aria-selected', 'true');
  });

  it('jumps to the first and last tabs with Home and End', async () => {
    render(<Tabs items={items} defaultValue="b" />);
    tab('Beta').focus();

    await userEvent.keyboard('{End}');
    expect(tab('Gamma')).toHaveAttribute('aria-selected', 'true');

    await userEvent.keyboard('{Home}');
    expect(tab('Alpha')).toHaveAttribute('aria-selected', 'true');
  });

  it('ignores other keys', async () => {
    render(<Tabs items={items} />);
    tab('Alpha').focus();

    await userEvent.keyboard('{ArrowDown}x');

    expect(tab('Alpha')).toHaveAttribute('aria-selected', 'true');
  });

  it('renders an empty list without a panel and without crashing', () => {
    render(<Tabs />);

    expect(screen.getByRole('tablist')).toBeEmptyDOMElement();
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
  });
});
