import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Modal from './Modal';

const setup = (props = {}) =>
  render(
    <div>
      <button>Ouvrir</button>
      <Modal open onClose={props.onClose ?? (() => {})} title="Titre" footer={<button>Valider</button>} {...props}>
        <input aria-label="Champ" />
      </Modal>
    </div>
  );

describe('Modal', () => {
  // jsdom n'implémente pas window.scrollTo, que le verrou de défilement appelle à la fermeture
  beforeEach(() => {
    window.scrollTo = jest.fn();
  });

  it('renders nothing when closed', () => {
    render(<Modal open={false} title="Titre">contenu</Modal>);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
  });

  it('renders a labelled dialog in the body, with its content and footer', () => {
    setup();

    const dialog = screen.getByRole('dialog', { name: 'Titre' });
    expect(dialog.parentElement).toBe(document.body);
    expect(screen.getByLabelText('Champ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Valider' })).toBeInTheDocument();
  });

  it('has no accessible name and no heading without a title, and no footer area without footer', () => {
    render(<Modal open onClose={() => {}}>corps</Modal>);

    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-labelledby');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('closes with the cross, the backdrop and Escape, but not with other keys', async () => {
    const onClose = jest.fn();
    setup({ onClose });

    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('dialog').querySelector('[aria-hidden="true"].absolute'));
    expect(onClose).toHaveBeenCalledTimes(2);

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(3);

    await userEvent.keyboard('a{Enter}');
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('does not close when the panel itself is clicked', async () => {
    const onClose = jest.fn();
    setup({ onClose });

    await userEvent.click(screen.getByText('Titre'));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('stops listening to Escape once closed', async () => {
    const onClose = jest.fn();
    const { rerender } = render(<Modal open onClose={onClose} title="T">x</Modal>);
    rerender(<Modal open={false} onClose={onClose} title="T">x</Modal>);

    await userEvent.keyboard('{Escape}');

    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not crash on Escape without onClose', async () => {
    render(<Modal open title="T">x</Modal>);

    await userEvent.keyboard('{Escape}');
  });

  describe('focus', () => {
    it('moves the focus to the first focusable element inside', () => {
      setup();

      expect(screen.getByRole('button', { name: 'Fermer' })).toHaveFocus();
    });

    it('keeps Tab inside the dialog, looping from the last element to the first and back', async () => {
      setup();
      const close = screen.getByRole('button', { name: 'Fermer' });
      const last = screen.getByRole('button', { name: 'Valider' });

      last.focus();
      await userEvent.tab();
      expect(close).toHaveFocus();

      await userEvent.tab({ shift: true });
      expect(last).toHaveFocus();
    });

    it('lets Tab move normally between the inner elements', async () => {
      setup();

      await userEvent.tab();

      expect(screen.getByLabelText('Champ')).toHaveFocus();
    });

    it('gives the focus back to the element that had it before opening', () => {
      const { rerender } = render(<div><button>Ouvrir</button><Modal open={false} title="T">x</Modal></div>);
      screen.getByRole('button', { name: 'Ouvrir' }).focus();

      rerender(<div><button>Ouvrir</button><Modal open title="T">x</Modal></div>);
      expect(screen.getByRole('button', { name: 'Fermer' })).toHaveFocus();

      rerender(<div><button>Ouvrir</button><Modal open={false} title="T">x</Modal></div>);
      expect(screen.getByRole('button', { name: 'Ouvrir' })).toHaveFocus();
    });
  });

  describe('scroll lock', () => {
    it('freezes the body while open, then restores it and the scroll position', () => {
      Object.defineProperty(window, 'scrollY', { value: 120, configurable: true });
      const { unmount } = setup();

      expect(document.body.style.overflow).toBe('hidden');
      expect(document.body.style.position).toBe('fixed');
      expect(document.body.style.top).toBe('-120px');

      unmount();

      expect(document.body.style.overflow).toBe('');
      expect(document.body.style.position).toBe('');
      expect(document.body.style.top).toBe('');
      expect(document.body.style.width).toBe('');
      expect(window.scrollTo).toHaveBeenCalledWith(0, 120);
    });
  });

  it('uses the narrow width for size sm and the wide one otherwise', () => {
    const { rerender } = render(<Modal open size="sm" title="T">x</Modal>);
    expect(screen.getByRole('dialog').querySelector('.sm\\:max-w-sm')).toBeInTheDocument();

    rerender(<Modal open title="T">x</Modal>);
    expect(screen.getByRole('dialog').querySelector('.sm\\:max-w-lg')).toBeInTheDocument();
  });
});
