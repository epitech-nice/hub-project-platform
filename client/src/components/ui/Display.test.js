import { render, screen, act, fireEvent } from '@testing-library/react';
import Progress from './Progress';
import KpiCard from './KpiCard';
import Tooltip from './Tooltip';
import TableToolbar from './TableToolbar';
import userEvent from '@testing-library/user-event';

describe('Progress (linear)', () => {
  it('exposes the value and the maximum, and fills the matching share', () => {
    const { container } = render(<Progress value={30} max={60} label="Avancement" />);

    const bar = screen.getByRole('progressbar', { name: 'Avancement' });
    expect(bar).toHaveAttribute('aria-valuenow', '30');
    expect(bar).toHaveAttribute('aria-valuemax', '60');
    expect(container.querySelector('[style]').style.width).toBe('50%');
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('clamps below 0 and above the maximum', () => {
    const { container, rerender } = render(<Progress value={-5} />);
    expect(container.querySelector('[style]').style.width).toBe('0%');

    rerender(<Progress value={250} />);
    expect(container.querySelector('[style]').style.width).toBe('100%');
  });

  it('shows no caption without a label', () => {
    render(<Progress value={10} />);

    expect(screen.queryByText('10%')).not.toBeInTheDocument();
  });

  it('rounds the displayed percentage', () => {
    render(<Progress value={1} max={3} label="Un tiers" />);

    expect(screen.getByText('33%')).toBeInTheDocument();
  });
});

describe('Progress (circular)', () => {
  it('shows the rounded percentage and a labelled progressbar', () => {
    render(<Progress variant="circular" value={2} max={3} label="Crédits" />);

    expect(screen.getByRole('progressbar', { name: 'Crédits' })).toHaveAttribute('aria-valuenow', '2');
    expect(screen.getByText('67%')).toBeInTheDocument();
    expect(screen.getByText('Crédits')).toBeInTheDocument();
  });

  it('names itself with the percentage when there is no label', () => {
    render(<Progress variant="circular" value={40} />);

    expect(screen.getByRole('progressbar', { name: '40%' })).toBeInTheDocument();
  });

  it('draws the ring proportionally: empty at 0, full at the maximum', () => {
    const { container, rerender } = render(<Progress variant="circular" value={0} />);
    const arc = () => container.querySelectorAll('circle')[1];
    const circumference = Number(arc().getAttribute('stroke-dasharray'));

    expect(Number(arc().getAttribute('stroke-dashoffset'))).toBeCloseTo(circumference);

    rerender(<Progress variant="circular" value={100} />);
    expect(Number(arc().getAttribute('stroke-dashoffset'))).toBeCloseTo(0);

    rerender(<Progress variant="circular" value={25} />);
    expect(Number(arc().getAttribute('stroke-dashoffset'))).toBeCloseTo(circumference * 0.75);
  });
});

describe('KpiCard', () => {
  it('shows the label and the value, including a value of 0', () => {
    render(<KpiCard label="Projets" value={0} />);

    expect(screen.getByText('Projets')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  it('shows the optional parts only when given', () => {
    const { container, rerender } = render(<KpiCard label="L" value="1" />);
    expect(container.querySelectorAll('p')).toHaveLength(2);
    expect(container.querySelector('svg')).not.toBeInTheDocument();

    rerender(<KpiCard label="L" value="1" sub="ce mois" icon={<i>I</i>} trend="up" trendLabel="+12 %" />);
    expect(screen.getByText('ce mois')).toBeInTheDocument();
    expect(screen.getByText('I')).toBeInTheDocument();
    expect(screen.getByText('+12 %')).toBeInTheDocument();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it.each([
    ['up', 'text-status-approved-text'],
    ['down', 'text-status-rejected-text'],
    ['neutral', 'text-text-dim'],
  ])('colours a %s trend', (trend, cls) => {
    render(<KpiCard label="L" value="1" trend={trend} trendLabel="t" />);

    expect(screen.getByText('t').parentElement.className).toContain(cls);
  });

  it('draws a different arrow for each direction', () => {
    const path = (trend) => {
      const { container, unmount } = render(<KpiCard label="L" value="1" trend={trend} />);
      const d = container.querySelector('svg path').getAttribute('d');
      unmount();
      return d;
    };

    expect(new Set([path('up'), path('down'), path('neutral')]).size).toBe(3);
  });

  it('shows a trend label alone, without an arrow', () => {
    const { container } = render(<KpiCard label="L" value="1" trendLabel="stable" />);

    expect(screen.getByText('stable')).toBeInTheDocument();
    expect(container.querySelector('svg')).not.toBeInTheDocument();
  });

  it('applies the variant colours, falling back to default for an unknown one', () => {
    const { container, rerender } = render(<KpiCard label="L" value="1" variant="danger" />);
    expect(container.firstChild.className).toContain('bg-status-rejected-bg/30');

    rerender(<KpiCard label="L" value="1" variant="nimporte" />);
    expect(container.firstChild.className).toContain('bg-surface');
  });
});

describe('Tooltip', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const setup = (props) => render(<Tooltip content="Aide" {...props}><button>Cible</button></Tooltip>);
  const wrapper = () => screen.getByRole('button', { name: 'Cible' }).parentElement;

  it('appears after the delay on hover and disappears on leave', () => {
    setup();

    fireEvent.mouseEnter(wrapper());
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    act(() => jest.advanceTimersByTime(399));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Aide');

    fireEvent.mouseLeave(wrapper());
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('never appears when the pointer leaves before the delay', () => {
    setup();

    fireEvent.mouseEnter(wrapper());
    fireEvent.mouseLeave(wrapper());
    act(() => jest.advanceTimersByTime(1000));

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('also works with the keyboard focus', () => {
    setup({ delay: 0 });

    fireEvent.focus(screen.getByRole('button'));
    act(() => jest.advanceTimersByTime(0));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.blur(screen.getByRole('button'));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('describes the target by the tooltip while visible only', () => {
    setup({ delay: 0 });
    expect(wrapper()).not.toHaveAttribute('aria-describedby');

    fireEvent.mouseEnter(wrapper());
    act(() => jest.advanceTimersByTime(0));

    expect(wrapper()).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);
  });

  it('stays hidden after leaving even when hover and focus both started a timer', () => {
    setup();

    fireEvent.mouseEnter(wrapper());
    fireEvent.focus(screen.getByRole('button'));
    fireEvent.mouseLeave(wrapper());
    fireEvent.blur(screen.getByRole('button'));
    act(() => jest.advanceTimersByTime(1000));

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows nothing when there is no content', () => {
    setup({ content: undefined, delay: 0 });

    fireEvent.mouseEnter(wrapper());
    act(() => jest.advanceTimersByTime(0));

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('flashes briefly on touch', () => {
    setup();

    fireEvent.touchStart(wrapper());
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(1200));

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it.each([
    ['top', 'bottom-full'],
    ['bottom', 'top-full'],
    ['left', 'right-full'],
    ['right', 'left-full'],
    ['ailleurs', 'bottom-full'],
  ])('places the %s tooltip with %s', (placement, cls) => {
    setup({ placement, delay: 0 });

    fireEvent.mouseEnter(wrapper());
    act(() => jest.advanceTimersByTime(0));

    expect(screen.getByRole('tooltip').className).toContain(cls);
  });
});

describe('TableToolbar', () => {
  it('shows the search only when a handler is given and reports what is typed', async () => {
    const onSearch = jest.fn();
    const { rerender } = render(<TableToolbar />);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();

    rerender(<TableToolbar search="" onSearch={onSearch} />);
    await userEvent.type(screen.getByRole('searchbox'), 'ab');

    expect(onSearch).toHaveBeenNthCalledWith(1, 'a');
    expect(onSearch).toHaveBeenNthCalledWith(2, 'b');
  });

  it('reports the text as typed, without trimming it', () => {
    const onSearch = jest.fn();
    render(<TableToolbar search="" onSearch={onSearch} />);

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ab ' } });

    expect(onSearch).toHaveBeenCalledWith('ab ');
  });

  it('shows the current search and uses the placeholder as accessible name', () => {
    render(<TableToolbar search="alice" onSearch={() => {}} searchPlaceholder="Chercher un étudiant" />);

    expect(screen.getByRole('searchbox', { name: 'Chercher un étudiant' })).toHaveValue('alice');
  });

  it('defaults the placeholder', () => {
    render(<TableToolbar onSearch={() => {}} />);

    expect(screen.getByPlaceholderText('Rechercher…')).toBeInTheDocument();
  });

  it('renders the filter and action slots only when given', () => {
    const { container, rerender } = render(<TableToolbar />);
    expect(container.firstChild.children).toHaveLength(1);

    rerender(<TableToolbar actions={<button>Exporter</button>}><span>Filtres</span></TableToolbar>);
    expect(screen.getByText('Filtres')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exporter' })).toBeInTheDocument();
  });
});
