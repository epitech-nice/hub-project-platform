import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Link from 'next/link';
import Button from './Button';

describe('Button', () => {
  it('is a plain button that does not submit forms by default', () => {
    render(<Button>Envoyer</Button>);

    expect(screen.getByRole('button', { name: 'Envoyer' })).toHaveAttribute('type', 'button');
  });

  it('can be made a submit button', () => {
    render(<Button type="submit">Envoyer</Button>);

    expect(screen.getByRole('button')).toHaveAttribute('type', 'submit');
  });

  it('calls onClick', async () => {
    const onClick = jest.fn();
    render(<Button onClick={onClick}>Ok</Button>);

    await userEvent.click(screen.getByRole('button'));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('is inert when disabled', async () => {
    const onClick = jest.fn();
    render(<Button disabled onClick={onClick}>Ok</Button>);

    await userEvent.click(screen.getByRole('button'));

    expect(screen.getByRole('button')).toBeDisabled();
    expect(screen.getByRole('button')).toHaveAttribute('aria-disabled', 'true');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is disabled and shows a spinner while loading, keeping its label', async () => {
    const onClick = jest.fn();
    const { container } = render(<Button loading onClick={onClick}>Enregistrer</Button>);

    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(screen.getByRole('button')).toBeDisabled();
    expect(container.querySelector('svg.animate-spin')).toBeInTheDocument();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('shows no spinner and no aria-disabled when idle', () => {
    const { container } = render(<Button>Ok</Button>);

    expect(container.querySelector('svg')).not.toBeInTheDocument();
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-disabled');
  });

  it('falls back to the primary variant and the md size for unknown values', () => {
    render(<Button variant="inconnu" size="xxl">Ok</Button>);

    expect(screen.getByRole('button').className).toContain('bg-primary text-white');
    expect(screen.getByRole('button').className).toContain('h-10');
  });

  it('applies the requested variant, size and extra class', () => {
    render(<Button variant="danger" size="sm" className="mon-extra">Ok</Button>);
    const cls = screen.getByRole('button').className;

    expect(cls).toContain('bg-danger');
    expect(cls).toContain('h-8');
    expect(cls).toContain('mon-extra');
  });

  it('forwards the ref to the DOM node', () => {
    const ref = createRef();
    render(<Button ref={ref}>Ok</Button>);

    expect(ref.current).toBe(screen.getByRole('button'));
  });

  describe('as a link', () => {
    it('renders an anchor with href, without a button type', () => {
      render(<Button as="a" href="/projets">Voir</Button>);
      const link = screen.getByRole('link', { name: 'Voir' });

      expect(link).toHaveAttribute('href', '/projets');
      expect(link).not.toHaveAttribute('type');
    });

    it('works with the Next link too', () => {
      render(<Button as={Link} href="/projets">Voir</Button>);

      expect(screen.getByRole('link', { name: 'Voir' })).toHaveAttribute('href', '/projets');
    });

    it('drops the href, leaves the tab order and ignores the pointer when disabled', () => {
      render(<Button as="a" href="/projets" disabled>Voir</Button>);
      const link = screen.getByText('Voir');

      expect(link).not.toHaveAttribute('href');
      expect(link).toHaveAttribute('tabindex', '-1');
      expect(link).toHaveAttribute('aria-disabled', 'true');
      expect(link.className).toContain('pointer-events-none');
    });

    it('does not apply the disabled link styling to an enabled link', () => {
      render(<Button as="a" href="/x">Voir</Button>);

      expect(screen.getByRole('link').className).not.toContain('pointer-events-none');
    });
  });
});
