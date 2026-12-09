import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Badge from './Badge';
import Breadcrumb from './Breadcrumb';
import EmptyState from './EmptyState';
import Card from './Card';
import BentoCard from './BentoCard';
import BentoGrid from './BentoGrid';
import IconButton from './IconButton';
import FormActions from './FormActions';
import PageHead from './PageHead';
import ErrorPage from './ErrorPage';
import Skeleton from './Skeleton';
import Dialog from './Dialog';

describe('Badge', () => {
  // jsdom rejette `rgb(var(--token))` comme couleur invalide : les couleurs de statut ne sont pas
  // observables ici, seuls la structure et les classes le sont.
  it('draws a dot only on request, pulsing only for the new variant', () => {
    const { container, rerender } = render(<Badge>X</Badge>);
    expect(container.querySelector('[aria-hidden]')).not.toBeInTheDocument();

    rerender(<Badge dot variant="pending">X</Badge>);
    expect(container.querySelector('[aria-hidden]').className).not.toContain('animate-pulse');

    rerender(<Badge dot variant="new">X</Badge>);
    expect(container.querySelector('[aria-hidden]').className).toContain('animate-pulse');
  });

  it('applies the size, falling back to md', () => {
    const { rerender } = render(<Badge size="sm">X</Badge>);
    expect(screen.getByText('X').className).toContain('px-2 ');

    rerender(<Badge size="enorme">X</Badge>);
    expect(screen.getByText('X').className).toContain('px-2.5');
  });
});

describe('Breadcrumb', () => {
  const items = [{ label: 'Accueil', href: '/' }, { label: 'Projets', href: '/projects' }, { label: 'Détail' }];

  it('links every item but the last, which is the current page', () => {
    render(<Breadcrumb items={items} />);

    expect(screen.getByRole('link', { name: 'Accueil' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Projets' })).toHaveAttribute('href', '/projects');
    expect(screen.queryByRole('link', { name: 'Détail' })).not.toBeInTheDocument();
    expect(screen.getByText('Détail')).toHaveAttribute('aria-current', 'page');
  });

  it('puts a separator between items only', () => {
    render(<Breadcrumb items={items} />);

    expect(screen.getAllByText('·')).toHaveLength(2);
  });

  it('points to # when an intermediate item has no href', () => {
    render(<Breadcrumb items={[{ label: 'Sans lien' }, { label: 'Fin' }]} />);

    expect(screen.getByRole('link', { name: 'Sans lien' })).toHaveAttribute('href', '#');
  });

  it('renders a single item as the current page, and nothing for an empty list', () => {
    const { rerender } = render(<Breadcrumb items={[{ label: 'Seul' }]} />);
    expect(screen.getByText('Seul')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText('·')).not.toBeInTheDocument();

    rerender(<Breadcrumb />);
    expect(screen.getByRole('navigation', { name: "Fil d'Ariane" })).toBeEmptyDOMElement();
  });
});

describe('EmptyState', () => {
  it('shows the title, and the optional parts only when given', () => {
    const { container, rerender } = render(<EmptyState title="Rien" />);
    expect(screen.getByText('Rien')).toBeInTheDocument();
    expect(container.querySelectorAll('p')).toHaveLength(1);

    rerender(<EmptyState title="Rien" sub="Revenez plus tard" icon="📭" action={<button>Créer</button>} />);
    expect(screen.getByText('Revenez plus tard')).toBeInTheDocument();
    expect(screen.getByText('📭')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('button', { name: 'Créer' })).toBeInTheDocument();
  });

  it('applies the size, falling back to md', () => {
    const { container, rerender } = render(<EmptyState title="T" size="lg" />);
    expect(container.firstChild.className).toContain('py-24');

    rerender(<EmptyState title="T" size="xxl" />);
    expect(container.firstChild.className).toContain('py-16');
  });
});

describe('Card', () => {
  it('is an inert container by default', () => {
    render(<Card>contenu</Card>);

    expect(screen.getByText('contenu')).not.toHaveAttribute('role');
    expect(screen.getByText('contenu')).not.toHaveAttribute('tabindex');
  });

  it('becomes a keyboard-operable button when interactive with a click handler', async () => {
    const onClick = jest.fn();
    render(<Card interactive onClick={onClick}>carte</Card>);
    const card = screen.getByRole('button');

    await userEvent.click(card);
    card.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    await userEvent.keyboard('a');

    expect(card).toHaveAttribute('tabindex', '0');
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it('still calls the caller onKeyDown on an interactive card', async () => {
    const onKeyDown = jest.fn();
    render(<Card interactive onClick={() => {}} onKeyDown={onKeyDown}>carte</Card>);

    screen.getByRole('button').focus();
    await userEvent.keyboard('a');

    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });

  it('is not a button when interactive without a click handler', () => {
    render(<Card interactive>carte</Card>);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps the plain handlers when not interactive', async () => {
    const onClick = jest.fn();
    render(<Card onClick={onClick}>carte</Card>);

    await userEvent.click(screen.getByText('carte'));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders as another tag, with its ref, padding and sub-parts', () => {
    const ref = createRef();
    render(
      <Card as="section" ref={ref} padding="none" className="x">
        <Card.Header>H</Card.Header>
        <Card.Body>B</Card.Body>
        <Card.Footer>F</Card.Footer>
      </Card>
    );

    expect(ref.current.tagName).toBe('SECTION');
    expect(ref.current.className).toContain('x');
    expect(ref.current.className).not.toContain('p-5.5');
    expect(screen.getByText('H').className).toContain('border-b');
    expect(screen.getByText('F').className).toContain('border-t');
    expect(screen.getByText('B')).toBeInTheDocument();
  });

  it('falls back to the default padding for an unknown value', () => {
    render(<Card padding="enorme">x</Card>);

    expect(screen.getByText('x').className).toContain('p-5.5');
  });
});

describe('BentoCard / BentoGrid', () => {
  it('applies span and variant, with fallbacks', () => {
    const { rerender } = render(<BentoCard span="large" variant="ghost">x</BentoCard>);
    expect(screen.getByText('x').className).toContain('sm:col-span-2 sm:row-span-2');
    expect(screen.getByText('x').className).toContain('border-dashed');

    rerender(<BentoCard span="?" variant="?">x</BentoCard>);
    expect(screen.getByText('x').className).toContain('bg-surface');
  });

  it('lifts on hover unless told otherwise', () => {
    const { rerender } = render(<BentoCard>x</BentoCard>);
    expect(screen.getByText('x').className).toContain('hover:-translate-y-1');

    rerender(<BentoCard hover={false}>x</BentoCard>);
    expect(screen.getByText('x').className).not.toContain('hover:-translate-y-1');
  });

  it('renders as another tag with its ref', () => {
    const ref = createRef();
    render(<BentoCard as="article" ref={ref}>x</BentoCard>);

    expect(ref.current.tagName).toBe('ARTICLE');
  });

  it('maps cols and gap to grid classes, falling back to auto and md', () => {
    const { rerender } = render(<BentoGrid cols={4} gap="sm">x</BentoGrid>);
    expect(screen.getByText('x').className).toContain('lg:grid-cols-4');
    expect(screen.getByText('x').className).toContain('gap-3');

    rerender(<BentoGrid cols={9} gap="?">x</BentoGrid>);
    expect(screen.getByText('x').className).toContain('lg:grid-cols-3');
    expect(screen.getByText('x').className).toContain('gap-5');
  });
});

describe('IconButton', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('is a named, non-submitting button that reacts to clicks', async () => {
    const onClick = jest.fn();
    render(<IconButton aria-label="Supprimer" onClick={onClick}>x</IconButton>);

    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }));

    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('warns in development when the accessible name is missing', () => {
    render(<IconButton>x</IconButton>);

    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('aria-label'));
  });

  it('forwards the ref and falls back to default variant and size', () => {
    const ref = createRef();
    render(<IconButton ref={ref} aria-label="a" variant="?" size="?">x</IconButton>);

    expect(ref.current).toBe(screen.getByRole('button'));
    expect(ref.current.className).toContain('bg-surface-2');
    expect(ref.current.className).toContain('h-10 w-10');
  });

  it('is inert when disabled', async () => {
    const onClick = jest.fn();
    render(<IconButton aria-label="a" disabled onClick={onClick}>x</IconButton>);

    await userEvent.click(screen.getByRole('button'));

    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('FormActions', () => {
  it('aligns right by default and honours left and between', () => {
    const { rerender } = render(<FormActions>x</FormActions>);
    expect(screen.getByText('x').className).toContain('justify-end');

    rerender(<FormActions align="left">x</FormActions>);
    expect(screen.getByText('x').className).toContain('justify-start');

    rerender(<FormActions align="between">x</FormActions>);
    expect(screen.getByText('x').className).toContain('justify-between');

    rerender(<FormActions align="?">x</FormActions>);
    expect(screen.getByText('x').className).toContain('justify-end');
  });

  it('sticks to the bottom only when asked', () => {
    const { rerender } = render(<FormActions>x</FormActions>);
    expect(screen.getByText('x').className).not.toContain('sticky');

    rerender(<FormActions sticky>x</FormActions>);
    expect(screen.getByText('x').className).toContain('sticky bottom-0');
  });
});

describe('PageHead', () => {
  it('shows the title as the level 1 heading, and the optional parts only when given', () => {
    const { container, rerender } = render(<PageHead title="Mes projets" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Mes projets' })).toBeInTheDocument();
    expect(container.querySelectorAll('p')).toHaveLength(0);

    rerender(<PageHead title="T" sub="Sous-titre" back={<a href="/">Retour</a>} actions={<button>Créer</button>} border />);
    expect(screen.getByText('Sous-titre')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Retour' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Créer' })).toBeInTheDocument();
    expect(container.firstChild.className).toContain('border-b');
  });
});

describe('ErrorPage', () => {
  it('shows the title, hiding the decorative code from assistive technologies', () => {
    render(<ErrorPage code="404" title="Page introuvable" sub="Elle a disparu" action={<a href="/">Accueil</a>} />);

    expect(screen.getByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument();
    expect(screen.getByText('404')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Elle a disparu')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Accueil' })).toBeInTheDocument();
  });

  it('omits the optional parts', () => {
    const { container } = render(<ErrorPage title="Erreur" />);

    expect(container.querySelectorAll('p')).toHaveLength(0);
  });
});

describe('Skeleton', () => {
  it('is hidden from assistive technologies and takes its dimensions', () => {
    const { container } = render(<Skeleton width={120} height="2rem" />);
    const el = container.firstChild;

    expect(el).toHaveAttribute('aria-hidden', 'true');
    expect(el.style.width).toBe('120px');
    expect(el.style.height).toBe('2rem');
    expect(el.style.display).toBe('block');
  });

  it.each([
    ['rect', 'rounded-md'],
    ['circle', 'rounded-full'],
    ['text', 'h-4'],
  ])('shapes the %s variant', (variant, cls) => {
    const { container } = render(<Skeleton variant={variant} />);

    expect(container.firstChild.className).toContain(cls);
  });
});

describe('Dialog', () => {
  beforeEach(() => {
    window.scrollTo = jest.fn();
  });

  it('is a small modal that forwards its content, title and close handler', async () => {
    const onClose = jest.fn();
    render(<Dialog open onClose={onClose} title="Confirmer" footer={<button>Oui</button>}>Sûr ?</Dialog>);

    expect(screen.getByRole('dialog', { name: 'Confirmer' })).toBeInTheDocument();
    expect(screen.getByText('Sûr ?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Oui' })).toBeInTheDocument();
    expect(screen.getByRole('dialog').querySelector('.sm\\:max-w-sm')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when closed', () => {
    render(<Dialog open={false} title="T">x</Dialog>);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
